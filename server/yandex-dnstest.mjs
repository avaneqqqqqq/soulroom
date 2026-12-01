import test from 'node:test';import assert from 'node:assert/strict';
import {createLookup,yandexDispatcher,raceConnect,physicalAddresses} from './yandex-dns.mjs';
import {directDispatcher} from './netdirect.mjs';
const lookup=(fn,all)=>new Promise((resolve,reject)=>fn('api.music.yandex.net',{all},(error,address,family)=>error?reject(error):resolve({address,family})));
test('healthy system DNS remains first and never asks fallback',async()=>{
 let fallback=0;const fn=createLookup((host,options,cb)=>cb(null,[{address:'1.2.3.4',family:4}]),()=>fallback++);
 assert.deepEqual(await lookup(fn,false),{address:'1.2.3.4',family:4});assert.equal(fallback,0);
});

test('only the first TLS socket is handed to HTTP and slower sockets are closed',async()=>{
 const primary={destroyed:false,destroy(){this.destroyed=true}},secondary={destroyed:false,destroy(){this.destroyed=true}};
 let firstCallback,secondCallback,calls=0;
 const connect=raceConnect((_options,cb)=>{firstCallback=cb;return primary},()=>[(_options,cb)=>{secondCallback=cb;return secondary}],1);
 const result=new Promise((resolve,reject)=>connect({},(error,socket)=>{calls++;error?reject(error):resolve(socket)}));
 await new Promise(r=>setTimeout(r,4));secondCallback(null,secondary);assert.equal(await result,secondary);
 assert.equal(primary.destroyed,true);assert.equal(secondary.destroyed,false);
 firstCallback(Error('cancelled'));assert.equal(calls,1);
});
test('fast ordinary connection never starts an alternative; tunnel interfaces are excluded',async()=>{
 let alternatives=0;const socket={destroyed:false,destroy(){this.destroyed=true}};
 const connect=raceConnect((_options,cb)=>{cb(null,socket);return socket},()=>{alternatives++;return []},2);
 await new Promise((resolve,reject)=>connect({},error=>error?reject(error):resolve()));
 await new Promise(r=>setTimeout(r,4));assert.equal(alternatives,0);assert.equal(socket.destroyed,false);
 assert.deepEqual(physicalAddresses({Ethernet:[{family:'IPv4',internal:false,address:'192.168.1.2'}],FlClash:[{family:'IPv4',internal:false,address:'198.18.0.1'}],Bluetooth:[{family:'IPv4',internal:false,address:'169.254.2.1'}]}),['192.168.1.2']);
});
test('DNS failure uses a cached fallback and respects all-address lookup',async()=>{
 let calls=0;const fn=createLookup((host,options,cb)=>cb(Error('ENOTFOUND')),(host,cb)=>{calls++;cb(null,['1.2.3.4'])});
 assert.deepEqual((await lookup(fn,true)).address,[{address:'1.2.3.4',family:4}]);await lookup(fn,false);assert.equal(calls,1);
 assert.equal(yandexDispatcher('http://127.0.0.1'),directDispatcher());assert.equal(yandexDispatcher('https://example.com'),directDispatcher());
});
