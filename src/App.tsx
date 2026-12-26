import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { JetGameEngine } from './game/engine';
import { appendDebriefEntry, loadRecords, saveRecords, updateSortieStats } from './game/storage';
import type {
  ControlSettings,
  DebriefReport,
  GamePhase,
  GraphicsSettings,
  HudSnapshot,
  LocalRecords,
  ProjectedHudRefs,
  SortieTelemetry,
} from './game/types';
import { TitleScreen } from './components/TitleScreen';
import { FlightHud, type HudDomRefs } from './components/FlightHud';
import type { MobileTouchHandlers } from './components/MobileControls';
import { PauseModal } from './components/PauseModal';
import { DebriefScreen } from './components/DebriefScreen';

const INITIAL_HUD: HudSnapshot = {
  speedKts: 340,
  altitudeFt: 2580,
  aglFt: 1900,
  headingDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  inverted: false,
  verticalSpeedFpm: 0,
  throttlePct: 64,
  afterburner: false,
  gLoad: 1.0,
  hull: 100,
  maxHull: 100,
  score: 0,
  wave: 1,
  enemiesRemaining: 0,
  kills: 0,
  cannonHeat: 0,
  cannonOverheated: false,
  missiles: 6,
  maxMissiles: 6,
  missileReloadPct: 1,
  flares: 6,
  maxFlares: 6,
  flareCooldownPct: 1,
  lockProgress: 0,
  lockActive: false,
  targetKind: null,
  targetDistanceM: 0,
  targetHpPct: 0,
  incomingMissile: false,
  incomingMissileUrgency: 0,
  pullUpWarning: false,
  stallWarning: false,
  boundaryWarning: false,
  hitConfirmAlpha: 0,
  killBanner: null,
  waveBanner: null,
  boss: null,
  cameraMode: 'chase',
  gamepadConnected: false,
  radarBlips: [],
  fps: 60,
  comboCount: 0,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<JetGameEngine | null>(null);

  const [records, setRecords] = useState<LocalRecords>(() => loadRecords());
  const [settings, setSettings] = useState<ControlSettings>(() => loadRecords().settings);
  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [lastTelemetry, setLastTelemetry] = useState<SortieTelemetry | null>(null);
  const [viewportInfo, setViewportInfo] = useState(() => {
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    const touchPts = typeof navigator !== 'undefined' ? navigator.maxTouchPoints > 0 : false;
    const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' ? window.innerHeight : 720;
    return { isTouchLike: coarse || touchPts, isLandscape: w >= h, isCompactLandscape: w > h && h <= 560 };
  });
  const [dismissRotateHint, setDismissRotateHint] = useState(false);

  useEffect(() => {
    const update = () => {
      const coarse = window.matchMedia?.('(pointer: coarse)').matches;
      const touchPts = navigator.maxTouchPoints > 0;
      const w = window.innerWidth;
      const h = window.innerHeight;
      setViewportInfo({
        isTouchLike: coarse || touchPts,
        isLandscape: w >= h,
        isCompactLandscape: w > h && h <= 560,
      });
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  const mobileHandlers = useMemo<MobileTouchHandlers>(
    () => ({
      onStickChange: (pitch, roll) => engineRef.current?.setTouchStick(pitch, roll),
      onYawChange: (yaw) => engineRef.current?.setTouchYaw(yaw),
      onThrottleChange: (level) => engineRef.current?.setTouchThrottle(level),
      onCannonChange: (active) => engineRef.current?.setTouchCannon(active),
      onFireMissile: () => engineRef.current?.triggerTouchMissile(),
      onDeployFlare: () => engineRef.current?.triggerTouchFlare(),
      onReset: () => engineRef.current?.resetTouchInput(),
    }),
    [],
  );

  const showMobileControls =
    settings.touchControls === 'on' ||
    (settings.touchControls === 'auto' &&
      ((viewportInfo.isTouchLike && viewportInfo.isLandscape) || viewportInfo.isCompactLandscape));

  const showRotatePrompt =
    viewportInfo.isTouchLike &&
    !viewportInfo.isLandscape &&
    !dismissRotateHint &&
    settings.touchControls !== 'off' &&
    (phase === 'title' || phase === 'playing');

  // Direct DOM refs for 60fps projected 3D targeting reticle (zero React re-render cost)
  const boresightRef = useRef<HTMLDivElement | null>(null);
  const velocityRef = useRef<HTMLDivElement | null>(null);
  const targetBoxRef = useRef<HTMLDivElement | null>(null);
  const targetRingRef = useRef<SVGCircleElement | null>(null);
  const targetLabelRef = useRef<HTMLSpanElement | null>(null);
  const targetHpFillRef = useRef<HTMLDivElement | null>(null);
  const leadPipperRef = useRef<HTMLDivElement | null>(null);
  const offscreenPtrRef = useRef<HTMLDivElement | null>(null);
  const horizonBarRef = useRef<HTMLDivElement | null>(null);

  const domRefs: HudDomRefs = {
    boresight: boresightRef,
    velocity: velocityRef,
    targetBox: targetBoxRef,
    targetRing: targetRingRef,
    targetLabel: targetLabelRef,
    targetHpFill: targetHpFillRef,
    leadPipper: leadPipperRef,
    offscreenPtr: offscreenPtrRef,
    horizonBar: horizonBarRef,
  };

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const initialRecords = loadRecords();
    const engine = new JetGameEngine(mount, initialRecords.settings, {
      onPhaseChange: (nextPhase) => {
        setPhase(nextPhase);
      },
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onProjectedUpdate: (p: ProjectedHudRefs) => {
        if (boresightRef.current) {
          boresightRef.current.style.transform = `translate3d(${p.boresightX.toFixed(1)}px, ${p.boresightY.toFixed(1)}px, 0) translate(-50%, -50%)`;
        }
        if (velocityRef.current) {
          velocityRef.current.style.opacity = p.velocityVisible ? '0.7' : '0';
          velocityRef.current.style.transform = `translate3d(${p.velocityX.toFixed(1)}px, ${p.velocityY.toFixed(1)}px, 0) translate(-50%, -50%)`;
        }
        if (horizonBarRef.current) {
          const pitchShift = Math.max(-140, Math.min(140, p.pitchDeg * 3.1));
          horizonBarRef.current.style.transform = `translate(-50%, calc(-50% + ${pitchShift.toFixed(1)}px)) rotate(${(-p.rollDeg).toFixed(1)}deg)`;
        }
        if (targetBoxRef.current) {
          targetBoxRef.current.style.opacity = p.targetVisible ? '1' : '0';
          if (p.targetVisible) {
            targetBoxRef.current.style.transform = `translate3d(${p.targetX.toFixed(1)}px, ${p.targetY.toFixed(1)}px, 0) translate(-50%, -50%)`;
          }
        }
        if (targetRingRef.current) {
          const circumference = 138.2;
          const offset = circumference * (1 - p.targetLockProgress);
          targetRingRef.current.setAttribute('stroke-dashoffset', offset.toFixed(1));
        }
        if (targetLabelRef.current && p.targetVisible) {
          const tag = p.targetKind === 'boss' ? 'ACE' : p.targetKind === 'striker' ? 'STR' : 'SCT';
          targetLabelRef.current.textContent = `${tag} ${p.targetDistM}M${p.targetLocked ? ' LOCK' : ''}`;
        }
        if (targetHpFillRef.current && p.targetVisible) {
          targetHpFillRef.current.style.width = `${Math.round(p.targetHpPct * 100)}%`;
        }
        if (leadPipperRef.current) {
          leadPipperRef.current.style.opacity = p.leadVisible ? '0.92' : '0';
          if (p.leadVisible) {
            leadPipperRef.current.style.transform = `translate3d(${p.leadX.toFixed(1)}px, ${p.leadY.toFixed(1)}px, 0) translate(-50%, -50%)`;
          }
        }
        if (offscreenPtrRef.current) {
          offscreenPtrRef.current.style.opacity = p.offscreenVisible ? '0.9' : '0';
          if (p.offscreenVisible) {
            const radius = Math.min(window.innerWidth, window.innerHeight) * 0.34;
            const px = Math.cos(p.offscreenAngle) * radius;
            const py = Math.sin(p.offscreenAngle) * radius;
            const deg = (p.offscreenAngle * 180) / Math.PI;
            offscreenPtrRef.current.style.transform = `translate(-50%, -50%) translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) rotate(${deg.toFixed(1)}deg)`;
          }
        }
      },
      onSortieEnd: (telemetry) => {
        setLastTelemetry(telemetry);
        setRecords((prev) =>
          updateSortieStats(prev, telemetry.score, telemetry.waveReached, telemetry.kills),
        );
      },
    });

    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleUpdateSettings = (next: ControlSettings) => {
    setSettings(next);
    engineRef.current?.updateSettings(next);
    setRecords((prev) => {
      const updated = { ...prev, settings: next };
      saveRecords(updated);
      return updated;
    });
  };

  const handleUpdateGraphics = (nextGraphics: GraphicsSettings) => {
    setSettings((prev) => {
      const updatedSettings = { ...prev, graphics: nextGraphics };
      engineRef.current?.updateGraphics(nextGraphics);
      setRecords((prevRec) => {
        const updatedRec = { ...prevRec, settings: updatedSettings };
        saveRecords(updatedRec);
        return updatedRec;
      });
      return updatedSettings;
    });
  };

  const handleCycleCamera = () => {
    const nextMode = engineRef.current?.cycleCamera();
    if (nextMode) {
      handleUpdateSettings({ ...settings, cameraMode: nextMode });
    }
  };

  const handleDebriefSaved = (report: DebriefReport) => {
    if (!lastTelemetry) return;
    setRecords((prev) =>
      appendDebriefEntry(prev, {
        id: `${Date.now()}`,
        timestamp: Date.now(),
        waveReached: lastTelemetry.waveReached,
        score: lastTelemetry.score,
        kills: lastTelemetry.kills,
        outcome: lastTelemetry.outcome,
        grade: report.grade,
        headline: report.headline,
      }),
    );
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0b1018]">
      {/* Permanently isolated WebGL canvas container (never unmounted on React state changes) */}
      <div ref={canvasMountRef} className="absolute inset-0 h-full w-full" />

      {(phase === 'title' || phase === 'transition') && (
        <TitleScreen
          records={records}
          settings={settings}
          isLaunching={phase === 'transition'}
          onStart={() => engineRef.current?.startSortie()}
          onUpdateSettings={handleUpdateSettings}
          onUpdateGraphics={handleUpdateGraphics}
        />
      )}

      {phase === 'playing' && (
        <FlightHud
          hud={hud}
          domRefs={domRefs}
          settings={settings}
          graphics={settings.graphics}
          showMobileControls={showMobileControls}
          mobileHandlers={mobileHandlers}
          onUpdateGraphics={handleUpdateGraphics}
          onToggleMute={() => handleUpdateSettings({ ...settings, muted: !settings.muted })}
          onCycleCamera={handleCycleCamera}
          onPause={() => engineRef.current?.togglePause()}
        />
      )}

      {showRotatePrompt && (
        <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-[#06090f]/90 p-6">
          <div className="max-w-xs border border-[#3ef29c]/45 bg-[#0c131e] p-5 text-center">
            <RotateCw className="mx-auto h-8 w-8 text-[#3ef29c]" />
            <div className="mt-3 font-display text-2xl font-bold tracking-[0.12em] text-[#f3f7fc] uppercase">
              Rotate to Landscape
            </div>
            <p className="mt-2 font-mono text-[11px] leading-relaxed text-[#a8bdd4]">
              Turn your phone sideways for full thumbstick, throttle, and weapon controls.
            </p>
            <button
              type="button"
              onClick={() => setDismissRotateHint(true)}
              className="mt-4 w-full cursor-pointer border border-[#94b3d6]/35 bg-[#121b29] py-2 font-mono text-[10px] tracking-[0.18em] text-[#dce6f2] uppercase hover:border-[#3ef29c] hover:text-[#3ef29c]"
            >
              Continue Anyway
            </button>
          </div>
        </div>
      )}

      {phase === 'paused' && (
        <PauseModal
          settings={settings}
          onResume={() => engineRef.current?.resume()}
          onRestart={() => engineRef.current?.startSortie()}
          onAbortToDebrief={() => engineRef.current?.abortToDebrief()}
          onReturnTitle={() => engineRef.current?.returnToTitle()}
          onUpdateSettings={handleUpdateSettings}
          onUpdateGraphics={handleUpdateGraphics}
        />
      )}

      {phase === 'debrief' && lastTelemetry && (
        <DebriefScreen
          telemetry={lastTelemetry}
          highScore={records.highScore}
          onPlayAgain={() => engineRef.current?.startSortie()}
          onReturnTitle={() => engineRef.current?.returnToTitle()}
          onDebriefSaved={handleDebriefSaved}
        />
      )}
    </div>
  );
}
