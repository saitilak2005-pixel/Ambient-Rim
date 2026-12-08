import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Flame, Heart, Music2, Sparkles, Wand2, Zap } from 'lucide-react';
import {
  computeKineticWordReveal,
  KINETIC_THEME_ORDER,
  KineticThemeWorld,
  LyricLine,
  selectBestKineticTheme,
} from '../engine/dsp';

export interface KineticLyricsHandle {
  updateMotion: (bass: number, beatPulse: number) => void;
}

interface KineticLyricsStageProps {
  lyrics: LyricLine[];
  positionSec: number;
  durationSec: number;
  syncOffsetMs: number;
  primaryColor: string;
  secondaryColor: string;
  trackTitle: string;
  artist: string;
  isPlaying: boolean;
}

const THEME_LABELS: Record<KineticThemeWorld, string> = {
  constellation: 'Constellation',
  editorial: 'Editorial',
  cinema: 'Cinema',
  impact: 'Impact',
  wave: 'Wave',
};

function getClockSnapshot() {
  const now = new Date();
  return {
    dateLabel: now.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }),
    timeLabel: now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
  };
}

function stableHash(input: string): number {
  let h = 23;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Full-screen OLED Kinetic Lyrics stage with 5 song-adaptive worlds:
 * Constellation (star-map threads + blooming starlight words), Editorial (pill + sparkles),
 * Cinema (wide serif), Impact (uppercase beat slam), and Wave (flowing melodic ribbon).
 */
export const KineticLyricsStage = forwardRef<KineticLyricsHandle, KineticLyricsStageProps>(
  function KineticLyricsStage(
    {
      lyrics,
      positionSec,
      durationSec,
      syncOffsetMs,
      primaryColor,
      secondaryColor,
      trackTitle,
      artist,
      isPlaying,
    },
    ref
  ) {
    const [clock, setClock] = useState(getClockSnapshot);
    const [manualTheme, setManualTheme] = useState<KineticThemeWorld | null>(null);
    const motionGroupRef = useRef<HTMLDivElement | null>(null);
    const glowBackdropRef = useRef<HTMLDivElement | null>(null);
    const smoothedScaleRef = useRef(1);

    useEffect(() => {
      const id = window.setInterval(() => setClock(getClockSnapshot()), 15000);
      return () => window.clearInterval(id);
    }, []);

    const autoMatchedTheme = useMemo(
      () => selectBestKineticTheme(trackTitle, artist, lyrics, primaryColor),
      [trackTitle, artist, lyrics, primaryColor]
    );

    const activeTheme: KineticThemeWorld = manualTheme ?? autoMatchedTheme;

    const handleCycleTheme = () => {
      if (manualTheme === null) {
        const nextIdx = (KINETIC_THEME_ORDER.indexOf(autoMatchedTheme) + 1) % KINETIC_THEME_ORDER.length;
        setManualTheme(KINETIC_THEME_ORDER[nextIdx]);
      } else {
        const idx = KINETIC_THEME_ORDER.indexOf(manualTheme);
        if (idx >= KINETIC_THEME_ORDER.length - 1) {
          setManualTheme(null);
        } else {
          setManualTheme(KINETIC_THEME_ORDER[idx + 1]);
        }
      }
    };

    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (
          e.key.toLowerCase() === 't' &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
        ) {
          e.preventDefault();
          handleCycleTheme();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    });

    useImperativeHandle(ref, () => ({
      updateMotion(bass, beatPulse) {
        const clampedBass = Math.min(1, Math.max(0, bass));
        const clampedPulse = Math.min(1, Math.max(0, beatPulse));
        const scaleBoost = activeTheme === 'impact' ? 0.068 : 0.044;
        const targetScale = 1 + clampedBass * 0.03 + clampedPulse * scaleBoost;
        smoothedScaleRef.current += (targetScale - smoothedScaleRef.current) * 0.32;

        if (motionGroupRef.current) {
          motionGroupRef.current.style.transform = `scale(${smoothedScaleRef.current.toFixed(4)})`;
        }
        if (glowBackdropRef.current) {
          const glowOpacity = Math.min(0.42, 0.09 + clampedBass * 0.16 + clampedPulse * 0.22);
          glowBackdropRef.current.style.opacity = glowOpacity.toFixed(3);
          glowBackdropRef.current.style.transform = `scale(${(0.95 + clampedPulse * 0.18).toFixed(3)})`;
        }
      },
    }));

    const reveal = useMemo(
      () => computeKineticWordReveal(lyrics, positionSec, syncOffsetMs, durationSec),
      [lyrics, positionSec, syncOffsetMs, durationSec]
    );

    const activeWords = reveal.words.length > 0 ? reveal.words : [trackTitle || 'Ambient', 'Rim'];
    const lineIndex = Math.max(0, reveal.activeIndex);

    // Constellation star-map node positions (deterministic per line)
    const constellationNodes = useMemo(() => {
      const count = activeWords.length;
      const seed = stableHash(`${activeWords.join(' ')}|${lineIndex}`);
      const pattern = lineIndex % 3;
      const leftPad = count <= 3 ? 210 : 105;
      const rightPad = count <= 3 ? 210 : 135;
      const usableW = 1000 - leftPad - rightPad;

      return activeWords.map((word, i) => {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const jitterX = (((seed * (i + 7)) % 41) - 20) * 1.1;
        const x = Math.max(70, Math.min(930, leftPad + t * usableW + jitterX));
        let y = 210;
        if (pattern === 0) {
          y = 210 + Math.sin(t * Math.PI * 2.2 + 0.4) * 95 + (i % 2 === 0 ? -24 : 24);
        } else if (pattern === 1) {
          y = 215 + Math.cos(t * Math.PI * 1.8) * 88 + (((seed * (i + 3)) % 51) - 25);
        } else {
          y = 205 + (i % 2 === 0 ? -74 : 74) * (0.65 + 0.35 * Math.sin(t * Math.PI));
        }
        return {
          word,
          x,
          y: Math.max(82, Math.min(340, y)),
          above: i % 2 === 0,
        };
      });
    }, [activeWords, lineIndex]);

    const dustStars = useMemo(() => {
      const seed = stableHash(trackTitle || 'constellation');
      return Array.from({ length: 20 }, (_, i) => ({
        x: 35 + ((seed * (i + 11) * 37) % 930),
        y: 25 + ((seed * (i + 5) * 53) % 370),
        r: 1.1 + ((i * 7) % 3) * 0.6,
        o: 0.16 + ((i * 13) % 4) * 0.1,
      }));
    }, [trackTitle]);

    // Split into 2–3 tight rows for Editorial / Cinema / Impact
    const rows = useMemo(() => {
      const total = activeWords.length;
      if (total <= 2) return [activeWords];
      if (total <= 4) return [activeWords.slice(0, 2), activeWords.slice(2)];
      const cut1 = Math.ceil(total / 3);
      const cut2 = Math.ceil((total * 2) / 3);
      return [activeWords.slice(0, cut1), activeWords.slice(cut1, cut2), activeWords.slice(cut2)];
    }, [activeWords]);

    const AccentGlyph = useMemo(() => {
      const icons = [Sparkles, Heart, Flame, Music2, Zap];
      return icons[lineIndex % icons.length];
    }, [lineIndex]);

    let runningWordIdx = 0;

    return (
      <div className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-black px-6 pb-20 pt-7 select-none sm:px-8">
        {/* Subtle beat-breathing radial ambient glow */}
        <div
          ref={glowBackdropRef}
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 h-[340px] w-[540px] -translate-x-1/2 -translate-y-1/2 rounded-full will-change-transform"
          style={{
            background: `radial-gradient(ellipse at center, ${primaryColor}48 0%, ${secondaryColor}1e 46%, transparent 72%)`,
            opacity: 0.14,
            filter: 'blur(42px)',
          }}
        />

        {/* Top Minimal Clock + Song-Adaptive Style Switcher */}
        <div className="relative z-10 flex w-full max-w-5xl items-start justify-between gap-4">
          <div className="hidden w-52 shrink-0 sm:block" />
          <div className="flex flex-col items-center text-center">
            <span className="text-xs font-medium tracking-wide text-zinc-400">{clock.dateLabel}</span>
            <span className="font-display text-4xl font-bold tracking-tight text-zinc-100 sm:text-5xl">
              {clock.timeLabel}
            </span>
          </div>
          <div className="flex w-52 shrink-0 justify-end">
            <button
              type="button"
              onClick={handleCycleTheme}
              title="Switch Kinetic Lyrics visual style (Press T · Auto adapts per song)"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/14 bg-white/[0.06] px-3.5 py-1.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-white/28 hover:bg-white/12 hover:text-white"
            >
              <Wand2 className="h-3.5 w-3.5 shrink-0" style={{ color: primaryColor }} />
              <span>
                {manualTheme === null ? `Auto · ${THEME_LABELS[activeTheme]}` : THEME_LABELS[activeTheme]}
              </span>
            </button>
          </div>
        </div>

        {/* Center Kinetic World */}
        <div
          ref={motionGroupRef}
          className="relative z-10 flex w-full max-w-5xl flex-1 flex-col items-center justify-center will-change-transform"
        >
          {/* WORLD 1: CONSTELLATION STAR-MAP (inspired by star-map reference!) */}
          {activeTheme === 'constellation' && (
            <div className="relative w-full max-w-4xl aspect-[1000/420]">
              <svg viewBox="0 0 1000 420" className="h-full w-full overflow-visible">
                {/* Ambient background stars */}
                {dustStars.map((s, idx) => (
                  <circle key={idx} cx={s.x} cy={s.y} r={s.r} fill="#FEF3C7" opacity={s.o} />
                ))}

                {/* Delicate celestial cross-thread when >= 5 words */}
                {constellationNodes.length >= 5 && (
                  <line
                    x1={constellationNodes[1].x}
                    y1={constellationNodes[1].y}
                    x2={constellationNodes[constellationNodes.length - 2].x}
                    y2={constellationNodes[constellationNodes.length - 2].y}
                    stroke={primaryColor}
                    strokeOpacity={0.22}
                    strokeWidth={1}
                    strokeDasharray="4 6"
                  />
                )}

                {/* Constellation connecting lines */}
                {constellationNodes.slice(0, -1).map((node, i) => {
                  const next = constellationNodes[i + 1];
                  const lit = Math.min(1, Math.max(0, reveal.revealedFloat - i));
                  return (
                    <line
                      key={i}
                      x1={node.x}
                      y1={node.y}
                      x2={next.x}
                      y2={next.y}
                      stroke="#FEF3C7"
                      strokeOpacity={0.18 + lit * 0.68}
                      strokeWidth={1 + lit * 0.9}
                    />
                  );
                })}

                {/* 4-point star nodes + blooming word typography */}
                {constellationNodes.map((node, i) => {
                  const isCurrent = i === reveal.activeWordIndex;
                  const isSung = i < reveal.activeWordIndex;
                  const starScale = isCurrent ? 1.45 : isSung ? 0.95 : 0.65;
                  const labelY = node.above
                    ? node.y - (isCurrent ? 30 : 22)
                    : node.y + (isCurrent ? 56 : 36);
                  const fontSize = isCurrent ? 44 : isSung ? 24 : 18;

                  return (
                    <g key={`${lineIndex}-${i}`}>
                      <g
                        transform={`translate(${node.x}, ${node.y}) scale(${starScale})`}
                        style={{ transition: 'transform 220ms ease-out' }}
                      >
                        <path
                          d="M0,-9 L2.2,-2.2 L9,0 L2.2,2.2 L0,9 L-2.2,2.2 L-9,0 L-2.2,-2.2 Z"
                          fill={isCurrent ? '#FFFBEB' : primaryColor}
                          opacity={isCurrent ? 1 : isSung ? 0.8 : 0.35}
                          style={{
                            filter: isCurrent ? `drop-shadow(0 0 10px ${primaryColor})` : undefined,
                          }}
                        />
                      </g>
                      <text
                        x={node.x}
                        y={labelY}
                        textAnchor="middle"
                        fill={isCurrent ? '#FFFBEB' : '#FDE68A'}
                        opacity={isCurrent ? 1 : isSung ? 0.78 : 0.3}
                        fontSize={fontSize}
                        fontWeight={isCurrent ? 800 : 500}
                        style={{
                          transition: 'all 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                          filter: isCurrent ? `drop-shadow(0 0 18px ${primaryColor}aa)` : undefined,
                          fontFamily: 'inherit',
                        }}
                      >
                        {node.word}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* WORLD 2: FLOWING WAVE RIBBON */}
          {activeTheme === 'wave' && (
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-4 px-4">
              {activeWords.map((word, i) => {
                const isCurrent = i === reveal.activeWordIndex;
                const isSung = i < reveal.activeWordIndex;
                const arcY = Math.sin((i / Math.max(1, activeWords.length - 1)) * Math.PI * 2) * 24;
                return (
                  <div
                    key={`${lineIndex}-${i}`}
                    className="flex flex-col items-center transition-all duration-200"
                    style={{
                      transform: `translateY(${(arcY + (isCurrent ? -16 : 0)).toFixed(1)}px) scale(${isCurrent ? 1.18 : isSung ? 0.98 : 0.86})`,
                      opacity: isCurrent ? 1 : isSung ? 0.82 : 0.24,
                    }}
                  >
                    <span
                      className="font-display text-3xl font-extrabold tracking-tight sm:text-5xl md:text-6xl"
                      style={{
                        color: isCurrent ? '#FFFFFF' : i % 2 === 0 ? primaryColor : secondaryColor,
                        textShadow: isCurrent ? `0 0 28px ${primaryColor}cc` : undefined,
                      }}
                    >
                      {word}
                    </span>
                    <span
                      className="mt-2 h-2 w-2 rounded-full transition-transform duration-200"
                      style={{
                        backgroundColor: i % 2 === 0 ? primaryColor : secondaryColor,
                        transform: isCurrent ? 'scale(1.8)' : 'scale(1)',
                        boxShadow: isCurrent ? `0 0 12px ${primaryColor}` : undefined,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* WORLD 3: CINEMA SERIF */}
          {activeTheme === 'cinema' && (
            <div className="flex flex-col items-center gap-5 text-center">
              <div className="h-[1px] w-24 opacity-60" style={{ backgroundColor: primaryColor }} />
              <div className="flex flex-col items-center gap-2">
                {rows.map((rowWords, rIdx) => (
                  <div key={rIdx} className="flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1">
                    {rowWords.map((word) => {
                      const idx = runningWordIdx++;
                      const isCurrent = idx === reveal.activeWordIndex;
                      const isSung = idx < reveal.activeWordIndex;
                      const isLast = idx === activeWords.length - 1;
                      return (
                        <span
                          key={idx}
                          className="font-serif text-4xl tracking-wide transition-all duration-200 sm:text-5xl md:text-6xl"
                          style={{
                            fontStyle: rIdx === 0 ? 'italic' : 'normal',
                            fontWeight: isLast ? 700 : 400,
                            color: isLast ? primaryColor : '#FAFAFA',
                            opacity: isCurrent ? 1 : isSung ? 0.84 : 0.2,
                            transform: isCurrent ? 'translateY(-3px) scale(1.06)' : 'translateY(0) scale(1)',
                            textShadow: isLast ? `0 0 26px ${primaryColor}88` : undefined,
                          }}
                        >
                          {word}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="h-[1px] w-24 opacity-60" style={{ backgroundColor: primaryColor }} />
            </div>
          )}

          {/* WORLD 4: KINETIC IMPACT */}
          {activeTheme === 'impact' && (
            <div className="flex flex-col items-center gap-1.5 text-center">
              {rows.map((rowWords, rIdx) => (
                <div key={rIdx} className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
                  {rowWords.map((word) => {
                    const idx = runningWordIdx++;
                    const isCurrent = idx === reveal.activeWordIndex;
                    const isSung = idx < reveal.activeWordIndex;
                    const isLast = idx === activeWords.length - 1;
                    return (
                      <span
                        key={idx}
                        className="font-display text-4xl font-black uppercase tracking-tight transition-all duration-150 sm:text-6xl md:text-7xl"
                        style={{
                          opacity: isCurrent ? 1 : isSung ? 0.85 : 0.16,
                          transform: isCurrent ? 'scale(1.09)' : 'scale(0.95)',
                          color: isLast ? primaryColor : idx % 2 === 0 ? '#FFFFFF' : secondaryColor,
                          border: isLast ? `2px solid ${primaryColor}` : undefined,
                          borderRadius: isLast ? '14px' : undefined,
                          padding: isLast ? '2px 16px' : undefined,
                          backgroundColor: isLast ? `${primaryColor}22` : undefined,
                          textShadow: isCurrent ? `0 0 28px ${primaryColor}aa` : undefined,
                        }}
                      >
                        {word}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {/* WORLD 5: EDITORIAL (Lumn Signature Highlight Pill + Sparkle) */}
          {activeTheme === 'editorial' && (
            <div className="flex flex-col items-center gap-2 text-center">
              {rows.map((rowWords, rIdx) => (
                <div
                  key={`${lineIndex}-${rIdx}`}
                  className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-2 sm:gap-x-4"
                >
                  {rowWords.map((word) => {
                    const idx = runningWordIdx++;
                    const activation = Math.min(1, Math.max(0, reveal.revealedFloat - idx));
                    const eased = 1 - Math.pow(1 - activation, 3);
                    const isCurrent = idx === reveal.activeWordIndex;
                    const isItalicLead = idx === 0 && activeWords.length >= 3;
                    const isInvertedPill =
                      (idx === activeWords.length - 1 && activeWords.length >= 2) ||
                      (lineIndex % 2 === 1 && idx === Math.floor(activeWords.length / 2));

                    return (
                      <span
                        key={`${lineIndex}-${idx}`}
                        className="inline-flex items-center gap-2 font-display leading-[1.06] tracking-tight transition-transform duration-150 will-change-transform"
                        style={{
                          opacity: 0.16 + eased * 0.84,
                          transform: `translateY(${((1 - eased) * 14).toFixed(1)}px) scale(${(
                            0.9 +
                            eased * 0.1 +
                            (isCurrent ? 0.045 : 0)
                          ).toFixed(3)})`,
                        }}
                      >
                        {isInvertedPill ? (
                          <span
                            className="inline-flex items-center gap-2 rounded-2xl px-4 py-1 text-4xl font-black text-black shadow-lg sm:text-6xl md:text-7xl"
                            style={{
                              backgroundColor: idx % 2 === 0 ? primaryColor : secondaryColor,
                              boxShadow: isCurrent ? `0 0 36px ${primaryColor}90` : `0 0 18px ${primaryColor}40`,
                            }}
                          >
                            <span>{word}</span>
                            {idx === activeWords.length - 1 && (
                              <AccentGlyph className="h-7 w-7 stroke-[2.4] text-black sm:h-10 sm:w-10" />
                            )}
                          </span>
                        ) : (
                          <span
                            className={`text-4xl sm:text-6xl md:text-7xl ${
                              isItalicLead ? 'font-medium italic' : 'font-black'
                            }`}
                            style={{
                              color: idx % 2 === 0 ? secondaryColor : primaryColor,
                              textShadow: isCurrent
                                ? `0 0 28px ${primaryColor}aa`
                                : `0 0 14px ${secondaryColor}44`,
                            }}
                          >
                            {word}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {/* Subtle line progress bar */}
          <div className="mt-8 h-1 w-40 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full transition-[width] duration-100"
              style={{
                width: `${Math.round(reveal.lineProgress * 100)}%`,
                background: `linear-gradient(90deg, ${primaryColor}, ${secondaryColor})`,
              }}
            />
          </div>
        </div>

        {/* Bottom Subtle Track Caption */}
        <div className="relative z-10 flex items-center gap-2 text-xs text-zinc-500">
          <span className="font-medium text-zinc-300">{trackTitle}</span>
          <span>·</span>
          <span>{artist}</span>
          {!isPlaying && <span className="text-zinc-600">(Paused)</span>}
        </div>
      </div>
    );
  }
);
