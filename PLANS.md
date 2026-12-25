# แผน RodYuNai

## สถาปัตยกรรม

```text
ESP32 → มือถือที่ผ่าน → Apple → Macless-Haystack (port 6176)
      → collector ใน Go → PostgreSQL → API → เว็บ
```

| ส่วน | เทคโนโลยี | หน้าที่ |
| --- | --- | --- |
| Frontend | React, Vite, TypeScript, Tailwind, React Leaflet, OpenStreetMap | แสดงผล เรียกเฉพาะ API ของเรา |
| Backend | Go Modular Monolith | API และ collector |
| Database | PostgreSQL | รถ แท็ก และตำแหน่ง |
| Macless-Haystack | Docker container แยก | ดึงรายงานที่ยังเข้ารหัสจาก Apple |

- เว็บไม่เรียก Macless-Haystack โดยตรง
- Macless-Haystack คืนรายงานที่ยังเข้ารหัส collector ต้องถอดรหัสเอง private key จึงต้องอยู่ที่ backend
- `POST /` ของ Macless-Haystack ไม่มี authentication เป็นค่าเริ่มต้น ให้ collector เรียกผ่าน Docker network ภายใน ถ้าต้องเปิด port ให้ผูกกับ `127.0.0.1` เท่านั้น

### โครงสร้างโฟลเดอร์

```text
frontend/src/
  app/                 router, provider, layout
  features/            login, map, history, vehicles, settings
  shared/              ui, api, types, lib ที่ใช้ร่วมกัน
backend/
  cmd/server/          จุดเริ่มโปรแกรม
  internal/auth/       รหัสและ session
  internal/vehicle/    รถและแท็ก
  internal/location/   ตำแหน่งและประวัติ
  internal/collector/  ดึง ถอดรหัส บันทึก
  internal/platform/   config, database, http, error กลาง
  migrations/
compose.yaml           API และ PostgreSQL ในเครื่อง
compose.prod.yaml      API, Macless-Haystack และ cloudflared บนเครื่องเช่า
```

Frontend เป็น Hybrid Feature-Based: โค้ดเฉพาะหน้าอยู่ใน `features/` ของที่ใช้ร่วมกันอยู่ใน `shared/` และ feature ห้าม import กันเอง

## API

| Method | Path | ผลสำเร็จ |
| --- | --- | --- |
| GET | `/api/vehicles` | 200 `Vehicle[]` |
| POST | `/api/vehicles` | 201 `Vehicle` |
| PATCH | `/api/vehicles/:id` | 200 `Vehicle` |
| DELETE | `/api/vehicles/:id` | 204 |
| GET | `/api/vehicles/:id/latest` | 200 `Location` หรือ `null` เมื่อยังไม่เคยพบ |
| GET | `/api/vehicles/:id/history?from=ISO&to=ISO` | 200 `Location[]` ใหม่ไปเก่า |
| GET | `/api/health` | 200 เมื่อ API และ database ใช้งานได้ |

```ts
type Vehicle = {
  id: string
  name: string
  type: 'motorcycle' | 'car' | 'bicycle' | 'other'
  color: string
}

type Location = {
  id: string
  vehicleId: string
  lat: number
  lng: number
  accuracyM: number
  seenAt: string
  source: 'apple' | 'google'
}
```

รายละเอียด:

- `color` เป็น `#RRGGBB`
- `seenAt`, `from`, `to` เป็น ISO 8601 ที่มี timezone ช่วงเวลาคือ `from <= seenAt < to`
- `latest` เลือก `seenAt` ใหม่ที่สุดจากทุก `source`
- error เป็น `{ "error": { "code": "...", "message": "..." } }` ใช้ 400 ข้อมูลไม่ถูกต้อง, 401 ไม่มี session หรือรหัสผิด, 403 รหัสของรถไม่มีสิทธิ์, 404 ไม่พบรถ, 500 ระบบผิดพลาด, 503 `/api/health` เมื่อ database ใช้ไม่ได้, 403 เมื่อเว็บนอก `ALLOWED_ORIGINS` สั่งแก้ข้อมูล
- POST และ PATCH ไม่รับ field ที่ไม่รู้จักหรือ `null`, ชื่อรถยาว 1-60 ตัวอักษร
- `/api/health` คืน `{ "status": "ok", "collectorLastSuccessAt": ISO หรือ null }` เป็นเวลาที่ดึงครบทุกแท็กโดยไม่มี error ครั้งล่าสุด เป็น `null` เมื่อยังไม่เคยสำเร็จตั้งแต่เปิด server และ API ยังนับว่าปกติแม้ collector ล่ม
- "วันนี้" คิดตาม `Asia/Bangkok` และ frontend แปลงเป็น `from`/`to`

## Database

| ตาราง | คอลัมน์ |
| --- | --- |
| `vehicles` | `id`, `name`, `type`, `color`, `created_at`, `updated_at` |
| `tags` | `id`, `vehicle_id`, `source`, `key_ref`, `created_at` |
| `locations` | `id`, `vehicle_id`, `lat`, `lng`, `accuracy_m`, `seen_at`, `source`, `received_at` |
| `access_codes` | `id`, `vehicle_id`, `code_hash`, `created_at` |
| `sessions` | `token_hash`, `created_at`, `expires_at`, `code_id` |

