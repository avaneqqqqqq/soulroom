/**
 * Тесты прямой сети (server/netdirect.mjs) и устойчивости провайдера Яндекса.
 *
 * Что доказываем.
 *
 *   1. С proxy-переменными из HKCU\Environment (HTTP_PROXY/HTTPS_PROXY/
 *      ALL_PROXY=http://127.0.0.1:7890, NODE_USE_ENV_PROXY=1) Node 24 уводит в
 *      закрытый прокси ДАЖЕ запрос к локальному адресу: ECONNREFUSED за
 *      считанные миллисекунды. Это воспроизведение исходной поломки.
 *   2. После installDirectNetwork() тот же процесс с теми же переменными
 *      получает 200. Переменные сняты, dispatcher прямой.
 *   3. Провайдер Яндекса с proxy-переменными в окружении всё равно успешно
 *      отвечает (метаданные идут напрямую), а мусорный хост (HTML вместо JSON)
 *      считается отказом, и пул переходит на следующий. DoH при этом не
 *      используется ни разу — это проверяется счётчиками routeStats().
 *   4. Повторный installDirectNetwork() идемпотентен, но досчищает переменные,
 *      если их вернули.
 *   5. Явный ProxyAgent (это то, чем пользуется server/proxy.mjs для
 *      SoundCloud) по-прежнему важнее глобального прямого dispatcher'а —
 *      то есть собственная настройка прокси приложения не сломана.
 *
 * Тесты 1-5 сеть не требуют: локальные серверы поднимаются здесь же.
 * Последний тест — необязательный, к настоящему api.music.yandex.net; он
 * пропускается с явным сообщением, если прямого выхода в интернет нет.
 */

import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ProxyAgent } from 'undici';

import { PROXY_ENV_NAMES, envProxyState, installDirectNetwork } from './netdirect.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NETDIRECT_URL = pathToFileURL(path.join(HERE, 'netdirect.mjs')).href;
const ROUTE_URL = pathToFileURL(path.join(HERE, 'yandex-route.mjs')).href;
const PROVIDER_URL = pathToFileURL(path.join(HERE, 'providers', 'yandex.mjs')).href;

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'soulroom-netdirect-'));
const servers = [];

after(() => {
  for (const server of servers) {
    try { server.close(); } catch { /* уже закрыт */ }
  }
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* не критично */ }
});

/* ------------------------------ помощники -------------------------------- */

/** Свободный порт: слушаем 0 и сразу закрываем. */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = http.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** Локальный сервер на 127.0.0.1:0, возвращает {url, server}. */
function startServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      servers.push(server);
      resolve({ url: `http://127.0.0.1:${server.address().port}`, server });
    });
  });
}

/**
 * Окружение как на машине пользователя: proxy-переменные + NODE_USE_ENV_PROXY.
 * NO_PROXY намеренно НЕ задаём — иначе Node обошёл бы прокси для localhost и
 * воспроизведение потеряло бы смысл.
 */
function poisonedEnv(proxyPort) {
  const env = { ...process.env };
  for (const name of PROXY_ENV_NAMES) delete env[name];
  delete env.NO_PROXY;
  delete env.no_proxy;
  const proxy = `http://127.0.0.1:${proxyPort}`;
  return {
    ...env,
    HTTP_PROXY: proxy,
    HTTPS_PROXY: proxy,
    ALL_PROXY: proxy,
    http_proxy: proxy,
    https_proxy: proxy,
    all_proxy: proxy,
    NODE_USE_ENV_PROXY: '1',
  };
}

/**
 * Запустить отдельный процесс Node с кодом из файла.
 *
 * Важно: запуск АСИНХРОННЫЙ. spawnSync заблокировал бы цикл событий теста, а в
 * нём живут локальные серверы, к которым обращается дочерний процесс —
 * получился бы взаимный клинч до таймаута.
 *
 * Результат дочерний процесс пишет в файл, а stdout/stderr не перехватываем:
 * в ограниченных песочницах перехват вывода через pipe запрещён, и тест падал
 * бы с EPERM вместо настоящей проверки.
 */
