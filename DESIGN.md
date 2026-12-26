# RodYuNai Design

Based on `docs/prototype-desktop.png`, which covers only the dark desktop theme. The owner approved a SaaS-style layout on 2026-12-26 that keeps the teal identity, so this file differs from the image in layout and sizes. Items marked **(proposed)** are not in the image and await confirmation. UI text stays in Thai exactly as written here.

## Differences From the Prototype

| Prototype | Real app |
| --- | --- |
| History list shows street names | Show time, accuracy, and source |
| Dashed line has no explanation | State that it is not the actual route |
| Popup has no source | Show Apple Find My or Google Find Hub |
| No refresh or return-to-vehicle button | Add both to the map |
| List and map show different numbers of points | Counts must match, and selection is linked |
| Large controls and vehicle cards | Compact controls with a mouse, and vehicle rows on wide screens |
| Name only at the top of the sidebar | Logo at the top, role, theme, and sign-out at the bottom |
| No map attribution | Always show "© OpenStreetMap contributors" |

## Colors

Dark values are estimated from the image. Use tokens and do not hardcode colors in components.

| Token | Dark (default) | Light | Use |
| --- | --- | --- | --- |
| `canvas` | `#0D1015` | `#F4F7F8` | Page background |
| `panel` | `#181E25` | `#FFFFFF` | Cards, sidebar, popup |
| `line` | `#2B333D` | `#D5DDE1` | Dividers |
| `field-line` | `#6B7783` | `#7B8993` | Input borders |
| `ink` | `#F5F7F8` | `#14201F` | Primary text |
| `ink-muted` | `#A9B4BE` | `#52616B` | Secondary text |
| `accent` | `#2ACFB4` | `#0F766E` | Primary button, logo, icon of the open menu item, focus |
| `on-accent` | `#0D1015` | `#FFFFFF` | Text on primary button |
| `accent-soft` | `#12403F` | `#D5F2EC` | Selected menu item, segment, and list row |
| `warning` | `#F6C453` | `#8A5A00` | Old data |
| `danger` | `#FF8095` | `#B4233F` | Errors and delete |

- Vehicle color choices: `#2ACFB4`, `#F96D8B`, `#F6DC57`, `#6FA8FF`, `#C08CFF`, `#FF9F5A`. The first three come from the image and the rest are proposed.
- Never use color alone to convey meaning. Pair it with a name, icon, or text.
- Give pins an outline that stands out from the map in both themes.
- In the dark theme, darken the standard map tiles with a CSS filter on the tile layer only.
- Keep normal text contrast at 4.5:1 or higher.

## Typography and Shape

- Use Noto Sans Thai with system font fallbacks.
- Use 24px for page titles, 18px for section titles, and 14px for secondary text. Body text is 16px on touch screens and 14px with a mouse.
- Use an 8px radius for buttons and inputs, and 12px for cards.
- Make touch targets at least 44x44px. With a mouse (`pointer: fine`), buttons, inputs, and menu items are 36px high.
- Keep inputs at 16px on touch screens, because iOS zooms into smaller ones.
- Use the `shadow-float` token only for what floats: dialogs, popups, toasts, and the map button group.
- Use the filled `accent` button for the main action. Other actions use the outlined or plain style.

## Layout

- **Desktop (1024px and up)**: left sidebar with the logo and name, 4 menu items, and an account area at the bottom.
- The account area shows "เจ้าของ" or "ดูอย่างเดียว", a theme button, and a sign-out button. Without a valid code, only the theme button shows. Phones have both actions in Settings.
- Every page except the map and the code page starts with the same header: title, one line of description, the main action on the right, and a divider. Page content is centered with a maximum width.
- **Below 1024px**: bottom navigation with 4 items. Respect the safe area and do not cover the map controls or attribution.
- Menu order: "แผนที่", "ประวัติ", "รถของฉัน", "ตั้งค่า".
- Dark theme is the default. Remember the user's choice.
- Support a 320px width without horizontal scrolling.

## Shared Text

