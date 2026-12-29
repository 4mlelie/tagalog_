import * as db from './db.js';
import { h, picture, icon, button, soundButtons, toast } from './ui.js';
import { state, today, loadContent, loadProgress, finishDay, learnedCount, setOverride, setSetting, saveCustom, removeCustom } from './state.js';
import { initAudio, stop, play, hasAudio, hasRecording, recordingCount, filVoice, canRecord, startRecording, saveRecording, deleteRecording } from './audio.js';
import { buildSession } from './session.js';
import { renderStep } from './exercises.js';
import { streak, addDays, isDue } from './srs.js';
import { exportData, parse, importData } from './backup.js';
import { keyOf } from './text.js';

const main = document.getElementById('main');
const nav = document.getElementById('nav');
const view = (...kids) => { stop(); main.className = 'page'; main.replaceChildren(...kids.flat().filter(Boolean)); nav.hidden = false; };
const head = (title, sub) => h('header', { class: 'head' }, h('h1', {}, title), sub && h('p', {}, sub));
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

// ---------- Heute ----------
let saved = null;
async function home() {
  saved = await db.getKV('session', null);
  if (saved && (saved.date !== today() || saved.i >= saved.steps.length)) saved = null;
  const done = !!state.days[today()];
  const n = streak(Object.keys(state.days), today());
  const due = state.content.items.filter((i) => state.cards[i.id] && isDue(state.cards[i.id], today())).length;
  const learned = learnedCount();
  const week = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6));
  const nextScene = state.content.scenes.find((s) => s.introduces.some((id) => !state.cards[id]));
  view(
    h('div', { class: 'hero' },
      picture(done ? '🌴😌' : nextScene?.img || '🌴', 'hero-pic'),
      h('h1', {}, done ? 'Für heute geschafft' : saved ? 'Da warst du gerade' : 'Bereit für heute?'),
      button(saved ? 'Weiterlernen' : done ? 'Noch eine Runde üben' : 'Heute lernen', startSession, done && !saved ? 'big' : 'primary big', { id: 'start' }),
      h('p', { class: 'sub' }, done ? 'Morgen kommen neue Wörter dazu.' : 'Etwa 15 Minuten')),
    h('div', { class: 'week', 'aria-label': `${n} Tage in Folge` }, week.map((d) => h('span', { class: `${state.days[d] ? 'on' : ''} ${d === today() ? 'now' : ''}` },
      h('i'), new Date(`${d}T12:00`).toLocaleDateString('de', { weekday: 'short' }).slice(0, 2)))),
    h('p', { class: 'facts' }, `${n} ${n === 1 ? 'Tag' : 'Tage'} in Folge · ${learned} ${learned === 1 ? 'Ausdruck' : 'Ausdrücke'} · ${due} fällig`),
    voiceHint());
}

function voiceHint() {
  if (filVoice()) return null;
  const mobile = /Android/i.test(navigator.userAgent) ? 'Android: Einstellungen → „Sprachausgabe“ suchen → Google-Sprachausgabe → Sprachdaten installieren → Filipino. Danach die App neu öffnen.'
    : /iPhone|iPad/i.test(navigator.userAgent) ? 'iPhone: Schau unter Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen, ob es Filipino gibt. Wenn nicht, sind Juans Aufnahmen der beste Weg.'
      : 'Am Computer: Microsoft Edge bringt philippinische Stimmen mit (nur online).';
  return h('aside', { class: 'hint' }, h('h2', {}, 'Dieses Gerät hat keine philippinische Stimme'),
    h('p', {}, recordingCount() ? 'Sätze mit Aufnahme klingen trotzdem. Der Rest bleibt vorerst stumm.' : 'Du kannst trotzdem lernen, aber mit Ton klappt es viel besser.'),
    h('p', {}, mobile), button('Sätze aufnehmen', () => go('#juan'), 'ghost'));
}

