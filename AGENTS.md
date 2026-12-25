# RodYuNai Project Instructions

These rules apply to every agent in this project. When another project document or skill conflicts with this file, this file wins.

## Project Scope

- Build a web app that shows the last seen location of vehicles. Support multiple vehicles and do not tie the app to any brand or model.
- Use it only for the owner's own vehicles. Do not add features for tracking people or vehicles that belong to others.
- Use an ESP32-WROOM-32 that broadcasts Bluetooth. Do not add a SIM or a GPS module.
- Do not build engine oil reminders, speed tracking, fuel cost tracking, or vehicle control.
- Keep changes focused on the current task and phase.

## Source Documents

| Topic | File |
| --- | --- |
| Overview, hardware, limitations | `README.md` |
| Architecture, API, database, phases, unconfirmed items | `PLANS.md` |
| Colors, layout, UI text, states | `DESIGN.md` |
| Task status | `Todo.md` |
| Desktop prototype image | `docs/prototype-desktop.png` |

- Keep each topic in one file. Reference that file instead of copying its content.
- When the prototype image conflicts with `DESIGN.md`, follow `DESIGN.md`.
- Write `PLANS.md` and `Todo.md` in Thai. Write the other project documents and skills in English. Keep UI text in Thai.

## Development Workflow

1. Read `Todo.md` and the relevant parts of `PLANS.md` or `DESIGN.md`.
2. Inspect existing files. Check `git status` once the folder is a Git repository.
3. Make the smallest complete change that satisfies the current phase.
4. Run the relevant checks, then update `Todo.md`.
5. Report what changed, the actual check results, and what was not checked.

Phase rules:

- Do not start Phase 1 until the owner says so.
- If Phase 2 fails its criteria in `PLANS.md`, stop and ask the owner. Do not start Phase 4 until they answer.
- Do not decide items under "เรื่องที่ต้องให้เจ้าของตัดสินใจ" in `PLANS.md`. Ask before starting work that depends on them.
- Do not change the API contract, database schema, or core technology without approval.

## Tech Stack

| Layer | Tool |
| --- | --- |
| Frontend | React, Vite, TypeScript, Tailwind |
| Map | React Leaflet, OpenStreetMap |
| Frontend libraries | React Router, Lucide icons, Fontsource Noto Sans Thai |
| Frontend checks | Vitest, Testing Library, jsdom, ESLint, typescript-eslint |
| Backend | Go Modular Monolith |
| Database | PostgreSQL 18, pgx v5 driver |
| Runtime | Docker |
| Hosting (approved 2026-12-26, not live) | Cloudflare static assets and Tunnel (`cloudflared`), the owner's VM at home, GitHub Actions |
| Apple Find My | Macless-Haystack, run as a separate program |
| Google Find Hub | GoogleFindMyTools, Phase 7 only |

- Keep TypeScript below 6.1 until `typescript-eslint` supports a newer version.
- Do not add another framework, library, or service without approval. State the reason and license when asking.

## Project Structure

The planned layout of all parts is in `PLANS.md`.

- `docs/`: reference images.
- `.claude/skills/`: project skills.
- `frontend/`: web app. It reads the API. Mock data is only for tests and `?mock=` in development.
- `backend/`: Go API and the collector.
- `backend/migrations/`: SQL applied when the server starts. Add a new file for every schema change.
- `compose.yaml`: API and PostgreSQL. `backend/compose.test.yaml`: throwaway database for tests.
- `compose.prod.yaml`: API, PostgreSQL, and Macless-Haystack on the VM. `frontend/wrangler.jsonc`: the website on Cloudflare.
- `.github/workflows/`: checks for every pull request, and the deploy after every push to `main`.

## Location and UI Wording Rules

- Treat locations as last seen data, not real-time data.
- Use "พบล่าสุดเมื่อ..." in the UI. Never use "Live" or "สด".
- Do not present the dashed history line as the actual route.
- Do not show street names in the history.

## Debugging Rules

- Reproduce the problem before proposing a fix when reproduction is possible.
- Trace the failing path and gather evidence. Do not guess from the symptom alone.
- State a hypothesis and try to disprove it.
- Fix the root cause with the smallest safe change.
- Check both the reported failure and the surrounding behavior after the fix.

## Skill Selection

- Use the task-to-skill table in `CLAUDE.md`. Skill files are in `.claude/skills/<name>/SKILL.md`.
- Load only the skill for the part being changed.

## Dependency and Security Rules

Secrets and personal data:

- Never read, display, or log the contents of keys, `.env`, `secrets/`, `*_keyfile`, `*.keys`, `*_devices.json`, or Apple ID and Google account data.
- Let the owner perform every step that needs an Apple ID, password, 2FA code, or key. Prepare commands that reference file or variable names only.
- Keep private keys on the backend. Never send them to the frontend, API responses, logs, or `VITE_*` variables.
- Treat real coordinates as personal data. Do not put them in mock data, tests, logs, documents, or screenshots stored in the repo.
- Use placeholders only in sample config files.

Network exposure:

- Do not expose the API, PostgreSQL, or Macless-Haystack to the internet before login exists.

Third-party code:

- Do not guess the Macless-Haystack HTTP API. Read the source of the deployed version first.
- Do not copy code from Macless-Haystack (AGPL-3.0) or GoogleFindMyTools (GPL-3.0) into this repo. Run them as separate programs.

Git and destructive commands:

- Do not commit, push, or create a branch without permission.
- Do not delete Docker volumes, databases, or keys, and do not run `erase_flash`, without permission for that specific action.

## Quality Gates

Run these from the repo root after frontend changes. All must pass:

```powershell
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run test
npm --prefix frontend run build
```

Run these from the repo root after backend changes. All must pass, and `gofmt` must print nothing:

```powershell
docker compose -f backend/compose.test.yaml up -d --wait
gofmt -l backend
go -C backend vet ./...
go -C backend test ./...
docker compose build api
```

- `docker compose` needs `.env`. Without one, run `$env:POSTGRES_PASSWORD = 'build-only'` before `docker compose build api`, and never `up` with that value.
- Write commands in documents and reports as PowerShell.
- Report only results that were actually checked. Separate passed, failed, and not checked.
- Do not change tests or disable lint rules to make checks pass.

## Completion Checklist

- The work stays within the project scope and current phase.
- Changed files contain no secrets or real coordinates.
- Affected documents are updated and do not conflict.
- `Todo.md` matches the actual state.
- The final response lists changed files, check results, and limitations.
