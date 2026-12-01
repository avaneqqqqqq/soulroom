/**
 * Прямая сеть для всех сервисов: прокси из переменных окружения отключён.
 *
 * Проблема, которую это решает.
 *
 * В профиле Windows (HKCU\Environment) постоянно лежат HTTP_PROXY, HTTPS_PROXY,
 * ALL_PROXY = http://127.0.0.1:7890 и NODE_USE_ENV_PROXY=1. Это настройка VPN/
 * Clash: пока VPN включён — порт 7890 открыт, всё работает. Но когда VPN
 * выключен, порт закрыт, и Node 24 послушно шлёт КАЖДЫЙ запрос в мёртвый
 * прокси:
 *
 *   fetch https://api.music.yandex.net/account/status
 *     -> ECONNREFUSED (connect ECONNREFUSED 127.0.0.1:7890) за 5-9 мс
 *
 * Хуже того, NODE_USE_ENV_PROXY действует не только на fetch, но и на ядро
 * http/https: обычный `https.get()` тоже уходил в 127.0.0.1:7890. Поэтому
 * ломался не один провайдер, а весь сетевой слой: обложки, тексты песен,
 * проверка обновлений, медиа-потоки.
 *
 * Что делаем.
 *
 *   1. Убираем proxy-переменные из окружения процесса — чтобы их не
 *      унаследовал никто (в том числе дочерний процесс сервера).
 *   2. Ставим глобальный dispatcher undici с ПРЯМЫМ агентом. Это работает
 *      даже если переменные остались: проверено, fetch становится прямым.
 *      Снять переменные и понадеяться на это недостаточно — Node создаёт
 *      dispatcher один раз, при первом запросе, и после этого переменные
 *      окружения на него уже не влияют (проверено: удалили переменные —
 *      fetch всё равно идёт в старый прокси).
 *   3. Ставим прямые http.globalAgent / https.globalAgent для ядра.
 *
 * Собственный прокси приложения (server/proxy.mjs, /api/network) при этом НЕ
 * ломается: он применяется точечно, явным `dispatcher: ProxyAgent` только к
 * запросам SoundCloud, а явный dispatcher всегда важнее глобального
 * (проверено: явный ProxyAgent к нерабочему порту даёт ECONNREFUSED, а
 * следующий запрос без него снова идёт напрямую).
 */

import http from 'node:http';
import https from 'node:https';
import { Agent, getGlobalDispatcher, setGlobalDispatcher } from 'undici';

/**
 * Переменные, из-за которых Node уходит в прокси.
 *
 * Оба регистра: на Windows переменные окружения регистронезависимы, но Node
 * читает конкретные имена, а сторонние утилиты могут писать в нижнем регистре.
 * NO_PROXY здесь намеренно нет: она не направляет трафик, а только исключает
 * адреса, и удалять её незачем.
 */
export const PROXY_ENV_NAMES = Object.freeze([
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'NODE_USE_ENV_PROXY',
]);

/** Те же имена в верхнем регистре — для поиска ключей без учёта регистра. */
const PROXY_ENV_SET = new Set(PROXY_ENV_NAMES.map((name) => name.toUpperCase()));

/**
 * Реально существующие сейчас ключи окружения, относящиеся к прокси.
 *
 * Снимать по списку имён НЕЛЬЗЯ. На Windows окружение может содержать два
 * ключа, различающиеся только регистром (`HTTP_PROXY` и `http_proxy`), а поиск
 * в Win32 регистронезависим — значит `delete process.env.HTTP_PROXY` уберёт
 * один ключ, а переменная продолжит читаться из двойника. Проверено на этой
 * машине: после удаления HTTP_PROXY и HTTPS_PROXY они всё ещё были видны,
 * потому что рядом жили http_proxy и https_proxy.
 *
 * Поэтому перечисляем фактические ключи и сверяем их без учёта регистра.
 */
function proxyEnvKeys() {
  return Object.keys(process.env).filter((name) => PROXY_ENV_SET.has(name.toUpperCase()));
}

/** Параметры прямого агента: обычный пул соединений без прокси. */
const DIRECT_AGENT_OPTIONS = {
  connections: 128,
  keepAliveTimeout: 10_000,
  keepAliveMaxTimeout: 60_000,
  connect: { timeout: 15_000 },
};

/** Метка на подменённых глобальных агентах ядра, чтобы не ставить их дважды. */
const CORE_AGENT_MARK = Symbol.for('soulroom.netdirect.coreAgent');

let directAgent = null;

const state = {
  installed: false,
  installedAt: 0,
  reason: '',
  /** Что вычистили из окружения при первой установке: [{name, value}]. */
  neutralized: [],
  /** Что вычистить не удалось (переменная вернулась или защищена). */
  leftover: [],
  /** Настоящий dispatcher после установки: строка для диагностики. */
  dispatcher: 'не установлен',
  coreAgentsDirect: false,
  lastError: null,
};

/** Скрыть логин/пароль прокси в диагностике. */
function maskProxyUrl(value) {
  const text = String(value ?? '');
  try {
    const parsed = new URL(text);
    if (parsed.username || parsed.password) {
      parsed.username = parsed.username ? '•••' : '';
      parsed.password = parsed.password ? '•••' : '';
    }
    return parsed.toString().replace(/\/$/, '');
  } catch {
    // NODE_USE_ENV_PROXY=1 — это не адрес, а флаг: показываем как есть
    return text.length > 80 ? `${text.slice(0, 77)}…` : text;
  }
}