- เวลาใช้ `timestamptz` และเก็บเป็น UTC
- `tags.key_ref` เป็นชื่ออ้างอิงของ key ไม่ใช่ค่า key และไม่ส่งออกทาง API ยาวไม่เกิน 32 ตัวอักษร จึงใส่ค่า key จริงโดยพลาดไม่ได้
- `tags` จำกัด 1 แท็กต่อรถต่อ `source`
- `locations` กันซ้ำด้วย unique `(vehicle_id, source, seen_at)` และมี index `(vehicle_id, seen_at DESC)`
- ลบประวัติที่เก่ากว่า 90 วันตอนเปิด server และทุก 24 ชั่วโมง แต่เก็บตำแหน่งล่าสุดของรถแต่ละคันไว้เสมอ ไม่เช่นนั้นรถที่จอดนานจะกลายเป็น "ไม่เคยพบ"
- ตรวจ `lat`, `lng`, `type`, `source` ด้วย check constraint

## เข้าใช้ด้วยรหัส (เจ้าของอนุมัติเมื่อ 2026-12-25)

เจ้าของเลือกเมื่อ 2026-12-25 ให้เลิกใช้รหัสผ่านและ Google ที่ทำไว้ก่อนหน้า แล้วเข้าด้วยรหัสช่องเดียว

ทางเลือกที่ไม่ใช้: มีแค่รหัสของรถ (เจ้าของต้องจัดการรถด้วยคำสั่งบน server) และรหัสเดียวกันทุกคน (ใครมีรหัสก็ลบรถได้)

ไม่รวมบอร์ดหรือรถของคนอื่น ซึ่งเกินขอบเขตใน `AGENTS.md` รหัสตรวจที่ server จึงไม่ต้องแก้ firmware

### สิทธิ์

| | รหัสเจ้าของ | รหัสของรถ |
| --- | --- | --- |
| เห็นรถ | ทุกคัน | คันเดียว รถคันอื่นตอบ 404 เหมือนไม่มีอยู่ |
| ตำแหน่งล่าสุดและประวัติ | ได้ | ได้ รวมประวัติก่อนสร้างรหัส |
| เพิ่ม แก้ ลบรถ และจัดการรหัสของรถ | ได้ | ไม่ได้ ตอบ 403 |

- ไม่มี session ตอบ 401 ทุก endpoint ยกเว้น `/api/health` แบบไม่บอกรายละเอียด, `/api/session`, `/api/login` และ `/api/logout`
- endpoint ที่เพิ่มในอนาคตเป็นของเจ้าของเท่านั้น จนกว่าจะระบุว่าให้รหัสของรถใช้ได้

### รหัส

- server สุ่ม 16 ตัวอักษร (80 bits) ทั้งสองแบบ ไม่ใช้ตัวที่อ่านสับสน แสดงเป็น `XXXX-XXXX-XXXX-XXXX` ตอนใส่ไม่สนตัวพิมพ์เล็กใหญ่ ขีด และช่องว่าง
- เก็บเฉพาะ SHA-256 จึงแสดงครั้งเดียวตอนสร้าง
- รหัสเจ้าของมี 1 รหัส สร้างด้วยคำสั่ง `new-owner-code` บน server ซึ่งแสดงบนจอเท่านั้น ไม่ลง log
- รถหนึ่งคันมีได้ 1 รหัส ใช้ได้หลายคน เจ้าของสร้างบนเว็บ
- สร้างใหม่ ยกเลิก หรือลบรถ ทำให้ทุกเครื่องที่ใช้รหัสเดิมหลุดทันที ไม่กระทบรหัสอื่น
- แต่ละรหัสเก็บ session ที่ใหม่สุด 20 ตัว เกินแล้วตัวเก่าสุดหลุด คนที่มีรหัสจึงทำให้ database โตไม่ได้
- ไม่มีการพักเมื่อใส่ผิด เพราะรหัสสุ่มยาวเกินกว่าจะเดาได้ จึงไม่มีใครทำให้เจ้าของเข้าไม่ได้

### Session

- token สุ่ม 32 bytes เก็บใน database เฉพาะ SHA-256 อายุ 30 วัน ลบตัวที่หมดอายุทุกวัน
- cookie เป็น `HttpOnly`, `SameSite=Lax` และเป็น `Secure` เมื่อใช้ HTTPS
- CORS อนุญาต credentials เฉพาะ `ALLOWED_ORIGINS` และกันคำสั่งแก้ข้อมูลจากเว็บอื่น
- `PUBLIC_URL` คือที่อยู่ของ API server ไม่เริ่มทำงานถ้าใช้ `http` กับที่อยู่อื่นที่ไม่ใช่เครื่องตัวเอง

ข้อจำกัดระหว่างใช้ในเครื่อง: cookie แยกตาม host แต่ไม่แยกตาม port เว็บอื่นที่เปิดบน `127.0.0.1` ในเบราว์เซอร์เดียวกันจึงได้รับ cookie นี้ด้วย จึงปิด port 6176 ของ Macless-Haystack แล้วเมื่อ 2026-12-25 ปัญหานี้หมดไปเมื่อ deploy ด้วยชื่อ host ของตัวเอง

### API

| Method | Path | ผล |
| --- | --- | --- |
| GET | `/api/session` | 200 `{ "role": "owner" \| "viewer" \| null }` |
| POST | `/api/login` | รับ `{ "code": string }` คืน 204 พร้อม cookie หรือ 401 |
| POST | `/api/logout` | 204 และลบ session |
| GET | `/api/vehicles/:id/access-code` | 200 `{ "createdAt": ISO หรือ null }` ไม่คืนรหัส |
| POST | `/api/vehicles/:id/access-code` | 201 `{ "code": string }` และยกเลิกรหัสเดิม |
| DELETE | `/api/vehicles/:id/access-code` | 204 |

