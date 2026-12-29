// Tonausgabe: 1. eigene Aufnahme, 2. philippinische Systemstimme, 3. (nur auf Wunsch) Ersatzstimme.
import * as db from './db.js';
import { keyOf } from './text.js';
import { state } from './state.js';

const synth = window.speechSynthesis;
const player = new Audio();
const recorded = new Map(); // key -> Aufnahmezeit
let voices = [];
let token = 0;
let url = null;
let stopCurrent = null;

const lang = (v) => v.lang.replace('_', '-').toLowerCase();

export async function initAudio() {
  for (const r of await db.all('recordings')) recorded.set(r.key, r.at);
  if (!synth) return;
  const load = () => { voices = synth.getVoices() || []; };
  load();
  synth.addEventListener?.('voiceschanged', () => { load(); document.dispatchEvent(new Event('voices')); });
  if (!voices.length) {
    // Manche Browser liefern die Stimmenliste verzögert.
    await new Promise((r) => {
      const t = setTimeout(r, 1000);
      synth.addEventListener?.('voiceschanged', () => { clearTimeout(t); r(); }, { once: true });
    });
    load();
  }
}

// iOS erlaubt automatisches Abspielen nur über ein bereits per Tipp benutztes Audio-Element.
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
document.addEventListener('click', () => {
  if (!player.src) { player.src = SILENCE; player.play().catch(() => {}); }
}, { once: true, capture: true });

export function filVoice() {
  const own = voices.filter((v) => /^(fil|tl)(-|$)/.test(lang(v)));
  return own.find((v) => v.localService) || own[0] || null;
}
function substituteVoice() {
  if (!state.settings.voiceFallback) return null;
  return voices.find((v) => /^(id|ms)(-|$)/.test(lang(v))) || voices.find((v) => /^es(-|$)/.test(lang(v))) || null;
}

export const hasRecording = (text) => recorded.has(keyOf(text));
export const recordingCount = () => recorded.size;
/** needsRecording: nur echte Aufnahmen zählen (Betonungspaare kann TTS nicht zuverlässig). */
export const hasAudio = (text, needsRecording = false) =>
  hasRecording(text) || (!needsRecording && !!(filVoice() || substituteVoice()));

export function stop() {
  token++;
  stopCurrent?.();
  stopCurrent = null;
  player.pause();
  synth?.cancel();
}

/** Spielt eine Phrase. Ergebnis: 'recording' | 'tts' | null (kein Ton vorhanden). */
export async function play(text, { slow = false } = {}) {
  stop();
  const my = token;
  if (hasRecording(text)) {
    const rec = await db.get('recordings', keyOf(text));
    if (my !== token) return null;
    if (rec && await playBlob(new Blob([rec.data], { type: rec.mime }), slow ? 0.7 : 1)) return 'recording';
    if (my !== token) return null;
  }
  const voice = filVoice() || substituteVoice();
  if (!voice) return null;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = slow ? 0.6 : state.settings.rate;
  await new Promise((res) => {
    const t = setTimeout(res, 2500 + text.length * 200); // onend bleibt manchmal aus
    const end = () => { clearTimeout(t); res(); };
    u.onend = u.onerror = stopCurrent = end;
    synth.speak(u);
  });
  return 'tts';
}

export function playBlob(blob, rate = 1) {
  return new Promise((res) => {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    const end = (ok) => () => { player.onended = player.onerror = null; res(ok); };
    player.onended = end(true);
    player.onerror = end(false);
    stopCurrent = end(true);
    player.src = url;
    player.playbackRate = rate;
    player.play().catch((e) => { if (e.name !== 'AbortError') end(false)(); });
  });
}

// ---------- Aufnehmen ----------
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

/** Startet die Aufnahme. Gibt { stop(): Promise<Blob>, cancel() } zurück. */
export async function startRecording(maxMs = 10000) {
  stop();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mr = new MediaRecorder(stream);
  const chunks = [];
  mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise((res) => {
    mr.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      res(new Blob(chunks, { type: mr.mimeType || 'audio/webm' }));
    };
  });
  mr.start();
  const halt = () => { if (mr.state !== 'inactive') mr.stop(); };
  const t = setTimeout(halt, maxMs);
  return { finished: done, stop() { clearTimeout(t); halt(); return done; } };
}

/** Wandelt in WAV um (läuft auf iPhone und Android), schneidet Stille ab, gleicht Lautstärke an. */
export async function toWav(blob) {
  const RATE = 22050;
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  try {
    const src = await ac.decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(src.duration * RATE)), RATE);
    const node = off.createBufferSource();
    node.buffer = src;
    node.connect(off.destination);
    node.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    let peak = 0;
    for (const v of pcm) peak = Math.max(peak, Math.abs(v));
    if (peak < 0.005) return null; // nichts zu hören
    const gate = Math.max(0.006, peak * 0.04);
    let a = 0;
    let b = pcm.length - 1;
    while (Math.abs(pcm[a]) < gate) a++;
    while (Math.abs(pcm[b]) < gate) b--;
    a = Math.max(0, a - RATE * 0.12) | 0;
    b = Math.min(pcm.length, b + RATE * 0.25) | 0;
    return encodeWav(pcm.subarray(a, b), RATE, Math.min(8, 0.9 / peak));
  } finally { ac.close(); }
}

function encodeWav(pcm, rate, gain) {
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  pcm.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x * gain)) * 32767, true));
  return new Blob([v.buffer], { type: 'audio/wav' });
}

/** Speichert eine Aufnahme. Gibt false zurück, wenn nichts zu hören war. */
export async function saveRecording(text, blob) {
  let out = blob;
  try {
    out = await toWav(blob);
    if (!out) return false;
  } catch { out = blob; } // Originalformat behalten, wenn Umwandeln nicht klappt
  await putRecording({ key: keyOf(text), text, mime: out.type, data: await out.arrayBuffer(), at: Date.now() });
  return true;
}
export async function putRecording(rec) {
  await db.put('recordings', rec);
  recorded.set(rec.key, rec.at);
}
export async function deleteRecording(text) {
  await db.del('recordings', keyOf(text));
  recorded.delete(keyOf(text));
}
export const recordedAt = (key) => recorded.get(key) || 0;
