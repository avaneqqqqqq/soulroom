'use strict';

/**
 * Провайдер Яндекс.Музыки.
 *
 * Авторизация: OAuth-токен.
 * Поток: GET /get-file-info с HMAC-SHA256-подписью; при transports=raw отдаётся
 *        прямая ссылка на CDN, при transports=encraw — зашифрованный поток
 *        (AES-128-CTR, ключ приходит в ответе полем key).
 * «Моя волна»: rotor-станция user:onyourwave.
 *
 * Сеть: только напрямую. Каждый запрос идёт с явным прямым dispatcher'ом
 * (server/netdirect.mjs), поэтому ни HTTP_PROXY в окружении, ни прокси из
 * настроек приложения на Яндекс не влияют. DoH-обход (server/yandex-route.mjs)
 * к API не применяется — он остался только для обложек и медиа-потоков.
 */

import * as net from '../net.mjs';
import { directDispatcher } from '../netdirect.mjs';
import { yandexDispatcher } from '../yandex-dns.mjs';
import crypto from 'node:crypto';

// Базовый адрес можно переопределить: удобно для своего прокси/зеркала и для
// тестов, где api.music.yandex.net подменяется локальным мок-сервером.
// Через запятую можно задать несколько адресов — так тест проверяет перебор
// хостов, не выходя в интернет.
const API_BASES = String(process.env.YANDEX_API_BASE || 'https://api.music.yandex.net')
  .split(',')
  .map((value) => value.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const CLIENT_HEADER = 'YandexMusicWebNext/1.0.0';
// Ключ подписи web-клиента музыкального сервиса (используется открытыми клиентами).
const SIGN_KEY = '7tvSmFbyf5hJnIHhCimDDD';
const TIMEOUT = 15000;

/*
 * Пул хостов Яндекс.Музыки.
 *
 * Раньше выбор делался один раз и результат кэшировался: один неудачный
 * прогрев запирал сервис в «нет ответа ни от одного хоста», хотя адреса
 * работали. Теперь каждый запрос перебирает точки сам — если первый хост
 * не ответил, сразу идёт второй, третий. Рабочий запоминается, поэтому
 * обычная работа идёт в один запрос без перебора.
 *
 * Отказ хоста — это не только сетевая ошибка: 404, 5xx, HTML вместо JSON,
 * пустое тело и неразбираемый JSON тоже считаются отказом (см. request()).
 */
const hosts = net.createHostPool([
  ...API_BASES,
  'https://api.music.yandex.net',
  'https://api.music.yandex.ru',
  'https://music.yandex.ru/api',
]);

const cfg = { token: '', quality: 'nq' };

let cachedUser = null;
let lastError = null;

export const id = 'yandex';

/* ------------------------------ утилиты --------------------------------- */

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function authHeaders() {
  return {
    Authorization: `OAuth ${cfg.token}`,
    'X-Yandex-Music-Client': CLIENT_HEADER,
    Accept: 'application/json',
  };
}

async function request(pathname, { method = 'GET', body, headers = {} } = {}) {
  if (!cfg.token) throw fail('NO_TOKEN', 'Не задан OAuth-токен Яндекс.Музыки');

  /*
   * Перебираем хосты, пока какой-нибудь не ответит.
   *
   * Внутри пула на каждом хосте две попытки: сеть дёргается, и со второго
   * раза обычно проходит.
   *
   * Разбор ответа живёт ВНУТРИ перебора, и это принципиально. Раньше JSON
   * разбирался уже после пула: если хост отвечал 200 с пустым телом или HTML
   * (так делает живой, но не настроенный прокси) — запрос заканчивался
   * ошибкой «сервис вернул не-JSON», и на второй хост никто не шёл. Теперь
   * любой мусорный ответ — это отказ хоста, и пул идёт дальше.
   *
   * 401/403 — НЕ сбой сети, а решение сервиса: такой ответ возвращаем сразу,
   * чтобы вызывающий код сказал «нужен вход заново», а не «сервис недоступен».
   */
  let result;
  try {
    result = await hosts.run(async (base, attempt) => {
      const stationRequest=pathname.startsWith('/rotor/station/') && method==='GET';
      // Move to the next service host after one failed station attempt rather
      // than spending two long timeouts on the same stalled connection.
      if(stationRequest && attempt===2)throw fail('RETRY_SKIPPED','Пробуем следующий адрес станции');
      const response = await fetch(base + pathname, {
        method,
        headers: {
          ...authHeaders(),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(stationRequest ? 4500 : TIMEOUT),
        // прямой канал: прокси приложения к Яндексу не применяется никогда
        dispatcher: yandexDispatcher(base + pathname),
      });

      // сервер ответил осмысленно — дальше перебирать хосты не нужно
      if (response.status === 401 || response.status === 403) return response;

      const type = String(response.headers.get('content-type') || '');
      if (/text\/html/i.test(type)) throw fail('HTML', `хост вернул страницу вместо JSON (${response.status})`);
      if (response.status === 404) throw fail('HTTP 404', 'хост не знает такой адрес');
      if (!response.ok) throw fail(`HTTP ${response.status}`, 'сервер ответил ошибкой');

      const text = await response.text();
      if (!text.trim()) throw fail('EMPTY', `хост вернул пустой ответ (${response.status})`);

      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw fail('NOT_JSON', `хост вернул не-JSON: ${text.slice(0, 80).replace(/\s+/g, ' ')}`);
      }
      if (!parsed || typeof parsed !== 'object') throw fail('NOT_JSON', 'хост вернул не объект');
      return parsed;
    });
  } catch (err) {
    lastError = err.code || 'UPSTREAM';
    /*
     * Ни один хост не ответил — сбрасываем предпочтение.
     *
     * Иначе пул запомнил бы последний рабочий адрес и каждый следующий запрос
     * снова начинал бы с него; а следующий запрос должен снова попробовать
     * первый хост — он мог «оживать» через секунду.
     */
    if (err.code === 'ALL_HOSTS_FAILED') hosts.reset();
    throw fail('UPSTREAM', `Яндекс.Музыка недоступна: ${err.message}`);
  }

  if (result instanceof Response) {
    throw fail('AUTH_FAILED', `Яндекс.Музыка отклонила токен (${result.status})`);
  }
  return result;
}

/** Прямой GET по абсолютному адресу (CDN, без OAuth-заголовков). */
async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'X-Yandex-Music-Client': CLIENT_HEADER, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (!res.ok) throw fail('UPSTREAM', `CDN ответил ${res.status}`);
  return res.json();
}

