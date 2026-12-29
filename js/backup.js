// Export/Import als eine JSON-Datei.
// kind 'pack': Aufnahmen, Häkchen/Korrekturen, eigene Sätze (für den Austausch mit Juan)
// kind 'full': zusätzlich Fortschritt und Einstellungen
import * as db from './db.js';
import { state, loadProgress } from './state.js';
import { putRecording, recordedAt } from './audio.js';
import { keyOf } from './text.js';
import { dayString } from './srs.js';

const KV = ['settings', 'days', 'sceneLog', 'introSeen'];

const toB64 = (buf) => {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

export async function exportData(kind) {
  const out = { app: 'tagalog-app', format: 1, kind, created: new Date().toISOString(),
    recordings: (await db.all('recordings')).map((r) => ({ ...r, data: toB64(r.data) })),
    overrides: state.overrides, custom: state.custom };
  if (kind === 'full') {
    out.cards = state.cards;
    out.kv = {};
    for (const k of KV) out.kv[k] = await db.getKV(k);
  }
  return { json: JSON.stringify(out), name: `tagalog-${kind === 'full' ? 'backup' : 'aufnahmen'}-${dayString()}` };
}

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

export function parse(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('Das ist keine gültige Datei aus dieser App.'); }
  if (!isObj(d) || d.app !== 'tagalog-app' || !Array.isArray(d.recordings)) throw new Error('Das ist keine gültige Datei aus dieser App.');
  if (d.format > 1) throw new Error('Die Datei stammt aus einer neueren App-Version. Bitte die App neu laden.');
  // Vor dem ersten Schreiben alles prüfen, damit nie ein halber Import entsteht.
  try {
    d.recordings = d.recordings.map((r) => ({
      key: keyOf(String(r.text)), text: String(r.text), at: Number(r.at) || 1,
      mime: /^audio\/[\w.+-]+/.test(r.mime) ? r.mime : 'audio/wav', data: fromB64(r.data) }));
  } catch { throw new Error('Die Aufnahmen in der Datei sind beschädigt.'); }
  d.custom = (Array.isArray(d.custom) ? d.custom : []).filter((c) => c?.id && c.tl)
    .map((c) => ({ id: String(c.id), tl: String(c.tl), de: String(c.de || ''), img: String(c.img || '💬') }));
  d.overrides = Object.fromEntries(Object.entries(isObj(d.overrides) ? d.overrides : {}).filter(([, o]) => isObj(o)).map(([k, o]) => {
    const c = {};
    if (typeof o.verified === 'boolean') c.verified = o.verified;
    if (typeof o.tl === 'string' && o.tl.trim()) c.tl = o.tl;
    if (typeof o.de === 'string' && o.de.trim()) c.de = o.de;
    return [k, c];
  }));
  if (d.kind === 'full') {
    const day = /^\d{4}-\d\d-\d\d$/;
    d.cards = Object.fromEntries(Object.entries(isObj(d.cards) ? d.cards : {})
      .filter(([, c]) => isObj(c) && day.test(c.due) && [c.reps, c.interval, c.ease].every(Number.isFinite)));
    d.kv = isObj(d.kv) ? d.kv : {};
  }
  return d;
}

/** restore = true ersetzt den Fortschritt; sonst wird nur ergänzt. */
export async function importData(d, restore) {
  let added = 0;
  for (const r of d.recordings) {
    if (r.at > recordedAt(r.key)) { await putRecording(r); added++; }
  }
  if (restore && d.kind === 'full') {
    await db.clear('cards');
    for (const [id, c] of Object.entries(d.cards)) await db.put('cards', { ...c, id });
    await db.clear('custom');
    for (const c of d.custom) await db.put('custom', c);
    for (const k of KV) if (d.kv[k] != null) await db.setKV(k, d.kv[k]);
    await db.setKV('overrides', d.overrides);
    await db.setKV('session', null);
  } else {
    const have = new Set(state.custom.map((c) => c.id));
    for (const c of d.custom) if (!have.has(c.id)) await db.put('custom', c);
    const merged = { ...state.overrides };
    for (const [k, o] of Object.entries(d.overrides)) {
      merged[k] = { ...merged[k], ...o };
      // Ein fremdes „ungeprüft“ löscht kein eigenes Häkchen.
      if (state.overrides[k]?.verified) merged[k].verified = true;
    }
    await db.setKV('overrides', merged);
  }
  await loadProgress();
  return added;
}
