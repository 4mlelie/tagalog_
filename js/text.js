// Textfunktionen: Schlüssel für Aufnahmen, lockerer Vergleich fürs Sprechen, Lückensätze.

/** Schlüssel einer Phrase. Gleicher Text = gleiche Aufnahme. Akzente (basâ/bása) und ? zählen. */
export function keyOf(text) {
  return text.normalize('NFC').toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[.,!…„“"]/g, ' ')
    .replace(/\s*\?/g, '?')
    .replace(/\s+/g, ' ').trim();
}

export function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
}

export function levenshtein(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

const RESPECT = ['po', 'opo', 'kayo'];

/**
 * Vergleicht Gesprochenes locker mit dem Ziel.
 * status: 'good' | 'almost' (Respektwort fehlt) | 'retry'
 */
export function compareSpeech(target, alternatives) {
  const goal = normalize(target);
  const flat = goal.replace(/ /g, '');
  const needed = goal.split(' ').filter((w) => RESPECT.includes(w));
  let best = { status: 'retry', heard: alternatives[0] || '', score: 0 };
  const rank = { retry: 0, almost: 1, good: 2 };
  for (const alt of alternatives) {
    const said = normalize(alt);
    const words = said.split(' ');
    const flatSaid = said.replace(/ /g, '');
    const dist = levenshtein(flat, flatSaid);
    const score = 1 - dist / Math.max(flat.length, flatSaid.length, 1);
    const missing = needed.find((w) => !words.includes(w) && !flatSaid.includes(w));
    let status = 'retry';
    if (missing) {
      const rest = goal.split(' ').filter((w) => w !== missing).join('');
      if (rest && levenshtein(rest, flatSaid) <= Math.floor(rest.length * 0.3)) status = 'almost';
    } else if (dist <= Math.floor(flat.length * 0.3)) status = 'good';
    if (rank[status] > rank[best.status] || (status === best.status && score > best.score)) {
      best = { status, heard: alt, score, missing: status === 'almost' ? missing : undefined };
    }
  }
  return best;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const bare = (tl) => tl.replace(/[?!.,…]+$/g, '').trim();

/** Zerlegt eine Zeile um das gesuchte Wort: { before, after } oder null. */
export function gapIn(line, tl) {
  const m = new RegExp(`(?<![\\p{L}\\p{M}'-])${escapeRe(bare(tl))}(?![\\p{L}\\p{M}'-])`, 'iu').exec(line);
  if (!m) return null;
  const before = line.slice(0, m.index);
  const after = line.slice(m.index + m[0].length);
  return /\p{L}/u.test(before + after) ? { before, after } : null;
}
