import { buildZipArchive } from '../engine/zipBuilder';

import csprojRaw from '../../AmbientVisualizer/AmbientVisualizer.csproj?raw';
import appXamlRaw from '../../AmbientVisualizer/App.xaml?raw';
import appCsRaw from '../../AmbientVisualizer/App.xaml.cs?raw';
import overlayXamlRaw from '../../AmbientVisualizer/OverlayWindow.xaml?raw';
import overlayCsRaw from '../../AmbientVisualizer/OverlayWindow.xaml.cs?raw';
import miniPlayerXamlRaw from '../../AmbientVisualizer/MiniPlayerWindow.xaml?raw';
import miniPlayerCsRaw from '../../AmbientVisualizer/MiniPlayerWindow.xaml.cs?raw';
import ambientStageXamlRaw from '../../AmbientVisualizer/AmbientStageWindow.xaml?raw';
import ambientStageCsRaw from '../../AmbientVisualizer/AmbientStageWindow.xaml.cs?raw';
import kineticXamlRaw from '../../AmbientVisualizer/KineticLyricsWindow.xaml?raw';
import kineticCsRaw from '../../AmbientVisualizer/KineticLyricsWindow.xaml.cs?raw';
import settingsXamlRaw from '../../AmbientVisualizer/SettingsWindow.xaml?raw';
import settingsCsRaw from '../../AmbientVisualizer/SettingsWindow.xaml.cs?raw';
import audioBeatRaw from '../../AmbientVisualizer/Services/AudioBeatAnalyzer.cs?raw';
import mediaSessionRaw from '../../AmbientVisualizer/Services/MediaSessionService.cs?raw';
import colorExtractorRaw from '../../AmbientVisualizer/Services/ColorExtractor.cs?raw';
import lyricsServiceRaw from '../../AmbientVisualizer/Services/LyricsService.cs?raw';
import settingsManagerRaw from '../../AmbientVisualizer/Services/SettingsManager.cs?raw';
import trayManagerRaw from '../../AmbientVisualizer/Services/TrayManager.cs?raw';
import streamingAccountsRaw from '../../AmbientVisualizer/Services/StreamingAccountsService.cs?raw';
import readmeRaw from '../../AmbientVisualizer/README.md?raw';
import runBatRaw from '../../AmbientVisualizer/Run-AmbientRim.bat?raw';
import buildExeBatRaw from '../../AmbientVisualizer/Build-SingleExe.bat?raw';

export interface DotnetSourceFile {
  path: string;
  name: string;
  group: 'Project' | 'Windows' | 'Services' | 'Docs';
  language: 'xml' | 'csharp' | 'markdown' | 'batch';
  summary: string;
  content: string;
}

