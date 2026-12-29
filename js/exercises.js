// Alle Übungstypen. Regel: Deutsch kommt erst ins DOM, nachdem geantwortet wurde.
import { h, picture, icon, button, soundButtons, words } from './ui.js';
import { play, playBlob, stop, hasAudio, canRecord, startRecording } from './audio.js';
import { state, item, scene, grade, logScene } from './state.js';
import { shuffle, distractors } from './session.js';
import { gapIn, bare, normalize, compareSpeech } from './text.js';
import { canRecognize, listen } from './speech.js';

const known = (i) => !!state.cards[i.id];
const pool = () => state.content.items.filter((i) => !state.settings.onlyVerified || i.verified);
const autoplay = (text, needsRecording) => { if (hasAudio(text, needsRecording)) setTimeout(() => play(text), 250); };

function frame(task, body) {
  const foot = h('footer', { class: 'foot' });
  const el = h('section', { class: 'step' }, h('h1', { class: 'task', tabIndex: -1 }, task), h('div', { class: 'stage' }, body), foot);
  return { el, foot };
}
const dunno = (fn) => button('Keine Ahnung', fn, 'quiet');

/** „Auflösen“: setzt die deutsche Bedeutung erst beim Tippen ein. */
function solve(rows) {
  const box = h('div', { class: 'solve' });
  const b = button('Auflösen', () => {
    box.replaceChildren(...rows.map((r) => h('p', { class: 'de' }, rows.length > 1 && h('span', { lang: 'fil' }, r.tl), r.de,
      r.note && h('small', {}, r.note))));
  }, 'ghost');
  box.append(b);
  return box;
}

function feedback(foot, { ok, text, tl, needsRecording, rows, next, extra }) {
  foot.className = `foot answered ${ok ? 'good' : 'soft'}`;
  foot.replaceChildren(
    h('p', { class: 'verdict', role: 'status' }, text || (ok ? 'Genau.' : 'So ist es richtig:')),
    tl && h('div', { class: 'answer' }, h('strong', { lang: 'fil' }, tl), soundButtons(tl, { needsRecording })),
    extra || '', rows ? solve(rows) : '', button('Weiter', () => { stop(); next(); }, 'primary'));
  foot.querySelector('.primary').focus({ preventScroll: true });
}