/* --------------------------- нормализация ------------------------------- */

function coverUrl(uri, size = '400x400') {
  if (!uri) return null;
  const path = String(uri).replace('%%', size);
  return path.startsWith('http') ? path : `https://${path}`;
}

export function mapTrack(t) {
  if (!t || !t.id) return null;
  const albums = Array.isArray(t.albums) ? t.albums : [];
  const album = albums[0] || null;
  const artists = (Array.isArray(t.artists) ? t.artists : []).map((a) => a && a.name).filter(Boolean);
  // ID исполнителей нужны для перехода на их страницы: по имени страницу
  // не открыть. У трека их может быть несколько — собираем все, иначе
  // соавтор открывался бы как основной исполнитель.
  const artistList = (Array.isArray(t.artists) ? t.artists : [])
    .filter((a) => a && a.id && a.name)
    .map((a) => ({ id: String(a.id), name: String(a.name) }));
  const firstArtist = artistList[0] || null;
  const available = t.available !== false && !(album && album.available === false);

  return {
    id: `ym:${t.id}`,
    source: 'yandex',
    sourceId: String(t.id),
    artistId: firstArtist ? firstArtist.id : null,
    artistList,
    title: t.title || 'Без названия',
    artists: artists.length ? artists : ['Неизвестный исполнитель'],
    album: album ? album.title || null : null,
    cover: coverUrl(album && album.coverUri) || coverUrl(t.coverUri),
    duration: t.durationMs ? Math.round(t.durationMs / 1000) : Number(t.duration) || 0,
    playable: Boolean(available),
    reason: available ? null : 'geo',
    explicit: Boolean(t.contentWarning),
  };
}

/* ------------------------- интерфейс провайдера -------------------------- */

export function configure(next) {
  if (!next || typeof next !== 'object') return;
  if (typeof next.token === 'string') {
    const token = next.token.trim();
    if (token !== cfg.token) {
      cfg.token = token;
      cachedUser = null;
      cachedUid = null;
      rotorPositions.clear();rotorTails.clear();
      likesSnapshot = null;
      /*
       * Сменился вход — сбрасываем запомненный хост. Пока токен был мёртв,
       * пул мог «запомнить» хост по 401/403, а после нового входа первым
       * должен снова пробоваться основной адрес.
       */
      hosts.reset();
      lastError = null;
    }
  }
  if (typeof next.quality === 'string' && ['lq', 'nq', 'lossless'].includes(next.quality)) {
    cfg.quality = next.quality;
  }
}

