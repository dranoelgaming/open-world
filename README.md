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

## 👑 Admin-Werkzeuge im Fahrrad- und Skate-Simulator

Im Menü unten auf **„👑 Admin-Login“** tippen (oder **F2** drücken).

- **Chef `dranoelgaming`:** Login mit dem Admin-Passwort des Servers (`ADMIN_PASSWORD`, auf Cloudflare als Secret gespeichert, steht nicht im Code)
- **Admin auf Zeit:** Nur der Chef kann im Admin-Menü anderen Spielern Admin geben: Name eintragen, Zeitspanne wählen (5 Minuten bis 30 Tage, eigene Minuten oder für immer) und den angezeigten **Admin-Code** weitergeben. Der Spieler loggt sich mit seinem Namen und dem Code ein. Der Chef sieht alle aktiven Admins mit Restzeit, kann verlängern (+1 Std) oder sofort entfernen. Ist die Zeit um, endet der Admin-Modus automatisch (Countdown oben am ⏳-Knopf)
- Der Server prüft alles über `POST /api/admin` (Aktionen `login`, `check`, `grant`, `list`, `revoke`; signierte Tokens; Liste in SQLite bzw. im Durable Object `AdminRoom`). Nach 5 falschen Versuchen ist die Adresse 10 Minuten gesperrt
- **Geheimcodes:** **F4** drücken (oder 5× schnell auf das Geld tippen) und einen Code eintippen, z. B. `rakete`, `flieg`, `geist`, `mond`, `nacht`, `regen`, `gruen`, `feuerwerk`, `weltraum`, `stopp`, `stunt` (Fahrrad) oder `rakete`, `hover`, `kreisel`, `endlos`, `brett`, `farbe`, `feuerwerk` (Skate). Alle Codes stehen im Admin-Menü. Sie wirken nur für Admins. `dranoel` öffnet den Admin-Login
- **Geheime Kombination:** ↑ ↑ ↓ ↓ ← → ← → startet den Party-Modus (Rakete, Regenbogen, Feuerwerk …)
- **Fotomodus:** blendet alle Anzeigen aus (F2 beendet ihn)
- **Fahrrad-Simulator:** Geld (+1.000/+10.000 €), alle Räder, alle Upgrades, Superkraft ×3, unendliche Ausdauer, unverwundbar, Verkehr an/aus, Teleport (Stadtmitte, Zeitfahr-Start, Auftrag, höchster Punkt), Tageszeit, Auftrag sofort erledigen, Spielstand zurücksetzen
- **Skate-Simulator:** Geld, alle Boards, Können auf Maximum, alle Ziele, Mondschwerkraft, kein Sturz, Mega-Sprung und Tempo, +60 s Session-Zeit, alle goldenen Rollen, Teleport (Quarterpipe, Halfpipe, Treppe, Funbox), Spielstand zurücksetzen
- **Admin-Spaß im Fahrrad-Simulator:** 🚀 Raketen-Antrieb (Shift, bis ~160 km/h), 🕊️ Fliegen (Leertaste hoch, X runter, in der Luft keine Hindernisse), 🦘 Hüpf-Rad (Leertaste), 🎳 Auto-Bowling (angefahrene Autos fliegen weg), 🦖 Riesen-Rad und 🐭 Mini-Rad, 🌈 Regenbogen-Spur, 🐌 Zeitlupe und ⏩ Zeitraffer, 🌙 Nacht mit Fahrradlicht und leuchtenden Laternen, 🎉 Konfetti, 💸 Geldregen, Teleport per Klick auf die große Karte. Dazu Stadt & Verkehr: alle Ampeln grün oder rot, alle Autos anhalten, Stau mit 40 Autos, Fußgänger an/aus, Wetter wechseln, Film-Look an/aus, Stunt-Sturz, unsichtbar, Turbo-Autos, Zeit anhalten, alle Fußgänger umwerfen, Feuerwerk, Mond-Schwerkraft, ab ins All, Party-Modus
- **Admin-Spaß im Skate-Simulator:** 🚀 Raketen-Board (W), 🛸 Hoverboard (Leertaste in der Luft halten), ✨ Punkte ×10, 🦖 Riesen-Skater, 🐭 Mini-Skater, 🛹 Riesen-Board, 🌈 Regenbogen-Spur, 🐌 Zeitlupe, 🎉 Konfetti, 💸 Geldregen, 🎆 Feuerwerk, 🌀 Super-Drehen, ♾️ Endlos-Session, 🎨 Zufalls-Look, 🎉 Party-Modus
- Hinweis: Beide Spiele speichern im Browser. Der Code schützt das Admin-Menü, aber wer sich auskennt, kann seinen eigenen Spielstand im Browser trotzdem ändern

