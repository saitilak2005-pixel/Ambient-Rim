import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  generatePkcePair,
  isValidApplePlaylistId,
  isValidSpotifyPlaylistId,
  isValidSpotifyUri,
  normalizeAppleArtworkUrl,
  parseCookieHeader,
  sanitizeSearchQuery,
  signAppleMusicDeveloperToken,
  validateCoverProxyUrl,
} from './src/server/authHelpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const SPOTIFY_COOKIE_NAME = 'ambient_spotify_sid';
const APPLE_COOKIE_NAME = 'ambient_apple_sid';

const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-email',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'streaming',
].join(' ');

interface SpotifySession {
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
  profile: {
    id: string;
    displayName: string;
    product: string;
    avatarUrl: string;
  };
}

interface AppleMusicSession {
  musicUserToken: string;
  storefront: string;
  connectedAtMs: number;
}

interface PendingOAuthState {
  createdAtMs: number;
  redirectUri: string;
  codeVerifier: string;
}

const spotifySessions = new Map<string, SpotifySession>();
const appleMusicSessions = new Map<string, AppleMusicSession>();
const pendingOAuthStates = new Map<string, PendingOAuthState>();

function getAppBaseUrl(): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL' && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  return `http://localhost:${PORT}`;
}

function getSpotifyRedirectUri(): string {
  return `${getAppBaseUrl()}/auth/spotify/callback`;
}

// Spotify PKCE works with SPOTIFY_CLIENT_ID alone (public PKCE) or with SPOTIFY_CLIENT_SECRET (confidential PKCE)
function isSpotifyConfigured(): boolean {
  return Boolean(process.env.SPOTIFY_CLIENT_ID?.trim());
}

function isAppleMusicConfigured(): boolean {
  return Boolean(
    process.env.APPLE_MUSIC_TEAM_ID?.trim() &&
      process.env.APPLE_MUSIC_KEY_ID?.trim() &&
      process.env.APPLE_MUSIC_PRIVATE_KEY?.trim()
  );
}

function getSpotifySessionId(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length >= 32) return bearer;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const fromCookie = cookies[SPOTIFY_COOKIE_NAME];
  return fromCookie && fromCookie.length >= 32 ? fromCookie : null;
}

function getAppleSessionId(req: Request): string | null {
  const headerToken = req.headers['x-apple-session'];
  if (typeof headerToken === 'string' && headerToken.trim().length >= 32) {
    return headerToken.trim();
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const fromCookie = cookies[APPLE_COOKIE_NAME];
  return fromCookie && fromCookie.length >= 32 ? fromCookie : null;
}

function requireCsrfGuardForMutation(req: Request, res: Response, next: NextFunction): void {
  const hasCustomHeader = req.headers['x-requested-with'] === 'AmbientRim';
  const authHeader = req.headers.authorization;
  const hasBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ');
  if (hasCustomHeader || hasBearer) {
    next();
    return;
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host === host) {
        next();
        return;
      }
    } catch {
      // Invalid origin rejected below
    }
  }

  res.status(403).json({ error: 'Cross-origin request rejected' });
}

function cleanupExpiredStates(): void {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [key, value] of pendingOAuthStates.entries()) {
    if (value.createdAtMs < cutoff) {
      pendingOAuthStates.delete(key);
    }
  }
}

async function ensureFreshSpotifyToken(sessionId: string): Promise<SpotifySession | null> {
  const session = spotifySessions.get(sessionId);
  if (!session) return null;

  if (Date.now() < session.expiresAtMs - 60_000) {
    return session;
  }

  if (!session.refreshToken || !isSpotifyConfigured()) {
    return session;
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID!.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: clientId,
  });

  if (clientSecret) {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
  }

  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers,
    body,
  });

  if (!resp.ok) {
    spotifySessions.delete(sessionId);
    return null;
  }

  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };

  if (!data.access_token) {
    spotifySessions.delete(sessionId);
    return null;
  }

  session.accessToken = data.access_token;
  if (data.refresh_token) session.refreshToken = data.refresh_token;
  session.expiresAtMs = Date.now() + (data.expires_in ?? 3600) * 1000;
  return session;
}

