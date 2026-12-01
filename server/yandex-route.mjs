/**
 * Обходной маршрут к медиа-хостам Яндекса через DoH.
 *
 * ЭТО ВТОРИЧНЫЙ ПУТЬ. По нему ходят только картинки (обложки) и медиа-потоки,
 * когда прямой запрос не прошёл: бывает, что обычный DNS у провайдера отдаёт
 * мусор на домены Яндекса. К API Яндекса этот путь НЕ применяется — метаданные
 * и поиск идут напрямую, потому что подмена DNS там не помогает, а лишний
 * DoH-резолв на каждый запрос только добавляет точек отказа.
 *
 * Первая попытка всегда прямая (через server/netdirect.mjs), и только если она
 * не удалась — резолвим адрес через DNS-over-HTTPS и идём на IP, сохраняя
 * настоящее имя хоста в TLS (иначе Яндекс отдал бы сертификат не на тот домен).
 */

import { Agent } from 'undici';
import { isIPv4 } from 'node:net';
import { directDispatcher } from './netdirect.mjs';

const addresses = new Map();
const preferred = new Map();
const pending = new Map();
const resolvers = ['https://dns.google/resolve', 'https://cloudflare-dns.com/dns-query'];

/*
 * Счётчики маршрутов.
 *
 * Нужны, чтобы доказать (и потом не сломать): API Яндекса не пользуется DoH.
 * Тест сравнивает снимок счётчиков до и после запроса к провайдеру.
 */
const stats = { musicCalls: 0, directAttempts: 0, dohAttempts: 0, dohLookups: 0, dohSuccess: 0 };

export function routeStats() {
  return { ...stats };
}

export function resetRouteStats() {
  for (const key of Object.keys(stats)) stats[key] = 0;
}

// Preserve the TLS hostname even when the operating system's DNS is unavailable.
const bootstrap = new Agent({connect:{timeout:2000,lookup(host,options,callback){
  const address = {'dns.google':'8.8.8.8','cloudflare-dns.com':'1.1.1.1'}[host];
  if (!address) return callback(Error('Unknown DNS provider'));
  return options?.all ? callback(null,[{address,family:4}]) : callback(null,address,4);
}}});

export function isMusicHost(url) {
  let target;
  try {
    target = new URL(url);
  } catch {
    return false;
  }
  return target.protocol === 'https:' && !target.username && !target.password &&
    (!target.port || target.port === '443') && /\.(yandex\.(net|ru|com)|yandexcloud\.net)$/i.test(target.hostname);
}

function publicIPv4(value) {
  if (!isIPv4(value)) return false;
  const [a,b] = value.split('.').map(Number);
  return a > 0 && a < 224 && ![10,127].includes(a) && !(a===169 && b===254) &&
    !(a===172 && b>=16 && b<=31) && !(a===192 && [0,168].includes(b)) &&
    !(a===100 && b>=64 && b<=127) && !(a===198 && [18,19].includes(b));
}

async function resolvePublic(host) {
  const cached = addresses.get(host);
  if (cached?.expires > Date.now()) return cached.items;
  if (pending.has(host)) return pending.get(host);
  stats.dohLookups += 1;
  const task = Promise.any(resolvers.map(async base => {
    const response = await fetch(base+'?'+new URLSearchParams({name:host,type:'A'}), {
      dispatcher:bootstrap, headers:{accept:'application/dns-json'}, signal:AbortSignal.timeout(2400), redirect:'error'
    });
    if (!response.ok) throw Error('DNS unavailable');
    const data = await response.json();
    const records = (data.Answer || []).filter(r => r.type===1 && publicIPv4(r.data));
    if (data.Status!==0 || !records.length) throw Error('No public IPv4 address');
    const items = records.map(r => ({address:r.data,family:4}));
    return {items,expires:Date.now()+1000*Math.max(1,Math.min(300,...records.map(r=>r.TTL||1)))};
  })).then(answer => {
    if (addresses.size>=256) addresses.delete(addresses.keys().next().value);
    addresses.set(host,answer);return answer.items;
  }).finally(()=>pending.delete(host));
  pending.set(host,task);return task;
}

export function musicLookup(host, options, callback) {
  resolvePublic(host).then(items => {
    if (options?.all) callback(null,items);
    else callback(null,items[0].address,4);
  },callback);
}

const directDns = new Agent({connect:{lookup:musicLookup,timeout:4500}});

/**
 * Выполнить запрос к медиа-хосту: сначала напрямую, при отказе — через DoH.
 * Для не-яндексовых адресов просто вызывает send(false).
 */
export async function withMusicRoute(url, readOnly, send) {
  if (!isMusicHost(url)) return send(false);
  stats.musicCalls += 1;
  const host = new URL(url).hostname;
  const alternative = (preferred.get(host)||0)>Date.now();
  stats[alternative ? 'dohAttempts' : 'directAttempts'] += 1;
  try {return await send(alternative)} catch (error) {
    if (!readOnly || error.name==='AbortError') throw error;
    stats.dohAttempts += 1;
    const response = await send(!alternative);
    if (alternative) preferred.delete(host);
    else preferred.set(host,Date.now()+300000);
    stats.dohSuccess += 1;
    return response;
  }
}

/**
 * fetch для медиа/обложек Яндекса: прямой путь первым, DoH — запасной.
 *
 * Прямая попытка идёт с явным прямым dispatcher'ом, поэтому не зависит ни от
 * HTTP_PROXY в окружении, ни от глобального dispatcher'а.
 */
export function musicFetch(url, options={}, timeout=5000) {
  return withMusicRoute(url,['GET','HEAD'].includes(options.method||'GET'), alternative => {
    const limit = AbortSignal.timeout(timeout);
    return fetch(url,{...options, signal:options.signal?AbortSignal.any([options.signal,limit]):limit,
      dispatcher: alternative ? directDns : directDispatcher()});
  });
}
