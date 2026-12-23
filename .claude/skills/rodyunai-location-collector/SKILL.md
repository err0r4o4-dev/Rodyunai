---
name: rodyunai-location-collector
description: Use when working with the RodYuNai Macless-Haystack endpoint, port 6176, the Go collector, fetching or decrypting Apple Find My reports, duplicate locations, or Google Find Hub. Thai triggers - ดึงตำแหน่ง, ถอดรหัสรายงาน, ตำแหน่งซ้ำ
---

# RodYuNai Location Collector

## Check First

- For Phase 4, check the Phase 2 result in `Todo.md`. If it failed and the owner has not approved continuing, stop.
- For Phase 4, get answers to D4 and D7 in `PLANS.md`.
- Read the source at the commit the container actually runs. `GET /` on the endpoint shows the Git commit.

## Run the Endpoint for Phase 2

The owner runs this in their own terminal because it requires accepting Apple's license and entering an Apple ID and 2FA code.

```powershell
docker run -it --name macless-haystack `
  -p 127.0.0.1:6176:6176 `
  --volume mh_data:/app/endpoint/data `
  christld/macless-haystack
```

- The `mh_data` volume contains login data. Do not open or delete it.
- The container updates its code on restart. Check the commit again after every restart.

## Contract Read So Far

From `endpoint/mh_endpoint.py` at commit `82e2089`, read on 2026-12-23 and not tested. Read it again if the commit differs.

| Request | Result |
| --- | --- |
| `GET /health` | `ok`. Needs no login and does not check the connection to Apple |
| `GET /` | Text status, including the Git commit |
| `POST /` with `ids` (array) and `days` (default 7) | JSON with `results`. Each item has a base64 `payload` |

- Errors in the source: 401 for failed endpoint login, 504 for an Apple timeout, and 501 for other errors.
- The first 4 bytes of `payload` are a big-endian time in seconds since 2001-01-01 UTC.
- The location is still encrypted. The endpoint does not decrypt it.
- Before writing code, confirm the format of `ids`, the other fields in `results`, and the `payload` structure from the source and the OpenHaystack research.

## Collector Workflow

1. Read the active tags and load their keys through `key_ref`.
2. Send one request per tag. The endpoint merges results by timestamp and may drop another tag's report.
3. Validate the response, then decrypt it in memory.
4. Discard reports that cannot be decrypted, have out-of-range coordinates, or are further in the future than allowed.
5. Convert reports to `Location` and save them without duplicates.
6. Record the number received, saved, duplicated, and discarded.

## Guidelines

- `seen_at` comes from the report. `received_at` is when the collector received it.
- An empty `results` is normal. Keep the existing location.
- Do not run overlapping cycles. Set timeouts and back off after errors. Do not retry rapidly.
- One bad report must not cause other reports to be lost.
- Log only tag ids, counts, durations, and error types.
- Keys use P-224, which Go's `crypto/ecdh` does not support. Check the Go documentation and propose options before adding a dependency.
- Write the decryption code from the protocol description. Do not translate upstream code line by line.

## Tests

- Use keys and reports generated for tests.
- Cover successful decryption, invalid authentication tag, short payload, empty result, timeout, repeated run, and two vehicles with the same timestamp.

## Google (Phase 7)

- Add it as another source that returns the same `Location` type. Do not change the Apple path.
- Read the GoogleFindMyTools source before choosing an integration method because its README does not describe an HTTP API.
- Plan for announcing the tag to Google again. The current README says every 4 days.