// ---------- a) Szene ----------
function sceneStep(step, done) {
  const s = step.mini ? null : scene(step.sceneId);
  const news = step.ids.map(item).filter(Boolean);
  if (!s && !news.length) return null;
  const lines = s ? s.lines : news.map((i) => ({ tl: i.tl, de: i.de, img: i.img }));
  const newWords = news.map((i) => ` ${normalize(bare(i.tl))} `);
  const fresh = (line) => (w) => newWords.some((n) => ` ${normalize(line)} `.includes(n) && n.includes(` ${normalize(w)} `));
  const list = h('ol', { class: 'lines' });
  const { el, foot } = frame(step.replay ? 'Noch einmal. Verstehst du jetzt mehr?' : 'Schau und hör zu',
    [s && h('p', { class: 'scene-title', lang: 'fil' }, s.title), list]);
  let n = 0;
  const show = () => {
    const l = lines[n++];
    const sp = l.who && state.content.speakers[l.who];
    const li = h('li', { class: l.who === 'amelie' ? 'me' : '' },
      picture(l.img, 'scene-pic'),
      h('div', { class: 'bubble' }, sp && h('span', { class: 'who' }, h('span', { 'aria-hidden': 'true' }, sp.img), ' ', sp.name),
        words(l.tl, fresh(l.tl)), soundButtons(l.tl)));
    list.append(li);
    if (n > 1) li.scrollIntoView({ behavior: 'smooth', block: 'center' });
    autoplay(l.tl);
    if (n === lines.length) end();
  };
  const finish = async () => { stop(); if (s) await logScene(s.id); done({ ok: true }); };
  const end = () => {
    if (!step.replay) { foot.replaceChildren(button('Weiter', finish, 'primary')); return; }
    const answer = () => {
      foot.className = 'foot answered good';
      const reveal = button('Auflösen', () => {
        [...list.children].forEach((li, i) => li.querySelector('.bubble').append(h('p', { class: 'de line-de' }, lines[i].de)));
        reveal.remove();
        list.firstChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 'ghost');
      foot.replaceChildren(reveal, button('Fertig', finish, 'primary'));
    };
    foot.replaceChildren(button('Ja, das meiste', answer, 'primary'), dunno(answer));
  };
  foot.append(button('Nächster Satz', () => show(), 'primary'));
  show();
  return el;
}

// ---------- b) Hören und Bild wählen ----------
function pickStep(step, done) {
  const it = item(step.id);
  if (!it) return null;
  const audio = hasAudio(it.tl);
  const opts = shuffle([it, ...distractors(it, state.content.items, 3, known)]);
  const grid = h('div', { class: 'grid' });
  const { el, foot } = frame(audio ? 'Hör zu. Welches Bild passt?' : 'Welches Bild passt?',
    [soundButtons(it.tl, { big: true }), (step.fresh || !audio) && h('p', { class: 'say', lang: 'fil' }, it.tl), grid]);
  const answer = async (chosen) => {
    const ok = chosen === it;
    [...grid.children].forEach((b, i) => {
      b.disabled = true;
      if (opts[i] === it) b.classList.add('right');
      else if (opts[i] === chosen) b.classList.add('wrong');
    });
    await grade(it.id, ok ? 4 : chosen ? 2 : 1);
    feedback(foot, { ok, tl: it.tl, rows: [it], next: () => done({ ok }) });
  };
  opts.forEach((o, i) => grid.append(h('button', { type: 'button', class: 'tile', 'aria-label': `Bild ${i + 1}`, onclick: () => answer(o) }, picture(o.img))));
  foot.append(dunno(() => answer(null)));
  autoplay(it.tl);
  return el;
}

// ---------- c) Minimalpaar ----------
function pairStep(step, done) {
  const p = state.content.pairs.find((x) => x.id === step.id);
  if (!p) return null;
  const rounds = shuffle([p.a, p.b, ...shuffle([p.a, p.b, p.a, p.b]).slice(0, 2)]);
  const dots = h('p', { class: 'dots', 'aria-hidden': 'true' }, rounds.map(() => h('i')));
  const area = h('div', { class: 'area' });
  const { el, foot } = frame('Welches Wort hörst du?', [area, dots]);
  let n = 0;
  let hits = 0;
  const round = () => {
    const target = rounds[n];
    foot.className = 'foot';
    const opts = h('div', { class: 'pair' });
    area.replaceChildren(soundButtons(target.tl, { big: true, needsRecording: p.needsRecording }), opts);
    const answer = async (chosen) => {
      const ok = chosen === target;
      hits += ok;
      dots.children[n].className = ok ? 'hit' : 'miss';
      [...opts.children].forEach((b, i) => {
        const o = [p.a, p.b][i];
        b.disabled = true;
        if (o === target) b.classList.add('right'); else if (o === chosen) b.classList.add('wrong');
      });
      n++;
      const last = n === rounds.length;
      if (last) await grade(`pair:${p.id}`, hits >= 3 ? 4 : 2);
      const both = h('div', { class: 'compare' }, [p.a, p.b].map((w) =>
        h('button', { type: 'button', class: 'btn ghost', onclick: () => play(w.tl) }, icon('sound'), h('span', { lang: 'fil' }, w.tl))));
      feedback(foot, { ok, text: ok ? 'Genau. Vergleich ruhig noch mal:' : `Es war „${target.tl}“. Vergleich noch mal:`, extra: both,
        rows: last ? [p.a, p.b] : null, next: last ? () => done({ ok: true }) : round });
    };
    [p.a, p.b].forEach((w) => opts.append(h('button', { type: 'button', class: 'btn option', lang: 'fil', onclick: () => answer(w) }, w.tl)));
    foot.replaceChildren(dunno(() => answer(null)));
    autoplay(target.tl, p.needsRecording);
  };
  round();
  return el;
}

// ---------- d) Lückensatz ----------
function clozeStep(step, done) {
  const it = item(step.id);
  const s = scene(step.sceneId);
  const line = s?.lines[step.line];
  const gap = it && line && gapIn(line.tl, it.tl);
  if (!gap) return it ? pickStep({ type: 'pick', id: it.id }, done) : null;
  const prev = s.lines[step.line - 1];
  const opts = shuffle([it, ...distractors(it, pool(), 2, known)]);
  const speaker = (l) => h('span', { class: 'who' }, h('span', { 'aria-hidden': 'true' }, state.content.speakers[l.who].img), ' ', state.content.speakers[l.who].name);
  const hole = h('span', { class: 'hole' }, '\u2003\u2003\u2003');
  const box = h('div', { class: 'options' });
  const { el, foot } = frame('Was fehlt?', [picture(it.img, 'mid'),
    h('div', { class: 'cloze', lang: 'fil' }, prev && h('p', { class: 'prev' }, speaker(prev), prev.tl),
      h('p', { class: 'gapline' }, speaker(line), gap.before, hole, gap.after)), box]);
  const answer = async (chosen) => {
    const ok = chosen === it;
    hole.textContent = bare(it.tl);
    hole.classList.add('filled');
    [...box.children].forEach((b, i) => {
      b.disabled = true;
      if (opts[i] === it) b.classList.add('right'); else if (opts[i] === chosen) b.classList.add('wrong');
    });
    await grade(it.id, ok ? 4 : chosen ? 2 : 1);
    feedback(foot, { ok, tl: line.tl, rows: [{ tl: line.tl, de: line.de }], next: () => done({ ok }) });
    autoplay(line.tl);
  };
  opts.forEach((o) => box.append(h('button', { type: 'button', class: 'btn option', lang: 'fil', onclick: () => answer(o) }, bare(o.tl))));
  foot.append(dunno(() => answer(null)));
  return el;
}

// ---------- f) Respekt ----------
function respectStep(step, done) {
  const d = state.content.respect.drills.find((x) => x.id === step.id);
  const who = state.content.respect.persons.find((x) => x.id === step.person);
  if (!d || !who) return null;
  const right = who.polite ? d.polite : d.casual;
  const opts = shuffle([d.polite, d.casual]);
  const box = h('div', { class: 'options' });
  const { el, foot } = frame(`Was sagst du zu ${who.name.split(',')[0]}?`, [
    h('div', { class: 'person' }, picture(who.img, 'mid'), h('p', { lang: 'fil' }, who.name), picture(d.img, 'small')), box]);
  const answer = async (chosen) => {
    const ok = chosen === right;
    [...box.children].forEach((b, i) => {
      b.disabled = true;
      if (opts[i] === right) b.classList.add('right'); else if (opts[i] === chosen) b.classList.add('wrong');
    });
    await grade(`respect:${d.id}`, ok ? 4 : chosen ? 2 : 1);
    feedback(foot, { ok, tl: right.tl, next: () => done({ ok: true }),
      rows: [{ ...d.polite, note: 'So sprichst du mit Älteren.' }, { ...d.casual, note: 'So sprichst du mit Freunden.' }] });
    autoplay(right.tl);
  };
  opts.forEach((o) => box.append(h('button', { type: 'button', class: 'btn option', lang: 'fil', onclick: () => answer(o) }, o.tl)));
  foot.append(dunno(() => answer(null)));
  return el;
}

// ---------- e) Sprechen ----------
function speakStep(step, done) {
  const it = item(step.id);
  if (!it) return null;
  let helped = !!step.shadow;
  let tries = 0;
  const model = h('div', { class: 'model' });
  const info = h('p', { class: 'info', role: 'status' });
  const mic = h('button', { type: 'button', class: 'mic' });
  const own = h('div', { class: 'compare' });
  const rate = h('div', { class: 'rate' });
  const showModel = () => {
    if (!model.childNodes.length) model.append(h('p', { class: 'say', lang: 'fil' }, it.tl), soundButtons(it.tl));
  };
  const { el, foot } = frame(step.shadow ? 'Hör zu und sprich nach' : 'Was sagst du hier?', [picture(it.img, 'mid'), model, mic, info, own, rate]);
  const finish = async (g, text) => {
    stop();
    [mic, own, rate, info].forEach((x) => x.remove());
    if (!step.shadow) await grade(it.id, g);
    model.replaceChildren();
    feedback(foot, { ok: g >= 3, text, tl: it.tl, rows: [it], next: () => done({ ok: g >= 3 }) });
  };
  const selfRate = () => {
    showModel();
    rate.replaceChildren(button('Klang gut', () => finish(tries > 2 ? 3 : 4, 'Schön gesprochen.'), 'primary'),
      button('Nochmal', () => {
        if (tries >= 3) { finish(2, 'Das übst du morgen wieder.'); return; }
        rate.replaceChildren(); own.replaceChildren(); info.textContent = 'Hör noch mal hin und versuch es wieder.'; play(it.tl);
      }));
  };
  const idle = (label) => { mic.classList.remove('live'); mic.disabled = false; mic.replaceChildren(icon('mic'), h('span', {}, label)); };

  const recognise = async () => {
    stop();
    mic.disabled = true;
    info.textContent = 'Einen Moment …';
    const r = await listen(() => { mic.classList.add('live'); info.textContent = 'Ich höre …'; });
    if (!el.isConnected) return;
    idle('Sprechen');
    if (r.alts) {
      tries++;
      const c = compareSpeech(it.tl, r.alts);
      if (c.status === 'good') { finish(helped ? 3 : 4, tries > 1 ? 'Jetzt sitzt es.' : 'Gut verständlich.'); return; }
      info.textContent = c.status === 'almost' ? `Fast! Da fehlt noch „${c.missing}“.` : `Ich habe „${c.heard}“ verstanden. Versuch es noch mal.`;
      if (tries >= 2) { helped = true; selfRate(); }
    } else if (!canRecognize()) {
      info.textContent = 'Spracherkennung geht hier gerade nicht. Bewerte dich selbst.';
      manual();
    } else info.textContent = 'Ich habe nichts gehört. Tipp noch mal und sprich gleich los.';
  };

  // Ohne Spracherkennung: sich selbst aufnehmen und mit dem Vorbild vergleichen
  function manual() {
    let rec = null;
    if (!canRecord()) {
      idle('Laut gesagt');
      mic.onclick = () => { tries++; selfRate(); };
      return;
    }
    idle('Aufnehmen');
    mic.onclick = async () => {
      if (rec) { rec.stop(); return; }
      try { rec = await startRecording(6000); } catch {
        info.textContent = 'Kein Mikrofon. Sprich laut und bewerte dich selbst.';
        idle('Laut gesagt');
        mic.onclick = () => { tries++; selfRate(); };
        return;
      }
      own.replaceChildren();
      rate.replaceChildren();
      mic.classList.add('live');
      mic.replaceChildren(icon('stop'), h('span', {}, 'Fertig'));
      info.textContent = 'Aufnahme läuft …';
      const blob = await rec.finished;
      rec = null;
      if (!el.isConnected) return;
      tries++;
      idle('Aufnehmen');
      info.textContent = 'Vergleich dich mit dem Vorbild:';
      own.replaceChildren(button('Meine Aufnahme', () => { stop(); playBlob(blob); }, 'ghost'));
      selfRate();
    };
  }

  if (step.shadow) { showModel(); autoplay(it.tl); }
  if (canRecognize()) { idle('Sprechen'); mic.onclick = recognise; } else manual();
  foot.append(step.shadow ? button('Überspringen', () => { stop(); done({ ok: true }); }, 'quiet')
    : dunno(() => { finish(1); autoplay(it.tl); }));
  return el;
}

const TYPES = { scene: sceneStep, pick: pickStep, pair: pairStep, cloze: clozeStep, respect: respectStep, speak: speakStep };
export const renderStep = (step, done) => TYPES[step.type]?.(step, done) || null;
