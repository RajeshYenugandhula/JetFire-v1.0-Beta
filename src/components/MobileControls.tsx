import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Crosshair, Flame, ShieldAlert, ChevronLeft, ChevronRight } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

export interface MobileTouchHandlers {
  onStickChange: (pitch: number, roll: number) => void;
  onYawChange: (yaw: number) => void;
  onThrottleChange: (level: number | null) => void;
  onCannonChange: (active: boolean) => void;
  onFireMissile: () => void;
  onDeployFlare: () => void;
  onReset: () => void;
}

interface MobileControlsProps {
  hud: HudSnapshot;
  handlers: MobileTouchHandlers;
}

const DEADZONE = 0.08;

function applyDeadzone(v: number): number {
  const abs = Math.abs(v);
  if (abs <= DEADZONE) return 0;
  return Math.sign(v) * ((abs - DEADZONE) / (1 - DEADZONE));
}

export function MobileControls({ hud, handlers }: MobileControlsProps) {
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const stickPuckRef = useRef<HTMLDivElement | null>(null);
  const stickPtrId = useRef<number | null>(null);

  const throttleRef = useRef<HTMLDivElement | null>(null);
  const throttlePtrId = useRef<number | null>(null);

  const cannonPtrId = useRef<number | null>(null);
  const yawLeftPtrId = useRef<number | null>(null);
  const yawRightPtrId = useRef<number | null>(null);
  const yawState = useRef<{ left: boolean; right: boolean }>({ left: false, right: false });

  const [cannonPressed, setCannonPressed] = useState(false);
  const [yawDir, setYawDir] = useState<-1 | 0 | 1>(0);
  const [throttlePreview, setThrottlePreview] = useState<number | null>(null);

  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    return () => {
      handlersRef.current.onReset();
    };
  }, []);

  const updateStickFromEvent = (e: ReactPointerEvent<HTMLDivElement>) => {
    const base = stickBaseRef.current;
    const puck = stickPuckRef.current;
    if (!base || !puck) return;

    const rect = base.getBoundingClientRect();
    const maxRadius = rect.width * 0.36;
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;

    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius && dist > 0.001) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    puck.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;

    const normX = dx / maxRadius; // right = +1
    const normY = dy / maxRadius; // down = +1

    // Match engine convention:
    //   pitch: +1 pulls nose up (drag stick down like a real flight yoke)
    //   roll:  +1 rolls left (drag stick left gives -normX)
    handlersRef.current.onStickChange(applyDeadzone(normY), applyDeadzone(-normX));
  };

  const releaseStick = (e?: ReactPointerEvent<HTMLDivElement>) => {
    if (e && stickPtrId.current !== e.pointerId) return;
    stickPtrId.current = null;
    if (stickPuckRef.current) {
      stickPuckRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    handlersRef.current.onStickChange(0, 0);
  };

  const updateThrottleFromEvent = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = throttleRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const raw = 1 - (e.clientY - rect.top) / rect.height;
    const level = Math.max(0.14, Math.min(1, raw));
    setThrottlePreview(level);
    handlersRef.current.onThrottleChange(level);
  };

  const syncYaw = () => {
    const v = (yawState.current.left ? 1 : 0) - (yawState.current.right ? 1 : 0);
    setYawDir(v as -1 | 0 | 1);
    handlersRef.current.onYawChange(v);
  };

  const displayThrottlePct =
    throttlePreview !== null ? Math.round(throttlePreview * 100) : hud.throttlePct;
  const isAB = displayThrottlePct > 86;

  // SVG rings
  const gunRadius = 33;
  const gunCirc = 2 * Math.PI * gunRadius;
  const gunDashOffset = gunCirc * (1 - Math.max(0, Math.min(1, hud.cannonHeat)));

  const mslRadius = 25;
  const mslCirc = 2 * Math.PI * mslRadius;
  const mslDashOffset = mslCirc * (1 - Math.max(0, Math.min(1, hud.lockProgress)));

  return (
    <div className="pointer-events-none fixed inset-0 z-20 select-none" style={{ touchAction: 'none' }}>
      {/* === LEFT THUMB ZONE: Vertical Throttle Slider + Yaw Rudder + Virtual Flight Stick === */}
      <div
        className="pointer-events-auto absolute flex items-end gap-2.5"
        style={{
          bottom: 'max(12px, env(safe-area-inset-bottom))',
          left: 'max(12px, env(safe-area-inset-left))',
          touchAction: 'none',
        }}
      >
        {/* Vertical Throttle Lever */}
        <div className="flex flex-col items-center gap-1">
          <span
            className={`font-mono text-[9px] font-bold tracking-wider tabular-nums ${
              isAB ? 'text-[#62efff]' : 'text-[#b7cbe0]'
            }`}
          >
            {isAB ? 'AB' : `${displayThrottlePct}%`}
          </span>
          <div
            ref={throttleRef}
            onPointerDown={(e) => {
              e.preventDefault();
              throttlePtrId.current = e.pointerId;
              e.currentTarget.setPointerCapture(e.pointerId);
              updateThrottleFromEvent(e);
            }}
            onPointerMove={(e) => {
              if (throttlePtrId.current !== e.pointerId) return;
              e.preventDefault();
              updateThrottleFromEvent(e);
            }}
            onPointerUp={(e) => {
              if (throttlePtrId.current !== e.pointerId) return;
              throttlePtrId.current = null;
              setThrottlePreview(null);
            }}
            onPointerCancel={(e) => {
              if (throttlePtrId.current !== e.pointerId) return;
              throttlePtrId.current = null;
              setThrottlePreview(null);
            }}
            className="relative w-9 overflow-hidden border border-[#94b3d6]/40 bg-[#080d14]/78"
            style={{ height: 'clamp(112px, 34vh, 152px)', touchAction: 'none' }}
          >
            {/* Afterburner threshold marker (top 14%) */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[14%] border-b border-[#62efff]/55 bg-[#62efff]/12" />
            {/* Active thrust fill */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0"
              style={{
                height: `${displayThrottlePct}%`,
                backgroundColor: isAB ? 'rgba(98, 239, 255, 0.42)' : 'rgba(62, 242, 156, 0.36)',
                borderTop: `2px solid ${isAB ? '#62efff' : '#3ef29c'}`,
              }}
            />
            {/* Tick lines */}
            {[25, 50, 75].map((pct) => (
              <div
                key={pct}
                className="pointer-events-none absolute inset-x-1 border-t border-[#94b3d6]/25"
                style={{ bottom: `${pct}%` }}
              />
            ))}
          </div>
        </div>

        {/* Yaw Rudder Bar + Pitch/Roll Stick */}
        <div className="flex flex-col items-center gap-1.5">
          {/* Yaw L / R Buttons */}
          <div className="flex w-full items-center justify-between gap-1.5">
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                yawLeftPtrId.current = e.pointerId;
                e.currentTarget.setPointerCapture(e.pointerId);
                yawState.current.left = true;
                syncYaw();
              }}
              onPointerUp={(e) => {
                if (yawLeftPtrId.current !== e.pointerId) return;
                yawLeftPtrId.current = null;
                yawState.current.left = false;
                syncYaw();
              }}
              onPointerCancel={(e) => {
                if (yawLeftPtrId.current !== e.pointerId) return;
                yawLeftPtrId.current = null;
                yawState.current.left = false;
                syncYaw();
              }}
              className={`flex h-7 flex-1 items-center justify-center gap-0.5 border font-mono text-[9px] font-bold tracking-wider uppercase ${
                yawDir === 1
                  ? 'border-[#3ef29c] bg-[#143a2c]/90 text-[#baffde]'
                  : 'border-[#94b3d6]/35 bg-[#080d14]/76 text-[#b8cce0]'
              }`}
              style={{ touchAction: 'none' }}
            >
              <ChevronLeft className="h-3 w-3" />
              YAW
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                yawRightPtrId.current = e.pointerId;
                e.currentTarget.setPointerCapture(e.pointerId);
                yawState.current.right = true;
                syncYaw();
              }}
              onPointerUp={(e) => {
                if (yawRightPtrId.current !== e.pointerId) return;
                yawRightPtrId.current = null;
                yawState.current.right = false;
                syncYaw();
              }}
              onPointerCancel={(e) => {
                if (yawRightPtrId.current !== e.pointerId) return;
                yawRightPtrId.current = null;
                yawState.current.right = false;
                syncYaw();
              }}
              className={`flex h-7 flex-1 items-center justify-center gap-0.5 border font-mono text-[9px] font-bold tracking-wider uppercase ${
                yawDir === -1
                  ? 'border-[#3ef29c] bg-[#143a2c]/90 text-[#baffde]'
                  : 'border-[#94b3d6]/35 bg-[#080d14]/76 text-[#b8cce0]'
              }`}
              style={{ touchAction: 'none' }}
            >
              YAW
              <ChevronRight className="h-3 w-3" />
            </button>
          </div>

          {/* Virtual Pitch/Roll Joystick */}
          <div
            ref={stickBaseRef}
            onPointerDown={(e) => {
              e.preventDefault();
              stickPtrId.current = e.pointerId;
              e.currentTarget.setPointerCapture(e.pointerId);
              updateStickFromEvent(e);
            }}
            onPointerMove={(e) => {
              if (stickPtrId.current !== e.pointerId) return;
              e.preventDefault();
              updateStickFromEvent(e);
            }}
            onPointerUp={releaseStick}
            onPointerCancel={releaseStick}
            className="relative flex items-center justify-center rounded-full border border-[#3ef29c]/42 bg-[#080f14]/66"
            style={{
              width: 'clamp(112px, 31vh, 138px)',
              height: 'clamp(112px, 31vh, 138px)',
              touchAction: 'none',
            }}
          >
            {/* Axis crosshairs & micro labels */}
            <div className="pointer-events-none absolute inset-x-4 top-1/2 h-[1px] -translate-y-1/2 bg-[#3ef29c]/22" />
            <div className="pointer-events-none absolute inset-y-4 left-1/2 w-[1px] -translate-x-1/2 bg-[#3ef29c]/22" />
            <div className="pointer-events-none absolute inset-5 rounded-full border border-[#3ef29c]/18" />
            <span className="pointer-events-none absolute top-1.5 font-mono text-[8px] font-semibold tracking-widest text-[#9cb6cb]/80">
              DN
            </span>
            <span className="pointer-events-none absolute bottom-1.5 font-mono text-[8px] font-semibold tracking-widest text-[#9cb6cb]/80">
              UP
            </span>
            <span className="pointer-events-none absolute left-2 font-mono text-[8px] font-semibold text-[#9cb6cb]/80">
              L
            </span>
            <span className="pointer-events-none absolute right-2 font-mono text-[8px] font-semibold text-[#9cb6cb]/80">
              R
            </span>

            {/* Moving thumb puck */}
            <div
              ref={stickPuckRef}
              className="pointer-events-none flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#3ef29c]/85 bg-[#10291f]/88"
              style={{ willChange: 'transform', transform: 'translate3d(0px, 0px, 0)' }}
            >
              <div className="h-3 w-3 rounded-full bg-[#3ef29c]/85" />
            </div>
          </div>
        </div>
      </div>

      {/* === RIGHT THUMB ZONE: Ergonomic Combat Arc (Cannon, Homing Missile, Flares) === */}
      <div className="pointer-events-none relative h-full w-full">
        {/* Flare Countermeasure Button (left of Cannon) */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            handlersRef.current.onDeployFlare();
          }}
          className={`pointer-events-auto absolute flex h-[54px] w-[54px] flex-col items-center justify-center rounded-full border-2 font-mono transition-colors ${
            hud.incomingMissile && hud.flares > 0
              ? 'border-[#ff4d5a] bg-[#360e16]/92 text-[#ffd8dc]'
              : hud.flares > 0 && hud.flareCooldownPct >= 0.99
                ? 'border-[#94b3d6]/50 bg-[#0b131e]/84 text-[#dce8f5]'
                : 'border-[#94b3d6]/25 bg-[#080d14]/65 text-[#758aa0]'
          }`}
          style={{
            right: 'calc(max(12px, env(safe-area-inset-right)) + 92px)',
            bottom: 'calc(max(12px, env(safe-area-inset-bottom)) + 6px)',
            touchAction: 'none',
          }}
          aria-label="Deploy Flares"
        >
          <ShieldAlert className="h-4 w-4" />
          <span className="mt-0.5 text-[9px] font-bold leading-none tabular-nums">
            FLR {hud.flares}
          </span>
        </button>

        {/* Homing Missile Button (diagonally up-left of Cannon) */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            handlersRef.current.onFireMissile();
          }}
          className={`pointer-events-auto absolute flex h-[60px] w-[60px] flex-col items-center justify-center rounded-full border-2 font-mono transition-colors ${
            hud.lockActive && hud.missiles > 0
              ? 'border-[#ff4d5a] bg-[#300f16]/92 text-[#ffe0e3]'
              : hud.missiles > 0
                ? 'border-[#ffb443]/75 bg-[#20170a]/86 text-[#ffdfaa]'
                : 'border-[#94b3d6]/25 bg-[#080d14]/65 text-[#758aa0]'
          }`}
          style={{
            right: 'calc(max(12px, env(safe-area-inset-right)) + 52px)',
            bottom: 'calc(max(12px, env(safe-area-inset-bottom)) + 84px)',
            touchAction: 'none',
          }}
          aria-label="Fire Missile"
        >
          <svg
            width="60"
            height="60"
            viewBox="0 0 60 60"
            className="pointer-events-none absolute inset-0"
          >
            <circle
              cx="30"
              cy="30"
              r={mslRadius}
              fill="none"
              stroke={hud.lockActive ? '#ff4d5a' : '#ffb443'}
              strokeWidth="2.5"
              strokeDasharray={mslCirc}
              strokeDashoffset={mslDashOffset}
              transform="rotate(-90 30 30)"
            />
          </svg>
          <Flame className="h-4 w-4" />
          <span className="mt-0.5 text-[9px] font-bold leading-none tabular-nums">
            {hud.lockActive ? 'LOCK' : `MSL ${hud.missiles}`}
          </span>
        </button>

        {/* Primary Hold-to-Fire Autocannon Button */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            cannonPtrId.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
            setCannonPressed(true);
            handlersRef.current.onCannonChange(true);
          }}
          onPointerUp={(e) => {
            if (cannonPtrId.current !== e.pointerId) return;
            cannonPtrId.current = null;
            setCannonPressed(false);
            handlersRef.current.onCannonChange(false);
          }}
          onPointerCancel={(e) => {
            if (cannonPtrId.current !== e.pointerId) return;
            cannonPtrId.current = null;
            setCannonPressed(false);
            handlersRef.current.onCannonChange(false);
          }}
          className={`pointer-events-auto absolute flex h-[78px] w-[78px] flex-col items-center justify-center rounded-full border-2 font-mono transition-colors ${
            hud.cannonOverheated
              ? 'border-[#ff4d5a] bg-[#2e0d14]/90 text-[#ffb8be]'
              : cannonPressed
                ? 'border-[#fff0a6] bg-[#36260d]/92 text-[#fff3bd]'
                : 'border-[#ffb443]/85 bg-[#12161d]/82 text-[#ffe5b5]'
          }`}
          style={{
            right: 'max(12px, env(safe-area-inset-right))',
            bottom: 'max(12px, env(safe-area-inset-bottom))',
            touchAction: 'none',
          }}
          aria-label="Fire Autocannon"
        >
          <svg
            width="78"
            height="78"
            viewBox="0 0 78 78"
            className="pointer-events-none absolute inset-0"
          >
            <circle
              cx="39"
              cy="39"
              r={gunRadius}
              fill="none"
              stroke={hud.cannonOverheated ? '#ff4d5a' : '#ffb443'}
              strokeWidth="3"
              strokeDasharray={gunCirc}
              strokeDashoffset={gunDashOffset}
              strokeOpacity="0.85"
              transform="rotate(-90 39 39)"
            />
          </svg>
          <Crosshair className="h-6 w-6" />
          <span className="mt-0.5 text-[10px] font-bold tracking-wider leading-none uppercase">
            {hud.cannonOverheated ? 'HOT' : 'FIRE'}
          </span>
        </button>
      </div>
    </div>
  );
}
