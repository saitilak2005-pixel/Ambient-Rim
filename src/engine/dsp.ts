export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface KineticWordReveal {
  activeIndex: number;
  activeLine: LyricLine | null;
  lineProgress: number;
  words: string[];
  revealedFloat: number;
  activeWordIndex: number;
}

export interface BassSmootherState {
  smoothed: number;
  previous: number;
  beatPulse: number;
  history: number[];
}

export interface VibrantColorPair {
  primary: string;
  secondary: string;
}

const HISTORY_LENGTH = 16;

export function createBassSmootherState(): BassSmootherState {
  return {
    smoothed: 0,
    previous: 0,
    beatPulse: 0,
    history: [],
  };
}

/**
 * Computes a 1024-point Hamming-windowed radix-2 Cooley-Tukey FFT magnitude spectrum
 * mirroring AudioBeatAnalyzer.cs on Windows.
 */
export function computeMagnitudeSpectrum(samples: Float32Array): Float32Array {
  const n = samples.length;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const hamming = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1));
    real[i] = samples[i] * hamming;
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
    }
  }

  // Iterative radix-2 butterflies
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wStepR = Math.cos(angle);
    const wStepI = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wr = 1;
      let wi = 0;
      for (let k = 0; k < half; k++) {
        const uR = real[i + k];
        const uI = imag[i + k];
        const vR = real[i + k + half] * wr - imag[i + k + half] * wi;
        const vI = real[i + k + half] * wi + imag[i + k + half] * wr;

        real[i + k] = uR + vR;
        imag[i + k] = uI + vI;
        real[i + k + half] = uR - vR;
        imag[i + k + half] = uI - vI;

        const nextWr = wr * wStepR - wi * wStepI;
        wi = wr * wStepI + wi * wStepR;
        wr = nextWr;
      }
    }
  }

  const halfN = n >> 1;
  const magnitudes = new Float32Array(halfN);
  const scale = 2 / n;
  for (let i = 0; i < halfN; i++) {
    magnitudes[i] = Math.hypot(real[i], imag[i]) * scale;
  }
  return magnitudes;
}

/**
 * Isolates low-end bass energy between 20 Hz and 150 Hz with extra emphasis on the 45-105 Hz kick pocket.
 */
export function extractBassEnergy(
  magnitudes: Float32Array,
  sampleRate: number,
  fftSize: number
): number {
  const hzPerBin = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(20 / hzPerBin));
  const maxBin = Math.min(magnitudes.length - 1, Math.ceil(150 / hzPerBin));

  let weightedSum = 0;
  let count = 0;
  for (let b = minBin; b <= maxBin; b++) {
    const freq = b * hzPerBin;
    const weight = freq >= 45 && freq <= 105 ? 1.25 : 0.9;
    weightedSum += magnitudes[b] * weight;
    count++;
  }
  return count > 0 ? weightedSum / count : 0;
}

/**
 * Adaptive 16-frame rolling-baseline spectral flux onset detector + fast-attack / smooth-decay smoother.
 * Produces crisp, beat-locked pulses that fire on true musical kicks and bass transients.
 */
export function stepBassSmoother(
  prev: BassSmootherState,
  rawBass: number,
  sensitivity: number
): BassSmootherState {
  const scaled = Math.min(1, Math.max(0, rawBass * 4.4 * Math.max(0.3, sensitivity)));

  const history = prev.history.length >= HISTORY_LENGTH
    ? [...prev.history.slice(prev.history.length - HISTORY_LENGTH + 1), scaled]
    : [...prev.history, scaled];

  const historyMean =
    prev.history.length > 0
      ? prev.history.reduce((sum, v) => sum + v, 0) / prev.history.length
      : scaled * 0.85;

  const alpha = scaled > prev.smoothed ? 0.50 : 0.15;
  const smoothed = Math.min(1, Math.max(0, prev.smoothed + (scaled - prev.smoothed) * alpha));

  const fluxAboveBaseline = Math.max(0, scaled - historyMean * 1.18);
  const derivative = Math.max(0, scaled - prev.previous);
  const onset = Math.min(1, Math.max(0, fluxAboveBaseline * 2.8 + derivative * 1.55));

  const beatPulse =
    onset > prev.beatPulse
      ? prev.beatPulse + (onset - prev.beatPulse) * 0.74
      : prev.beatPulse * 0.83;

  return {
    smoothed: smoothed < 0.002 ? 0 : smoothed,
    previous: scaled,
    beatPulse: beatPulse < 0.002 ? 0 : Math.min(1, beatPulse),
    history,
  };
}

