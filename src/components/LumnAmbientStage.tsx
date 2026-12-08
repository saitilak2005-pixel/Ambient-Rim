import { RefObject } from 'react';
import {
  Activity,
  Gamepad2,
  Library,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DemoTrack } from '../data/demoTracks';
import { formatTimeMMSS, LyricLine } from '../engine/dsp';
import {
  ProviderAuthStatus,
  UnifiedPlaylist,
  UnifiedTrack,
} from '../engine/musicServices';
import { VisualizerSettings } from '../engine/settingsStore';
import { AmbientRimHandle, AmbientRimOverlay } from './AmbientRimOverlay';
import { DesktopSimulatorStage } from './DesktopSimulatorStage';
import { FloatingSettingsPopover } from './FloatingSettingsPopover';
import { KineticLyricsHandle, KineticLyricsStage } from './KineticLyricsStage';
import { LibraryAccountsDrawer } from './LibraryAccountsDrawer';

export type StageMode = 'album' | 'lyrics' | 'desktop';

interface LumnAmbientStageProps {
  stageMode: StageMode;
  onChangeStageMode: (mode: StageMode) => void;
  expandedArt: boolean;
  onToggleExpandedArt: () => void;
  libraryOpen: boolean;
  onToggleLibraryOpen: () => void;
  settingsOpen: boolean;
  onToggleSettingsOpen: () => void;
  fullscreenGameActive: boolean;
  onToggleFullscreenGame: () => void;
  settings: VisualizerSettings;
  onUpdateSettings: (patch: Partial<VisualizerSettings>) => void;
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
  isMuted: boolean;
  positionSec: number;
  durationSec: number;
  lyrics: LyricLine[];
  activeLyric: string;
  bpm: number;
  isExternalOrCustomAudio: boolean;
  // Connected Library & Accounts props
  authStatus: ProviderAuthStatus;
  appleConnected: boolean;
  connectingProvider: 'spotify' | 'apple-music' | null;
  autoPickupEnabled: boolean;
  onToggleAutoPickup: (enabled: boolean) => void;
  playlists: UnifiedPlaylist[];
  selectedPlaylistId: string | null;
  playlistTracks: UnifiedTrack[];
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  searchResults: UnifiedTrack[];
  searchingTracks: boolean;
  loadingTracks: boolean;
  syncingPlaylists: boolean;
  activeTrackId: string;
  libraryStatusMessage: string | null;
  onConnectSpotify: () => void;
  onDisconnectSpotify: () => void;
  onConnectAppleMusic: () => void;
  onDisconnectAppleMusic: () => void;
  onSyncAllPlaylists: () => void;
  onSelectPlaylist: (playlist: UnifiedPlaylist) => void;
  onPlayUnifiedTrack: (track: UnifiedTrack, playlist: UnifiedPlaylist | null) => void;
  // Imperative motion refs
  rimRef: RefObject<AmbientRimHandle | null>;
  albumMotionRef: RefObject<HTMLDivElement | null>;
  albumHaloRef: RefObject<HTMLDivElement | null>;
  kineticLyricsRef: RefObject<KineticLyricsHandle | null>;
  fftCanvasRef: RefObject<HTMLCanvasElement | null>;
  bassMeterRef: RefObject<HTMLDivElement | null>;
  pulseMeterRef: RefObject<HTMLDivElement | null>;
  onTogglePlay: () => void;
  onToggleMute: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeekTo: (sec: number) => void;
  onSeekRelative: (deltaSec: number) => void;
  onUploadAudio: (file: File) => void;
}