function intro() {
  view(h('div', { class: 'intro' }, h('h1', {}, 'So lernst du hier'),
    h('ol', {}, ['Du hörst und siehst nur Tagalog, so wie ein Kind eine Sprache lernt.',
      'Rate anhand der Bilder, was gemeint ist: Raten ist der Trick, nicht der Fehler.',
      'Erst nach deiner Antwort kannst du auf Deutsch auflösen.',
      'Sprich von Anfang an laut mit, auch wenn es sich komisch anfühlt.',
      'Jeden Tag 15 Minuten reichen, denn die App wiederholt alles im richtigen Moment.'].map((t) => h('li', {}, t))),
    button('Heute lernen', async () => { await seenIntro(); startSession(); }, 'primary big', { id: 'start' }),
    button('Erst mal umsehen', async () => { await seenIntro(); go('#heute'); }, 'quiet')));
}
async function seenIntro() { state.introSeen = true; await db.setKV('introSeen', true); }

// ---------- Sitzung ----------
let run = null;
async function startSession() {
  if (saved) run = saved;
  else {
    const steps = buildSession({ content: state.content, cards: state.cards, today: today(), sceneLog: state.sceneLog,
      onlyVerified: state.settings.onlyVerified, hasAudio, allowNew: !state.days[today()] });
    if (!steps.length) { emptySession(); return; }
    run = { date: today(), steps, i: 0, fresh: new Set(steps.filter((s) => s.type === 'scene').flatMap((s) => s.ids)).size };
  }
  await db.setKV('session', run);
  saved = run;
  go('#lernen');
}

function emptySession() {
  view(head('Noch nichts zu lernen'), h('p', {}, 'Der Filter „Nur geprüfte Sätze“ ist an, aber es ist noch kein Satz geprüft.'),
    button('Sätze prüfen', () => go('#juan'), 'primary'),
    button('Filter ausschalten', async () => { await setSetting('onlyVerified', false); go('#heute'); }));
}