| Case | Text |
| --- | --- |
| Time | "พบล่าสุดเมื่อ 12 นาทีที่แล้ว" |
| Accuracy | "แม่นยำประมาณ 35 ม." |
| Source | "จาก Apple Find My" / "จาก Google Find Hub" |
| Never seen | "ยังไม่พบตำแหน่ง" |
| Older than 24 hours | "ข้อมูลเก่ากว่า 24 ชั่วโมง รถอาจไม่ได้อยู่ตรงนี้แล้ว" |
| Load failed | "โหลดข้อมูลไม่สำเร็จ" + "ลองอีกครั้ง" button |
| Location of one vehicle failed, none known before | "โหลดตำแหน่งไม่สำเร็จ" on that vehicle, with the load error above the list |
| Page file failed to download, or the page broke | "โหลดหน้านี้ไม่สำเร็จ" + "ลองอีกครั้ง" button, which reloads. The menu stays usable |

- Never use "Live", "สด", "real-time", or "ตำแหน่งปัจจุบัน" in the UI.
- Show the full time in `Asia/Bangkok` next to the relative time in detail views.
- Data is old when `now - seenAt > 24 hours`.
- Without a valid code, show the code page on every page except Settings. After that, open the page that was asked for.
- When a refresh fails, keep the existing data on screen and show the error with it.
- Map and History read the API again every minute while the tab is visible, on return to the tab after a longer absence, and at once when the page opens with data older than a minute. This shows no loading state and does not move the map, except to the first location ever of the selected vehicle.

## 1. Map ("แผนที่")

- On desktop, the vehicle list sits between the sidebar and the map. On mobile, the map fills the screen and the list is a bottom panel.
- Show a pin for every vehicle that has a location. Show an accuracy circle with radius `accuracyM` for the selected vehicle.
- The popup shows the vehicle name, time, accuracy, source, and a "นำทาง" button.
- "นำทาง" opens a choice of Apple Maps or Google Maps. The destination is the last seen coordinate.
- The panel header on desktop shows "รถของฉัน" and the number of vehicles. "รีเฟรช" and "กลับไปที่รถ" form one button group on the map.
- "รีเฟรช" reads the API again. It does not trigger a search for the vehicle.
- "กลับไปที่รถ" moves the map to the selected vehicle. Disable it when there is no location.

| State | Display |
| --- | --- |
| Loading | Skeletons for the vehicle list and map area |
| Empty, no vehicles | "ยังไม่มีรถ" + "เพิ่มรถ" button |
| Empty, no location | Normal map with "ยังไม่พบตำแหน่ง" on that vehicle |
| Error | Shared error text. If only tiles fail, show "โหลดภาพแผนที่ไม่สำเร็จ" and keep the list usable. The retry button shows "รอสักครู่" for 15 seconds, then doubles the wait after each retry, up to 5 minutes |
| Older than 24 hours | Icon and warning in the list and popup |

## 2. History ("ประวัติ")

- Select a vehicle and a range: "วันนี้", "7 วัน", or "กำหนดเอง".
- "7 วัน" means today and the previous 6 days. "กำหนดเอง" includes both the start and end dates.
- The vehicle and range filters share one bar. The list is a timeline with the header "จุดที่พบ" and the number of points, and date headings stay visible while scrolling.
- Sort the list from newest to oldest. Show time, accuracy, and source, and group by date when the range is longer than 1 day.
- Mark the first point after at least 6 hours without any with a flag icon and "พบอีกครั้งหลังหายไป 8 ชั่วโมง" **(proposed: 6 hours)**. For the oldest point, compare with the 7 days before the range. When those have no point but an older one is stored, show "จุดแรกในรอบกว่า 7 วัน". Show no mark when nothing older is stored, because the tag may be new or the history deleted after 30 days, or when it cannot be loaded.
- That mark is a guess. Do not write that the tag was off or turned on, because no phone passing by looks the same.
- Do not show street or place names.
- The list and map points use the same data and have equal counts. Selecting one highlights the other.
- Always show this text with the dashed line: "เส้นประเชื่อมจุดตามเวลา ไม่ใช่เส้นทางจริง".

| State | Display |
| --- | --- |
| Loading | Skeletons for the list and map |
| Empty | "ไม่พบตำแหน่งในช่วงนี้" + "ลองเลือกช่วงเวลาอื่น", or "ยังไม่มีรถ" + "เพิ่มรถ" button |
| Error | Shared error text. Keep the selected vehicle and range |
| Invalid range | "วันเริ่มต้องไม่อยู่หลังวันสิ้นสุด" or "เลือกได้ครั้งละไม่เกิน 31 วัน" below the date fields |
| Older than 24 hours | Warning at the top when the vehicle's latest point is older than 24 hours |

## 3. My Vehicles ("รถของฉัน")

