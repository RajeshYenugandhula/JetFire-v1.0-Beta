export type GamePhase = 'title' | 'transition' | 'playing' | 'paused' | 'debrief';

export type CameraMode = 'chase' | 'cockpit' | 'tactical';

export type EnemyKind = 'scout' | 'striker' | 'boss';

export type SortieOutcome = 'victory' | 'shot_down' | 'terrain_impact' | 'aborted';

export type GradingPreset = 'golden_cinema' | 'alpine_steel' | 'dramatic_dusk';

export type WaterQuality = 'high' | 'low';

export interface GraphicsSettings {
  gradingPreset: GradingPreset;
  exposure: number; // 0.75..1.45
  contrast: number; // 0.85..1.35
  saturation: number; // 0.6..1.45
  volumetricLight: number; // 0..1
  motionBlur: number; // 0..1
  bloomStrength: number; // 0..0.9
  vaporTrails: boolean;
  waterQuality: WaterQuality;
  showHeadingRing: boolean;
}

export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface ControlSettings {
  invertPitch: boolean;
  stabilityAssist: boolean;
  muted: boolean;
  cameraMode: CameraMode;
  touchControls: TouchControlsMode;
  graphics: GraphicsSettings;
}

export interface RadarBlip {
  dx: number;
  dz: number;
  dy: number;
  kind: EnemyKind | 'missile';
  isLocked: boolean;
}

export interface BossInfo {
  name: string;
  callsign: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  charging: boolean;
}

export interface HudSnapshot {
  speedKts: number;
  altitudeFt: number;
  aglFt: number;
  headingDeg: number;
  pitchDeg: number;
  rollDeg: number;
  inverted: boolean;
  verticalSpeedFpm: number;
  throttlePct: number;
  afterburner: boolean;
  gLoad: number;
  hull: number;
  maxHull: number;
  score: number;
  wave: number;
  enemiesRemaining: number;
  kills: number;
  cannonHeat: number;
  cannonOverheated: boolean;
  missiles: number;
  maxMissiles: number;
  missileReloadPct: number;
  flares: number;
  maxFlares: number;
  flareCooldownPct: number;
  lockProgress: number;
  lockActive: boolean;
  targetKind: EnemyKind | null;
  targetDistanceM: number;
  targetHpPct: number;
  incomingMissile: boolean;
  incomingMissileUrgency: number;
  pullUpWarning: boolean;
  stallWarning: boolean;
  boundaryWarning: boolean;
  hitConfirmAlpha: number;
  killBanner: string | null;
  waveBanner: string | null;
  boss: BossInfo | null;
  cameraMode: CameraMode;
  gamepadConnected: boolean;
  radarBlips: RadarBlip[];
  fps: number;
  comboCount: number;
}

export interface ProjectedHudRefs {
  velocityX: number;
  velocityY: number;
  velocityVisible: boolean;
  boresightX: number;
  boresightY: number;
  pitchDeg: number;
  rollDeg: number;
  targetX: number;
  targetY: number;
  targetVisible: boolean;
  targetInFront: boolean;
  targetLocked: boolean;
  targetLockProgress: number;
  targetKind: EnemyKind | null;
  targetDistM: number;
  targetHpPct: number;
  leadX: number;
  leadY: number;
  leadVisible: boolean;
  offscreenAngle: number;
  offscreenVisible: boolean;
}

export interface WaveSummary {
  wave: number;
  durationSec: number;
  kills: number;
  damageTaken: number;
  bossDefeated: string | null;
}

export interface SortieTelemetry {
  outcome: SortieOutcome;
  durationSec: number;
  score: number;
  waveReached: number;
  kills: number;
  bossKills: number;
  shotsFired: number;
  shotsHit: number;
  accuracyPct: number;
  missilesLaunched: number;
  missilesHit: number;
  flaresDeployed: number;
  incomingMissilesTotal: number;
  missilesEvaded: number;
  avgSpeedKts: number;
  maxSpeedKts: number;
  avgAltitudeFt: number;
  minAglFt: number;
  maxGLoad: number;
  timeAbove350KtsPct: number;
  damageFromCannon: number;
  damageFromMissile: number;
  damageFromTerrain: number;
  damageFromBoss: number;
  stabilityAssistUsed: boolean;
  waveHistory: WaveSummary[];
  bossEncountered: string | null;
  fatalCause: string;
}

export interface DebriefReport {
  grade: string;
  headline: string;
  executiveSummary: string;
  strengths: string[];
  criticalMistakes: string[];
  bossTactics: string;
  nextSortieDrills: string[];
  reasoningSummary: string;
}

export interface DebriefChatMessage {
  role: 'user' | 'coach';
  text: string;
  reasoningSummary?: string;
}

export interface SavedDebriefEntry {
  id: string;
  timestamp: number;
  waveReached: number;
  score: number;
  kills: number;
  outcome: SortieOutcome;
  grade: string;
  headline: string;
}

export interface LocalRecords {
  highScore: number;
  bestWave: number;
  totalKills: number;
  sortiesFlown: number;
  settings: ControlSettings;
  recentDebriefs: SavedDebriefEntry[];
}