function showStep() {
  if (!run) { go('#heute'); return; }
  nav.hidden = true;
  stop();
  let el = null;
  while (run.i < run.steps.length && !(el = renderStep(run.steps[run.i], stepDone))) run.i++;
  if (!el) { finish(); return; }
  const bar = h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Fortschritt', 'aria-valuemin': '0', 'aria-valuemax': String(run.steps.length), 'aria-valuenow': String(run.i) }, h('i'));
  bar.firstChild.style.width = `${(run.i / run.steps.length) * 100}%`;
  main.className = 'lesson';
  main.dataset.type = run.steps[run.i].type;
  main.replaceChildren(h('div', { class: 'top' },
    h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Pause', onclick: () => go('#heute') }, icon('close')), bar), el);
  window.scrollTo(0, 0);
  el.querySelector('.task').focus({ preventScroll: true });
}

async function stepDone({ ok }) {
  const step = run.steps[run.i];
  if (!ok && !step.repeat && step.id) {
    // Falsches kommt am Ende noch einmal, vor der Abschluss-Szene
    const last = run.steps.at(-1);
    const at = last.replay ? run.steps.length - 1 : run.steps.length;
    if (at > run.i) run.steps.splice(at, 0, { type: 'pick', id: step.id, repeat: true });
    else run.steps.push({ type: 'pick', id: step.id, repeat: true });
  }
  run.i++;
  await db.setKV('session', run);
  if (location.hash === '#lernen') showStep();
}

async function finish() {
  const fresh = run.fresh;
  run = null;
  saved = null;
  await db.setKV('session', null);
  await finishDay({ fresh });
  const n = streak(Object.keys(state.days), today());
  history.replaceState(null, '', '#heute');
  view(h('div', { class: 'hero finish', id: 'finish' }, picture('🌴🥭', 'hero-pic'), h('h1', {}, 'Geschafft für heute'),
    h('dl', {}, h('div', {}, h('dt', {}, n === 1 ? 'Tag in Folge' : 'Tage in Folge'), h('dd', {}, String(n))),
      h('div', {}, h('dt', {}, 'neu heute'), h('dd', {}, String(fresh))),
      h('div', {}, h('dt', {}, 'insgesamt'), h('dd', {}, String(learnedCount())))),
    h('p', { class: 'sub' }, 'Bis morgen!'),
    button('Fertig', () => go('#heute'), 'primary big')));
}

// ---------- Juan-Modus: aufnehmen, prüfen, korrigieren ----------
let filter = 'norec';
const FILTERS = { norec: ['Ohne Aufnahme', (p) => !hasRecording(p.tl)], unverified: ['Ungeprüft', (p) => !p.verified], verified: ['Geprüft', (p) => p.verified], all: ['Alle', () => true] };
const KINDS = [['custom', 'Meine Sätze'], ['item', 'Wörter und Ausdrücke'], ['line', 'Sätze aus den Szenen'], ['respect', 'Respekt-Übungen'], ['pair', 'Ähnliche Wörter (Betonung beachten)']];

function recorder(p, onSaved) {
  let rec = null;
  let busy = false;
  const b = h('button', { type: 'button', class: 'rec' });
  const idle = () => { b.classList.remove('live'); b.replaceChildren(icon('mic'), h('span', {}, hasRecording(p.tl) ? 'Neu aufnehmen' : 'Aufnehmen')); };
  idle();
  b.onclick = async () => {
    if (rec) { rec.stop(); return; }
    if (busy) return;
    if (!canRecord()) { toast('Aufnehmen geht nur über https oder localhost und mit Mikrofon.'); return; }
    busy = true;
    try { rec = await startRecording(); } catch { busy = false; toast('Kein Zugriff aufs Mikrofon. Bitte im Browser erlauben.'); return; }
    b.classList.add('live');
    b.replaceChildren(icon('stop'), h('span', {}, 'Stopp'));
    const blob = await rec.finished;
    rec = null;
    b.classList.remove('live');
    b.replaceChildren(h('span', {}, 'Speichern …'));
    let ok = false;
    try { ok = await saveRecording(p.tl, blob); } catch { toast('Speichern hat nicht geklappt. Ist der Speicher voll?'); busy = false; idle(); return; }
    busy = false;
    idle();
    if (!ok) { toast('Da war nichts zu hören. Bitte noch mal.'); return; }
    if (b.isConnected) play(p.tl);
    onSaved();
  };
  return b;
}

function phraseRow(srcKey) {
  const p = state.phrases.find((x) => x.srcKey === srcKey);
  if (!p) return null;
  const li = h('li', { class: 'row', 'data-key': p.key });
  const redraw = () => { const next = phraseRow(srcKey); if (next) li.replaceWith(next); else li.remove(); };
  const rec = hasRecording(p.tl);
  const edit = () => {
    const tl = h('input', { value: p.tl, 'aria-label': 'Tagalog', lang: 'fil' });
    const de = h('input', { value: p.de, 'aria-label': 'Deutsch' });
    li.replaceChildren(h('form', { onsubmit: async (e) => {
      e.preventDefault();
      if (!tl.value.trim()) return;
      await setOverride(srcKey, { tl: tl.value.trim(), de: de.value.trim() || p.de });
      redraw();
    } }, h('label', {}, 'Tagalog', tl), h('label', {}, 'Deutsch', de),
    h('div', { class: 'acts' }, h('button', { class: 'btn primary' }, 'Speichern'), button('Abbrechen', redraw))));
    tl.focus();
  };
  li.append(h('div', { class: 'txt' }, h('strong', { lang: 'fil' }, p.tl), h('span', {}, p.de)),
    h('div', { class: 'acts' }, recorder(p, redraw),
      hasAudio(p.tl) && h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Anhören', onclick: () => play(p.tl) }, icon('sound')),
      rec && h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Aufnahme löschen', onclick: async () => {
        if (confirm(`Aufnahme von „${p.tl}“ löschen?`)) { await deleteRecording(p.tl); redraw(); } } }, icon('trash')),
      h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Korrigieren', onclick: edit }, icon('edit')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p.verified, onchange: async (e) => { await setOverride(srcKey, { verified: e.target.checked }); redraw(); } }), 'Stimmt so')));
  return li;
}

function juan() {
  const list = state.phrases.filter(FILTERS[filter][1]);
  const rec = state.phrases.filter((p) => hasRecording(p.tl)).length;
  const ver = state.phrases.filter((p) => p.verified).length;
  view(head('Juan-Modus', 'Hier sprechen Muttersprachler die Sätze ein und prüfen sie.'),
    h('p', { class: 'helper', lang: 'en' }, 'Hi Juan! Tap Aufnehmen, say it the way you would at home, tap Stopp. Tick “Stimmt so” if the phrase sounds natural, or use the pencil to fix it. When you’re done, send the file to Amelie.'),
    h('p', { class: 'facts' }, `${rec} von ${state.phrases.length} aufgenommen · ${ver} geprüft`),
    h('div', { class: 'actions' }, button('Der Reihe nach aufnehmen', guided, 'primary'), button('Aufnahmen verschicken', (e) => prepare('pack', e.currentTarget.parentElement))),
    h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter' }, Object.entries(FILTERS).map(([k, [label]]) =>
      button(label, () => { filter = k; juan(); }, k === filter ? 'chip on' : 'chip', { 'aria-pressed': String(k === filter) }))),
    list.length ? KINDS.map(([k, title]) => {
      const part = list.filter((p) => p.kind === k);
      return part.length ? h('section', {}, h('h2', {}, title), h('ul', { class: 'rows' }, part.map((p) => phraseRow(p.srcKey)))) : null;
    }) : h('p', { class: 'empty' }, 'Hier ist nichts mehr offen.'));
}

