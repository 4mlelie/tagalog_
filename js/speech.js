// Spracherkennung (Web Speech API). Fehlt sie oder klappt sie nicht, bewertet man sich selbst.
import { state } from './state.js';
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let broken = false; // Sprache/Dienst auf diesem Gerät nicht verfügbar

export const canRecognize = () => !!SR && !broken && state.settings.useRecognition && navigator.onLine;

/** { alts: [...] } oder { error }. */
export function listen(onStart) {
  return new Promise((res) => {
    const r = new SR();
    let result = { error: 'no-speech' };
    r.lang = 'fil-PH';
    r.maxAlternatives = 5;
    r.interimResults = false;
    const t = setTimeout(() => { try { r.abort(); } catch { /* egal */ } res(result); }, 10000);
    r.onstart = onStart;
    r.onresult = (e) => { result = { alts: [...e.results[0]].map((a) => a.transcript) }; };
    r.onerror = (e) => {
      result = { error: e.error };
      if (['language-not-supported', 'service-not-allowed', 'network', 'audio-capture', 'not-allowed'].includes(e.error)) broken = true;
    };
    r.onend = () => { clearTimeout(t); res(result); };
    try { r.start(); } catch { broken = true; clearTimeout(t); res({ error: 'start' }); }
  });
}
