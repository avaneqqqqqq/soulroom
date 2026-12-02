const {app,BrowserWindow,shell,ipcMain,screen}=require('electron');
const {spawn}=require('node:child_process');
const path=require('node:path');
let server,mainWindow;
let receiveBrowserAuth=null;
const pendingBrowserAuth=[];
function receiveProtocol(args){for(const value of args||[])if(typeof value==='string'&&value.startsWith('soulroom://auth/soundcloud')){if(receiveBrowserAuth)receiveBrowserAuth(value);else pendingBrowserAuth.push(value)}}
app.setName('soulroom');
const profilePath=app.commandLine.getSwitchValue('user-data-dir')||path.join(app.getPath('appData'),'soulroom');require('node:fs').mkdirSync(profilePath,{recursive:true});app.setPath('userData',profilePath);
if(!app.requestSingleInstanceLock())app.quit();else{
app.on('second-instance',(_event,args)=>{receiveProtocol(args);if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus()}});
app.on('open-url',(event,url)=>{event.preventDefault();receiveProtocol([url])});
receiveProtocol(process.argv);
app.whenReady().then(async()=>{
/*
 * Прямая сеть — ДО запуска серверного процесса.
 *
 * В HKCU\Environment постоянно заданы HTTP_PROXY/HTTPS_PROXY/ALL_PROXY=
 * http://127.0.0.1:7890 и NODE_USE_ENV_PROXY=1. Когда VPN выключен, порт
 * закрыт, и Node 24 отправляет все запросы в мёртвый прокси. Поэтому:
 *   1) снимаем переменные в главном процессе;
 *   2) ставим прямой dispatcher (server/netdirect.mjs);
 *   3) дочерний сервер запускаем с уже очищенным env — на случай, если
 *      import ниже не удался (упаковка/asar), переменные всё равно не
 *      должны достаться серверу.
 * Если import не удался — остаётся чистка env, этого достаточно: сервер сам
 * вызывает installDirectNetwork() первым делом.
 */
let PROXY_ENV_NAMES=['HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy','NODE_USE_ENV_PROXY'];
try{const netdirect=await import('./server/netdirect.mjs');PROXY_ENV_NAMES=netdirect.PROXY_ENV_NAMES||PROXY_ENV_NAMES;netdirect.installDirectNetwork({reason:'desktop-main',log:message=>console.log(message)});}catch(error){console.log('[netdirect] модуль недоступен, чистим переменные вручную: '+((error&&error.message)||error));for(const name of PROXY_ENV_NAMES)delete process.env[name];}
const childEnv={...process.env};for(const name of PROXY_ENV_NAMES)delete childEnv[name];
const uiPort=Number(process.env.SOULROOM_PORT)||5288,origin=`http://127.0.0.1:${uiPort}`;
const dataDir=process.env.PLAYER_DATA_DIR||path.join(app.getPath('userData'),'data'),fs=require('node:fs');
if(!process.env.PLAYER_DATA_DIR&&!fs.existsSync(path.join(dataDir,'settings.json'))&&fs.existsSync(path.join(__dirname,'data/settings.json'))){fs.mkdirSync(dataDir,{recursive:true});const raw=fs.readFileSync(path.join(__dirname,'data/settings.json'),'utf8');JSON.parse(raw);fs.writeFileSync(path.join(dataDir,'settings.json'),raw,{mode:0o600});fs.writeFileSync(path.join(dataDir,'settings.json.backup'),raw,{mode:0o600})}
server=spawn(process.execPath,[path.join(__dirname,'server/index.mjs')],{env:{...childEnv,ELECTRON_RUN_AS_NODE:'1',PORT:String(uiPort),PLAYER_VERSION:app.isPackaged?app.getVersion():require('./package.json').version,PLAYER_DATA_DIR:dataDir},windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
const port = await new Promise(resolve => {
  const timer = setTimeout(() => finish(0), 20000);
  function finish(value) {
    clearTimeout(timer);
    server.off('message', onMessage);
    resolve(value);
  }
  function onMessage(message) {
    if (message?.type === 'listening' && Number.isInteger(message.port) && message.port > 0 && message.port <= 65535) finish(message.port);
  }
  server.on('message', onMessage);
  server.once('error', () => finish(0));
  server.once('exit', () => { finish(0); app.quit(); });
});
if (!port) {
  require('electron').dialog.showErrorBox('Не удалось открыть soulroom', 'Локальный сервер завершился до запуска интерфейса. Подробности в журнале soulroom/data/server.log.');
  app.quit();
  return;
}
const backendOrigin = 'http://127.0.0.1:' + port;
if (port !== uiPort) {
  const {session, net} = require('electron');
  const forward = require('./desktop-loopback.cjs');
  session.defaultSession.protocol.handle('http', request => {
    if (new URL(request.url).origin === origin) return forward(request, origin, backendOrigin);
    return net.fetch(request, {bypassCustomProtocolHandlers: true});
  });
}
const area=screen.getPrimaryDisplay().workAreaSize;
const win=new BrowserWindow({width:Math.min(1600,area.width-80),height:Math.min(1040,area.height-80),minWidth:Math.min(760,area.width),minHeight:Math.min(600,area.height),show:false,backgroundColor:'#151716',autoHideMenuBar:true,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,preload:path.join(__dirname,'preload.cjs')}});
mainWindow=win;
if(app.isPackaged)app.setAsDefaultProtocolClient('soulroom');
receiveBrowserAuth=async url=>{try{const r=await fetch(backendOrigin+'/api/soundcloud/browser-callback',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({url})});if(!r.ok)throw Error('callback');win.webContents.send('auth:changed',{source:'soundcloud',saved:true});win.webContents.send('auth:progress',{source:'soundcloud',stage:'connected',message:'Вход через браузер завершён.'})}catch{win.webContents.send('auth:progress',{source:'soundcloud',stage:'error',message:'Не удалось завершить вход через браузер. Начни вход из soulroom снова.'})}};
win.webContents.once('did-finish-load',()=>{for(const url of pendingBrowserAuth.splice(0))receiveBrowserAuth(url)});
ipcMain.handle('auth:soundcloud-browser',async event=>{if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!event.senderFrame.url.startsWith(origin+'/'))return {ok:false};const r=await fetch(backendOrigin+'/api/soundcloud/browser-login',{method:'POST'}),d=await r.json();if(!r.ok)return {ok:false,message:d.error?.message};if(new URL(d.url).origin!=='https://secure.soundcloud.com')return {ok:false};await shell.openExternal(d.url);return {ok:true,pending:true}});

/*
 * Окно должно целиком помещаться на том мониторе, где оно сейчас.
 *
 * При переносе на маленький экран размеры раньше не пересчитывались: окно
 * оставалось больше рабочей области, и нижний пульт (а вместе с ним кнопки
 * перемотки и громкости) уезжал за край экрана. Теперь при смене монитора
 * окно сжимается по рабочей области и сдвигается внутрь неё, а при возврате
 * на большой экран восстанавливается прежний размер.
 *
 * Реагируем только на реальную смену рабочей области (другой монитор или
 * изменившееся разрешение) — ручной размер окна пользователя не трогаем,
 * чтобы интерфейс не «прыгал».
 */
let shrunkFrom=null,lastWorkKey='',fitGuard=0,fitTimer=0;
function workKey(work){return work.x+','+work.y+','+work.width+','+work.height}
function fitsInside(bounds,work){
  return bounds.width<=work.width&&bounds.height<=work.height&&
    bounds.x>=work.x-1&&bounds.y>=work.y-1&&
    bounds.x+bounds.width<=work.x+work.width+1&&bounds.y+bounds.height<=work.y+work.height+1;
}
function setBoundsGuarded(bounds){
  fitGuard+=1;
  try{mainWindow.setBounds(bounds);}finally{fitGuard-=1;}
}
function fitWindowToDisplay(){
  if(!mainWindow||mainWindow.isDestroyed()||mainWindow.isFullScreen())return;
  const work=screen.getDisplayMatching(mainWindow.getBounds()).workArea;
  const bounds=mainWindow.getBounds();
  const key=workKey(work);
  // A high-DPI or smaller monitor can have less space than the original minimum.
  win.setMinimumSize(Math.min(760,work.width),Math.min(600,work.height));
  const displayChanged=key!==lastWorkKey;
  lastWorkKey=key;
  if(!fitsInside(bounds,work)){
    if(!shrunkFrom)shrunkFrom={width:bounds.width,height:bounds.height};
    const width=Math.min(bounds.width,work.width);
    const height=Math.min(bounds.height,work.height);
    setBoundsGuarded({
      x:Math.min(Math.max(bounds.x,work.x),work.x+work.width-width),
      y:Math.min(Math.max(bounds.y,work.y),work.y+work.height-height),
      width,height,
    });
    return;
  }
  if(!displayChanged||!shrunkFrom)return;
  const width=Math.min(shrunkFrom.width,work.width);
  const height=Math.min(shrunkFrom.height,work.height);
  shrunkFrom=null;
  if(width<=bounds.width+2&&height<=bounds.height+2)return;
  setBoundsGuarded({
    x:Math.min(Math.max(bounds.x,work.x),work.x+work.width-width),
    y:Math.min(Math.max(bounds.y,work.y),work.y+work.height-height),
    width,height,
  });
}
function scheduleFit(){
  if(fitGuard)return;
  clearTimeout(fitTimer);
  fitTimer=setTimeout(fitWindowToDisplay,160);
}
win.on('move',scheduleFit);
win.on('resize',scheduleFit);
screen.on('display-metrics-changed',()=>{lastWorkKey='';clearTimeout(fitTimer);fitTimer=setTimeout(fitWindowToDisplay,80)});
screen.on('display-removed',()=>{lastWorkKey='';clearTimeout(fitTimer);fitTimer=setTimeout(fitWindowToDisplay,80)});
win.once('ready-to-show',()=>{fitWindowToDisplay();win.show()});
win.webContents.setWindowOpenHandler(({url})=>{if(/^https?:/.test(url))shell.openExternal(url);return {action:'deny'}});
win.webContents.on('will-navigate',(e,url)=>{if(!url.startsWith(origin+'/'))e.preventDefault()});
require('./desktop-auth.cjs')(win,port,uiPort);
require('./desktop-update.cjs')(win,uiPort);
ipcMain.handle('auth:spotify',async(event,clientId)=>{if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!event.senderFrame.url.startsWith(origin+'/'))return {ok:false};const r=await fetch(backendOrigin+'/api/spotify/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId})});const d=await r.json();if(!r.ok)return {ok:false,message:d.error?.message};if(new URL(d.url).origin!=='https://accounts.spotify.com')return {ok:false};await shell.openExternal(d.url);return {ok:true,redirectUri:d.redirectUri}});
ipcMain.handle('window:fullscreen',(event,enabled)=>{if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!event.senderFrame.url.startsWith(origin+'/'))return false;win.setFullScreen(enabled===true);return enabled===true});
win.loadURL(origin);
});
app.on('window-all-closed',()=>app.quit());
app.on('before-quit',()=>server?.kill());
}