export async function status() {
  if (!cfg.token) return { connected: false, error: 'NO_TOKEN' };

  /*
   * Прогрев соединения.
   *
   * Самый первый HTTPS-запрос после запуска процесса часто падает с
   * «fetch failed»: ядро ещё не подняло DNS-кэш и пул соединений, а при
   * работе через обход блокировки первый пакет теряется. Из-за этого при
   * входе в приложение Яндекс показывался как недоступный, а повторная
   * проверка сразу проходила. Повторяем пару раз с короткой паузой.
   */
  let lastFailure = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const data = await request('/account/status');
      const account = data?.result?.account || data?.account || {};
      if (!account.uid && !account.login && !account.displayName) throw fail('AUTH_FAILED','Яндекс не подтвердил вход в аккаунт');
        cachedUser = account.displayName || account.login || account.uid || 'пользователь';
      lastError = null;
      return { connected: true, user: cachedUser };
    } catch (err) {
      lastFailure = err;
      const code = String(err?.code || '');
      /*
       * Повторяем только то, что похоже на «сеть не успела»: сам сервис уже
       * перебрал хосты, так что сюда доходит либо отказ всех адресов, либо
       * решение сервиса. AUTH_FAILED/NO_TOKEN повторять бессмысленно.
       */
      const retryable = code === 'UPSTREAM'
        && /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR|socket hang up/i
          .test(String(err?.message || ''));
      if (!retryable || attempt === 3) break;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }

  lastError = lastFailure?.code || 'UPSTREAM';
  cachedUser = null;
  return { connected: false, error: lastError, message: lastFailure?.message };
}

export async function search(query, limit = 20) {
  const q = String(query || '').trim();
  if (!q) return [];
  const data = await request(
    `/search?text=${encodeURIComponent(q)}&type=track&page=0&page_size=${Math.min(Math.max(limit, 1), 50)}&nocorrect=false`,
  );
  const tracks = data?.result?.tracks?.results || data?.result?.tracks || [];
  return (Array.isArray(tracks) ? tracks : []).map(mapTrack).filter(Boolean);
}

export async function track(sourceId) {
  const data = await request(`/tracks/${encodeURIComponent(String(sourceId))}`);
  const list = data?.result || data;
  const raw = Array.isArray(list) ? list[0] : list;
  const mapped = mapTrack(raw);
  if (!mapped) throw fail('NOT_FOUND', 'Трек не найден');
  return mapped;
}

/**
 * Популярные треки исполнителя — для страницы исполнителя.
 *
 * Клик по имени в плеере открывает эту страницу: имя уже есть у любого
 * трека, а ID приходит вместе с ним из API.
 *
 * @param {string} artistId — идентификатор исполнителя в Яндексе
 * @param {number} limit — сколько треков вернуть
 */
export async function artistTracks(artistId, limit = 50) {
  const id = String(artistId || '').trim();
  if (!id) throw fail('BAD_REQUEST', 'Не указан исполнитель');

  // одним запросом получаем имя исполнителя и его популярные треки
  const data = await request(`/artists/${encodeURIComponent(id)}/tracks?page=0&page_size=${Math.min(Math.max(limit, 1), 100)}`);
  const list = data?.result?.tracks || data?.result || [];

  const tracks = (Array.isArray(list) ? list : []).map(mapTrack).filter(Boolean);
  return { artistId: id, tracks };
}

/** Название и обложка исполнителя для заголовка страницы. */
export async function artistInfo(artistId) {
  const id = String(artistId || '').trim();
  if (!id) return null;
  try {
    const data = await request(`/artists/${encodeURIComponent(id)}/brief-info`);
    const info = data?.result || data;
    if (!info) return null;
    return {
      artistId: id,
      name: info.artist?.name || info.name || '',
      cover: coverUrl(info.artist?.cover?.uri) || coverUrl(info.cover?.uri) || null,
    };
  } catch {
    return null;
  }
}

/* ---------------------------- получение потока --------------------------- */

