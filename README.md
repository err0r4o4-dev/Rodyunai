# RodYuNai (รถอยู่ไหน)

A web app that shows where your vehicles were last seen. It supports multiple vehicles of any brand or model, and one website works on iOS, Android, and desktop.

> Status: the website reads the real API on this computer. The collector has saved its first real reports. Phones cannot open the website yet. The first board runs the tag firmware, but its location accuracy has not been verified yet.

![Desktop prototype](docs/prototype-desktop.png)

This image is a prototype. [DESIGN.md](DESIGN.md) lists where the real app will differ.

## How It Works

1. An ESP32 on the vehicle broadcasts a Bluetooth signal.
2. A passing Apple device hears the signal and sends an encrypted location to Apple Find My.
3. Macless-Haystack fetches the reports from Apple.
4. Our collector decrypts them and stores them in PostgreSQL.
5. The website reads the API and shows "พบล่าสุดเมื่อ..." (last seen).

Locations are estimates from passing devices. The board does not know its own location.
Google Find Hub support comes later and uses a second board.

## Pages

- **แผนที่ (Map)**: a pin for every vehicle, accuracy circle, source, and navigation button.
- **ประวัติ (History)**: sightings from today, the last 7 days, or a custom range.
- **รถของฉัน (My vehicles)**: add, edit, and delete vehicles.
- **ตั้งค่า (Settings)**: theme and server URL.

## Hardware and Requirements

| Item | Status |
| --- | --- |
| ESP32-WROOM-32 no. 1 (Apple) | Checked: ESP32-D0WD-V3 rev 3.1, 4 MB flash, CH9102 USB serial. Hold BOOT while esptool connects |
| USB cable that carries data | Checked |
| Computer that can run Docker | Checked: Docker 29.9.2, amd64 |
| Apple ID with 2FA that can receive codes by SMS or on an Apple device | Prepared and entered by the owner |
| Power supply and enclosure for the vehicle | Not chosen |
| ESP32 no. 2 (Google) | Needed in Phase 7 |

The project uses no SIM and no GPS module.

## Limitations

- This is not real-time. A location changes only when a participating device passes by and sends a report.
- A vehicle parked where few people pass may have no new location for a long time.
- Refresh reads the latest data from the server. It does not trigger a search for the vehicle.
- The dashed line in the history connects sightings by time. It is not the actual route.
- The system depends on Macless-Haystack, which is not an official Apple service. It may stop working when Apple changes its systems, and using it may affect the Apple ID.
- Phones that stay near the vehicle may show an unknown tracker alert. This has not been tested.
- The tag is not an anti-theft system. If it is removed or loses power, no new locations arrive.
- Map tiles load from OpenStreetMap, so the tile provider can see which area is being viewed.

## Privacy

Use this only with your own vehicles. Private keys stay on the backend, and the system will not be exposed to the internet before login exists.

## Getting Started

The website needs Node.js 24.15 or later.

```powershell
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open <http://127.0.0.1:5176>. The first time, start the API as described below, then open Settings, enter `http://127.0.0.1:8081`, and press "เชื่อมต่อ". The browser remembers this URL.

To see the website with made-up data, add `?mock=normal` to the URL. This works only with `npm run dev`, and changes are lost when the page reloads. Other states are `empty`, `error`, `refresh-error`, `save-error`, or `slow`. For example, <http://127.0.0.1:5176/?mock=empty>. In Settings, a server URL ending in `.invalid` shows the connection error. A URL that connects in this mode is still saved, so set the real one again afterwards.

### API and database

This needs Docker. Create the database password once, in PowerShell 7. Git ignores the `secrets` folder.

```powershell
New-Item -ItemType Directory -Force secrets | Out-Null
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) |
  Set-Content -NoNewline secrets/postgres_password
```

Do not run it again later: the existing database keeps the first password.

```powershell
docker compose up -d --build --wait
Invoke-RestMethod http://127.0.0.1:8081/api/health
```

Only this computer can reach the API, and the database has no open port. `docker compose down` stops both and keeps the data.

To attach a tag to a vehicle, use the id from `GET /api/vehicles` and the name of the key, never the key itself:

```powershell
docker compose exec api /server link-tag -vehicle <vehicle-id> -source apple -key-ref <key-name>
```

### Collector

The collector asks Macless-Haystack for reports every 15 minutes, starting 2 minutes after the server starts. It sends nothing until a tag is linked.

1. Create the folder with `New-Item -ItemType Directory -Force secrets/tags`, then copy the `.keys` file of the tag to `secrets/tags/<key-name>.keys`. Do not open it or paste its content anywhere.
2. Start the API, then let Macless-Haystack join its network. Repeat the second command after every `docker compose down`, or if that container is created again.

   ```powershell
   docker compose up -d --build --wait
   docker network connect rodyunai_haystack rodyunai-haystack
   ```

3. Link the tag with the `link-tag` command above. Only reports from after this moment are saved.
4. Check the result. The log shows counts only, never places or keys.

   ```powershell
   docker compose logs api --tail 20
   ```

Before `docker compose down`, run `docker network disconnect rodyunai_haystack rodyunai-haystack`.

After errors the collector waits longer, up to 6 hours. Once the cause is fixed, `docker compose restart api` makes it try again in 2 minutes.

To turn the collector off, run the commands below and check that the log says `the collector is off`. The setting lasts only for that terminal, so set it again before every `docker compose up`.

```powershell
$env:HAYSTACK_URL = "off"
docker compose up -d
```

## Documents

- [AGENTS.md](AGENTS.md): working rules
- [PLANS.md](PLANS.md): architecture, API, database, and phases (Thai)
- [DESIGN.md](DESIGN.md): visual design and UI text
- [Todo.md](Todo.md): task status (Thai)

## External Projects

- [Macless-Haystack](https://github.com/dchristl/macless-haystack) (AGPL-3.0)
- [GoogleFindMyTools](https://github.com/leonboe1/GoogleFindMyTools) (GPL-3.0)

Both run as separate programs. Their code is not copied into this repo.