const JUNK_TAG_REGEX =
  /[\(\[\{]\s*(?:(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|visualizer)|hd|4k|uhd|8k|remaster(?:ed)?(?:\s*\d{4})?|live(?:\s+at[^)\]\}]*)?|lyrics?|audio|explicit|clean|radio\s*edit|extended(?:\s*mix)?|hq)\s*)+[\)\]\}]/gi;

const FEATURING_REGEX =
  /(?:\s*[\(\[]\s*(?:ft\.?|feat\.?|featuring)\b[^)\]]*[\)\]]|\s+(?:ft\.?|feat\.?|featuring)\b[^)\]\-–—|]+)/gi;

const TRAILING_TAG_REGEX =
  /\s*[-–—|]\s*(?:official\s*(?:video|audio)|4k|hd|remastered(?:\s*\d{4})?|lyrics?)\s*$/gi;

export function cleanTrackTitle(rawTitle: string): string {
  if (!rawTitle.trim()) return '';
  let cleaned = rawTitle.replace(JUNK_TAG_REGEX, ' ');
  cleaned = cleaned.replace(FEATURING_REGEX, ' ');
  cleaned = cleaned.replace(TRAILING_TAG_REGEX, '');
  cleaned = cleaned.replace(/\s{2,}/g, ' ').replace(/^[\s\-–—|]+|[\s\-–—|]+$/g, '');
  return cleaned || rawTitle.trim();
}

const LRC_TIMESTAMP_REGEX = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

export function parseSyncedLrc(lrc: string): LyricLine[] {
  const results: LyricLine[] = [];
  const rawLines = lrc.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const matches = [...rawLine.matchAll(LRC_TIMESTAMP_REGEX)];
    if (matches.length === 0) continue;

    const text = rawLine.replace(LRC_TIMESTAMP_REGEX, '').trim();
    if (!text) continue;

    for (const m of matches) {
      const minutes = parseInt(m[1], 10);
      const seconds = parseInt(m[2], 10);
      let millis = 0;
      if (m[3]) {
        if (m[3].length === 1) millis = parseInt(m[3], 10) * 100;
        else if (m[3].length === 2) millis = parseInt(m[3], 10) * 10;
        else millis = parseInt(m[3].slice(0, 3), 10);
      }
      results.push({
        timeSec: minutes * 60 + seconds + millis / 1000,
        text,
      });
    }
  }

  return results.sort((a, b) => a.timeSec - b.timeSec);
}

export function getActiveLyricIndex(
  lines: LyricLine[],
  positionSec: number,
  syncOffsetMs: number
): number {
  if (lines.length === 0) return -1;
  const adjusted = positionSec + syncOffsetMs / 1000;
  let low = 0;
  let high = lines.length - 1;
  let best = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeSec <= adjusted) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return best;
}

/**
 * Computes frame-accurate progressive word-by-word kinetic reveal synced across the active LRC line window.
 */
export function computeKineticWordReveal(
  lines: LyricLine[],
  positionSec: number,
  syncOffsetMs: number,
  trackDurationSec = 180
): KineticWordReveal {
  const activeIndex = getActiveLyricIndex(lines, positionSec, syncOffsetMs);
  if (activeIndex < 0) {
    return {
      activeIndex: -1,
      activeLine: null,
      lineProgress: 0,
      words: [],
      revealedFloat: 0,
      activeWordIndex: -1,
    };
  }

  const activeLine = lines[activeIndex];
  const words = activeLine.text.split(/\s+/).filter(Boolean);
  const adjusted = positionSec + syncOffsetMs / 1000;

  const lineStart = activeLine.timeSec;
  const nextStart =
    activeIndex + 1 < lines.length
      ? lines[activeIndex + 1].timeSec
      : Math.max(lineStart + 3.2, trackDurationSec);

  const span = Math.max(0.45, nextStart - lineStart);
  const lineProgress = Math.min(1, Math.max(0, (adjusted - lineStart) / span));
  const revealedFloat = Math.min(words.length, lineProgress * words.length * 1.18 + 0.65);
  const activeWordIndex =
    words.length > 0 ? Math.min(words.length - 1, Math.max(0, Math.floor(revealedFloat - 0.15))) : -1;

  return {
    activeIndex,
    activeLine,
    lineProgress,
    words,
    revealedFloat,
    activeWordIndex,
  };
}