function runChild(source, env, { timeout = 60_000 } = {}) {
  const dir = fs.mkdtempSync(path.join(scratch, 'case-'));
  const script = path.join(dir, 'child.mjs');
  const outFile = path.join(dir, 'result.json');
  const wrapped = `
import fs from 'node:fs';
const out = ${JSON.stringify(outFile)};
const payload = { ok: false };
try {
${source}
  payload.ok = true;
} catch (error) {
  payload.ok = false;
  payload.error = {
    message: String((error && error.message) || error),
    code: (error && error.code) || (error && error.cause && error.cause.code),
    cause: error && error.cause ? String(error.cause.message || error.cause.code || error.cause) : null,
  };
}
try { fs.writeFileSync(out, JSON.stringify(payload)); } catch {}
`;
  fs.writeFileSync(script, wrapped, 'utf8');

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      env,
      cwd: HERE,
      stdio: ['ignore', 'ignore', 'ignore'],
      windowsHide: true,
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeout);
    if (typeof timer.unref === 'function') timer.unref();

    const finish = (status, signal) => {
      clearTimeout(timer);
      let payload = null;
      try { payload = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch { /* файла нет — процесс упал */ }
      resolve({ payload, status, signal, timedOut });
    };
    child.once('error', () => finish(null, null));
    child.once('close', (status, signal) => finish(status, signal));
  });
}

/** Недоступный адрес: заведомо закрытый порт. */
async function closedPortAddress() {
  return `127.0.0.1:${await freePort()}`;
}

/* -------------------------------- тесты ---------------------------------- */

test('proxy env отправляет в закрытый прокси даже запрос к локальному адресу (воспроизведение поломки)', async () => {
  const origin = await startServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });
  const proxyPort = await freePort();

  const child = await runChild(
    `
  const response = await fetch(${JSON.stringify(`${origin.url}/ping`)});
  payload.status = response.status;
  payload.body = await response.text();
`,
    poisonedEnv(proxyPort),
  );

  assert.ok(child.payload, `процесс должен был записать результат (status=${child.status} signal=${child.signal} timedOut=${child.timedOut})`);
  assert.equal(child.payload.ok, false, 'с proxy-переменными запрос обязан упасть');
  assert.equal(child.payload.error.code, 'ECONNREFUSED');
  assert.match(
    `${child.payload.error.message} ${child.payload.error.cause || ''}`,
    new RegExp(String(proxyPort)),
    `сообщение должно указывать на закрытый порт прокси ${proxyPort}: ${JSON.stringify(child.payload.error)}`,
  );
});

test('после installDirectNetwork() тот же запрос с теми же proxy-переменными отдаёт 200', async () => {
  const origin = await startServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });
  const proxyPort = await freePort();

  const child = await runChild(
    `
  const netdirect = await import(${JSON.stringify(NETDIRECT_URL)});
  payload.report = netdirect.installDirectNetwork({ reason: 'test' });
  const response = await fetch(${JSON.stringify(`${origin.url}/ping`)});
  payload.status = response.status;
  payload.body = await response.text();
  payload.after = netdirect.envProxyState();
`,
    poisonedEnv(proxyPort),
  );

  assert.ok(child.payload, `дочерний процесс не отдал результат: status=${child.status} signal=${child.signal} timedOut=${child.timedOut}`);
  assert.equal(child.payload.ok, true, `ошибка: ${JSON.stringify(child.payload.error)}`);
  assert.equal(child.payload.status, 200);
  assert.deepEqual(JSON.parse(child.payload.body), { ok: true, path: '/ping' });

  // переменные сняты, dispatcher прямой, ядро http/https тоже прямое
  assert.deepEqual(child.payload.after.variablesPresent, [], 'proxy-переменные должны быть сняты');
  assert.equal(child.payload.after.dispatcher, 'undici Agent (direct)');
  assert.equal(child.payload.after.coreAgentsDirect, true);
  assert.equal(child.payload.after.direct, true);
  const names = child.payload.report.neutralized.map((entry) => entry.name);
  for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NODE_USE_ENV_PROXY']) {
    assert.ok(names.includes(name), `должно быть снято ${name}: ${names.join(', ')}`);
  }
});

