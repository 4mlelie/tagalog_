// Prüft die Inhaltsdateien – nach jeder Änderung in /content laufen lassen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { content, items, scenes, pairs, respect } from './load.mjs';
import { findCloze, distractors } from '../js/session.js';
import { keyOf } from '../js/text.js';

const uniq = (a, what) => assert.equal(new Set(a).size, a.length, `doppelt: ${what} ${a.filter((x, i) => a.indexOf(x) !== i)}`);
test('Pflichtfelder und eindeutige IDs/Bilder/Texte', () => {
  for (const i of items) for (const f of ['id', 'tl', 'de', 'img']) assert.ok(i[f], `${i.id}: ${f} fehlt`);
  uniq(items.map((i) => i.id), 'id'); uniq(items.map((i) => i.img), 'img'); uniq(items.map((i) => keyOf(i.tl)), 'tl');
  uniq(scenes.scenes.map((s) => s.id), 'Szene'); uniq(pairs.map((p) => p.id), 'Paar');
});
test('Alles trägt verified: true/false', () => {
  for (const x of [...items, ...scenes.scenes.flatMap((s) => s.lines), ...pairs, ...respect.drills]) assert.equal(typeof x.verified, 'boolean', x.tl || x.id);
});
test('Szenen: 2–4 Zeilen, bekannte Sprecher, jedes Wort kommt genau einmal neu und wirklich vor', () => {
  const ids = new Set(items.map((i) => i.id)); const all = scenes.scenes.flatMap((s) => s.introduces);
  uniq(all, 'introduces'); assert.deepEqual([...ids].filter((i) => !all.includes(i)), []);
  for (const s of scenes.scenes) {
    assert.ok(s.lines.length >= 2 && s.lines.length <= 4, s.id);
    for (const l of s.lines) assert.ok(scenes.speakers[l.who], `${s.id}: ${l.who}`);
    for (const id of s.introduces) {
      assert.ok(ids.has(id), id);
      const tl = items.find((i) => i.id === id).tl;
      assert.ok(findCloze({ tl }, [s]), `„${tl}“ steht nicht in Szene ${s.id}`);
    }
  }
});
test('Für jedes Wort gibt es 3 eindeutige Ablenker', () => {
  for (const i of items) for (let n = 0; n < 20; n++) assert.equal(distractors(i, items, 3).length, 3, i.id);
});
test('Respekt-Übungen verweisen auf Wörter, Bilder existieren', () => {
  for (const d of respect.drills) { assert.ok(items.some((i) => i.id === d.item), d.id); assert.ok(d.polite.tl && d.casual.tl); }
  for (const p of JSON.stringify(content).match(/assets\/[^"]+/g)) assert.ok(existsSync(new URL(`../${p}`, import.meta.url)), p);
});
test('Service Worker kennt alle Module', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const m of ['theme', 'app', 'audio', 'backup', 'db', 'exercises', 'session', 'speech', 'srs', 'state', 'text', 'ui']) assert.ok(sw.includes(`js/${m}.js`), m);
});
