import { LyricLine, parseSyncedLrc } from './dsp';

export type MusicProvider = 'spotify' | 'apple-music' | 'studio';

export interface UnifiedPlaylist {
  id: string;
  provider: MusicProvider;
  name: string;
  uri: string;
  trackCount: number;
  owner: string;
  coverUrl: string;
}

export interface UnifiedTrack {
  id: string;
  provider: MusicProvider;
  uri: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  coverUrl: string;
  previewUrl: string | null;
}

export interface ProviderAuthStatus {
  spotify: {
    configured: boolean;
    connected: boolean;
    profile: {
      id: string;
      displayName: string;
      product: string;
      avatarUrl: string;
    } | null;
  };
  appleMusic: {
    configured: boolean;
    connected: boolean;
    storefront: string | null;
  };
}

interface AppleMusicKitInstance {
  authorize: () => Promise<string>;
  unauthorize: () => Promise<void>;
  setQueue: (opts: Record<string, unknown>) => Promise<void>;
  play: () => Promise<void>;
  pause: () => Promise<void>;
  skipToNextItem: () => Promise<void>;
  skipToPreviousItem: () => Promise<void>;
  seekToTime: (sec: number) => Promise<void>;
  isPlaying?: boolean;
  currentPlaybackTime?: number;
  nowPlayingItem?: {
    id?: string;
    title?: string;
    artistName?: string;
    albumName?: string;
    playbackDuration?: number;
    artworkURL?: string;
    attributes?: {
      name?: string;
      artistName?: string;
      albumName?: string;
      durationInMillis?: number;
      artwork?: { url?: string };
    };
  };
  addEventListener: (event: string, cb: () => void) => void;
  removeEventListener: (event: string, cb: () => void) => void;
}

interface SpotifyPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  togglePlay: () => Promise<void>;
  nextTrack: () => Promise<void>;
  previousTrack: () => Promise<void>;
  seek: (ms: number) => Promise<void>;
  addListener: (event: string, cb: (data: unknown) => void) => void;
}

