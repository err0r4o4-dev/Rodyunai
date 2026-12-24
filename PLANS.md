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
  internal/collector/  ดึง ถอดรหัส บันทึก (Phase 4)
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
- `/api/health` คืน `{ "status": "ok", "collectorLastSuccessAt": ISO หรือ null }` เป็น `null` จนกว่าจะมี collector และ API ยังนับว่าปกติแม้ collector ล่ม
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
- ตำแหน่งและเวลาตรงกับที่วางบอร์ดจริงภายในค่าความคลาดเคลื่อนที่ยอมรับได้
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

อ่านเมื่อ 2026-12-23 จาก Macless-Haystack commit `82e2089` และ README ของ GoogleFindMyTools ยังไม่ได้รันจริง

- firmware ESP32 รองรับ ESP32-WROOM โดยตื่นมาปล่อยสัญญาณสั้นๆ ทุก 60 วินาที
- endpoint คืนรายงานที่ยังเข้ารหัส
- endpoint รวมรายงานของทุก key ใน request เดียวกันด้วย timestamp จึงอาจทิ้งรายงานของรถอีกคันที่เวลาตรงกัน ให้ดึงแยกทีละแท็ก
- container ดึงโค้ดล่าสุดของต้นทางทุกครั้งที่ restart ดังนั้น API อาจเปลี่ยนได้เอง
- endpoint ไม่มีรหัสผ่านเป็นค่าเริ่มต้นและคำสั่งในเอกสารเปิด port ทุก interface ให้ผูกกับ `127.0.0.1` เท่านั้น
- ตอนลงทะเบียน รหัสผ่านถูกซ่อน แต่ Apple ID และรหัส 2FA แสดงบนจอ ให้รัน container ด้วย `--log-driver none` เพื่อไม่ให้ค้างใน log
- `generate_keys.py` ลบโฟลเดอร์ `output/` เดิมทุกครั้งที่รัน ต้องย้าย key เดิมออกก่อน
- GoogleFindMyTools ต้องรัน `main.py` ทุก 4 วันเพื่อให้ยังได้รับตำแหน่ง

## เรื่องที่ยังไม่ยืนยัน

- Apple ID ของเจ้าของลงทะเบียนผ่าน: README ต้นทางบอกว่าอาจต้องใช้ Mac แต่ `docs/endpoint.md` บอกว่าการลงทะเบียนใหม่ไม่ต้องใช้
- ความถี่และความแม่นยำของตำแหน่งในพื้นที่ที่จอดจริง
- ระยะเวลาที่ใช้ได้ต่อการชาร์จ และวิธีจ่ายไฟบนรถ
- มือถือคนใกล้รถจะขึ้นเตือนแท็กไม่รู้จักหรือไม่
- รูปแบบข้อมูลหลังถอดรหัส รวมถึงหน่วยของความแม่นยำ ต้องยืนยันก่อน Phase 4
- Macless-Haystack ใช้ library แบบ x86_64 จึงอาจรันบน server แบบ ARM ไม่ได้

## เรื่องที่ต้องให้เจ้าของตัดสินใจ

| # | เรื่อง | ข้อเสนอ | ต้องได้คำตอบก่อน |
| --- | --- | --- | --- |
| D1 | แผนที่ในธีมมืด: tile มาตรฐานของ OpenStreetMap เป็นสีสว่าง ไม่เหมือนภาพต้นแบบ | **ตัดสินใจแล้ว (2026-12-23):** ปรับสี tile ด้วย CSS filter | Phase 1 |
| D2 | สีธีมสว่างและฟอนต์ ซึ่งภาพต้นแบบไม่ได้กำหนด | **ตัดสินใจแล้ว (2026-12-23):** ใช้ค่าใน `DESIGN.md` | Phase 1 |
| D3 | วิธีดูตำแหน่งใน Phase 2: แอปของ Macless-Haystack ต้องนำ private key เข้าเบราว์เซอร์หรือมือถือ ซึ่งขัดกับกฎ key | **ตัดสินใจแล้ว (2026-12-24):** อนุญาตเฉพาะ key ทดสอบ แล้วสร้าง key ใหม่ก่อนใช้จริง | Phase 2 |
| D4 | ที่เก็บ private key และวิธีผูกแท็กกับรถ เพราะ API ที่กำหนดไม่มีส่วนนี้ | **ตัดสินใจแล้ว (2026-12-23):** เก็บไฟล์ใน `secrets/` แล้วผูกด้วยคำสั่งฝั่ง server (`link-tag`) | Phase 3 |
| D5 | ลบรถแล้วลบประวัติด้วยหรือไม่ | **ตัดสินใจแล้ว (2026-12-23):** ลบด้วย และให้ยืนยันก่อน | Phase 3 |
| D6 | เก็บประวัตินานเท่าไร และเลือกช่วงได้ยาวสุดเท่าไร | **ตัดสินใจแล้ว (2026-12-23):** เก็บ 90 วัน เลือกได้ครั้งละไม่เกิน 31 วัน | Phase 3 |
| D7 | collector ดึงข้อมูลถี่แค่ไหน | ทุก 15 นาที | Phase 4 |
| D8 | วิธี login และที่ deploy | ยังไม่เสนอ รอผล Phase 5 | Phase 6 |