function guided() {
  const order = Object.fromEntries(KINDS.map(([k], i) => [k, i]));
  const todo = state.phrases.filter((p) => !hasRecording(p.tl)).sort((a, b) => order[a.kind] - order[b.kind]);
  let n = 0;
  const card = () => {
    const p = todo[n];
    if (!p) { view(head('Alles aufgenommen'), button('Zurück zur Liste', juan, 'primary')); return; }
    const next = () => { n++; card(); };
    const box = h('div', { class: 'guided' });
    const draw = () => box.replaceChildren(h('p', { class: 'facts' }, `${n + 1} von ${todo.length}`),
      h('p', { class: 'say', lang: 'fil' }, p.tl), h('p', { class: 'sub' }, p.de), recorder(p, draw),
      h('div', { class: 'actions' }, hasRecording(p.tl) ? button('Weiter', next, 'primary') : button('Überspringen', next)),
      button('Zurück zur Liste', juan, 'quiet'));
    draw();
    view(box);
  };
  card();
}

// ---------- Meine Sätze ----------
function own(editing) {
  const c = editing || { tl: '', de: '', img: '' };
  const ver = editing && state.overrides[keyOf(editing.tl)]?.verified;
  const tl = h('input', { name: 'tl', value: c.tl, required: true, lang: 'fil', placeholder: 'Halika dito!', autocomplete: 'off' });
  const de = h('input', { name: 'de', value: c.de, required: true, placeholder: 'Komm her!', autocomplete: 'off' });
  const img = h('input', { name: 'img', value: c.img, placeholder: '🙋‍♂️👉', autocomplete: 'off' });
  const ok = h('input', { name: 'ok', type: 'checkbox', checked: !!ver });
  const quick = ['👨‍👩‍👧', '🍲', '😂', '❤️', '🚗', '🎉', '😮', '🤫', '⏰', '🛏️', '🎁', '☕'];
  view(head('Meine Sätze', 'Etwas gehört? Schreib es auf, dann kommt es in deine nächsten Lerntage.'),
    h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault();
      if (!tl.value.trim() || !de.value.trim()) return;
      const dupe = state.content.items.find((i) => i.id !== c.id && keyOf(i.tl) === keyOf(tl.value));
      if (dupe) { toast('Diesen Satz gibt es schon.'); return; }
      await saveCustom({ id: c.id, tl: tl.value.trim(), de: de.value.trim(), img: img.value.trim(), verified: ok.checked });
      own();
      toast('Gespeichert');
    } }, h('label', {}, 'Auf Tagalog', tl), h('label', {}, 'Bedeutung auf Deutsch', de), h('label', {}, 'Bild (Emojis, die zur Situation passen)', img),
    h('div', { class: 'quick' }, quick.map((q) => h('button', { type: 'button', 'aria-label': `${q} einfügen`, onclick: () => { img.value += q; } }, q))),
    h('label', { class: 'check' }, ok, 'Von Juan oder seinen Eltern geprüft'),
    h('button', { class: 'btn primary' }, 'Speichern'), editing && button('Abbrechen', () => own())),
    state.custom.length ? h('ul', { class: 'rows' }, state.custom.map((x) => {
      const shown = state.content.items.find((i) => i.id === x.id);
      return h('li', { class: 'row' }, picture(x.img, 'small'), h('div', { class: 'txt' }, h('strong', { lang: 'fil' }, shown.tl), h('span', {}, shown.de)),
        h('div', { class: 'acts' }, recorder(shown, () => own()),
          hasAudio(shown.tl) && h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Anhören', onclick: () => play(shown.tl) }, icon('sound')),
          h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Bearbeiten', onclick: () => { own({ ...x, tl: shown.tl, de: shown.de }); window.scrollTo(0, 0); } }, icon('edit')),
          h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Löschen', onclick: async () => {
            if (confirm(`„${shown.tl}“ löschen?`)) { await removeCustom(x.id); own(); } } }, icon('trash'))));
    })) : h('p', { class: 'empty' }, 'Noch keine eigenen Sätze.'));
}