declare global {
  interface Window {
    MusicKit?: {
      configure: (config: Record<string, unknown>) => Promise<AppleMusicKitInstance> | AppleMusicKitInstance;
      getInstance: () => AppleMusicKitInstance;
    };
    Spotify?: {
      Player: new (opts: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyPlayerInstance;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

export function buildSafeCoverUrl(coverUrl: string): string {
  if (!coverUrl) return '';
  if (coverUrl.startsWith('/') || coverUrl.startsWith('blob:')) return coverUrl;
  if (/^https:\/\//i.test(coverUrl)) {
    return `/api/cover-proxy?url=${encodeURIComponent(coverUrl)}`;
  }
  return '';
}

function buildSessionHeaders(
  spotifySessionToken: string | null,
  appleSessionToken: string | null = null,
  extra?: Record<string, string>
): HeadersInit {
  const headers: Record<string, string> = {
    'X-Requested-With': 'AmbientRim',
    ...(extra ?? {}),
  };
  if (spotifySessionToken) {
    headers.Authorization = `Bearer ${spotifySessionToken}`;
  }
  if (appleSessionToken) {
    headers['X-Apple-Session'] = appleSessionToken;
  }
  return headers;
}

export async function fetchProviderAuthStatus(
  spotifySessionToken: string | null,
  appleSessionToken: string | null = null
): Promise<ProviderAuthStatus> {
  const res = await fetch('/api/auth/status', {
    credentials: 'include',
    headers: buildSessionHeaders(spotifySessionToken, appleSessionToken),
  });
  if (!res.ok) {
    return {
      spotify: { configured: false, connected: false, profile: null },
      appleMusic: { configured: false, connected: false, storefront: null },
    };
  }
  return (await res.json()) as ProviderAuthStatus;
}

/**
 * Initiates Spotify OAuth 2.0 (PKCE) user sign-in by fetching the Spotify Accounts
 * authorization URL from the server and opening Spotify directly in a popup.
 */
export async function startSpotifyPopupOAuth(): Promise<{
  ok: boolean;
  error?: string;
}> {
  const res = await fetch('/api/auth/spotify/url', { credentials: 'include' });
  const data = (await res.json()) as {
    url?: string;
    error?: string;
  };

  if (!res.ok || !data.url) {
    return {
      ok: false,
      error: data.error ?? 'Spotify sign-in is currently unavailable on this server.',
    };
  }

  const popup = window.open(data.url, 'ambient_spotify_oauth', 'width=560,height=720');
  if (!popup) {
    return {
      ok: false,
      error: 'Your browser blocked the Spotify sign-in popup. Please allow popups and try again.',
    };
  }

  return { ok: true };
}

export async function disconnectSpotify(spotifySessionToken: string | null): Promise<void> {
  await fetch('/api/auth/spotify/disconnect', {
    method: 'POST',
    credentials: 'include',
    headers: buildSessionHeaders(spotifySessionToken),
  });
}

export async function fetchSpotifyPlaylists(
  spotifySessionToken: string | null
): Promise<UnifiedPlaylist[]> {
  const res = await fetch('/api/spotify/playlists', {
    credentials: 'include',
    headers: buildSessionHeaders(spotifySessionToken),
  });
  if (!res.ok) throw new Error('Could not sync Spotify playlists');
  const data = (await res.json()) as { playlists?: UnifiedPlaylist[] };
  return data.playlists ?? [];
}

export async function fetchSpotifyPlaylistTracks(
  playlistId: string,
  spotifySessionToken: string | null
): Promise<UnifiedTrack[]> {
  const res = await fetch(`/api/spotify/playlists/${encodeURIComponent(playlistId)}/tracks`, {
    credentials: 'include',
    headers: buildSessionHeaders(spotifySessionToken),
  });
  if (!res.ok) throw new Error('Could not load Spotify playlist tracks');
  const data = (await res.json()) as { tracks?: UnifiedTrack[] };
  return data.tracks ?? [];
}

export async function pollSpotifyCurrentlyPlaying(spotifySessionToken: string | null): Promise<{
  active: boolean;
  isPlaying: boolean;
  positionSec: number;
  track: UnifiedTrack | null;
}> {
  const res = await fetch('/api/spotify/currently-playing', {
    credentials: 'include',
    headers: buildSessionHeaders(spotifySessionToken),
  });
  if (!res.ok) return { active: false, isPlaying: false, positionSec: 0, track: null };
  return (await res.json()) as {
    active: boolean;
    isPlaying: boolean;
    positionSec: number;
    track: UnifiedTrack | null;
  };
}

export async function playSpotifyTrackOnDevice(
  uri: string,
  spotifySessionToken: string | null,
  contextUri?: string,
  deviceId?: string | null
): Promise<{ started: boolean; error?: string }> {
  const res = await fetch('/api/spotify/play', {
    method: 'POST',
    credentials: 'include',
    headers: buildSessionHeaders(spotifySessionToken, null, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ uri, contextUri, deviceId: deviceId ?? undefined }),
  });
  const data = (await res.json()) as { started?: boolean; error?: string };
  return { started: Boolean(data.started), error: data.error };
}

export async function sendSpotifyControl(
  action: 'play' | 'pause' | 'next' | 'previous' | 'seek',
  spotifySessionToken: string | null,
  positionMs?: number
): Promise<void> {
  await fetch('/api/spotify/control', {
    method: 'POST',
    credentials: 'include',
    headers: buildSessionHeaders(spotifySessionToken, null, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ action, positionMs }),
  });
}

let spotifySdkPromise: Promise<void> | null = null;
function loadSpotifyWebPlaybackSdk(): Promise<void> {
  if (window.Spotify?.Player) return Promise.resolve();
  if (spotifySdkPromise) return spotifySdkPromise;

  spotifySdkPromise = new Promise<void>((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    script.onerror = () => reject(new Error('Failed to load Spotify Web Playback SDK'));
    document.head.appendChild(script);
  });
  return spotifySdkPromise;
}

export async function initSpotifyWebPlayer(
  spotifySessionToken: string | null,
  callbacks: {
    onReady: (deviceId: string) => void;
    onStateChanged: (state: {
      isPlaying: boolean;
      positionSec: number;
      track: UnifiedTrack;
    }) => void;
  }
): Promise<SpotifyPlayerInstance | null> {
  try {
    await loadSpotifyWebPlaybackSdk();
    if (!window.Spotify?.Player) return null;

    const player = new window.Spotify.Player({
      name: 'Ambient Rim Web Player',
      volume: 0.8,
      getOAuthToken: async (cb) => {
        try {
          const res = await fetch('/api/spotify/sdk-token', {
            credentials: 'include',
            headers: buildSessionHeaders(spotifySessionToken),
          });
          if (!res.ok) return;
          const data = (await res.json()) as { accessToken?: string };
          if (data.accessToken) cb(data.accessToken);
        } catch {
          // Ignore transient token refresh failures
        }
      },
    });

    player.addListener('ready', (raw) => {
      const { device_id } = raw as { device_id?: string };
      if (device_id) callbacks.onReady(device_id);
    });

    player.addListener('player_state_changed', (raw) => {
      if (!raw || typeof raw !== 'object') return;
      const st = raw as {
        paused?: boolean;
        position?: number;
        duration?: number;
        track_window?: {
          current_track?: {
            id?: string;
            uri?: string;
            name?: string;
            duration_ms?: number;
            artists?: Array<{ name?: string }>;
            album?: { name?: string; images?: Array<{ url?: string }> };
          };
        };
      };
      const t = st.track_window?.current_track;
      if (!t?.id || !t.name) return;

      callbacks.onStateChanged({
        isPlaying: !st.paused,
        positionSec: (st.position ?? 0) / 1000,
        track: {
          id: t.id,
          provider: 'spotify',
          uri: t.uri ?? `spotify:track:${t.id}`,
          title: t.name,
          artist: (t.artists ?? []).map((a) => a.name).filter(Boolean).join(', ') || 'Spotify',
          album: t.album?.name ?? '',
          durationSec: Math.max(1, Math.round((t.duration_ms ?? st.duration ?? 180_000) / 1000)),
          coverUrl: t.album?.images?.[0]?.url ?? '',
          previewUrl: null,
        },
      });
    });

    const connected = await player.connect();
    return connected ? player : null;
  } catch {
    return null;
  }
}

let musicKitScriptPromise: Promise<void> | null = null;
function loadAppleMusicKitScript(): Promise<void> {
  if (window.MusicKit) return Promise.resolve();
  if (musicKitScriptPromise) return musicKitScriptPromise;

  musicKitScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Apple MusicKit JS'));
    document.head.appendChild(script);
  });
  return musicKitScriptPromise;
}

