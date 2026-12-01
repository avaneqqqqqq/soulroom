/**
 * Локальный кэш библиотеки и волны (вариант «Д»).
 *
 * Что кэшируем: избранное по сервисам и последние партии волны. Если сервис
 * недоступен (например, из РФ), приложение показывает ранее загруженное вместо
 * пустого экрана и помечает данные как «сохранённые».
 *
 * Логика простая: при успешном ответе кладём результат на диск; при ошибке
 * отдаём последнее сохранённое с пометкой stale=true и временем снимка.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // месяц: дольше — уже неактуально

let file = null;
let state = { likes: {}, wave: {} };

export function configure({ dataDir } = {}) {
  const dir = dataDir || process.env.PLAYER_DATA_DIR || path.join(HERE, '..', 'data');
  file = path.join(dir, 'library-cache.json');
  try {
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      state = {
        likes: raw && typeof raw.likes === 'object' ? raw.likes : {},
        wave: raw && typeof raw.wave === 'object' ? raw.wave : {},
      };
    }
  } catch { /* битый кэш просто игнорируем */ }
}

function save() {
  if (!file) return;
  try {
    fs.writeFileSync(file, JSON.stringify(state), 'utf8');
  } catch { /* кэш не критичен */ }
}

const fresh = (entry) => entry && Array.isArray(entry.items) && Date.now() - (entry.at || 0) < MAX_AGE_MS;

/** Сохранить избранное сервиса. */
export function saveLikes(source, items, {append=false,complete=true}={}) {
  if (!Array.isArray(items)) return;
  const previous=state.likes[source]?.items||[];
  const merged=append ? [...previous,...items] : complete ? items : [...items,...previous];
  state.likes[source] = { at: Date.now(), items: [...new Map(merged.map(t=>[t.id,t])).values()] };
  save();
}

/** Последнее сохранённое избранное сервиса. */
export function loadLikes(source) {
  const entry = state.likes[source];
  if (!fresh(entry)) return null;
  return { items: entry.items, at: entry.at, stale: true };
}

/** Сохранить партию волны (для одной станции и набора источников). */
export function saveWave(key, items, station = null) {
  if (!Array.isArray(items) || !items.length) return;

  /*
   * Копим новые треки, но СТАРЫЕ отодвигаем в конец.
   *
   * Раньше свежая сборка дописывалась в хвост общей кучи, а читали мы
   * всегда её начало — поэтому «обновить волну» ничего не меняло: первые
   * двадцать треков были одни и те же. Теперь свежие идут первыми,
   * прежние остаются запасом, когда новых мало.
   */
  const previous = state.wave[key];
  const merged = [];
  const seen = new Set();

  for (const track of items) {
    const id = track?.id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(track);
  }
  for (const track of Array.isArray(previous?.items) ? previous.items : []) {
    const id = track?.id;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(track);
    if (merged.length >= 120) break;
  }

  state.wave[key] = { at: Date.now(), station: station || previous?.station || null, items: merged };
  save();
}

/** Последняя сохранённая лента. */
export function loadWave(key) {
  const entry = state.wave[key];
  if (!fresh(entry)) return null;
  return { items: entry.items, station: entry.station, at: entry.at, stale: true };
}

export function stats() {
  return {
    likesSources: Object.keys(state.likes).length,
    waveKeys: Object.keys(state.wave).length,
    file,
  };
}