// ---------- Export / Import ----------
async function prepare(kind, slot) {
  const { json, name } = await exportData(kind);
  // Viele Handys teilen keine .json-Dateien, .txt dagegen schon. Der Import nimmt beides.
  const share = new File([json], `${name}.txt`, { type: 'text/plain' });
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const mb = (json.length / 1e6).toFixed(1).replace('.', ',');
  slot.replaceChildren(h('p', { class: 'facts' }, `Datei ist fertig (${mb} MB).`),
    navigator.canShare?.({ files: [share] }) ? button('Teilen', () => navigator.share({ files: [share] }).catch((e) => {
      if (e.name !== 'AbortError') toast('Teilen geht hier nicht. Bitte „Auf dem Gerät speichern“ nehmen.'); }), 'primary') : '',
    h('a', { class: 'btn', href: url, download: `${name}.json` }, 'Auf dem Gerät speichern'));
}

function importer() {
  const slot = h('div', { class: 'actions' });
  const input = h('input', { type: 'file', id: 'import', class: 'file', onchange: async () => {
    const f = input.files[0];
    if (!f) return;
    const apply = async (restore) => {
      try {
        const n = await importData(data, restore);
        window.applyTheme(state.settings.theme);
        toast(restore ? 'Backup wiederhergestellt' : `${n} ${n === 1 ? 'Aufnahme' : 'Aufnahmen'} übernommen`);
      } catch { toast('Import abgebrochen. Ist der Speicher voll?'); }
      more();
    };
    let data;
    try { data = parse(await f.text()); } catch (e) { slot.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.message)); return; }
    if (data.kind !== 'full') { apply(false); return; }
    slot.replaceChildren(h('p', {}, 'Das ist ein komplettes Backup. Was möchtest du übernehmen?'),
      button('Nur Aufnahmen und Sätze ergänzen', () => apply(false), 'primary'),
      button('Alles ersetzen, auch meinen Fortschritt', () => apply(true), 'danger'));
  } });
  return [h('label', { class: 'btn filelabel' }, 'Datei importieren', input), slot];
}

