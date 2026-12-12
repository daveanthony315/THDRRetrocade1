# CLASSIC ARCADE — Android APK Beta 0.1 Guide

## 1. Overview & Architecture

CLASSIC ARCADE Beta 0.1 packages the existing React 19 + TypeScript + Vite + PWA application inside a separate, generic **Capacitor 8 + Kotlin + Gradle** Android project (`android/`) while preserving the original web application intact.

- **App Name**: `CLASSIC ARCADE`
- **Application ID**: `com.classicarcade.retrocade` (debug builds use `com.classicarcade.retrocade.debug` so debug and release APKs can be installed side by side)
- **Version**: `0.1.0-beta.1` (`versionCode 1`)
- **Generic Device Compatibility**: No Samsung-specific APIs or hardcoded phone dimensions. Supports portrait and landscape (`screenOrientation="unspecified"`), hardware-accelerated WebView, Bluetooth/USB HID controllers, keyboards, and responsive on-screen touch controls.

### Minimum Android Version (`minSdkVersion = 24` / Android 7.0 Nougat)

`minSdkVersion` is set to **API 24 (Android 7.0)** and `targetSdkVersion` / `compileSdkVersion` to **API 36**:

- **Why API 24**: Capacitor 8 Android runtime, AndroidX WebKit, multi-document Storage Access Framework (`EXTRA_ALLOW_MULTIPLE`), and modern Chromium WebView features (WebAssembly, Web Audio API, Web Crypto SHA-256, and HTML5 Gamepad API) require Android 7.0+.
- **Compatibility Tradeoff**: Covers ~97%+ of active Android devices while avoiding legacy Android 5/6 WebView bugs that break ES2022/React 19 and Web Audio emulation. Raising it further to API 28+ would unnecessarily exclude older handhelds and tablets; lowering it below API 24 is incompatible with Capacitor 8.

---

## 2. File & Native Module Inventory

### Android Native Project (`android/`)
- `capacitor.config.ts` — Capacitor 8 configuration (`webDir: 'dist'`, `androidScheme: 'https'`, dark SplashScreen & StatusBar).
- `android/build.gradle` & `android/app/build.gradle` — Kotlin `2.1.20`, AGP `8.13.0`, Java 17 target, `androidx.documentfile:documentfile:1.0.1`, debug/release build types.
- `android/app/src/main/AndroidManifest.xml` — `INTERNET` and `ACCESS_NETWORK_STATE` permissions, non-required hardware features (`touchscreen`, `gamepad`, `usb.host`, `bluetooth`), `usesCleartextTraffic="false"`.
- `android/app/src/main/java/com/classicarcade/retrocade/MainActivity.kt` — Kotlin `BridgeActivity` registering native storage and gamepad plugins and forwarding hardware `KeyEvent` / `MotionEvent` input.
- `android/app/src/main/java/com/classicarcade/retrocade/ClassicArcadeStoragePlugin.kt` — Android Storage Access Framework (`ACTION_OPEN_DOCUMENT` multi-file import, `ACTION_OPEN_DOCUMENT_TREE` recursive folder scanner via `DocumentFile`, `ACTION_CREATE_DOCUMENT` JSON backup export), app-private storage (`filesDir/classic_arcade/{roms,bios,saves,backups}`), native `SHA-256` hashing, duplicate detection, and canonical path safety checks.
- `android/app/src/main/java/com/classicarcade/retrocade/ClassicArcadeGamepadPlugin.kt` — Android `InputManager` Bluetooth & USB controller discovery, hotplug events, and hardware key/axis forwarding.