function appendSetCookie(res: Response, cookieStr: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

function setSessionCookie(res: Response, name: string, value: string, maxAgeSec = 86400): void {
  appendSetCookie(
    res,
    `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`
  );
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function mintAppleDevToken(): string {
  return signAppleMusicDeveloperToken(
    process.env.APPLE_MUSIC_TEAM_ID!.trim(),
    process.env.APPLE_MUSIC_KEY_ID!.trim(),
    process.env.APPLE_MUSIC_PRIVATE_KEY!.trim()
  );
}

async function createAppServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  // 1. Authenticated Session Status for Spotify & Apple Music
  app.get('/api/auth/status', async (req: Request, res: Response) => {
    const spSid = getSpotifySessionId(req);
    const spotifySession = spSid ? await ensureFreshSpotifyToken(spSid) : null;

    const apSid = getAppleSessionId(req);
    const appleSession = apSid ? appleMusicSessions.get(apSid) ?? null : null;

    res.json({
      spotify: {
        configured: isSpotifyConfigured(),
        connected: Boolean(spotifySession),
        profile: spotifySession?.profile ?? null,
      },
      appleMusic: {
        configured: isAppleMusicConfigured(),
        connected: Boolean(appleSession),
        storefront: appleSession?.storefront ?? null,
      },
    });
  });

  // 2. Spotify OAuth 2.0 Authorization Code + PKCE URL Generator
  app.get('/api/auth/spotify/url', (_req: Request, res: Response) => {
    if (!isSpotifyConfigured()) {
      res.status(200).json({
        configured: false,
        url: null,
        error: 'Spotify sign-in is not yet enabled on this server.',
      });
      return;
    }

    cleanupExpiredStates();
    const state = crypto.randomBytes(24).toString('hex');
    const { verifier, challenge } = generatePkcePair();
    const redirectUri = getSpotifyRedirectUri();

    pendingOAuthStates.set(state, {
      createdAtMs: Date.now(),
      redirectUri,
      codeVerifier: verifier,
    });

    const params = new URLSearchParams({
      client_id: process.env.SPOTIFY_CLIENT_ID!.trim(),
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: SPOTIFY_SCOPES,
      state,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      show_dialog: 'true',
    });

    res.json({
      url: `https://accounts.spotify.com/authorize?${params.toString()}`,
    });
  });

  // 3. Spotify OAuth Callback (handles both trailing-slash variants)
  const spotifyCallbackHandler = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const authError = typeof req.query.error === 'string' ? req.query.error : '';

    const sendPopupResult = (payload: Record<string, unknown>, statusCode = 200) => {
      res.status(statusCode).type('html').send(`<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Spotify Sign-In</title></head>
  <body style="background:#000;color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
    <p>Completing Spotify sign-in…</p>
    <script>
      (function() {
        var payload = ${safeInlineJson(payload)};
        if (window.opener) {
          window.opener.postMessage(payload, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`);
    };

    if (authError) {
      sendPopupResult({ type: 'SPOTIFY_OAUTH_ERROR', error: 'Spotify authorization was cancelled.' }, 400);
      return;
    }

    const pending = state ? pendingOAuthStates.get(state) : undefined;
    if (!code || !pending) {
      sendPopupResult({ type: 'SPOTIFY_OAUTH_ERROR', error: 'Login session expired. Please try again.' }, 400);
      return;
    }
    pendingOAuthStates.delete(state);

    if (!isSpotifyConfigured()) {
      sendPopupResult({ type: 'SPOTIFY_OAUTH_ERROR', error: 'Spotify login is not enabled.' }, 503);
      return;
    }

    try {
      const clientId = process.env.SPOTIFY_CLIENT_ID!.trim();
      const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
      const headers: Record<string, string> = {
        'Content-Type': 'application/x-www-form-urlencoded',
      };
      const formBody = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: pending.redirectUri,
        client_id: clientId,
        code_verifier: pending.codeVerifier,
      });

      if (clientSecret) {
        headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
      }

      const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers,
        body: formBody,
      });

      if (!tokenRes.ok) {
        sendPopupResult({ type: 'SPOTIFY_OAUTH_ERROR', error: 'Could not complete Spotify sign-in.' }, 400);
        return;
      }

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };

      if (!tokenJson.access_token) {
        sendPopupResult({ type: 'SPOTIFY_OAUTH_ERROR', error: 'Spotify returned no access token.' }, 400);
        return;
      }

      const meRes = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });

      const meJson = meRes.ok
        ? ((await meRes.json()) as {
            id?: string;
            display_name?: string;
            product?: string;
            images?: Array<{ url?: string }>;
          })
        : {};

      const sessionId = crypto.randomBytes(32).toString('hex');
      const profile = {
        id: meJson.id ?? 'spotify-user',
        displayName: meJson.display_name ?? 'Spotify Listener',
        product: meJson.product ?? 'free',
        avatarUrl: meJson.images?.[0]?.url ?? '',
      };

      spotifySessions.set(sessionId, {
        accessToken: tokenJson.access_token,
        refreshToken: tokenJson.refresh_token ?? '',
        expiresAtMs: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
        profile,
      });

      setSessionCookie(res, SPOTIFY_COOKIE_NAME, sessionId, 86400);
      sendPopupResult({
        type: 'SPOTIFY_OAUTH_SUCCESS',
        sessionToken: sessionId,
        profile,
      });
    } catch {
      sendPopupResult({ type: 'SPOTIFY_OAUTH_ERROR', error: 'Unexpected sign-in error.' }, 500);
    }
  };

  app.get(['/auth/spotify/callback', '/auth/spotify/callback/'], spotifyCallbackHandler);

  app.post('/api/auth/spotify/disconnect', requireCsrfGuardForMutation, (req: Request, res: Response) => {
    const sid = getSpotifySessionId(req);
    if (sid) spotifySessions.delete(sid);
    setSessionCookie(res, SPOTIFY_COOKIE_NAME, '', 0);
    res.json({ disconnected: true });
  });

  // 4. Spotify User Session Endpoints (SDK Token, Playlists, Tracks, Search, Currently Playing, Playback)
  app.get('/api/spotify/sdk-token', async (req: Request, res: Response) => {
    const sid = getSpotifySessionId(req);
    const session = sid ? await ensureFreshSpotifyToken(sid) : null;
    if (!session) {
      res.status(401).json({ error: 'Not signed in to Spotify' });
      return;
    }
    res.json({ accessToken: session.accessToken, product: session.profile.product });
  });

  app.get('/api/spotify/playlists', async (req: Request, res: Response) => {
    const sid = getSpotifySessionId(req);
    const session = sid ? await ensureFreshSpotifyToken(sid) : null;
    if (!session) {
      res.status(401).json({ error: 'Sign in with Spotify first' });
      return;
    }

    try {
      const apiRes = await fetch('https://api.spotify.com/v1/me/playlists?limit=50', {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: 'Could not sync Spotify playlists' });
        return;
      }

      const data = (await apiRes.json()) as {
        items?: Array<{
          id: string;
          name: string;
          uri: string;
          images?: Array<{ url: string }>;
          tracks?: { total: number };
          owner?: { display_name?: string };
        }>;
      };

      res.json({
        playlists: (data.items ?? []).map((pl) => ({
          id: pl.id,
          provider: 'spotify' as const,
          name: pl.name,
          uri: pl.uri,
          trackCount: pl.tracks?.total ?? 0,
          owner: pl.owner?.display_name ?? 'Spotify',
          coverUrl: pl.images?.[0]?.url ?? '',
        })),
      });
    } catch {
      res.status(502).json({ error: 'Spotify API unreachable' });
    }
  });

  app.get('/api/spotify/playlists/:playlistId/tracks', async (req: Request, res: Response) => {
    const sid = getSpotifySessionId(req);
    const session = sid ? await ensureFreshSpotifyToken(sid) : null;
    if (!session) {
      res.status(401).json({ error: 'Sign in with Spotify first' });
      return;
    }

    const playlistId = req.params.playlistId ?? '';
    if (!isValidSpotifyPlaylistId(playlistId)) {
      res.status(400).json({ error: 'Invalid playlist ID' });
      return;
    }

    try {
      const apiRes = await fetch(
        `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/tracks?limit=50`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: 'Could not load playlist tracks' });
        return;
      }

      const data = (await apiRes.json()) as {
        items?: Array<{
          track?: {
            id?: string;
            uri?: string;
            name?: string;
            duration_ms?: number;
            preview_url?: string | null;
            artists?: Array<{ name?: string }>;
            album?: { name?: string; images?: Array<{ url?: string }> };
          } | null;
        }>;
      };

      const tracks = (data.items ?? [])
        .map((item) => item.track)
        .filter((t): t is NonNullable<typeof t> => Boolean(t && t.id && t.name))
        .map((t) => ({
          id: t.id!,
          provider: 'spotify' as const,
          uri: t.uri ?? `spotify:track:${t.id}`,
          title: t.name!,
          artist: (t.artists ?? []).map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist',
          album: t.album?.name ?? '',
          durationSec: Math.max(1, Math.round((t.duration_ms ?? 180_000) / 1000)),
          coverUrl: t.album?.images?.[0]?.url ?? '',
          previewUrl: t.preview_url ?? null,
        }));

      res.json({ tracks });
    } catch {
      res.status(502).json({ error: 'Spotify API unreachable' });
    }
  });

  app.get('/api/spotify/search', async (req: Request, res: Response) => {
    const sid = getSpotifySessionId(req);
    const session = sid ? await ensureFreshSpotifyToken(sid) : null;
    if (!session) {
      res.status(401).json({ error: 'Sign in with Spotify first' });
      return;
    }

    const q = sanitizeSearchQuery(req.query.q);
    if (!q) {
      res.json({ tracks: [] });
      return;
    }

    try {
      const apiRes = await fetch(
        `https://api.spotify.com/v1/search?type=track&limit=15&q=${encodeURIComponent(q)}`,
        { headers: { Authorization: `Bearer ${session.accessToken}` } }
      );
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: 'Spotify search failed' });
        return;
      }

      const data = (await apiRes.json()) as {
        tracks?: {
          items?: Array<{
            id?: string;
            uri?: string;
            name?: string;
            duration_ms?: number;
            preview_url?: string | null;
            artists?: Array<{ name?: string }>;
            album?: { name?: string; images?: Array<{ url?: string }> };
          }>;
        };
      };

      const tracks = (data.tracks?.items ?? [])
        .filter((t) => Boolean(t.id && t.name))
        .map((t) => ({
          id: t.id!,
          provider: 'spotify' as const,
          uri: t.uri ?? `spotify:track:${t.id}`,
          title: t.name!,
          artist: (t.artists ?? []).map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist',
          album: t.album?.name ?? '',
          durationSec: Math.max(1, Math.round((t.duration_ms ?? 180_000) / 1000)),
          coverUrl: t.album?.images?.[0]?.url ?? '',
          previewUrl: t.preview_url ?? null,
        }));

      res.json({ tracks });
    } catch {
      res.status(502).json({ error: 'Spotify API unreachable' });
    }
  });

  app.get('/api/spotify/currently-playing', async (req: Request, res: Response) => {
    const sid = getSpotifySessionId(req);
    const session = sid ? await ensureFreshSpotifyToken(sid) : null;
    if (!session) {
      res.status(401).json({ error: 'Sign in with Spotify first' });
      return;
    }

    try {
      const apiRes = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });

      if (apiRes.status === 204 || !apiRes.ok) {
        res.json({ active: false, track: null });
        return;
      }

      const data = (await apiRes.json()) as {
        is_playing?: boolean;
        progress_ms?: number;
        item?: {
          id?: string;
          uri?: string;
          name?: string;
          duration_ms?: number;
          preview_url?: string | null;
          artists?: Array<{ name?: string }>;
          album?: { name?: string; images?: Array<{ url?: string }> };
        } | null;
      };

      if (!data.item?.id || !data.item.name) {
        res.json({ active: false, track: null });
        return;
      }

      res.json({
        active: true,
        isPlaying: Boolean(data.is_playing),
        positionSec: (data.progress_ms ?? 0) / 1000,
        track: {
          id: data.item.id,
          provider: 'spotify' as const,
          uri: data.item.uri ?? `spotify:track:${data.item.id}`,
          title: data.item.name,
          artist: (data.item.artists ?? []).map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist',
          album: data.item.album?.name ?? '',
          durationSec: Math.max(1, Math.round((data.item.duration_ms ?? 180_000) / 1000)),
          coverUrl: data.item.album?.images?.[0]?.url ?? '',
          previewUrl: data.item.preview_url ?? null,
        },
      });
    } catch {
      res.status(502).json({ active: false, track: null });
    }
  });

  app.post('/api/spotify/play', requireCsrfGuardForMutation, async (req: Request, res: Response) => {
    const sid = getSpotifySessionId(req);
    const session = sid ? await ensureFreshSpotifyToken(sid) : null;
    if (!session) {
      res.status(401).json({ error: 'Sign in with Spotify first' });
      return;
    }

    const { uri, contextUri, deviceId } = (req.body ?? {}) as {
      uri?: string;
      contextUri?: string;
      deviceId?: string;
    };

    if (uri && !isValidSpotifyUri(uri)) {
      res.status(400).json({ error: 'Invalid Spotify track URI' });
      return;
    }
    if (contextUri && !isValidSpotifyUri(contextUri)) {
      res.status(400).json({ error: 'Invalid Spotify context URI' });
      return;
    }

    const query =
      typeof deviceId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(deviceId)
        ? `?device_id=${encodeURIComponent(deviceId)}`
        : '';

    const body: Record<string, unknown> = {};
    if (contextUri && uri) {
      body.context_uri = contextUri;
      body.offset = { uri };
    } else if (uri) {
      body.uris = [uri];
    }

    try {
      const apiRes = await fetch(`https://api.spotify.com/v1/me/player/play${query}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (apiRes.status === 204 || apiRes.ok) {
        res.json({ started: true });
        return;
      }

      res.status(apiRes.status).json({
        started: false,
        error:
          apiRes.status === 403
            ? 'Spotify Premium is required for direct playback; falling back to preview audio.'
            : 'No active Spotify playback device found.',
      });
    } catch {
      res.status(502).json({ started: false, error: 'Spotify playback request failed' });
    }
  });

  app.post('/api/spotify/control', requireCsrfGuardForMutation, async (req: Request, res: Response) => {
    const sid = getSpotifySessionId(req);
    const session = sid ? await ensureFreshSpotifyToken(sid) : null;
    if (!session) {
      res.status(401).json({ error: 'Sign in with Spotify first' });
      return;
    }

    const { action, positionMs } = (req.body ?? {}) as { action?: string; positionMs?: number };
    const endpointMap: Record<string, { method: string; url: string }> = {
      play: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/play' },
      pause: { method: 'PUT', url: 'https://api.spotify.com/v1/me/player/pause' },
      next: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/next' },
      previous: { method: 'POST', url: 'https://api.spotify.com/v1/me/player/previous' },
    };

    let target = action ? endpointMap[action] : undefined;
    if (action === 'seek' && typeof positionMs === 'number' && Number.isFinite(positionMs)) {
      const clampedMs = Math.max(0, Math.round(positionMs));
      target = {
        method: 'PUT',
        url: `https://api.spotify.com/v1/me/player/seek?position_ms=${clampedMs}`,
      };
    }

    if (!target) {
      res.status(400).json({ error: 'Unsupported control action' });
      return;
    }

    try {
      const apiRes = await fetch(target.url, {
        method: target.method,
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      res.status(apiRes.ok || apiRes.status === 204 ? 200 : apiRes.status).json({ ok: apiRes.ok || apiRes.status === 204 });
    } catch {
      res.status(502).json({ ok: false });
    }
  });

  // 5. Apple Music User Authentication (MusicKit JS Developer Token + Server-Side User Session)
  app.get('/api/apple-music/developer-token', (_req: Request, res: Response) => {
    if (!isAppleMusicConfigured()) {
      res.status(200).json({
        configured: false,
        developerToken: null,
        error: 'Apple Music sign-in is not yet enabled on this server.',
      });
      return;
    }

    try {
      res.json({ configured: true, developerToken: mintAppleDevToken() });
    } catch {
      res.status(500).json({ configured: false, error: 'Apple Music sign-in could not be initialized.' });
    }
  });

  app.post('/api/auth/apple-music/session', requireCsrfGuardForMutation, async (req: Request, res: Response) => {
    if (!isAppleMusicConfigured()) {
      res.status(503).json({ error: 'Apple Music sign-in is not yet enabled on this server.' });
      return;
    }

    const { musicUserToken } = (req.body ?? {}) as { musicUserToken?: string };
    if (typeof musicUserToken !== 'string' || musicUserToken.trim().length < 20) {
      res.status(400).json({ error: 'Invalid Apple Music user authorization token.' });
      return;
    }

    // Verify token and detect user's storefront via Apple Music API
    let storefront = 'us';
    try {
      const devToken = mintAppleDevToken();
      const sfRes = await fetch('https://api.music.apple.com/v1/me/storefront', {
        headers: {
          Authorization: `Bearer ${devToken}`,
          'Music-User-Token': musicUserToken.trim(),
        },
      });
      if (!sfRes.ok) {
        res.status(401).json({ error: 'Apple Music session could not be verified.' });
        return;
      }
      const sfJson = (await sfRes.json()) as { data?: Array<{ id?: string }> };
      if (sfJson.data?.[0]?.id) storefront = sfJson.data[0].id;
    } catch {
      res.status(502).json({ error: 'Apple Music verification failed.' });
      return;
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    appleMusicSessions.set(sessionId, {
      musicUserToken: musicUserToken.trim(),
      storefront,
      connectedAtMs: Date.now(),
    });

    setSessionCookie(res, APPLE_COOKIE_NAME, sessionId, 86400);
    res.json({ connected: true, sessionToken: sessionId, storefront });
  });

  app.post('/api/auth/apple-music/disconnect', requireCsrfGuardForMutation, (req: Request, res: Response) => {
    const sid = getAppleSessionId(req);
    if (sid) appleMusicSessions.delete(sid);
    setSessionCookie(res, APPLE_COOKIE_NAME, '', 0);
    res.json({ disconnected: true });
  });

  // 6. Authenticated Apple Music User Library Playlists, Tracks & Search
  app.get('/api/apple-music/playlists', async (req: Request, res: Response) => {
    const sid = getAppleSessionId(req);
    const session = sid ? appleMusicSessions.get(sid) ?? null : null;
    if (!session || !isAppleMusicConfigured()) {
      res.status(401).json({ error: 'Sign in with Apple Music first' });
      return;
    }

    try {
      const apiRes = await fetch('https://api.music.apple.com/v1/me/library/playlists?limit=50', {
        headers: {
          Authorization: `Bearer ${mintAppleDevToken()}`,
          'Music-User-Token': session.musicUserToken,
        },
      });
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: 'Could not sync Apple Music playlists' });
        return;
      }

      const data = (await apiRes.json()) as {
        data?: Array<{
          id: string;
          attributes?: { name?: string; artwork?: { url?: string } };
        }>;
      };

      res.json({
        playlists: (data.data ?? []).map((pl) => ({
          id: pl.id,
          provider: 'apple-music' as const,
          name: pl.attributes?.name ?? 'Apple Music Playlist',
          uri: pl.id,
          trackCount: 0,
          owner: 'Apple Music',
          coverUrl: normalizeAppleArtworkUrl(pl.attributes?.artwork?.url ?? '', 400),
        })),
      });
    } catch {
      res.status(502).json({ error: 'Apple Music API unreachable' });
    }
  });

  app.get('/api/apple-music/playlists/:playlistId/tracks', async (req: Request, res: Response) => {
    const sid = getAppleSessionId(req);
    const session = sid ? appleMusicSessions.get(sid) ?? null : null;
    if (!session || !isAppleMusicConfigured()) {
      res.status(401).json({ error: 'Sign in with Apple Music first' });
      return;
    }

    const playlistId = req.params.playlistId ?? '';
    if (!isValidApplePlaylistId(playlistId)) {
      res.status(400).json({ error: 'Invalid Apple Music playlist ID' });
      return;
    }

    try {
      const apiRes = await fetch(
        `https://api.music.apple.com/v1/me/library/playlists/${encodeURIComponent(playlistId)}/tracks?limit=50`,
        {
          headers: {
            Authorization: `Bearer ${mintAppleDevToken()}`,
            'Music-User-Token': session.musicUserToken,
          },
        }
      );
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: 'Could not load Apple Music playlist tracks' });
        return;
      }

      const data = (await apiRes.json()) as {
        data?: Array<{
          id: string;
          attributes?: {
            name?: string;
            artistName?: string;
            albumName?: string;
            durationInMillis?: number;
            artwork?: { url?: string };
            playParams?: { catalogId?: string; id?: string };
          };
        }>;
      };

      res.json({
        tracks: (data.data ?? []).map((item) => ({
          id: item.attributes?.playParams?.catalogId ?? item.attributes?.playParams?.id ?? item.id,
          provider: 'apple-music' as const,
          uri: item.attributes?.playParams?.catalogId ?? item.id,
          title: item.attributes?.name ?? 'Unknown Track',
          artist: item.attributes?.artistName ?? 'Unknown Artist',
          album: item.attributes?.albumName ?? '',
          durationSec: Math.max(1, Math.round((item.attributes?.durationInMillis ?? 180_000) / 1000)),
          coverUrl: normalizeAppleArtworkUrl(item.attributes?.artwork?.url ?? '', 500),
          previewUrl: null,
        })),
      });
    } catch {
      res.status(502).json({ error: 'Apple Music API unreachable' });
    }
  });

  app.get('/api/apple-music/search', async (req: Request, res: Response) => {
    const sid = getAppleSessionId(req);
    const session = sid ? appleMusicSessions.get(sid) ?? null : null;
    if (!session || !isAppleMusicConfigured()) {
      res.status(401).json({ error: 'Sign in with Apple Music first' });
      return;
    }

    const q = sanitizeSearchQuery(req.query.q);
    if (!q) {
      res.json({ tracks: [] });
      return;
    }

    try {
      const sf = encodeURIComponent(session.storefront || 'us');
      const apiRes = await fetch(
        `https://api.music.apple.com/v1/catalog/${sf}/search?types=songs&limit=15&term=${encodeURIComponent(q)}`,
        {
          headers: {
            Authorization: `Bearer ${mintAppleDevToken()}`,
            'Music-User-Token': session.musicUserToken,
          },
        }
      );
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: 'Apple Music search failed' });
        return;
      }

      const data = (await apiRes.json()) as {
        results?: {
          songs?: {
            data?: Array<{
              id: string;
              attributes?: {
                name?: string;
                artistName?: string;
                albumName?: string;
                durationInMillis?: number;
                artwork?: { url?: string };
              };
            }>;
          };
        };
      };

      res.json({
        tracks: (data.results?.songs?.data ?? []).map((item) => ({
          id: item.id,
          provider: 'apple-music' as const,
          uri: item.id,
          title: item.attributes?.name ?? 'Unknown Track',
          artist: item.attributes?.artistName ?? 'Unknown Artist',
          album: item.attributes?.albumName ?? '',
          durationSec: Math.max(1, Math.round((item.attributes?.durationInMillis ?? 180_000) / 1000)),
          coverUrl: normalizeAppleArtworkUrl(item.attributes?.artwork?.url ?? '', 500),
          previewUrl: null,
        })),
      });
    } catch {
      res.status(502).json({ error: 'Apple Music API unreachable' });
    }
  });

  // 7. Strict SSRF-Safe Album Cover Proxy for 48x48 Canvas Color Extraction
  app.get('/api/cover-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const validated = validateCoverProxyUrl(rawUrl);
    if (!validated) {
      res.status(400).json({ error: 'Disallowed cover art URL' });
      return;
    }

    try {
      const upstream = await fetch(validated.toString(), { redirect: 'error' });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }

      const contentType = upstream.headers.get('content-type') ?? 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        res.status(415).end();
        return;
      }

      const arrayBuffer = await upstream.arrayBuffer();
      if (arrayBuffer.byteLength > 3 * 1024 * 1024) {
        res.status(413).end();
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(arrayBuffer));
    } catch {
      res.status(502).end();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Production build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ambient Rim server listening on http://0.0.0.0:${PORT}`);
  });
}

void createAppServer();