`/api/health` คืน `collectorLastSuccessAt` เฉพาะเมื่อเข้าด้วยรหัสเจ้าของ

### Database

migration `0002` เพิ่มตาราง `sessions` (`token_hash`, `created_at`, `expires_at`) และ migration `0003`:

- เพิ่มตาราง `access_codes` (`id`, `vehicle_id`, `code_hash`, `created_at`) โดย `vehicle_id` เป็น `null` สำหรับรหัสเจ้าของ และห้ามซ้ำ
- `sessions` เพิ่ม `code_id` ลบรหัสแล้ว session ถูกลบตาม
- **ลบ** ตาราง `owner_password` และ session เดิมทั้งหมด ทุกเครื่องต้องใส่รหัสใหม่ ไม่กระทบ `vehicles`, `tags` และ `locations`

### เว็บ

- หน้าเข้าใช้มีช่อง "รหัส" ช่องเดียว ใช้ได้ทั้งสองแบบ
- การ์ดรถของเจ้าของมีปุ่ม "แชร์" สำหรับสร้าง คัดลอก และยกเลิกรหัส พร้อมเตือนว่าใครมีรหัสก็เห็นตำแหน่งและประวัติของรถ
- คนที่ใช้รหัสของรถไม่เห็นปุ่มเพิ่ม แก้ไข ลบ และแชร์
- หน้าตั้งค่าเปิดได้ก่อนใส่รหัส เพราะบนมือถือเปลี่ยนธีมได้ที่หน้านี้ที่เดียว
- ได้ 401 ระหว่างใช้งาน ให้ล้างข้อมูลรถบนจอแล้วกลับหน้าใส่รหัส
- ระหว่างพัฒนาให้เปิดเว็บด้วย `127.0.0.1` เหมือนที่อยู่ของ API เพราะ `localhost` นับเป็นคนละเว็บ และ cookie จะไม่ถูกส่ง

### เกณฑ์ว่าเสร็จ

- test ว่ารหัสของรถอ่านรถคันอื่นไม่ได้ทุก endpoint, สั่งแก้ข้อมูลไม่ได้ และหลุดเมื่อรหัสถูกเปลี่ยน
- test migration จาก database ที่มีข้อมูลเดิม แล้วรถ แท็ก และตำแหน่งยังครบ
- รหัสไม่อยู่ใน log, URL หรือ database
- ผู้ตรวจอิสระที่เจ้าของอนุญาตตรวจแล้ว

## Deploy (เจ้าของอนุมัติแบบเมื่อ 2026-12-25)

เจ้าของเลือก Cloudflare + Neon + Oracle ฟรี โค้ดเสร็จและทดสอบในเครื่องแล้ว แต่ยังไม่ได้สมัครบริการ ยังไม่ได้ deploy และยังไม่ได้ลองกับบริการจริง

```text
เบราว์เซอร์
  ├─ https://rodyunai.thirawat.dev      → Cloudflare: ไฟล์เว็บ (React)
  └─ https://rodyunai-api.thirawat.dev  → Cloudflare Tunnel
                                            → Oracle VM: cloudflared → API + collector → Macless-Haystack → Apple
                                                                         └→ Neon: PostgreSQL 18
```

| ส่วน | ที่อยู่ | ข้อมูลลับที่เก็บ |
| --- | --- | --- |
| ไฟล์เว็บ | Cloudflare Workers static assets (ไม่มีโค้ด Worker) | ไม่มี |
| API, collector, Macless-Haystack, `cloudflared` | Oracle Always Free `VM.Standard.E2.1.Micro` (x86, RAM 1 GB) | `TAG_KEYS`, รหัสผ่าน database, tunnel token, login Apple |
| Database | Neon Free ที่ Singapore | ตำแหน่งจริง และ hash ของรหัส |

ทางเลือกที่ไม่ใช้:

- **Cloudflare อย่างเดียว:** รัน Macless-Haystack ในแผนฟรีไม่ได้
- **API บน Vercel:** ดูประวัติได้แม้ Oracle ดับ แต่ต้องแยก collector ออกจาก API และ Go ของ Vercel ยังเป็น Beta
- **VPS เสียเงิน:** ราว 265 บาท/เดือน เป็นทางสำรองถ้า Oracle ใช้ไม่ได้

### เว็บและ API

- ใช้คนละชื่อ host แต่อยู่ใต้ `thirawat.dev` เดียวกัน จึงใช้ cookie `SameSite=Lax` และ `ALLOWED_ORIGINS` ที่มีอยู่ได้ ไม่ต้องแก้ API contract
- `PUBLIC_URL` เป็น `https://rodyunai-api.thirawat.dev` และ `ALLOWED_ORIGINS` เป็น `https://rodyunai.thirawat.dev` เท่านั้น
- `thirawat.dev` ต้องใช้ DNS ของ Cloudflare จึงจะผูก Tunnel ได้ ถ้าต้องย้าย ให้คัดลอก DNS record เดิมให้ครบและตรวจก่อนเปลี่ยน nameserver ไม่เช่นนั้นเว็บอื่นใต้ domain นี้อาจล่ม
- Cloudflare ถอด HTTPS ก่อนส่งต่อ จึงมองเห็นรหัสและตำแหน่งที่ผ่านได้ในทางเทคนิค เจ้าของต้องรับข้อนี้

### Oracle

