import { RotateCcw } from 'lucide-react';
import { DEFAULT_GRAPHICS, GRADING_PRESETS } from '../game/storage';
import type { GradingPreset, GraphicsSettings } from '../game/types';

interface GraphicsPanelProps {
  graphics: GraphicsSettings;
  onChange: (next: GraphicsSettings) => void;
  compact?: boolean;
}

const PRESET_ORDER: GradingPreset[] = ['golden_cinema', 'alpine_steel', 'dramatic_dusk'];

const SHORT_LABELS: Record<GradingPreset, string> = {
  golden_cinema: 'Golden Hour',
  alpine_steel: 'Alpine Steel',
  dramatic_dusk: 'Dramatic Dusk',
};

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}

function SliderRow({ label, value, min, max, step, format, onChange }: SliderRowProps) {
  return (
    <label className="flex flex-col gap-1">
      <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.12em] uppercase">
        <span className="text-[#a8bdd4]">{label}</span>
        <span className="tabular-nums text-[#ecf3fa]">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none bg-[#1c2738] accent-[#3ef29c]"
      />
    </label>
  );
}

export function GraphicsPanel({ graphics, onChange, compact = false }: GraphicsPanelProps) {
  const applyPreset = (preset: GradingPreset) => {
    const p = GRADING_PRESETS[preset];
    onChange({
      ...graphics,
      gradingPreset: preset,
      exposure: p.exposure,
      contrast: p.contrast,
      saturation: p.saturation,
    });
  };

  return (
    <div className={`text-[#dce6f2] ${compact ? 'space-y-3' : 'space-y-4'}`}>
      {/* Color Grading Presets */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="font-mono text-[10px] tracking-[0.18em] text-[#ffb443] uppercase">
            Color Grading Look
          </span>
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_GRAPHICS })}
            className="flex cursor-pointer items-center gap-1 font-mono text-[9px] tracking-[0.14em] text-[#9eb4cc] uppercase hover:text-[#3ef29c]"
            title="Reset graphics to defaults"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            Reset
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1 border border-[#94b3d6]/25 bg-[#080d14] p-1">
          {PRESET_ORDER.map((preset) => {
            const active = graphics.gradingPreset === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`cursor-pointer px-2 py-1.5 font-mono text-[9px] tracking-[0.1em] uppercase transition-colors ${
                  active
                    ? 'bg-[#3ef29c] font-bold text-[#07140f]'
                    : 'text-[#b5c7dc] hover:bg-[#141f2e] hover:text-white'
                }`}
              >
                {compact ? SHORT_LABELS[preset] : GRADING_PRESETS[preset].label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sliders Grid */}
      <div className={`grid gap-x-4 gap-y-2.5 ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'}`}>
        <SliderRow
          label="Exposure"
          value={graphics.exposure}
          min={0.75}
          max={1.45}
          step={0.01}
          format={(v) => v.toFixed(2)}
          onChange={(exposure) => onChange({ ...graphics, exposure })}
        />
        <SliderRow
          label="Contrast"
          value={graphics.contrast}
          min={0.85}
          max={1.35}
          step={0.01}
          format={(v) => v.toFixed(2)}
          onChange={(contrast) => onChange({ ...graphics, contrast })}
        />
        <SliderRow
          label="Saturation"
          value={graphics.saturation}
          min={0.6}
          max={1.45}
          step={0.01}
          format={(v) => v.toFixed(2)}
          onChange={(saturation) => onChange({ ...graphics, saturation })}
        />
        <SliderRow
          label="Volumetric Rays"
          value={graphics.volumetricLight}
          min={0}
          max={1}
          step={0.02}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(volumetricLight) => onChange({ ...graphics, volumetricLight })}
        />
        <SliderRow
          label="Motion Blur"
          value={graphics.motionBlur}
          min={0}
          max={1}
          step={0.02}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(motionBlur) => onChange({ ...graphics, motionBlur })}
        />
        <SliderRow
          label="Bloom"
          value={graphics.bloomStrength}
          min={0}
          max={0.9}
          step={0.02}
          format={(v) => `${Math.round((v / 0.9) * 100)}%`}
          onChange={(bloomStrength) => onChange({ ...graphics, bloomStrength })}
        />
      </div>

      {/* Feature Toggles */}
      <div
        className={`grid gap-2 border-t border-[#94b3d6]/18 pt-2.5 font-mono text-[10px] tracking-[0.08em] uppercase ${
          compact ? 'grid-cols-3' : 'grid-cols-1 sm:grid-cols-3'
        }`}
      >
        <button
          type="button"
          onClick={() => onChange({ ...graphics, showHeadingRing: !graphics.showHeadingRing })}
          className={`flex cursor-pointer items-center justify-between border px-2.5 py-1.5 transition-colors ${
            graphics.showHeadingRing
              ? 'border-[#3ef29c]/70 bg-[#10261e] text-[#baffde]'
              : 'border-[#94b3d6]/25 bg-[#090f18] text-[#8ea5bc]'
          }`}
        >
          <span>3D Ring</span>
          <span className="font-bold">{graphics.showHeadingRing ? 'ON' : 'OFF'}</span>
        </button>
        <button
          type="button"
          onClick={() => onChange({ ...graphics, vaporTrails: !graphics.vaporTrails })}
          className={`flex cursor-pointer items-center justify-between border px-2.5 py-1.5 transition-colors ${
            graphics.vaporTrails
              ? 'border-[#3ef29c]/70 bg-[#10261e] text-[#baffde]'
              : 'border-[#94b3d6]/25 bg-[#090f18] text-[#8ea5bc]'
          }`}
        >
          <span>Vapor Trails</span>
          <span className="font-bold">{graphics.vaporTrails ? 'ON' : 'OFF'}</span>
        </button>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...graphics,
              waterQuality: graphics.waterQuality === 'high' ? 'low' : 'high',
            })
          }
          className={`flex cursor-pointer items-center justify-between border px-2.5 py-1.5 transition-colors ${
            graphics.waterQuality === 'high'
              ? 'border-[#ffb443]/70 bg-[#231b0d] text-[#ffe1a6]'
              : 'border-[#94b3d6]/25 bg-[#090f18] text-[#8ea5bc]'
          }`}
        >
          <span>Water Sim</span>
          <span className="font-bold">{graphics.waterQuality === 'high' ? 'HIGH' : 'LOW'}</span>
        </button>
      </div>
    </div>
  );
}