- Each vehicle shows the type icon, color, name, type, time, and share, edit, and delete buttons with accessible names. Vehicles are rows of one panel from 768px and separate cards below that.
- Someone who entered the code of a vehicle sees only that vehicle, without the add, share, edit, and delete buttons.
- The add and edit form has name (required), type ("มอเตอร์ไซค์", "รถยนต์", "จักรยาน", "อื่นๆ"), and color.
- Adding a vehicle on the website does not link a tag. Show "ยังไม่พบตำแหน่ง" until data arrives.
- Before deleting, ask "ลบ {ชื่อรถ}?" and explain: "รถคันนี้จะหายไปจากแผนที่และรายการรถ ประวัติตำแหน่งทั้งหมดของรถคันนี้จะถูกลบด้วยและกู้คืนไม่ได้".
- "แชร์" opens a dialog that makes, copies, replaces, or cancels the code of the vehicle. Show a new code once, with "รหัสนี้แสดงครั้งเดียว ถ้าลืมต้องสร้างใหม่".
- Always show in that dialog: "ใครมีรหัสจะเห็นตำแหน่งและประวัติของรถคันนี้ แต่แก้ไขหรือลบไม่ได้". When a code exists, add: "ถ้าสร้างใหม่หรือยกเลิก ทุกคนที่ใช้รหัสเดิมจะดูรถคันนี้ไม่ได้ทันที".

| State | Display |
| --- | --- |
| Loading | Row skeletons. Disable save and delete buttons while submitting |
| Empty | "ยังไม่มีรถ" + "เพิ่มรถ" button |
| Error | Shared error text. Keep form input when saving fails |
| Success | Toast: "บันทึกแล้ว", "ลบแล้ว", or "ยกเลิกรหัสแล้ว". After copying a code, the button shows "คัดลอกแล้ว" |
| Sharing failed | "สร้างรหัสไม่สำเร็จ ลองอีกครั้ง", "ยกเลิกรหัสไม่สำเร็จ ลองอีกครั้ง", or "คัดลอกไม่สำเร็จ เลือกรหัสแล้วคัดลอกเอง" in the dialog. When making or canceling fails, stop showing the code, because it may no longer work |
| Older than 24 hours | Icon and warning on that vehicle |

## 4. Settings ("ตั้งค่า")

- On desktop, each section has its title and description on the left and its card on the right.
- Theme: "มืด" or "สว่าง". Apply the change immediately. The sidebar button changes the same setting.
- Do not show a server URL field, even though the prototype has one. The URL is set when the website is built.
- "ออกจากระบบ" in the "บัญชี" card signs out this device only. Show the card only after a code was accepted.

| State | Display |
| --- | --- |
| Sign-out failed | Toast: "ออกจากระบบไม่สำเร็จ ลองอีกครั้ง" |
| Older than 24 hours | Name the vehicles with old data and link to the map |

## 5. Enter a Code ("ใส่รหัส")

- One centered card with the logo, the line "เพื่อดูตำแหน่งที่พบรถล่าสุด", a "รหัส" field and a "เข้าดู" button. The owner's code and the code of a vehicle use the same field.
- Hide the code while typing, with a "แสดงรหัส" / "ซ่อนรหัส" button in the field.
- Below the field: "ใช้รหัสเจ้าของ หรือรหัสของรถที่ได้รับมา".
- The menu stays visible, because Settings holds the theme.

| State | Display |
| --- | --- |
| Loading | "กำลังตรวจรหัส..." on the button |
| Empty | "กรุณาใส่รหัส" |
| Wrong or canceled code | "รหัสไม่ถูกต้องหรือถูกยกเลิกแล้ว" |
| Cookie refused | "เบราว์เซอร์ไม่บันทึกการเข้าใช้ ตรวจว่าเว็บและเซิร์ฟเวอร์ใช้ที่อยู่เดียวกัน" |
| Other error | "เข้าใช้ไม่สำเร็จ ลองอีกครั้ง" |
| Sign-out failed | Toast: "ออกจากระบบไม่สำเร็จ ลองอีกครั้ง". Stay signed in. Failures use the error icon |

## Motion and Accessibility

- Give clickable buttons, menu items, and cards hover, active, and focus-visible states.
- Animate dialogs, popups, the vehicle panel, and toasts for 100-300ms with ease-out. Make exits faster than entrances.
- Animate only `opacity`, `transform`, and colors. With `prefers-reduced-motion`, remove movement, including map panning.
- Support full keyboard use. Escape closes dialogs and returns focus to the button that opened them.
- Make all map information available from the list as well.