- ไม่เปิด port 80, 443, 8080, 5432 และ 6176 `cloudflared` เชื่อมออกไปเอง เปิดเฉพาะ SSH ด้วย key และจำกัด IP ถ้าทำได้
- `cloudflared` อยู่ใน network ที่ถึง API เท่านั้น ไม่ถึง Macless-Haystack ส่วน Macless-Haystack ไม่ถึงข้อมูลโดยไม่มีรหัส
- ล็อก version ของทุก image และให้ container เปิดเองหลัง reboot
- `.env` เป็นของผู้ใช้ที่รัน Docker Compose และตั้งสิทธิ์ `600`
- build image บนคอมหรือ CI แล้วส่งขึ้นไป ไม่ build บนเครื่อง RAM 1 GB
- ใช้เฉพาะทรัพยากร Always Free และตรวจหน้าค่าใช้จ่ายหลังสร้าง
- Oracle อาจเรียกเครื่องคืนเมื่อ CPU และ network ต่ำกว่า 20% ตลอด 7 วัน ระบบนี้น่าจะเข้าเกณฑ์ จึงต้องสร้างเครื่องใหม่จากเอกสารได้ และไม่สร้างโหลดหลอกเพื่อเลี่ยง
- เมื่อเครื่องดับ หน้าเว็บเปิดได้แต่ใส่รหัสและดูข้อมูลไม่ได้ ถ้าแก้ภายใน 7 วัน collector มีโอกาสดึงรายงานที่ขาดได้ ข้อนี้ยังไม่ได้ทดสอบ

### Neon

- ใช้ direct URL และ `sslmode=verify-full` รหัสผ่านอยู่ใน `DATABASE_PASSWORD` แยกจาก URL
- จำกัด compute สูงสุดไว้ที่ค่าต่ำสุด แผนฟรีให้ 100 CU-hours/เดือน, พื้นที่ 1 GB และพักเมื่อว่าง 5 นาที
- ประเมินที่ 0.25 CU: collector ทุก 15 นาทีใช้ราว 60 CU-hours/เดือน ส่วนที่เหลือพอให้เปิดหน้าเว็บค้างได้ราว 8 ชั่วโมงต่อวัน ต้องวัดจริงในสัปดาห์แรก
- health check ของ container ต้องไม่เรียก database ไม่เช่นนั้น Neon ไม่ได้พักและใช้ราว 180 CU-hours
- เกินโควตาแล้ว database หยุดจนขึ้นรอบใหม่ และถ้านานเกิน 7 วัน ตำแหน่งช่วงนั้นอาจหายถาวร
- **ความเสี่ยงที่ปิดไม่หมด:** คนนอกปลุก database ได้โดยไม่มีรหัส ผ่าน `/api/health`, `/api/login` หรือ cookie ปลอม แค่ 1 คำขอทุก 4 นาทีก็ทำให้ Neon ไม่ได้พัก และโควตาหมดในราว 17 วัน การจำกัดคำขอที่ Cloudflare ครอบทั้ง `/api/` กันได้เฉพาะการยิงรัว ให้ดูการใช้ CU-hours ทุกสัปดาห์ ถ้าจะหมดให้ย้ายกลับบ้านหรือจ่ายเงิน Neon
- โปรแกรมเฝ้าเว็บจากภายนอกให้เรียก `/api/session` ห้ามเรียก `/api/health`

### โค้ดที่แก้ (เสร็จเมื่อ 2026-12-25)

1. health check ของ container เรียก `/api/session` แบบไม่มี cookie ซึ่งไม่แตะ database ส่วน `/api/health` คงเดิม
2. ใส่ใบรับรอง CA ใน image ของ API เพราะ image แบบ `scratch` ไม่มี จึงตรวจตัวตนของ Neon ไม่ได้
3. เว็บใช้ `VITE_API_URL` ตอน build เป็นที่อยู่ของ API คนที่ได้รหัสจึงไม่ต้องตั้งค่าเอง (2026-12-26 เจ้าของสั่งเอาช่องตั้ง URL ออกจากหน้าตั้งค่า และ CSP ให้เว็บต่อได้เฉพาะ API นี้ ถ้าย้าย API ต้องแก้ CSP แล้ว build เว็บใหม่)
4. จำกัด 20 session ต่อรหัส เกินแล้วลบตัวเก่าสุด
5. เพิ่ม `compose.prod.yaml` สำหรับ API, Macless-Haystack และ `cloudflared` โดยไม่มี PostgreSQL ไฟล์ `compose.yaml` ในเครื่องใช้ได้เหมือนเดิม
6. เพิ่มไฟล์ตั้งค่าเว็บสำหรับ Cloudflare รวม SPA fallback และ security header โดยไม่ปิด Referer ที่ OpenStreetMap ต้องใช้ และย้าย script ของธีมจาก `index.html` ไป `theme.js` เพราะ header บล็อก inline script

ไม่เปลี่ยน API contract และ schema ของ database

### ขั้นตอนขึ้นครั้งแรก

1. เจ้าของอนุมัติแบบนี้ แล้วทำโค้ด test และให้ผู้ตรวจอิสระที่เจ้าของอนุญาตตรวจ
2. เจ้าของสมัคร Oracle และ Neon, ตั้ง DNS และสร้าง Tunnel เอง เลือก region ของ Oracle ให้ดี เพราะเครื่องฟรีสร้างได้เฉพาะ home region
3. เตรียมเครื่องและทดสอบด้วยข้อมูลสมมติก่อน
4. ปิด collector ที่บ้าน แล้ว backup database ห้ามให้ collector สองที่ทำงานพร้อมกัน
5. กู้ข้อมูลลง Neon แล้วเทียบจำนวนรถ แท็ก และตำแหน่ง
6. เจ้าของใส่ `.env` และลงทะเบียน Apple บนเครื่อง Oracle เอง
7. เปิดระบบ สร้างรหัสเจ้าของใหม่ แล้วทดสอบ

