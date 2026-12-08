import { useEffect, useRef } from 'react';
import { hexToHsl, hslToHex } from '../engine/dsp';

interface ColorWheelPickerProps {
  primaryColor: string;
  secondaryColor: string;
  onChange: (primary: string, secondary: string) => void;
}

const PRESET_SWATCHES = [
  { label: 'Amber', primary: '#F59E0B', secondary: '#EA580C' },
  { label: 'Cobalt', primary: '#3B82F6', secondary: '#F43F5E' },
  { label: 'Emerald', primary: '#10B981', secondary: '#F59E0B' },
  { label: 'Crimson', primary: '#F43F5E', secondary: '#8B5CF6' },
];

export function ColorWheelPicker({ primaryColor, secondaryColor, onChange }: ColorWheelPickerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  const [hue, sat] = hexToHsl(primaryColor);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 4;

    ctx.clearRect(0, 0, size, size);

    // Draw circular HSL hue/saturation wheel
    const imageData = ctx.createImageData(size, size);
    const data = imageData.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > radius) continue;

        let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        const s = Math.min(1, dist / radius);
        const l = 0.56 - s * 0.04;

        const c = (1 - Math.abs(2 * l - 1)) * s;
        const xVal = c * (1 - Math.abs(((deg / 60) % 2) - 1));
        const m = l - c / 2;

        let r1 = 0, g1 = 0, b1 = 0;
        if (deg < 60) [r1, g1, b1] = [c, xVal, 0];
        else if (deg < 120) [r1, g1, b1] = [xVal, c, 0];
        else if (deg < 180) [r1, g1, b1] = [0, c, xVal];
        else if (deg < 240) [r1, g1, b1] = [0, xVal, c];
        else if (deg < 300) [r1, g1, b1] = [xVal, 0, c];
        else [r1, g1, b1] = [c, 0, xVal];

        const idx = (y * size + x) * 4;
        data[idx] = Math.round((r1 + m) * 255);
        data[idx + 1] = Math.round((g1 + m) * 255);
        data[idx + 2] = Math.round((b1 + m) * 255);
        data[idx + 3] = dist > radius - 1.2 ? Math.round((radius - dist) * 210) : 255;
      }
    }

    ctx.putImageData(imageData, 0, 0);

    // Subtle dark outer ring
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }, []);

  const pickFromClientPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const radius = rect.width / 2 - 4;

    const dx = clientX - rect.left - cx;
    const dy = clientY - rect.top - cy;
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    const s = Math.min(1, Math.max(0.28, Math.hypot(dx, dy) / radius));

    const nextPrimary = hslToHex(deg, s, 0.54);
    const nextSecondary = hslToHex((deg + 42) % 360, Math.min(0.98, s * 1.05), 0.50);
    onChange(nextPrimary, nextSecondary);
  };

  const markerAngleRad = (hue * Math.PI) / 180;
  const markerRadiusPct = Math.min(44, Math.max(10, sat * 44));
  const markerLeftPct = 50 + Math.cos(markerAngleRad) * markerRadiusPct;
  const markerTopPct = 50 + Math.sin(markerAngleRad) * markerRadiusPct;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-center">
        <div className="relative h-32 w-32 select-none">
          <canvas
            ref={canvasRef}
            width={160}
            height={160}
            onPointerDown={(e) => {
              draggingRef.current = true;
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
              pickFromClientPoint(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current) pickFromClientPoint(e.clientX, e.clientY);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            className="h-32 w-32 cursor-crosshair rounded-full"
          />
          <div
            className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_8px_rgba(0,0,0,0.8)]"
            style={{
              left: `${markerLeftPct}%`,
              top: `${markerTopPct}%`,
              backgroundColor: primaryColor,
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {PRESET_SWATCHES.map((swatch) => {
          const isActive = primaryColor.toUpperCase() === swatch.primary;
          return (
            <button
              key={swatch.label}
              type="button"
              onClick={() => onChange(swatch.primary, swatch.secondary)}
              className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors ${
                isActive
                  ? 'border-white/30 bg-white/12 text-white'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10'
              }`}
            >
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{
                  background: `linear-gradient(135deg, ${swatch.primary}, ${swatch.secondary})`,
                }}
              />
              <span className="whitespace-nowrap">{swatch.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: primaryColor }} />
          {primaryColor}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: secondaryColor }} />
          {secondaryColor}
        </span>
      </div>
    </div>
  );
}
