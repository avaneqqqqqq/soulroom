const cache=new Map();let busy=false;
export async function translateLines(lines,language,{signal:callerSignal}={}){
 if(!Array.isArray(lines)||lines.length>120||!['en','ru'].includes(language)||lines.some(x=>typeof x!=='string')||lines.join('').length>6000)throw Object.assign(Error('Для перевода нужен текст до 6000 символов и выбранный язык.'),{code:'BAD_REQUEST'});
 if(busy)throw Object.assign(Error('Предыдущий перевод ещё загружается.'),{code:'UPSTREAM'});
 const signal=callerSignal?AbortSignal.any([callerSignal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000);
 busy=true;
 try{
  const pair=language==='en'?'en|ru':'ru|en',result=[];
  for(const line of lines){signal.throwIfAborted();
   const key=pair+'|'+line;if(cache.has(key)){result.push(cache.get(key));continue}
   if(!line.trim()){result.push('');continue}
   // The provider caps each request at 500 UTF-8 bytes.
   const parts=[];let part='';for(const char of line){if(Buffer.byteLength(part+char)>450){parts.push(part);part=''}part+=char}if(part)parts.push(part);
   const translated=[];
   for(const text of parts){const response=await fetch('https://api.mymemory.translated.net/get?'+new URLSearchParams({q:text,langpair:pair}),{signal:AbortSignal.any([signal,AbortSignal.timeout(6000)]),headers:{accept:'application/json'}});const data=await response.json();if(!response.ok||Number(data.responseStatus)!==200||typeof data.responseData?.translatedText!=='string')throw Error('Сервис перевода временно недоступен или достигнут его лимит.');translated.push(data.responseData.translatedText)}
   const value=translated.join(' ');cache.set(key,value);if(cache.size>1000)cache.delete(cache.keys().next().value);result.push(value);
  }
  return {lines:result,provider:'MyMemory'};
 }finally{busy=false}
}