ย้อนกลับ: ปิดระบบบน Oracle แล้วเปิดชุดที่บ้านซึ่งเก็บไว้ครบ ถ้ามีข้อมูลใหม่ใน Neon ให้ backup กลับมาก่อน

### ขั้นตอนอัปเดต

ปรับจาก workflow ที่เจ้าของเสนอ การสร้าง branch, PR และ merge ทำเมื่อเจ้าของสั่ง

```text
feature/* หรือ fix/* → PR → CI: frontend, backend, migration, build image
  → develop → PR → main
  → backup Neon → อัปเดต API บน Oracle → deploy เว็บ → smoke test
```

- API รัน migration เองตอนเปิด จึงต้อง backup ก่อนอัปเดตทุกครั้ง
- ช่วงแรกสั่ง deploy ด้วยมือ และไม่เก็บ key ของแท็กหรือ SSH key ใน CI
- smoke test: ใส่รหัสเจ้าของ, ใส่รหัสของรถ, แผนที่, ประวัติ และ log ของ collector

### Backup

- Neon ฟรีย้อนข้อมูลได้แค่ 6 ชั่วโมง จึงต้องใช้ `pg_dump` เก็บนอก Oracle และ Neon สัปดาห์ละครั้งและก่อนอัปเดต ไฟล์มีตำแหน่งจริง ห้ามอยู่ใน repo
- เก็บ `TAG_KEYS` ใน password manager ส่วน login Apple ให้ลงทะเบียนใหม่เมื่อเครื่องหาย

### เกณฑ์ว่าเสร็จ

- ทุกข้อของ Phase 6 ด้านล่างผ่าน และจากภายนอกเข้าได้เฉพาะเว็บกับ API ผ่าน HTTPS
- collector บน Oracle ดึงสำเร็จต่อเนื่อง 24 ชั่วโมง
- reboot แล้วระบบกลับมาเอง
- กู้ backup ลง database เปล่าได้ครบ
- ทดสอบบน iOS, Android และ desktop
- ดูการใช้ CU-hours ครบ 7 วันแล้วคาดว่าไม่เกินโควตา

### คำตอบของเจ้าของ (2026-12-25)

- `thirawat.dev` ใช้ DNS ของ Cloudflare อยู่แล้ว
- รับได้ที่ key ของแท็กกับ login Apple อยู่บน Oracle, ตำแหน่งจริงอยู่บน Neon และข้อมูลผ่าน Cloudflare
- รับความเสี่ยงที่คนนอกทำให้โควตา Neon หมดได้ไว้ก่อน และดูการใช้ทุกสัปดาห์
- ใช้ `wrangler` ส่งไฟล์เว็บขึ้น Cloudflare ได้ โดยเรียกผ่าน `npx` แบบล็อก version ไม่เพิ่มเป็น dependency

### ยังไม่ยืนยัน

- region ที่เลือกมีเครื่องฟรีว่างหรือไม่ (การสมัครต้องใช้บัตรยืนยันตัวตน และเปลี่ยน home region ภายหลังไม่ได้)
- Apple จะให้ยืนยันตัวตนใหม่เมื่อใช้ IP ของ Oracle หรือไม่
- คำขอแรกหลัง Neon พักสำเร็จในครั้งเดียวหรือไม่ ต้องลองหลังทิ้งว่างเกิน 5 นาที
- RAM 1 GB พอระหว่างลงทะเบียนและดึงข้อมูลหรือไม่ (วัดเฉพาะตอนไม่มีงานได้ราว 95 MB)