test('провайдер Яндекса с proxy env идёт напрямую, пропускает HTML-хост и не трогает DoH', async () => {
  // «мусорный» хост: 200 с HTML вместо JSON — так ведёт себя живой, но не
  // настроенный прокси. Должен считаться отказом, а не концом запроса.
  const htmlHost = await startServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!DOCTYPE html><html><body>proxy error</body></html>');
  });

  // «настоящий» API
  const apiHost = await startServer((req, res) => {
    const send = (value) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (req.url.startsWith('/account/status')) {
      send({ result: { account: { uid: 2034117150, login: 'probe', displayName: 'probe' } } });
      return;
    }
    if (req.url.startsWith('/search')) {
      send({
        result: {
          tracks: {
            results: [
              {
                id: '111',
                title: 'Тестовый трек',
                durationMs: 180000,
                artists: [{ id: '222', name: 'Тестовый исполнитель' }],
                albums: [{ title: 'Тестовый альбом', coverUri: 'avatars.yandex.net/x/%%' }],
              },
            ],
          },
        },
      });
      return;
    }
    if (req.url.startsWith('/get-file-info')) {
      send({ result: { downloadInfo: { url: `${apiHost.url}/audio/mp3`, codec: 'mp3', bitrate: 320 } } });
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"error":"not found"}');
  });

  const proxyPort = await freePort();
  const env = {
    ...poisonedEnv(proxyPort),
    // первым в пуле — мусорный хост, вторым — рабочий API
    YANDEX_API_BASE: `${htmlHost.url},${apiHost.url}`,
  };

  const child = await runChild(
    `
  const netdirect = await import(${JSON.stringify(NETDIRECT_URL)});
  netdirect.installDirectNetwork({ reason: 'test' });
  const route = await import(${JSON.stringify(ROUTE_URL)});
  const provider = await import(${JSON.stringify(PROVIDER_URL)});
  route.resetRouteStats();
  provider.configure({ token: 'test-token' });
  payload.status = await provider.status();
  const found = await provider.search('probe', 2);
  payload.found = found.map((item) => ({ id: item.id, title: item.title, artists: item.artists }));
  const stream = await provider.stream('111');
  payload.stream = { url: stream.url, contentType: stream.contentType };
  payload.route = route.routeStats();
  payload.env = netdirect.envProxyState();
`,
    env,
  );

  assert.ok(child.payload, `дочерний процесс не отдал результат: status=${child.status} signal=${child.signal} timedOut=${child.timedOut}`);
  assert.equal(child.payload.ok, true, `ошибка: ${JSON.stringify(child.payload.error)}`);

  // статус получен с РАБОЧЕГО хоста, хотя первым в пуле шёл HTML
  assert.deepEqual(child.payload.status, { connected: true, user: 'probe' });

  assert.equal(child.payload.found.length, 1);
  assert.equal(child.payload.found[0].title, 'Тестовый трек');
  assert.deepEqual(child.payload.found[0].artists, ['Тестовый исполнитель']);

  assert.equal(child.payload.stream.contentType, 'audio/mpeg');
  assert.match(child.payload.stream.url, new RegExp(`^${apiHost.url}`));

  // DoH не использовался ни разу: API ходит только напрямую
  assert.equal(child.payload.route.dohLookups, 0, 'DoH-резолвов быть не должно');
  assert.equal(child.payload.route.musicCalls, 0, 'медиа-маршрут к API не применяется');
  assert.deepEqual(child.payload.env.variablesPresent, []);
});

