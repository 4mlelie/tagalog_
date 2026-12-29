// Stellt die tägliche Sitzung zusammen. Reine Funktionen (testbar, ohne DOM).
import { dueIds, isDue } from './srs.js';
import { gapIn, bare } from './text.js';

export function shuffle(list, rng = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Ablenker: nie gleiche Gruppe, nie gleiches Bild, nie gleicher Text. Bekannte zuerst. */
export function distractors(item, pool, n, known = () => true, rng = Math.random) {
  const out = [];
  const mixed = shuffle(pool, rng);
  for (const c of [...mixed.filter(known), ...mixed.filter((x) => !known(x))]) {
    if (out.length === n) break;
    const clash = [item, ...out].some((o) => o.id === c.id || o.img === c.img || bare(o.tl) === bare(c.tl)
      || (o.group && o.group === c.group));
    if (!clash) out.push(c);
  }
  return out;
}

export function newLimit(dueCount) {
  if (dueCount > 24) return 0; // großer Rückstand: erst mal nur wiederholen
  if (dueCount > 15) return 3;
  if (dueCount > 8) return 4;
  return 5;
}

/** Findet eine Szenenzeile, in der das Wort als Lücke funktioniert. */
export function findCloze(item, scenes, seenScene = () => true) {
  for (const s of scenes) {
    if (!seenScene(s)) continue;
    const line = s.lines.findIndex((l) => gapIn(l.tl, item.tl));
    if (line >= 0) return { sceneId: s.id, line };
  }
  return null;
}

export function buildSession({ content, cards, today, onlyVerified = false, hasAudio = () => true,
  sceneLog = {}, allowNew = true, rng = Math.random }) {
  const ok = (x) => !onlyVerified || x.verified;
  const items = content.items.filter(ok);
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const scenes = content.scenes.filter((s) => s.lines.every(ok));
  const known = (i) => !!cards[i.id];
  const steps = [];

  // 1. Wiederholungen: 5–8 fällige, notfalls mit Extra-Übung auf 5 aufgefüllt
  const ids = items.map((i) => i.id);
  const due = dueIds(cards, today, ids);
  const reviews = due.slice(0, 8);
  if (reviews.length < 5) {
    const extra = ids.filter((id) => cards[id] && !reviews.includes(id))
      .sort((a, b) => cards[a].ease - cards[b].ease || cards[a].due.localeCompare(cards[b].due));
    reviews.push(...extra.slice(0, 5 - reviews.length));
  }

  // 2. Neues: eigene Sätze zuerst (max. 2 pro Tag), dann der Reihe nach aus Szenen
  let left = allowNew ? newLimit(due.length) : 0;
  const fresh = [];
  const blocks = [];
  const mini = (list) => blocks.push({ type: 'scene', mini: true, ids: list.map((i) => i.id) });
  if (left) {
    const own = items.filter((i) => i.custom && !known(i)).slice(0, 2);
    if (own.length) { mini(own); fresh.push(...own); left -= own.length; }
    for (const s of content.scenes) {
      if (left <= 0 || fresh.length >= 3) break;
      const open = s.introduces.map((id) => byId[id]).filter((i) => i && !known(i));
      if (!open.length) continue;
      // so aufteilen, dass kein einzelner Rest für morgen bleibt
      const take = open.length <= left || (left >= 3 && open.length === 4) ? open.length
        : open.length - left < 3 ? Math.min(left, Math.ceil(open.length / 2)) : left;
      const chosen = open.slice(0, take);
      if (scenes.includes(s)) blocks.push({ type: 'scene', sceneId: s.id, ids: chosen.map((i) => i.id) });
      else mini(chosen);
      fresh.push(...chosen);
      left -= take;
    }
    // Szenen-Wörter ohne Szene (z. B. selbst in items.json ergänzt)
    if (left > 0 && fresh.length < 3) {
      const placed = new Set(content.scenes.flatMap((s) => s.introduces));
      const loose = items.filter((i) => !i.custom && !known(i) && !placed.has(i.id)).slice(0, left);
      if (loose.length) { mini(loose); fresh.push(...loose); }
    }
  }
  const seenScene = (s) => sceneLog[s.id] || blocks.some((b) => b.sceneId === s.id);
  if (!blocks.length) {
    const old = scenes.filter((s) => sceneLog[s.id])
      .sort((a, b) => sceneLog[a.id].localeCompare(sceneLog[b.id]))[0];
    if (old) blocks.push({ type: 'scene', sceneId: old.id, ids: [] });
  }

  const clozeFor = (item) => {
    const c = findCloze(item, scenes, seenScene);
    return c && distractors(item, items, 2, known, rng).length === 2 ? { type: 'cloze', id: item.id, ...c } : null;
  };

  reviews.forEach((id, n) => {
    const reps = cards[id].reps;
    const kind = reps <= 1 ? ['pick', 'cloze'][n % 2] : ['cloze', 'speak', 'pick'][(reps + n) % 3];
    if (kind === 'cloze') steps.push(clozeFor(byId[id]) || { type: 'pick', id });
    else steps.push({ type: kind, id });
  });

  // Szene(n), dann jedes neue Wort einmal prüfen
  for (const b of blocks) {
    steps.push(b);
    shuffle(b.ids, rng).forEach((id) => steps.push({ type: 'pick', id, fresh: true }));
  }

  // 3. Hören
  const pool = items.filter((i) => known(i) || fresh.includes(i));
  const calm = pool.filter((i) => !reviews.includes(i.id) && !fresh.includes(i));
  const oldFirst = [...calm.sort((a, b) => cards[a.id].due.localeCompare(cards[b.id].due)),
    ...shuffle(fresh, rng), ...shuffle(pool, rng)];
  if (oldFirst.length) steps.push({ type: 'pick', id: oldFirst[0].id });

  // 4. Minimalpaar: fällig > neu > Rest. Nur Paare, die man auch hören kann.
  const rank = (key) => (!cards[key] ? 1 : isDue(cards[key], today) ? 0 : 2);
  const next = (list, prefix) => list
    .map((x, i) => ({ x, i, r: rank(prefix + x.id), d: cards[prefix + x.id]?.due || '' }))
    .sort((a, b) => a.r - b.r || a.d.localeCompare(b.d) || a.i - b.i)[0]?.x;
  const short = steps.length < 12; // kurze Tage (vor allem am Anfang) bekommen mehr Hören und Sprechen
  const playable = content.pairs.filter(ok)
    .filter((p) => hasAudio(p.a.tl, p.needsRecording) && hasAudio(p.b.tl, p.needsRecording));
  const pair = pool.length && next(playable, 'pair:');
  if (pair) steps.push({ type: 'pair', id: pair.id });

  // 5. Lückensatz mit einem neuen Wort
  const gap = [...shuffle(fresh, rng), ...shuffle(pool, rng)].map(clozeFor).find(Boolean);
  if (gap) steps.push(gap);

  // 6. Respekt: Übungen, deren Wort schon vorkam
  const drills = content.respect.drills.filter(ok);
  const drill = pool.length && (next(drills.filter((d) => pool.some((i) => i.id === d.item)), 'respect:') || next(drills, 'respect:'));
  if (drill) {
    const persons = content.respect.persons;
    steps.push({ type: 'respect', id: drill.id, person: persons[Math.floor(rng() * persons.length)].id });
  }

  // 7. Sprechen: zwei neue nachsprechen, ein bekanntes frei
  shuffle(fresh, rng).slice(0, short ? 5 : 2).forEach((i) => steps.push({ type: 'speak', id: i.id, shadow: true }));
  if (pair && short) {
    const second = next(playable.filter((p) => p !== pair), 'pair:');
    if (second) steps.push({ type: 'pair', id: second.id });
  }
  const recall = shuffle(pool.filter((i) => !fresh.includes(i) && !steps.some((s) => s.type === 'speak' && s.id === i.id)), rng)[0];
  if (recall) steps.push({ type: 'speak', id: recall.id });

  // 8. Szene noch einmal: jetzt versteht man mehr
  const again = blocks.find((b) => b.sceneId);
  if (again) steps.push({ type: 'scene', sceneId: again.sceneId, ids: [], replay: true });
  return steps;
}