/**
 * Signs in with Apple ID via Apple MusicKit JS v3 and registers a secure server-side session.
 */
export async function connectAppleMusicAccount(): Promise<{
  ok: boolean;
  appleSessionToken?: string;
  storefront?: string;
  instance?: AppleMusicKitInstance;
  error?: string;
}> {
  const tokenRes = await fetch('/api/apple-music/developer-token', { credentials: 'include' });
  const tokenData = (await tokenRes.json()) as {
    configured?: boolean;
    developerToken?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenData.developerToken) {
    return {
      ok: false,
      error: tokenData.error ?? 'Apple Music sign-in is currently unavailable on this server.',
    };
  }

  try {
    await loadAppleMusicKitScript();
    if (!window.MusicKit) {
      return { ok: false, error: 'Apple MusicKit failed to initialize.' };
    }

    const instance = await window.MusicKit.configure({
      developerToken: tokenData.developerToken,
      app: {
        name: 'Ambient Rim',
        build: '1.1.0',
      },
    });

    const musicUserToken = await instance.authorize();

    const sessionRes = await fetch('/api/auth/apple-music/session', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AmbientRim',
      },
      body: JSON.stringify({ musicUserToken }),
    });

    const sessionJson = (await sessionRes.json()) as {
      connected?: boolean;
      sessionToken?: string;
      storefront?: string;
      error?: string;
    };

    if (!sessionRes.ok || !sessionJson.connected || !sessionJson.sessionToken) {
      return {
        ok: false,
        error: sessionJson.error ?? 'Could not create Apple Music session.',
      };
    }

    return {
      ok: true,
      appleSessionToken: sessionJson.sessionToken,
      storefront: sessionJson.storefront ?? 'us',
      instance,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Apple Music sign-in was cancelled.',
    };
  }
}