test('закрытый хост в пуле не превращается в «не-JSON ответ» и не подвешивает запрос', async () => {
  // Первый хост пула заведомо мёртв. Пул обязан пойти дальше: либо дойти до
  // настоящего API (и получить 401 на тестовый токен), либо честно сказать
  // «недоступна», если сети нет вовсе. Чего быть НЕ должно — сообщения
  // «вернула не-JSON ответ», из-за которого раньше запрос заканчивался,
  // не попробовав остальные адреса.
  const closed = await freePort();
  const env = {
    ...poisonedEnv(await freePort()),
    YANDEX_API_BASE: `http://127.0.0.1:${closed}`,
  };

  const child = await runChild(
    `
  const netdirect = await import(${JSON.stringify(NETDIRECT_URL)});
  netdirect.installDirectNetwork({ reason: 'test' });
  const provider = await import(${JSON.stringify(PROVIDER_URL)});
  provider.configure({ token: 'test-token' });
  payload.status = await provider.status();
`,
    env,
    { timeout: 90_000 },
  );

  assert.ok(child.payload, `дочерний процесс не отдал результат: status=${child.status} signal=${child.signal} timedOut=${child.timedOut}`);
  assert.equal(child.payload.ok, true, `ошибка: ${JSON.stringify(child.payload.error)}`);
  assert.equal(child.payload.status.connected, false);
  assert.ok(
    ['UPSTREAM', 'AUTH_FAILED'].includes(child.payload.status.error),
    `неожиданный код: ${JSON.stringify(child.payload.status)}`,
  );
  assert.doesNotMatch(String(child.payload.status.message), /не-JSON/i);
});

test('installDirectNetwork() идемпотентен и досчищает вернувшиеся переменные', () => {
  const first = installDirectNetwork({ reason: 'test-in-process' });
  assert.equal(first.firstRun, true);
  assert.deepEqual(first.variablesPresent, []);
  assert.equal(first.dispatcher, 'undici Agent (direct)');

  const second = installDirectNetwork({ reason: 'test-in-process-again' });
  assert.equal(second.firstRun, false);
  assert.equal(second.changed, false, 'повторный вызов ничего не меняет');

  // кто-то вернул переменные — установка обязана их снять снова
  process.env.HTTP_PROXY = 'http://127.0.0.1:7890';
  process.env.NODE_USE_ENV_PROXY = '1';
  const third = installDirectNetwork({ reason: 'test-reappeared' });
  assert.equal(third.changed, true);
  assert.deepEqual(third.variablesPresent, []);
  assert.ok(envProxyState().neutralized.some((entry) => entry.name === 'HTTP_PROXY'));

  // пароли прокси в диагностику не попадают
  process.env.HTTPS_PROXY = 'http://user:secret@127.0.0.1:7890';
  const masked = installDirectNetwork({ reason: 'test-mask' });
  assert.ok(!JSON.stringify(masked).includes('secret'), 'пароль прокси не должен попадать в диагностику');
});

test('явный ProxyAgent по-прежнему важнее глобального прямого dispatcher’а (настройка прокси приложения цела)', async () => {
  installDirectNetwork({ reason: 'test-proxy-priority' });
  const origin = await startServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('pong');
  });
  const proxyPort = await freePort();

  // явный прокси к закрытому порту — запрос обязан уйти в прокси и упасть
  const viaProxy = await (async () => {
    try {
      await fetch(`${origin.url}/ping`, { dispatcher: new ProxyAgent({ uri: `http://127.0.0.1:${proxyPort}` }) });
      return null;
    } catch (error) {
      return error;
    }
  })();
  assert.ok(viaProxy, 'запрос через явный ProxyAgent должен падать: прокси закрыт');
  assert.match(String(viaProxy.cause?.code || viaProxy.code || viaProxy.name), /ECONNREFUSED|UND_ERR/);

  // а без явного dispatcher’а тот же запрос идёт напрямую
  const response = await fetch(`${origin.url}/ping`);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'pong');
});

test('прямой доступ к настоящему API Яндекса после installDirectNetwork()', async (t) => {
  installDirectNetwork({ reason: 'test-real-api' });

  const url = 'https://api.music.yandex.net/account/status';
  let probe = null;
  let failure = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      probe = await fetch(url, {
        headers: { 'X-Yandex-Music-Client': 'YandexMusicWebNext/1.0.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      break;
    } catch (error) {
      failure = error;
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }

  if (!probe) {
    t.skip(`прямого выхода в интернет нет (${failure?.cause?.code || failure?.name}) — проверка пропущена`);
    return;
  }

  // без токена сервис обязан ответить JSON-ошибкой 401, а не «не-JSON»
  assert.ok([200, 401, 403].includes(probe.status), `неожиданный код ответа: ${probe.status}`);
  const text = await probe.text();
  assert.doesNotThrow(() => JSON.parse(text), `ответ не JSON: ${text.slice(0, 120)}`);
});
