import assert from 'node:assert/strict';
import test from 'node:test';
import {
  cleanTrackTitle,
  computeKineticWordReveal,
  computeMagnitudeSpectrum,
  createBassSmootherState,
  extractBassEnergy,
  extractVibrantPairFromRgba,
  getActiveLyricIndex,
  parseSyncedLrc,
  selectBestKineticTheme,
  stepBassSmoother,
} from './dsp.ts';
import { buildZipArchive, computeCrc32 } from './zipBuilder.ts';

test('FFT isolates 60 Hz kick bass over 2 kHz treble signal', () => {
  const sampleRate = 48000;
  const n = 1024;
  const bassPcm = new Float32Array(n);
  const treblePcm = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    bassPcm[i] = Math.sin((2 * Math.PI * 60 * i) / sampleRate);
    treblePcm[i] = Math.sin((2 * Math.PI * 2000 * i) / sampleRate);
  }

  const bassMag = computeMagnitudeSpectrum(bassPcm);
  const trebleMag = computeMagnitudeSpectrum(treblePcm);

  const lowEnergy = extractBassEnergy(bassMag, sampleRate, n);
  const highEnergy = extractBassEnergy(trebleMag, sampleRate, n);

  assert.ok(lowEnergy > 0.08, `Expected strong 60 Hz bass energy, got ${lowEnergy}`);
  assert.ok(lowEnergy > highEnergy * 10, `Expected bass band isolation (>10x treble)`);
});

test('Rolling-baseline spectral flux onset detector fires sharp pulse on bass hit', () => {
  let state = createBassSmootherState();

  // Warm up rolling history with steady quiet groove
  for (let i = 0; i < 16; i++) {
    state = stepBassSmoother(state, 0.04, 1.35);
  }
  const idlePulse = state.beatPulse;

  // Inject sudden kick transient
  const hitState = stepBassSmoother(state, 0.24, 1.35);
  assert.ok(
    hitState.beatPulse > idlePulse + 0.45,
    `Expected strong beat onset pulse on kick hit (idle=${idlePulse}, hit=${hitState.beatPulse})`
  );

  // Confirm smooth musical decay when kick ends
  const decayed = stepBassSmoother(hitState, 0.03, 1.35);
  assert.ok(decayed.beatPulse < hitState.beatPulse, 'Expected beat pulse to decay smoothly after transient');
});

test('cleanTrackTitle strips noisy tags while preserving words ending in ft like Drift', () => {
  assert.equal(
    cleanTrackTitle('Amber Drift (Official Video) [4K Remastered] ft. Nova'),
    'Amber Drift'
  );
  assert.equal(
    cleanTrackTitle('Solar Drift [Official Audio] - HD'),
    'Solar Drift'
  );
  assert.equal(
    cleanTrackTitle('Midnight City (Live at Red Rocks) (feat. Luna)'),
    'Midnight City'
  );
});

test('parseSyncedLrc, getActiveLyricIndex, and computeKineticWordReveal sync accurately with offset', () => {
  const lrc = `
[00:02.00] Golden light hits the edge
[00:06.00] Every bass drop moves the room
[00:10.5] Stay in perfect rhythm
`;
  const lines = parseSyncedLrc(lrc);
  assert.equal(lines.length, 3);
  assert.equal(lines[2].timeSec, 10.5);

  // At 5.8s with 0ms offset -> still line 0; with +300ms offset -> line 1
  assert.equal(getActiveLyricIndex(lines, 5.8, 0), 0);
  assert.equal(getActiveLyricIndex(lines, 5.8, 300), 1);

  // Word-by-word kinetic reveal progresses cleanly from first word to last word within line window
  const startReveal = computeKineticWordReveal(lines, 2.05, 0, 30);
  const midReveal = computeKineticWordReveal(lines, 4.0, 0, 30);
  const endReveal = computeKineticWordReveal(lines, 5.7, 0, 30);

  assert.equal(startReveal.activeIndex, 0);
  assert.equal(startReveal.words.length, 5);
  assert.equal(startReveal.activeWordIndex, 0);
  assert.ok(midReveal.activeWordIndex > startReveal.activeWordIndex);
  assert.equal(endReveal.activeWordIndex, 4);
});

test('extractVibrantPairFromRgba filters grays and picks two distinct vibrant hues', () => {
  const pixels = new Uint8ClampedArray(48 * 48 * 4);
  for (let i = 0; i < 48 * 48; i++) {
    const idx = i * 4;
    if (i < 900) {
      // Muddy gray (must be ignored)
      pixels[idx] = 120;
      pixels[idx + 1] = 122;
      pixels[idx + 2] = 119;
      pixels[idx + 3] = 255;
    } else if (i < 1700) {
      // Vibrant amber-orange
      pixels[idx] = 245;
      pixels[idx + 1] = 158;
      pixels[idx + 2] = 11;
      pixels[idx + 3] = 255;
    } else {
      // Vibrant cobalt blue (>150 deg away)
      pixels[idx] = 37;
      pixels[idx + 1] = 99;
      pixels[idx + 2] = 235;
      pixels[idx + 3] = 255;
    }
  }

  const pair = extractVibrantPairFromRgba(pixels, { primary: '#111111', secondary: '#222222' });
  assert.notEqual(pair.primary, '#111111');
  assert.notEqual(pair.secondary, '#222222');
  assert.notEqual(pair.primary, pair.secondary);
});

test('buildZipArchive emits valid PKZIP signatures and IEEE CRC32', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(computeCrc32(bytes), 0xcbf43926);

  const archive = buildZipArchive([
    { path: 'AmbientVisualizer/README.md', content: '# Test' },
    { path: 'AmbientVisualizer/App.xaml', content: '<Application />' },
  ]);

  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50, 'Missing PKZIP local header signature');
  assert.equal(
    view.getUint32(archive.length - 22, true),
    0x06054b50,
    'Missing PKZIP EOCD signature'
  );
  assert.equal(view.getUint16(archive.length - 12, true), 2, 'Expected 2 entries in archive');
});

test('selectBestKineticTheme chooses suited visual worlds for different songs', () => {
  const dreamyTheme = selectBestKineticTheme(
    'Midnight Stars',
    'Luna',
    [
      { timeSec: 0, text: 'Dreaming under midnight stars alone' },
      { timeSec: 5.5, text: 'She knows what I think about' },
      { timeSec: 11.2, text: 'Drift across the dark sky tonight' },
    ],
    '#3B82F6'
  );
  assert.equal(dreamyTheme, 'constellation');

  const highEnergyTheme = selectBestKineticTheme(
    'Top Of The World',
    'Blaze',
    [
      { timeSec: 0, text: 'Run fast feel the bass drop loud burn wild' },
      { timeSec: 1.8, text: 'Fire power king top of the world hit hard' },
      { timeSec: 3.6, text: 'Drop the bass loud fire burn wild run fast' },
    ],
    '#EF4444'
  );
  assert.equal(highEnergyTheme, 'impact');
});
