# Ambient Rim Visualizer (.NET 8.0 WPF — Windows 10/11)

A beat-synchronized, click-through screen-edge ambient music visualizer, kinetic lyrics stage, and universal floating mini-player inspired by Lumn (`trylumn.xyz`). Works with **100% of Windows audio sources** including Spotify, Apple Music, YouTube, Chrome/Edge, VLC, foobar2000, local players, and games.

## Architecture Overview

1. **Click-Through Ambient Rim Overlay (`OverlayWindow.xaml(.cs)`)**
   - Layered 3-tier neon border (wide outer bloom, mid halo, crisp hot inner rim) driven by dynamic `LinearGradientBrush` rotation.
   - Win32 extended styles (`WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW`) ensure mouse clicks pass right through, zero focus stealing, and complete invisibility in Alt+Tab and the taskbar.
   - Multi-monitor (`Primary`, `All`, `Specific`) with Per-Monitor V2 DPI (`GetDpiForMonitor`) and automatic hiding during exclusive or borderless full-screen games/videos.

2. **Real-Time WASAPI Loopback & Spectral Flux Beat Sync (`Services/AudioBeatAnalyzer.cs`)**
   - Uses NAudio `WasapiLoopbackCapture` directly on the Windows default output device (no microphone required).
   - Computes a 1024-point Hamming-windowed FFT, isolates low-end bass (`20–150 Hz`), and runs a 16-frame rolling-baseline spectral flux onset detector so rim lights, mini-player motion, and kinetic lyrics stay tightly locked to every beat.
   - Handles output device hot-swapping (`IMMNotificationClient`), muted states, and silence gracefully.

3. **Universal Media Tracking & Title Cleaning (`Services/MediaSessionService.cs`)**
   - Primary: WinRT `GlobalSystemMediaTransportControlsSessionManager` (SMTC) metadata, album art stream, playback controls (`Play/Pause`, `Previous`, `Next`, `±15s`), and monotonic timeline interpolation.
   - Fallback: Inspects active Windows Audio Sessions (`IAudioSessionManager2`) peak audio meters to detect legacy players without SMTC support.
   - Cleans noisy YouTube/streaming tags (`(Official Video)`, `[Official Audio]`, `4K`, `Remastered`, `Live`, `ft./feat.`) before querying lyrics.

4. **Dynamic Dual-Hue Color Extraction (`Services/ColorExtractor.cs`)**
   - Downscales cover art to `48×48 px`, converts RGB → HSL, filters muddy grays/blacks/whites, and selects two distinct vibrant hues (`≥ 48°` separation) boosted for screen-edge glow.

5. **LRCLIB Time-Synced Lyrics & Kinetic Typography (`Services/LyricsService.cs`, `KineticLyricsWindow.xaml(.cs)`)**
   - Queries `https://lrclib.net/api/get` with automatic `/api/search` fallback, in-memory caching, cancellation on track changes, and configurable Bluetooth/DAC sync latency offset (`-2000 ms` to `+2000 ms`).
   - Full-screen OLED Kinetic Lyrics window synchronizes progressive word-by-word reveals and beat-locked typography motion at 60 FPS inside `CompositionTarget.Rendering`.

6. **System Tray, Mini-Player & Persistent Settings (`Services/TrayManager.cs`, `Services/SettingsManager.cs`)**
   - Persists preferences to `%AppData%\AmbientRimVisualizer\settings.json`.

## Prerequisites

- **Windows 10 (version 1903 / build 19041+) or Windows 11**
- **.NET 8.0 SDK** (`dotnet --version` should report `8.0.x`)

## Build & Run Instructions

```powershell
# 1. Unzip AmbientVisualizer.zip and open PowerShell inside the folder
cd AmbientVisualizer

# 2. Restore NuGet packages (NAudio 2.2.1) and build
dotnet restore
dotnet build -c Release

# 3. Run the desktop application
dotnet run -c Release
```

## Publish Single-File Executable

```powershell
dotnet publish -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true
```

The compiled executable is emitted to `bin\Release\net8.0-windows10.0.19041.0\win-x64\publish\AmbientVisualizer.exe`.
