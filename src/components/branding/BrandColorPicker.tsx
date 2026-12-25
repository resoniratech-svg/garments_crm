import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/components/branding/Logos';

const SWATCH_ROWS: string[][] = [
  ['#000000', '#434343', '#666666', '#999999', '#B7B7B7', '#CCCCCC', '#EFEFEF', '#FFFFFF'],
  ['#E11D48', '#78350F', '#D97706', '#65A30D', '#0284C7', '#0F4C81', '#6D28D9', '#BE185D'],
  ['#F4CCCC', '#FCE5CD', '#FFF2CC', '#D9EAD3', '#D0E0E3', '#CFE2F3', '#D9D2E9', '#EAD1DC'],
  ['#EA9999', '#F9CB9C', '#FFE599', '#B6D7A8', '#A2C4C9', '#9FC5E8', '#B4A7D6', '#D5A6BD'],
  ['#E06666', '#F6B26B', '#FFD966', '#93C47D', '#76A5AF', '#6FA8DC', '#8E7CC3', '#C27BA0'],
  ['#CC0000', '#E69138', '#F1C232', '#6AA84F', '#45818E', '#3D85C6', '#674EA7', '#A64D79'],
  ['#990000', '#B45F06', '#BF9000', '#38761D', '#134F5C', '#0B5394', '#351C75', '#741B47'],
  ['#660000', '#783F04', '#7F6000', '#274E13', '#0C343D', '#073763', '#20124D', '#4C1130'],
];

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return { r: 79, g: 70, b: 229 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const sn = clamp(s, 0, 100) / 100;
  const vn = clamp(v, 0, 100) / 100;
  const c = vn * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = vn - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (h >= 0 && h < 60) [rp, gp, bp] = [c, x, 0];
  else if (h < 120) [rp, gp, bp] = [x, c, 0];
  else if (h < 180) [rp, gp, bp] = [0, c, x];
  else if (h < 240) [rp, gp, bp] = [0, x, c];
  else if (h < 300) [rp, gp, bp] = [x, 0, c];
  else [rp, gp, bp] = [c, 0, x];
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

export const BrandColorPicker: React.FC<{
  value: string;
  onChange: (hex: string) => void;
}> = ({ value, onChange }) => {
  const validHex = /^#[0-9A-Fa-f]{6}$/.test(value) ? value.toUpperCase() : '#4F46E5';
  const rgb = hexToRgb(validHex);
  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() =>
    rgbToHsv(rgb.r, rgb.g, rgb.b)
  );
  const [hexDraft, setHexDraft] = useState(validHex);

  const svRef = useRef<HTMLDivElement | null>(null);
  const hueRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setHexDraft(validHex);
    const nextRgb = hexToRgb(validHex);
    const nextHsv = rgbToHsv(nextRgb.r, nextRgb.g, nextRgb.b);
    setHsv((prev) => ({
      h: nextRgb.r === nextRgb.g && nextRgb.g === nextRgb.b ? prev.h : nextHsv.h,
      s: nextHsv.s,
      v: nextHsv.v,
    }));
  }, [validHex]);

  const applyHsv = (nextH: number, nextS: number, nextV: number) => {
    setHsv({ h: nextH, s: nextS, v: nextV });
    const { r, g, b } = hsvToRgb(nextH, nextS, nextV);
    const nextHex = rgbToHex(r, g, b);
    setHexDraft(nextHex);
    onChange(nextHex);
  };

  const handleSvPointer = (clientX: number, clientY: number) => {
    const el = svRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
    const v = clamp((1 - (clientY - rect.top) / rect.height) * 100, 0, 100);
    applyHsv(hsv.h, s, v);
  };

  const handleHuePointer = (clientY: number) => {
    const el = hueRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const h = clamp(((clientY - rect.top) / rect.height) * 360, 0, 359.9);
    applyHsv(h, hsv.s, hsv.v);
  };

  const handleRgbChange = (channel: 'r' | 'g' | 'b', raw: string) => {
    const num = clamp(Number(raw.replace(/\D/g, '') || 0), 0, 255);
    const next = { ...rgb, [channel]: num };
    const nextHex = rgbToHex(next.r, next.g, next.b);
    setHexDraft(nextHex);
    onChange(nextHex);
  };

  const pureHueRgb = hsvToRgb(hsv.h, 100, 100);
  const pureHueHex = rgbToHex(pureHueRgb.r, pureHueRgb.g, pureHueRgb.b);

  return (
    <div className="space-y-3">
      {/* Top Color Bar */}
      <div className="flex items-center rounded-xl border border-slate-200 bg-white overflow-hidden h-10 max-w-xs">
        <div
          className="w-12 h-full shrink-0 border-r border-slate-200"
          style={{ backgroundColor: validHex }}
        />
        <input
          type="text"
          aria-label="Brand accent hex code"
          value={hexDraft}
          onChange={(e) => {
            const val = e.target.value.toUpperCase();
            setHexDraft(val);
            if (/^#[0-9A-F]{6}$/.test(val)) {
              onChange(val);
            }
          }}
          maxLength={7}
          placeholder="#4F46E5"
          className="flex-1 h-full px-3 font-mono text-xs font-semibold text-slate-800 focus:outline-none"
        />
      </div>

      {/* Side-by-side Swatch Grid + Spectrum Picker */}
      <div className="p-3.5 rounded-xl border border-slate-200 bg-white grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        {/* Left: Swatch Grid */}
        <div className="md:col-span-6 space-y-1.5">
          {SWATCH_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="grid grid-cols-8 gap-1.5">
              {row.map((hex) => {
                const active = validHex === hex;
                const isLight =
                  hex === '#FFFFFF' ||
                  hex === '#EFEFEF' ||
                  hex === '#CCCCCC' ||
                  rIdx === 2 ||
                  rIdx === 3;
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onChange(hex)}
                    title={hex}
                    aria-label={`Select colour ${hex}`}
                    className={cn(
                      'aspect-square w-full rounded-[4px] flex items-center justify-center transition-transform hover:scale-110',
                      active
                        ? 'ring-2 ring-slate-900 ring-offset-1'
                        : 'border border-black/10'
                    )}
                    style={{ backgroundColor: hex }}
                  >
                    {active && (
                      <Check
                        className={cn(
                          'w-3 h-3 stroke-[2.5]',
                          isLight ? 'text-slate-900' : 'text-white'
                        )}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Right: 2D Saturation/Brightness Canvas + Hue Bar + RGB Inputs */}
        <div className="md:col-span-6 space-y-3">
          <div className="flex gap-2.5 h-44">
            {/* 2D Saturation / Brightness Spectrum */}
            <div
              ref={svRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleSvPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleSvPointer(e.clientX, e.clientY);
              }}
              className="relative flex-1 rounded-lg cursor-crosshair select-none border border-slate-200 overflow-hidden"
              style={{
                backgroundColor: pureHueHex,
                backgroundImage:
                  'linear-gradient(to top, #000000, transparent), linear-gradient(to right, #FFFFFF, transparent)',
              }}
            >
              <div
                className="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)] pointer-events-none"
                style={{
                  left: `${hsv.s}%`,
                  top: `${100 - hsv.v}%`,
                  backgroundColor: validHex,
                }}
              />
            </div>

            {/* Vertical Hue Rainbow Bar */}
            <div
              ref={hueRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handleHuePointer(e.clientY);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) handleHuePointer(e.clientY);
              }}
              className="relative w-4 rounded-full cursor-ns-resize select-none border border-slate-200"
              style={{
                background:
                  'linear-gradient(to bottom, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
              }}
            >
              <div
                className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-2.5 rounded-full bg-white border border-slate-400 shadow pointer-events-none"
                style={{ top: `${(hsv.h / 360) * 100}%` }}
              />
            </div>
          </div>

          {/* Manual RGB Inputs */}
          <div className="grid grid-cols-3 gap-2">
            {(['r', 'g', 'b'] as const).map((ch) => (
              <div key={ch}>
                <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
                  {ch}
                </label>
                <input
                  type="number"
                  min={0}
                  max={255}
                  aria-label={`RGB ${ch.toUpperCase()}`}
                  value={rgb[ch]}
                  onChange={(e) => handleRgbChange(ch, e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-800"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
