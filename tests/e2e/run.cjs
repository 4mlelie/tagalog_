// Durchlauf im echten Browser: node tests/e2e/run.cjs  (braucht Playwright + python3)
// Stimme und Spracherkennung sind nachgebaut, Mikrofon ist Chromiums Testton. Der Rest ist echt.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.join(__dirname, '../..');
const shots = process.env.SHOTS;
// Teile a (Lernen, offline), b (Randfälle), c (Aufnahmen, eigene Sätze, Export/Import) sind
// unabhängig und können parallel laufen: node tests/e2e/run.cjs a & node tests/e2e/run.cjs b & ...
const PART = process.argv[2] || 'abc';
const PORT = 8765 + PART.charCodeAt(0) - 97;
const URL_ = `http://localhost:${PORT}/`;
const J = (f) => JSON.parse(fs.readFileSync(path.join(root, 'content', f)));
const [items, scenes, pairs, respect] = ['items.json', 'scenes.json', 'minimal-pairs.json', 'respect.json'].map(J);
const german = [...items.flatMap((i) => [i.de, i.note]), ...scenes.scenes.flatMap((s) => [s.de, ...s.lines.map((l) => l.de)]),
  ...pairs.flatMap((p) => [p.a.de, p.b.de]), ...respect.drills.flatMap((d) => [d.polite.de, d.casual.de])].filter(Boolean);

function mocks({ voice = true, recog = 'good' } = {}) {
  window.__spoken = [];
  const voices = voice ? [{ name: 'Test Filipino', lang: 'fil_PH', localService: true }] : [{ name: 'Deutsch', lang: 'de-DE', localService: true }];
  const synth = new EventTarget();
  Object.assign(synth, { getVoices: () => voices, cancel() {}, speak(u) { window.__spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); } });
  Object.defineProperty(window, 'speechSynthesis', { value: synth });
  window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
  delete window.SpeechRecognition; delete window.webkitSpeechRecognition;
  if (recog !== 'none') {
    window.webkitSpeechRecognition = class {
      start() {
        window.__recogLang = this.lang;
        setTimeout(() => {
          this.onstart(); if (recog === 'error') { this.onerror({ error: 'language-not-supported' }); this.onend(); return; }
          this.onresult({ results: [[{ transcript: window.__say || 'xyz' }]] }); this.onend();
        }, 20);
      }
      abort() {}
    };
  }
}
let page, step = 0;
const log = (m) => console.log(`ok ${++step} – ${m}`);
const kv = (k) => page.evaluate(async (key) => (await import('/js/db.js')).getKV(key), k);
const st = (fn, a) => page.evaluate(`(async()=>{const {state}=await import('/js/state.js');return (${fn})(state,${JSON.stringify(a)})})()`);
const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${n}.png`) }); };

async function noGerman(where) {
  const html = await page.locator('main').evaluate((m) => m.outerHTML);
  for (const g of german) {
    const esc = g.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    // nur ganze Wörter prüfen („Tisch“), damit Bedienwörter nicht fälschlich treffen
    assert.ok(!new RegExp(`(?<![\\p{L}])${esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(html), `Deutsch vor der Antwort (${where}): ${g}`);
  }
  assert.equal(await page.getByRole('button', { name: 'Auflösen' }).count(), 0, `Auflösen zu früh (${where})`);
}