function signFileInfo(ts, trackId, quality, codecs, transports) {
  const material = `${ts}${trackId}${quality}${codecs}${transports}`;
  return crypto.createHmac('sha256', SIGN_KEY).update(material).digest('base64').replace(/=+$/, '');
}

async function getFileInfo(trackId, { quality, codecs, transports }) {
  const ts = Math.floor(Date.now() / 1000);
  const sign = signFileInfo(ts, trackId, quality, codecs, transports);
  const params = new URLSearchParams({ts:String(ts), trackId:String(trackId), quality, codecs, transports, sign});
  const data = await request('/get-file-info?' + params, {headers:{Referer:'https://music.yandex.ru/'}});
  const info = data?.downloadInfo || data?.result?.downloadInfo || data?.result;
  if (!info) throw fail('NOT_PLAYABLE', 'Сервис не вернул информацию о файле');

  const urls = Array.isArray(info.urls) ? info.urls : info.url ? [info.url] : [];
  if (!urls.length) throw fail('NOT_PLAYABLE', 'Нет доступных ссылок на файл');

  return {
    url: /^https?:\/\//i.test(urls[0]) ? urls[0] : decodeURIComponent(urls[0]),
    mirrors: urls.slice(1).map(url => /^https?:\/\//i.test(url) ? url : decodeURIComponent(url)),
    key: info.key || null,
    codec: info.codec || codecs,
    bitrate: info.bitrate || 0,
  };
}

export async function stream(sourceId) {
  const trackId = String(sourceId);
  // Набор попыток: сначала тот же формат, что у обычных клиентов (mp3),
  // затем шифрованный поток, из которого сервер сам снимет защиту.
  const quality = cfg.quality === 'lossless' ? 'lossless' : cfg.quality === 'lq' ? 'lq' : 'nq';
  const attempts =
    quality === 'lossless'
      ? [
          { quality: 'lossless', codecs: 'flac', transports: 'raw' },
          { quality: 'lossless', codecs: 'flac', transports: 'encraw' },
          { quality: 'nq', codecs: 'mp3', transports: 'raw' },
        ]
      : [
          { quality, codecs: 'mp3', transports: 'raw' },
          { quality, codecs: 'mp3', transports: 'encraw' },
          { quality: 'lq', codecs: 'mp3', transports: 'raw' },
        ];

  let lastErr = null;
  for (const attempt of attempts) {
    try {
      const info = await getFileInfo(trackId, attempt);
      const lossless = String(info.codec).includes('flac');
      const isMp4 = String(info.codec).includes('mp4');
      const result = {
        url: info.url, mirrors: info.mirrors,
        contentType: lossless ? 'audio/flac' : isMp4 ? 'audio/mp4' : 'audio/mpeg',
        repeatable: false,
      };
      if (info.key && attempt.transports === 'encraw') {
        result.decrypt = { algo: 'aes-128-ctr', keyHex: info.key, nonceLen: 12 };
      }
      return result;
    } catch (err) {
      lastErr = err;
      if (err.code === 'AUTH_FAILED' || err.code === 'NO_TOKEN') throw err;
    }
  }
  throw lastErr || fail('NOT_PLAYABLE', 'Не удалось получить поток');
}

/* ------------------------------- ротор ---------------------------------- */

const DEFAULT_STATION = 'user:onyourwave';
const rotorPositions=new Map();
const rotorTails=new Map();

const radioSessions=new Map();
export async function wave(limit=20,station=DEFAULT_STATION,options={}){
 const want=Math.min(50,Math.max(1,Number(limit)||20));
 let session=radioSessions.get(station);
 if(session&&session.token!==cfg.token){radioSessions.delete(station);session=null}
 if(session?.pending?.length)return {station,batchId:session.batchId,items:session.pending.splice(0,want)};
 try{
  const data=await request(session?'/rotor/session/'+encodeURIComponent(session.id)+'/tracks':'/rotor/session/new',{method:'POST',body:session?{queue:session.queue}:{seeds:[station],queue:options.exclude||[],includeTracksInResponse:true}});
  const result=data?.result||data;
  if(result.unknownSession||result.terminated){radioSessions.delete(station);return waveLegacy(limit,station,options)}
  const id=result.radioSessionId||session?.id;
  if(!id||!Array.isArray(result.sequence))return waveLegacy(limit,station,options);
  const queue=new Set(session?.queue||[]),items=[];
  for(const entry of result.sequence){const raw=entry.track||entry;const t=mapTrack(raw);if(!t)continue;const key=String(raw.id);if(!queue.has(key))items.push({...t,radioSessionId:id});queue.add(key)}
  radioSessions.set(station,{id,queue:[...queue].slice(-1000),token:cfg.token,pending:items.slice(want),batchId:result.batchId||null});
  return {station,batchId:result.batchId||null,items:items.slice(0,want)};
 }catch(error){if(['NO_TOKEN','AUTH_FAILED'].includes(error.code))throw error;return waveLegacy(limit,station,options)}
}
async function waveLegacy(limit = 20, station = DEFAULT_STATION, options = {}) {
  const want = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const items = [];
  const seen = new Set();
  let batchId = null;

  // Ротор отдаёт по 5 треков и только последовательные вызовы дают разные
  // порции: параллельные возвращают одну и ту же пятёрку. Поэтому идём
  // по очереди, а латентность скрывает серверная заготовка партий.
  //
  // Число проходов ровно по 5 треков: лишний проход — это лишние 1.5 с
  // ожидания. Добор «сверх плана» (когда лента почти иссякла из-за уже
  // показанного) заказывает меньше проходов и укладывается в бюджет.
  const defaultRounds = Math.min(6, Math.max(1, Math.ceil(want / 5)));
  const askedRounds = Number(options.rounds);
  const maxRounds = Number.isFinite(askedRounds) && askedRounds > 0
    ? Math.min(6, Math.max(1, Math.round(askedRounds)))
    : defaultRounds;
  for (let round = 0; round < maxRounds && items.length < want; round += 1) {
    let data;
    try {
      const query=new URLSearchParams({settings2:'true'});
      const tail=rotorTails.get(station)||rotorPositions.get(station);
      if(tail)query.set('queue',tail);
      data = await request(`/rotor/station/${encodeURIComponent(station)}/tracks?${query}`);
    } catch (err) {
      if (items.length) break;
      throw err;
    }

    const result = data?.result || data;
    batchId = result?.batchId || batchId;
    const sequence = Array.isArray(result?.sequence) ? result.sequence : [];
    if (!sequence.length) break;
    const tail=sequence.at(-1)?.track?.id;if(tail)rotorTails.set(station,String(tail));

    let added = 0;
    for (const step of sequence) {
      const mapped = mapTrack(step?.track);
      if (mapped && !seen.has(mapped.id)) {
        seen.add(mapped.id);
        items.push(mapped);
        added += 1;
      }
    }
    if (!added) break;
  }

  return { station, batchId, items: items.slice(0, want) };
;
}

/* --------------------------- лайкнутые треки ----------------------------- */

let cachedUid = null;

async function accountUid() {
  if (cachedUid) return cachedUid;
  const data = await request('/account/status');
  const account = data?.result?.account || {};
  cachedUid = account.uid || account.login || null;
  if (!cachedUid) throw fail('AUTH_FAILED', 'Не удалось определить пользователя Яндекс.Музыки');
  return cachedUid;
}

/**
 * Лайкнутые треки аккаунта.
 *
 * Сервис отдаёт в /likes/tracks только пары id:albumId (и игнорирует limit),
 * поэтому нужное количество отрезаем сами, а метаданные дозапрашиваем пачками
 * по 50: большой единый запрос API отвергает (413).
 */
let likesSnapshot = null;
export async function likesPage(limit = 100, cursor = '') {
  const size = Math.min(100, Math.max(1, Number(limit) || 100));
  const offset = Math.max(0, Number(cursor) || 0);
  const uid = await accountUid();
  if (!offset || !likesSnapshot || likesSnapshot.uid !== uid || Date.now()-likesSnapshot.at > 300000) {
    const data = await request('/users/'+encodeURIComponent(uid)+'/likes/tracks');
    const entries = Array.isArray(data?.result?.library?.tracks) ? data.result.library.tracks : [];
    // The library carries like timestamps; /tracks has its own ordering.
    const ordered = entries.map((entry,index)=>({entry,index})).sort((a,b)=>
      (Date.parse(b.entry.timestamp)||0)-(Date.parse(a.entry.timestamp)||0)||a.index-b.index).map(x=>x.entry);
    likesSnapshot = {uid, at:Date.now(), entries:ordered};
  }
  const entries=likesSnapshot.entries.slice(offset,offset+size);
  const chunks=[];
  for(let i=0;i<entries.length;i+=50)chunks.push(entries.slice(i,i+50));
  // Both chunks must succeed: a failed page can be retried without silently losing likes.
  const batches=await Promise.all(chunks.map(async chunk=>{
    const ids=chunk.map(e=>e.albumId ? e.id+':'+e.albumId : String(e.id));
    const data=await request('/tracks?trackIds='+encodeURIComponent(ids.join(',')));
    return Array.isArray(data?.result)?data.result:[];
  }));
  const byId=new Map(batches.flat().map(raw=>[String(raw.id),raw]));
  const items=entries.map(e=>{const raw=byId.get(String(e.id));return raw ? {...mapTrack(raw),likedAt:e.timestamp||null} : null}).filter(Boolean);
  const end=offset+entries.length;
  return {items,total:likesSnapshot.entries.length,nextCursor:end<likesSnapshot.entries.length?String(end):null};
}
export async function likes(limit = 100) {
  const items=[];let cursor='';
  do {const page=await likesPage(Math.min(100,limit-items.length),cursor);items.push(...page.items);cursor=page.nextCursor;} while(cursor&&items.length<limit);
  return items.slice(0,limit);
}

/* ------------------------- категории «Моей волны» ------------------------ */

const STATION_LABELS = {
  personal: 'Персональные',
  genre: 'Жанры',
  mood: 'Настроение',
  activity: 'Занятие',
  epoch: 'Эпоха',
  tempo: 'Темп',
  editorial: 'Подборки',
  'local-language': 'Языки',
  'micro-genre': 'Микро-жанры',
  author: 'Авторские',
  locale: 'Страны',
  other: 'Ещё',
};

// Технические миксы дублируют обычные категории — в интерфейсе они не нужны.
const STATION_SKIP = /^mix-by-/;

let stationsCache = null;

/**
 * Категории станций ротора: жанры, настроения, занятия и т.д.
 * /rotor/stations/list отдаёт ~700 станций, где id — объект {type, tag},
 * поэтому собираем полный id как «type:tag» и группируем по типу.
 */
/* -------------------------------- плейлисты ----------------------------- */

/**
 * Плейлисты пользователя: свои и (если передан owner) чужие.
 * @param {{owner?:string}} [options]
 * @returns {Promise<{items: object[], reason?: string}>}
 */
export async function playlists(options = {}) {
  try {
    const uid = options.owner ? String(options.owner) : await accountUid();
    const data = await request(`/users/${encodeURIComponent(uid)}/playlists/list`);
    const list = Array.isArray(data?.result) ? data.result : [];
    const items = list.map((playlist) => ({
      id: `yandex:${playlist.owner?.uid || uid}:${playlist.kind}`,
      source: 'yandex',
      owner: String(playlist.owner?.uid || uid),
      ownerName: playlist.owner?.name || playlist.owner?.login || null,
      kind: String(playlist.kind),
      title: String(playlist.title || 'Без названия'),
      trackCount: Number(playlist.trackCount) || 0,
      cover: playlist.cover?.uri
        ? `https://${String(playlist.cover.uri).replace('%%', '400x400')}`
        : null,
      description: String(playlist.description || '').slice(0, 300),
      visibility: playlist.visibility || 'private',
      updated: playlist.modified || null,
    }));
    return { items };
  } catch (err) {
    const reason = err?.code === 'AUTH_FAILED' || !cfg.token ? 'NO_TOKEN' : 'UPSTREAM';
    return { items: [], reason };
  }
}

/**
 * Треки плейлиста. Формат id: yandex:owner:kind.
 * @param {string} playlistId
 * @param {number} limit
 */
export async function playlistTracks(playlistId, limit = 300) {
  const parts = String(playlistId || '').replace(/^yandex:/, '').split(':');
  if (parts.length < 2) return { items: [], reason: 'BAD_ID' };
  const [owner, kind] = parts;

  try {
    const data = await request(`/users/${encodeURIComponent(owner)}/playlists/${encodeURIComponent(kind)}?rich=true`);
    const raw = Array.isArray(data?.result?.tracks) ? data.result.tracks : [];
    const items = raw
      .map((entry) => entry?.track || entry)
      .filter(Boolean)
      .map(mapTrack)
      .slice(0, Math.max(1, Math.min(Number(limit) || 300, 1000)));
    return { items };
  } catch (err) {
    return { items: [], reason: err?.code === 'AUTH_FAILED' ? 'NO_TOKEN' : 'UPSTREAM' };
  }
}

export async function stations() {
  if (stationsCache) return stationsCache;

  const data = await request('/rotor/stations/list');
  const list = Array.isArray(data?.result) ? data.result : [];
  const byType = new Map();

  // персональная станция всегда доступна отдельно
  byType.set('personal', [{ id: 'user:onyourwave', name: 'Моя волна', icon: null }]);

  for (const item of list) {
    const station = item?.station || item;
    const idObject = station?.id;
    if (!idObject || typeof idObject !== 'object') continue;
    const type = idObject.type;
    const tag = idObject.tag || (idObject.name ? String(idObject.name) : null);
    if (!type || !tag) continue;
    const id = `${type}:${tag}`;
    if (!byType.has(type)) byType.set(type, []);
    const bucket = byType.get(type);

    if (bucket.some((s) => s.id === id)) continue;
    bucket.push({
      id,
      name: station.name || tag,
      icon: station.icon?.imageUrl ? `https://${String(station.icon.imageUrl).replace('%%', '200x200')}` : null,
    });
  }

  stationsCache = [...byType.entries()]
    .filter(([type, items]) => items.length && !STATION_SKIP.test(type))
    .map(([type, items]) => ({
      type,
      label: STATION_LABELS[type] || type,
      stations: items,
    }))
    .sort((a, b) => (a.type === 'personal' ? -1 : b.type === 'personal' ? 1 : a.label.localeCompare(b.label, 'ru')));

  return stationsCache;
}

const FEEDBACK_TYPES = {
  like: 'like',
  dislike: 'dislike',
  skip: 'skip',
  started: 'trackStarted',
  finished: 'trackFinished',
};

export async function feedback(event) {
  const type = FEEDBACK_TYPES[event?.type];
  if (!type) return { ok: true, skipped: true };
  if (!cfg.token) return { ok: true, skipped: true };

  const station = event.station || DEFAULT_STATION;
  const body = {
    type,
    trackId: String(event.sourceId || event.trackId || ''),
    batchId: event.batchId || '',
    timestamp: new Date().toISOString(),
  };
  if(['skip','finished'].includes(event?.type)&&body.trackId)rotorPositions.set(station,body.trackId.replace(/^ym:|^yandex:/,''));
  // Яндекс требует это поле всегда, иначе 400 «Some parts were not parsed»
  body.totalPlayedSeconds = Math.max(0, Math.round(Number(event.position) || 0));

  try {
    await request(event.radioSessionId?'/rotor/session/'+encodeURIComponent(event.radioSessionId)+'/feedback':`/rotor/station/${encodeURIComponent(station)}/feedback`, { method: 'POST', body:event.radioSessionId?{batchId:body.batchId,event:{type:body.type,trackId:body.trackId,timestamp:body.timestamp,totalPlayedSeconds:body.totalPlayedSeconds}}:body });
    return { ok: true };
  } catch (err) {
    // дизлайк/скип не должен валить UI из-за сетевой ошибки
    logFeedbackFailure(err);
    return { ok: false, error: err.code || 'UPSTREAM' };
  }
}

function logFeedbackFailure(err) {
  console.warn('[yandex] feedback:', err && err.message);
}

/** Служебное: проверить токен и получить 2 трека — используется в doctor-скрипте. */
export async function diagnose() {
  const st = await status();
  if (!st.connected) return { connected: false, error: st.error };
  const found = await search('Мираж', 3).catch((e) => ({ error: e.message }));
  return {
    connected: true,
    user: st.user,
    quality: cfg.quality,
    searchSample: Array.isArray(found) ? found.map((t) => `${t.artists[0]} — ${t.title}`) : found,
  };
}

export async function artistCatalog(name, id, cursor) {
  if (!id) {
    const data=await request('/search?type=artist&text='+encodeURIComponent(name));
    id=data?.result?.artists?.results?.find(a=>a.name?.toLowerCase()===name.toLowerCase())?.id;
  }
  if (!id) return {items:[]};
  const page=Number(cursor)||0;
  const data=await request('/artists/'+encodeURIComponent(id)+'/tracks?page='+page+'&page_size=50');
  const list=data?.result?.tracks||[];
  return {id,items:list.map(mapTrack).filter(Boolean),next:list.length===50?String(page+1):null};
}
