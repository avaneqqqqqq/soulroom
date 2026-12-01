import dns from 'node:dns';
import os from 'node:os';
import {Agent,buildConnector} from 'undici';
import {directDispatcher} from './netdirect.mjs';

export function createLookup(system=dns.lookup,resolve=null){
 const cache=new Map();
 return (host,options,callback)=>{
  const deliver=items=>options?.all?callback(null,items):callback(null,items[0].address,items[0].family);
  if(cache.get(host)?.until>Date.now())return deliver(cache.get(host).items);
  let settled=false,timer;
  const finish=(error,items)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)return callback(error);deliver(items)};
  const fallback=()=>{
   if(settled)return;
   const resolver=new dns.Resolver({timeout:1400,tries:1});resolver.setServers(['1.1.1.1','8.8.8.8']);
   (resolve||resolver.resolve4.bind(resolver))(host,(error,addresses)=>{
    if(error)return finish(error);
    const items=addresses.filter(a=>/^\d+\.\d+\.\d+\.\d+$/.test(a)).map(address=>({address,family:4}));
    if(!items.length)return finish(Error('DNS returned no address'));
    cache.set(host,{until:Date.now()+60000,items});finish(null,items);
   });
  };
  timer=setTimeout(fallback,900);timer.unref?.();
  system(host,{all:true},(error,items)=>{if(settled)return;if(error){clearTimeout(timer);fallback()}else finish(null,items)});
 };
}
export function physicalAddresses(interfaces=os.networkInterfaces()){
 return Object.entries(interfaces).filter(([name])=>!/clash|tun|tap|vpn|warp|virtual|loopback|wsl|docker/i.test(name)).flatMap(([,items])=>items||[])
 .filter(e=>e.family==='IPv4'&&!e.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(e.address)).map(e=>e.address);
}
// Race TLS connections, not HTTP requests. Only the winning socket receives
// credentials and a station request; the losing socket is closed immediately.
export function raceConnect(primary,alternatives,delay=250){
 return (options,callback)=>{
  const sockets=new Set();let settled=false,remaining=1,timer,started=false,last,winner;
  const launch=connector=>{
   const socket=connector(options,(error,connected)=>{
    if(settled){connected?.destroy();return}
    if(error){last=error;if(--remaining===0&&started){settled=true;callback(last,null)}return}
    settled=true;winner=connected;clearTimeout(timer);
    for(const other of sockets)if(other!==connected)other.destroy();
    callback(null,connected);
   });
   if(socket){sockets.add(socket);if(settled&&socket!==winner&&!socket.destroyed)socket.destroy()}
  };
  const start=()=>{if(settled||started)return;started=true;const choices=alternatives(options);remaining+=choices.length;if(!remaining){settled=true;callback(last,null);return}for(const connector of choices)launch(connector)};
  timer=setTimeout(start,delay);timer.unref?.();launch(primary);
 };
}
const physical=new Map();
function physicalConnector(address){
 if(physical.has(address))return physical.get(address);
 const resolver=new dns.Resolver({timeout:1200,tries:1});resolver.setServers(['1.1.1.1','8.8.8.8']);resolver.setLocalAddress(address);
 const connect=buildConnector({timeout:3500,lookup:createLookup((_host,_opts,cb)=>cb(Error('Use bound DNS')),resolver.resolve4.bind(resolver))});
 const bound=(options,cb)=>connect({...options,localAddress:address},cb);physical.set(address,bound);return bound;
}
const agent=new Agent({connect:raceConnect(buildConnector({timeout:4500,lookup:createLookup()}),()=>physicalAddresses().slice(0,2).map(physicalConnector))});
export function yandexDispatcher(url){const u=new URL(url);return u.protocol==='https:'&&['api.music.yandex.net','api.music.yandex.ru'].includes(u.hostname)?agent:directDispatcher()}