const seen = new Set();
/** Spielt die ganze Sitzung. mode: right | wrong | dunno | mixed */
async function playSession(mode, name, stopAfter = Infinity) {
  let n = 0;
  while (true) {
    await page.locator('.step, #finish').first().waitFor();
    if (await page.locator('#finish').count()) return n;
    if (n >= stopAfter) return n;
    const s = await kv('session');
    const cur = s.steps[s.i];
    await page.locator('.step').waitFor();
    await noGerman(`${cur.type} ${cur.id || cur.sceneId || ''}`);
    const how = mode === 'mixed' ? ['right', 'wrong', 'dunno'][n % 3] : mode;
    if (!seen.has(cur.type)) { seen.add(cur.type); await page.waitForTimeout(350); await shot(`${name}-${cur.type}`); }
    const task = page.locator('.step');
    const next = page.getByRole('button', { name: 'Weiter', exact: true });
    const it = items.find((i) => i.id === cur.id) || await st('(s,id)=>s.content.items.find(i=>i.id===id)', cur.id || '');
    const dunno = () => page.getByRole('button', { name: 'Keine Ahnung' }).click();
    const reveal = async () => {
      await page.getByRole('button', { name: 'Auflösen' }).click();
      assert.ok(await page.locator('.de').count());
    };
    const click = async (sel, right) => {
      const all = page.locator(sel);
      await all.nth(0).waitFor();
      const texts = await all.allTextContents();
      const i = texts.findIndex((t) => t === right);
      return all.nth(how === 'right' ? i : (i + 1) % texts.length).click();
    };
    if (cur.type === 'scene') {
      while (await page.getByRole('button', { name: 'Nächster Satz' }).count()) { await page.getByRole('button', { name: 'Nächster Satz' }).click(); await noGerman('Szene'); }
      if (cur.replay) { await dunno(); await reveal(); await page.waitForTimeout(400); await shot(`${name}-replay`); await page.getByRole('button', { name: 'Fertig' }).click(); } else await next.click();
    } else if (cur.type === 'pick') {
      if (how === 'dunno') await dunno();
      else if (/assets/.test(it.img)) await page.locator(how === 'right' ? '.tile:has(img)' : '.tile:not(:has(img)) >> nth=0').click();
      else await click('.tile', it.img);
      await reveal(); if (how === 'wrong') await shot(`${name}-pick-falsch`); await next.click();
    } else if (cur.type === 'pair') {
      for (let r = 0; r < 4; r++) {
        await page.waitForTimeout(300);
        const heard = await page.evaluate(() => window.__spoken.at(-1));
        if (how === 'dunno') await dunno(); else await click('.pair .option', heard);
        if (r === 3) await reveal();
        await next.click(); if (r < 3) await noGerman('Paar');
      }
    } else if (cur.type === 'cloze') {
      if (how === 'dunno') await dunno(); else await click('.options .option', it.tl.replace(/[?!.]+$/, ''));
      await reveal(); await next.click();
    } else if (cur.type === 'respect') {
      const d = respect.drills.find((x) => x.id === cur.id);
      const pol = respect.persons.find((x) => x.id === cur.person).polite;
      if (how === 'dunno') await dunno(); else await click('.options .option', (pol ? d.polite : d.casual).tl);
      await reveal(); await shot(`${name}-respect-antwort`); await next.click();
    } else if (cur.type === 'speak') {
      const hasRec = await page.evaluate(async () => (await import('/js/speech.js')).canRecognize());
      if (hasRec) {
        await page.evaluate((t) => { window.__say = t; }, how === 'right' ? it.tl : 'guten morgen');
        await page.locator('.mic').click();
        if (await page.evaluate(() => window.__recogLang) !== 'fil-PH') await page.waitForFunction(() => window.__recogLang === 'fil-PH');
        if (how !== 'right') {
          await page.getByText('verstanden').waitFor(); await page.locator('.mic').click();
          await page.getByRole('button', { name: 'Klang gut' }).click();
        }
      } else {
        await page.locator('.mic').click(); await page.locator('.mic.live').waitFor(); await page.waitForTimeout(400);
        await page.locator('.mic').click(); await page.getByRole('button', { name: 'Meine Aufnahme' }).waitFor(); assert.equal(await page.locator('.mic.live').count(), 0);
        await shot(`${name}-selbst`); await page.getByRole('button', { name: 'Klang gut' }).click();
      }
      await reveal(); await next.click();
    }
    n++;
    await page.waitForFunction(async ([i, date]) => { const v = await (await import('/js/db.js')).getKV('session'); return !v || v.i > i || v.date !== date; }, [s.i, s.date]);
    await page.waitForTimeout(30);
  }
}

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: root, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const fresh = async (opt, ctxOpt = {}) => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, permissions: ['microphone'], ...ctxOpt });
    await c.addInitScript(mocks, opt);
    page = await c.newPage();
    page.on('pageerror', (e) => errors.push(e.stack)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('request', (r) => { if (!/^(http:\/\/localhost|data:|blob:)/.test(r.url())) errors.push(`Fremder Server: ${r.url()}`); });
    page.on('dialog', (d) => d.accept());
    await page.goto(URL_);
    return c;
  };
  const jump = (c, n) => c.clock.setFixedTime(new Date(new Date(2026, 5, 1, 10).getTime() + n * 864e5));
  let ctx;
  try {
    if (PART.includes('a')) {
    ctx = await fresh();
    await jump(ctx, 0); await page.reload();
    await page.getByText('So lernst du hier').waitFor(); await shot('01-intro');
    await page.getByRole('button', { name: 'Heute lernen' }).click();
    let n = await playSession('right', 'tag1');
    await shot('09-fertig');
    log(`Tag 1 komplett (${n} Schritte), kein Deutsch vor einer Antwort`);
    assert.ok((await st('s=>Object.keys(s.cards).length')) >= 5);

    await page.reload(); await page.getByText('Für heute geschafft').waitFor();
    assert.match(await page.locator('.facts').first().textContent(), /^1 Tag in Folge · [3-5] Ausdrücke ·/);
    log('Fortschritt übersteht Neuladen');

    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(async () => (await (await caches.open('tagalog-v1')).keys()).length >= 20);
    await jump(ctx, 1);
    srv.kill(); await ctx.setOffline(true); await new Promise((r) => setTimeout(r, 300));
    await page.reload(); await page.getByRole('button', { name: 'Heute lernen' }).waitFor(); await shot('02-heute');
    await page.getByRole('button', { name: 'Heute lernen' }).click();
    await playSession('mixed', 'tag2', 4);
    await page.reload();
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Weiterlernen' }).click();
    n = await playSession('mixed', 'tag2');
    assert.match(await page.locator('.finish dl').textContent(), /2/);
    log('Tag 2 ganz offline (Server aus), mit Fehlern, Neuladen mittendrin und Fortsetzen');
    const due = await st('s=>Object.entries(s.cards).filter(([,c])=>c.due<"2026-06-03").length');
    assert.equal(due, 0); log('Nach der Sitzung ist nichts mehr heute fällig');

    const srv2 = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: root, stdio: 'ignore' });
    process.on('exit', () => srv2.kill());
    await new Promise((r) => setTimeout(r, 800)); await ctx.setOffline(false);
    for (let d = 2; d < 7; d++) {
      await jump(ctx, d); await page.reload();
      await page.getByRole('button', { name: 'Heute lernen' }).click(); await playSession(d % 2 ? 'right' : 'mixed', 'spaeter');
    }
    assert.equal(seen.size, 6); log(`Sieben Tage am Stück, alle Übungstypen: ${[...seen].join(', ')}`);

    srv2.kill(); await ctx.close();
    }
    if (PART.includes('c')) {
    const srvC = PART.includes('a') ? spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: root, stdio: 'ignore' }) : null;
    process.on('exit', () => srvC?.kill()); await new Promise((r) => setTimeout(r, 500));
    ctx = await fresh(); await jump(ctx, 0); await page.reload();
    await page.getByRole('button', { name: 'Heute lernen' }).click(); await playSession('right', 'c-tag1');

    // Aufnahme ersetzt TTS
    await page.goto(`${URL_}#juan`); await page.getByText('Hi Juan!').waitFor(); await shot('03-juan');
    const play = () => page.evaluate(async () => (await import('/js/audio.js')).play('Salamat po'));
    assert.equal(await play(), 'tts');
    const row = page.locator('[data-key="salamat po"]');
    await row.locator('.rec').click(); await row.locator('.rec.live').waitFor(); await page.waitForTimeout(1500); await row.locator('.rec').click();
    await row.getByRole('button', { name: 'Aufnahme löschen' }).waitFor();
    const before = await page.evaluate(() => window.__spoken.length);
    assert.equal(await play(), 'recording');
    assert.equal(await page.evaluate(() => window.__spoken.length), before);
    assert.equal(await page.evaluate(async () => (await (await import('/js/db.js')).get('recordings', 'salamat po')).mime), 'audio/wav');
    log('Aufnahme (WAV) ersetzt die Computerstimme');

    // Prüfen + korrigieren
    await row.getByRole('checkbox').check(); await page.waitForTimeout(100);
    await page.reload(); await page.getByText('Hi Juan!').waitFor();
    await page.getByRole('button', { name: 'Geprüft', exact: true }).click(); await page.locator('[data-key="salamat po"]').waitFor();
    assert.equal(await st('s=>s.content.items.find(i=>i.id==="salamat-po").verified'), true);
    await page.getByRole('button', { name: 'Alle', exact: true }).click();
    const r2 = page.locator('[data-key="wala lang"]'); await r2.getByRole('button', { name: 'Korrigieren' }).click();
    await page.getByLabel('Tagalog').fill('Wala lang naman'); await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.locator('[data-key="wala lang naman"]').waitFor();
    log('Häkchen und Korrektur bleiben gespeichert');

    // Eigene Sätze
    await page.goto(`${URL_}#saetze`);
    await page.getByLabel('Auf Tagalog').fill('Halika dito!'); await page.getByLabel('Bedeutung auf Deutsch').fill('Komm mal her!');
    await page.getByRole('button', { name: '😂 einfügen' }).click(); await page.getByRole('button', { name: 'Speichern' }).click();
    await page.locator('.row', { hasText: 'Halika dito!' }).waitFor(); await shot('04-saetze');
    german.push('Komm mal her!');
    await jump(ctx, 1); await page.goto(`${URL_}#heute`); await page.reload();
    await page.getByRole('button', { name: 'Heute lernen' }).click(); await playSession('right', 'eigene');
    const own = await st('s=>s.cards[s.custom[0].id]'); assert.equal(own.reps, 1); assert.equal(own.due, '2026-06-03');
    log('Eigener Satz kommt in Sitzung und SRS');

    // Export
    await page.goto(`${URL_}#mehr`); await page.getByText('Sichern und Austauschen').waitFor(); await shot('05-mehr');
    const dl = async (btn) => {
      await page.getByRole('button', { name: btn }).click();
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Auf dem Gerät speichern' }).click()]);
      const f = path.join(os.tmpdir(), d.suggestedFilename()); await d.saveAs(f); await page.goto(`${URL_}#heute`); await page.goto(`${URL_}#mehr`); return f;
    };
    const pack = await dl('Nur Aufnahmen und Sätze'); const full = await dl('Komplettes Backup');
    const cardsBefore = await st('s=>s.cards');
    await ctx.close();

    // Anderes Gerät ohne Stimme
    ctx = await fresh({ voice: false, recog: 'none' }, { colorScheme: 'dark' });
    await page.getByRole('button', { name: 'Erst mal umsehen' }).click();
    await page.getByText('keine philippinische Stimme').waitFor(); await shot('06-ohne-stimme-dunkel');
    await page.getByRole('button', { name: 'Heute lernen' }).click(); await playSession('mixed', 'stumm');
    log('Ohne Stimme und ohne Spracherkennung: Hinweis, Selbstbewertung, Sitzung läuft durch');
    const mine = await st('s=>s.cards');
    await page.goto(`${URL_}#mehr`);
    await page.locator('#import').setInputFiles({ name: 'kaputt.json', mimeType: 'text/plain', buffer: Buffer.from('{"a":1}') });
    await page.getByText('keine gültige Datei').waitFor();
    await page.locator('#import').setInputFiles(pack); await page.getByText('1 Aufnahme übernommen').waitFor();
    assert.equal(await play(), 'recording'); assert.deepEqual(await st('s=>s.cards'), mine);
    assert.equal(await st('s=>s.content.items.find(i=>i.id==="salamat-po").verified'), true);
    assert.equal(await st('s=>s.custom.length'), 1);
    log('Import von Aufnahmen: Ton, Häkchen, Sätze da, eigener Fortschritt unberührt');
    await page.locator('#import').setInputFiles(full); await page.getByRole('button', { name: 'Alles ersetzen' }).click();
    await page.getByText('Backup wiederhergestellt').waitFor(); assert.deepEqual(await st('s=>s.cards'), cardsBefore);
    log('Komplettes Backup stellt den Fortschritt exakt wieder her');
    await ctx.close();
    }
    if (PART.includes('b')) {
    ctx = await fresh({ recog: 'error' });
    await page.getByRole('button', { name: 'Heute lernen' }).click(); await page.locator('.step').waitFor();
    await page.evaluate(async () => { const d = await import('/js/db.js'); const s = await d.getKV('session'); s.i = s.steps.findIndex((x) => x.type === 'speak'); await d.setKV('session', s); });
    await page.reload(); await page.locator('.mic').click(); await page.getByText('Spracherkennung geht hier gerade nicht').waitFor();
    await page.getByRole('button', { name: 'Aufnehmen' }).waitFor(); log('Sprache nicht unterstützt: Umschalten auf Selbstbewertung');
    await page.goto(`${URL_}#mehr`); await page.getByRole('switch', { name: 'Nur geprüfte Sätze' }).check();
    await page.evaluate(async () => (await import('/js/db.js')).setKV('session', null));
    await page.goto(`${URL_}#heute`); await page.getByRole('button', { name: 'Heute lernen' }).click(); await page.getByText('Noch nichts zu lernen').waitFor();
    log('Filter „Nur geprüfte Sätze“ greift');

    // Kein Überlauf auf kleinem Display
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`${URL_}#juan`); await page.getByRole('button', { name: 'Der Reihe nach aufnehmen' }).click();
    await page.locator('.guided .rec').click(); await page.locator('.guided .rec.live').waitFor(); await page.waitForTimeout(1300);
    await page.locator('.guided .rec').click(); await page.getByRole('button', { name: 'Weiter', exact: true }).click(); await page.getByText('2 von').waitFor();
    await shot('07-gefuehrt'); log('Geführtes Aufnehmen');
    for (const x of ['#heute', '#saetze', '#juan', '#mehr', '#intro']) {
      await page.goto(URL_ + x); await page.waitForTimeout(150);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Überlauf ${x}`);
    }
    log('Kein seitliches Scrollen bei 320 px');
    }
    assert.deepEqual(errors, []); log('Keine Fehler in der Konsole, keine fremden Server');
  } catch (e) { if (shots) await page.screenshot({ path: path.join(shots, 'FEHLER.png') }).catch(() => {}); console.error(e, errors); process.exitCode = 1; } finally { await browser.close(); srv.kill(); process.exit(); }
})();
