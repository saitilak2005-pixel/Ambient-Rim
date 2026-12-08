import { Monitor, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { DEFAULT_SETTINGS, MonitorTarget, RimPreset, VisualizerSettings } from '../engine/settingsStore';
import { ColorWheelPicker } from './ColorWheelPicker';

interface FloatingSettingsPopoverProps {
  settings: VisualizerSettings;
  onUpdate: (patch: Partial<VisualizerSettings>) => void;
  onClose: () => void;
  activePrimary: string;
  activeSecondary: string;
}

const PRESETS: RimPreset[] = ['Ambient', 'Reactive', 'Pulse'];
const MONITORS: { value: MonitorTarget; label: string }[] = [
  { value: 'Primary', label: 'Primary' },
  { value: 'All', label: 'All Displays' },
  { value: 'Specific', label: 'Display 2' },
];

export function FloatingSettingsPopover({
  settings,
  onUpdate,
  onClose,
  activePrimary,
  activeSecondary,
}: FloatingSettingsPopoverProps) {
  return (
    <aside
      aria-label="Ambient Rim Settings"
      className="z-30 flex max-h-[calc(100%-24px)] w-[292px] flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-950/85 text-zinc-100 shadow-[0_24px_70px_rgba(0,0,0,0.85)] backdrop-blur-2xl"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-300" />
          <span className="font-display text-xs font-semibold tracking-wide text-zinc-100">
            Rim &amp; Sync Controls
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="rounded-lg p-1 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
        {/* Preset Selector matching reference video */}
        <div>
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-zinc-400">
            <span>Glow Mode</span>
            <span className="text-zinc-300">{settings.rimPreset}</span>
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/[0.06] p-1">
            {PRESETS.map((preset) => {
              const active = settings.rimPreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onUpdate({ rimPreset: preset })}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all ${
                    active
                      ? 'bg-white text-black shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        {/* Color Source Toggle + Circular HSL Wheel */}
        <div className="space-y-2.5 border-t border-white/10 pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-400">Rim Color Source</span>
            <div className="flex rounded-lg bg-white/[0.06] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onUpdate({ useDynamicAlbumColors: true })}
                className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                  settings.useDynamicAlbumColors
                    ? 'bg-white/18 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Album Art
              </button>
              <button
                type="button"
                onClick={() => onUpdate({ useDynamicAlbumColors: false })}
                className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                  !settings.useDynamicAlbumColors
                    ? 'bg-white/18 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Custom
              </button>
            </div>
          </div>

          {settings.useDynamicAlbumColors ? (
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
              <span className="text-[11px] text-zinc-300">Extracted Dual Hues</span>
              <div className="flex items-center gap-1.5">
                <span
                  className="h-4 w-4 rounded-full border border-white/25"
                  style={{ backgroundColor: activePrimary }}
                  title={activePrimary}
                />
                <span
                  className="h-4 w-4 rounded-full border border-white/25"
                  style={{ backgroundColor: activeSecondary }}
                  title={activeSecondary}
                />
              </div>
            </div>
          ) : (
            <ColorWheelPicker
              primaryColor={settings.customPrimaryColor}
              secondaryColor={settings.customSecondaryColor}
              onChange={(primary, secondary) =>
                onUpdate({ customPrimaryColor: primary, customSecondaryColor: secondary })
              }
            />
          )}
        </div>

        {/* Sliders */}
        <div className="space-y-3 border-t border-white/10 pt-3">
          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Bass Sensitivity</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {settings.bassSensitivity.toFixed(2)}×
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.6}
              step={0.05}
              value={settings.bassSensitivity}
              onChange={(e) => onUpdate({ bassSensitivity: parseFloat(e.target.value) })}
              className="lumn-slider w-full"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Glow Spread</span>
              <span className="font-mono tabular-nums text-zinc-200">{settings.glowThickness} px</span>
            </div>
            <input
              type="range"
              min={3}
              max={20}
              step={1}
              value={settings.glowThickness}
              onChange={(e) => onUpdate({ glowThickness: parseInt(e.target.value, 10) })}
              className="lumn-slider w-full"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Intensity</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {Math.round(settings.glowOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.15}
              max={1.0}
              step={0.01}
              value={settings.glowOpacity}
              onChange={(e) => onUpdate({ glowOpacity: parseFloat(e.target.value) })}
              className="lumn-slider w-full"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Corner Radius</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {settings.rimCornerRadius} px
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={32}
              step={1}
              value={settings.rimCornerRadius}
              onChange={(e) => onUpdate({ rimCornerRadius: parseInt(e.target.value, 10) })}
              className="lumn-slider w-full"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="text-zinc-400">Lyrics Latency Offset</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {settings.lyricsSyncOffsetMs >= 0
                  ? `+${settings.lyricsSyncOffsetMs}`
                  : settings.lyricsSyncOffsetMs}{' '}
                ms
              </span>
            </div>
            <input
              type="range"
              min={-2000}
              max={2000}
              step={50}
              value={settings.lyricsSyncOffsetMs}
              onChange={(e) => onUpdate({ lyricsSyncOffsetMs: parseInt(e.target.value, 10) })}
              className="lumn-slider w-full"
            />
          </div>
        </div>

        {/* Display & Behavior */}
        <div className="space-y-2.5 border-t border-white/10 pt-3">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
            <Monitor className="h-3 w-3" />
            <span>Target Monitor</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {MONITORS.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => onUpdate({ monitorMode: m.value })}
                className={`rounded-lg border py-1 text-[10.5px] font-medium transition-colors ${
                  settings.monitorMode === m.value
                    ? 'border-white/30 bg-white/15 text-white'
                    : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <label className="flex cursor-pointer items-center justify-between pt-1 text-[11px] text-zinc-300">
            <span>Auto-hide in full-screen games</span>
            <input
              type="checkbox"
              checked={settings.autoHideInFullscreen}
              onChange={(e) => onUpdate({ autoHideInFullscreen: e.target.checked })}
              className="h-3.5 w-3.5 accent-amber-500"
            />
          </label>
        </div>
      </div>

      {/* Footer with constrained path + Reset */}
      <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-black/40 px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-[10px] text-zinc-500" title="%AppData%\AmbientRimVisualizer\settings.json">
            %AppData%\AmbientRimVisualizer\settings.json
          </p>
        </div>
        <button
          type="button"
          onClick={() => onUpdate({ ...DEFAULT_SETTINGS })}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2 py-1 text-[10.5px] font-medium text-zinc-300 transition-colors hover:bg-white/14 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>
    </aside>
  );
}
