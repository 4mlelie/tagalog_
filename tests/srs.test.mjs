import test from 'node:test';
import assert from 'node:assert/strict';
import { newCard, review, addDays, dueIds, streak, dayString } from '../js/srs.js';
const D = '2026-03-01';

test('Abstände wachsen: 1, 3, dann nach Ease', () => {
  let c = newCard(D); let day = D; const got = [];
  for (let i = 0; i < 5; i++) { c = review(c, 4, day); got.push(c.interval); day = c.due; }
  assert.deepEqual(got, [1, 3, 8, 20, 50]);
});
test('Fehler setzt zurück auf morgen und senkt Ease', () => {
  let c = { ...newCard(D), reps: 4, interval: 20, last: '2026-02-01' };
  c = review(c, 2, D);
  assert.equal(c.reps, 0); assert.equal(c.due, addDays(D, 1)); assert.equal(c.lapses, 1); assert.ok(c.ease < 2.5);
});
test('Zweiter Fehler am selben Tag zählt nicht doppelt', () => {
  const a = review(newCard(D), 1, D); assert.deepEqual(review(a, 1, D), a);
});
test('Richtig nach Fehler am selben Tag: bleibt morgen fällig', () => {
  const c = review(review(newCard(D), 2, D), 4, D); assert.equal(c.due, addDays(D, 1)); assert.equal(c.reps, 0);
});
test('Extra-Übung vor Termin verschiebt nichts', () => {
  const a = review(newCard(D), 4, D); assert.equal(review(a, 4, D).due, a.due); assert.equal(review(a, 4, D).reps, 1);
});
test('Ease bleibt in Grenzen, Intervall höchstens 180', () => {
  let c = newCard(D); let day = D;
  for (let i = 0; i < 20; i++) { c = review(c, 5, day); day = c.due; }
  assert.equal(c.interval, 180); assert.ok(c.ease <= 3);
  for (let i = 0; i < 20; i++) { c = review(c, 1, day); day = c.due; }
  assert.ok(c.ease >= 1.3);
});
test('Datum: Monats-, Jahreswechsel, Zeitumstellung, lokaler Tag', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01'); assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-03-28', 2), '2026-03-30'); assert.equal(dayString(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
test('Fälligkeit und Reihenfolge', () => {
  const cards = { a: { due: D, ease: 2 }, b: { due: '2026-02-20', ease: 2 }, c: { due: '2026-03-02', ease: 2 } };
  assert.deepEqual(dueIds(cards, D, ['a', 'b', 'c', 'x']), ['b', 'a']);
});
test('Serie', () => {
  assert.equal(streak([], D), 0); assert.equal(streak(['2026-02-27', '2026-02-28'], D), 2);
  assert.equal(streak(['2026-02-28', D], D), 2); assert.equal(streak(['2026-02-26'], D), 0);
});
