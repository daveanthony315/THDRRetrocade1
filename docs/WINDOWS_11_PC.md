# THDR RetroCade 1 — Windows 11 PC Edition

## Run Locally on Windows 11

Prerequisites: [Node.js 20+](https://nodejs.org/) and Git.

```powershell
git clone https://github.com/daveanthony315/THDRRetrocade1.git
cd THDRRetrocade1
npm install
npm run win:dev
```

## Build a Windows 11 Installer & Portable `.exe`

```powershell
npm run win:dist
```

Outputs are generated in `release/`:
- `THDR RetroCade PC-0.0.0-x64-nsis.exe` (Windows 11 Setup Installer)
- `THDR RetroCade PC-0.0.0-x64-portable.exe` (Portable standalone executable)

## Connecting a USB External Gaming Hard Drive

1. Plug your USB external HDD/SSD into your Windows 11 PC (e.g., `E:\` or `F:\`).
2. Click **USB Drive** in the top bar (or **Catalog → USB Hard Drive**).
3. Select your detected USB drive (or click **Pick USB Folder** / enter a path like `E:\ROMs`).
4. Click **Scan Drive for ROMs**, then **Mount Titles Directly from USB**.
   - ROMs are streamed straight from your USB drive on launch — no gigabytes copied into browser storage.
   - Supports nested console folders (`nes/`, `snes/`, `gba/`, `genesis/`, `mame/`, `psx/`, `bios/`, etc.) and automatically detects PlayStation 512 KB BIOS (`scph*.bin`) and Neo Geo / PGM BIOS archives.

## Connecting USB / XInput / Bluetooth Game Controllers

1. Plug in any Xbox (XInput), DualSense/DualShock, 8BitDo, or generic USB DirectInput / arcade fightstick controller on Windows 11.
2. Open the **Controls** tab and press any button on the controller to wake it.
3. Choose **P1: Auto (All Pads)** or lock Player 1 to a specific controller port if you have multiple USB devices plugged in.
4. Click **Map Pad** on any control to customize buttons — remappings automatically forward to JSNES, Diagnostic Core, and all 16 Libretro WASM cores.
