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
- **ตั้งค่า (Settings)**: theme, server URL, and sign-out.

Every page except Settings needs a login.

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
- The map and history pages read the server again every minute while they are open. The server asks Apple every 15 minutes, so new locations still arrive late.
- Refresh reads the latest data from the server. It does not trigger a search for the vehicle.
- The dashed line in the history connects sightings by time. It is not the actual route.
- The system depends on Macless-Haystack, which is not an official Apple service. It may stop working when Apple changes its systems, and using it may affect the Apple ID.
- Phones that stay near the vehicle may show an unknown tracker alert. This has not been tested.
- The tag is not an anti-theft system. If it is removed or loses power, no new locations arrive.
- Map tiles load from OpenStreetMap, so the tile provider can see which area is being viewed.

## Privacy

Use this only with your own vehicles. Private keys stay on the backend. The system is not on the internet yet.

## Getting Started

The website needs Node.js 24.15 or later.

```powershell
npm --prefix frontend ci
npm --prefix frontend run dev
```

Open <http://127.0.0.1:5176>. The first time, start the API as described below, then open Settings, enter `http://127.0.0.1:8081`, and press "เชื่อมต่อ". The browser remembers this URL. Use `127.0.0.1` for both, not `localhost`, or the browser does not keep the login.

To see the website with made-up data, add `?mock=normal` to the URL. This works only with `npm run dev`, and changes are lost when the page reloads. Other states are `empty`, `error`, `refresh-error`, `save-error`, `slow`, or `signed-out`. For example, <http://127.0.0.1:5176/?mock=empty>. In Settings, a server URL ending in `.invalid` shows the connection error. A URL that connects in this mode is still saved, so set the real one again afterwards.

### API and database

This needs Docker. All secrets are in `.env`, which Git ignores. Create it once from the example, and put a long random value of letters and digits in `POSTGRES_PASSWORD`.

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Do not change `POSTGRES_PASSWORD` later: the existing database keeps the first one. After any other change in `.env`, run `docker compose up -d`. A restart is not enough.

When moving an installation that kept its secrets in `secrets/`, reuse the existing database password. In `TAG_KEYS`, use the exact name the tag was linked with, which is the name of its `.keys` file without the ending. Linking the tag again under a new name skips reports from before that moment. Once new locations arrive, decide whether to keep the old files as a backup outside the project or delete them.

`docker compose config` and `docker inspect` print these values, so do not share their output.

```powershell
docker compose up -d --build --wait
Invoke-RestMethod http://127.0.0.1:8081/api/health
```

Only this computer can reach the API, and the database has no open port. `docker compose down` stops both and keeps the data.

### Login

Set the password with at least 12 characters. It is asked without showing it. Until this is done, nobody can see any data.

```powershell
Read-Host "New password" -MaskInput | docker compose exec -T api /server set-password
```

Run it again to change a forgotten password. This also signs out every device. After 5 wrong passwords, password login pauses for 1 minute, then longer after each further mistake, up to 15 minutes. `docker compose restart api` ends a pause.

While everything runs on `127.0.0.1`, do not open <http://127.0.0.1:6176> (Macless-Haystack) or other local websites you do not trust in the browser you signed in with. Browsers send the login cookie to every port of the same address.

Google login is optional and uses one Gmail account:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project, fill in the OAuth consent screen, and add your Gmail account as a test user.
2. Create an OAuth client of type "Web application" with the redirect URI `http://127.0.0.1:8081/api/auth/google/callback`.
3. Fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_ALLOWED_EMAIL` in `.env`. Do not paste the values anywhere else.
4. Run `docker compose up -d`. The login page now shows "เข้าสู่ระบบด้วย Google".

To turn it off, empty the three values and run `docker compose up -d`. Changing the account does not end open sessions; setting the password again does.

### Tags

To attach a tag to a vehicle, use its id and the name of the key, never the key itself:

```powershell
docker compose exec postgres psql -U rodyunai -c "SELECT id, name FROM vehicles"
docker compose exec api /server link-tag -vehicle <vehicle-id> -source apple -key-ref <key-name>
```

### Collector

The collector asks Macless-Haystack for reports every 15 minutes, starting 2 minutes after the server starts. It sends nothing until a tag is linked.

1. Put the value after `Private key:` in the `.keys` file of the tag into `TAG_KEYS` in `.env`, as `<key-name>:<private key>`. Separate several tags with commas. Do not paste it anywhere else.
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

To turn the collector off, add `HAYSTACK_URL='off'` to `.env`, run `docker compose up -d`, and check that the log says `the collector is off`. Remove the line to turn it on again.

## Documents

- [AGENTS.md](AGENTS.md): working rules
- [PLANS.md](PLANS.md): architecture, API, database, and phases (Thai)
- [DESIGN.md](DESIGN.md): visual design and UI text
- [Todo.md](Todo.md): task status (Thai)

## External Projects

- [Macless-Haystack](https://github.com/dchristl/macless-haystack) (AGPL-3.0)
- [GoogleFindMyTools](https://github.com/leonboe1/GoogleFindMyTools) (GPL-3.0)

Both run as separate programs. Their code is not copied into this repo.