ข้อมูลโควตาอ่านเมื่อ 2026-12-25 จาก [Oracle](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm), [Neon](https://neon.com/docs/introduction/plans) และ [Cloudflare Containers](https://developers.cloudflare.com/containers/pricing/)

## Contract ของ Macless-Haystack (ร่าง)

ร่างเมื่อ 2026-12-24 จาก commit `82e2089` ใช้ใน Phase 4 ถ้า commit เปลี่ยนต้องอ่าน source ใหม่ ตรวจแล้วด้วยการเรียก endpoint จริงโดยใช้ id สุ่ม และถอดรหัสรายงานสังเคราะห์ใน Go เทียบกับโค้ดต้นทาง **ยังไม่ได้ตรวจกับรายงานจริงจาก Apple**

### Request

`POST /` พร้อม `Content-Type: application/json` และ `Content-Length`

```json
{ "ids": ["<base64>"], "days": 7 }
```

- `ids` คือ base64 ของ SHA-256 ของ advertisement key (ค่า x ของ public key บน P-224 ยาว 28 bytes) ส่งครั้งละ 1 แท็ก
- `days` เป็นจำนวนเต็ม ไม่ใส่จะเป็น 7 ตัว endpoint เป็นผู้กรองตามเวลาเอง
- body ผิดรูปหรือไม่มี `ids` อาจทำให้ connection ถูกตัดโดยไม่มี HTTP status

### Response

| ผล | ความหมาย |
| --- | --- |
| 200 และ `results` ว่าง | ยังไม่มีรายงาน ไม่ใช่ error |
| 200 และมี `results` | เรียงใหม่ไปเก่า แต่ละรายการมี `id`, `payload` (base64) และ `statusCode` |
| 401 | รหัสผ่านของ endpoint ผิด (ตอนนี้ไม่ได้ตั้งไว้) |
| 501 | error อื่นทั้งหมด รวมถึง Apple ปฏิเสธ token แยกสาเหตุจาก response ไม่ได้ |
| 504 | Apple ไม่ตอบทันเวลา |

- รายงานที่เวลาตรงกันถึงระดับวินาทีเหลือรายการเดียว แม้เป็นคนละ `id`
- endpoint รอ Apple โดยต่อได้ไม่เกิน 10 วินาที และอ่านแต่ละช่วงไม่เกิน 60 วินาที timeout ของ collector จึงควรยาวกว่านี้ เสนอ 90 วินาที
- `GET /health` บอกแค่ว่า process ทำงาน ไม่ได้บอกว่า token ยังใช้กับ Apple ได้

### Payload

ตำแหน่ง byte ของแบบ 88 bytes ส่วนแบบ 89 bytes มี byte เกินที่ตำแหน่ง 4 ให้ตัดออกก่อน ความยาวอื่นให้ทิ้ง

| Byte | ข้อมูล |
| --- | --- |
| 0-3 | เวลาที่พบ เป็นวินาทีนับจาก 2001-01-01 UTC (big-endian) |
| 4 | confidence |
| 5-61 | ephemeral public key บน P-224 แบบ uncompressed |
| 62-71 | ตำแหน่งที่เข้ารหัส |
| 72-87 | GCM tag |

ถอดรหัส:

1. ทำ ECDH ระหว่าง private key ของแท็กกับ ephemeral key ใช้ค่า x ขนาด 28 bytes
2. คำนวณ SHA-256 ของ `x || 00000001 || ephemeral key`
3. ใช้ 16 bytes แรกเป็น key และ 16 bytes หลังเป็น IV ของ AES-128-GCM ไม่มี AAD

ข้อมูลที่ได้ยาว 10 bytes:

| Byte | ข้อมูล | ใช้เป็น |
| --- | --- | --- |
| 0-3 | latitude เป็น int32 big-endian หาร 10,000,000 | `lat` |
| 4-7 | longitude แบบเดียวกัน | `lng` |
| 8 | ความแม่นยำ 0-255 คาดว่าเป็นเมตร | `accuracyM` |
| 9 | สถานะแท็ก | ไม่เก็บ |

### กติกาของ collector

- `seenAt` มาจากเวลาใน payload และ `source` เป็น `apple`
- ทิ้งเฉพาะรายงานที่ `id` ไม่ตรง ถอดรหัสไม่ได้ พิกัดเกินช่วง เวลาล้ำอนาคตเกิน 10 นาที หรือเกิดก่อนผูกแท็กกับรถ โดยไม่ทำให้รายงานอื่นเสีย
- เหตุที่ทิ้งรายงานก่อนผูกแท็ก: ถ้าย้ายบอร์ดไปรถอีกคัน ตำแหน่ง 7 วันก่อนหน้าเป็นของรถคันเดิม การรัน `link-tag` ซ้ำจึงเริ่มนับใหม่
- key อยู่ใน `TAG_KEYS` ของ `.env` รูปแบบ `<key-ref>:<private key>` คั่นหลายแท็กด้วย comma และชื่อห้ามซ้ำ
- collector เรียก Macless-Haystack ผ่าน Docker network `rodyunai_haystack` ตั้ง `HAYSTACK_URL` เป็น `off` เพื่อปิด และถ้ายังไม่ผูกแท็กจะไม่ส่งคำขอ
- ถ้ารายงานของแท็กถอดรหัสไม่ได้เลยสักรายการ ให้เตือนใน log และไม่นับว่ารอบนั้นสำเร็จ
- ถ้าแท็กสองอันใช้ key เดียวกัน ให้ข้ามทั้งคู่และแจ้ง error เพราะแยกไม่ได้ว่ารายงานเป็นของรถคันไหน
- ถ้าแท็กถูกผูกใหม่ระหว่างที่กำลังดึง ให้ทิ้งผลของรอบนั้น
- ถ้าดึงแท็กหนึ่งไม่สำเร็จ รอบถัดไปเริ่มจากแท็กที่อยู่ถัดไป เพื่อไม่ให้แท็กเดียวบังแท็กอื่น
- log เฉพาะ id ของแท็ก จำนวน ระยะเวลา และชนิดของ error ห้าม log request, `payload`, key หรือพิกัด
- 501 ติดต่อกันหลายรอบให้เตือนเจ้าของตรวจการลงทะเบียน ห้ามลองซ้ำถี่ๆ

### กันไม่ให้โดนจำกัดการใช้งาน

ไม่พบตัวเลขเพดานของ Apple ในเอกสารต้นทาง ค่าด้านล่างจึงเป็นค่าที่เสนอ ยกเว้นรอบ 15 นาทีที่ตัดสินใจแล้วใน D7

- ดึงแท็กละ 1 ครั้งต่อ 15 นาที ทำทีละแท็ก เว้นห่างกัน 5 วินาที และห้ามเริ่มรอบใหม่ก่อนรอบเดิมจบ
- รอบแรกเริ่มหลังเปิด server 2 นาที เพื่อไม่ให้ server ที่ล่มแล้วเปิดใหม่ซ้ำๆ ยิงคำขอรัว
- เมื่อเจอ 501, 504 หรือ connection ขาด ให้จบรอบนั้นทันที ไม่ลองซ้ำในรอบเดิม แล้วเพิ่มช่วงรอเป็น 30, 60, 120 นาที จนถึงสูงสุด 6 ชั่วโมง สำเร็จเมื่อไรจึงกลับเป็น 15 นาที
- ปุ่ม "รีเฟรช" บนเว็บอ่านจาก database เท่านั้น ห้ามทำให้เกิดคำขอไปหา Apple
- หน้าเว็บของ Macless-Haystack ดึงรายงานเองทุกครั้งที่เปิดหน้า ให้ปิด "Fetch locations on startup" ใน Settings ของหน้านั้น
- test ใช้ server จำลอง ห้ามเรียก Apple จริง

## เฟสและเกณฑ์ว่าเสร็จ

ตัวเลขเวลาและจำนวนครั้งในเกณฑ์เป็นค่าที่เสนอ

### Phase 0: เช็กบอร์ด

- Windows เห็นบอร์ดเป็น COM port
- `esptool` อ่านชนิดชิปได้ว่าเป็น ESP32 รุ่นที่ firmware รองรับ
- flash ขนาดอย่างน้อย 4 MB (partition ของ firmware ปัจจุบันกินเกิน 2 MB เล็กน้อย)
- บันทึกผลจริงโดยไม่เขียนข้อมูลลงบอร์ด

### Phase 1: Frontend ด้วย mock data

- ครบ 4 หน้าตาม `DESIGN.md` ทั้งมือถือและ desktop ทั้งธีมมืดและสว่าง
- ทุกหน้าแสดง loading, empty, error และข้อมูลเก่ากว่า 24 ชั่วโมงได้
- mock ใช้ type และรูปแบบเดียวกับ API และใช้พิกัดสมมติ
- type check, lint, test และ build ผ่าน และตรวจในเบราว์เซอร์จริง

### Phase 2: พิสูจน์ว่าแท็กขึ้นตำแหน่งจริง

- เจ้าของลงทะเบียน Apple ID กับ Macless-Haystack เองและดึงรายงานได้
- เห็นสัญญาณ Bluetooth จากบอร์ดหลัง flash
- ได้รายงานที่ถอดรหัสแล้วอย่างน้อย 3 รายงานจาก 2 สถานที่ภายใน 48 ชั่วโมง
- รายงานที่นับต้องคลาดเคลื่อนจากจุดที่วางบอร์ดจริงไม่เกิน 10 เมตร และเวลาในรายงานอยู่ในช่วงที่วางบอร์ดตรงนั้น (เจ้าของกำหนดเมื่อ 2026-12-24)
- **ถ้าไม่ผ่าน ให้หยุดและถามเจ้าของก่อนทำ Phase 4**

### Phase 3: Backend

- API ครบตามตาราง และเก็บข้อมูลใน PostgreSQL
- migration รันจาก database ว่างได้
- test ครอบคลุม validation, 404, ช่วงเวลา และข้อมูลซ้ำ
- รันด้วย Docker ได้ และไม่เปิดออก internet

### Phase 4: Collector

เริ่มได้เมื่อ Phase 2 ผ่าน หรือเจ้าของอนุมัติหลังได้รับรายงานว่าไม่ผ่าน

- ดึง ถอดรหัส และบันทึกรายงานได้ รันซ้ำแล้วไม่มีข้อมูลซ้ำ
- ถ้า Macless-Haystack ล่ม API ยังอ่านข้อมูลเดิมได้
- test ใช้ key และพิกัดที่สร้างขึ้นเพื่อ test เท่านั้น
- ตรวจ log แล้วไม่มี key, Apple ID หรือพิกัด

### Phase 5: ต่อระบบจริง

- เว็บใช้ API แทน mock ได้ครบทุกหน้า
- ตำแหน่งในเว็บตรงกับข้อมูลใน PostgreSQL และตรงกับที่จอดจริง
- ใช้งานได้บน iOS, Android และ desktop ในเครือข่ายส่วนตัว

### Phase 6: Login และ deploy

- ทุก endpoint ต้อง login ยกเว้น health แบบไม่บอกรายละเอียด
- ใช้ HTTPS และ CORS อนุญาตเฉพาะ origin ของเว็บ
- PostgreSQL และ Macless-Haystack ไม่เปิดออก internet
- ผ่านการตรวจความปลอดภัยโดยผู้ตรวจอิสระที่เจ้าของอนุญาต
- ทดสอบสำรองและกู้คืน database แล้ว

### Phase 7: เครือข่าย Google

- บอร์ดที่สองขึ้นตำแหน่งจริงผ่าน Google Find Hub
- ตำแหน่งเข้า database ด้วย `source = google` และเว็บแสดงแหล่งที่มาถูกต้อง
- เส้นทาง Apple ยังทำงานเหมือนเดิม

## ข้อเท็จจริงที่ตรวจจากเอกสารต้นทาง

อ่านเมื่อ 2026-12-23 จาก Macless-Haystack commit `82e2089` และ README ของ GoogleFindMyTools รัน endpoint และ firmware จริงแล้วเมื่อ 2026-12-24 ส่วน GoogleFindMyTools ยังไม่ได้รัน

- firmware ESP32 รองรับ ESP32-WROOM โดยตื่นมาปล่อยสัญญาณสั้นๆ ทุก 60 วินาที
- endpoint คืนรายงานที่ยังเข้ารหัส
- endpoint รวมรายงานของทุก key ใน request เดียวกันด้วย timestamp จึงอาจทิ้งรายงานของรถอีกคันที่เวลาตรงกัน ให้ดึงแยกทีละแท็ก
- container ดึงโค้ดล่าสุดของต้นทางทุกครั้งที่ restart ดังนั้น API อาจเปลี่ยนได้เอง container `rodyunai-haystack` ของเราปิดการอัปเดตนี้และล็อก image digest ไว้
- endpoint ไม่มีรหัสผ่านเป็นค่าเริ่มต้นและคำสั่งในเอกสารเปิด port ทุก interface ให้ผูกกับ `127.0.0.1` เท่านั้น
- ตอนลงทะเบียน รหัสผ่านถูกซ่อน แต่ Apple ID และรหัส 2FA แสดงบนจอ ให้รัน container ด้วย `--log-driver none` เพื่อไม่ให้ค้างใน log
- `generate_keys.py` ลบโฟลเดอร์ `output/` เดิมทุกครั้งที่รัน ต้องย้าย key เดิมออกก่อน
- GoogleFindMyTools ต้องรัน `main.py` ทุก 4 วันเพื่อให้ยังได้รับตำแหน่ง

## เรื่องที่ยังไม่ยืนยัน

- token ของ Apple ID ใช้ได้นานแค่ไหนก่อนต้องลงทะเบียนใหม่ (ลงทะเบียนผ่านแล้วเมื่อ 2026-12-24 โดยไม่ใช้ Mac)
- ความถี่และความแม่นยำของตำแหน่งในพื้นที่ที่จอดจริง
- ระยะเวลาที่ใช้ได้ต่อการชาร์จ และวิธีจ่ายไฟบนรถ
- มือถือคนใกล้รถจะขึ้นเตือนแท็กไม่รู้จักหรือไม่
- รูปแบบรายงานจริงตรงกับ contract ที่ร่างไว้ และความแม่นยำมีหน่วยเป็นเมตร ต้องยืนยันก่อนจบ Phase 4
- Macless-Haystack ใช้ library แบบ x86_64 จึงอาจรันบน server แบบ ARM ไม่ได้

- **ความเสี่ยงก่อนมี login:** container ของ Macless-Haystack เรียก API ของเราได้ (ลองจริงผ่าน `host.docker.internal` เมื่อ 2026-12-24 และตาม config ผ่าน network `haystack` ได้ด้วย) ถ้าโค้ดของมันถูกแทรกแซง จะอ่านประวัติตำแหน่งหรือลบรถได้ การแยก network อย่างเดียวกันไม่ได้ ต้องใช้ login ใน Phase 6 เจ้าของรับความเสี่ยงนี้ไว้ชั่วคราวเมื่อ 2026-12-24

## เรื่องที่ต้องให้เจ้าของตัดสินใจ

| # | เรื่อง | ข้อเสนอ | ต้องได้คำตอบก่อน |
| --- | --- | --- | --- |
| D1 | แผนที่ในธีมมืด: tile มาตรฐานของ OpenStreetMap เป็นสีสว่าง ไม่เหมือนภาพต้นแบบ | **ตัดสินใจแล้ว (2026-12-23):** ปรับสี tile ด้วย CSS filter | Phase 1 |
| D2 | สีธีมสว่างและฟอนต์ ซึ่งภาพต้นแบบไม่ได้กำหนด | **ตัดสินใจแล้ว (2026-12-23):** ใช้ค่าใน `DESIGN.md` | Phase 1 |
| D3 | วิธีดูตำแหน่งใน Phase 2: แอปของ Macless-Haystack ต้องนำ private key เข้าเบราว์เซอร์หรือมือถือ ซึ่งขัดกับกฎ key | **ตัดสินใจแล้ว (2026-12-24):** อนุญาตเฉพาะ key ทดสอบ แล้วสร้าง key ใหม่ก่อนใช้จริง | Phase 2 |
| D4 | ที่เก็บ private key และวิธีผูกแท็กกับรถ เพราะ API ที่กำหนดไม่มีส่วนนี้ | **ตัดสินใจแล้ว (2026-12-23):** เก็บไฟล์ใน `secrets/` แล้วผูกด้วยคำสั่งฝั่ง server (`link-tag`) **เปลี่ยน (2026-12-25):** เจ้าของสั่งย้ายข้อมูลลับทั้งหมดไป `.env` โดยรับทราบว่าอ่านได้จาก `docker inspect` | Phase 3 |
| D5 | ลบรถแล้วลบประวัติด้วยหรือไม่ | **ตัดสินใจแล้ว (2026-12-23):** ลบด้วย และให้ยืนยันก่อน | Phase 3 |
| D6 | เก็บประวัตินานเท่าไร และเลือกช่วงได้ยาวสุดเท่าไร | **ตัดสินใจแล้ว (2026-12-23):** เก็บ 90 วัน เลือกได้ครั้งละไม่เกิน 31 วัน | Phase 3 |
| D7 | collector ดึงข้อมูลถี่แค่ไหน | **ตัดสินใจแล้ว (2026-12-24):** ทุก 15 นาที | Phase 4 |
| D9 | วิธีคำนวณ P-224 ใน Go เพราะ `crypto/ecdh` ไม่รองรับ | **ตัดสินใจแล้ว (2026-12-24):** ใช้ `crypto/elliptic` ใน standard library: ไม่เพิ่ม dependency และทดสอบแล้วว่าใช้ได้ แต่ `ScalarMult` ถูกประกาศเป็น deprecated | Phase 4 |
| D8 | วิธี login และที่ deploy | **ตัดสินใจแล้วบางส่วน (2026-12-25):** เดิมเลือกรหัสผ่านและ Google แล้วเปลี่ยนในวันเดียวกันเป็นรหัสช่องเดียว (รหัสเจ้าของและรหัสของรถ) ส่วนที่ deploy เลือก Cloudflare + Neon + Oracle ฟรี ตามหัวข้อ "Deploy" อนุมัติแบบแล้ว แต่ยังไม่เริ่ม deploy | ก่อน deploy |
