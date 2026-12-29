// Kleine DOM-Helfer. Texte werden immer als Text gesetzt, nie als HTML.
import { play, hasAudio } from './audio.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}

export const isPath = (img) => /\.(svg|png|jpe?g|webp|gif|avif)$/i.test(img || '');

/** Bild: Emoji oder Datei. alt bleibt neutral, damit nichts verraten wird. */
export function picture(img, cls = '') {
  if (isPath(img)) return h('span', { class: `pic ${cls}` }, h('img', { src: img, alt: 'Bild' }));
  const n = [...new Intl.Segmenter().segment(img || '💬')].length;
  return h('span', { class: `pic n${Math.min(n, 4)} ${cls}`, 'aria-hidden': 'true' }, img || '💬');
}

const paths = {
  sound: 'M4 9v6h4l5 4V5L8 9zM16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  stop: 'M7 7h10v10H7z', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', edit: 'M4 20h4L19 9l-4-4L4 16z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5',
  chat: 'M4 5h16v11H10l-5 4v-4H4z', more: 'M4 7h16M4 12h16M4 17h16',
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'icon');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', paths[name]);
  s.append(p);
  return s;
}

export const button = (label, onclick, cls = '', props = {}) => h('button', { type: 'button', class: `btn ${cls}`, onclick, ...props }, label);

/** Lautsprecher-Knöpfe: normal und langsam. Ohne Ton ein kurzer Hinweis. */
export function soundButtons(text, { big = false, needsRecording = false } = {}) {
  if (!hasAudio(text, needsRecording)) return h('p', { class: 'nosound' }, 'Noch kein Ton. Lies laut mit.');
  const b = h('button', { type: 'button', class: `sound ${big ? 'big' : ''}`, 'aria-label': 'Anhören' }, icon('sound'));
  b.onclick = async () => { b.classList.add('on'); await play(text); b.classList.remove('on'); };
  return h('div', { class: 'sounds' }, b,
    h('button', { type: 'button', class: 'slow', onclick: () => play(text, { slow: true }) }, 'langsam'));
}

/** Tagalog-Text, jedes Wort einzeln antippbar. */
export function words(line, isNew = () => false) {
  return h('span', { class: 'words', lang: 'fil' }, line.split(/\s+/).flatMap((w, i) => {
    const clean = w.replace(/^[^\p{L}']+|[^\p{L}']+$/gu, '');
    const b = h('button', { type: 'button', class: `word ${isNew(clean) ? 'new' : ''}`,
      onclick: () => play(hasAudio(clean) ? clean : line) }, w);
    return i ? [' ', b] : [b];
  }));
}

export function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}
