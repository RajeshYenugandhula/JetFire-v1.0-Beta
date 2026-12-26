import { useEffect, useState, type RefObject } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Shield,
  Volume2,
  VolumeX,
  Camera,
  Pause,
  SlidersHorizontal,
} from 'lucide-react';
import type { ControlSettings, GraphicsSettings, HudSnapshot } from '../game/types';
import { GraphicsPanel } from './GraphicsPanel';
import { MobileControls, type MobileTouchHandlers } from './MobileControls';

export interface HudDomRefs {
  boresight: RefObject<HTMLDivElement | null>;
  velocity: RefObject<HTMLDivElement | null>;
  targetBox: RefObject<HTMLDivElement | null>;
  targetRing: RefObject<SVGCircleElement | null>;
  targetLabel: RefObject<HTMLSpanElement | null>;
  targetHpFill: RefObject<HTMLDivElement | null>;
  leadPipper: RefObject<HTMLDivElement | null>;
  offscreenPtr: RefObject<HTMLDivElement | null>;
  horizonBar: RefObject<HTMLDivElement | null>;
}

interface FlightHudProps {
  hud: HudSnapshot;
  domRefs: HudDomRefs;
  settings: ControlSettings;
  graphics: GraphicsSettings;
  showMobileControls?: boolean;
  mobileHandlers?: MobileTouchHandlers;
  onUpdateGraphics: (next: GraphicsSettings) => void;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onPause: () => void;
}

const COMPASS_LABELS: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

const COMPASS_TICKS: number[] = [];
for (let d = 0; d < 360; d += 15) {
  COMPASS_TICKS.push(d);
}

function getCardinalLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function wrapDeltaDeg(tickDeg: number, headingDeg: number): number {
  let d = tickDeg - headingDeg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

export function FlightHud({
  hud,
  domRefs,
  settings,
  graphics,
  showMobileControls = false,
  mobileHandlers,
  onUpdateGraphics,
  onToggleMute,
  onCycleCamera,
  onPause,
}: FlightHudProps) {
  const [drawerMode, setDrawerMode] = useState<'none' | 'controls' | 'gfx'>('none');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyG' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        setDrawerMode((prev) => (prev === 'gfx' ? 'none' : 'gfx'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pitchMode = hud.pitchDeg > 2.5 ? 'CLIMB' : hud.pitchDeg < -2.5 ? 'DIVE' : 'LEVEL';
  const bankAbs = Math.abs(Math.round(hud.rollDeg));
  const bankDir = Math.abs(hud.rollDeg) < 2 ? '' : hud.rollDeg > 0 ? 'R' : 'L';
  const vsi = Math.round(hud.verticalSpeedFpm / 10) * 10;
  const vsiText = `${vsi >= 0 ? '+' : ''}${vsi} FPM`;

  const hullPct = Math.max(0, Math.min(100, (hud.hull / hud.maxHull) * 100));
  const hullColor = hullPct > 55 ? '#3ef29c' : hullPct > 28 ? '#ffb443' : '#ff4d5a';

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden select-none">
      {/* === 60fps DIRECT-DOM PROJECTED SYMBOLOGY (Zero React Re-renders) === */}
      {/* Subtle Artificial Horizon Line */}
      <div
        ref={domRefs.horizonBar}
        className="absolute left-1/2 top-1/2 h-[2px] w-44 -translate-x-1/2 -translate-y-1/2"
        style={{ willChange: 'transform', opacity: 0.4 }}
      >
        <div className="flex w-full items-center justify-between">
          <div className="h-[1.5px] w-14 bg-[#3ef29c]" />
          <div className="h-[1.5px] w-14 bg-[#3ef29c]" />
        </div>
      </div>

      {/* Boresight Nose Aim Crosshair */}
      <div
        ref={domRefs.boresight}
        className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2"
        style={{ willChange: 'transform' }}
      >
        <svg width="34" height="34" viewBox="0 0 34 34" className="opacity-80">
          <circle cx="17" cy="17" r="2.2" fill="#3ef29c" />
          <path d="M5 17 H12 M22 17 H29 M17 5 V12 M17 22 V29" stroke="#3ef29c" strokeWidth="1.5" />
        </svg>
        {/* Hit confirm chevrons */}
        {hud.hitConfirmAlpha > 0.04 && (
          <svg
            width="44"
            height="44"
            viewBox="0 0 44 44"
            className="absolute -left-[5px] -top-[5px]"
            style={{ opacity: hud.hitConfirmAlpha }}
          >
            <path
              d="M9 9 L15 15 M35 9 L29 15 M9 35 L15 29 M35 35 L29 29"
              stroke="#fff0a6"
              strokeWidth="2.4"
            />
          </svg>
        )}
      </div>

      {/* Velocity Vector Flight-Path Marker */}
      <div
        ref={domRefs.velocity}
        className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2"
        style={{ willChange: 'transform' }}
      >
        <svg width="26" height="26" viewBox="0 0 26 26" className="opacity-70">
          <circle cx="13" cy="13" r="5" fill="none" stroke="#3ef29c" strokeWidth="1.4" />
          <path d="M2 13 H8 M18 13 H24 M13 8 V4" stroke="#3ef29c" strokeWidth="1.4" />
        </svg>
      </div>

      {/* Lead-Target Gunnery Pipper */}
      <div
        ref={domRefs.leadPipper}
        className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2"
        style={{ willChange: 'transform', opacity: 0 }}
      >
        <svg width="24" height="24" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="8" fill="none" stroke="#ffb443" strokeWidth="1.5" strokeDasharray="3 2" />
          <circle cx="12" cy="12" r="1.8" fill="#ffb443" />
        </svg>
      </div>

      {/* Projected Target Bracket & Lock Ring */}
      <div
        ref={domRefs.targetBox}
        className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2"
        style={{ willChange: 'transform', opacity: 0 }}
      >
        <div className="relative flex h-14 w-14 items-center justify-center">
          <svg width="56" height="56" viewBox="0 0 56 56">
            {/* Corner brackets */}
            <path
              d="M4 16 V4 H16 M40 4 H52 V16 M52 40 V52 H40 M16 52 H4 V40"
              fill="none"
              stroke={hud.lockActive ? '#ff4d5a' : '#ffb443'}
              strokeWidth="2"
            />
            <circle
              ref={domRefs.targetRing}
              cx="28"
              cy="28"
              r="22"
              fill="none"
              stroke="#ff4d5a"
              strokeWidth="2.2"
              strokeDasharray="138.2"
              strokeDashoffset="138.2"
              transform="rotate(-90 28 28)"
            />
          </svg>
          <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-center">
            <span
              ref={domRefs.targetLabel}
              className="block font-mono text-[10px] font-semibold tracking-wider text-[#ffe8bd] drop-shadow"
            >
              TGT
            </span>
            <div className="mx-auto mt-0.5 h-[3px] w-12 bg-black/60">
              <div ref={domRefs.targetHpFill} className="h-full bg-[#ff4d5a]" style={{ width: '100%' }} />
            </div>
          </div>
        </div>
      </div>

      {/* Off-Screen Nearest Target Directional Arrow */}
      <div
        ref={domRefs.offscreenPtr}
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        style={{ willChange: 'transform', opacity: 0 }}
      >
        <svg width="26" height="26" viewBox="0 0 26 26">
          <path d="M22 13 L6 5 L10 13 L6 21 Z" fill="#ffb443" fillOpacity="0.92" />
        </svg>
      </div>

      {/* === PERIMETER TACTICAL HUD CLUSTERS (Zero backdrop-filter) === */}

      {/* TOP BAR: Heading tape (center), Wave/Score (left), Quick Utility (right) */}
      <div
        className={`absolute inset-x-0 top-0 flex items-start justify-between ${
          showMobileControls ? 'px-3 pt-2' : 'p-4 sm:px-6'
        }`}
        style={
          showMobileControls
            ? {
                paddingLeft: 'max(12px, env(safe-area-inset-left))',
                paddingRight: 'max(12px, env(safe-area-inset-right))',
                paddingTop: 'max(8px, env(safe-area-inset-top))',
              }
            : undefined
        }
      >
        {/* Top-Left: Wave, Score & Kills (+ compact Radar & SPD/ALT in mobile landscape) */}
        <div className="flex flex-col items-start gap-1.5">
          <div
            className={`border border-[#94b3d6]/25 bg-[#0a0f17]/75 font-mono tabular-nums ${
              showMobileControls ? 'px-2.5 py-1' : 'px-3.5 py-2'
            }`}
          >
            <div
              className={`flex items-center gap-2 text-[#9eb4cc] uppercase ${
                showMobileControls ? 'text-[9px] tracking-[0.12em]' : 'gap-3 text-[10px] tracking-[0.18em]'
              }`}
            >
              <span>W{String(hud.wave).padStart(2, '0')}/06</span>
              <span className="text-[#ffb443]">{hud.enemiesRemaining} TGT</span>
            </div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span
                className={`font-bold tracking-wider text-[#f3f7fc] ${
                  showMobileControls ? 'text-sm leading-none' : 'text-xl'
                }`}
              >
                {hud.score.toLocaleString()}
              </span>
              {hud.comboCount > 1 && (
                <span className="text-[10px] font-semibold text-[#3ef29c]">x{hud.comboCount}</span>
              )}
            </div>
          </div>

          {showMobileControls && (
            <div className="flex items-start gap-1.5">
              {/* Compact Top-Left Radar Scope (clear of thumb controls) */}
              <div className="relative h-[68px] w-[68px] border border-[#3ef29c]/40 bg-[#07100e]/82">
                <svg viewBox="-1 -1 2 2" className="h-full w-full">
                  <circle cx="0" cy="0" r="0.92" fill="none" stroke="#3ef29c" strokeOpacity="0.24" strokeWidth="0.025" />
                  <circle cx="0" cy="0" r="0.48" fill="none" stroke="#3ef29c" strokeOpacity="0.18" strokeWidth="0.02" />
                  <line x1="-0.92" y1="0" x2="0.92" y2="0" stroke="#3ef29c" strokeOpacity="0.16" strokeWidth="0.02" />
                  <line x1="0" y1="-0.92" x2="0" y2="0.92" stroke="#3ef29c" strokeOpacity="0.16" strokeWidth="0.02" />
                  <polygon points="0,-0.12 -0.08,0.09 0.08,0.09" fill="#3ef29c" />
                  {hud.radarBlips.map((b, i) => (
                    <circle
                      key={i}
                      cx={b.dx}
                      cy={-b.dz}
                      r={b.kind === 'boss' ? 0.12 : b.kind === 'missile' ? 0.07 : 0.085}
                      fill={
                        b.kind === 'missile'
                          ? '#fff0a6'
                          : b.kind === 'boss'
                            ? '#ff4d5a'
                            : b.kind === 'striker'
                              ? '#ffb443'
                              : '#ff7d6e'
                      }
                    />
                  ))}
                </svg>
              </div>
              <div className="border border-[#94b3d6]/25 bg-[#0a0f17]/75 px-2 py-1 font-mono text-[9px] leading-tight tabular-nums text-[#dce6f2]">
                <div className="text-[#9eb4cc]">
                  SPD <span className="font-bold text-[#f3f7fc]">{hud.speedKts}</span>
                </div>
                <div className="mt-0.5 text-[#9eb4cc]">
                  ALT <span className="font-bold text-[#f3f7fc]">{hud.altitudeFt}</span>
                </div>
                <div className={`mt-0.5 font-bold ${hud.afterburner ? 'text-[#62efff]' : 'text-[#3ef29c]'}`}>
                  {hud.afterburner ? 'AB' : 'THR'} {hud.throttlePct}%
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Top-Center: Scrolling Compass Tape + Attitude Strip + Boss Ace Bar */}
        <div className="flex flex-col items-center gap-1">
          {/* Scrolling Compass Tape */}
          <div
            className={`relative overflow-hidden border border-[#94b3d6]/30 bg-[#0a0f17]/80 ${
              showMobileControls ? 'h-8 w-[min(250px,42vw)]' : 'h-10 w-[min(320px,52vw)]'
            }`}
          >
            {/* Center Pointer Triangle */}
            <div className="pointer-events-none absolute left-1/2 top-0 z-10 -translate-x-1/2">
              <div className="h-0 w-0 border-x-[5px] border-t-[6px] border-x-transparent border-t-[#3ef29c]" />
            </div>
            {/* Moving Ticks */}
            <div className="relative h-full w-full font-mono text-[10px] tabular-nums">
              {COMPASS_TICKS.map((deg) => {
                const delta = wrapDeltaDeg(deg, hud.headingDeg);
                if (Math.abs(delta) > 76) return null;
                const leftPct = 50 + (delta / 76) * 50;
                const label = COMPASS_LABELS[deg];
                const isNorth = deg === 0;
                const isMajor = deg % 45 === 0;
                return (
                  <div
                    key={deg}
                    className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
                    style={{ left: `${leftPct}%` }}
                  >
                    <div
                      className={`w-[1.5px] ${
                        isNorth
                          ? 'h-3 bg-[#ff4d5a]'
                          : isMajor
                            ? 'h-2.5 bg-[#3ef29c]'
                            : 'h-1.5 bg-[#8ca4be]/70'
                      }`}
                    />
                    <span
                      className={`mt-1 leading-none ${
                        isNorth
                          ? 'font-bold text-[#ff6d78]'
                          : label
                            ? 'font-semibold text-[#e6eff8]'
                            : 'text-[9px] text-[#8ba2ba]'
                      }`}
                    >
                      {label ?? String(deg).padStart(3, '0')}
                    </span>
                  </div>
                );
              })}
            </div>
            {/* Side edge fade */}
            <div
              className="pointer-events-none absolute inset-y-0 left-0 w-8"
              style={{ background: 'linear-gradient(90deg, rgba(10,15,23,0.92), transparent)' }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 right-0 w-8"
              style={{ background: 'linear-gradient(270deg, rgba(10,15,23,0.92), transparent)' }}
            />
          </div>

          {/* Numeric Heading + Attitude / VSI / Bank / Inverted Strip */}
          <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 border border-[#94b3d6]/25 bg-[#0a0f17]/78 px-3 py-1 font-mono text-[10px] tabular-nums text-[#d8e6f5]">
            <span className="font-bold text-[#3ef29c]">
              {getCardinalLabel(hud.headingDeg)} {String(hud.headingDeg).padStart(3, '0')}°
            </span>
            <span className="border-l border-[#94b3d6]/25 pl-2.5">
              <span
                className={
                  pitchMode === 'CLIMB'
                    ? 'text-[#3ef29c]'
                    : pitchMode === 'DIVE'
                      ? 'text-[#ffb443]'
                      : 'text-[#d8e6f5]'
                }
              >
                {pitchMode}
              </span>{' '}
              {hud.pitchDeg >= 0 ? `+${Math.round(hud.pitchDeg)}` : Math.round(hud.pitchDeg)}°
            </span>
            <span className="border-l border-[#94b3d6]/25 pl-2.5 text-[#c8d8e8]">
              {bankAbs}°{bankDir}
            </span>
            <span className="hidden border-l border-[#94b3d6]/25 pl-2.5 text-[#a9bfd4] sm:inline">
              {vsiText}
            </span>
            <span className="border-l border-[#94b3d6]/25 pl-2.5 text-[#cfdceb]">
              {hud.gLoad.toFixed(1)}G
            </span>
            <span className="hidden border-l border-[#94b3d6]/25 pl-2.5 text-[#8fa6be] sm:inline">
              {hud.fps} FPS
            </span>
            {hud.inverted && (
              <span className="border border-[#ff4d5a]/85 bg-[#2d0d14] px-1.5 py-0.5 text-[9px] font-bold tracking-[0.14em] text-[#ffccd1] uppercase">
                INVERTED
              </span>
            )}
          </div>

          {hud.boss && (
            <div className="w-[min(360px,56vw)] border border-[#ff4d5a]/65 bg-[#120b10]/88 px-3.5 py-2">
              <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.18em] uppercase">
                <span className="font-bold text-[#ff6d78]">
                  ACE · {hud.boss.name}
                </span>
                <span className="text-[#f4c0c5]">
                  {hud.boss.charging ? 'MISSILE CHARGE' : `PHASE ${hud.boss.phase}`}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full bg-[#2a171d]">
                <div
                  className="h-full bg-[#ff4d5a] transition-[width] duration-75"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.boss.hp / hud.boss.maxHp) * 100))}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Top-Right: Compact Utility Actions (+ Slim Hull Bar in mobile landscape) */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-1">
            {showMobileControls && (
              <button
                type="button"
                onClick={() => setDrawerMode((v) => (v === 'gfx' ? 'none' : 'gfx'))}
                title="Graphics & Color"
                className={`flex cursor-pointer items-center justify-center border p-2 ${
                  drawerMode === 'gfx'
                    ? 'border-[#ffb443]/80 bg-[#231b0d]/92 text-[#ffdfa6]'
                    : 'border-[#94b3d6]/25 bg-[#0a0f17]/75 text-[#d5e3f2]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              onClick={onCycleCamera}
              title="Switch Camera (C)"
              className={`flex cursor-pointer items-center gap-1 border border-[#94b3d6]/25 bg-[#0a0f17]/75 font-mono text-[10px] tracking-wider text-[#d5e3f2] uppercase hover:border-[#3ef29c]/60 hover:text-[#3ef29c] ${
                showMobileControls ? 'px-2 py-2' : 'gap-1.5 px-2.5 py-2'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              {!showMobileControls && hud.cameraMode}
            </button>
            <button
              onClick={onToggleMute}
              title="Toggle Audio"
              className="flex cursor-pointer items-center justify-center border border-[#94b3d6]/25 bg-[#0a0f17]/75 p-2 text-[#d5e3f2] hover:border-[#3ef29c]/60 hover:text-[#3ef29c]"
            >
              {settings.muted ? <VolumeX className="h-3.5 w-3.5 text-[#ff4d5a]" /> : <Volume2 className="h-3.5 w-3.5 text-[#3ef29c]" />}
            </button>
            <button
              onClick={onPause}
              title="Pause (Esc)"
              className="flex cursor-pointer items-center justify-center border border-[#94b3d6]/25 bg-[#0a0f17]/75 p-2 text-[#d5e3f2] hover:border-[#ffb443]/70 hover:text-[#ffb443]"
            >
              <Pause className="h-3.5 w-3.5" />
            </button>
          </div>

          {showMobileControls && (
            <div className="pointer-events-none w-[124px] border border-[#94b3d6]/25 bg-[#0a0f17]/78 px-2 py-1 font-mono tabular-nums">
              <div className="flex items-center justify-between text-[9px] uppercase">
                <span className="flex items-center gap-1 text-[#9eb4cc]">
                  <Shield className="h-2.5 w-2.5" style={{ color: hullColor }} />
                  HULL
                </span>
                <span className="font-bold" style={{ color: hullColor }}>
                  {hud.hull}%
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full bg-[#1a2433]">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{ width: `${hullPct}%`, backgroundColor: hullColor }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* CENTER-UPPER ALERTS (Non-intrusive, sharp aviation typography) */}
      <div
        className={`absolute inset-x-0 flex flex-col items-center gap-1.5 ${
          showMobileControls ? 'top-16' : 'top-28 gap-2'
        }`}
      >
        {hud.waveBanner && (
          <div className="border-y border-[#ffb443]/70 bg-[#0d141e]/82 px-6 py-1.5 font-display text-xl font-bold tracking-[0.22em] text-[#ffdfa6] uppercase">
            {hud.waveBanner}
          </div>
        )}
        {hud.killBanner && (
          <div className="bg-[#0e1e18]/80 px-4 py-1 font-mono text-xs font-semibold tracking-[0.18em] text-[#3ef29c] uppercase">
            {hud.killBanner}
          </div>
        )}
        {hud.incomingMissile && (
          <div className="border border-[#ff4d5a] bg-[#2a0c12]/88 px-5 py-1 font-mono text-xs font-bold tracking-[0.24em] text-[#ffccd1] uppercase">
            MISSILE INBOUND — DEPLOY FLARES [X]
          </div>
        )}
        {hud.pullUpWarning && (
          <div className="border border-[#ff4d5a]/85 bg-[#2a140a]/88 px-5 py-1 font-mono text-xs font-bold tracking-[0.24em] text-[#ffd48a] uppercase">
            TERRAIN · PULL UP
          </div>
        )}
        {hud.stallWarning && !hud.pullUpWarning && (
          <div className="border border-[#ffb443]/80 bg-[#221908]/85 px-4 py-1 font-mono text-[11px] font-semibold tracking-[0.2em] text-[#ffd894] uppercase">
            LOW AIRSPEED · THROTTLE UP
          </div>
        )}
        {hud.boundaryWarning && (
          <div className="border border-[#ffb443]/70 bg-[#0d141e]/82 px-4 py-1 font-mono text-[11px] tracking-[0.2em] text-[#ffb443] uppercase">
            RETURN TO CANYON SECTOR
          </div>
        )}
      </div>

      {/* DESKTOP BOTTOM CLUSTERS (Hidden while Mobile Landscape Controls are active) */}
      {!showMobileControls && (
        <>
          {/* BOTTOM LEFT: Mini Radar + Airspeed / Altitude / Throttle */}
          <div className="absolute bottom-4 left-4 flex items-end gap-3 sm:left-6">
            {/* Tactical Radar Scope */}
            <div className="relative h-28 w-28 border border-[#3ef29c]/40 bg-[#07100e]/82">
              <svg viewBox="-1 -1 2 2" className="h-full w-full">
                <circle cx="0" cy="0" r="0.92" fill="none" stroke="#3ef29c" strokeOpacity="0.22" strokeWidth="0.02" />
                <circle cx="0" cy="0" r="0.48" fill="none" stroke="#3ef29c" strokeOpacity="0.18" strokeWidth="0.015" />
                <line x1="-0.92" y1="0" x2="0.92" y2="0" stroke="#3ef29c" strokeOpacity="0.16" strokeWidth="0.015" />
                <line x1="0" y1="-0.92" x2="0" y2="0.92" stroke="#3ef29c" strokeOpacity="0.16" strokeWidth="0.015" />
                {/* Player heading cone */}
                <path d="M0 0 L-0.42 -0.82 M0 0 L0.42 -0.82" stroke="#3ef29c" strokeOpacity="0.28" strokeWidth="0.018" />
                <polygon points="0,-0.1 -0.07,0.08 0.07,0.08" fill="#3ef29c" />

                {hud.radarBlips.map((b, i) => {
                  const cx = b.dx;
                  const cy = -b.dz;
                  const fill =
                    b.kind === 'missile'
                      ? '#fff0a6'
                      : b.kind === 'boss'
                        ? '#ff4d5a'
                        : b.kind === 'striker'
                          ? '#ffb443'
                          : '#ff7d6e';
                  const r = b.kind === 'boss' ? 0.1 : b.kind === 'missile' ? 0.055 : 0.068;
                  return (
                    <g key={i}>
                      <circle cx={cx} cy={cy} r={r} fill={fill} />
                      {b.isLocked && (
                        <circle cx={cx} cy={cy} r={r + 0.05} fill="none" stroke="#ff4d5a" strokeWidth="0.025" />
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Speed / Altitude / Throttle numeric strip */}
            <div className="border border-[#94b3d6]/25 bg-[#0a0f17]/78 px-3.5 py-2.5 font-mono tabular-nums">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10px] text-[#9eb4cc]">
                <span>SPD</span>
                <span>ALT</span>
                <span className="text-base font-bold leading-none text-[#f3f7fc]">
                  {hud.speedKts}
                  <span className="ml-0.5 text-[9px] font-normal text-[#8da3ba]">KTS</span>
                </span>
                <span className="text-base font-bold leading-none text-[#f3f7fc]">
                  {hud.altitudeFt}
                  <span className="ml-0.5 text-[9px] font-normal text-[#8da3ba]">FT</span>
                </span>
              </div>
              <div className="mt-2.5">
                <div className="flex items-center justify-between text-[9px] tracking-wider uppercase">
                  <span className={hud.afterburner ? 'font-bold text-[#62efff]' : 'text-[#9eb4cc]'}>
                    {hud.afterburner ? 'AFTERBURNER' : 'THROTTLE'}
                  </span>
                  <span className="text-[#edf2f8]">{hud.throttlePct}%</span>
                </div>
                <div className="mt-1 h-1.5 w-32 bg-[#1a2433]">
                  <div
                    className="h-full transition-[width] duration-75"
                    style={{
                      width: `${hud.throttlePct}%`,
                      backgroundColor: hud.afterburner ? '#62efff' : '#3ef29c',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* BOTTOM CENTER: Collapsible Controls & Live GFX Tuning Drawer */}
          <div className="pointer-events-auto absolute bottom-4 left-1/2 flex -translate-x-1/2 flex-col items-center">
            {drawerMode === 'controls' && (
              <div className="mb-1.5 hidden max-w-[92vw] whitespace-nowrap border border-[#94b3d6]/28 bg-[#0a0f17]/92 px-4 py-1.5 font-mono text-[10px] tracking-wider text-[#d5e2f0] md:block">
                W/S Pitch · A/D Roll · Q/E Yaw · Shift/Ctrl Throttle · Space Cannon · M/RMB Missile · X Flare · C Cam · G GFX
              </div>
            )}
            {drawerMode === 'gfx' && (
              <div className="mb-1.5 w-[min(640px,88vw)] border border-[#ffb443]/40 bg-[#0a0f17]/95 p-3.5 shadow-2xl">
                <GraphicsPanel graphics={graphics} onChange={onUpdateGraphics} compact />
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDrawerMode((v) => (v === 'controls' ? 'none' : 'controls'))}
                className={`hidden cursor-pointer items-center gap-1 border px-3 py-1 font-mono text-[9px] tracking-[0.18em] uppercase md:flex ${
                  drawerMode === 'controls'
                    ? 'border-[#3ef29c]/70 bg-[#10261e]/92 text-[#3ef29c]'
                    : 'border-[#94b3d6]/25 bg-[#0a0f17]/78 text-[#b4c7dc] hover:text-[#3ef29c]'
                }`}
              >
                {drawerMode === 'controls' ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronUp className="h-3 w-3" />
                )}
                Controls
              </button>
              <button
                type="button"
                onClick={() => setDrawerMode((v) => (v === 'gfx' ? 'none' : 'gfx'))}
                title="Live Graphics & Color Grading (G)"
                className={`flex cursor-pointer items-center gap-1.5 border px-3 py-1 font-mono text-[9px] tracking-[0.18em] uppercase ${
                  drawerMode === 'gfx'
                    ? 'border-[#ffb443]/80 bg-[#231b0d]/94 text-[#ffdfa6]'
                    : 'border-[#94b3d6]/25 bg-[#0a0f17]/78 text-[#b4c7dc] hover:text-[#ffb443]'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                GFX [G]
              </button>
            </div>
          </div>

          {/* BOTTOM RIGHT: Hull Integrity & Weapon Loadout */}
          <div className="absolute bottom-4 right-4 border border-[#94b3d6]/25 bg-[#0a0f17]/78 px-4 py-2.5 font-mono tabular-nums sm:right-6">
            <div className="flex items-center justify-between gap-6">
              <span className="flex items-center gap-1.5 text-[10px] tracking-[0.16em] text-[#9eb4cc] uppercase">
                <Shield className="h-3.5 w-3.5" style={{ color: hullColor }} />
                HULL
              </span>
              <span className="text-sm font-bold" style={{ color: hullColor }}>
                {hud.hull}%
              </span>
            </div>
            <div className="mt-1 h-2 w-40 bg-[#1a2433]">
              <div
                className="h-full transition-[width] duration-75"
                style={{ width: `${hullPct}%`, backgroundColor: hullColor }}
              />
            </div>

            <div className="mt-2.5 grid grid-cols-3 gap-3 text-center">
              <div>
                <div className="text-[9px] tracking-wider text-[#90a6bd] uppercase">
                  {hud.cannonOverheated ? 'HOT!' : 'GUN'}
                </div>
                <div className="mt-1 h-1.5 w-full bg-[#1a2433]">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.round(hud.cannonHeat * 100)}%`,
                      backgroundColor: hud.cannonOverheated ? '#ff4d5a' : '#ffb443',
                    }}
                  />
                </div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-[#90a6bd] uppercase">MSL [M]</div>
                <div className="text-sm font-bold leading-tight text-[#f3f7fc]">
                  {hud.missiles}/{hud.maxMissiles}
                </div>
              </div>
              <div>
                <div className="text-[9px] tracking-wider text-[#90a6bd] uppercase">FLR [X]</div>
                <div className="text-sm font-bold leading-tight text-[#f3f7fc]">
                  {hud.flares}/{hud.maxFlares}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* MOBILE LANDSCAPE CONTROLS & COMPACT GFX DRAWER */}
      {showMobileControls && (
        <>
          {drawerMode === 'gfx' && (
            <div className="pointer-events-auto absolute left-1/2 top-14 z-30 max-h-[72dvh] w-[min(560px,86vw)] -translate-x-1/2 overflow-y-auto border border-[#ffb443]/45 bg-[#0a0f17]/96 p-3 shadow-2xl tactical-scroll">
              <div className="mb-2 flex items-center justify-between border-b border-[#94b3d6]/20 pb-1.5">
                <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#ffb443] uppercase">
                  Live Graphics &amp; Color
                </span>
                <button
                  type="button"
                  onClick={() => setDrawerMode('none')}
                  className="cursor-pointer border border-[#94b3d6]/30 px-2 py-0.5 font-mono text-[9px] text-[#dce6f2] uppercase"
                >
                  Close
                </button>
              </div>
              <GraphicsPanel graphics={graphics} onChange={onUpdateGraphics} compact />
            </div>
          )}
          {mobileHandlers && <MobileControls hud={hud} handlers={mobileHandlers} />}
        </>
      )}
    </div>
  );
}
