// Spaced Repetition (vereinfachtes SM-2). Reine Funktionen, keine Abhängigkeiten.
// Eine Karte: { reps, interval (Tage), ease, due 'YYYY-MM-DD', lapses, last }
// Noten: 5 = leicht, 4 = richtig, 3 = mühsam, 2 = falsch, 1 = keine Ahnung

export const PASS = 3;
const MIN_EASE = 1.3;
const MAX_EASE = 3;
const MAX_INTERVAL = 180;

/** Lokales Datum als 'YYYY-MM-DD' (nicht UTC, damit der Tag um Mitternacht wechselt). */
export function dayString(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function newCard(today) {
  return { reps: 0, interval: 0, ease: 2.5, due: today, lapses: 0, last: null, first: today };
}

export const isDue = (card, today) => card.due <= today;

/** Bewertet eine Karte und gibt eine neue Karte zurück. */
export function review(card, grade, today) {
  // Extra-Übung vor dem Termin: Erfolg verschiebt den Plan nicht.
  if (card.due > today && grade >= PASS) return { ...card, last: today };

  const ease = Math.min(MAX_EASE, Math.max(MIN_EASE,
    card.ease + 0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));

  if (grade < PASS) {
    // Mehrere Fehler am selben Tag zählen nur einmal.
    if (card.reps === 0 && card.last === today) return { ...card };
    return { ...card, reps: 0, interval: 1, ease, due: addDays(today, 1), lapses: card.lapses + 1, last: today };
  }
  const reps = card.reps + 1;
  const interval = reps === 1 ? 1 : reps === 2 ? 3
    : Math.min(MAX_INTERVAL, Math.max(card.interval + 1, Math.round(card.interval * ease)));
  return { ...card, reps, interval, ease, due: addDays(today, interval), last: today };
}

/** Fällige Karten, die am längsten überfälligen und schwierigsten zuerst. */
export function dueIds(cards, today, ids) {
  return ids
    .filter((id) => cards[id] && isDue(cards[id], today))
    .sort((a, b) => cards[a].due.localeCompare(cards[b].due) || cards[a].ease - cards[b].ease);
}

/** Aufeinanderfolgende Lerntage bis heute (oder gestern, wenn heute noch offen ist). */
export function streak(days, today) {
  const set = new Set(days);
  let d = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
