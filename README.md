# Kain na! – Tagalog für jeden Tag

Eine kostenlose Lern-App für casual Manila-Taglish, etwa 15 Minuten am Tag. Kein Konto, kein Tracking, kein Server. Funktioniert offline und lässt sich auf dem Handy installieren.

**Wichtig:** Alle Tagalog-Sätze hat eine KI geschrieben. Kein Muttersprachler hat sie bisher geprüft, deshalb steht überall `"verified": false`. Lass Juan im **Juan-Modus** drüberschauen.

## Am Computer starten

```bash
python3 -m http.server
```

Dann <http://localhost:8000> öffnen. Die `index.html` direkt anzuklicken funktioniert nicht.

## Kostenlos aufs Handy (GitHub Pages)

1. Auf [github.com](https://github.com) ein **öffentliches** Repository anlegen und den **Inhalt** dieses Ordners hochladen („Add file → Upload files“). `index.html` muss ganz oben liegen.
2. Im Repository **Settings → Pages** öffnen, bei „Branch“ `main` und `/ (root)` wählen, speichern. Nach ein bis zwei Minuten steht dort deine Adresse: `https://4mlelie.github.io/tagalog_/`
3. Adresse am Handy öffnen und installieren. Android (Chrome): Menü → „App installieren“. iPhone (Safari): Teilen → „Zum Home-Bildschirm“.

Erst installieren, dann lernen: Auf dem iPhone hat die installierte App einen eigenen Speicher, getrennt von Safari. Außerdem löscht Safari Daten von Websites, die man länger nicht öffnet.

Dein Fortschritt und die Aufnahmen bleiben auf deinem Gerät. Öffentlich sind nur die Dateien im Repository, darunter die Beispielsätze mit „Amelie“, „Juan“ und „Vienna“. Wenn dich das stört, ändere die Namen vorher in `/content`.

## Ton

Die App nimmt immer den besten verfügbaren Ton:

1. **Aufnahme** von Juan oder seinen Eltern
2. **Philippinische Stimme** des Geräts
3. Sonst bleibt der Satz stumm und die App zeigt einen Hinweis.

- **Android:** Einstellungen → „Sprachausgabe“ suchen → Google-Sprachausgabe → Sprachdaten installieren → Filipino
- **iPhone:** Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen. Ob Filipino dabei ist, hängt von der iOS-Version ab.
- **Computer:** Microsoft Edge bringt philippinische Stimmen mit, braucht dafür aber Internet.

Paare wie *bása / basâ* unterscheiden sich nur in Betonung oder Stopplaut. Computerstimmen treffen das nicht zuverlässig, deshalb kommen diese Paare erst dran, wenn **beide** Wörter aufgenommen sind.

## So nimmt Juan auf

1. Schick Juan deine Adresse mit `#juan` am Ende: `https://4mlelie.github.io/tagalog_/#juan`
2. Er tippt auf **„Der Reihe nach aufnehmen“**, erlaubt das Mikrofon und spricht. Stille wird abgeschnitten, die Lautstärke angeglichen. Er kann jederzeit aufhören und später weitermachen.
3. In der Liste setzt er bei guten Sätzen das Häkchen **„Stimmt so“**. Falsches korrigiert er mit dem Stift.
4. **„Aufnahmen verschicken“** → Teilen, zum Beispiel per WhatsApp. Am iPhone am besten noch am selben Tag.
5. Du speicherst die Datei und wählst **Mehr → Datei importieren**. Dein Fortschritt bleibt dabei unberührt. Gibt es eine Aufnahme doppelt, gewinnt die neuere.

Juan soll auch deine eigenen Sätze einsprechen? Dann schick ihm zuerst deine Datei („Nur Aufnahmen und Sätze“), er importiert sie.

**Backup:** Mehr → „Komplettes Backup“ sichert auch den Fortschritt, etwa für ein neues Handy.

## Neue Inhalte

Am einfachsten in der App unter **Meine Sätze**. Für alles andere die Dateien in `/content` bearbeiten. Änderungen siehst du beim zweiten Öffnen mit Internet.

**`items.json`** – Wörter und Ausdrücke

| Feld | Bedeutung |
|---|---|
| `id` | eindeutig, danach nicht mehr ändern (der Fortschritt hängt daran) |
| `tl`, `de` | Tagalog und deutsche Bedeutung |
| `img` | Emojis oder ein Bildpfad. Jedes Bild nur einmal verwenden. |
| `group` | gleiche Gruppe = zu ähnlich, erscheint nie zusammen als Auswahl (optional) |
| `note` | kurzer Tipp, sichtbar nach dem Auflösen (optional) |
| `verified` | `true`, wenn von einem Muttersprachler geprüft |

**`scenes.json`** – kurze Dialoge. `introduces` listet die neuen Wörter (IDs aus `items.json`), jedes muss wörtlich in einer Zeile vorkommen. Die Reihenfolge der Szenen ist die Lernreihenfolge.

```json
{"id":"kape","title":"Kape tayo","de":"Kaffee trinken","img":"☕","introduces":["kape"],
 "lines":[
  {"who":"tita","tl":"Gusto mo ng kape?","de":"Möchtest du Kaffee?","img":"☕❓","verified":false},
  {"who":"amelie","tl":"Opo, salamat po!","de":"Ja, danke!","img":"😊","verified":false}]}
```

Die Personen stehen oben in derselben Datei unter `speakers`.

**`minimal-pairs.json`** – ähnliche Wörter `a` und `b`. `needsRecording: true` setzen, wenn sie sich nur in Betonung oder Stopplaut unterscheiden.

**`respect.json`** – `drills` mit `polite` (höflich) und `casual` (locker). `item` ist das passende Wort aus `items.json`. `persons` sind die Gesprächspartner.

**Eigene Bilder:** Datei in `/assets/img/` legen und eintragen: `"img":"assets/img/adobo.jpg"`. Am besten unter 200 KB. Fotos im Repository sind öffentlich.

Aufnahmen hängen am Text. Änderst du einen Satz, passt die alte Aufnahme nicht mehr und wird nicht abgespielt.

## Technik und Tests

Reines HTML, CSS und JavaScript, kein Build-Schritt. Wiederholt wird mit einem einfachen SM-2 (`js/srs.js`): 1 Tag, 3 Tage, dann wachsend. Bei Fehlern geht es am nächsten Tag weiter. Sind mehr als 24 Ausdrücke fällig, gibt es an dem Tag nichts Neues, bis der Rückstand kleiner ist.

Die Spracherkennung ist optional. Je nach Browser verarbeitet Google oder Apple dabei deine Stimme. Unter „Mehr“ kannst du sie ausschalten.

Logik und Inhalte prüfen (Node 20 oder neuer, nach jeder Änderung in `/content` sinnvoll):

```bash
npm test
```

Kompletter Durchlauf im Browser (braucht Playwright):

```bash
node tests/e2e/run.cjs
```
