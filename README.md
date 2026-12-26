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
- **ตั้งค่า (Settings)**: theme and sign-out.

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
- The map and history pages read the server again every minute while they are open. The server asks Apple every 5 minutes, so new locations still arrive late.
- Refresh reads the latest data from the server. It does not trigger a search for the vehicle.
- The dashed line in the history connects sightings by time. It is not the actual route.
- The system depends on Macless-Haystack, which is not an official Apple service. It may stop working when Apple changes its systems, and using it may affect the Apple ID.
- Phones that stay near the vehicle may show an unknown tracker alert. This has not been tested.
- The tag cannot tell that it is off or was just turned on. History only marks the first point after at least 6 hours without any, which also happens when no iPhone passes by.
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

Start the API as described below, then open <http://127.0.0.1:5176>. The website uses the API at `http://127.0.0.1:8081` unless `VITE_API_URL` is set. Use `127.0.0.1`, not `localhost`, or the browser does not keep the login.

To see the website with made-up data, add `?mock=normal` to the URL. This works only with `npm run dev`, and changes are lost when the page reloads. Other states are `empty`, `error`, `refresh-error`, `save-error`, `slow`, `viewer` (one shared vehicle), or `signed-out`. For example, <http://127.0.0.1:5176/?mock=empty>.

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

The collector asks Macless-Haystack for reports every 5 minutes, starting 2 minutes after the server starts. It sends nothing until a tag is linked.

1. Put the value after `Private key:` in the `.keys` file of the tag into `TAG_KEYS` in `.env`, as `<key-name>:<private key>`. Separate several tags with commas. Do not paste it anywhere else.
2. Start the API, then let Macless-Haystack join its network. Repeat the second command after every `docker compose down`, or if that container is created again.

   ```powershell
   docker compose up -d --build --wait
   docker network connect rodyunai_haystack rodyunai-haystack
   ```

3. Link the tag with the `link-tag` command above. It refuses a name that the running API does not have in `TAG_KEYS`. Only reports from after this moment are saved.
4. Check the result. The log shows counts only, never places or keys.

   ```powershell
   docker compose logs api --tail 20
   ```

Before `docker compose down`, run `docker network disconnect rodyunai_haystack rodyunai-haystack`.

After errors the collector waits longer, up to 6 hours. Once the cause is fixed, `docker compose restart api` makes it try again in 2 minutes.

To turn the collector off, add `HAYSTACK_URL='off'` to `.env`, run `docker compose up -d`, and check that the log says `the collector is off`. Remove the line to turn it on again.

## Deploy

Prepared but not live. Every push to `main` runs the checks, updates the API on the VM, and then updates the website. The design and its limits are under "Deploy" in [PLANS.md](PLANS.md).

| Part | Runs on | File |
| --- | --- | --- |
| Website | Cloudflare | `frontend/wrangler.jsonc`, `frontend/public/_headers` |
| API, collector, PostgreSQL, Macless-Haystack | The VM at home | `compose.prod.yaml` |
| Checks and deploy | GitHub Actions, with a runner on the VM | `.github/workflows/` |

Keep this repository private: whoever can run code on the runner controls the VM.

The Deploy workflow builds the website with the address of the API in `VITE_API_URL`. To move the API to another address, change it there and in `connect-src` in `frontend/public/_headers`.

On the VM, everything is in `~/apps/rodyunai`: `.env`, `compose.yaml` (replaced by every deploy), and `backups` (one dump before each update, the newest 10). The files contain secrets and real locations.

### First time

Steps marked **VM** run in a terminal on the VM, in `~/apps/rodyunai`. Steps marked **home** run in PowerShell on the computer that has the data now.

1. **VM** Create `.env` with `POSTGRES_PASSWORD`, `TAG_KEYS=''`, and `HAYSTACK_URL='off'`, then run `chmod 600 .env`.
2. Merge to `main` and wait for the deploy. The website is skipped until step 8.
3. **home** Turn the collector off, because two must never run at the same time. Add `HAYSTACK_URL='off'` to `.env`, then:

   ```powershell
   docker compose up -d
   docker compose logs api --tail 5   # must say "the collector is off"
   ```

4. **home** Export the data and copy it to the VM. The file contains real locations.

   ```powershell
   docker compose exec postgres pg_dump -U rodyunai -Fc --no-owner --no-acl -f /tmp/home.dump rodyunai
   docker compose cp postgres:/tmp/home.dump "$HOME/rodyunai-home.dump"
   scp "$HOME/rodyunai-home.dump" <user>@<vm>:apps/rodyunai/home.dump
   ```

5. **VM** Replace the empty database with it. Only do this the first time: `--clean` deletes what is there.

   ```bash
   docker compose stop api
   docker compose exec -T postgres pg_restore -U rodyunai -d rodyunai --clean --if-exists --no-owner --no-acl --exit-on-error --single-transaction < home.dump
   docker compose up -d --wait
   docker compose exec postgres psql -U rodyunai -c "SELECT (SELECT count(*) FROM vehicles) AS vehicles, (SELECT count(*) FROM tags) AS tags, (SELECT count(*) FROM locations) AS locations"
   ```

   Compare the counts with the same query at home, then delete `home.dump`.

6. **VM** Make a new owner's code: `docker compose exec api /server new-owner-code`
7. In Cloudflare, add a rate limit for everything under `/api/`, then let the tunnel of the VM send `rodyunai-api.thirawat.dev` to `http://127.0.0.1:8081`.
8. In Cloudflare, create an API token from the template "Edit Cloudflare Workers", only for this account and `thirawat.dev`. Save it in GitHub as the Actions secret `CLOUDFLARE_API_TOKEN`, then run the Deploy workflow again.
9. **VM** Register the Apple ID: `docker compose run --rm haystack`. Press Ctrl+C once it says `serving at`. Macless-Haystack cannot ask for the login in the background.
10. **VM** In `.env`, fill in `TAG_KEYS`, remove `HAYSTACK_URL`, and add `COMPOSE_PROFILES='collector'`. Then run `docker compose up -d --wait`.
11. Test the owner's code, the code of a vehicle, the map, and the history. After 10 minutes, look for `collected reports` in `docker compose logs api`.

To go back, set `HAYSTACK_URL='off'` in `.env` on the VM, remove `COMPOSE_PROFILES`, and run `docker compose down` without `-v`. Then remove `HAYSTACK_URL` from `.env` at home and run `docker compose up -d`.

### Update

Merge to `main`. A failed check or a failed backup stops the deploy before anything changes. If the new version does not start, the deploy fails and the old one does not come back by itself: fix it with a new commit. Restore a dump only if the database itself is wrong.

The health check of the container only tells whether the API answers. `GET /api/health` includes the database, so monitors should use that.

## Documents

- [AGENTS.md](AGENTS.md): working rules
- [PLANS.md](PLANS.md): architecture, API, database, and phases (Thai)
- [DESIGN.md](DESIGN.md): visual design and UI text
- [Todo.md](Todo.md): task status (Thai)

## External Projects

- [Macless-Haystack](https://github.com/dchristl/macless-haystack) (AGPL-3.0)
- [GoogleFindMyTools](https://github.com/leonboe1/GoogleFindMyTools) (GPL-3.0)

Both run as separate programs. Their code is not copied into this repo.
