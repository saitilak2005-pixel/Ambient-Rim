import { CheckCircle2, Cpu, Download, Layers, Monitor, Music, Terminal } from 'lucide-react';
import { DOTNET_FILES, downloadDotnetProjectZip } from '../data/dotnetFiles';

const SUBSYSTEMS = [
  {
    icon: Monitor,
    title: 'Click-Through Multi-Monitor Rim',
    file: 'OverlayWindow.xaml.cs',
    detail:
      'Applies Win32 WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW with Per-Monitor V2 DPI scaling and full-screen game auto-hide.',
  },
  {
    icon: Cpu,
    title: 'WASAPI Loopback & Spectral Flux Sync',
    file: 'Services/AudioBeatAnalyzer.cs',
    detail:
      'Captures 100% of system audio via NAudio WasapiLoopbackCapture, runs a 1024-pt Hamming FFT (20–150 Hz), and triggers beat-locked pulses via 16-frame adaptive spectral flux.',
  },
  {
    icon: Music,
    title: 'Universal SMTC + Audio Session Fallback',
    file: 'Services/MediaSessionService.cs',
    detail:
      'Tracks Spotify, Apple Music, browsers, and local players via WinRT SMTC, falls back to IAudioSessionManager2 peak audio meters, and cleans noisy video/remaster tags.',
  },
  {
    icon: Layers,
    title: 'Dual-Hue Extraction & Kinetic Lyrics',
    file: 'ColorExtractor.cs · KineticLyricsWindow.xaml.cs',
    detail:
      'Extracts 48×48 HSL dual hues (≥48° separation) and synchronizes LRCLIB lyrics with ±2000 ms latency offset and 60 FPS word-by-word typography motion.',
  },
];

export function BuildGuideView() {
  return (
    <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Windows 10/11 Build &amp; Deployment Guide
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
            Compiles directly on Windows with the .NET 8.0 SDK (`net8.0-windows10.0.19041.0`) and
            NAudio 2.2.1 — zero placeholders, zero external native DLLs required.
          </p>
        </div>

        <button
          type="button"
          onClick={downloadDotnetProjectZip}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-amber-400"
        >
          <Download className="h-4 w-4" />
          Download All {DOTNET_FILES.length} Files (.zip)
        </button>
      </div>

      {/* Quick Launch & Build Commands */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-zinc-950 p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-amber-400">
            <Terminal className="h-4 w-4" />
            <span>1. Easiest: Double-Click Launcher (Windows)</span>
          </div>
          <p className="mb-3 text-xs leading-relaxed text-zinc-400">
            Unzip <span className="font-mono text-zinc-200">AmbientVisualizer-net8-wpf.zip</span>, open the{' '}
            <span className="font-mono text-zinc-200">AmbientVisualizer</span> folder, and double-click{' '}
            <span className="font-mono text-amber-300">Run-AmbientRim.bat</span> (it checks for the .NET 8 SDK
            automatically and launches the app). Or run in PowerShell:
          </p>
          <pre className="overflow-x-auto rounded-xl bg-black p-3.5 font-mono text-xs leading-relaxed text-zinc-200">
{`cd AmbientVisualizer
dotnet run -c Release`}
          </pre>
        </div>

        <div className="rounded-2xl border border-white/10 bg-zinc-950 p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-amber-400">
            <CheckCircle2 className="h-4 w-4" />
            <span>2. Create Standalone .exe</span>
          </div>
          <p className="mb-3 text-xs leading-relaxed text-zinc-400">
            Double-click <span className="font-mono text-amber-300">Build-SingleExe.bat</span> to compile a
            standalone <span className="font-mono text-zinc-200">AmbientVisualizer.exe</span> inside{' '}
            <span className="font-mono text-zinc-200">dist\</span>, or run in PowerShell:
          </p>
          <pre className="overflow-x-auto rounded-xl bg-black p-3.5 font-mono text-xs leading-relaxed text-zinc-200">
{`dotnet publish -c Release -r win-x64 ^
  --self-contained false ^
  -p:PublishSingleFile=true -o dist`}
          </pre>
        </div>
      </div>

      {/* Architecture Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {SUBSYSTEMS.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="rounded-2xl border border-white/10 bg-zinc-950 p-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/12 text-amber-400">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-semibold text-zinc-100">{item.title}</h2>
                  <p className="font-mono text-[11px] text-zinc-500">{item.file}</p>
                </div>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-zinc-400">{item.detail}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
