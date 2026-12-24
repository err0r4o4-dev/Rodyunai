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
  features/            map, history, vehicles, settings
  shared/              ui, api, types, lib ที่ใช้ร่วมกัน
backend/
  cmd/server/          จุดเริ่มโปรแกรม
  internal/vehicle/    รถและแท็ก
  internal/location/   ตำแหน่งและประวัติ
  internal/collector/  ดึง ถอดรหัส บันทึก
  internal/platform/   config, database, http, error กลาง
  migrations/
compose.yaml           API และ PostgreSQL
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
- error เป็น `{ "error": { "code": "...", "message": "..." } }` ใช้ 400 ข้อมูลไม่ถูกต้อง, 404 ไม่พบรถ, 500 ระบบผิดพลาด, 503 `/api/health` เมื่อ database ใช้ไม่ได้, 403 เมื่อเว็บนอก `ALLOWED_ORIGINS` สั่งแก้ข้อมูล
- POST และ PATCH ไม่รับ field ที่ไม่รู้จักหรือ `null`, ชื่อรถยาว 1-60 ตัวอักษร
- `/api/health` คืน `{ "status": "ok", "collectorLastSuccessAt": ISO หรือ null }` เป็นเวลาที่ดึงครบทุกแท็กโดยไม่มี error ครั้งล่าสุด เป็น `null` เมื่อยังไม่เคยสำเร็จตั้งแต่เปิด server และ API ยังนับว่าปกติแม้ collector ล่ม
- "วันนี้" คิดตาม `Asia/Bangkok` และ frontend แปลงเป็น `from`/`to`

## Database

| ตาราง | คอลัมน์ |
| --- | --- |
| `vehicles` | `id`, `name`, `type`, `color`, `created_at`, `updated_at` |
| `tags` | `id`, `vehicle_id`, `source`, `key_ref`, `created_at` |
| `locations` | `id`, `vehicle_id`, `lat`, `lng`, `accuracy_m`, `seen_at`, `source`, `received_at` |

- เวลาใช้ `timestamptz` และเก็บเป็น UTC
- `tags.key_ref` เป็นชื่ออ้างอิงของ key ไม่ใช่ค่า key และไม่ส่งออกทาง API ยาวไม่เกิน 32 ตัวอักษร จึงใส่ค่า key จริงโดยพลาดไม่ได้
- `tags` จำกัด 1 แท็กต่อรถต่อ `source`
- `locations` กันซ้ำด้วย unique `(vehicle_id, source, seen_at)` และมี index `(vehicle_id, seen_at DESC)`
- ลบประวัติที่เก่ากว่า 90 วันตอนเปิด server และทุก 24 ชั่วโมง แต่เก็บตำแหน่งล่าสุดของรถแต่ละคันไว้เสมอ ไม่เช่นนั้นรถที่จอดนานจะกลายเป็น "ไม่เคยพบ"
- ตรวจ `lat`, `lng`, `type`, `source` ด้วย check constraint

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
- key อยู่ที่ `secrets/tags/<key-ref>.keys` ใช้รูปแบบไฟล์ `PREFIX.keys` ของ `generate_keys.py` และมี private key ได้ 1 ตัวต่อไฟล์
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
| D4 | ที่เก็บ private key และวิธีผูกแท็กกับรถ เพราะ API ที่กำหนดไม่มีส่วนนี้ | **ตัดสินใจแล้ว (2026-12-23):** เก็บไฟล์ใน `secrets/` แล้วผูกด้วยคำสั่งฝั่ง server (`link-tag`) | Phase 3 |
| D5 | ลบรถแล้วลบประวัติด้วยหรือไม่ | **ตัดสินใจแล้ว (2026-12-23):** ลบด้วย และให้ยืนยันก่อน | Phase 3 |
| D6 | เก็บประวัตินานเท่าไร และเลือกช่วงได้ยาวสุดเท่าไร | **ตัดสินใจแล้ว (2026-12-23):** เก็บ 90 วัน เลือกได้ครั้งละไม่เกิน 31 วัน | Phase 3 |
| D7 | collector ดึงข้อมูลถี่แค่ไหน | **ตัดสินใจแล้ว (2026-12-24):** ทุก 15 นาที | Phase 4 |
| D9 | วิธีคำนวณ P-224 ใน Go เพราะ `crypto/ecdh` ไม่รองรับ | **ตัดสินใจแล้ว (2026-12-24):** ใช้ `crypto/elliptic` ใน standard library: ไม่เพิ่ม dependency และทดสอบแล้วว่าใช้ได้ แต่ `ScalarMult` ถูกประกาศเป็น deprecated | Phase 4 |
| D8 | วิธี login และที่ deploy | ยังไม่เสนอ รอผล Phase 5 | Phase 6 |