/** Прямой агент undici — единый на процесс. */
function directAgentInstance() {
  if (!directAgent) directAgent = new Agent(DIRECT_AGENT_OPTIONS);
  return directAgent;
}

/**
 * Dispatcher для прямых запросов.
 *
 * Провайдеры передают его явно (`fetch(url, { dispatcher: directDispatcher() })`),
 * чтобы быть прямыми даже если installDirectNetwork() никто не вызвал —
 * например в тесте или в отдельном скрипте.
 */
export function directDispatcher() {
  return directAgentInstance();
}

/** Свои ли сейчас глобальные агенты ядра http/https. */
function coreAgentsInstalled() {
  return Boolean(http.globalAgent?.[CORE_AGENT_MARK] && https.globalAgent?.[CORE_AGENT_MARK]);
}

/** Подменить глобальные агенты ядра на прямые (идемпотентно). */
function installCoreAgents() {
  try {
    if (!http.globalAgent?.[CORE_AGENT_MARK]) {
      const agent = new http.Agent({ keepAlive: true });
      agent[CORE_AGENT_MARK] = true;
      http.globalAgent = agent;
    }
    if (!https.globalAgent?.[CORE_AGENT_MARK]) {
      const agent = new https.Agent({ keepAlive: true });
      agent[CORE_AGENT_MARK] = true;
      https.globalAgent = agent;
    }
    return coreAgentsInstalled();
  } catch (error) {
    state.lastError = (error && error.message) || 'не удалось подменить глобальные агенты';
    return false;
  }
}

/**
 * Сделать сеть прямой. Вызывать первым делом при старте.
 *
 * Идемпотентно: повторный вызов досчищает переменные, если они появились снова,
 * и не пересоздаёт агентов.
 *
 * @param {object} [options]
 * @param {string} [options.reason] — кто вызвал: попадает в диагностику
 * @param {(message:string)=>void} [options.log] — куда написать одну строку
 * @returns {object} отчёт (он же отдаётся в /api/network как envProxy)
 */
export function installDirectNetwork({ reason = 'startup', log = null } = {}) {
  const firstRun = !state.installed;
  const neutralizedNow = [];

  /*
   * Несколько проходов: если переменная существует под двумя регистрами,
   * за один проход снимется только первый ключ, а второй останется. Второй
   * проход добирает его. Цикл ограничен: окружение не бесконечное.
   */
  for (let pass = 0; pass < 4; pass += 1) {
    const keys = proxyEnvKeys();
    if (!keys.length) break;
    for (const name of keys) {
      const value = process.env[name];
      if (value === undefined) continue;
      delete process.env[name];
      neutralizedNow.push({ name, value: maskProxyUrl(value) });
    }
  }

  // Запоминаем, что именно обезвредили, без дублей по имени
  for (const entry of neutralizedNow) {
    if (state.neutralized.some((known) => known.name.toUpperCase() === entry.name.toUpperCase())) continue;
    state.neutralized.push(entry);
  }
  state.leftover = proxyEnvKeys();

  let dispatcherChanged = false;
  try {
    const agent = directAgentInstance();
    if (getGlobalDispatcher() !== agent) {
      setGlobalDispatcher(agent);
      dispatcherChanged = true;
    }
    state.dispatcher = 'undici Agent (direct)';
    state.lastError = null;
  } catch (error) {
    state.dispatcher = 'не установлен';
    state.lastError = (error && error.message) || 'setGlobalDispatcher не удался';
  }

  state.coreAgentsDirect = installCoreAgents();
  state.installed = true;
  if (!state.installedAt) state.installedAt = Date.now();
  state.reason = reason || state.reason;

  const changed = neutralizedNow.length > 0 || dispatcherChanged;
  if (typeof log === 'function' && (firstRun || changed)) {
    const cleaned = neutralizedNow.length
      ? neutralizedNow.map((entry) => `${entry.name}=${entry.value}`).join(', ')
      : 'переменных не было';
    log(
      `[netdirect] сеть напрямую (${reason}): снято ${cleaned}` +
        `${state.leftover.length ? `; не удалось снять: ${state.leftover.join(', ')}` : ''}` +
        `; dispatcher: ${state.dispatcher}; агенты ядра: ${state.coreAgentsDirect ? 'прямые' : 'нет'}`,
    );
    if (state.lastError) log(`[netdirect] предупреждение: ${state.lastError}`);
  }

  return { changed, firstRun, ...envProxyState() };
}

/**
 * Диагностика для /api/network: что с proxy-переменными и куда реально идут запросы.
 */
export function envProxyState() {
  // именно фактические ключи (см. proxyEnvKeys): регистр может быть любым
  const variablesPresent = proxyEnvKeys().map((name) => ({
    name,
    value: maskProxyUrl(process.env[name]),
  }));

  return {
    installed: state.installed,
    installedAt: state.installedAt ? new Date(state.installedAt).toISOString() : null,
    reason: state.reason || null,
    // Прокси-переменные, которые СЕЙЧАС есть в окружении (после установки — пусто)
    variablesPresent,
    // Что было снято при установке
    neutralized: state.neutralized.map((entry) => ({ ...entry })),
    leftover: [...state.leftover],
    dispatcher: state.dispatcher,
    coreAgentsDirect: state.coreAgentsDirect,
    direct: state.installed && variablesPresent.length === 0 && state.dispatcher === 'undici Agent (direct)',
    error: state.lastError,
  };
}
