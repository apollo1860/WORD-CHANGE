# Wortwandel

Ein Wortleiter-Spiel auf Deutsch: Verwandle ein zufälliges Wort aus vier Buchstaben in ein Zielwort. In jedem Zug änderst du genau **einen** Buchstaben, und jedes Zwischenwort muss ein echtes deutsches Wort sein.

```
KALT → HALT → HART → WART → WARM
```

## Spielen

Die Seite ist rein statisch und braucht keinen Build-Schritt. `index.html` im Browser öffnen oder lokal bereitstellen:

```bash
python3 -m http.server 8000
```

Danach `http://localhost:8000` öffnen. Für GitHub Pages reicht es, das Repository als Pages-Quelle einzustellen.

## Funktionen

- **Tagesrätsel** (für alle gleich, pro Tag und Schwierigkeit) und **freies Spiel** mit beliebig vielen Rätseln
- Drei Schwierigkeiten: Leicht (3 Züge), Mittel (4–5), Schwer (6–9)
- Der **Bestweg** (kürzester möglicher Weg) wird per Breitensuche berechnet; im Bestweg gibt es drei Sterne
- **Tipps**: erster Klick zeigt das Feld, zweiter Klick den Buchstaben
- **Lösung zeigen**: blendet den kürzesten Weg vom aktuellen Wort aus Schritt für Schritt ein
- Zurücknehmen, Statistik mit Tagesserie, Ergebnis zum Teilen kopieren
- Jedes gespielte Wort hat einen Link zum Nachschlagen im Duden
- Bedienung per Maus/Touch, Bildschirmtastatur (QWERTZ mit Ä, Ö, Ü, ß) oder Tastatur: `←`/`→` Feld wählen, Buchstabe tippen, `Enter` prüfen, `⌫` verwerfen, `Strg`+`Z` zurück
- Effekte: Holzlettern, die beim Ändern umklappen, Funken bei Treffern, Schütteln bei ungültigen Wörtern, Konfetti und Wellen beim Sieg, treibende Lettern im Hintergrund, ein Logo, das sich selbst Buchstabe für Buchstabe wandelt, und Klänge per Web Audio (abschaltbar)
- Spielstand und Statistik werden im Browser gespeichert; `prefers-reduced-motion` wird beachtet

## Wortliste

Der Duden bietet keine freie Schnittstelle, deshalb bringt das Spiel seine eigene Liste mit (`js/words.js`):

- **Erlaubte Wörter** (~1.480): alle Wörter mit vier Buchstaben, die das Hunspell-Wörterbuch *igerman98* (de_DE, neue Rechtschreibung) akzeptiert, inklusive gebeugter Formen wie *ging*, *Kühe* oder *hält*. Eigennamen und Abkürzungen wurden herausgefiltert.
- **Start- und Zielwörter** (~600): geläufige Grundformen, gewichtet nach Häufigkeit aus *FrequencyWords* (OpenSubtitles).

Quellen: [igerman98](https://www.j3e.de/ispell/igerman98/) (GPLv2/GPLv3), [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords) (CC BY-SA 4.0).

## Aufbau

```
index.html      Markup und Dialoge
css/style.css   Gestaltung und Animationen
js/words.js     Wortliste
js/game.js      Spiellogik, Effekte, Klang
```
