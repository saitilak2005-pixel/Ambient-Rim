import { RefObject } from 'react';
import { Activity, Disc3, Layers } from 'lucide-react';
import { DemoTrack } from '../data/demoTracks';
import { cleanTrackTitle } from '../engine/dsp';
import { MiniPlayerCard } from './MiniPlayerCard';

interface DesktopSimulatorStageProps {
  tracks: DemoTrack[];
  activeTrackIndex: number;
  onSelectTrack: (idx: number) => void;
  cleanedTitle: string;
  artist: string;
  sourceLabel: string;
  coverUrl: string;
  primaryColor: string;
  secondaryColor: string;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
  activeLyric: string;
  syncOffsetMs: number;
  fftCanvasRef: RefObject<HTMLCanvasElement | null>;
  bassMeterRef: RefObject<HTMLDivElement | null>;
  pulseMeterRef: RefObject<HTMLDivElement | null>;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeekRelative: (deltaSec: number) => void;
  onAdjustOffset: (deltaMs: number) => void;
  onOpenSettings: () => void;
}

export function DesktopSimulatorStage({
  tracks,
  activeTrackIndex,
  onSelectTrack,
  cleanedTitle,
  artist,
  sourceLabel,
  coverUrl,
  primaryColor,
  secondaryColor,
  isPlaying,
  positionSec,
  durationSec,
  activeLyric,
  syncOffsetMs,
  fftCanvasRef,
  bassMeterRef,
  pulseMeterRef,
  onTogglePlay,
  onPrev,
  onNext,
  onSeekRelative,
  onAdjustOffset,
  onOpenSettings,
}: DesktopSimulatorStageProps) {
  return (
    <div className="relative z-10 flex h-full w-full flex-col justify-between overflow-y-auto px-6 pb-24 pt-6 sm:px-10">
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Live WASAPI 1024-pt FFT & Spectral Flux Analyzer */}
        <div className="flex flex-col gap-4 lg:col-span-7">
          <div className="rounded-2xl border border-white/12 bg-zinc-950/85 p-5 backdrop-blur-xl">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4" style={{ color: primaryColor }} />
                <h2 className="font-display text-sm font-semibold text-zinc-100">
                  WASAPI Loopback · 1024-pt Hamming FFT
                </h2>
              </div>
              <span className="font-mono text-[11px] text-zinc-400">20–150 Hz Bass + Flux Onset</span>
            </div>

            <canvas
              ref={fftCanvasRef}
              width={560}
              height={160}
              className="h-40 w-full rounded-xl border border-white/8 bg-black/80"
            />

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/8 bg-white/[0.03] p-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Smoothed Bass Envelope</span>
                  <span className="font-mono text-zinc-300">20–150 Hz</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    ref={bassMeterRef}
                    className="h-full origin-left rounded-full will-change-transform"
                    style={{
                      transform: 'scaleX(0.2)',
                      background: `linear-gradient(90deg, ${primaryColor}, ${secondaryColor})`,
                    }}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-white/8 bg-white/[0.03] p-3">
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span className="truncate">Beat Onset Flux</span>
                  <span className="shrink-0 font-mono text-zinc-300">Adaptive</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    ref={pulseMeterRef}
                    className="h-full origin-left rounded-full will-change-transform"
                    style={{
                      transform: 'scaleX(0.1)',
                      backgroundColor: primaryColor,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Universal Audio Source Switcher (SMTC + Legacy WASAPI Fallback) */}
          <div className="rounded-2xl border border-white/12 bg-zinc-950/85 p-4 backdrop-blur-xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-zinc-400" />
                <span className="font-display text-xs font-semibold text-zinc-200">
                  Simulated Windows Media Sources
                </span>
              </div>
              <span className="text-[11px] text-zinc-500">SMTC + IAudioSessionManager2</span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {tracks.map((track, idx) => {
                const isSelected = idx === activeTrackIndex;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => onSelectTrack(idx)}
                    className={`flex items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                      isSelected
                        ? 'border-white/25 bg-white/10'
                        : 'border-white/8 bg-white/[0.03] hover:bg-white/[0.07]'
                    }`}
                  >
                    <img
                      src={track.coverUrl}
                      alt={cleanTrackTitle(track.rawTitle)}
                      className="h-10 w-10 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-zinc-100">
                        {cleanTrackTitle(track.rawTitle)}
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {track.sourceApp} · {track.sourceProtocol}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Draggable Floating Windows Mini-Player Card */}
        <div className="flex flex-col items-center justify-center gap-3 lg:col-span-5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
            <Disc3 className="h-3.5 w-3.5" />
            <span>Draggable Topmost Mini-Player Preview</span>
          </div>
          <MiniPlayerCard
            cleanedTitle={cleanedTitle}
            artist={artist}
            sourceLabel={sourceLabel}
            coverUrl={coverUrl}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
            isPlaying={isPlaying}
            positionSec={positionSec}
            durationSec={durationSec}
            activeLyric={activeLyric}
            syncOffsetMs={syncOffsetMs}
            onTogglePlay={onTogglePlay}
            onPrev={onPrev}
            onNext={onNext}
            onSeekRelative={onSeekRelative}
            onAdjustOffset={onAdjustOffset}
            onOpenSettings={onOpenSettings}
          />
        </div>
      </div>
    </div>
  );
}
