import { useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { formatTimeMMSS } from '../engine/dsp';

interface MiniPlayerCardProps {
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
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeekRelative: (deltaSec: number) => void;
  onAdjustOffset: (deltaMs: number) => void;
  onOpenSettings: () => void;
}

export function MiniPlayerCard({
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
  onTogglePlay,
  onPrev,
  onNext,
  onSeekRelative,
  onAdjustOffset,
  onOpenSettings,
}: MiniPlayerCardProps) {
  const [offsetPos, setOffsetPos] = useState({ x: 0, y: 0 });
  const dragStartRef = useRef<{ mx: number; my: number; ox: number; oy: number } | null>(null);

  const progressPct = durationSec > 0 ? Math.min(100, Math.max(0, (positionSec / durationSec) * 100)) : 0;

  return (
    <div
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        dragStartRef.current = {
          mx: e.clientX,
          my: e.clientY,
          ox: offsetPos.x,
          oy: offsetPos.y,
        };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!dragStartRef.current) return;
        setOffsetPos({
          x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.mx),
          y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.my),
        });
      }}
      onPointerUp={() => {
        dragStartRef.current = null;
      }}
      className="w-full max-w-[360px] cursor-grab select-none rounded-2xl border bg-zinc-950/90 p-4 shadow-[0_24px_60px_rgba(0,0,0,0.85)] backdrop-blur-xl active:cursor-grabbing"
      style={{
        transform: `translate3d(${offsetPos.x}px, ${offsetPos.y}px, 0)`,
        borderColor: `${primaryColor}55`,
      }}
    >
      {/* Top Row */}
      <div className="flex items-center gap-3">
        <img
          src={coverUrl}
          alt={cleanedTitle}
          className="h-14 w-14 shrink-0 rounded-xl object-cover ring-1 ring-white/15"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-semibold text-zinc-100">{cleanedTitle}</p>
          <p className="truncate text-xs text-zinc-400">{artist}</p>
          <p className="mt-0.5 truncate text-[11px] font-medium" style={{ color: primaryColor }}>
            {sourceLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Mini-player settings"
          className="rounded-lg bg-white/[0.07] p-1.5 text-zinc-300 transition-colors hover:bg-white/15 hover:text-white"
        >
          <Settings2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Synced Lyric Readout */}
      <div className="mt-3 rounded-xl bg-white/[0.05] px-3 py-2 text-center text-xs font-medium text-zinc-200">
        {activeLyric || 'Instrumental / synced with LRCLIB'}
      </div>

      {/* Progress Bar */}
      <div className="mt-3 flex items-center gap-2 text-[10.5px] font-mono tabular-nums text-zinc-400">
        <span>{formatTimeMMSS(positionSec)}</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/12">
          <div
            className="h-full rounded-full"
            style={{
              width: `${progressPct}%`,
              background: `linear-gradient(90deg, ${primaryColor}, ${secondaryColor})`,
            }}
          />
        </div>
        <span>{formatTimeMMSS(durationSec)}</span>
      </div>

      {/* Transport & Sync Offset */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous track"
            className="rounded-lg bg-white/[0.07] p-1.5 text-zinc-200 hover:bg-white/15"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSeekRelative(-15)}
            aria-label="Seek back 15 seconds"
            className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.07] px-1.5 py-1.5 text-[10px] font-mono text-zinc-300 hover:bg-white/15"
          >
            <RotateCcw className="h-3 w-3" />
            15
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="rounded-lg p-2 text-black transition-transform hover:scale-105"
            style={{ backgroundColor: primaryColor }}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
          </button>
          <button
            type="button"
            onClick={() => onSeekRelative(15)}
            aria-label="Seek forward 15 seconds"
            className="inline-flex items-center gap-0.5 rounded-lg bg-white/[0.07] px-1.5 py-1.5 text-[10px] font-mono text-zinc-300 hover:bg-white/15"
          >
            15
            <RotateCw className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="rounded-lg bg-white/[0.07] p-1.5 text-zinc-200 hover:bg-white/15"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 text-[10.5px] font-mono tabular-nums text-zinc-400">
          <button
            type="button"
            onClick={() => onAdjustOffset(-100)}
            className="h-6 w-6 rounded-md bg-white/[0.07] text-zinc-200 hover:bg-white/15"
          >
            −
          </button>
          <span className="min-w-[48px] text-center">
            {syncOffsetMs >= 0 ? `+${syncOffsetMs}` : syncOffsetMs}ms
          </span>
          <button
            type="button"
            onClick={() => onAdjustOffset(100)}
            className="h-6 w-6 rounded-md bg-white/[0.07] text-zinc-200 hover:bg-white/15"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}