### Web + Hybrid Application (`src/` & `server.ts`)
- `src/components/RomInstallerModal.tsx` & `src/data/romInstaller.ts` — Guided 3-step ROM Installer, recursive folder importer (Android SAF folder tree + desktop `webkitdirectory` / folder drag-and-drop), and safe multi-ROM `.zip` pack unpacker with console override and duplicate preview.
- `src/platform/androidBridge.ts` — Capacitor plugin bridge, configurable HTTPS backend URL, offline-only mode, network status, and base64 binary helpers.
- `src/emulation/nesCoreEngine.ts` — **Phase 1 Active NES Emulator Core** using `jsnes@3.1.0` (Apache-2.0) + `fflate@0.8.4` (MIT) for `.nes` and `.zip` ROMs with 60Hz video, Web Audio APU output, and 8-slot JSON save states.
- `src/emulation/emulatorCore.ts` — Honest modular core registry distinguishing active cores from uninstalled Phase 1B/2/3 targets.
- `src/data/gameRepository.ts` — Hybrid IndexedDB + Android app-private storage persistence, ZIP header inspection, SAF import, and JSON metadata restore.
- `src/input/controllerInput.ts` & `src/components/ControllerMapper.tsx` — Multi-profile controller management (Standard, 8BitDo/Nintendo, WASD, custom profiles) + native Android HID listener bridge.
- `src/components/DiagnosticCoreSurface.tsx` — Unified runner for real Phase 1 NES ROMs, the Vector Pulse diagnostic core, honest preflight for uninstalled systems, 8-slot visual save states, and responsive Android touch controls.
- `src/components/CoresAndBiosView.tsx` — Android Beta 0.1 settings panel (version, storage usage, offline-only mode, configurable backend URL + health check, SAF & touch control preferences, controller profile status, backup & restore).
- `server.ts` — Strict CORS allowlist for Capacitor origins (`https://localhost`, `http://localhost`, `capacitor://localhost`, `APP_URL`) and `GET /api/health`.

---

## 3. Android Studio Setup & Building the APK

> **Note on Build Environment**: Generating a compiled `.apk` requires **JDK 17+** and the **Android SDK** (Android Studio or Android command-line tools). Those native Android build tools are not installed in this cloud workspace, so build the APK locally on your machine using the steps below.

### Prerequisites
1. **Node.js 22+** (`node -v`)
2. **Android Studio** (Meerkat / Ladybug or newer) with:
   - **Android SDK Platform 36**
   - **Android SDK Build-Tools**
   - **OpenJDK 17** (bundled with Android Studio)

### Option A: Build Debug APK via Command Line (Gradle)
```bash
# 1. Install dependencies
npm install

# 2. Build production web assets and sync into android/
npm run android:build

# 3. Build the debug APK
npm run android:apk:debug
```
Output APK location:
```text
android/app/build/outputs/apk/debug/app-debug.apk
```

### Option B: Open & Build in Android Studio
```bash
npm run android:build
npm run android:open
```
In Android Studio:
1. Wait for Gradle Sync to finish.
2. Select **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
3. Or connect an Android device with USB Debugging enabled and click **Run**.

### Building a Signed Release APK
1. Generate a release keystore (keep this file private and never commit it to Git):
   ```bash
   keytool -genkey -v -keystore classic-arcade-release.keystore -alias classicarcade -keyalg RSA -keysize 2048 -validity 10000
   ```
2. In Android Studio: **Build → Generate Signed Bundle / APK → APK**, select your keystore, and choose the `release` build variant.
3. Output path: `android/app/build/outputs/apk/release/app-release.apk`.

---

## 4. Installing the APK on Any Android Device