export const DOTNET_FILES: DotnetSourceFile[] = [
  {
    path: 'AmbientVisualizer/Run-AmbientRim.bat',
    name: 'Run-AmbientRim.bat',
    group: 'Project',
    language: 'batch',
    summary: 'Double-click launcher on Windows: checks .NET 8 SDK and starts Ambient Rim immediately',
    content: runBatRaw,
  },
  {
    path: 'AmbientVisualizer/Build-SingleExe.bat',
    name: 'Build-SingleExe.bat',
    group: 'Project',
    language: 'batch',
    summary: 'Double-click builder on Windows: creates a standalone AmbientVisualizer.exe in dist\\',
    content: buildExeBatRaw,
  },
  {
    path: 'AmbientVisualizer/AmbientVisualizer.csproj',
    name: 'AmbientVisualizer.csproj',
    group: 'Project',
    language: 'xml',
    summary: '.NET 8.0 Windows 10.0.19041.0 WPF + WinForms + PerMonitorV2 DPI + NAudio 2.2.1',
    content: csprojRaw,
  },
  {
    path: 'AmbientVisualizer/App.xaml',
    name: 'App.xaml',
    group: 'Project',
    language: 'xml',
    summary: 'Explicit tray shutdown lifecycle & shared OLED dark theme resources',
    content: appXamlRaw,
  },
  {
    path: 'AmbientVisualizer/App.xaml.cs',
    name: 'App.xaml.cs',
    group: 'Project',
    language: 'csharp',
    summary: '60 FPS frame-locked sync loop driving rim glow, mini-player motion, and kinetic lyrics',
    content: appCsRaw,
  },
  {
    path: 'AmbientVisualizer/OverlayWindow.xaml',
    name: 'OverlayWindow.xaml',
    group: 'Windows',
    language: 'xml',
    summary: '3-tier layered outer bloom, mid halo, and crisp inner LinearGradientBrush rim',
    content: overlayXamlRaw,
  },
  {
    path: 'AmbientVisualizer/OverlayWindow.xaml.cs',
    name: 'OverlayWindow.xaml.cs',
    group: 'Windows',
    language: 'csharp',
    summary: 'Win32 WS_EX_TRANSPARENT/LAYERED/NOACTIVATE/TOOLWINDOW click-through + DPI placement',
    content: overlayCsRaw,
  },
  {
    path: 'AmbientVisualizer/MiniPlayerWindow.xaml',
    name: 'MiniPlayerWindow.xaml',
    group: 'Windows',
    language: 'xml',
    summary: 'Draggable topmost floating mini-player card with beat-scaled album cover & offset controls',
    content: miniPlayerXamlRaw,
  },
  {
    path: 'AmbientVisualizer/MiniPlayerWindow.xaml.cs',
    name: 'MiniPlayerWindow.xaml.cs',
    group: 'Windows',
    language: 'csharp',
    summary: 'SMTC transport buttons, ±15s seek, dynamic accent colors, and beat motion scaling',
    content: miniPlayerCsRaw,
  },
  {
    path: 'AmbientVisualizer/AmbientStageWindow.xaml',
    name: 'AmbientStageWindow.xaml',
    group: 'Windows',
    language: 'xml',
    summary: 'Full-screen pure-black Lumn OLED ambient player with centered album art, radial aura & dock',
    content: ambientStageXamlRaw,
  },
  {
    path: 'AmbientVisualizer/AmbientStageWindow.xaml.cs',
    name: 'AmbientStageWindow.xaml.cs',
    group: 'Windows',
    language: 'csharp',
    summary: '60 FPS beat-breathing cover scale, radial aura sync, and playback controls',
    content: ambientStageCsRaw,
  },
  {
    path: 'AmbientVisualizer/KineticLyricsWindow.xaml',
    name: 'KineticLyricsWindow.xaml',
    group: 'Windows',
    language: 'xml',
    summary: 'Full-screen pure black OLED kinetic typography stage with live clock & scaled WrapPanel',
    content: kineticXamlRaw,
  },
  {
    path: 'AmbientVisualizer/KineticLyricsWindow.xaml.cs',
    name: 'KineticLyricsWindow.xaml.cs',
    group: 'Windows',
    language: 'csharp',
    summary: '60 FPS beat-locked scale bounce and progressive word-by-word vocal reveal',
    content: kineticCsRaw,
  },
  {
    path: 'AmbientVisualizer/SettingsWindow.xaml',
    name: 'SettingsWindow.xaml',
    group: 'Windows',
    language: 'xml',
    summary: 'Settings UI for presets, monitor target, dynamic/custom hex colors, sensitivity & offset',
    content: settingsXamlRaw,
  },
  {
    path: 'AmbientVisualizer/SettingsWindow.xaml.cs',
    name: 'SettingsWindow.xaml.cs',
    group: 'Windows',
    language: 'csharp',
    summary: 'Instant live settings propagation and WinForms multi-monitor enumeration',
    content: settingsCsRaw,
  },
  {
    path: 'AmbientVisualizer/Services/AudioBeatAnalyzer.cs',
    name: 'AudioBeatAnalyzer.cs',
    group: 'Services',
    language: 'csharp',
    summary: 'WASAPI loopback capture, 1024-pt Hamming FFT, 20-150Hz bass & rolling spectral flux onset',
    content: audioBeatRaw,
  },
  {
    path: 'AmbientVisualizer/Services/MediaSessionService.cs',
    name: 'MediaSessionService.cs',
    group: 'Services',
    language: 'csharp',
    summary: 'WinRT SMTC tracking + IAudioSessionManager2 peak fallback + title cleaner + timeline clock',
    content: mediaSessionRaw,
  },
  {
    path: 'AmbientVisualizer/Services/ColorExtractor.cs',
    name: 'ColorExtractor.cs',
    group: 'Services',
    language: 'csharp',
    summary: '48×48 downscaling, HSL muddy filtering, 36 circular hue buckets & 48° dual-hue boost',
    content: colorExtractorRaw,
  },
  {
    path: 'AmbientVisualizer/Services/LyricsService.cs',
    name: 'LyricsService.cs',
    group: 'Services',
    language: 'csharp',
    summary: 'LRCLIB /api/get + /api/search fallback, caching, cancellation & timestamp binary search',
    content: lyricsServiceRaw,
  },
  {
    path: 'AmbientVisualizer/Services/SettingsManager.cs',
    name: 'SettingsManager.cs',
    group: 'Services',
    language: 'csharp',
    summary: 'Persistent JSON settings at %AppData%\\AmbientRimVisualizer\\settings.json',
    content: settingsManagerRaw,
  },
  {
    path: 'AmbientVisualizer/Services/TrayManager.cs',
    name: 'TrayManager.cs',
    group: 'Services',
    language: 'csharp',
    summary: 'System tray NotifyIcon with Overlay, Mini-Player, Kinetic Lyrics, Settings & Exit',
    content: trayManagerRaw,
  },
  {
    path: 'AmbientVisualizer/Services/StreamingAccountsService.cs',
    name: 'StreamingAccountsService.cs',
    group: 'Services',
    language: 'csharp',
    summary: 'Spotify PKCE OAuth & Apple Music playlist sync + direct track playback trigger',
    content: streamingAccountsRaw,
  },
  {
    path: 'AmbientVisualizer/README.md',
    name: 'README.md',
    group: 'Docs',
    language: 'markdown',
    summary: 'Complete Windows 10/11 build, run, and single-file publish instructions',
    content: readmeRaw,
  },
];

export function downloadDotnetProjectZip(): void {
  const archiveBytes = buildZipArchive(
    DOTNET_FILES.map((file) => ({
      path: file.path,
      content: file.content,
    }))
  );

  const blob = new Blob([archiveBytes.buffer as ArrayBuffer], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'AmbientVisualizer-net8-wpf.zip';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
