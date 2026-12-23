---
name: rodyunai-frontend
description: Use when building or changing the RodYuNai website, including React, Tailwind, React Leaflet, map, history, theme, responsive layout, mock data, or the web API client. Thai triggers - หน้าเว็บ, แผนที่, ประวัติ, รถของฉัน, ตั้งค่า, ธีม
---

# RodYuNai Frontend

## Read First

- The page being changed, colors, UI text, and states in `DESIGN.md`.
- The API and folder structure in `PLANS.md`.
- `docs/prototype-desktop.png` when changing visuals.

## Workflow

1. Look for existing components and types in `frontend/src/shared/` before creating new ones.
2. Put page-specific code in `features/<name>/`. Move it to `shared/` when two or more features use it.
3. Load data through one shared API client. Mock and real APIs use the same types, so switching does not change the pages.
4. Build the loading, empty, error, and old data states together with the main view.
5. Check in a browser at 320px, 768px, and 1440px in both themes.

## Map

- Leaflet uses `[lat, lng]` order.
- Use `Circle` for the accuracy area because its radius is in meters. `CircleMarker` uses pixels.
- Call `invalidateSize()` when the map area changes size, for example when the vehicle panel opens.
- Keep the tile URL in config. The default is `https://tile.openstreetmap.org/{z}/{x}/{y}.png`.
- Follow the [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/): show attribution, do not prefetch or offer offline tiles, and do not set a `Referrer-Policy` that removes the Referer.
- If a CSS filter is used, apply it only to the tile layer, not to pins, circles, or attribution.

Navigation links:

```ts
const destination = `${lat},${lng}`
const appleMaps = `https://maps.apple.com/?daddr=${destination}`
const googleMaps = `https://www.google.com/maps/dir/?api=1&destination=${destination}`
```

## Common Mistakes

- Calculating "วันนี้" from the device timezone or UTC instead of `Asia/Bangkok`.
- Filtering the list and map points separately, which makes their counts differ. Pass the same array to both.
- Leaving relative times unchanged while the page stays open.
- Calling an HTTP API from an HTTPS page, which the browser blocks.
- Letting a slow response for the previous vehicle overwrite the newly selected one.

## Before Finishing

- Run the type check, lint, test, and build commands listed in `AGENTS.md`.
- Compare the page with every row of its state table.
- Search for forbidden wording and colors hardcoded in components. A search for "สด" also matches "แสดง", so review each match.