### Via ADB (USB)
```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

### Direct Sideload on Device
1. Transfer `app-debug.apk` to your Android device's `Downloads` folder.
2. Open the file in the device's Files app.
3. If prompted, allow **Install unknown apps** for your file manager.
4. Tap **Install**, then launch **CLASSIC ARCADE**.

---

## 5. Online & Offline Configuration

### Offline Mode (Default Zero-Config on Android)
- CLASSIC ARCADE opens immediately without an internet connection.
- You can browse your library, import local `.nes` / `.zip` / console ROMs via Android Storage Access Framework, play NES homebrew titles and Vector Pulse, save/load 8 visual slots, remap Bluetooth/USB controllers, and export/restore JSON backups completely offline.

### Connecting to Online Homebrew Catalogs on Android
`localhost` on a physical Android phone points to the phone itself, not your computer. To use `/api/emudeck/*`, `/api/pdroms/*`, and `/api/homebrew/fetch-url` on Android:
1. Host the Express backend (`npm run build && npm start`) on any HTTPS server (e.g., Cloud Run, Render, Fly.io, Railway, or a reverse-proxied home server) and set `APP_URL=https://your-domain.example.com` if you also host the web UI there.
2. Open **CLASSIC ARCADE → Cores & BIOS → Android Beta 0.1 & Online/Offline Configuration**.
3. Enter your hosted HTTPS server URL (for example `https://arcade.yourdomain.com`) and tap **Save URL** and **Test**.
4. You can also bake a default backend URL into a build with `VITE_API_BASE_URL=https://arcade.yourdomain.com npm run android:build`.

---

## 6. Emulator Integration Status & License Audit

| Phase | System | Engine | Verified License | Beta 0.1 Status |
| :--- | :--- | :--- | :--- | :--- |
| Reference | Vector Pulse | Built-in Canvas 2D + Web Audio | MIT (Original) | **Active & Playable** |
| Phase 1 | NES | `jsnes@3.1.0` + `fflate@0.8.4` | Apache-2.0 / MIT | **Active & Playable** (`.nes`, `.zip` — iNES NROM, MMC1, UxROM, CNROM, MMC3) |
| Phase 1B | Game Boy / GBC / GBA | Gambatte / SameBoy / mGBA | GPLv2 / MIT / MPL-2.0 | Not Installed (Honest preflight only) |
| Phase 2 | SNES | Snes9x / bsnes | Non-Commercial / GPLv3 | Not Installed (Honest preflight only) |
| Phase 2 | Sega Genesis | Genesis Plus GX | Non-Commercial OSS | Not Installed (Honest preflight only) |
| Phase 3 | PlayStation | Beetle PSX / DuckStation | GPLv2 / GPLv3 | Not Installed (BIOS validator active; core pending) |
| Phase 3 | Arcade | FinalBurn Neo / MAME 2003-Plus | GPLv2 / MAME | Not Installed (Honest preflight only) |

---

## 7. Known Limitations & Physical Device QA Checklist

### Known Beta 0.1 Limitations
- Only **NES** (`jsnes`) and **Vector Pulse** execute gameplay right now; Game Boy/GBC/GBA, SNES, Genesis, PlayStation, and Arcade cores remain honestly marked `Not Installed` until native ARM64/WASM cores are integrated in Phases 1B–3.
- Some obscure NES mappers beyond standard iNES mappers (0, 1, 2, 3, 4, 7, 11, 34, 66) may not boot in `jsnes`.
- Because `usesCleartextTraffic="false"` is enforced for security, Android backend URLs should use `https://`.
- JSON backups export library metadata, favorites, notes, display preferences, and controller profiles (not raw multi-megabyte ROM binaries).

### Hardware Testing Checklist (Run After Local APK Build)
- [ ] Launch APK in Airplane Mode (verify instant offline startup with zero network errors).
- [ ] Import a legal `.nes` or `.zip` NES homebrew ROM using Android Storage Access Framework (`Import ROMs`) and verify duplicate rejection on second import.
- [ ] Play NES homebrew with on-screen touch gamepad in both portrait and landscape orientations.
- [ ] Save and reload a visual save state slot, force-close the app, reopen, and verify persistence.
- [ ] Pair a Bluetooth or USB-C controller, verify detection in **Controllers**, switch profiles, and test D-Pad + face buttons in Vector Pulse and NES.
- [ ] Configure a hosted HTTPS backend URL in **Cores & BIOS**, verify **Test** returns healthy, and download an EmuDeck NES homebrew title with artwork.
