# Classic Arcade — Android starter

A native Android app foundation for a personal retro-game library. Built with Kotlin and Jetpack Compose.

## Implemented in this starter

- Neon dark-mode arcade home screen and system library.
- System catalog: NES, SNES, Sega Genesis, Game Boy, PlayStation and Arcade/MAME.
- Android Storage Access Framework multi-file picker.
- File-type detection and copy into app-private storage for offline access.
- Game library listing and basic per-game details.
- Android gamepad key-code mapping for common D-pad, face, shoulder, Start and Select controls.
- Separate `EmulatorCore` boundary and `CoreRegistry` so native emulation engines can be integrated per system.

## Important current limitation

This is a working application foundation, **not yet a playable emulator**. No emulation cores, game ROMs, copyrighted game assets, or BIOS files are bundled. Selecting a game currently confirms the imported title and explains that its core is not installed. PlayStation games may require a compatible BIOS supplied by the user. A core adapter and native `.so` binaries must be integrated and tested before gameplay is enabled.

## Build

- Android Studio Ladybug or newer
- JDK 17
- Android SDK Platform 35
- Android Gradle Plugin 8.7.3

Open this folder in Android Studio, allow Gradle sync, then run the `app` configuration on an Android 8.0+ device or emulator.

## Architecture

- `domain/Game.kt`: game and system models, extension mapping.
- `data/GameRepository.kt`: private local game-file storage and library listing.
- `input/ControllerInput.kt`: physical controller key mapping.
- `emulation/EmulatorCore.kt`: interface contract for native core adapters.
- `MainActivity.kt`: Compose UI, import flow, library and settings.

## Next implementation milestone

Integrate a legally distributable Libretro frontend/core strategy. Each system should have a separately versioned core adapter, explicit license notices, ABI-specific native libraries, lifecycle-safe pause/resume, audio/video surfaces, save states, and real controller down/up event routing. PlayStation BIOS selection should be user-provided and validated locally.
