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
- **รถของฉัน (My vehicles)**: add, edit, delete, and share vehicles.
- **ตั้งค่า (Settings)**: theme, server URL, and sign-out.

Every page except Settings needs a code.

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

To see the website with made-up data, add `?mock=normal` to the URL. This works only with `npm run dev`, and changes are lost when the page reloads. Other states are `empty`, `error`, `refresh-error`, `save-error`, `slow`, `viewer` (one shared vehicle), or `signed-out`. For example, <http://127.0.0.1:5176/?mock=empty>. In Settings, a server URL ending in `.invalid` shows the connection error. A URL that connects in this mode is still saved, so set the real one again afterwards.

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

### Access codes

The website opens with a code instead of an account.

| Code | Opens | Made with |
| --- | --- | --- |
| Owner's code | Every vehicle, and all changes | The command below |
| Code of a vehicle | The location and history of that vehicle, read only | "แชร์" on the vehicle's card |

An installation that still uses a password needs one upgrade, which removes the password and signs everyone out. Vehicles, tags, and locations stay. An older version cannot run on the database afterwards, so make a backup first. It contains real locations, so keep it private and outside the project.

```powershell
docker compose exec postgres pg_dump -U rodyunai -Fc -f /tmp/before-codes.dump rodyunai
docker compose cp postgres:/tmp/before-codes.dump "$HOME/rodyunai-before-codes.dump"
docker compose up -d --build --wait
```

Make the owner's code once. Until then, nobody can see any data.

```powershell
docker compose exec api /server new-owner-code
```

The code appears only this once, so keep it in a password manager. If it is lost, run the command again. This replaces the old code and signs out every device that used it. Codes of vehicles keep working.

Each code stays signed in on the 20 newest devices. The next login signs out the oldest one.

Anyone who has the code of a vehicle can see where it is and where it has been, including before the code was made. Making a new code, canceling it, or deleting the vehicle signs out everyone who used it.

While everything runs on `127.0.0.1`, do not open other local websites you do not trust in the browser you signed in with. Browsers send the login cookie to every port of the same address. For the same reason, do not publish port 6176 of Macless-Haystack. The collector reaches it through the Docker network.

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

## Deploy

Prepared but not live. Do not run this before the open items of Phase 6 in [Todo.md](Todo.md) are done. The design and its limits are under "Deploy" in [PLANS.md](PLANS.md).

| Part | Runs on | File |
| --- | --- | --- |
| Website | Cloudflare | `frontend/wrangler.jsonc`, `frontend/public/_headers` |
| API, collector, Macless-Haystack, tunnel | One x86 machine | `compose.prod.yaml` |
| Database | Neon | `backend/migrations/`, applied when the API starts |

Build the website with the address of the API. People who get a code then need no setup. A server saved in Settings still wins.

```powershell
$env:VITE_API_URL = 'https://rodyunai-api.thirawat.dev'
npm --prefix frontend run build
Remove-Item Env:VITE_API_URL
```

Build the API on this computer and copy the file to the machine, because 1 GB of memory is too little to build there. Use a new version for every release.

```powershell
docker build --platform linux/amd64 -t rodyunai-api:<version> backend
docker save rodyunai-api:<version> -o "$HOME/rodyunai-api.tar"
```

On the machine, `.env` needs the values listed at the end of `.env.example` and `TAG_KEYS`. Only its owner may read it (`chmod 600 .env`). `DATABASE_USER` and `DATABASE_NAME` must be plain letters, digits, `_`, or `-`.

In Cloudflare, the tunnel sends `rodyunai-api.thirawat.dev` to `http://api:8080`, and a rate limit covers everything under `/api/`. On the machine, open only SSH, add swap, and put no secrets in the settings of the instance.

#### First time

Steps marked **home** run in PowerShell on this computer. The others run on the machine, in the folder with `compose.prod.yaml`.

1. **home** Stop the collector, because two must never run at the same time. Add `HAYSTACK_URL='off'` to `.env`, then:

   ```powershell
   docker compose up -d
   docker compose logs api --tail 5   # must say "the collector is off"
   ```

2. **home** Make a backup. It contains real locations.

   ```powershell
   docker compose exec postgres pg_dump -U rodyunai -Fc --no-owner --no-acl -f /tmp/home.dump rodyunai
   docker compose cp postgres:/tmp/home.dump "$HOME/rodyunai-home.dump"
   ```

3. **home** Restore it into the empty Neon database before the API starts there. Afterwards, compare the counts with the same query at home.

   ```powershell
   $db = 'host=<host> dbname=<name> user=<user> sslmode=verify-full sslrootcert=system'
   $env:PGPASSWORD = Read-Host 'Neon password' -MaskInput
   docker run --rm -e PGPASSWORD -v "${HOME}/rodyunai-home.dump:/home.dump:ro" postgres:18.7-alpine pg_restore --no-owner --no-acl --exit-on-error --single-transaction -d $db /home.dump
   docker run --rm -e PGPASSWORD postgres:18.7-alpine psql $db -c "SELECT (SELECT count(*) FROM vehicles) AS vehicles, (SELECT count(*) FROM tags) AS tags, (SELECT count(*) FROM locations) AS locations"
   Remove-Item Env:PGPASSWORD
   ```

4. Load the image: `docker load -i rodyunai-api.tar`
5. Register the Apple ID: `docker compose -f compose.prod.yaml run --rm haystack`. Press Ctrl+C once it says `serving at`. Macless-Haystack cannot ask for the login in the background, so do this before the next step.
6. Start everything: `docker compose -f compose.prod.yaml up -d --wait`
7. Make a new owner's code: `docker compose -f compose.prod.yaml exec api /server new-owner-code`
8. **home** Build the website as shown above, then upload it. `login` opens the browser and is needed once.

   ```powershell
   npx --yes wrangler@4.177.0 login
   npx --yes wrangler@4.177.0 deploy --config frontend/wrangler.jsonc
   ```

9. Test the owner's code, the code of a vehicle, the map, and the history. After 5 minutes without use, load the page again. After 15 minutes, look for `collected reports` in `docker compose -f compose.prod.yaml logs api`.

To go back, run `docker compose -f compose.prod.yaml down` without `-v`, then remove `HAYSTACK_URL` from `.env` at home and run `docker compose up -d`.

#### Update

Back up Neon first, because the API changes the database when it starts. Do this once a week as well. Use `$db` and `PGPASSWORD` from step 3.

```powershell
docker run --rm -e PGPASSWORD -v "${HOME}:/backup" postgres:18.7-alpine pg_dump -Fc --no-owner --no-acl -f /backup/rodyunai-neon.dump $db
```

Then load the new image, change `API_VERSION` in `.env`, repeat step 6, upload the website, and test again.

The health check of the container only tells whether the API answers, so that the database can sleep. `GET /api/health` includes the database. Outside monitors must use `/api/session` instead, or they keep the database awake.

## Documents

- [AGENTS.md](AGENTS.md): working rules
- [PLANS.md](PLANS.md): architecture, API, database, and phases (Thai)
- [DESIGN.md](DESIGN.md): visual design and UI text
- [Todo.md](Todo.md): task status (Thai)

## External Projects

- [Macless-Haystack](https://github.com/dchristl/macless-haystack) (AGPL-3.0)
- [GoogleFindMyTools](https://github.com/leonboe1/GoogleFindMyTools) (GPL-3.0)

Both run as separate programs. Their code is not copied into this repo.
