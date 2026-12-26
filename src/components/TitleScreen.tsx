import { Volume2, VolumeX, Play, SlidersHorizontal, Trophy, Crosshair } from 'lucide-react';
import { useState } from 'react';
import type { ControlSettings, GraphicsSettings, LocalRecords } from '../game/types';
import { GraphicsPanel } from './GraphicsPanel';

interface TitleScreenProps {
  records: LocalRecords;
  settings: ControlSettings;
  isLaunching?: boolean;
  onStart: () => void;
  onUpdateSettings: (next: ControlSettings) => void;
  onUpdateGraphics: (next: GraphicsSettings) => void;
}

export function TitleScreen({
  records,
  settings,
  isLaunching = false,
  onStart,
  onUpdateSettings,
  onUpdateGraphics,
}: TitleScreenProps) {
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefsTab, setPrefsTab] = useState<'controls' | 'graphics'>('controls');

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-6 transition-opacity duration-700 sm:p-10 ${
        isLaunching ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Calm atmospheric scrim only along left/top so 3D sunset canyon jet stays vibrant */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(125deg, rgba(11,16,28,0.68) 0%, rgba(16,22,36,0.28) 44%, rgba(11,16,28,0.06) 100%)',
        }}
      />

      {/* Top row: minimal brand lockup over calm negative space + quick mute/prefs */}
      <div className="relative flex items-start justify-between gap-4">
        <div className="max-w-lg pt-2">
          {/* Bespoke inline SVG Title Lockup */}
          <svg
            viewBox="0 0 460 118"
            className="w-[min(430px,82vw)] drop-shadow-[0_6px_22px_rgba(0,0,0,0.45)]"
            aria-label="JET FIRE"
          >
            <defs>
              <linearGradient id="rvTitleGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#fff3df" />
                <stop offset="55%" stopColor="#f5c994" />
                <stop offset="100%" stopColor="#ff9052" />
              </linearGradient>
            </defs>
            {/* Tactical swept-wing crest emblem */}
            <path
              d="M6 22 L38 6 L54 14 L32 22 L54 30 L38 38 Z"
              fill="#3ef29c"
            />
            <path d="M62 22 L176 22" stroke="#3ef29c" strokeWidth="1.5" strokeOpacity="0.6" />
            <text
              x="186"
              y="26"
              fill="#d5e5f2"
              fontFamily="JetBrains Mono, monospace"
              fontSize="11"
              letterSpacing="4"
            >
              ALPINE AIR COMBAT
            </text>
            <text
              x="4"
              y="88"
              fill="url(#rvTitleGrad)"
              fontFamily="Barlow Condensed, sans-serif"
              fontWeight="800"
              fontSize="76"
              letterSpacing="3"
            >
              JET FIRE
            </text>
            <path d="M6 102 L292 102" stroke="#f5b36d" strokeWidth="2.5" strokeOpacity="0.85" />
            <path d="M300 102 L348 102" stroke="#3ef29c" strokeWidth="2.5" strokeOpacity="0.9" />
          </svg>

          <p className="mt-3 max-w-md text-sm font-medium tracking-wide text-[#e5ebf3]/90 drop-shadow">
            Quaternion pitch, roll, yaw &amp; throttle dogfights through eroded alpine canyons.
            Six escalating waves, two Boss Aces, and deep post-sortie debriefs.
          </p>

          {/* Primary Launch CTA */}
          <div
            className={`${isLaunching ? 'pointer-events-none' : 'pointer-events-auto'} mt-6 flex flex-wrap items-center gap-3`}
          >
            <button
              onClick={onStart}
              className="group flex cursor-pointer items-center gap-2.5 border border-[#3ef29c]/80 bg-[#10261e]/90 px-7 py-3.5 font-display text-xl font-bold tracking-[0.14em] text-[#ecfff6] uppercase transition-colors hover:bg-[#3ef29c] hover:text-[#081510]"
            >
              <Play className="h-5 w-5 fill-current" />
              Launch Sortie
            </button>

            <button
              onClick={() => setShowPrefs((v) => !v)}
              className="flex cursor-pointer items-center gap-2 border border-[#94b3d6]/35 bg-[#0d141e]/85 px-4 py-3.5 font-mono text-xs font-medium tracking-wider text-[#d9e4f0] uppercase transition-colors hover:border-[#ffb443]/70 hover:text-[#ffb443]"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Flight Setup
            </button>
          </div>

          {/* Expandable Flight Setup Panel */}
          {showPrefs && !isLaunching && (
            <div className="pointer-events-auto mt-3 w-full max-w-lg border border-[#94b3d6]/30 bg-[#0b111b]/94 p-4 text-xs text-[#dce6f2]">
              <div className="mb-3 flex items-center gap-1 border-b border-[#94b3d6]/20 pb-2">
                <button
                  type="button"
                  onClick={() => setPrefsTab('controls')}
                  className={`cursor-pointer px-3 py-1 font-mono text-[10px] tracking-[0.18em] uppercase ${
                    prefsTab === 'controls'
                      ? 'bg-[#3ef29c] font-bold text-[#07140f]'
                      : 'text-[#a8bdd4] hover:text-white'
                  }`}
                >
                  Controls
                </button>
                <button
                  type="button"
                  onClick={() => setPrefsTab('graphics')}
                  className={`cursor-pointer px-3 py-1 font-mono text-[10px] tracking-[0.18em] uppercase ${
                    prefsTab === 'graphics'
                      ? 'bg-[#ffb443] font-bold text-[#140e05]'
                      : 'text-[#a8bdd4] hover:text-white'
                  }`}
                >
                  Graphics &amp; Color
                </button>
              </div>

              {prefsTab === 'controls' ? (
                <div className="space-y-2.5">
                  <label className="flex cursor-pointer items-center justify-between gap-4">
                    <span>Invert Pitch (S = Nose Down)</span>
                    <input
                      type="checkbox"
                      checked={settings.invertPitch}
                      onChange={(e) => onUpdateSettings({ ...settings, invertPitch: e.target.checked })}
                      className="h-4 w-4 accent-[#3ef29c]"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-4">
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
                  <label className="flex cursor-pointer items-center justify-between gap-4">
                    <span>3D Heading &amp; Horizon Ring</span>
                    <input
                      type="checkbox"
                      checked={settings.graphics.showHeadingRing}
                      onChange={(e) =>
                        onUpdateGraphics({
                          ...settings.graphics,
                          showHeadingRing: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[#3ef29c]"
                    />
                  </label>
                  <div className="flex items-center justify-between gap-4 pt-1">
                    <span>Touch Controls</span>
                    <div className="flex border border-[#94b3d6]/30">
                      {(['auto', 'on', 'off'] as const).map((mode) => (
                        <button
                          key={mode}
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
                  <div className="flex items-center justify-between gap-4 pt-1">
                    <span>Default Camera</span>
                    <div className="flex border border-[#94b3d6]/30">
                      {(['chase', 'cockpit', 'tactical'] as const).map((mode) => (
                        <button
                          key={mode}
                          onClick={() => onUpdateSettings({ ...settings, cameraMode: mode })}
                          className={`cursor-pointer px-2.5 py-1 font-mono text-[10px] uppercase ${
                            settings.cameraMode === mode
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
              ) : (
                <GraphicsPanel graphics={settings.graphics} onChange={onUpdateGraphics} compact />
              )}
            </div>
          )}
        </div>

        {/* Top-Right: Mute toggle + compact personal best telemetry */}
        <div className="pointer-events-auto flex flex-col items-end gap-3">
          <button
            onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
            aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
            className="flex cursor-pointer items-center gap-2 border border-[#94b3d6]/30 bg-[#0d141e]/85 px-3 py-2 font-mono text-[11px] tracking-wider text-[#d9e4f0] uppercase hover:border-[#3ef29c]/70 hover:text-[#3ef29c]"
          >
            {settings.muted ? <VolumeX className="h-4 w-4 text-[#ff4d5a]" /> : <Volume2 className="h-4 w-4 text-[#3ef29c]" />}
            {settings.muted ? 'Muted' : 'Audio On'}
          </button>

          {records.sortiesFlown > 0 && (
            <div className="border border-[#94b3d6]/25 bg-[#0b111b]/82 px-4 py-2.5 text-right font-mono tabular-nums">
              <div className="flex items-center justify-end gap-1.5 text-[10px] tracking-[0.18em] text-[#ffb443] uppercase">
                <Trophy className="h-3 w-3" />
                Best Record
              </div>
              <div className="mt-1 text-lg font-bold text-[#f3f6fb]">
                {records.highScore.toLocaleString()}
              </div>
              <div className="mt-0.5 flex items-center justify-end gap-3 text-[10px] text-[#9fb2c8]">
                <span>WAVE {records.bestWave}</span>
                <span className="flex items-center gap-1">
                  <Crosshair className="h-3 w-3" />
                  {records.totalKills}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom flat control hint line */}
      <div className="relative flex flex-wrap items-center justify-between gap-3 border-t border-[#e7c5a2]/20 pt-3 font-mono text-[11px] tracking-wider text-[#e8edf5]/85">
        <div>
          <span className="text-[#3ef29c]">W/S</span> Pitch ·{' '}
          <span className="text-[#3ef29c]">A/D</span> Roll ·{' '}
          <span className="text-[#3ef29c]">Q/E</span> Yaw ·{' '}
          <span className="text-[#3ef29c]">Shift/Ctrl</span> Throttle ·{' '}
          <span className="text-[#ffb443]">Space</span> Cannon ·{' '}
          <span className="text-[#ffb443]">M / RMB</span> Missile ·{' '}
          <span className="text-[#ffb443]">X</span> Flares ·{' '}
          <span className="text-[#d2deec]">C</span> Cam ·{' '}
          <span className="text-[#d2deec]">Esc</span> Pause
        </div>
        <div className="text-[10px] tracking-[0.18em] text-[#f5c28d] uppercase">
          Enter to Launch · Gamepad Ready
        </div>
      </div>
    </div>
  );
}
