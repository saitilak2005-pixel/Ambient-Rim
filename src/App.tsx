import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Download, Sparkles, Terminal } from 'lucide-react';
import { DEMO_TRACKS } from './data/demoTracks';
import { downloadDotnetProjectZip } from './data/dotnetFiles';
import { SyncedAudioEngine } from './engine/audioSynth';
import {
  cleanTrackTitle,
  extractVibrantPairFromRgba,
  getActiveLyricIndex,
  LyricLine,
  VibrantColorPair,
} from './engine/dsp';
import {
  AppleMusicKitInstance,
  buildSafeCoverUrl,
  connectAppleMusicAccount,
  disconnectAppleMusic,
  disconnectSpotify,
  fetchAppleMusicPlaylists,
  fetchAppleMusicPlaylistTracks,
  fetchProviderAuthStatus,
  fetchSpotifyPlaylists,
  fetchSpotifyPlaylistTracks,
  fetchSyncedLyricsFromLrclib,
  initSpotifyWebPlayer,
  playSpotifyTrackOnDevice,
  pollSpotifyCurrentlyPlaying,
  ProviderAuthStatus,
  searchConnectedAccounts,
  sendSpotifyControl,
  SpotifyPlayerInstance,
  startSpotifyPopupOAuth,
  UnifiedPlaylist,
  UnifiedTrack,
} from './engine/musicServices';
import { loadSettings, saveSettings, VisualizerSettings } from './engine/settingsStore';
import { AmbientRimHandle } from './components/AmbientRimOverlay';
import { BuildGuideView } from './components/BuildGuideView';
import { KineticLyricsHandle } from './components/KineticLyricsStage';
import { LumnAmbientStage, StageMode } from './components/LumnAmbientStage';
import { SourceCodeStudio } from './components/SourceCodeStudio';

type TopTab = 'stage' | 'source' | 'guide';

const BUILTIN_STUDIO_PLAYLIST: UnifiedPlaylist = {
  id: 'ambient-studio-essentials',
  provider: 'studio',
  name: 'Ambient Rim Studio Mix',
  uri: 'studio:playlist:ambient-essentials',
  trackCount: DEMO_TRACKS.length,
  owner: 'Built-In',
  coverUrl: DEMO_TRACKS[0].coverUrl,
};

const BUILTIN_STUDIO_TRACKS: UnifiedTrack[] = DEMO_TRACKS.map((t) => ({
  id: t.id,
  provider: 'studio',
  uri: `studio:track:${t.id}`,
  title: cleanTrackTitle(t.rawTitle),
  artist: t.artist,
  album: t.album,
  durationSec: t.synth.durationSec,
  coverUrl: t.coverUrl,
  previewUrl: null,
}));

