---
name: rodyunai-tag-firmware
description: Use when working with the RodYuNai ESP32 board, including COM ports, esptool, flashing firmware, generating tag keys, testing Bluetooth, or missing location reports. Thai triggers - เช็กบอร์ด, แฟลชบอร์ด, แท็ก, ไม่ขึ้นตำแหน่ง
---

# RodYuNai Tag Firmware

Use this for Phase 0, Phase 2, and the second board in Phase 7. Pass criteria are in `PLANS.md`.

## Phase 0: Read Board Information Only

```powershell
Get-CimInstance Win32_PnPEntity | Where-Object Name -match 'COM\d+' | Select-Object Name, Status
python -m esptool --port COM3 flash_id
```

- Replace `COM3` with the actual port. If `esptool` is missing, ask before installing it.
- Newer esptool versions may use the name `flash-id`. Check `python -m esptool --help`.
- The command shows the chip type, MAC, and flash size. Do not record the MAC in documents.
- If no COM port appears, try a cable that carries data, then check the driver for the board's USB chip.
- If the chip does not connect, hold the BOOT button while the connection starts.

## Phase 2: Flash

Before starting, get an answer to D3 and the owner's permission to overwrite the board.

1. Read `firmware/ESP32/README.md` in the Macless-Haystack release being used. Flash addresses may change between versions.
2. Have the owner run `generate_keys.py` in a folder outside this repo. Do not use `-v` because it prints the private key.
3. Before another run, have the owner move the previous output elsewhere because the script deletes `output/`.
4. Have the owner flash the board and replace `PREFIX` themselves.

Example from the documentation at commit `82e2089`:

```powershell
python -m esptool --port COM3 write_flash `
  0x1000 bootloader.bin `
  0x8000 partitions.bin `
  0x10000 firmware.bin `
  0x110000 PREFIX_keyfile
```

`PREFIX_keyfile` goes on the board. `PREFIX_devices.json` and `PREFIX.keys` contain the private key.

## Test in Order

| Step | Evidence of success | If it fails |
| --- | --- | --- |
| Boot | Serial output shows that advertising started | Check the files and flash addresses |
| Bluetooth | A BLE scanner app sees the signal | Wait more than 1 minute because the board sleeps between cycles |
| Apple | The endpoint receives reports | Check that the keys come from the same set, then move the board where iPhones pass by |
| Location | It matches the recorded place and time | Record the difference and do not call it a pass |

- Seeing the Bluetooth signal does not prove that Apple received a report.
- An empty result with HTTP 200 means there are no reports yet. It does not always mean the firmware is broken.
- Do not write real coordinates in the repo. Record only "Place A", the error distance, and the time.

## Google (Phase 7)

- Use the second board. Do not overwrite the Apple board.
- Read the current `ESP32Firmware/README.md` in GoogleFindMyTools before starting.
- Have the owner sign in and add the advertisement key to the firmware, outside this repo.
