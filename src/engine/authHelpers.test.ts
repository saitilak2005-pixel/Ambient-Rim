import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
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
} from '../server/authHelpers.ts';

test('generatePkcePair creates RFC 7636 S256 verifier and matching challenge', () => {
  const { verifier, challenge } = generatePkcePair();
  assert.ok(verifier.length >= 43 && verifier.length <= 128);
  const expected = crypto
    .createHash('sha256')
    .update(verifier, 'ascii')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  assert.equal(challenge, expected);
});

test('validateCoverProxyUrl allows official Spotify and Apple Music CDNs and blocks SSRF targets', () => {
  assert.ok(validateCoverProxyUrl('https://i.scdn.co/image/ab67616d0000b273abc123'));
  assert.ok(validateCoverProxyUrl('https://is1-ssl.mzstatic.com/image/thumb/Music126/500x500bb.jpg'));

  assert.equal(validateCoverProxyUrl('http://i.scdn.co/image/abc'), null);
  assert.equal(validateCoverProxyUrl('https://127.0.0.1/secret'), null);
  assert.equal(validateCoverProxyUrl('https://169.254.169.254/latest/meta-data/'), null);
  assert.equal(validateCoverProxyUrl('https://localhost:3000/api/auth/status'), null);
  assert.equal(validateCoverProxyUrl('https://evil.example.com/cover.jpg'), null);
  assert.equal(validateCoverProxyUrl('javascript:alert(1)'), null);
});

test('signAppleMusicDeveloperToken produces a verifiable ES256 JWT', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const jwt = signAppleMusicDeveloperToken('TEAM123456', 'KEY9876543', pem, 1700000000);

  const parts = jwt.split('.');
  assert.equal(parts.length, 3);

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
    alg: string;
    kid: string;
  };
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
    iss: string;
    iat: number;
    exp: number;
  };

  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'KEY9876543');
  assert.equal(payload.iss, 'TEAM123456');
  assert.equal(payload.exp - payload.iat, 3600);

  const verifier = crypto.createVerify('SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const valid = verifier.verify(
    { key: publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(parts[2], 'base64url')
  );
  assert.equal(valid, true, 'ES256 signature must verify cleanly with public key');
});

test('Spotify/Apple IDs, URIs, search queries, artwork templates, and cookies validate safely', () => {
  assert.equal(isValidSpotifyPlaylistId('37i9dQZF1DXcBWIGoYBM5M'), true);
  assert.equal(isValidSpotifyPlaylistId('../etc/passwd'), false);

  assert.equal(isValidApplePlaylistId('p.V7VY2A1iP2k9X1'), true);
  assert.equal(isValidApplePlaylistId('p.bad/../../id'), false);

  assert.equal(isValidSpotifyUri('spotify:track:4cOdK2wGLETKBW3PvgPWqT'), true);
  assert.equal(isValidSpotifyUri('spotify:user:evil?redirect=1'), false);

  assert.equal(sanitizeSearchQuery('  Daft Punk\x00\n '), 'Daft Punk');
  assert.equal(sanitizeSearchQuery(123), '');

  assert.equal(
    normalizeAppleArtworkUrl('https://is1-ssl.mzstatic.com/image/{w}x{h}bb.{f}', 500),
    'https://is1-ssl.mzstatic.com/image/500x500bb.jpg'
  );

  const cookies = parseCookieHeader('ambient_spotify_sid=abc123; other=val%20ue');
  assert.equal(cookies.ambient_spotify_sid, 'abc123');
  assert.equal(cookies.other, 'val ue');
});
