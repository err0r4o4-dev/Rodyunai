---
name: rodyunai-backend
description: Use when building or changing the RodYuNai backend, including the Go API, PostgreSQL, migrations, Docker, CORS, health check, or login. Thai triggers - หลังบ้าน, ฐานข้อมูล, ล็อกอิน
---

# RodYuNai Backend

Use `rodyunai-location-collector` for fetching and decrypting reports.

## Read First

- The API, database, structure, and phase criteria in `PLANS.md`.
- Pending decisions: D4-D6 before Phase 3, and D8 before Phase 6.

## Workflow

1. Write a test for the required behavior first.
2. Change the module that owns the data. Other modules call it through an interface or service and never query its tables directly.
3. Change the schema with a new migration. Do not edit a migration that has already been applied.
4. Test queries and constraints against real PostgreSQL in Docker.

## Guidelines

- Handlers parse and validate input, services hold business logic, and repositories talk to the database.
- Use parameterized queries and pass `context.Context` through to the database.
- Set HTTP server timeouts and limit the request body size.
- In PATCH, distinguish a missing field from an empty value.
- In history, validate `from < to` and use the vehicle and time index.
- Log internal errors without returning SQL details to the website.
- Keep the API running when the collector fails.

## Docker

- Bind ports on the development machine to `127.0.0.1`, for example `127.0.0.1:5432:5432`.
- To test from a phone, expose only the website and API on the private network. Do not expose PostgreSQL or Macless-Haystack.
- Pass secrets through mounted files or runtime environment variables. Never put them in images or build arguments.

## Required Tests

| Area | Cases |
| --- | --- |
| Vehicles | Invalid input, not found, partial update, delete |
| latest | No location, multiple sources |
| history | Range boundaries, timezone, invalid range |
| locations | Saving a duplicate adds no row |
| health | Database down, collector down |

## Before Finishing

- Run the commands listed in `AGENTS.md` and run migrations from an empty database.
- Compare responses with the types in `PLANS.md`.
- Check that responses and logs contain no `key_ref` or secret data.
