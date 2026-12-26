import type {
  ControlSettings,
  GradingPreset,
  GraphicsSettings,
  LocalRecords,
  SavedDebriefEntry,
} from './types';

const STORAGE_KEY = 'ridge_viper_records_v2';

export const DEFAULT_GRAPHICS: GraphicsSettings = {
  gradingPreset: 'golden_cinema',
  exposure: 1.06,
  contrast: 1.08,
  saturation: 1.14,
  volumetricLight: 0.72,
  motionBlur: 0.42,
  bloomStrength: 0.36,
  vaporTrails: true,
  waterQuality: 'high',
  showHeadingRing: true,
};

export const GRADING_PRESETS: Record<
  GradingPreset,
  { label: string; exposure: number; contrast: number; saturation: number; lift: [number, number, number]; gamma: [number, number, number]; gain: [number, number, number] }
> = {
  golden_cinema: {
    label: 'Golden-Hour Cinema',
    exposure: 1.06,
    contrast: 1.08,
    saturation: 1.14,
    lift: [-0.015, -0.005, 0.025],
    gamma: [1.01, 1.0, 0.98],
    gain: [1.07, 1.01, 0.93],
  },
  alpine_steel: {
    label: 'Crisp Alpine Steel',
    exposure: 1.04,
    contrast: 1.12,
    saturation: 0.96,
    lift: [-0.01, 0.0, 0.018],
    gamma: [0.99, 1.01, 1.03],
    gain: [0.98, 1.01, 1.05],
  },
  dramatic_dusk: {
    label: 'Dramatic Dusk',
    exposure: 1.02,
    contrast: 1.18,
    saturation: 1.24,
    lift: [-0.02, -0.018, 0.02],
    gamma: [1.03, 0.96, 1.0],
    gain: [1.14, 0.94, 0.96],
  },
};

const DEFAULT_SETTINGS: ControlSettings = {
  invertPitch: false,
  stabilityAssist: true,
  muted: false,
  cameraMode: 'chase',
  touchControls: 'auto',
  graphics: DEFAULT_GRAPHICS,
};

const DEFAULT_RECORDS: LocalRecords = {
  highScore: 0,
  bestWave: 0,
  totalKills: 0,
  sortiesFlown: 0,
  settings: DEFAULT_SETTINGS,
  recentDebriefs: [],
};

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function loadRecords(): LocalRecords {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem('ridge_viper_records_v1');
    if (!raw) {
      return {
        ...DEFAULT_RECORDS,
        settings: { ...DEFAULT_SETTINGS, graphics: { ...DEFAULT_GRAPHICS } },
        recentDebriefs: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<LocalRecords>;
    const g = parsed.settings?.graphics;
    const preset: GradingPreset =
      g?.gradingPreset === 'alpine_steel' || g?.gradingPreset === 'dramatic_dusk'
        ? g.gradingPreset
        : 'golden_cinema';

    return {
      highScore: typeof parsed.highScore === 'number' ? parsed.highScore : 0,
      bestWave: typeof parsed.bestWave === 'number' ? parsed.bestWave : 0,
      totalKills: typeof parsed.totalKills === 'number' ? parsed.totalKills : 0,
      sortiesFlown: typeof parsed.sortiesFlown === 'number' ? parsed.sortiesFlown : 0,
      settings: {
        invertPitch: Boolean(parsed.settings?.invertPitch ?? DEFAULT_SETTINGS.invertPitch),
        stabilityAssist: Boolean(parsed.settings?.stabilityAssist ?? DEFAULT_SETTINGS.stabilityAssist),
        muted: Boolean(parsed.settings?.muted ?? DEFAULT_SETTINGS.muted),
        cameraMode:
          parsed.settings?.cameraMode === 'cockpit' ||
          parsed.settings?.cameraMode === 'tactical' ||
          parsed.settings?.cameraMode === 'chase'
            ? parsed.settings.cameraMode
            : 'chase',
        touchControls:
          parsed.settings?.touchControls === 'on' ||
          parsed.settings?.touchControls === 'off' ||
          parsed.settings?.touchControls === 'auto'
            ? parsed.settings.touchControls
            : 'auto',
        graphics: {
          gradingPreset: preset,
          exposure: clampNum(g?.exposure, 0.75, 1.45, DEFAULT_GRAPHICS.exposure),
          contrast: clampNum(g?.contrast, 0.85, 1.35, DEFAULT_GRAPHICS.contrast),
          saturation: clampNum(g?.saturation, 0.6, 1.45, DEFAULT_GRAPHICS.saturation),
          volumetricLight: clampNum(g?.volumetricLight, 0, 1, DEFAULT_GRAPHICS.volumetricLight),
          motionBlur: clampNum(g?.motionBlur, 0, 1, DEFAULT_GRAPHICS.motionBlur),
          bloomStrength: clampNum(g?.bloomStrength, 0, 0.9, DEFAULT_GRAPHICS.bloomStrength),
          vaporTrails: Boolean(g?.vaporTrails ?? DEFAULT_GRAPHICS.vaporTrails),
          waterQuality: g?.waterQuality === 'low' ? 'low' : 'high',
          showHeadingRing: Boolean(g?.showHeadingRing ?? DEFAULT_GRAPHICS.showHeadingRing),
        },
      },
      recentDebriefs: Array.isArray(parsed.recentDebriefs) ? parsed.recentDebriefs.slice(0, 6) : [],
    };
  } catch {
    return {
      ...DEFAULT_RECORDS,
      settings: { ...DEFAULT_SETTINGS, graphics: { ...DEFAULT_GRAPHICS } },
      recentDebriefs: [],
    };
  }
}

export function saveRecords(records: LocalRecords): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

export function updateSortieStats(
  records: LocalRecords,
  score: number,
  wave: number,
  kills: number,
): LocalRecords {
  const next: LocalRecords = {
    ...records,
    highScore: Math.max(records.highScore, score),
    bestWave: Math.max(records.bestWave, wave),
    totalKills: records.totalKills + kills,
    sortiesFlown: records.sortiesFlown + 1,
  };
  saveRecords(next);
  return next;
}

export function appendDebriefEntry(
  records: LocalRecords,
  entry: SavedDebriefEntry,
): LocalRecords {
  const next: LocalRecords = {
    ...records,
    recentDebriefs: [entry, ...records.recentDebriefs.filter((e) => e.id !== entry.id)].slice(0, 6),
  };
  saveRecords(next);
  return next;
}
