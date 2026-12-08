import { LyricLine, parseSyncedLrc } from '../engine/dsp';
import { SynthTrackProfile } from '../engine/audioSynth';

export interface DemoTrack {
  id: string;
  rawTitle: string;
  artist: string;
  album: string;
  sourceApp: string;
  sourceProtocol: 'SMTC' | 'WASAPI Fallback';
  coverUrl: string;
  fallbackColors: { primary: string; secondary: string };
  synth: SynthTrackProfile;
  lrc: string;
  parsedLyrics: LyricLine[];
}

const RAW_TRACKS: Omit<DemoTrack, 'parsedLyrics'>[] = [
  {
    id: 'amber-drift',
    rawTitle: 'Amber Drift (Official Video) [4K Remastered] ft. Solis',
    artist: 'Kaelen Vey',
    album: 'Solar Frequencies',
    sourceApp: 'Spotify',
    sourceProtocol: 'SMTC',
    coverUrl: '/src/assets/images/album_solar_drift_1796722792543.jpg',
    fallbackColors: { primary: '#F59E0B', secondary: '#EA580C' },
    synth: {
      bpm: 112, // 1 bar = 2.1429s, 2 bars = 4.2857s -> lyrics locked to bar downbeats!
      rootMidi: 41,
      bassPattern: [0, -1, 0, 7, 3, -1, 5, 3, 0, -1, 0, 7, 10, -1, 7, 5],
      kickSteps: [0, 4, 8, 12, 14],
      snareSteps: [4, 12],
      chordIntervals: [0, 3, 7, 10],
      durationSec: 42.85,
    },
    lrc: `
[00:00.00] Warm light wraps the glass tonight
[00:04.29] Every kick drum moves the frame
[00:08.57] Golden waves across the edge
[00:12.86] Feel the bass pull through the dark
[00:17.14] Amber drift we never fade
[00:21.43] Sync the rhythm word by word
[00:25.71] Hold the skyline in the glow
[00:30.00] Turn the quiet room to fire
[00:34.29] Locked in tempo beat for beat
[00:38.57] Let the midnight horizon breathe
`,
  },
  {
    id: 'neon-horizon',
    rawTitle: 'Neon Horizon [Official Audio] (Extended Mix)',
    artist: 'Mira & The Prism',
    album: 'Cobalt Pulse',
    sourceApp: 'Apple Music',
    sourceProtocol: 'SMTC',
    coverUrl: '/src/assets/images/album_neon_horizon_1796722792351.jpg',
    fallbackColors: { primary: '#3B82F6', secondary: '#F43F5E' },
    synth: {
      bpm: 120, // 1 bar = 2.000s, 2 bars = 4.000s
      rootMidi: 45,
      bassPattern: [0, -1, 12, -1, 7, -1, 5, 3, 0, -1, 12, 7, 10, -1, 7, 5],
      kickSteps: [0, 4, 8, 12],
      snareSteps: [4, 12],
      chordIntervals: [0, 4, 7, 11],
      durationSec: 40,
    },
    lrc: `
[00:00.00] Cobalt glass and crimson light
[00:04.00] Racing through the midnight grid
[00:08.00] Every pulse ignites the rim
[00:12.00] Shadows bend around the beat
[00:16.00] Electric static in the air
[00:20.00] Watch the neon skyline glow
[00:24.00] Two tones colliding in the dark
[00:28.00] Never lose the frequency
[00:32.00] Higher till the edges shine
[00:36.00] Carry us beyond the horizon
`,
  },
  {
    id: 'emerald-tide',
    rawTitle: 'Emerald Tide (Live at Harbor) - HD',
    artist: 'Sora Takahashi',
    album: 'Tidal Glass',
    sourceApp: 'foobar2000',
    sourceProtocol: 'WASAPI Fallback',
    coverUrl: '/src/assets/images/album_emerald_tide_1796722792933.jpg',
    fallbackColors: { primary: '#10B981', secondary: '#F59E0B' },
    synth: {
      bpm: 100, // 1 bar = 2.400s, 2 bars = 4.800s
      rootMidi: 38,
      bassPattern: [0, -1, -1, 7, 0, -1, 5, -1, 3, -1, 7, -1, 10, -1, 7, 5],
      kickSteps: [0, 6, 8, 14],
      snareSteps: [4, 12],
      chordIntervals: [0, 3, 7, 14],
      durationSec: 48,
    },
    lrc: `
[00:00.00] Deep green currents beneath the surface
[00:04.80] Soft gold shimmer along the tide
[00:09.60] Slow sub bass rolls through the harbor
[00:14.40] Breathing light around the screen
[00:19.20] Drifting weightless in the echo
[00:24.00] Every ripple hits right on time
[00:28.80] Calm horizon glowing emerald
[00:33.60] Warm reflections never still
[00:38.40] Floating forward with the swell
[00:43.20] Until the open water sings
`,
  },
  {
    id: 'crimson-velvet',
    rawTitle: 'Crimson Velvet (feat. Aveline) [Lyrics]',
    artist: 'Nocturne District',
    album: 'Afterglow',
    sourceApp: 'YouTube (Chrome)',
    sourceProtocol: 'SMTC',
    coverUrl: '/src/assets/images/album_crimson_velvet_1796722795084.jpg',
    fallbackColors: { primary: '#F43F5E', secondary: '#8B5CF6' },
    synth: {
      bpm: 116, // 1 bar = 2.069s, 2 bars = 4.138s
      rootMidi: 40,
      bassPattern: [0, -1, 0, 3, 7, -1, 5, 3, 0, -1, 0, 10, 7, -1, 5, 3],
      kickSteps: [0, 4, 8, 11, 12],
      snareSteps: [4, 12],
      chordIntervals: [0, 3, 7, 10],
      durationSec: 41.38,
    },
    lrc: `
[00:00.00] Velvet shadows kiss the neon
[00:04.14] Deep rose voltage in the dark
[00:08.28] Violet static starts to shimmer
[00:12.41] Feel the sub hit in your chest
[00:16.55] Slow motion lights trace the border
[00:20.69] Every word lands on the kick
[00:24.83] Crimson fever never sleeping
[00:28.97] Midnight dancing on the glass
[00:33.10] Stay inside the afterglow
[00:37.24] Till the final note dissolves
`,
  },
];

export const DEMO_TRACKS: DemoTrack[] = RAW_TRACKS.map((t) => ({
  ...t,
  parsedLyrics: parseSyncedLrc(t.lrc),
}));
