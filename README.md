# Open World – 3D-Multiplayer-Browsergame

Realistisch angehauchte offene Welt (2,4 × 2,4 km Insel) für 10–30 Spieler. Man fährt **Auto** oder reitet **Pferd**.

## Starten

```bash
npm install
ADMIN_PASSWORD=deinGeheimesPasswort npm start
# -> http://localhost:3000
```

Ohne `ADMIN_PASSWORD` erzeugt der Server beim Start ein Einmal-Passwort und schreibt es in die Konsole.

## 🚵 Mountainbike 3D (Multiplayer)

Unter **`/bike/`** (lokal http://localhost:3000/bike/) läuft ein eigenes Fahrrad-Spiel im selben Server:

- **100 Strecken** in 12 Themen: Hügelland, Sprung-Park, Skate-Bowl, Wellenbahn, Berg-Abfahrt, Gruselnacht, Rundstrecke, MTB-Trail (Zeitfahren), Wüsten-Dünen, Schnee-Hügel, Halfpipe-Canyon, Felsen-Rücken – je 8–9 Varianten von leicht bis extrem, deterministisch erzeugt (`shared/bike.js`)
- **Multiplayer pro Strecke:** Wer auf derselben Strecke fährt, sieht die anderen live (inkl. Tricks, Crashs, Absteigen), Namensschilder, Chat für alle, Live-Feed mit Combos und Rundenzeiten
- **Fahrphysik:** automatisches Treten, Bremse, Sprung, Rampen mit echtem Absprung, Halfpipe/Bowl mit Vert-Air (automatische 180°-Drehung), Drift, Hindernisse
- **Tricks:** Salto vor/zurück (gedrückt halten), Drehungen 180–900 (in der Luft lenken), 20 Knopf-Tricks (Superman, Tailwhip, Barspin, No-Footer, Can-Can …), Combos mit Bonus. Schief oder mit unfertigem Trick gelandet = Crash
- **Rennen:** Rundstrecke und MTB-Trail haben Checkpoints; der Server misst die Rundenzeit selbst
- **Bestenliste** pro Strecke (beste Combo, beste Runde) und Gesamtpunkte, dauerhaft in SQLite (`data/bike.db` bzw. Durable Object `BikeRoom`). Der Server rechnet die Punkte selbst nach und prüft Tempo, Respawns und Checkpoints

| Taste | Aktion |
|---|---|
| A/D, ←/→ | Lenken (in der Luft: drehen) |
| S/↓ | Bremse (+ scharf lenken = Drift) |
| Leertaste/W/↑ | Sprung |
| Shift | schneller treten |
| Q / E | Salto zurück / vor (halten) |
| 1–0, T | Tricks, Trick-Liste |
| X | Absteigen / Aufsteigen |
| C | Kamera (Verfolger, Weit, Seite, Helm) |
| R | Neustart am Start |
| Enter / Esc | Chat / Menü |

Auf Handy/Tablet: Regler links unten = lenken, Knöpfe rechts (BREMSE, ⬆, ↺, ↻, TRICKS, 🚶, 📷).
Admin (`dranoelgaming`) im Chat: `/kick Name`, `/ban Name`, `/unban Name`, `/say Text`.

## 👹 Monster Morph

Unter **`/monster/`** (lokal http://localhost:3000/monster/) läuft ein 3D-Runner: Dein Monster rennt über einen Steindamm durch einen Lava-Canyon und verwandelt sich unterwegs.

- **Wachsen:** DNA-Kugeln einsammeln, durch Tore laufen (`+15`, `×2`, aber auch `−10`, `÷2`) und kleinere Monster fressen. Zu starke Monster (rote Zahl) und Fallen (Stachelwalze, Pendelhammer, Bodenstacheln) kosten Masse
- **Verwandeln:** Gen-Tore geben sichtbare Körperteile, und jede Stufe erhöht die Kraft um 20 %: Hörner, Stacheln, Krallen, Panzer, Schwanz, Flügel
- **Boss:** Am Ende wartet ein Boss mit eigenem Namen in einer Arena mit Feuerschalen. Der Kampf läuft automatisch; wer schnell tippt (Leertaste/Klick), schlägt öfter zu. Leuchtet der Boss orange, holt er zum schweren Schlag aus: rechtzeitig wischen (oder A/D) = ausweichen und kontern
- **Stimmungen:** Die Level wechseln zwischen Abendrot, Aschesturm, Mondnacht und Glutmittag (Licht, Himmel, Nebel, Lava-Glut)
- **Fortschritt:** Unendlich viele Level (die Stärke des Bosses wird pro Level aus der bestmöglichen Route berechnet), Münzen, Labor-Upgrades, Kraft-Rekord und neue Monster ab Level 3, 6 und 10. Der Spielstand liegt im Browser (localStorage)
- **Ton:** Trommel-Rhythmus (im Boss-Kampf schneller), Brüllen, Treffer und Schritte, alles synthetisch per WebAudio; 🔊-Knopf oben rechts schaltet stumm. Auf dem Handy vibriert es bei Treffern
- **Grafik:** prozedurale Monster mit Schuppenhaut (Voronoi-Normalmap, Clearcoat), Poly-Haven-Felstexturen, glühende Lava mit Bloom, weiche Schatten, ACES-Tonemapping, SSAO auf „Ultra“. Töne werden synthetisch erzeugt (WebAudio)
- Regeln und Streckenerzeugung stehen in `shared/monster.js` (getestet in `test/monster.test.js`), Grafik und Spielablauf in `public/monster/monster.js`

### 🌐 Online-Rennen (Multiplayer)

Im Menü Namen eingeben und **„Online-Rennen“** drücken:

- **Lobby:** Bis zu 6 Spieler pro Rennen. Sobald zwei da sind, läuft ein Countdown von 12 Sekunden, bei vollem Raum sind es nur noch 3 Sekunden
- **Rennen:** Alle laufen dieselbe Strecke (passend zum mittleren Level der Spieler) und sehen die anderen Monster live, mit Namen, Kraft, Verwandlungen und Animationen. Oben rechts steht die Live-Rangliste
- **Gleiche Chancen:** Online zählen keine Labor-Upgrades. Der Server prüft Tempo, Gene und Kraft (höchstens das, was die beste Route hergibt)
- **Sieg:** Wer im Ziel die meiste Kraft hat, gewinnt. Ausgeschiedene landen hinter allen, die das Ziel erreicht haben. 25 Sekunden nach dem Ersten wird gewertet
- **Belohnung & Bestenliste:** Münzen je nach Platz (80/50/30/15). Siege, Podestplätze und die beste Kraft werden dauerhaft gespeichert (SQLite: `data/monster.db` bzw. Durable Object `MonsterRoom`)
- **Chat:** 💬 unten rechts oder Enter. Mit 👥 öffnet sich die Liste aller Spieler, die gerade online sind
- **Münzen verschenken:** In der Spielerliste auf 🎁 tippen oder im Chat `/gift Name 50` schreiben. Erlaubt sind höchstens 500 pro Geschenk und 1000 pro Tag, weil die Münzen im Browser liegen. Spieler, die gerade offline sind, bekommen das Geschenk beim nächsten Login
- **Admin (`dranoelgaming`, mit Passwort):** In der Spielerliste gibt es 👢 Kicken und ⛔ Bannen, außerdem Entbannen, Bann-Liste und 📢 Durchsage. Im Chat gehen `/kick Name`, `/ban Name`, `/unban Name`, `/bans`, `/say Text` und `/coins Name Anzahl` (Münzen ohne Limit). Banns werden dauerhaft gespeichert
- Server-Logik: `server/monster.js` (Transport-unabhängig), Test: `test/monsterServer.test.js`

| Eingabe | Aktion |
|---|---|
| Maus/Finger ziehen, A/D, ←/→ | nach links/rechts laufen |
| Leertaste, Klick, Tippen | im Boss-Kampf zuschlagen |
| Wischen, A/D (im Kampf) | dem schweren Schlag ausweichen |
| ⏸, Esc, P | Pause (auch automatisch beim Verlassen des Tabs) |

## 🔫 Blitzfeld (3D-Online-Shooter)

Unter **`/arena/`** (lokal http://localhost:3000/arena/) läuft ein eigener 3D-Arena-Shooter für dich und deine Freunde:

- **Mit Freunden spielen:** „Raum für Freunde erstellen“ gibt einen 4-stelligen Code. Mit „🔗 Einladen“ kopierst du den Link (`/arena/?raum=CODE`), und wer ihn öffnet, landet direkt in deinem Raum. „Schnelles Spiel“ sucht einen öffentlichen Raum
- **Bis zu 8 pro Raum**, jeder gegen jeden: Wer zuerst 20 Gegner ausschaltet, gewinnt; sonst endet die Runde nach 5 Minuten. Danach gibt es 9 Sekunden Ergebnisse, dann startet die nächste Runde
- **Bots:** Öffentliche Räume starten mit 3 Bots. Im privaten Raum kann der Gastgeber (👑) im Pausenmenü 0–7 Bots hinzufügen. Echte Spieler haben Vorrang
- **Waffen:** Pulsgewehr (Dauerfeuer), Streuer (Schrot, stark auf kurze Distanz) und Langlauf (Zielfernrohr, Kopftreffer = sofort raus). Kopftreffer machen mehr Schaden
- **Arena:** Mittelturm mit Treppen, zwei Häuser mit Brücken, Säulen, Kisten und Deckungsmauern. Auf Turm, Dächern und Gängen liegen Heilpakete (+50)
- **Fair:** Der Server prüft Tempo, Sprunghöhe, Schussursprung, Feuerrate und Munition. Treffer rechnet er selbst nach und spult dabei die Positionen um die Verzögerung zurück. 1,5 s Spawnschutz
- **Statistik:** Siege, Treffer und K/D werden dauerhaft gespeichert (SQLite: `data/arena.db` bzw. Durable Object `ArenaRoom`)
- **Admin (`dranoelgaming`, mit Passwort):** `/kick Name`, `/ban Name`, `/unban Name`, `/bans`, `/say Text`, `/end` (Runde beenden)
- Code: Regeln, Karte, Bewegung `shared/arena.js`, Server `server/arena.js`, Spiel `public/arena/`, Tests `test/arena.test.js` und `test/arenaServer.test.js`

| Eingabe | Aktion |
|---|---|
| WASD | laufen |
| Maus | zielen (Klick ins Bild sperrt die Maus) |
| Linksklick / Rechtsklick | schießen / zielen bzw. Zielfernrohr |
| Leertaste / Shift | springen / rennen |
| R | nachladen |
| 1, 2, 3, Mausrad, Q | Waffe wechseln |
| Tab | Punktetafel |
| Enter / Esc | Chat / Pause |

Auf Handy und Tablet ziehst du links zum Laufen und rechts zum Zielen. Dazu gibt es Knöpfe für 🔥 Schießen, ⤒ Springen, ↻ Nachladen, ◎ Zoom und ⇄ Waffe.

## Steuerung (Open World)

Nur Ich-Perspektive.

| Taste | Aktion |
|---|---|
| W / S | Gas / Bremse – S im Stand = Rückwärtsgang |
| A / D | Lenken |
| Leertaste | Handbremse (Auto) / Springen (Pferd) |
| Shift | Renngalopp (Pferd) |
| F | Auto ↔ Pferd (nur im Stand) |
| R | Auto wieder aufrichten |
| Maus (Klick ins Bild) | Umschauen |
| T / Enter | Chat |
| F2 | Admin-Panel (nur Admin) |

Auf dem Tablet erscheinen Touch-Buttons; Wischen schaut sich um.

## Physik

`shared/vehicle.js` – Auto als Starrkörper: 4 Feder-Dämpfer-Räder, Stabilisatoren, Reifenmodell (vereinfachtes Pacejka) mit Reibungskreis, Gewichtsverlagerung, Motor mit Drehmomentkurve, 6-Gang-Automatik, Luftwiderstand, Überschlag/Aufsetzen. Haftung je nach Boden (Gras, Fels, Schnee, Sand, Wasser). Getestet in `test/vehicle.test.js` (0–100 km/h ≈ 6 s, Bremsweg 100–0 ≈ 37 m, ~0,9 g Querbeschleunigung).

Pferd: Gangarten (Schritt, Trab, Galopp, Renngalopp) mit Trägheit, langsamer bergauf, zu steile Hänge gehen nicht, Springen.

## Assets

- Auto: „Car Concept“ aus den Khronos glTF Sample Assets (CC-BY 4.0), über `/ext/car.glb`
- Bodentexturen und Rinde: Poly Haven (CC0), über `/ext/ph/...`
- Externe Dateien laufen über den eigenen Server (Allowlist in `shared/assets.js`) und werden gecacht.

## Admin (`dranoelgaming`)

Der Name ist reserviert und nur mit Admin-Passwort nutzbar. Jede Admin-Aktion prüft der Server.

- Spieler: hin-teleportieren, herholen, alle herholen, einfrieren, Fahrzeug erzwingen, Respawn, Kick, Ban/Entbannen
- Welt: Uhrzeit, Zeitraffer, Zeit anhalten, Wetter (klar/Nebel/Regen), Tempo-Faktor, Autos/Pferde erlauben, Max. Spieler, Begrüßungstext
- Ankündigungen an alle

## Aufbau

- `shared/world.js` – deterministisches Terrain, Bäume, Fahrzeugwerte (Client + Server)
- `server/game.js` – Spiellogik: 15 Hz Snapshots, Plausibilitätsprüfung der Bewegung, Admin-Befehle
- `server/store.js` – Datenbank (SQLite), `server/index.js` – lokaler Node-Server (`/ws` Open World, `/bike-ws` Mountainbike)
- `shared/bike.js`, `server/bike.js`, `server/bikeStore.js`, `public/bike/` – Mountainbike 3D
- `public/game.js` – Babylon.js: PBR, Himmel mit Tag/Nacht, Kaskadenschatten, Post-Processing, Fahrphysik, Interpolation, HUD, Chat, Admin-Panel

## Nächste Schritte

1. Echte 3D-Modelle (glTF) für Auto, Pferd, Reiter, Bäume statt Primitive
2. Terrain-Texturen (PBR-Splatmaps) + Gras, Straßen, Dörfer
3. Autoritative Server-Physik (Rapier) statt Plausibilitätsprüfung

## Online (Cloudflare)

Live: `https://open-world.<deine-subdomain>.workers.dev`, Mountainbike unter `/bike/`. Die Subdomain steht im Cloudflare-Dashboard unter Workers & Pages. Das Cloudflare-Konto ergibt sich aus dem Schlüssel `CLOUDFLARE_API_TOKEN` (in `wrangler.toml` ist kein Konto fest eingetragen).

- `worker/index.js` – Cloudflare Worker: liefert die Dateien aus, `/ws` geht an das Durable Object `GameRoom`, `/bike-ws` an `BikeRoom`
- Im Durable Object läuft dieselbe Spiellogik (`server/game.js`) wie lokal; die Daten liegen in dessen SQLite-Speicher und bleiben dauerhaft erhalten
- Babylon.js wird vom npm-CDN (jsdelivr) in genau der Version aus `package-lock.json` geladen
- Admin-Passwort ist ein Cloudflare-Secret: `npx wrangler secret put ADMIN_PASSWORD`

Deploy von Hand: `npm run deploy`. Automatisch per GitHub Actions bei jedem Push auf `main`, sobald im Repo das Secret `CLOUDFLARE_API_TOKEN` gesetzt ist.

Lokal mit Cloudflare-Laufzeit testen: `.dev.vars` mit `ADMIN_PASSWORD=...` anlegen, dann `npm run dev:cf`.

Free-Plan-Grenze: Durable Objects zählen eingehende WebSocket-Nachrichten (20 Nachrichten = 1 Request, 100.000 Requests/Tag gratis). Clients senden 10×/s – das reicht für mehrere Stunden Spielzeit am Tag mit kleinen Gruppen. Für tägliche Abende mit 20–30 Leuten den Workers-Paid-Plan (5 $/Monat) nehmen.

## Datenbank

Der Server speichert in SQLite (`data/game.db`, eingebaut in Node.js ≥ 22.13):

- Welt-Einstellungen aus dem Admin-Panel (Uhrzeit, Wetter, Tempo …)
- Bans
- Spieler: letzte Position, Fahrzeug, Farbe, Spielzeit, gefahrene Strecke, Besuche

Lokal liegt sie in `data/game.db` (per `DATA_DIR` änderbar), auf Cloudflare im SQLite-Speicher des Durable Objects. Beide nutzen denselben Code (`server/store.js`).

## GitHub Actions

`.github/workflows/ci.yml` läuft bei jedem Push: installiert alles, prüft die Syntax und startet `npm test`. Der Test fährt den echten Server hoch, spielt Admin + Spieler durch, startet neu und prüft, dass Wetter, Bans, Position und Statistik erhalten bleiben.
