# Open World – 3D-Multiplayer-Browsergame

Realistisch angehauchte offene Welt (2,4 × 2,4 km Insel) für 10–30 Spieler. Man fährt **Auto** oder reitet **Pferd**.

## Starten

```bash
npm install
ADMIN_PASSWORD=deinGeheimesPasswort npm start
# -> http://localhost:3000
```

Ohne `ADMIN_PASSWORD` erzeugt der Server beim Start ein Einmal-Passwort und schreibt es in die Konsole.

## Steuerung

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
- `server/store.js` – Datenbank (SQLite), `server/index.js` – lokaler Node-Server
- `public/game.js` – Babylon.js: PBR, Himmel mit Tag/Nacht, Kaskadenschatten, Post-Processing, Fahrphysik, Interpolation, HUD, Chat, Admin-Panel

## Nächste Schritte

1. Echte 3D-Modelle (glTF) für Auto, Pferd, Reiter, Bäume statt Primitive
2. Terrain-Texturen (PBR-Splatmaps) + Gras, Straßen, Dörfer
3. Autoritative Server-Physik (Rapier) statt Plausibilitätsprüfung

## Online (Cloudflare)

Live: **https://open-world.jonathanrontgen7.workers.dev**

- `worker/index.js` – Cloudflare Worker: liefert die Dateien aus, `/ws` geht an das Durable Object `GameRoom`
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