// ---------- Mehr ----------
function more() {
  const s = state.settings;
  const toggle = (key, label, note) => h('label', { class: 'toggle' }, h('span', {}, label, note && h('small', {}, note)),
    h('input', { type: 'checkbox', role: 'switch', checked: s[key], onchange: async (e) => { await setSetting(key, e.target.checked); more(); } }));
  const v = filVoice();
  const rate = h('input', { type: 'range', min: '0.6', max: '1.1', step: '0.1', value: String(s.rate), onchange: (e) => setSetting('rate', Number(e.target.value)) });
  const slot = h('div', { class: 'actions' }, button('Komplettes Backup', () => prepare('full', slot), 'primary'), button('Nur Aufnahmen und Sätze', () => prepare('pack', slot)));
  const verified = state.content.items.filter((i) => i.verified).length;
  view(head('Mehr'),
    h('section', { class: 'card' }, h('h2', {}, 'Lernen'),
      toggle('onlyVerified', 'Nur geprüfte Sätze', `${verified} von ${state.content.items.length} Ausdrücken sind geprüft.`),
      toggle('useRecognition', 'Spracherkennung', 'Je nach Browser wird deine Stimme dafür an Google oder Apple geschickt. Aus: Du bewertest dich selbst.'),
      h('label', { class: 'field' }, 'Darstellung', h('select', { onchange: async (e) => { window.applyTheme(e.target.value); await setSetting('theme', e.target.value); } },
        [['auto', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([k, l]) => h('option', { value: k, selected: s.theme === k }, l)))),
      button('So lernst du hier', () => go('#intro'), 'ghost')),
    h('section', { class: 'card' }, h('h2', {}, 'Ton'),
      h('p', {}, v ? `Stimme: ${v.name}${v.localService ? '' : ' (braucht Internet)'}.` : 'Keine philippinische Stimme gefunden.', ` Eigene Aufnahmen: ${recordingCount()}.`),
      v && h('label', { class: 'field' }, 'Sprechtempo', rate),
      v ? soundButtons('Kumusta po kayo?') : toggle('voiceFallback', 'Ersatzstimme benutzen', 'Indonesisch oder Spanisch. Klingt nur ungefähr richtig, also nicht für die Aussprache nehmen.')),
    h('section', { class: 'card' }, h('h2', {}, 'Sichern und Austauschen'),
      h('p', {}, 'Alles liegt nur auf diesem Gerät. Mach ab und zu ein Backup.'), slot, importer()));
}

// ---------- Navigation ----------
const ROUTES = { '#heute': home, '#lernen': showStep, '#saetze': () => own(), '#juan': juan, '#mehr': more, '#intro': intro };
async function route() {
  const hash = ROUTES[location.hash] ? location.hash : '#heute';
  if (hash === '#heute' && !state.introSeen) { intro(); mark('#heute'); return; }
  if (hash === '#lernen' && !run) {
    await home();
    if (!saved) { history.replaceState(null, '', '#heute'); mark('#heute'); return; }
    run = saved;
  }
  await ROUTES[hash]();
  mark(hash);
  if (hash !== '#lernen') window.scrollTo(0, 0);
}
function mark(hash) {
  for (const a of nav.children) {
    if (a.getAttribute('href') === hash) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

nav.append(...[['#heute', 'sun', 'Heute'], ['#saetze', 'chat', 'Meine Sätze'], ['#juan', 'mic', 'Juan-Modus'], ['#mehr', 'more', 'Mehr']]
  .map(([href, i, label]) => h('a', { href }, icon(i), h('span', {}, label))));

(async () => {
  try {
    await loadContent();
    await loadProgress();
    await initAudio();
  } catch (e) {
    console.error(e);
    main.replaceChildren(h('p', { class: 'error' }, `Die App konnte nicht starten (${e.message}). Prüf die Dateien in /content und ob du im privaten Modus bist.`));
    return;
  }
  addEventListener('hashchange', route);
  document.addEventListener('voices', () => { if (['', '#heute'].includes(location.hash) && state.introSeen && !document.getElementById('finish')) home(); });
  await route();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
})();