export default function App() {
  const [activeTab, setActiveTab] = useState<TopTab>('stage');
  const [stageMode, setStageMode] = useState<StageMode>('album');
  const [expandedArt, setExpandedArt] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fullscreenGameActive, setFullscreenGameActive] = useState(false);

  const [settings, setSettings] = useState<VisualizerSettings>(() => loadSettings());
  const [trackIndex, setTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [positionSec, setPositionSec] = useState(0);

  // Authenticated session tokens held strictly in React memory (never localStorage)
  const [spotifySessionToken, setSpotifySessionToken] = useState<string | null>(null);
  const [spotifyDeviceId, setSpotifyDeviceId] = useState<string | null>(null);
  const spotifyPlayerRef = useRef<SpotifyPlayerInstance | null>(null);

  const [appleSessionToken, setAppleSessionToken] = useState<string | null>(null);
  const appleMusicRef = useRef<AppleMusicKitInstance | null>(null);

  const [connectingProvider, setConnectingProvider] = useState<'spotify' | 'apple-music' | null>(null);

  const [authStatus, setAuthStatus] = useState<ProviderAuthStatus>({
    spotify: { configured: false, connected: false, profile: null },
    appleMusic: { configured: false, connected: false, storefront: null },
  });

  const [autoPickupEnabled, setAutoPickupEnabled] = useState(true);
  const [syncedPlaylists, setSyncedPlaylists] = useState<UnifiedPlaylist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(BUILTIN_STUDIO_PLAYLIST.id);
  const [playlistTracks, setPlaylistTracks] = useState<UnifiedTrack[]>(BUILTIN_STUDIO_TRACKS);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [syncingPlaylists, setSyncingPlaylists] = useState(false);
  const [libraryStatusMessage, setLibraryStatusMessage] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<UnifiedTrack[]>([]);
  const [searchingTracks, setSearchingTracks] = useState(false);

  // Active streaming track (when playing or auto-picked up from Spotify / Apple Music)
  const [externalTrack, setExternalTrack] = useState<UnifiedTrack | null>(null);
  const [externalLyrics, setExternalLyrics] = useState<LyricLine[]>([]);

  const [customAudioInfo, setCustomAudioInfo] = useState<{
    title: string;
    durationSec: number;
  } | null>(null);

  const activeDemoTrack = DEMO_TRACKS[trackIndex];
  const [extractedColors, setExtractedColors] = useState<VibrantColorPair>(
    activeDemoTrack.fallbackColors
  );

  // Single master sample-accurate Web Audio / beat-grid clock
  const audioEngineRef = useRef<SyncedAudioEngine | null>(null);
  if (!audioEngineRef.current) {
    audioEngineRef.current = new SyncedAudioEngine();
  }

  // Imperative refs for zero-jank beat-synchronized animations
  const rimRef = useRef<AmbientRimHandle | null>(null);
  const albumMotionRef = useRef<HTMLDivElement | null>(null);
  const albumHaloRef = useRef<HTMLDivElement | null>(null);
  const kineticLyricsRef = useRef<KineticLyricsHandle | null>(null);
  const fftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bassMeterRef = useRef<HTMLDivElement | null>(null);
  const pulseMeterRef = useRef<HTMLDivElement | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const activePrimary = settings.useDynamicAlbumColors
    ? extractedColors.primary
    : settings.customPrimaryColor;
  const activeSecondary = settings.useDynamicAlbumColors
    ? extractedColors.secondary
    : settings.customSecondaryColor;

  const colorsRef = useRef({ primary: activePrimary, secondary: activeSecondary });
  colorsRef.current = { primary: activePrimary, secondary: activeSecondary };

  const rimVisibleRef = useRef(true);
  rimVisibleRef.current =
    settings.overlayEnabled && !(fullscreenGameActive && settings.autoHideInFullscreen);

  const appleConnected = Boolean(appleSessionToken || authStatus.appleMusic.connected);

  const allPlaylists = useMemo(
    () => [...syncedPlaylists, BUILTIN_STUDIO_PLAYLIST],
    [syncedPlaylists]
  );

  const updateSettings = useCallback((patch: Partial<VisualizerSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const syncAllConnectedPlaylists = useCallback(
    async (overrideSpotifyToken?: string | null, overrideAppleToken?: string | null) => {
      const spToken = overrideSpotifyToken !== undefined ? overrideSpotifyToken : spotifySessionToken;
      const apToken = overrideAppleToken !== undefined ? overrideAppleToken : appleSessionToken;

      setSyncingPlaylists(true);
      const nextPlaylists: UnifiedPlaylist[] = [];
      try {
        if (spToken || authStatus.spotify.connected) {
          try {
            const spLists = await fetchSpotifyPlaylists(spToken);
            nextPlaylists.push(...spLists);
          } catch {
            // Keep partial sync if one service fails
          }
        }
        if (apToken || authStatus.appleMusic.connected) {
          try {
            const apLists = await fetchAppleMusicPlaylists(apToken);
            nextPlaylists.push(...apLists);
          } catch {
            // Keep partial sync
          }
        }
        setSyncedPlaylists(nextPlaylists);
        if (nextPlaylists.length > 0 && selectedPlaylistId === BUILTIN_STUDIO_PLAYLIST.id) {
          const first = nextPlaylists[0];
          setSelectedPlaylistId(first.id);
          setLoadingTracks(true);
          try {
            const tracks =
              first.provider === 'spotify'
                ? await fetchSpotifyPlaylistTracks(first.id, spToken)
                : await fetchAppleMusicPlaylistTracks(first.id, apToken);
            setPlaylistTracks(tracks);
          } finally {
            setLoadingTracks(false);
          }
        }
      } finally {
        setSyncingPlaylists(false);
      }
    },
    [
      spotifySessionToken,
      appleSessionToken,
      authStatus.spotify.connected,
      authStatus.appleMusic.connected,
      selectedPlaylistId,
    ]
  );

  // Check existing server sessions on mount
  useEffect(() => {
    let active = true;
    void fetchProviderAuthStatus(null, null).then((status) => {
      if (!active) return;
      setAuthStatus(status);
      if (status.spotify.connected || status.appleMusic.connected) {
        void syncAllConnectedPlaylists(null, null);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Listen for Spotify OAuth popup postMessage completion
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (!origin.endsWith('.run.app') && !origin.includes('localhost')) return;

      const data = event.data as {
        type?: string;
        sessionToken?: string;
        error?: string;
      } | null;
      if (!data) return;

      if (data.type === 'SPOTIFY_OAUTH_SUCCESS') {
        const token = data.sessionToken ?? null;
        setConnectingProvider(null);
        setSpotifySessionToken(token);
        setLibraryStatusMessage('Connected to Spotify — syncing your playlists…');
        void fetchProviderAuthStatus(token, appleSessionToken).then(async (status) => {
          setAuthStatus(status);
          await syncAllConnectedPlaylists(token, undefined);
          setLibraryStatusMessage('Spotify playlists synced. Select any track to play.');
        });
      } else if (data.type === 'SPOTIFY_OAUTH_ERROR') {
        setConnectingProvider(null);
        setLibraryStatusMessage(data.error ?? 'Spotify sign-in was not completed.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [appleSessionToken, syncAllConnectedPlaylists]);

  // Debounced search across connected user sessions (Spotify + Apple Music) + built-in studio library
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchingTracks(false);
      return;
    }

    const lower = q.toLowerCase();
    const localMatches = BUILTIN_STUDIO_TRACKS.filter(
      (t) =>
        t.title.toLowerCase().includes(lower) ||
        t.artist.toLowerCase().includes(lower) ||
        t.album.toLowerCase().includes(lower)
    );

    if (!authStatus.spotify.connected && !appleConnected) {
      setSearchResults(localMatches);
      setSearchingTracks(false);
      return;
    }

    let cancelled = false;
    setSearchingTracks(true);
    const timer = window.setTimeout(async () => {
      const remoteMatches = await searchConnectedAccounts(q, {
        spotifyConnected: authStatus.spotify.connected,
        spotifySessionToken,
        appleConnected,
        appleSessionToken,
      });
      if (!cancelled) {
        setSearchResults([...remoteMatches, ...localMatches]);
        setSearchingTracks(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    searchQuery,
    authStatus.spotify.connected,
    spotifySessionToken,
    appleConnected,
    appleSessionToken,
  ]);

  // Initialize Spotify Web Playback SDK when signed in to Spotify
  useEffect(() => {
    if (!authStatus.spotify.connected) {
      spotifyPlayerRef.current?.disconnect();
      spotifyPlayerRef.current = null;
      setSpotifyDeviceId(null);
      return;
    }

    let cancelled = false;
    void initSpotifyWebPlayer(spotifySessionToken, {
      onReady: (deviceId) => {
        if (!cancelled) setSpotifyDeviceId(deviceId);
      },
      onStateChanged: (st) => {
        if (cancelled || !autoPickupEnabled) return;
        setCustomAudioInfo(null);
        setExternalTrack(st.track);
        setIsPlaying(st.isPlaying);
        setPositionSec(st.positionSec);
      },
    }).then((player) => {
      if (cancelled) {
        player?.disconnect();
      } else {
        spotifyPlayerRef.current = player;
      }
    });

    return () => {
      cancelled = true;
      spotifyPlayerRef.current?.disconnect();
      spotifyPlayerRef.current = null;
    };
  }, [authStatus.spotify.connected, spotifySessionToken, autoPickupEnabled]);

  // Auto-detect active Spotify track when user plays music on any Spotify device
  useEffect(() => {
    if (!authStatus.spotify.connected || !autoPickupEnabled) return;

    let cancelled = false;
    const poll = async () => {
      const res = await pollSpotifyCurrentlyPlaying(spotifySessionToken);
      if (cancelled || !res.active || !res.track) return;
      if (res.isPlaying) {
        setCustomAudioInfo(null);
        setExternalTrack((prev) => (prev?.id === res.track!.id ? prev : res.track!));
        setIsPlaying(true);
        setPositionSec(res.positionSec);
      }
    };

    void poll();
    const id = window.setInterval(() => void poll(), 3500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [authStatus.spotify.connected, spotifySessionToken, autoPickupEnabled]);

  // Fetch synced lyrics from LRCLIB automatically whenever an external Spotify/Apple track becomes active
  useEffect(() => {
    if (!externalTrack) {
      setExternalLyrics([]);
      return;
    }
    let cancelled = false;
    setExternalLyrics([]);
    const cleaned = cleanTrackTitle(externalTrack.title);
    void fetchSyncedLyricsFromLrclib(cleaned, externalTrack.artist, externalTrack.durationSec).then(
      (lines) => {
        if (!cancelled) setExternalLyrics(lines);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [externalTrack]);

  // Route remote Spotify/Apple covers through SSRF-safe proxy for 48x48 HSL color extraction
  const activeCoverUrl = useMemo(() => {
    if (externalTrack?.coverUrl) {
      return buildSafeCoverUrl(externalTrack.coverUrl) || activeDemoTrack.coverUrl;
    }
    return activeDemoTrack.coverUrl;
  }, [externalTrack, activeDemoTrack.coverUrl]);

  // Dynamically extract dual vibrant hues from active album cover on 48x48 offscreen canvas
  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 48;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 48, 48);
        const rgba = ctx.getImageData(0, 0, 48, 48).data;
        const pair = extractVibrantPairFromRgba(rgba, activeDemoTrack.fallbackColors);
        setExtractedColors(pair);
      } catch {
        setExtractedColors(activeDemoTrack.fallbackColors);
      }
    };
    img.onerror = () => {
      if (!cancelled) setExtractedColors(activeDemoTrack.fallbackColors);
    };
    img.src = activeCoverUrl;
    return () => {
      cancelled = true;
    };
  }, [activeCoverUrl, activeDemoTrack.fallbackColors]);

  // Configure synth track profile when playing built-in studio tracks
  useEffect(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    if (!customAudioInfo && !externalTrack) {
      engine.setProfile(activeDemoTrack.synth, true);
      setPositionSec(0);
      if (isPlaying) {
        void engine.play(false);
      }
    }
  }, [activeDemoTrack, customAudioInfo, externalTrack]);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.dispose();
    };
  }, []);

  // Master synchronized animation & clock loop
  const externalTrackRef = useRef(externalTrack);
  externalTrackRef.current = externalTrack;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  useEffect(() => {
    let rafId = 0;
    let lastFrameMs = 0;
    let lastTimelineSyncMs = 0;
    let angleDeg = 0;
    let albumScaleSmoothed = 1;

    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);

      if (nowMs - lastFrameMs < 32) return;
      const deltaSec = Math.min(0.1, Math.max(0.016, (nowMs - lastFrameMs) / 1000));
      lastFrameMs = nowMs;

      const engine = audioEngineRef.current;
      if (!engine) return;

      const s = settingsRef.current;
      const { primary, secondary } = colorsRef.current;
      const analysis = engine.sampleSpectrum(s.bassSensitivity);

      angleDeg = (angleDeg + deltaSec * (22 + analysis.bass * 65 + analysis.beatPulse * 70)) % 360;

      rimRef.current?.updateFrame({
        bass: analysis.bass,
        beatPulse: analysis.beatPulse,
        angleDeg,
        primary,
        secondary,
        thickness: s.glowThickness,
        maxOpacity: s.glowOpacity,
        preset: s.rimPreset,
        cornerRadius: s.rimCornerRadius,
        visible: rimVisibleRef.current,
      });

      const targetAlbumScale = 1 + analysis.bass * 0.028 + analysis.beatPulse * 0.042;
      albumScaleSmoothed += (targetAlbumScale - albumScaleSmoothed) * 0.34;
      if (albumMotionRef.current) {
        albumMotionRef.current.style.transform = `scale(${albumScaleSmoothed.toFixed(4)})`;
      }
      if (albumHaloRef.current) {
        const haloScale = 0.94 + analysis.bass * 0.14 + analysis.beatPulse * 0.18;
        const haloOpacity = Math.min(0.72, 0.22 + analysis.bass * 0.28 + analysis.beatPulse * 0.32);
        albumHaloRef.current.style.transform = `scale(${haloScale.toFixed(3)})`;
        albumHaloRef.current.style.opacity = haloOpacity.toFixed(3);
      }

      kineticLyricsRef.current?.updateMotion(analysis.bass, analysis.beatPulse);

      if (bassMeterRef.current) {
        bassMeterRef.current.style.transform = `scaleX(${Math.max(0.02, analysis.bass).toFixed(3)})`;
      }
      if (pulseMeterRef.current) {
        pulseMeterRef.current.style.transform = `scaleX(${Math.max(0.02, analysis.beatPulse).toFixed(3)})`;
      }
      const canvas = fftCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          const bassWidth = (7 / analysis.bars.length) * w;
          ctx.fillStyle = `${primary}16`;
          ctx.fillRect(0, 0, bassWidth, h);

          const barGap = 4;
          const barW = (w - barGap * (analysis.bars.length + 1)) / analysis.bars.length;
          const grad = ctx.createLinearGradient(0, h, 0, 0);
          grad.addColorStop(0, secondary);
          grad.addColorStop(1, primary);

          for (let i = 0; i < analysis.bars.length; i++) {
            const val = Math.min(1, Math.max(0.03, analysis.bars[i]));
            const bh = val * (h - 16);
            const x = barGap + i * (barW + barGap);
            ctx.fillStyle = i < 7 ? grad : 'rgba(255,255,255,0.28)';
            ctx.beginPath();
            ctx.roundRect(x, h - bh - 6, barW, bh, 3);
            ctx.fill();
          }
        }
      }

      if (nowMs - lastTimelineSyncMs >= 60) {
        lastTimelineSyncMs = nowMs;
        if (externalTrackRef.current?.provider === 'apple-music' && appleMusicRef.current) {
          setPositionSec(appleMusicRef.current.currentPlaybackTime ?? 0);
        } else if (externalTrackRef.current?.provider === 'spotify' && !engine.getIsCustomFile()) {
          if (isPlayingRef.current) {
            setPositionSec((prev) =>
              Math.min(externalTrackRef.current!.durationSec, prev + 0.06)
            );
          }
        } else if (engine.getIsPlaying()) {
          setPositionSec(engine.getCurrentTimeSec());
        }
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // User-facing OAuth sign-in handlers (zero developer secret popups)
  const handleConnectSpotify = useCallback(async () => {
    setLibraryStatusMessage(null);
    setConnectingProvider('spotify');
    const res = await startSpotifyPopupOAuth();
    if (!res.ok) {
      setConnectingProvider(null);
      setLibraryStatusMessage(res.error ?? 'Could not open Spotify sign-in.');
    }
  }, []);

  const handleDisconnectSpotify = useCallback(async () => {
    await disconnectSpotify(spotifySessionToken);
    setSpotifySessionToken(null);
    setSpotifyDeviceId(null);
    setSyncedPlaylists((prev) => prev.filter((p) => p.provider !== 'spotify'));
    if (externalTrack?.provider === 'spotify') setExternalTrack(null);
    const nextStatus = await fetchProviderAuthStatus(null, appleSessionToken);
    setAuthStatus(nextStatus);
    setLibraryStatusMessage('Disconnected from Spotify.');
  }, [spotifySessionToken, appleSessionToken, externalTrack]);

  const handleConnectAppleMusic = useCallback(async () => {
    setLibraryStatusMessage(null);
    setConnectingProvider('apple-music');
    const res = await connectAppleMusicAccount();
    setConnectingProvider(null);

    if (!res.ok || !res.appleSessionToken || !res.instance) {
      setLibraryStatusMessage(res.error ?? 'Could not sign in with Apple Music.');
      return;
    }

    appleMusicRef.current = res.instance;
    setAppleSessionToken(res.appleSessionToken);

    res.instance.addEventListener('nowPlayingItemDidChange', () => {
      const item = res.instance?.nowPlayingItem;
      if (!item) return;
      const rawArt = item.attributes?.artwork?.url ?? item.artworkURL ?? '';
      const coverUrl = rawArt.replace(/\{w\}/g, '500').replace(/\{h\}/g, '500').replace(/\{f\}/g, 'jpg');
      setCustomAudioInfo(null);
      setExternalTrack({
        id: item.id ?? 'apple-now-playing',
        provider: 'apple-music',
        uri: item.id ?? '',
        title: item.title ?? item.attributes?.name ?? 'Apple Music Track',
        artist: item.artistName ?? item.attributes?.artistName ?? 'Apple Music',
        album: item.albumName ?? item.attributes?.albumName ?? '',
        durationSec: Math.max(
          1,
          Math.round((item.attributes?.durationInMillis ?? (item.playbackDuration ?? 180) * 1000) / 1000)
        ),
        coverUrl,
        previewUrl: null,
      });
    });

    res.instance.addEventListener('playbackStateDidChange', () => {
      setIsPlaying(Boolean(res.instance?.isPlaying));
    });

    const nextStatus = await fetchProviderAuthStatus(spotifySessionToken, res.appleSessionToken);
    setAuthStatus(nextStatus);
    await syncAllConnectedPlaylists(undefined, res.appleSessionToken);
    setLibraryStatusMessage('Connected to Apple Music and synced your library playlists.');
  }, [spotifySessionToken, syncAllConnectedPlaylists]);

  const handleDisconnectAppleMusic = useCallback(async () => {
    await appleMusicRef.current?.unauthorize().catch(() => {});
    await disconnectAppleMusic(appleSessionToken);
    appleMusicRef.current = null;
    setAppleSessionToken(null);
    setSyncedPlaylists((prev) => prev.filter((p) => p.provider !== 'apple-music'));
    if (externalTrack?.provider === 'apple-music') setExternalTrack(null);
    const nextStatus = await fetchProviderAuthStatus(spotifySessionToken, null);
    setAuthStatus(nextStatus);
    setLibraryStatusMessage('Disconnected from Apple Music.');
  }, [appleSessionToken, spotifySessionToken, externalTrack]);

  const handleSelectPlaylist = useCallback(
    async (playlist: UnifiedPlaylist) => {
      setSelectedPlaylistId(playlist.id);
      setLibraryStatusMessage(null);
      if (playlist.provider === 'studio') {
        setPlaylistTracks(BUILTIN_STUDIO_TRACKS);
        return;
      }

      setLoadingTracks(true);
      try {
        const tracks =
          playlist.provider === 'spotify'
            ? await fetchSpotifyPlaylistTracks(playlist.id, spotifySessionToken)
            : await fetchAppleMusicPlaylistTracks(playlist.id, appleSessionToken);
        setPlaylistTracks(tracks);
      } catch {
        setPlaylistTracks([]);
        setLibraryStatusMessage(`Could not load tracks for "${playlist.name}".`);
      } finally {
        setLoadingTracks(false);
      }
    },
    [spotifySessionToken, appleSessionToken]
  );

  const handlePlayUnifiedTrack = useCallback(
    async (track: UnifiedTrack, playlist: UnifiedPlaylist | null) => {
      const engine = audioEngineRef.current;
      setCustomAudioInfo(null);

      if (track.provider === 'studio') {
        setExternalTrack(null);
        engine?.clearCustomAudio();
        const idx = DEMO_TRACKS.findIndex((d) => d.id === track.id);
        if (idx >= 0) {
          setTrackIndex(idx);
          setIsPlaying(true);
          if (engine) {
            engine.setProfile(DEMO_TRACKS[idx].synth, true);
            await engine.play(true);
          }
        }
        return;
      }

      if (track.provider === 'spotify') {
        setExternalTrack(track);
        setPositionSec(0);
        const res = await playSpotifyTrackOnDevice(
          track.uri,
          spotifySessionToken,
          playlist?.uri,
          spotifyDeviceId
        );
        if (res.started) {
          engine?.pause();
          setIsPlaying(true);
          setLibraryStatusMessage(`Playing "${track.title}" via Spotify.`);
        } else if (track.previewUrl && engine) {
          await engine.loadStreamUrl(track.previewUrl);
          setIsPlaying(true);
          setLibraryStatusMessage(res.error ?? 'Playing Spotify preview in-app.');
        } else {
          setLibraryStatusMessage(
            res.error ?? 'Open Spotify on any device or use Spotify Premium to start playback.'
          );
        }
        return;
      }

      if (track.provider === 'apple-music' && appleMusicRef.current) {
        setExternalTrack(track);
        setPositionSec(0);
        engine?.pause();
        try {
          await appleMusicRef.current.setQueue({ song: track.id });
          await appleMusicRef.current.play();
          setIsPlaying(true);
          setLibraryStatusMessage(`Playing "${track.title}" via Apple Music.`);
        } catch {
          setLibraryStatusMessage('Could not start Apple Music playback.');
        }
      }
    },
    [spotifySessionToken, spotifyDeviceId]
  );

  // Unified Transport Controls
  const handleTogglePlay = useCallback(async () => {
    if (externalTrack?.provider === 'apple-music' && appleMusicRef.current) {
      if (isPlaying) {
        await appleMusicRef.current.pause();
        setIsPlaying(false);
      } else {
        await appleMusicRef.current.play();
        setIsPlaying(true);
      }
      return;
    }

    const engine = audioEngineRef.current;
    if (externalTrack?.provider === 'spotify' && !engine?.getIsCustomFile()) {
      await sendSpotifyControl(isPlaying ? 'pause' : 'play', spotifySessionToken);
      setIsPlaying((v) => !v);
      return;
    }

    if (!engine) return;
    if (engine.getIsPlaying()) {
      engine.pause();
      setIsPlaying(false);
    } else {
      await engine.play(true);
      setIsPlaying(true);
    }
  }, [externalTrack, isPlaying, spotifySessionToken]);

  const handleToggleMute = useCallback(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    const nextMuted = !isMuted;
    engine.setMuted(nextMuted);
    setIsMuted(nextMuted);
  }, [isMuted]);

  const handleSelectTrack = useCallback((idx: number) => {
    const engine = audioEngineRef.current;
    if (engine) engine.clearCustomAudio();
    setCustomAudioInfo(null);
    setExternalTrack(null);
    setTrackIndex((idx + DEMO_TRACKS.length) % DEMO_TRACKS.length);
  }, []);

  const handlePrev = useCallback(async () => {
    if (externalTrack?.provider === 'apple-music' && appleMusicRef.current) {
      await appleMusicRef.current.skipToPreviousItem();
      return;
    }
    if (externalTrack?.provider === 'spotify' && !audioEngineRef.current?.getIsCustomFile()) {
      await sendSpotifyControl('previous', spotifySessionToken);
      return;
    }
    handleSelectTrack(trackIndex - 1);
  }, [externalTrack, spotifySessionToken, handleSelectTrack, trackIndex]);

  const handleNext = useCallback(async () => {
    if (externalTrack?.provider === 'apple-music' && appleMusicRef.current) {
      await appleMusicRef.current.skipToNextItem();
      return;
    }
    if (externalTrack?.provider === 'spotify' && !audioEngineRef.current?.getIsCustomFile()) {
      await sendSpotifyControl('next', spotifySessionToken);
      return;
    }
    handleSelectTrack(trackIndex + 1);
  }, [externalTrack, spotifySessionToken, handleSelectTrack, trackIndex]);

  const handleSeekTo = useCallback(
    async (sec: number) => {
      if (externalTrack?.provider === 'apple-music' && appleMusicRef.current) {
        await appleMusicRef.current.seekToTime(sec);
        setPositionSec(sec);
        return;
      }
      if (externalTrack?.provider === 'spotify' && !audioEngineRef.current?.getIsCustomFile()) {
        await sendSpotifyControl('seek', spotifySessionToken, sec * 1000);
        setPositionSec(sec);
        return;
      }
      const engine = audioEngineRef.current;
      if (!engine) return;
      engine.seekTo(sec);
      setPositionSec(engine.getCurrentTimeSec());
    },
    [externalTrack, spotifySessionToken]
  );

  const handleSeekRelative = useCallback(
    (deltaSec: number) => {
      void handleSeekTo(Math.max(0, positionSec + deltaSec));
    },
    [handleSeekTo, positionSec]
  );

  const handleUploadAudio = useCallback(async (file: File) => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    setExternalTrack(null);
    const { durationSec } = await engine.loadCustomAudioFile(file);
    setCustomAudioInfo({
      title: file.name.replace(/\.[^.]+$/, ''),
      durationSec,
    });
    setIsPlaying(true);
    setPositionSec(0);
  }, []);

  const cleanedTitle = useMemo(() => {
    if (customAudioInfo) return cleanTrackTitle(customAudioInfo.title);
    if (externalTrack) return cleanTrackTitle(externalTrack.title);
    return cleanTrackTitle(activeDemoTrack.rawTitle);
  }, [customAudioInfo, externalTrack, activeDemoTrack.rawTitle]);

  const activeArtist = customAudioInfo
    ? 'Local Audio File'
    : externalTrack
      ? externalTrack.artist
      : activeDemoTrack.artist;

  const activeSourceLabel = customAudioInfo
    ? 'Local Audio (Live FFT)'
    : externalTrack
      ? externalTrack.provider === 'spotify'
        ? 'Spotify (Connected)'
        : 'Apple Music (MusicKit)'
      : `${activeDemoTrack.sourceApp} (${activeDemoTrack.sourceProtocol})`;

  const durationSec = customAudioInfo
    ? customAudioInfo.durationSec
    : externalTrack
      ? externalTrack.durationSec
      : activeDemoTrack.synth.durationSec;

  const activeLyricsList = customAudioInfo
    ? []
    : externalTrack
      ? externalLyrics
      : activeDemoTrack.parsedLyrics;

  const activeLyric = useMemo(() => {
    if (customAudioInfo) return 'Live local audio FFT — lights locked to real bass transients';
    const idx = getActiveLyricIndex(activeLyricsList, positionSec, settings.lyricsSyncOffsetMs);
    if (idx >= 0) return activeLyricsList[idx].text;
    return externalTrack ? 'Album-matched edge glow synced to active track' : '';
  }, [customAudioInfo, activeLyricsList, positionSec, settings.lyricsSyncOffsetMs, externalTrack]);

  const activeTrackId = externalTrack ? externalTrack.id : activeDemoTrack.id;

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-black text-zinc-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-black/90 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-zinc-950"
              style={{ boxShadow: `0 0 14px ${activePrimary}55` }}
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: activePrimary }} />
            </span>
            <span className="font-display text-sm font-bold tracking-tight text-white">
              Ambient Rim
            </span>
          </div>

          <nav aria-label="Primary sections" className="hidden items-center gap-1 md:flex">
            <button
              type="button"
              onClick={() => setActiveTab('stage')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'stage'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              Ambient Stage
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('source')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'source'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              C# / WPF Source
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'guide'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Windows Build Guide
            </button>
          </nav>

          <button
            type="button"
            onClick={downloadDotnetProjectZip}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-black transition-colors hover:bg-amber-400"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Download .NET Project</span>
            <span className="sm:hidden">Download .zip</span>
          </button>
        </div>

        {/* Compact Mobile Nav Strip */}
        <nav
          aria-label="Mobile sections"
          className="flex h-10 items-center justify-around border-t border-white/8 px-2 md:hidden"
        >
          <button
            type="button"
            onClick={() => setActiveTab('stage')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
              activeTab === 'stage' ? 'bg-white/12 text-white' : 'text-zinc-400'
            }`}
          >
            Ambient Stage
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('source')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
              activeTab === 'source' ? 'bg-white/12 text-white' : 'text-zinc-400'
            }`}
          >
            C# / WPF Source
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('guide')}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
              activeTab === 'guide' ? 'bg-white/12 text-white' : 'text-zinc-400'
            }`}
          >
            Build Guide
          </button>
        </nav>
      </header>

      <main>
        {activeTab === 'stage' && (
          <LumnAmbientStage
            stageMode={stageMode}
            onChangeStageMode={setStageMode}
            expandedArt={expandedArt}
            onToggleExpandedArt={() => setExpandedArt((v) => !v)}
            libraryOpen={libraryOpen}
            onToggleLibraryOpen={() => setLibraryOpen((v) => !v)}
            settingsOpen={settingsOpen}
            onToggleSettingsOpen={() => setSettingsOpen((v) => !v)}
            fullscreenGameActive={fullscreenGameActive}
            onToggleFullscreenGame={() => setFullscreenGameActive((v) => !v)}
            settings={settings}
            onUpdateSettings={updateSettings}
            tracks={DEMO_TRACKS}
            activeTrackIndex={trackIndex}
            onSelectTrack={handleSelectTrack}
            cleanedTitle={cleanedTitle}
            artist={activeArtist}
            sourceLabel={activeSourceLabel}
            coverUrl={activeCoverUrl}
            primaryColor={activePrimary}
            secondaryColor={activeSecondary}
            isPlaying={isPlaying}
            isMuted={isMuted}
            positionSec={positionSec}
            durationSec={durationSec}
            lyrics={activeLyricsList}
            activeLyric={activeLyric}
            bpm={activeDemoTrack.synth.bpm}
            isExternalOrCustomAudio={Boolean(customAudioInfo || externalTrack)}
            authStatus={authStatus}
            appleConnected={appleConnected}
            connectingProvider={connectingProvider}
            autoPickupEnabled={autoPickupEnabled}
            onToggleAutoPickup={setAutoPickupEnabled}
            playlists={allPlaylists}
            selectedPlaylistId={selectedPlaylistId}
            playlistTracks={playlistTracks}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            searchResults={searchResults}
            searchingTracks={searchingTracks}
            loadingTracks={loadingTracks}
            syncingPlaylists={syncingPlaylists}
            activeTrackId={activeTrackId}
            libraryStatusMessage={libraryStatusMessage}
            onConnectSpotify={handleConnectSpotify}
            onDisconnectSpotify={handleDisconnectSpotify}
            onConnectAppleMusic={handleConnectAppleMusic}
            onDisconnectAppleMusic={handleDisconnectAppleMusic}
            onSyncAllPlaylists={() => void syncAllConnectedPlaylists()}
            onSelectPlaylist={(pl) => void handleSelectPlaylist(pl)}
            onPlayUnifiedTrack={(t, pl) => void handlePlayUnifiedTrack(t, pl)}
            rimRef={rimRef}
            albumMotionRef={albumMotionRef}
            albumHaloRef={albumHaloRef}
            kineticLyricsRef={kineticLyricsRef}
            fftCanvasRef={fftCanvasRef}
            bassMeterRef={bassMeterRef}
            pulseMeterRef={pulseMeterRef}
            onTogglePlay={() => void handleTogglePlay()}
            onToggleMute={handleToggleMute}
            onPrev={() => void handlePrev()}
            onNext={() => void handleNext()}
            onSeekTo={(s) => void handleSeekTo(s)}
            onSeekRelative={handleSeekRelative}
            onUploadAudio={(f) => void handleUploadAudio(f)}
          />
        )}

        {activeTab === 'source' && <SourceCodeStudio />}
        {activeTab === 'guide' && <BuildGuideView />}
      </main>
    </div>
  );
}
