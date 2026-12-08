import { forwardRef, useImperativeHandle, useRef } from 'react';
import { RimPreset } from '../engine/settingsStore';

export interface AmbientRimHandle {
  updateFrame: (params: {
    bass: number;
    beatPulse: number;
    angleDeg: number;
    primary: string;
    secondary: string;
    thickness: number;
    maxOpacity: number;
    preset: RimPreset;
    cornerRadius: number;
    visible: boolean;
  }) => void;
}

interface AmbientRimOverlayProps {
  primary: string;
  secondary: string;
  cornerRadius: number;
  visible: boolean;
}

/**
 * Strictly compositor-only 4-edge feathered ambient bloom + crisp hot inner screen bezel.
 * Static paint properties (colors, border-radius, base inset shadow) update ONLY when
 * color/radius actually changes; per-frame beat reactivity mutates ONLY transform & opacity.
 */
export const AmbientRimOverlay = forwardRef<AmbientRimHandle, AmbientRimOverlayProps>(
  function AmbientRimOverlay({ primary, secondary, cornerRadius, visible }, ref) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const topBloomRef = useRef<HTMLDivElement | null>(null);
    const bottomBloomRef = useRef<HTMLDivElement | null>(null);
    const leftBloomRef = useRef<HTMLDivElement | null>(null);
    const rightBloomRef = useRef<HTMLDivElement | null>(null);
    const innerRimRef = useRef<HTMLDivElement | null>(null);
    const hotCoreRef = useRef<HTMLDivElement | null>(null);
    const lastPaintKeyRef = useRef<string>('');

    useImperativeHandle(ref, () => ({
      updateFrame({
        bass,
        beatPulse,
        primary: pColor,
        secondary: sColor,
        thickness,
        maxOpacity,
        preset,
        cornerRadius: radius,
        visible: isVis,
      }) {
        const root = rootRef.current;
        if (!root) return;

        if (!isVis) {
          root.style.opacity = '0';
          return;
        }

        // Mutate paint properties ONLY when color or corner radius changes (never per-frame)
        const paintKey = `${pColor}|${sColor}|${radius}`;
        if (paintKey !== lastPaintKeyRef.current) {
          lastPaintKeyRef.current = paintKey;
          root.style.borderRadius = `${radius}px`;
          root.style.setProperty('--rim-p', pColor);
          root.style.setProperty('--rim-s', sColor);

          if (innerRimRef.current) {
            innerRimRef.current.style.borderRadius = `${radius}px`;
            innerRimRef.current.style.boxShadow = `inset 0 0 22px ${pColor}, inset 0 0 10px ${sColor}`;
          }
          if (hotCoreRef.current) {
            hotCoreRef.current.style.borderRadius = `${radius}px`;
            hotCoreRef.current.style.borderColor = pColor;
          }
        }

        const clampedBass = Math.min(1, Math.max(0, bass));
        const clampedPulse = Math.min(1, Math.max(0, beatPulse));

        const boost =
          preset === 'Ambient'
            ? clampedBass * 0.45 + clampedPulse * 0.25
            : preset === 'Pulse'
              ? clampedBass * 0.52 + clampedPulse * 1.45
              : clampedBass * 0.92 + clampedPulse * 0.95;

        const baseFloor = preset === 'Pulse' ? 0.24 : 0.46;
        const opacity =
          Math.min(1, Math.max(0.12, baseFloor + boost * 0.54)) *
          Math.min(1, Math.max(0.15, maxOpacity));

        const thicknessNorm = Math.min(2.2, Math.max(0.55, thickness / 9));
        const bloomScale = thicknessNorm * (0.82 + boost * 0.65);

        // Compositor-only updates (opacity + scaleX/scaleY)
        root.style.opacity = opacity.toFixed(3);

        if (topBloomRef.current) {
          topBloomRef.current.style.transform = `scaleY(${bloomScale.toFixed(3)})`;
          topBloomRef.current.style.opacity = Math.min(0.95, 0.56 + clampedPulse * 0.4).toFixed(3);
        }
        if (bottomBloomRef.current) {
          bottomBloomRef.current.style.transform = `scaleY(${bloomScale.toFixed(3)})`;
          bottomBloomRef.current.style.opacity = Math.min(0.95, 0.54 + clampedPulse * 0.42).toFixed(3);
        }
        if (leftBloomRef.current) {
          leftBloomRef.current.style.transform = `scaleX(${bloomScale.toFixed(3)})`;
          leftBloomRef.current.style.opacity = Math.min(0.95, 0.60 + clampedBass * 0.36).toFixed(3);
        }
        if (rightBloomRef.current) {
          rightBloomRef.current.style.transform = `scaleX(${bloomScale.toFixed(3)})`;
          rightBloomRef.current.style.opacity = Math.min(0.95, 0.60 + clampedBass * 0.36).toFixed(3);
        }
        if (innerRimRef.current) {
          innerRimRef.current.style.opacity = Math.min(1, 0.42 + boost * 0.58).toFixed(3);
        }
        if (hotCoreRef.current) {
          hotCoreRef.current.style.opacity = Math.min(1, 0.54 + clampedPulse * 0.46).toFixed(3);
        }
      },
    }));

    return (
      <div
        ref={rootRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
        style={
          {
            opacity: visible ? 0.84 : 0,
            borderRadius: `${cornerRadius}px`,
            '--rim-p': primary,
            '--rim-s': secondary,
          } as React.CSSProperties
        }
      >
        {/* Top feathered edge bloom */}
        <div
          ref={topBloomRef}
          className="absolute inset-x-0 top-0 h-14 origin-top will-change-transform"
          style={{
            background:
              'linear-gradient(to bottom, var(--rim-p) 0%, color-mix(in srgb, var(--rim-s) 48%, transparent) 38%, transparent 100%)',
          }}
        />
        {/* Bottom feathered edge bloom */}
        <div
          ref={bottomBloomRef}
          className="absolute inset-x-0 bottom-0 h-14 origin-bottom will-change-transform"
          style={{
            background:
              'linear-gradient(to top, var(--rim-s) 0%, color-mix(in srgb, var(--rim-p) 44%, transparent) 38%, transparent 100%)',
          }}
        />
        {/* Left feathered edge bloom */}
        <div
          ref={leftBloomRef}
          className="absolute inset-y-0 left-0 w-16 origin-left will-change-transform"
          style={{
            background:
              'linear-gradient(to right, var(--rim-p) 0%, color-mix(in srgb, var(--rim-s) 46%, transparent) 36%, transparent 100%)',
          }}
        />
        {/* Right feathered edge bloom */}
        <div
          ref={rightBloomRef}
          className="absolute inset-y-0 right-0 w-16 origin-right will-change-transform"
          style={{
            background:
              'linear-gradient(to left, var(--rim-s) 0%, color-mix(in srgb, var(--rim-p) 46%, transparent) 36%, transparent 100%)',
          }}
        />

        {/* Static-shadow mid-range inset neon halo animated purely via opacity */}
        <div
          ref={innerRimRef}
          className="absolute inset-0 will-change-[opacity]"
          style={{
            borderRadius: `${cornerRadius}px`,
            boxShadow: `inset 0 0 22px ${primary}, inset 0 0 10px ${secondary}`,
            opacity: 0.72,
          }}
        />

        {/* Crisp hot luminous screen-edge rim animated purely via opacity */}
        <div
          ref={hotCoreRef}
          className="absolute inset-0 border-2 will-change-[opacity]"
          style={{
            borderRadius: `${cornerRadius}px`,
            borderColor: primary,
            opacity: 0.78,
          }}
        />
      </div>
    );
  }
);