export async function disconnectAppleMusic(appleSessionToken: string | null): Promise<void> {
  await fetch('/api/auth/apple-music/disconnect', {
    method: 'POST',
    credentials: 'include',
    headers: buildSessionHeaders(null, appleSessionToken),
  });
}

export async function fetchAppleMusicPlaylists(
  appleSessionToken: string | null
): Promise<UnifiedPlaylist[]> {
  const res = await fetch('/api/apple-music/playlists', {
    credentials: 'include',
    headers: buildSessionHeaders(null, appleSessionToken),
  });
  if (!res.ok) throw new Error('Could not sync Apple Music playlists');
  const data = (await res.json()) as { playlists?: UnifiedPlaylist[] };
  return data.playlists ?? [];
}

export async function fetchAppleMusicPlaylistTracks(
  playlistId: string,
  appleSessionToken: string | null
): Promise<UnifiedTrack[]> {
  const res = await fetch(`/api/apple-music/playlists/${encodeURIComponent(playlistId)}/tracks`, {
    credentials: 'include',
    headers: buildSessionHeaders(null, appleSessionToken),
  });
  if (!res.ok) throw new Error('Could not load Apple Music playlist tracks');
  const data = (await res.json()) as { tracks?: UnifiedTrack[] };
  return data.tracks ?? [];
}

/**
 * Searches across the user's connected Spotify and/or Apple Music authenticated sessions.
 */
export async function searchConnectedAccounts(
  query: string,
  options: {
    spotifyConnected: boolean;
    spotifySessionToken: string | null;
    appleConnected: boolean;
    appleSessionToken: string | null;
  }
): Promise<UnifiedTrack[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const tasks: Promise<UnifiedTrack[]>[] = [];

  if (options.spotifyConnected) {
    tasks.push(
      fetch(`/api/spotify/search?q=${encodeURIComponent(trimmed)}`, {
        credentials: 'include',
        headers: buildSessionHeaders(options.spotifySessionToken),
      })
        .then(async (r) => (r.ok ? (((await r.json()) as { tracks?: UnifiedTrack[] }).tracks ?? []) : []))
        .catch(() => [])
    );
  }

  if (options.appleConnected) {
    tasks.push(
      fetch(`/api/apple-music/search?q=${encodeURIComponent(trimmed)}`, {
        credentials: 'include',
        headers: buildSessionHeaders(null, options.appleSessionToken),
      })
        .then(async (r) => (r.ok ? (((await r.json()) as { tracks?: UnifiedTrack[] }).tracks ?? []) : []))
        .catch(() => [])
    );
  }

  const settled = await Promise.all(tasks);
  return settled.flat();
}

/**
 * Queries LRCLIB for real time-synced lyrics whenever a connected Spotify or Apple Music track starts playing.
 */
export async function fetchSyncedLyricsFromLrclib(
  cleanedTitle: string,
  artist: string,
  durationSec: number
): Promise<LyricLine[]> {
  if (!cleanedTitle.trim()) return [];
  try {
    const params = new URLSearchParams({
      track_name: cleanedTitle,
      artist_name: artist,
      duration: String(Math.round(durationSec)),
    });
    const exactRes = await fetch(`https://lrclib.net/api/get?${params.toString()}`);
    if (exactRes.ok) {
      const json = (await exactRes.json()) as { syncedLyrics?: string | null };
      if (json.syncedLyrics) return parseSyncedLrc(json.syncedLyrics);
    }

    const searchRes = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanedTitle} ${artist}`.trim())}`
    );
    if (searchRes.ok) {
      const items = (await searchRes.json()) as Array<{ syncedLyrics?: string | null }>;
      const match = items.find((i) => Boolean(i.syncedLyrics));
      if (match?.syncedLyrics) return parseSyncedLrc(match.syncedLyrics);
    }
  } catch {
    // Offline or blocked; gracefully fall back to empty lyrics
  }
  return [];
}

export type { AppleMusicKitInstance, SpotifyPlayerInstance };
