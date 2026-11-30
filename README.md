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

| Taste | Aktion |
|---|---|
| W / S | Gas / Bremse, rückwärts |
| A / D | Lenken |
| Shift | Galopp (Pferd) |
| Leertaste | Handbremse |
| F | Auto ↔ Pferd (nur im Stand) |
| V | Kamera: Auto → 1st Person → 3rd Person |
| Maus (Klick ins Bild) | Umschauen |
| T / Enter | Chat |
| F2 | Admin-Panel (nur Admin) |

Auf dem Tablet erscheinen Touch-Buttons; Wischen schaut sich um.

**Automatische Kamera:** Fahren/Reiten = 1st Person (Cockpit/Sattel). Rückwärts, Sprung oder >2,5 s Stillstand = 3rd Person.

## Admin (`dranoelgaming`)

Der Name ist reserviert und nur mit Admin-Passwort nutzbar. Jede Admin-Aktion prüft der Server.

- Spieler: hin-teleportieren, herholen, alle herholen, einfrieren, Fahrzeug erzwingen, Respawn, Kick, Ban/Entbannen
- Welt: Uhrzeit, Zeitraffer, Zeit anhalten, Wetter (klar/Nebel/Regen), Tempo-Faktor, Autos/Pferde erlauben, Max. Spieler, Begrüßungstext
- Ankündigungen an alle

## Aufbau

- `shared/world.js` – deterministisches Terrain, Bäume, Fahrzeugwerte (Client + Server)
- `server/index.js` – Express + WebSocket, 15 Hz Snapshots, Plausibilitätsprüfung der Bewegung, Admin-Befehle
- `public/game.js` – Babylon.js: PBR, Himmel mit Tag/Nacht, Kaskadenschatten, Post-Processing, Fahrphysik, Interpolation, HUD, Chat, Admin-Panel

## Nächste Schritte

1. Echte 3D-Modelle (glTF) für Auto, Pferd, Reiter, Bäume statt Primitive
2. Terrain-Texturen (PBR-Splatmaps) + Gras, Straßen, Dörfer
3. Autoritative Server-Physik (Rapier) statt Plausibilitätsprüfung
4. Bans/Einstellungen persistent speichern (SQLite)
5. Hosting (z. B. Render, Railway, Fly.io) mit HTTPS

## Online stellen (Render, kostenlos)

1. Repo auf GitHub pushen.
2. Auf render.com mit GitHub anmelden → **New → Blueprint** → dieses Repo wählen (`render.yaml` wird erkannt).
3. Bei `ADMIN_PASSWORD` ein eigenes, sicheres Passwort eintragen → **Apply**.
4. Nach dem Build ist das Spiel unter `https://open-world-xxxx.onrender.com` erreichbar.

Hinweis: Der Gratis-Plan schläft nach 15 Minuten ohne Besucher ein; der erste Aufruf dauert dann ca. 30–60 s. Für dauerhaftes Spielen den Starter-Plan nehmen. Alternativ läuft das `Dockerfile` auf Railway, Fly.io oder jedem VPS.

## Datenbank

Der Server speichert in SQLite (`data/game.db`, eingebaut in Node.js ≥ 22.13):

- Welt-Einstellungen aus dem Admin-Panel (Uhrzeit, Wetter, Tempo …)
- Bans
- Spieler: letzte Position, Fahrzeug, Farbe, Spielzeit, gefahrene Strecke, Besuche

Speicherort per `DATA_DIR` änderbar. **Auf Render** braucht es dafür eine Persistent Disk (Starter-Plan), Mount-Pfad z. B. `/var/data` und `DATA_DIR=/var/data` – im Gratis-Plan wird die Datenbank bei jedem Neustart geleert.

## GitHub Actions

`.github/workflows/ci.yml` läuft bei jedem Push: installiert alles, prüft die Syntax und startet `npm test`. Der Test fährt den echten Server hoch, spielt Admin + Spieler durch, startet neu und prüft, dass Wetter, Bans, Position und Statistik erhalten bleiben.
