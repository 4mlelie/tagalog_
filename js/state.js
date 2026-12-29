// Zentraler Zustand: Inhalte + Fortschritt. Schreibt jede Änderung sofort in IndexedDB.
import * as db from './db.js';
import { keyOf } from './text.js';
import { newCard, review, dayString } from './srs.js';

const DEFAULTS = { onlyVerified: false, rate: 0.9, voiceFallback: false, useRecognition: true, theme: 'auto' };
export const state = { raw: null, content: null, cards: {}, custom: [], overrides: {}, settings: { ...DEFAULTS },
  days: {}, sceneLog: {}, introSeen: false, phrases: [] };

export const today = () => dayString();

async function json(name) {
  const r = await fetch(`content/${name}.json`);
  if (!r.ok) throw new Error(`content/${name}.json: ${r.status}`);
  return r.json();
}

export async function loadContent() {
  const [items, scenes, pairs, respect] = await Promise.all(['items', 'scenes', 'minimal-pairs', 'respect'].map(json));
  state.raw = { items, scenes: scenes.scenes, speakers: scenes.speakers, pairs, respect };
}

export async function loadProgress() {
  const [cards, custom] = await Promise.all([db.all('cards'), db.all('custom')]);
  state.cards = Object.fromEntries(cards.map(({ id, ...c }) => [id, c]));
  state.custom = custom;
  state.overrides = await db.getKV('overrides', {});
  state.settings = { ...DEFAULTS, ...(await db.getKV('settings', {})) };
  state.days = await db.getKV('days', {});
  state.sceneLog = await db.getKV('sceneLog', {});
  state.introSeen = await db.getKV('introSeen', false);
  rebuild();
}

/** Mischt Dateien, eigene Sätze und Korrekturen/Häkchen zusammen. */
export function rebuild() {
  const reg = new Map();
  const apply = (x, kind, meta = {}) => {
    const srcKey = keyOf(x.tl);
    const o = state.overrides[srcKey] || {};
    const y = { ...x, tl: o.tl || x.tl, de: o.de || x.de, verified: o.verified ?? !!x.verified };
    y.key = keyOf(y.tl);
    if (!reg.has(srcKey)) reg.set(srcKey, { srcKey, key: y.key, tl: y.tl, de: y.de, img: x.img, verified: y.verified, kind, ...meta });
    return y;
  };
  const r = state.raw;
  const items = [
    ...r.items.map((i) => apply(i, 'item')),
    ...state.custom.map((c) => ({ ...apply(c, 'custom', { customId: c.id }), custom: true })),
  ];
  const scenes = r.scenes.map((s) => ({ ...s, lines: s.lines.map((l) => apply(l, 'line', { scene: s.title })) }));
  const sides = (o, a, b, kind) => {
    const x = apply({ verified: o.verified, ...o[a] }, kind);
    const y = apply({ verified: o.verified, ...o[b] }, kind);
    return { ...o, [a]: x, [b]: y, verified: x.verified && y.verified };
  };
  const drills = r.respect.drills.map((d) => sides(d, 'polite', 'casual', 'respect'));
  const pairs = r.pairs.map((p) => sides(p, 'a', 'b', 'pair'));
  state.content = { items, scenes, pairs, speakers: r.speakers, respect: { persons: r.respect.persons, drills } };
  state.phrases = [...reg.values()];
}

export const item = (id) => state.content.items.find((i) => i.id === id);
export const scene = (id) => state.content.scenes.find((s) => s.id === id);

export async function grade(id, g) {
  const c = review(state.cards[id] || newCard(today()), g, today());
  state.cards[id] = c;
  await db.put('cards', { id, ...c });
}

export async function setOverride(srcKey, patch) {
  state.overrides[srcKey] = { ...state.overrides[srcKey], ...patch };
  await db.setKV('overrides', state.overrides);
  rebuild();
}

export async function setSetting(k, v) {
  state.settings[k] = v;
  await db.setKV('settings', state.settings);
}

export async function saveCustom({ id, tl, de, img, verified }) {
  const rec = { id: id || `own-${Date.now().toString(36)}`, tl, de, img: img || '💬' };
  await db.put('custom', rec);
  state.custom = [...state.custom.filter((c) => c.id !== rec.id), rec];
  await setOverride(keyOf(tl), { verified: !!verified });
  return rec;
}

export async function removeCustom(id) {
  await db.del('custom', id);
  await db.del('cards', id);
  delete state.cards[id];
  state.custom = state.custom.filter((c) => c.id !== id);
  rebuild();
}

export async function finishDay(info) {
  const d = today();
  state.days[d] = { sessions: (state.days[d]?.sessions || 0) + 1, fresh: (state.days[d]?.fresh || 0) + info.fresh };
  await db.setKV('days', state.days);
}

export async function logScene(id) {
  state.sceneLog[id] = today();
  await db.setKV('sceneLog', state.sceneLog);
}

export const learnedCount = () => state.content.items.filter((i) => state.cards[i.id]).length;
