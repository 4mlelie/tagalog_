import test from 'node:test';
import assert from 'node:assert/strict';
import { content, items } from './load.mjs';
import { buildSession } from '../js/session.js';
import { newCard, review, addDays, isDue } from '../js/srs.js';
import { compareSpeech, gapIn, keyOf } from '../js/text.js';

const D = '2026-03-01';
const count = (s, t) => s.filter((x) => x.type === t).length;
const freshOf = (s) => s.filter((x) => x.type === 'scene').flatMap((x) => x.ids);

test('Tag 1: Szene, 3–5 neue, Hören, Minimalpaar, Lücke, Respekt, Sprechen', () => {
  const s = buildSession({ content, cards: {}, today: D });
  assert.equal(s[0].type, 'scene'); assert.ok(freshOf(s).length >= 3 && freshOf(s).length <= 5);
  for (const t of ['pick', 'pair', 'cloze', 'respect', 'speak']) assert.ok(count(s, t) >= 1, t);
  assert.ok(s.at(-1).replay);
});

test('Simulation 60 Tage: 5–8 Wiederholungen, 3–5 neue, alles wird gelernt, kein Stau', () => {
  for (let start = 1; start <= 30; start++) simulate(start * 7919);
});
function simulate(start) {
  const cards = {}; const sceneLog = {}; let seed = start; let maxDue = 0; let paused = 0; let doneDay = 0;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 60; n++) {
    const today = addDays(D, n);
    const s = buildSession({ content, cards, today, sceneLog, rng });
    const fresh = freshOf(s);
    const open = items.filter((i) => !cards[i.id]).length;
    maxDue = Math.max(maxDue, items.filter((i) => cards[i.id] && isDue(cards[i.id], today)).length);
    if (n) { const r = s.findIndex((x) => x.type === 'scene'); assert.ok(r >= Math.min(5, items.length - open) && r <= 8, `Tag ${n}: ${r}`); }
    if (open && !fresh.length) paused++;
    else if (open >= 3) assert.ok(fresh.length >= 3 && fresh.length <= 5, `Tag ${n}: ${fresh.length} neue, offen ${open}, max ${maxDue}, ${JSON.stringify(s.filter((x) => x.type === "scene"))}`);
    assert.ok(s.length >= 9 && s.length <= 26, `Tag ${n}: ${s.length} Schritte`);
    for (const x of s) {
      if (x.sceneId && x.type === 'scene') sceneLog[x.sceneId] = today;
      if (x.shadow || !['pick', 'cloze', 'speak'].includes(x.type)) { if (x.type === 'pair' || x.type === 'respect') { const k = `${x.type}:${x.id}`; cards[k] = review(cards[k] || newCard(today), 4, today); } continue; }
      cards[x.id] = review(cards[x.id] || newCard(today), rng() < 0.85 ? 4 : 2, today);
    }
    if (!doneDay && items.every((i) => cards[i.id])) doneDay = n + 1;
  }
  if (start === 7919) console.log(`alle Wörter eingeführt an Tag ${doneDay}, max. fällig ${maxDue}, Tage ohne Neues ${paused}`);
  assert.ok(doneDay && doneDay < 40); assert.ok(maxDue < 35);
  assert.equal(new Set(Object.keys(cards).filter((k) => k.startsWith('pair:'))).size, content.pairs.length);
}

test('Ohne Ton keine Minimalpaare; ohne Aufnahme keine Betonungspaare', () => {
  assert.equal(count(buildSession({ content, cards: {}, today: D, hasAudio: () => false }), 'pair'), 0);
  const only = { ...content, pairs: content.pairs.filter((p) => p.needsRecording) };
  assert.equal(count(buildSession({ content: only, cards: {}, today: D, hasAudio: (t, rec) => !rec }), 'pair'), 0);
});
test('Nur verifizierte: leer ohne Häkchen, sonst nur geprüfte', () => {
  assert.equal(buildSession({ content, cards: {}, today: D, onlyVerified: true }).length, 0);
  const some = { ...content, items: items.map((i, n) => ({ ...i, verified: n < 3 })) };
  const s = buildSession({ content: some, cards: {}, today: D, onlyVerified: true });
  assert.ok(s[0].mini); assert.ok(s.every((x) => !['pair', 'respect', 'cloze'].includes(x.type)));
  assert.ok(s.filter((x) => x.id).every((x) => items.slice(0, 3).some((i) => i.id === x.id)));
});
test('Eigene Sätze kommen zuerst', () => {
  const c = { ...content, items: [...items, { id: 'own-1', tl: 'Halika dito!', de: 'x', img: '💬', custom: true }] };
  assert.deepEqual(buildSession({ content: c, cards: {}, today: D })[0], { type: 'scene', mini: true, ids: ['own-1'] });
});
test('Zweite Runde bringt nichts Neues', () => {
  const cards = Object.fromEntries(items.slice(0, 5).map((i) => [i.id, review(newCard(D), 4, D)]));
  assert.equal(freshOf(buildSession({ content, cards, today: D, allowNew: false, sceneLog: { pagdating: D } })).length, 0);
});

test('Sprachvergleich ist locker, aber merkt fehlendes po', () => {
  const st = (t, ...a) => compareSpeech(t, a).status;
  assert.equal(st('Kumusta po kayo?', 'kamusta po kayo'), 'good'); assert.equal(st("'Di ba?", 'diba'), 'good');
  assert.equal(st('Salamat po', 'salamat'), 'almost'); assert.equal(st('Salamat po', 'xx', 'Salamat Po!'), 'good');
  assert.equal(st('Opo', 'oo'), 'retry'); assert.equal(st('Busog na po ako', 'good morning'), 'retry'); assert.equal(st('Tubig', ''), 'retry');
});
test('Schlüssel und Lücken', () => {
  assert.equal(keyOf('Salamat po!'), keyOf('salamat po')); assert.notEqual(keyOf('bása'), keyOf('basâ'));
  assert.notEqual(keyOf('Talaga?'), keyOf('Talaga')); assert.equal(keyOf('’Di ba?'), keyOf("'Di ba?"));
  assert.deepEqual(gapIn('Opo, gutom na po ako!', 'Opo'), { before: '', after: ', gutom na po ako!' });
  assert.equal(gapIn('Oo naman!', 'Oo naman'), null); assert.equal(gapIn('Opong', 'Opo'), null);
});