## 🎢 Achterbahn-Simulator

Unter **`/achterbahn/`** (lokal http://localhost:3000/achterbahn/) baut man eine eigene Achterbahn und fährt danach selbst mit:

- **Bauen:** Teil anklicken, dann wird es an die Bahn angehängt. Mit der Maus über einem Teil zeigt eine grüne Vorschau, wo es hinkommt. Es gibt Gerade, Kurven (90° und 45°), Kettenlift, Anstieg, Abfahrt, Airtime-Hügel, Bremse, Steilabfahrt, Spiralen, Looping, Schraube und Booster. Teile, die in den Boden, aus dem Bauplatz, über 75 m oder in andere Schienen gehen würden, lassen sich nicht bauen. Oben steht immer gleich, ob der Zug ins Ziel kommt und wie aufregend die Bahn ungefähr ist
- **Echte Physik:** Der Zug hat keinen Motor. Nur Kettenlift und Booster geben Schwung, sonst rollt er nur mit Schwerkraft, Reibung und Luftwiderstand. Wer vor einem Hügel oder Looping zu wenig Höhe hat, bleibt stecken. Kurven werden automatisch passend zum Tempo geneigt, Loopings haben Tropfenform, Kurven haben Übergangsbögen
- **Mitfahren:** drei Kameras (vorne sitzen, hinterher, Zuschauer), Tempo- und g-Anzeige, Fahrtwind und Ketten-Klackern, Fahrgäste reißen bei Airtime die Arme hoch
- **Bewertung:** Aufregung, Intensität und Übelkeit aus Tempo, Höhe, Airtime, Überschlägen und g-Kräften. Zu heftige Kräfte (über 5,5 g, unter −1,6 g oder zu viel Seitenkraft) halbieren die Aufregung. Mit Geld schaltet man neue Bauteile frei, dazu gibt es 11 Ziele mit Belohnung und 3 Vorlagen (Familienbahn, Looping-Blitz, Hyper-Coaster)
- **Admin** (wie in den anderen Simulatoren, F2/F4): Geld, alle Bauteile, Mondschwerkraft, Raketen-Zug, nie stecken bleiben, Zeitlupe/Turbo, Regenbogen-Zug, Nachtfahrt mit leuchtenden Schienen, Riesenköpfe, Konfetti, Feuerwerk, Party-Modus. Geheimcodes: `rakete`, `mond`, `nacht`, `regenbogen`, `riesenkopf`, `zeitlupe`, `turbo`, `geld`, `konfetti`, `feuerwerk`
- Strecke, Physik und Bewertung stehen in `shared/coaster.js` (Tests: `test/coaster.test.js`), Grafik und Spielablauf in `public/achterbahn/achterbahn.js`. Der Spielstand liegt im Browser (localStorage)

| Taste | Aktion |
|---|---|
| Maus ziehen / Rad | Kamera drehen / zoomen (rechte Maustaste: schieben) |
| ⌫ oder Z | Letztes Teil entfernen |
| Enter | Probefahrt |
| C | Kamera beim Fahren wechseln |
| Esc | Fahrt abbrechen / Menü |

## 🛹 Skate-Simulator

Unter **`/skate/`** (lokal http://localhost:3000/skate/) läuft ein Skate-Simulator für eine Person:

- **Skatepark:** Quarterpipes, eine Halfpipe, eine Funbox mit Rail, Kicker, Ledges, Flachrails sowie eine Plattform mit Treppe, Geländer und Bank-Rampe. Dazu Graffiti, ein Zaun und die Stadt drumherum
- **Fahrphysik:** Das Board rollt auf einem Höhenfeld (echte Schwerkraft in Rundungen). Anschieben, Bremsen, Pumpen in der Halfpipe (W halten), Vert-Air an der Kante, Fakie-Landungen
- **Tricks:** Ollie, Kickflip, Heelflip, Pop Shove-it, 360 Flip, Varial Kickflip, Hardflip, Indy und Melon Grab, Drehungen (180–900), Manuals
- **Grinds:** 50-50, 5-0, Nosegrind, Crooked, Boardslide, Lipslide auf Rails, Kanten und Coping, mit Gleichgewichts-Anzeige
- **Combos:** Tricks hintereinander ergeben Punkte × Anzahl. Wiederholungen zählen weniger, ein Manual nach der Landung hält die Combo am Leben, ein Sturz kostet sie
- **Session (2 Minuten):** Punkte sammeln und 5 goldene Rollen finden. 11 Ziele mit Belohnung, Bestwert, Geld je nach Punkten
- **Shop:** 6 Boards mit eigener Grafik, Können (Tempo, Pop, Drehen, Gleichgewicht), Farbe von T-Shirt und Mütze. Regular- oder Goofy-Stellung
- 4 Kameras (C) inklusive Fischauge, eingebauter Hip-Hop-Beat (M), Touch-Knöpfe für Handy und Tablet
- Physik, Park, Tricks und Ziele stehen in `shared/skate.js` (Tests: `test/skate.test.js`), Grafik und Spielablauf in `public/skate/skate.js`. Der Spielstand liegt im Browser (localStorage)

| Taste | Aktion |
|---|---|
| W / S | Anschieben (halten = pumpen) / Bremsen |
| A / D | Lenken, in der Luft drehen, Gleichgewicht halten |
| Leertaste | Ollie |
| J K L U I O | Kickflip, Heelflip, Shove-it, 360 Flip, Varial, Hardflip |
| H / G (halten) | Indy / Melon Grab |
| E (halten) | Manual (mit W/S balancieren) |
| C · M · R · Esc | Kamera · Musik · Neustart · Menü |

## 🚲 Fahrrad-Simulator

Unter **`/fahrrad/`** (lokal http://localhost:3000/fahrrad/) läuft ein Fahrrad-Simulator für eine Person:

- **Welt:** Stadt mit 36 Häuserblöcken, Bürgersteigen, Zebrastreifen, Laternen, Park und 8 Läden. Drumherum eine 3 km lange Landstraße durch Hügel, Wälder und an Seen vorbei, mit 5 Bauernhöfen
- **Fahrphysik:** Tretkraft, Drehmoment und Trittfrequenz, echte Gangübersetzungen, Luft- und Rollwiderstand, Steigungen, Bremse, Kurvenlage. Gras bremst (außer beim Mountainbike), Bordsteine rütteln
- **Ausdauer:** Normales Treten geht immer, Sprinten (Shift) kostet Kraft. Trinkflaschen an der Straße füllen sie wieder auf
- **Verkehr:** Autos fahren durch die Stadt, biegen ab, bremsen für dich und hupen, wenn du im Weg stehst. Ein Zusammenstoß heißt Sturz
- **Realismus:** Beim Sturz fliegt der Fahrer vom Rad, überschlägt sich und bleibt liegen. Fußgänger laufen auf den Gehwegen, weichen aus und fallen um, wenn man sie anfährt. Wetter (sonnig, bewölkt, Regen mit nassen, spiegelnden Straßen und Regengeräusch) und ein Film-Look (entsättigte Farben, warme Lichter, Körnung, Glühen), beides in den Einstellungen
- **Verkehr wie echt:** Ampeln an allen Kreuzungen (Autos halten bei Rot, Hinweis wenn du über Rot fährst), Autos mit Stoßstangen, Spiegeln, Kennzeichen, Scheinwerfern, Bremslichtern und Blinkern
- **Nacht:** Tageszeit „Nacht“ mit erleuchteten Fenstern, Lichtkegeln unter Laternen und vor Autos und Fahrradlicht
- **Mehr Pixel:** Grafikstufe „Ultra“ (rendert über Bildschirm-Auflösung, 4096er-Schatten, 8× Kantenglättung), auf Hoch und Ultra 2k-Fototexturen; Straße und Gehweg haben echte Fototexturen (Poly Haven, CC0)
- **Lieferaufträge (J):** Beim Laden abholen, in der Zeit ausliefern, Zeitbonus. Zerbrechliche Ware geht bei Stürzen kaputt
- **Zeitfahren:** Am blauen Strahl startet ein Rennen durch 12 Tore auf der Landstraße, mit Rekord
- **Fahrradladen:** Hollandrad, Trekkingrad, Mountainbike, Rennrad und E-Bike. Dazu Training, Ausdauer-Training, Lenkerkorb und Rahmenfarbe
- Schaltautomatik oder selbst schalten (Q/E), 4 Kameras (C), Minikarte und große Karte (M), Klingel (B), Tageszeit, Verkehrsmenge, Touch-Steuerung
- Physik, Welt und Aufträge stehen in `shared/fahrrad.js` (Tests: `test/fahrrad.test.js`), Grafik und Spielablauf in `public/fahrrad/fahrrad.js`. Der Spielstand liegt im Browser (localStorage)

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