export function rgbToHsl(rByte: number, gByte: number, bByte: number): [number, number, number] {
  const r = rByte / 255;
  const g = gByte / 255;
  const b = bByte / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (Math.abs(max - min) < 1e-4) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;

  return [h * 60, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(1, Math.max(0, s));
  const light = Math.min(1, Math.max(0, l));

  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;

  let r1 = 0, g1 = 0, b1 = 0;
  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  const toHex = (v: number) =>
    Math.min(255, Math.max(0, Math.round((v + m) * 255)))
      .toString(16)
      .padStart(2, '0');

  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`.toUpperCase();
}

export function hexToHsl(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return [35, 0.92, 0.52];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return [35, 0.92, 0.52];
  return rgbToHsl(r, g, b);
}

/**
 * Extracts two distinct vibrant neon colors (>= 48 deg hue separation) from downscaled RGBA pixel data,
 * filtering out muddy grays, blacks, and whites. Mirrors ColorExtractor.cs.
 */
export function extractVibrantPairFromRgba(
  rgba: Uint8ClampedArray,
  fallback: VibrantColorPair
): VibrantColorPair {
  const buckets = 36;
  const weights = new Float64Array(buckets);
  const sinSum = new Float64Array(buckets);
  const cosSum = new Float64Array(buckets);
  const satSum = new Float64Array(buckets);
  const lightSum = new Float64Array(buckets);

  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [h, s, l] = rgbToHsl(rgba[i], rgba[i + 1], rgba[i + 2]);
    if (s < 0.18 || l < 0.1 || l > 0.9) continue;

    const midWeight = Math.max(0.15, 1 - Math.abs(l - 0.52) * 1.45);
    const w = Math.max(0.05, s * s * midWeight);
    const bIdx = Math.min(buckets - 1, Math.floor((h % 360) / (360 / buckets)));
    const rad = (h * Math.PI) / 180;

    weights[bIdx] += w;
    sinSum[bIdx] += Math.sin(rad) * w;
    cosSum[bIdx] += Math.cos(rad) * w;
    satSum[bIdx] += s * w;
    lightSum[bIdx] += l * w;
  }

  let primaryIdx = -1;
  let bestPrimary = 0;
  for (let i = 0; i < buckets; i++) {
    if (weights[i] > bestPrimary) {
      bestPrimary = weights[i];
      primaryIdx = i;
    }
  }

  if (primaryIdx < 0 || bestPrimary <= 0.01) return fallback;

  const avgHue = (idx: number) => {
    const deg = (Math.atan2(sinSum[idx], cosSum[idx]) * 180) / Math.PI;
    return deg < 0 ? deg + 360 : deg;
  };
  const hueDelta = (a: number, b: number) => {
    const diff = Math.abs(a - b) % 360;
    return diff > 180 ? 360 - diff : diff;
  };

  const pHue = avgHue(primaryIdx);
  const pSat = satSum[primaryIdx] / bestPrimary;
  const pLight = lightSum[primaryIdx] / bestPrimary;

  let secondaryIdx = -1;
  let bestSecondary = 0;
  const minSecondaryWeight = bestPrimary * 0.18;
  for (let i = 0; i < buckets; i++) {
    if (i === primaryIdx || weights[i] < minSecondaryWeight) continue;
    if (hueDelta(pHue, avgHue(i)) >= 48 && weights[i] > bestSecondary) {
      bestSecondary = weights[i];
      secondaryIdx = i;
    }
  }

  const boost = (h: number, s: number, l: number) =>
    hslToHex(h, Math.min(0.98, Math.max(0.68, Math.max(s * 1.25, 0.74))), Math.min(0.62, Math.max(0.46, l)));

  const primary = boost(pHue, pSat, pLight);
  const secondary =
    secondaryIdx >= 0
      ? boost(avgHue(secondaryIdx), satSum[secondaryIdx] / bestSecondary, lightSum[secondaryIdx] / bestSecondary)
      : boost((pHue + 28) % 360, Math.max(0.78, pSat), 0.50);

  return { primary, secondary };
}

export type KineticThemeWorld = 'constellation' | 'editorial' | 'cinema' | 'impact' | 'wave';

export const KINETIC_THEME_ORDER: KineticThemeWorld[] = [
  'constellation',
  'editorial',
  'cinema',
  'impact',
  'wave',
];

/**
 * Selects the kinetic visual world that best matches a song's vocal cadence, extracted album color mood,
 * and lyric vocabulary. Mirrors KineticLyricsWindow.SelectBestThemeForSong in C#.
 */
export function selectBestKineticTheme(
  title: string,
  artist: string,
  lyrics: LyricLine[],
  primaryHex: string
): KineticThemeWorld {
  const scores: Record<KineticThemeWorld, number> = {
    constellation: 1,
    editorial: 1,
    cinema: 1,
    impact: 1,
    wave: 1,
  };

  // 1. Vocal cadence (words/sec)
  let sumRate = 0;
  let samples = 0;
  for (let i = 0; i < Math.min(lyrics.length - 1, 18); i++) {
    const dt = lyrics[i + 1].timeSec - lyrics[i].timeSec;
    if (dt < 0.8 || dt > 9.0) continue;
    const wc = lyrics[i].text.split(/\s+/).filter(Boolean).length;
    if (wc <= 0) continue;
    sumRate += wc / dt;
    samples++;
  }
  const wps = samples > 0 ? sumRate / samples : 0;
  if (wps >= 2.7) {
    scores.impact += 3.0;
    scores.editorial += 1.6;
  } else if (wps >= 1.85) {
    scores.editorial += 2.2;
    scores.wave += 2.0;
  } else if (wps > 0.1 && wps <= 1.35) {
    scores.constellation += 2.6;
    scores.cinema += 2.4;
  } else {
    scores.constellation += 1.6;
    scores.wave += 1.4;
  }

  // 2. Extracted album color hue & saturation
  const [hue, sat] = hexToHsl(primaryHex);
  if (hue >= 195 && hue <= 275) {
    scores.constellation += 2.1;
    scores.wave += 1.6;
  } else if (hue >= 275 && hue <= 345 && sat > 0.55) {
    scores.wave += 2.2;
    scores.impact += 1.4;
  } else if (hue >= 22 && hue <= 58) {
    scores.constellation += 1.5;
    scores.editorial += 1.8;
  } else if (hue < 22 || hue >= 345) {
    scores.impact += 1.8;
    scores.cinema += 1.4;
  } else {
    scores.wave += 2.1;
    scores.constellation += 1.3;
  }

  // 3. Mood keywords
  const sampleText = `${title} ${artist} ${lyrics.slice(0, 14).map((l) => l.text).join(' ')}`.toLowerCase();
  const countHits = (words: string[]) => words.reduce((acc, w) => acc + (sampleText.includes(w) ? 1 : 0), 0);

  scores.constellation += countHits(['night', 'star', 'moon', 'sky', 'dream', 'midnight', 'girl', 'eyes', 'dark', 'drift', 'alone', 'about']) * 0.75;
  scores.cinema += countHits(['love', 'heart', 'forever', 'tears', 'rain', 'memory', 'goodbye', 'stay', 'hold', 'velvet', 'soul', 'feel']) * 0.75;
  scores.impact += countHits(['fire', 'run', 'king', 'top', 'fast', 'drop', 'bass', 'loud', 'burn', 'wild', 'power', 'world']) * 0.75;
  scores.wave += countHits(['wave', 'ocean', 'tide', 'neon', 'light', 'glow', 'electric', 'dance', 'rhythm', 'horizon', 'emerald']) * 0.75;
  scores.editorial += countHits(['baby', 'yeah', 'tonight', 'party', 'groove', 'sweet', 'warm', 'glass', 'move', 'feeling']) * 0.75;

  // 4. Deterministic per-song tie-breaker
  let hash = 23;
  const key = `${title}|${artist}`;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  scores[KINETIC_THEME_ORDER[Math.abs(hash) % KINETIC_THEME_ORDER.length]] += 0.9;

  return KINETIC_THEME_ORDER.reduce((best, curr) => (scores[curr] > scores[best] ? curr : best), 'constellation');
}

export function formatTimeMMSS(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