export function LumnAmbientStage({
  stageMode,
  onChangeStageMode,
  expandedArt,
  onToggleExpandedArt,
  libraryOpen,
  onToggleLibraryOpen,
  settingsOpen,
  onToggleSettingsOpen,
  fullscreenGameActive,
  onToggleFullscreenGame,
  settings,
  onUpdateSettings,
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
  isMuted,
  positionSec,
  durationSec,
  lyrics,
  activeLyric,
  bpm,
  isExternalOrCustomAudio,
  authStatus,
  appleConnected,
  connectingProvider,
  autoPickupEnabled,
  onToggleAutoPickup,
  playlists,
  selectedPlaylistId,
  playlistTracks,
  searchQuery,
  onSearchQueryChange,
  searchResults,
  searchingTracks,
  loadingTracks,
  syncingPlaylists,
  activeTrackId,
  libraryStatusMessage,
  onConnectSpotify,
  onDisconnectSpotify,
  onConnectAppleMusic,
  onDisconnectAppleMusic,
  onSyncAllPlaylists,
  onSelectPlaylist,
  onPlayUnifiedTrack,
  rimRef,
  albumMotionRef,
  albumHaloRef,
  kineticLyricsRef,
  fftCanvasRef,
  bassMeterRef,
  pulseMeterRef,
  onTogglePlay,
  onToggleMute,
  onPrev,
  onNext,
  onSeekTo,
  onSeekRelative,
  onUploadAudio,
}: LumnAmbientStageProps) {
  const rimVisible = settings.overlayEnabled && !(fullscreenGameActive && settings.autoHideInFullscreen);
  const progressPct = durationSec > 0 ? Math.min(100, Math.max(0, (positionSec / durationSec) * 100)) : 0;

  return (
    <section
      aria-label="Ambient Rim Live Stage"
      className="relative flex h-[calc(100dvh-97px)] min-h-[540px] w-full flex-col overflow-hidden bg-black md:h-[calc(100dvh-57px)]"
    >
      {/* Screen-edge click-through neon rim glow overlay */}
      <AmbientRimOverlay
        ref={rimRef}
        primary={primaryColor}
        secondary={secondaryColor}
        cornerRadius={settings.rimCornerRadius}
        visible={rimVisible}
      />

      {/* Exclusive Full-Screen Game Auto-Hide Notice */}
      {fullscreenGameActive && settings.autoHideInFullscreen && (
        <div className="pointer-events-none absolute left-1/2 top-5 z-30 -translate-x-1/2 rounded-xl border border-white/15 bg-zinc-950/90 px-4 py-2 text-xs text-zinc-300 backdrop-blur-md">
          Full-screen game detected — click-through rim overlay paused automatically
        </div>
      )}

      {/* Main Canvas Switcher */}
      <div className="relative flex-1 overflow-hidden">
        {stageMode === 'album' && (
          <div className="relative flex h-full w-full flex-col items-center justify-center px-6 pb-20 pt-6">
            {/* Beat-reactive ambient back-glow melting behind the cover */}
            <div
              ref={albumHaloRef}
              aria-hidden="true"
              className="pointer-events-none absolute h-[380px] w-[380px] rounded-full will-change-transform sm:h-[460px] sm:w-[460px]"
              style={{
                background: `radial-gradient(circle, ${primaryColor}48 0%, ${secondaryColor}1e 45%, transparent 72%)`,
                opacity: 0.35,
              }}
            />

            {/* Centered Album Cover: toggles between compact rounded cover & expanded dark-vignette art */}
            <div
              ref={albumMotionRef}
              onClick={onToggleExpandedArt}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleExpandedArt();
                }
              }}
              title={expandedArt ? 'Switch to compact cover' : 'Expand artwork with OLED vignette'}
              className={`relative z-10 cursor-pointer overflow-hidden transition-all duration-500 will-change-transform ${
                expandedArt
                  ? 'h-[280px] w-[280px] rounded-3xl sm:h-[340px] sm:w-[340px]'
                  : 'h-[210px] w-[210px] rounded-2xl shadow-[0_24px_65px_rgba(0,0,0,0.85)] ring-1 ring-white/12 sm:h-[244px] sm:w-[244px]'
              }`}
            >
              <img
                src={coverUrl}
                alt={cleanedTitle}
                className="h-full w-full object-cover"
              />
              {expandedArt && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'radial-gradient(circle at 50% 42%, transparent 34%, rgba(0,0,0,0.72) 76%, #000000 100%)',
                  }}
                />
              )}
            </div>

            {/* Minimal Centered Track Title, Artist, Synced Lyric Preview & Transport */}
            <div className="relative z-10 mt-6 flex w-full max-w-sm flex-col items-center text-center">
              <h1 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
                {cleanedTitle}
              </h1>
              <p className="mt-0.5 text-xs font-medium text-zinc-400">
                {artist}
                <span className="mx-1.5 text-zinc-600">·</span>
                <span style={{ color: primaryColor }}>{sourceLabel}</span>
                {!isExternalOrCustomAudio && (
                  <>
                    <span className="mx-1.5 text-zinc-600">·</span>
                    <span className="font-mono tabular-nums text-zinc-500">{bpm} BPM</span>
                  </>
                )}
              </p>

              {/* Live single-line lyric teaser synced to song */}
              <p className="mt-2.5 min-h-[18px] max-w-xs truncate text-xs font-medium text-zinc-300/90">
                {activeLyric || 'Album-matched edge glow locked to beat'}
              </p>

              {/* Scrubber */}
              <div className="mt-4 flex w-full items-center gap-2.5 text-[11px] font-mono tabular-nums text-zinc-500">
                <span>{formatTimeMMSS(positionSec)}</span>
                <button
                  type="button"
                  aria-label="Seek track timeline"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                    onSeekTo(ratio * durationSec);
                  }}
                  className="group relative h-4 flex-1 cursor-pointer py-1.5"
                >
                  <div className="h-1 w-full overflow-hidden rounded-full bg-white/14">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${progressPct}%`,
                        background: `linear-gradient(90deg, ${primaryColor}, ${secondaryColor})`,
                      }}
                    />
                  </div>
                </button>
                <span>{formatTimeMMSS(durationSec)}</span>
              </div>

              {/* Minimal Transport Controls */}
              <div className="mt-2.5 flex items-center gap-4">
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label="Previous track"
                  className="rounded-full p-2 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <SkipBack className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-black shadow-lg transition-transform hover:scale-105 active:scale-95"
                  style={{
                    backgroundColor: primaryColor,
                    boxShadow: `0 0 24px ${primaryColor}55`,
                  }}
                >
                  {isPlaying ? (
                    <Pause className="h-4.5 w-4.5 fill-current" />
                  ) : (
                    <Play className="ml-0.5 h-4.5 w-4.5 fill-current" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next track"
                  className="rounded-full p-2 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              {/* Kinetic Lyrics + Connected Playlists Quick Actions */}
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onChangeStageMode('lyrics')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/12 hover:text-white"
                >
                  <Sparkles className="h-3.5 w-3.5" style={{ color: primaryColor }} />
                  <span>Kinetic Lyrics</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleLibraryOpen}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/12 hover:text-white"
                >
                  <Library className="h-3.5 w-3.5 text-zinc-300" />
                  <span>Playlists</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {stageMode === 'lyrics' && (
          <KineticLyricsStage
            ref={kineticLyricsRef}
            lyrics={lyrics}
            positionSec={positionSec}
            durationSec={durationSec}
            syncOffsetMs={settings.lyricsSyncOffsetMs}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
            trackTitle={cleanedTitle}
            artist={artist}
            isPlaying={isPlaying}
          />
        )}

        {stageMode === 'desktop' && (
          <DesktopSimulatorStage
            tracks={tracks}
            activeTrackIndex={activeTrackIndex}
            onSelectTrack={onSelectTrack}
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
            syncOffsetMs={settings.lyricsSyncOffsetMs}
            fftCanvasRef={fftCanvasRef}
            bassMeterRef={bassMeterRef}
            pulseMeterRef={pulseMeterRef}
            onTogglePlay={onTogglePlay}
            onPrev={onPrev}
            onNext={onNext}
            onSeekRelative={onSeekRelative}
            onAdjustOffset={(deltaMs) =>
              onUpdateSettings({
                lyricsSyncOffsetMs: Math.max(-2000, Math.min(2000, settings.lyricsSyncOffsetMs + deltaMs)),
              })
            }
            onOpenSettings={() => {
              if (!settingsOpen) onToggleSettingsOpen();
            }}
          />
        )}
      </div>

      {/* Left-Side Connected Accounts & Synced Playlists Drawer */}
      {libraryOpen && (
        <div className="absolute bottom-20 left-4 top-4 z-30 flex items-start justify-start sm:left-6">
          <LibraryAccountsDrawer
            authStatus={authStatus}
            appleConnected={appleConnected}
            connectingProvider={connectingProvider}
            autoPickupEnabled={autoPickupEnabled}
            onToggleAutoPickup={onToggleAutoPickup}
            playlists={playlists}
            selectedPlaylistId={selectedPlaylistId}
            playlistTracks={playlistTracks}
            loadingTracks={loadingTracks}
            syncingPlaylists={syncingPlaylists}
            searchQuery={searchQuery}
            onSearchQueryChange={onSearchQueryChange}
            searchResults={searchResults}
            searchingTracks={searchingTracks}
            activeTrackId={activeTrackId}
            activePrimaryColor={primaryColor}
            statusMessage={libraryStatusMessage}
            onConnectSpotify={onConnectSpotify}
            onDisconnectSpotify={onDisconnectSpotify}
            onConnectAppleMusic={onConnectAppleMusic}
            onDisconnectAppleMusic={onDisconnectAppleMusic}
            onSyncAllPlaylists={onSyncAllPlaylists}
            onSelectPlaylist={onSelectPlaylist}
            onPlayTrack={onPlayUnifiedTrack}
            onClose={onToggleLibraryOpen}
          />
        </div>
      )}

      {/* Right-Side Translucent Frosted-Glass Settings Popover */}
      {settingsOpen && (
        <div className="absolute bottom-20 right-4 top-4 z-30 flex items-start justify-end sm:right-6">
          <FloatingSettingsPopover
            settings={settings}
            onUpdate={onUpdateSettings}
            onClose={onToggleSettingsOpen}
            activePrimary={primaryColor}
            activeSecondary={secondaryColor}
          />
        </div>
      )}

      {/* Floating Glassmorphic Bottom Dock */}
      <div className="pointer-events-none absolute inset-x-0 bottom-5 z-30 flex justify-center px-3">
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-white/14 bg-zinc-950/80 p-1.5 shadow-[0_16px_45px_rgba(0,0,0,0.85)] backdrop-blur-xl">
          <button
            type="button"
            onClick={onToggleLibraryOpen}
            title="Spotify & Apple Music Library"
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors ${
              libraryOpen
                ? 'bg-white text-black font-semibold'
                : 'text-zinc-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Library className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Library</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (stageMode !== 'album') onChangeStageMode('album');
              else onToggleExpandedArt();
            }}
            title={stageMode !== 'album' ? 'Album Stage' : expandedArt ? 'Compact Cover' : 'Expand Art'}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors ${
              stageMode === 'album'
                ? 'bg-white/14 text-white'
                : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {stageMode === 'album' && expandedArt ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : stageMode === 'album' ? (
              <Maximize2 className="h-3.5 w-3.5" />
            ) : (
              <Music className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {stageMode !== 'album' ? 'Cover' : expandedArt ? 'Compact' : 'Expand'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChangeStageMode(stageMode === 'lyrics' ? 'album' : 'lyrics')}
            title="Kinetic Lyrics Stage"
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors ${
              stageMode === 'lyrics'
                ? 'bg-white/14 text-white'
                : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Lyrics</span>
          </button>

          <button
            type="button"
            onClick={onToggleSettingsOpen}
            title="Ambient Rim Settings"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              settingsOpen
                ? 'bg-white text-black'
                : 'bg-white/10 text-zinc-100 hover:bg-white/18'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Settings</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeStageMode(stageMode === 'desktop' ? 'album' : 'desktop')}
            title="Windows Desktop & Live FFT"
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors ${
              stageMode === 'desktop'
                ? 'bg-white/14 text-white'
                : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">FFT</span>
          </button>

          <div className="mx-0.5 h-4 w-px bg-white/12" />

          <label
            title="Upload local MP3 / WAV audio to test live FFT beat sync"
            className="inline-flex cursor-pointer items-center gap-1 rounded-full p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Upload className="h-3.5 w-3.5" />
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadAudio(file);
                e.target.value = '';
              }}
            />
          </label>

          <button
            type="button"
            onClick={onToggleMute}
            title={isMuted ? 'Unmute audio' : 'Mute audio'}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            className={`rounded-full p-1.5 transition-colors ${
              isMuted
                ? 'bg-rose-500/20 text-rose-300'
                : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onToggleFullscreenGame}
            title="Simulate exclusive full-screen game auto-hide"
            aria-label="Simulate full-screen game auto-hide"
            className={`rounded-full p-1.5 transition-colors ${
              fullscreenGameActive
                ? 'bg-amber-500/25 text-amber-300'
                : 'text-zinc-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}
