export type MonitorTarget = 'Primary' | 'All' | 'Specific';
export type RimPreset = 'Ambient' | 'Reactive' | 'Pulse';

export interface VisualizerSettings {
  overlayEnabled: boolean;
  miniPlayerVisible: boolean;
  useDynamicAlbumColors: boolean;
  customPrimaryColor: string;
  customSecondaryColor: string;
  monitorMode: MonitorTarget;
  specificMonitorName: string;
  rimPreset: RimPreset;
  bassSensitivity: number;
  glowThickness: number;
  glowOpacity: number;
  rimCornerRadius: number;
  lyricsSyncOffsetMs: number;
  autoHideInFullscreen: boolean;
}

export const DEFAULT_SETTINGS: VisualizerSettings = {
  overlayEnabled: true,
  miniPlayerVisible: true,
  useDynamicAlbumColors: true,
  customPrimaryColor: '#F59E0B',
  customSecondaryColor: '#EA580C',
  monitorMode: 'Primary',
  specificMonitorName: 'DISPLAY1 (2560×1440)',
  rimPreset: 'Reactive',
  bassSensitivity: 1.35,
  glowThickness: 9,
  glowOpacity: 0.88,
  rimCornerRadius: 16,
  lyricsSyncOffsetMs: 0,
  autoHideInFullscreen: true,
};

const STORAGE_KEY = 'ambient_rim_visualizer_settings_v2';

export function loadSettings(): VisualizerSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<VisualizerSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: VisualizerSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota or storage restriction errors
  }
}
