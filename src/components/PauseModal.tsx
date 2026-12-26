import { useState } from 'react';
import { Play, RotateCcw, Flag, Home } from 'lucide-react';
import type { ControlSettings, GraphicsSettings } from '../game/types';
import { GraphicsPanel } from './GraphicsPanel';

interface PauseModalProps {
  settings: ControlSettings;
  onResume: () => void;
  onRestart: () => void;
  onAbortToDebrief: () => void;
  onReturnTitle: () => void;
  onUpdateSettings: (next: ControlSettings) => void;
  onUpdateGraphics: (next: GraphicsSettings) => void;
}

export function PauseModal({
  settings,
  onResume,
  onRestart,
  onAbortToDebrief,
  onReturnTitle,
  onUpdateSettings,
  onUpdateGraphics,
}: PauseModalProps) {
  const [tab, setTab] = useState<'flight' | 'graphics'>('flight');

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#06090f]/76 p-4">
      <div className="w-full max-w-xl border border-[#94b3d6]/35 bg-[#0c131e] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#94b3d6]/20 pb-3">
          <div>
            <div className="font-mono text-[10px] tracking-[0.22em] text-[#ffb443] uppercase">
              Sortie Suspended
            </div>
            <h2 className="font-display text-3xl font-bold tracking-[0.1em] text-[#f4f7fb] uppercase">
              PAUSED
            </h2>
          </div>
          <span className="border border-[#94b3d6]/25 px-2.5 py-1 font-mono text-[10px] text-[#9fb3c8]">
            ESC / P
          </span>
        </div>

        {/* Section Tabs */}
        <div className="mt-4 flex gap-1 border-b border-[#94b3d6]/18 pb-2">
          <button
            type="button"
            onClick={() => setTab('flight')}
            className={`cursor-pointer px-3.5 py-1.5 font-mono text-[10px] tracking-[0.18em] uppercase ${
              tab === 'flight'
                ? 'bg-[#3ef29c] font-bold text-[#07140f]'
                : 'text-[#a8bdd4] hover:text-white'
            }`}
          >
            Flight Controls
          </button>
          <button
            type="button"
            onClick={() => setTab('graphics')}
            className={`cursor-pointer px-3.5 py-1.5 font-mono text-[10px] tracking-[0.18em] uppercase ${
              tab === 'graphics'
                ? 'bg-[#ffb443] font-bold text-[#140e05]'
                : 'text-[#a8bdd4] hover:text-white'
            }`}
          >
            Graphics &amp; Color
          </button>
        </div>

        {tab === 'flight' ? (
          <>
            {/* Settings */}
            <div className="mt-4 space-y-2.5 text-xs text-[#d6e2f0]">
              <label className="flex cursor-pointer items-center justify-between py-1">
                <span>Invert Pitch (S = Nose Down)</span>
                <input
                  type="checkbox"
                  checked={settings.invertPitch}
                  onChange={(e) => onUpdateSettings({ ...settings, invertPitch: e.target.checked })}
                  className="h-4 w-4 accent-[#3ef29c]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between py-1">
                <span>Subtle Wing-Level Stability Assist</span>
                <input
                  type="checkbox"
                  checked={settings.stabilityAssist}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, stabilityAssist: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#3ef29c]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between py-1">
                <span>3D Heading &amp; Horizon Ring</span>
                <input
                  type="checkbox"
                  checked={settings.graphics.showHeadingRing}
                  onChange={(e) =>
                    onUpdateGraphics({ ...settings.graphics, showHeadingRing: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#3ef29c]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between py-1">
                <span>Mute Web Audio</span>
                <input
                  type="checkbox"
                  checked={settings.muted}
                  onChange={(e) => onUpdateSettings({ ...settings, muted: e.target.checked })}
                  className="h-4 w-4 accent-[#3ef29c]"
                />
              </label>
              <div className="flex items-center justify-between gap-4 pt-1">
                <span>Touch Controls (Landscape)</span>
                <div className="flex border border-[#94b3d6]/30">
                  {(['auto', 'on', 'off'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, touchControls: mode })}
                      className={`cursor-pointer px-2.5 py-1 font-mono text-[10px] uppercase ${
                        settings.touchControls === mode
                          ? 'bg-[#3ef29c] font-semibold text-[#081510]'
                          : 'bg-transparent text-[#c3d3e6] hover:text-white'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Compact Controls Reference */}
            <div className="mt-4 border border-[#94b3d6]/18 bg-[#080d14] p-3 font-mono text-[10px] leading-relaxed text-[#a8bdd4]">
              <div className="mb-1 text-[#3ef29c] uppercase">Controls</div>
              W/S or ↑/↓ Pitch · A/D or ←/→ Roll · Q/E Yaw Rudder
              <br />
              Shift/Ctrl (or R/F) Throttle · Space Autocannon · G Graphics Drawer
              <br />
              M / Right-Click Homing Missile · X Flares · C Camera
            </div>
          </>
        ) : (
          <div className="mt-4">
            <GraphicsPanel graphics={settings.graphics} onChange={onUpdateGraphics} />
          </div>
        )}

        {/* Actions */}
        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            onClick={onResume}
            className="col-span-2 flex cursor-pointer items-center justify-center gap-2 border border-[#3ef29c]/80 bg-[#10261e] py-2.5 font-display text-lg font-bold tracking-[0.14em] text-[#ecfff6] uppercase hover:bg-[#3ef29c] hover:text-[#081510]"
          >
            <Play className="h-4 w-4 fill-current" />
            Resume Flight
          </button>
          <button
            onClick={onRestart}
            className="flex cursor-pointer items-center justify-center gap-2 border border-[#94b3d6]/30 bg-[#121b29] py-2.5 font-mono text-[11px] tracking-wider text-[#dce6f2] uppercase hover:border-[#ffb443]/70 hover:text-[#ffb443]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restart
          </button>
          <button
            onClick={onAbortToDebrief}
            className="flex cursor-pointer items-center justify-center gap-2 border border-[#94b3d6]/30 bg-[#121b29] py-2.5 font-mono text-[11px] tracking-wider text-[#dce6f2] uppercase hover:border-[#ff4d5a]/70 hover:text-[#ff7882]"
          >
            <Flag className="h-3.5 w-3.5" />
            End &amp; Debrief
          </button>
          <button
            onClick={onReturnTitle}
            className="col-span-2 flex cursor-pointer items-center justify-center gap-2 border border-[#94b3d6]/20 py-2 font-mono text-[11px] tracking-wider text-[#9db1c7] uppercase hover:text-white"
          >
            <Home className="h-3.5 w-3.5" />
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
}
