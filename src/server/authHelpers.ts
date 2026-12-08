import crypto from 'node:crypto';

const ALLOWED_COVER_HOSTS = new Set<string>([
  'i.scdn.co',
  'mosaic.scdn.co',
  'image-cdn-ak.spotifycdn.com',
  'image-cdn-fa.spotifycdn.com',
  'seeded-session-images.scdn.co',
  'lineup-images.scdn.co',
  'wrapped-images.spotifycdn.com',
  'is1-ssl.mzstatic.com',
  'is2-ssl.mzstatic.com',
  'is3-ssl.mzstatic.com',
  'is4-ssl.mzstatic.com',
  'is5-ssl.mzstatic.com',
]);

const SPOTIFY_PLAYLIST_ID_RE = /^[A-Za-z0-9]{10,40}$/;
const APPLE_PLAYLIST_ID_RE = /^[A-Za-z0-9._-]{4,64}$/;
const SPOTIFY_URI_RE = /^spotify:(?:track|playlist|album):[A-Za-z0-9]{10,40}$/;

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * Generates an RFC 7636 PKCE verifier and S256 code challenge for Spotify OAuth 2.0 user login.
 */
export function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = base64UrlEncode(crypto.randomBytes(48));
  const digest = crypto.createHash('sha256').update(verifier, 'ascii').digest();
  const challenge = base64UrlEncode(digest);
  return { verifier, challenge };
}

/**
 * Validates that an outbound cover image proxy URL is strictly HTTPS on an official
 * Spotify or Apple Music CDN host (blocks SSRF, private IPs, localhost, and non-CDN hosts).
 */
export function validateCoverProxyUrl(rawUrl: string): URL | null {
  if (!rawUrl || rawUrl.length > 1024) return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_COVER_HOSTS.has(host)) return null;

  return parsed;
}

export function isValidSpotifyPlaylistId(id: string): boolean {
  return SPOTIFY_PLAYLIST_ID_RE.test(id);
}

export function isValidApplePlaylistId(id: string): boolean {
  return APPLE_PLAYLIST_ID_RE.test(id);
}

export function isValidSpotifyUri(uri: string): boolean {
  return SPOTIFY_URI_RE.test(uri);
}

export function sanitizeSearchQuery(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120);
}

export function normalizeAppleArtworkUrl(templateUrl: string, size = 500): string {
  if (!templateUrl) return '';
  const clamped = Math.min(1200, Math.max(100, Math.round(size)));
  return templateUrl
    .replace(/\{w\}/g, String(clamped))
    .replace(/\{h\}/g, String(clamped))
    .replace(/\{f\}/g, 'jpg');
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Mints a standards-compliant Apple MusicKit Developer Token (ES256 JWT) using Node's native crypto.
 */
export function signAppleMusicDeveloperToken(
  teamId: string,
  keyId: string,
  privateKeyPem: string,
  nowSec = Math.floor(Date.now() / 1000)
): string {
  const normalizedPem = privateKeyPem.replace(/\\n/g, '\n').trim();
  const header = { alg: 'ES256', kid: keyId };
  const payload = {
    iss: teamId,
    iat: nowSec,
    exp: nowSec + 3600,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
  const signer = crypto.createSign('SHA256');
  signer.update(signingInput);
  signer.end();

  const signature = signer.sign({
    key: normalizedPem,
    dsaEncoding: 'ieee-p1363',
  });

  return `${signingInput}.${base64UrlEncode(signature)}`;
}
