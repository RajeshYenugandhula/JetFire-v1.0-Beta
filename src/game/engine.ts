import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FlightAudio } from './audio';
import { createJetRig, type JetRig } from './jetModels';
import { OrientationRing3D } from './orientationRing';
import { CinemaPostFx } from './postFx';
import {
  buildAlpineWorld,
  getRiverCenterX,
  getTerrainHeight,
  PLAY_RADIUS,
  RIVER_LEVEL,
  SUN_DIRECTION,
  type AlpineWorldHandles,
} from './terrain';
import { RibbonTrail } from './vaporTrails';
import type {
  BossInfo,
  CameraMode,
  ControlSettings,
  EnemyKind,
  GamePhase,
  GraphicsSettings,
  HudSnapshot,
  ProjectedHudRefs,
  RadarBlip,
  SortieOutcome,
  SortieTelemetry,
  WaveSummary,
} from './types';

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _vecD = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _localFwd = new THREE.Vector3(0, 0, -1);
const _localRight = new THREE.Vector3(1, 0, 0);
const _localUp = new THREE.Vector3(0, 1, 0);
const _scaleVec = new THREE.Vector3();

const BOSS_NAMES: Record<number, { name: string; callsign: string }> = {
  3: { name: 'VALKYRIE-1', callsign: 'MAJOR VERA KORS' },
  6: { name: 'OBSIDIAN REX', callsign: 'COL. MARCUS VANE' },
};

const MAX_CAMPAIGN_WAVE = 6;
const TRANSITION_DURATION = 1.45;

interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  name: string;
  callsign: string;
  rig: JetRig;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  speed: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
  fireCooldown: number;
  missileCooldown: number;
  chargeTimer: number;
  flareCooldown: number;
  aiStateTimer: number;
  orbitDir: 1 | -1;
  hitFlashTimer: number;
  alive: boolean;
}

interface BulletEntity {
  active: boolean;
  fromPlayer: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  damage: number;
  mesh: THREE.Mesh;
}

interface MissileEntity {
  active: boolean;
  fromPlayer: boolean;
  isBoss: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  speed: number;
  life: number;
  turnRate: number;
  targetId: number | null;
  distractedByFlare: boolean;
  smokeTimer: number;
  mesh: THREE.Mesh;
}

interface FlareEntity {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  fromPlayer: boolean;
  mesh: THREE.Mesh;
}

interface ParticleData {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  color: THREE.Color;
  gravity: number;
}

export interface EngineCallbacks {
  onPhaseChange: (phase: GamePhase) => void;
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onProjectedUpdate: (refs: ProjectedHudRefs) => void;
  onSortieEnd: (telemetry: SortieTelemetry) => void;
}

export class JetGameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private postFx: CinemaPostFx;
  private keyLight: THREE.DirectionalLight;
  private world: AlpineWorldHandles;
  private playerRig: JetRig;
  private orientationRing: OrientationRing3D;
  private audio: FlightAudio;

  // Continuous ribbon vapor trails for wingtips + high-G wing-root vortices
  private tipTrailL: RibbonTrail;
  private tipTrailR: RibbonTrail;
  private vortexTrailL: RibbonTrail;
  private vortexTrailR: RibbonTrail;
  private trailSampleTimer = 0;

  private phase: GamePhase = 'title';
  private settings: ControlSettings;
  private frameId = 0;
  private disposed = false;
  private lastTimestamp = 0;
  private elapsed = 0;

  // Seamless title -> chase camera transition state
  private transitionTimer = 0;
  private transStartPos = new THREE.Vector3();
  private transStartLook = new THREE.Vector3();
  private transStartUp = new THREE.Vector3(0, 1, 0);
  private transStartFov = 52;
  private ringAlpha = 0;
  private smoothedBlur = 0;

  // Player flight physics state
  private pPos = new THREE.Vector3(0, 215, 420);
  private pVel = new THREE.Vector3(0, 0, -108);
  private pQuat = new THREE.Quaternion();
  private pSpeed = 108;
  private pThrottle = 0.64;
  private pPitchRate = 0;
  private pRollRate = 0;
  private pYawRate = 0;
  private pGLoad = 1.0;
  private pHull = 100;
  private pMaxHull = 100;
  private pHitFlash = 0;

  // Weapons & countermeasures
  private cannonCooldown = 0;
  private cannonHeat = 0;
  private cannonOverheated = false;
  private missiles = 6;
  private maxMissiles = 6;
  private missileReloadTimer = 0;
  private flares = 6;
  private maxFlares = 6;
  private flareCooldown = 0;
  private lockedTargetId: number | null = null;
  private lockProgress = 0;

  // Camera spring/shake state
  private camPos = new THREE.Vector3(0, 222, 446);
  private camLookTarget = new THREE.Vector3(0, 215, 380);
  private camUp = new THREE.Vector3(0, 1, 0);
  private shakeIntensity = 0;
  private hitstopTimer = 0;
  private hitConfirmAlpha = 0;

  // Wave & progression state
  private wave = 1;
  private score = 0;
  private kills = 0;
  private bossKills = 0;
  private comboCount = 0;
  private comboTimer = 0;
  private waveTransitionTimer = 0;
  private waveBanner: string | null = null;
  private waveBannerTimer = 0;
  private killBanner: string | null = null;
  private killBannerTimer = 0;
  private nextEnemyId = 1;
  private enemies: EnemyEntity[] = [];
  private victoryDelayTimer = 0;
  private pendingOutcome: SortieOutcome | null = null;

  // Telemetry tracking
  private sortieStartTime = 0;
  private waveStartTime = 0;
  private waveKills = 0;
  private waveDamage = 0;
  private waveBossDefeated: string | null = null;
  private waveHistory: WaveSummary[] = [];
  private shotsFired = 0;
  private shotsHit = 0;
  private missilesLaunched = 0;
  private missilesHit = 0;
  private flaresDeployed = 0;
  private incomingMissilesTotal = 0;
  private missilesEvaded = 0;
  private speedSampleSum = 0;
  private altSampleSum = 0;
  private speedSampleCount = 0;
  private maxSpeedKts = 0;
  private minAglFt = 9999;
  private maxGLoad = 1.0;
  private highSpeedTime = 0;
  private damageFromCannon = 0;
  private damageFromMissile = 0;
  private damageFromTerrain = 0;
  private damageFromBoss = 0;
  private bossEncountered: string | null = null;
  private fatalCause = 'Sortie complete';

  // Object pools
  private bullets: BulletEntity[] = [];
  private missilePool: MissileEntity[] = [];
  private flarePool: FlareEntity[] = [];
  private particles: ParticleData[] = [];
  private particleMesh: THREE.InstancedMesh;
  private particleCursor = 0;
  private poolDisposables: Array<{ dispose: () => void }> = [];

  // Input state
  private held = new Set<string>();
  private justPressed = new Set<string>();
  private rightMouseDown = false;
  private gamepadConnected = false;
  private prevGamepadButtons = new Map<number, boolean>();
  private touchInput = {
    pitch: 0,
    roll: 0,
    yaw: 0,
    throttleTarget: null as number | null,
    fireCannon: false,
    missileQueued: false,
    flareQueued: false,
  };

  // HUD throttling
  private hudTimer = 0;
  private fpsSamples = 0;
  private fpsTimer = 0;
  private currentFps = 60;

  // Projection output buffer
  private projected: ProjectedHudRefs = {
    velocityX: 0,
    velocityY: 0,
    velocityVisible: false,
    boresightX: 0,
    boresightY: 0,
    pitchDeg: 0,
    rollDeg: 0,
    targetX: 0,
    targetY: 0,
    targetVisible: false,
    targetInFront: false,
    targetLocked: false,
    targetLockProgress: 0,
    targetKind: null,
    targetDistM: 0,
    targetHpPct: 1,
    leadX: 0,
    leadY: 0,
    leadVisible: false,
    offscreenAngle: 0,
    offscreenVisible: false,
  };

  constructor(container: HTMLElement, settings: ControlSettings, callbacks: EngineCallbacks) {
    this.container = container;
    this.settings = { ...settings, graphics: { ...settings.graphics } };
    this.callbacks = callbacks;

    this.audio = new FlightAudio();
    this.audio.setMuted(settings.muted);

    // 1. Software WebGL detection (strictly for rendering cost, never altering scene content)
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer setup
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02 * settings.graphics.exposure;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    // 3. Scene & Camera
    this.scene = new THREE.Scene();
    const aspect =
      (container.clientWidth || window.innerWidth) /
      Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.8, 3600);

    // 4. Studio Environment Map (RoomEnvironment on every device)
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 5. Balanced Warm/Cool Sunset 3-Point Lighting Rig
    const hemi = new THREE.HemisphereLight('#85a9e6', '#5e3c36', 1.18);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffbe78', 3.25);
    keyLight.position.copy(SUN_DIRECTION).multiplyScalar(600);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 100;
    keyLight.shadow.camera.far = 1400;
    const d = 140;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.04;
    this.scene.add(keyLight);
    this.scene.add(keyLight.target);
    this.keyLight = keyLight;

    const rimLight = new THREE.DirectionalLight('#c97086', 0.9);
    rimLight.position.set(350, 220, 420);
    this.scene.add(rimLight);

    // 6. Build Eroded Alpine Canyon World + Animated Water + Volumetric Beams
    this.world = buildAlpineWorld(this.scene, this.renderer, this.isSoftwareGl);

    // 7. Build Lofted Sculpted Fighter Jet with PBR Maps
    this.playerRig = createJetRig('player', this.renderer, this.isSoftwareGl);
    this.scene.add(this.playerRig.root);

    // 8. Build Diegetic 3D Heading & Horizon Ring
    this.orientationRing = new OrientationRing3D();
    this.scene.add(this.orientationRing.group);

    // 9. Build Continuous Wingtip & High-G Root Vortex Vapor Ribbons
    this.tipTrailL = new RibbonTrail(46, 0xfff0e4, 0.56, false);
    this.tipTrailR = new RibbonTrail(46, 0xfff0e4, 0.56, false);
    this.vortexTrailL = new RibbonTrail(28, 0xffffff, 0.34, true);
    this.vortexTrailR = new RibbonTrail(28, 0xffffff, 0.34, true);
    this.scene.add(
      this.tipTrailL.mesh,
      this.tipTrailR.mesh,
      this.vortexTrailL.mesh,
      this.vortexTrailR.mesh,
    );

    // 10. Initialize Zero-GC Pools
    this.particleMesh = this.initPools();

    // 11. Unified Hardware Cinema Post-FX Pipeline
    this.postFx = new CinemaPostFx(
      this.renderer,
      this.scene,
      this.camera,
      this.isSoftwareGl,
      settings.graphics,
    );

    // Reset aircraft into initial dramatic canyon cruise position
    this.resetPlayerToValley();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastTimestamp = performance.now();
    this.loop(this.lastTimestamp);
  }

  private initPools(): THREE.InstancedMesh {
    const boltGeo = new THREE.BoxGeometry(0.28, 0.28, 7.5);
    const pBoltMat = new THREE.MeshBasicMaterial({ color: '#7dffbe' });
    const eBoltMat = new THREE.MeshBasicMaterial({ color: '#ff9652' });
    this.poolDisposables.push(boltGeo, pBoltMat, eBoltMat);

    for (let i = 0; i < 120; i++) {
      const fromPlayer = i < 75;
      const mesh = new THREE.Mesh(boltGeo, fromPlayer ? pBoltMat : eBoltMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.bullets.push({
        active: false,
        fromPlayer,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        damage: fromPlayer ? 12 : 6,
        mesh,
      });
    }

    const mGeo = new THREE.CylinderGeometry(0.24, 0.3, 4.2, 6);
    mGeo.rotateX(Math.PI / 2);
    const pmMat = new THREE.MeshBasicMaterial({ color: '#eaf7ff' });
    const emMat = new THREE.MeshBasicMaterial({ color: '#ff4d5a' });
    this.poolDisposables.push(mGeo, pmMat, emMat);

    for (let i = 0; i < 24; i++) {
      const fromPlayer = i < 12;
      const mesh = new THREE.Mesh(mGeo, fromPlayer ? pmMat : emMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.missilePool.push({
        active: false,
        fromPlayer,
        isBoss: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        speed: 195,
        life: 0,
        turnRate: 2.8,
        targetId: null,
        distractedByFlare: false,
        smokeTimer: 0,
        mesh,
      });
    }

    const flareGeo = new THREE.SphereGeometry(0.75, 6, 6);
    const flareMat = new THREE.MeshBasicMaterial({ color: '#fff3c4' });
    this.poolDisposables.push(flareGeo, flareMat);

    for (let i = 0; i < 32; i++) {
      const mesh = new THREE.Mesh(flareGeo, flareMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.flarePool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        fromPlayer: true,
        mesh,
      });
    }

    const pCount = 360;
    const pGeo = new THREE.IcosahedronGeometry(1, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const inst = new THREE.InstancedMesh(pGeo, pMat, pCount);
    inst.frustumCulled = false;
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < pCount; i++) {
      inst.setMatrixAt(i, zeroMat);
      inst.setColorAt(i, new THREE.Color('#ffffff'));
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        startScale: 1,
        endScale: 0,
        color: new THREE.Color('#ffffff'),
        gravity: 0,
      });
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.scene.add(inst);
    this.poolDisposables.push(pGeo, pMat);
    return inst;
  }

  private clearRibbonTrails(): void {
    this.tipTrailL.clear();
    this.tipTrailR.clear();
    this.vortexTrailL.clear();
    this.vortexTrailR.clear();
  }

  private syncMissileVisuals(): void {
    for (let i = 0; i < this.playerRig.missileMeshes.length; i++) {
      this.playerRig.missileMeshes[i].visible = i < this.missiles;
    }
  }

  private resetPlayerToValley(): void {
    const startZ = 420;
    const startX = getRiverCenterX(startZ);
    const floor = getTerrainHeight(startX, startZ);
    this.pPos.set(startX, Math.max(floor + 170, 215), startZ);
    this.pQuat.identity();
    this.pSpeed = 108;
    this.pThrottle = 0.64;
    this.pVel.set(0, 0, -this.pSpeed);
    this.pPitchRate = 0;
    this.pRollRate = 0;
    this.pYawRate = 0;
    this.pGLoad = 1.0;
    this.pHull = this.pMaxHull;
    this.pHitFlash = 0;
    this.cannonCooldown = 0;
    this.cannonHeat = 0;
    this.cannonOverheated = false;
    this.missiles = this.maxMissiles;
    this.missileReloadTimer = 0;
    this.flares = this.maxFlares;
    this.flareCooldown = 0;
    this.lockedTargetId = null;
    this.lockProgress = 0;
    this.shakeIntensity = 0;
    this.hitstopTimer = 0;
    this.hitConfirmAlpha = 0;
    this.ringAlpha = 0;
    this.playerRig.root.visible = true;
    this.playerRig.root.position.copy(this.pPos);
    this.playerRig.root.quaternion.copy(this.pQuat);
    this.syncMissileVisuals();
    this.clearRibbonTrails();
    this.camPos.set(startX + 14, this.pPos.y + 5, startZ + 21);
    this.camLookTarget.set(startX, this.pPos.y, startZ - 14);
  }

  private clearActiveCombat(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.rig.root);
      e.rig.dispose();
    }
    this.enemies = [];

    for (const b of this.bullets) {
      b.active = false;
      b.mesh.visible = false;
    }
    for (const m of this.missilePool) {
      m.active = false;
      m.mesh.visible = false;
    }
    for (const f of this.flarePool) {
      f.active = false;
      f.mesh.visible = false;
    }
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].active = false;
      this.particleMesh.setMatrixAt(i, zeroMat);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.clearRibbonTrails();
  }

  /**
   * Launch sortie with a seamless continuous camera sweep straight from the title
   * hero jet orbit into the locked chase camera behind the twin afterburners!
   */
  public startSortie(skipTransition = false): void {
    this.audio.unlock();
    const fromTitle = this.phase === 'title' && !skipTransition;

    if (fromTitle) {
      // Preserve live hero jet position, heading & camera snapshot for ZERO hard cut!
      this.transStartPos.copy(this.camera.position);
      this.transStartLook.copy(this.camLookTarget);
      this.transStartUp.copy(this.camera.up);
      this.transStartFov = this.camera.fov;
      this.transitionTimer = 0;
      this.clearActiveCombat();
      this.pHull = this.pMaxHull;
      this.pHitFlash = 0;
      this.missiles = this.maxMissiles;
      this.flares = this.maxFlares;
      this.cannonHeat = 0;
      this.cannonOverheated = false;
      this.lockedTargetId = null;
      this.lockProgress = 0;
      this.syncMissileVisuals();
      this.prepareSortieCounters();
      this.audio.playMissileLaunch();
      this.setPhase('transition');
      this.spawnWave(1);
    } else {
      this.clearActiveCombat();
      this.resetPlayerToValley();
      this.prepareSortieCounters();
      this.ringAlpha = 1;
      this.setPhase('playing');
      this.spawnWave(1);
    }
  }

  private prepareSortieCounters(): void {
    this.wave = 1;
    this.score = 0;
    this.kills = 0;
    this.bossKills = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.waveTransitionTimer = 0;
    this.victoryDelayTimer = 0;
    this.pendingOutcome = null;
    this.killBanner = null;
    this.killBannerTimer = 0;

    this.sortieStartTime = this.elapsed;
    this.waveStartTime = this.elapsed;
    this.waveKills = 0;
    this.waveDamage = 0;
    this.waveBossDefeated = null;
    this.waveHistory = [];
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.missilesLaunched = 0;
    this.missilesHit = 0;
    this.flaresDeployed = 0;
    this.incomingMissilesTotal = 0;
    this.missilesEvaded = 0;
    this.speedSampleSum = 0;
    this.altSampleSum = 0;
    this.speedSampleCount = 0;
    this.maxSpeedKts = 0;
    this.minAglFt = 9999;
    this.maxGLoad = 1.0;
    this.highSpeedTime = 0;
    this.damageFromCannon = 0;
    this.damageFromMissile = 0;
    this.damageFromTerrain = 0;
    this.damageFromBoss = 0;
    this.bossEncountered = null;
    this.fatalCause = 'Sortie complete';
  }

  public setPhase(next: GamePhase): void {
    this.phase = next;
    this.callbacks.onPhaseChange(next);
    if (next !== 'playing' && next !== 'transition') {
      this.held.clear();
      this.rightMouseDown = false;
    }
  }

  public resume(): void {
    if (this.phase === 'paused') {
      this.audio.unlock();
      this.lastTimestamp = performance.now();
      this.setPhase('playing');
    }
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.setPhase('paused');
    } else if (this.phase === 'paused') {
      this.resume();
    }
  }

  public abortToDebrief(): void {
    this.finishSortie('aborted', 'Pilot aborted sortie early');
  }

  public returnToTitle(): void {
    this.clearActiveCombat();
    this.resetPlayerToValley();
    this.smoothedBlur = 0;
    this.resetTouchInput();
    this.setPhase('title');
  }

  public setTouchStick(pitch: number, roll: number): void {
    this.touchInput.pitch = THREE.MathUtils.clamp(pitch, -1, 1);
    this.touchInput.roll = THREE.MathUtils.clamp(roll, -1, 1);
  }

  public setTouchYaw(yaw: number): void {
    this.touchInput.yaw = THREE.MathUtils.clamp(yaw, -1, 1);
  }

  public setTouchThrottle(level: number | null): void {
    this.touchInput.throttleTarget = level === null ? null : THREE.MathUtils.clamp(level, 0.14, 1.0);
  }

  public setTouchCannon(active: boolean): void {
    this.touchInput.fireCannon = active;
  }

  public triggerTouchMissile(): void {
    this.touchInput.missileQueued = true;
  }

  public triggerTouchFlare(): void {
    this.touchInput.flareQueued = true;
  }

  public resetTouchInput(): void {
    this.touchInput.pitch = 0;
    this.touchInput.roll = 0;
    this.touchInput.yaw = 0;
    this.touchInput.throttleTarget = null;
    this.touchInput.fireCannon = false;
    this.touchInput.missileQueued = false;
    this.touchInput.flareQueued = false;
  }

  public updateSettings(next: ControlSettings): void {
    this.settings = { ...next, graphics: { ...next.graphics } };
    this.audio.setMuted(next.muted);
    this.postFx.applySettings(next.graphics);
    if (!next.graphics.vaporTrails) {
      this.clearRibbonTrails();
    }
  }

  public updateGraphics(next: GraphicsSettings): void {
    this.settings = { ...this.settings, graphics: { ...next } };
    this.postFx.applySettings(next);
    if (!next.vaporTrails) {
      this.clearRibbonTrails();
    }
  }

  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'cockpit', 'tactical'];
    const idx = order.indexOf(this.settings.cameraMode);
    const next = order[(idx + 1) % order.length];
    this.settings.cameraMode = next;
    return next;
  }

  private spawnWave(waveNum: number): void {
    this.wave = waveNum;
    this.waveStartTime = this.elapsed;
    this.waveKills = 0;
    this.waveDamage = 0;
    this.waveBossDefeated = null;

    const specs: Array<{ kind: EnemyKind; name: string; callsign: string }> = [];
    if (waveNum === 1) {
      specs.push(
        { kind: 'scout', name: 'INTERCEPTOR-1', callsign: 'SCOUT' },
        { kind: 'scout', name: 'INTERCEPTOR-2', callsign: 'SCOUT' },
        { kind: 'scout', name: 'INTERCEPTOR-3', callsign: 'SCOUT' },
      );
      this.showWaveBanner('WAVE 01 — CANYON PATROL');
    } else if (waveNum === 2) {
      specs.push(
        { kind: 'scout', name: 'FALCON-1', callsign: 'SCOUT' },
        { kind: 'scout', name: 'FALCON-2', callsign: 'SCOUT' },
        { kind: 'striker', name: 'IRONCLAD-1', callsign: 'STRIKER' },
        { kind: 'striker', name: 'IRONCLAD-2', callsign: 'STRIKER' },
      );
      this.showWaveBanner('WAVE 02 — STRIKER FLIGHT');
    } else if (waveNum === 3) {
      const boss = BOSS_NAMES[3];
      this.bossEncountered = `${boss.name} (${boss.callsign})`;
      specs.push(
        { kind: 'boss', name: boss.name, callsign: boss.callsign },
        { kind: 'scout', name: 'ESCORT-1', callsign: 'ESCORT' },
        { kind: 'scout', name: 'ESCORT-2', callsign: 'ESCORT' },
      );
      this.showWaveBanner(`WAVE 03 — ACE INBOUND: ${boss.name}`);
      this.audio.playBossInbound();
    } else if (waveNum === 4) {
      specs.push(
        { kind: 'scout', name: 'VIPER-1', callsign: 'SCOUT' },
        { kind: 'scout', name: 'VIPER-2', callsign: 'SCOUT' },
        { kind: 'striker', name: 'KESTREL-1', callsign: 'STRIKER' },
        { kind: 'striker', name: 'KESTREL-2', callsign: 'STRIKER' },
        { kind: 'scout', name: 'VIPER-3', callsign: 'SCOUT' },
      );
      this.showWaveBanner('WAVE 04 — HIGH-ALTITUDE SWEEP');
    } else if (waveNum === 5) {
      specs.push(
        { kind: 'striker', name: 'ANVIL-1', callsign: 'STRIKER' },
        { kind: 'striker', name: 'ANVIL-2', callsign: 'STRIKER' },
        { kind: 'striker', name: 'ANVIL-3', callsign: 'STRIKER' },
        { kind: 'scout', name: 'DART-1', callsign: 'SCOUT' },
        { kind: 'scout', name: 'DART-2', callsign: 'SCOUT' },
      );
      this.showWaveBanner('WAVE 05 — HEAVY INTERCEPT');
    } else {
      const boss = BOSS_NAMES[6];
      this.bossEncountered = `${boss.name} (${boss.callsign})`;
      specs.push(
        { kind: 'boss', name: boss.name, callsign: boss.callsign },
        { kind: 'striker', name: 'GUARD-1', callsign: 'STRIKER' },
        { kind: 'striker', name: 'GUARD-2', callsign: 'STRIKER' },
      );
      this.showWaveBanner(`FINAL WAVE — ACE COMMANDER: ${boss.name}`);
      this.audio.playBossInbound();
    }

    _forward.copy(_localFwd).applyQuaternion(this.pQuat).setY(0).normalize();
    if (_forward.lengthSq() < 0.01) _forward.set(0, 0, -1);
    _right.crossVectors(_forward, _worldUp).normalize();

    specs.forEach((spec, idx) => {
      const rig = createJetRig(spec.kind, this.renderer, this.isSoftwareGl);
      const spread = (idx - (specs.length - 1) / 2) * 145;
      const dist = 600 + idx * 65 + (spec.kind === 'boss' ? 140 : 0);
      const ex = THREE.MathUtils.clamp(
        this.pPos.x + _forward.x * dist + _right.x * spread,
        -PLAY_RADIUS * 0.72,
        PLAY_RADIUS * 0.72,
      );
      const ez = THREE.MathUtils.clamp(
        this.pPos.z + _forward.z * dist + _right.z * spread,
        -PLAY_RADIUS * 0.72,
        PLAY_RADIUS * 0.72,
      );
      const groundY = getTerrainHeight(ex, ez);
      const ey = Math.max(groundY + 120, 225 + (idx % 3) * 42 + (spec.kind === 'boss' ? 50 : 0));

      const maxHp =
        spec.kind === 'boss' ? (waveNum >= 6 ? 420 : 300) : spec.kind === 'striker' ? 92 : 52;
      const baseSpeed = spec.kind === 'boss' ? 112 : spec.kind === 'striker' ? 86 : 96;

      const pos = new THREE.Vector3(ex, ey, ez);
      const toPlayer = new THREE.Vector3().subVectors(this.pPos, pos).normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(_localFwd, toPlayer);

      rig.root.position.copy(pos);
      rig.root.quaternion.copy(quat);
      this.scene.add(rig.root);

      this.enemies.push({
        id: this.nextEnemyId++,
        kind: spec.kind,
        name: spec.name,
        callsign: spec.callsign,
        rig,
        pos,
        vel: toPlayer.multiplyScalar(baseSpeed),
        quat,
        speed: baseSpeed,
        hp: maxHp,
        maxHp,
        phase: 1,
        fireCooldown: 2.0 + Math.random() * 2.2,
        missileCooldown: spec.kind === 'boss' ? 4.8 : 6.4 + Math.random() * 3.0,
        chargeTimer: 0,
        flareCooldown: 0,
        aiStateTimer: 2 + Math.random() * 3,
        orbitDir: idx % 2 === 0 ? 1 : -1,
        hitFlashTimer: 0,
        alive: true,
      });
    });

    if (waveNum > 1) {
      this.pHull = Math.min(this.pMaxHull, this.pHull + 24);
      this.missiles = this.maxMissiles;
      this.flares = this.maxFlares;
      this.syncMissileVisuals();
    }
  }

  private showWaveBanner(text: string): void {
    this.waveBanner = text;
    this.waveBannerTimer = 3.2;
  }

  private showKillBanner(text: string): void {
    this.killBanner = text;
    this.killBannerTimer = 2.1;
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    startScale: number,
    endScale: number,
    hex: number,
    gravity = 0,
  ): void {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.life = maxLife;
    p.maxLife = maxLife;
    p.startScale = startScale;
    p.endScale = endScale;
    p.color.setHex(hex);
    p.gravity = gravity;
  }

  private spawnExplosion(pos: THREE.Vector3, isBoss: boolean, isSmall = false): void {
    const count = isBoss ? 48 : isSmall ? 12 : 28;
    const speed = isBoss ? 86 : isSmall ? 28 : 54;
    const scaleBase = isBoss ? 6.5 : isSmall ? 2.2 : 4.2;

    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const sp = (0.35 + Math.random() * 0.85) * speed;
      const vx = Math.sin(phi) * Math.cos(theta) * sp;
      const vy = Math.cos(phi) * sp * 0.85;
      const vz = Math.sin(phi) * Math.sin(theta) * sp;

      const roll = Math.random();
      const hex = roll < 0.35 ? 0xfff0aa : roll < 0.7 ? 0xff7b2e : 0x3b363c;
      this.spawnParticle(
        pos.x,
        pos.y,
        pos.z,
        vx,
        vy,
        vz,
        (isBoss ? 1.4 : isSmall ? 0.4 : 0.9) * (0.65 + Math.random() * 0.6),
        scaleBase * (0.6 + Math.random() * 0.7),
        roll >= 0.7 ? scaleBase * 1.9 : 0.2,
        hex,
        roll >= 0.7 ? -6 : 12,
      );
    }
  }

  private fireBullet(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    baseVel: THREE.Vector3,
    fromPlayer: boolean,
    damage: number,
  ): void {
    const b = this.bullets.find((item) => !item.active && item.fromPlayer === fromPlayer);
    if (!b) return;
    b.active = true;
    b.damage = damage;
    b.life = fromPlayer ? 1.85 : 2.1;
    b.pos.copy(origin);
    b.vel.copy(direction).normalize().multiplyScalar(fromPlayer ? 520 : 320).addScaledVector(baseVel, 0.25);
    b.mesh.position.copy(b.pos);
    b.mesh.quaternion.setFromUnitVectors(_localFwd, _vecD.copy(b.vel).normalize());
    b.mesh.visible = true;
  }

  private fireMissile(
    origin: THREE.Vector3,
    initialQuat: THREE.Quaternion,
    fromPlayer: boolean,
    targetId: number | null,
    isBoss = false,
  ): void {
    const m = this.missilePool.find((item) => !item.active && item.fromPlayer === fromPlayer);
    if (!m) return;
    m.active = true;
    m.isBoss = isBoss;
    m.pos.copy(origin);
    m.quat.copy(initialQuat);
    m.speed = fromPlayer ? 250 : isBoss ? 178 : 158;
    m.vel.copy(_localFwd).applyQuaternion(initialQuat).multiplyScalar(m.speed);
    m.life = fromPlayer ? 6.2 : 6.0;
    m.turnRate = fromPlayer ? 3.55 : isBoss ? 1.9 : 1.55;
    m.targetId = targetId;
    m.distractedByFlare = false;
    m.smokeTimer = 0;
    m.mesh.position.copy(m.pos);
    m.mesh.quaternion.copy(m.quat);
    m.mesh.visible = true;

    if (!fromPlayer) {
      this.incomingMissilesTotal++;
    }
    this.audio.playMissileLaunch();
  }

  private deployFlare(origin: THREE.Vector3, baseVel: THREE.Vector3, fromPlayer: boolean): void {
    const count = fromPlayer ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const f = this.flarePool.find((item) => !item.active);
      if (!f) break;
      f.active = true;
      f.fromPlayer = fromPlayer;
      f.life = 2.6;
      f.pos.copy(origin).add(_vecA.set((Math.random() - 0.5) * 4, -1.5, (Math.random() - 0.5) * 4));
      f.vel
        .copy(baseVel)
        .multiplyScalar(0.32)
        .add(_vecB.set((Math.random() - 0.5) * 48, -12 - Math.random() * 14, (Math.random() - 0.5) * 48));
      f.mesh.position.copy(f.pos);
      f.mesh.visible = true;
    }

    for (const m of this.missilePool) {
      if (!m.active) continue;
      if (fromPlayer && !m.fromPlayer && m.pos.distanceTo(origin) < 560) {
        if (!m.distractedByFlare) {
          m.distractedByFlare = true;
          this.missilesEvaded++;
        }
      } else if (!fromPlayer && m.fromPlayer && m.pos.distanceTo(origin) < 380) {
        m.distractedByFlare = true;
      }
    }

    if (fromPlayer) {
      this.flaresDeployed++;
      this.audio.playFlare();
    }
  }

  private finishSortie(outcome: SortieOutcome, fatalCause: string): void {
    if (this.phase === 'debrief') return;

    this.waveHistory.push({
      wave: this.wave,
      durationSec: Math.round((this.elapsed - this.waveStartTime) * 10) / 10,
      kills: this.waveKills,
      damageTaken: Math.round(this.waveDamage),
      bossDefeated: this.waveBossDefeated,
    });

    const durationSec = Math.max(1, Math.round(this.elapsed - this.sortieStartTime));
    const avgSpeedKts = this.speedSampleCount > 0 ? Math.round(this.speedSampleSum / this.speedSampleCount) : 0;
    const avgAltitudeFt = this.speedSampleCount > 0 ? Math.round(this.altSampleSum / this.speedSampleCount) : 0;

    const telemetry: SortieTelemetry = {
      outcome,
      durationSec,
      score: Math.round(this.score),
      waveReached: this.wave,
      kills: this.kills,
      bossKills: this.bossKills,
      shotsFired: this.shotsFired,
      shotsHit: this.shotsHit,
      accuracyPct: this.shotsFired > 0 ? Math.round((this.shotsHit / this.shotsFired) * 100) : 0,
      missilesLaunched: this.missilesLaunched,
      missilesHit: this.missilesHit,
      flaresDeployed: this.flaresDeployed,
      incomingMissilesTotal: this.incomingMissilesTotal,
      missilesEvaded: this.missilesEvaded,
      avgSpeedKts,
      maxSpeedKts: Math.round(this.maxSpeedKts),
      avgAltitudeFt,
      minAglFt: this.minAglFt === 9999 ? avgAltitudeFt : Math.round(this.minAglFt),
      maxGLoad: Math.round(this.maxGLoad * 10) / 10,
      timeAbove350KtsPct: Math.round((this.highSpeedTime / Math.max(1, durationSec)) * 100),
      damageFromCannon: Math.round(this.damageFromCannon),
      damageFromMissile: Math.round(this.damageFromMissile),
      damageFromTerrain: Math.round(this.damageFromTerrain),
      damageFromBoss: Math.round(this.damageFromBoss),
      stabilityAssistUsed: this.settings.stabilityAssist,
      waveHistory: this.waveHistory,
      bossEncountered: this.bossEncountered,
      fatalCause,
    };

    this.setPhase('debrief');
    this.audio.updateContinuous(0.016, false, 0, 0, false, 0, false, false, 0, false);
    this.callbacks.onSortieEnd(telemetry);
  }

  private pollGamepad() {
    const empty = {
      pitch: 0,
      roll: 0,
      yaw: 0,
      throttleDelta: 0,
      fireCannon: false,
      fireMissile: false,
      deployFlare: false,
      cycleCam: false,
      pause: false,
    };
    const pads = navigator.getGamepads?.();
    if (!pads) {
      this.gamepadConnected = false;
      return empty;
    }
    const pad = Array.from(pads).find((p): p is Gamepad => Boolean(p && p.connected));
    if (!pad) {
      this.gamepadConnected = false;
      return empty;
    }
    this.gamepadConnected = true;

    const deadzone = (v: number) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
    const btnEdge = (idx: number) => {
      const pressed = Boolean(pad.buttons[idx]?.pressed);
      const prev = Boolean(this.prevGamepadButtons.get(idx));
      this.prevGamepadButtons.set(idx, pressed);
      return pressed && !prev;
    };

    const rt = pad.buttons[7]?.value ?? 0;
    const lt = pad.buttons[6]?.value ?? 0;

    return {
      roll: -deadzone(pad.axes[0] ?? 0),
      pitch: -deadzone(pad.axes[1] ?? 0),
      yaw: (pad.buttons[4]?.pressed ? 1 : 0) - (pad.buttons[5]?.pressed ? 1 : 0),
      throttleDelta: rt - lt,
      fireCannon: Boolean(pad.buttons[0]?.pressed),
      fireMissile: btnEdge(1),
      deployFlare: btnEdge(2),
      cycleCam: btnEdge(3),
      pause: btnEdge(9),
    };
  }

  private updateVaporRibbons(dt: number, active: boolean, gLoad: number, afterburner: boolean): void {
    const enabled = this.settings.graphics.vaporTrails && active;
    this.tipTrailL.mesh.visible = this.settings.graphics.vaporTrails;
    this.tipTrailR.mesh.visible = this.settings.graphics.vaporTrails;
    this.vortexTrailL.mesh.visible = this.settings.graphics.vaporTrails;
    this.vortexTrailR.mesh.visible = this.settings.graphics.vaporTrails;

    if (!this.settings.graphics.vaporTrails) return;

    this.tipTrailL.decay(dt, afterburner ? 1.15 : 1.55);
    this.tipTrailR.decay(dt, afterburner ? 1.15 : 1.55);
    this.vortexTrailL.decay(dt, 2.2);
    this.vortexTrailR.decay(dt, 2.2);

    this.trailSampleTimer += dt;
    if (enabled && this.trailSampleTimer > 0.018) {
      this.trailSampleTimer = 0;
      const tipStrength = THREE.MathUtils.clamp((gLoad - 0.8) / 3.0 + (afterburner ? 0.55 : 0.22), 0.22, 1.0);
      const tipWidth = 0.22 + tipStrength * 0.42;

      this.playerRig.wingLeftTip.getWorldPosition(_vecC);
      this.tipTrailL.pushPoint(_vecC, tipWidth, tipStrength);
      this.playerRig.wingRightTip.getWorldPosition(_vecC);
      this.tipTrailR.pushPoint(_vecC, tipWidth, tipStrength);

      if (gLoad > 2.4 || afterburner) {
        const vStr = THREE.MathUtils.clamp((gLoad - 2.0) / 4.0 + (afterburner ? 0.2 : 0), 0.12, 0.9);
        this.playerRig.rootVortexL.getWorldPosition(_vecC);
        this.vortexTrailL.pushPoint(_vecC, 0.35 + vStr * 0.65, vStr);
        this.playerRig.rootVortexR.getWorldPosition(_vecC);
        this.vortexTrailR.pushPoint(_vecC, 0.35 + vStr * 0.65, vStr);
      }
    }

    // Subtle sunset-tinted ribbon color
    this.tipTrailL.rebuild(this.camera.position, 1.0, 0.95, 0.92);
    this.tipTrailR.rebuild(this.camera.position, 1.0, 0.95, 0.92);
    this.vortexTrailL.rebuild(this.camera.position, 1.0, 0.92, 0.86);
    this.vortexTrailR.rebuild(this.camera.position, 1.0, 0.92, 0.86);
  }

  private loop = (timestamp: number): void => {
    if (this.disposed) return;

    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.fpsSamples++;
    this.fpsTimer += rawDt > 0 ? rawDt : dt;
    if (this.fpsTimer >= 0.45) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsTimer);
      this.fpsSamples = 0;
      this.fpsTimer = 0;
    }

    const gp = this.pollGamepad();
    if (this.justPressed.has('Escape') || this.justPressed.has('KeyP') || gp.pause) {
      if (this.phase === 'playing' || this.phase === 'paused') {
        this.togglePause();
      }
    }

    // Keep water shader & volumetric canyon beams animated in every non-paused state
    if (this.phase !== 'paused') {
      this.world.updateEnvironment(
        this.elapsed,
        this.settings.graphics.waterQuality,
        this.settings.graphics.volumetricLight,
      );
    }

    let targetBlur = 0;

    if (this.phase === 'title') {
      this.elapsed += dt;
      this.updateClouds(dt);
      this.updateTitleAutopilot(dt);
      this.updateVaporRibbons(dt, true, 1.8, false);
      this.updateParticles(dt);
      this.ringAlpha = THREE.MathUtils.damp(this.ringAlpha, 0, 6, dt);
      this.orientationRing.update(this.pPos, this.pQuat, 0);
      this.audio.updateContinuous(dt, false, 0.3, 0.3, false, 0, false, false, 0, false);
    } else if (this.phase === 'transition') {
      this.elapsed += dt;
      this.updateClouds(dt);
      this.updateSeamlessLaunchTransition(dt);
      this.updateVaporRibbons(dt, true, 3.2, true);
      this.updateParticles(dt);
      this.audio.updateContinuous(dt, true, 0.92, 0.72, true, 0, false, false, 0, false);
      const tNorm = Math.min(1, this.transitionTimer / TRANSITION_DURATION);
      targetBlur = Math.sin(tNorm * Math.PI) * 0.52 * this.settings.graphics.motionBlur;
    } else if (this.phase === 'playing') {
      this.elapsed += dt;
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
        this.updateShakeOnly(dt);
      } else {
        this.updateClouds(dt);
        this.updatePlayer(dt, gp);
        this.updateEnemies(dt);
        this.updateBullets(dt);
        this.updateMissiles(dt);
        this.updateFlares(dt);
        this.updateParticles(dt);
        this.updateWaveDirector(dt);
        this.updateCamera(dt);
        this.updateVaporRibbons(dt, true, this.pGLoad, this.pThrottle > 0.86);
      }

      // Fade in / update diegetic 3D Heading & Horizon Ring
      const wantRing = this.settings.graphics.showHeadingRing && this.settings.cameraMode !== 'cockpit';
      this.ringAlpha = THREE.MathUtils.damp(this.ringAlpha, wantRing ? 1 : 0, 7, dt);
      this.orientationRing.update(this.pPos, this.pQuat, this.ringAlpha);

      // Compute velocity + restrained angular motion blur factor (smoothed temporally below)
      const speedBlur = THREE.MathUtils.clamp((this.pSpeed - 85) / 145, 0, 1);
      const turnBlur = THREE.MathUtils.clamp((Math.abs(this.pRollRate) + Math.abs(this.pPitchRate)) * 0.16, 0, 0.28);
      targetBlur = Math.min(1, speedBlur * 0.78 + turnBlur) * this.settings.graphics.motionBlur;
    } else if (this.phase === 'debrief') {
      this.elapsed += dt;
      this.updateClouds(dt);
      this.updateParticles(dt);
      this.orientationRing.update(this.pPos, this.pQuat, 0);
    }

    // Smoothly damp blur strength so key taps and launch transitions never pop or flicker
    if (this.phase !== 'paused') {
      this.smoothedBlur = THREE.MathUtils.damp(this.smoothedBlur, targetBlur, 5.2, dt);
    }

    this.justPressed.clear();

    // Follow player jet with sun directional shadow frustum
    this.keyLight.position.copy(this.pPos).addScaledVector(SUN_DIRECTION, 520);
    this.keyLight.target.position.copy(this.pPos);

    // Unified Post-FX render (direct render on software WebGL)
    this.postFx.render(this.scene, this.camera, SUN_DIRECTION, this.smoothedBlur);

    if (this.phase === 'playing') {
      this.updateProjectedHud();
    }

    this.hudTimer += dt;
    if (this.hudTimer >= 0.06 && this.phase === 'playing') {
      this.hudTimer = 0;
      this.emitHudSnapshot();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(() => this.loop(performance.now()));
    } else {
      this.frameId = requestAnimationFrame(this.loop);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateClouds(dt: number): void {
    const dummyPos = _vecA;
    const dummyQuat = _quatA.identity();
    const dummyScale = _scaleVec;
    for (let i = 0; i < this.world.cloudData.length; i++) {
      const c = this.world.cloudData[i];
      c.x += c.speed * dt;
      if (c.x > 1750) c.x = -1750;
      dummyPos.set(c.x, c.y, c.z);
      dummyScale.set(c.sx, 1, c.sz);
      _mat4.compose(dummyPos, dummyQuat, dummyScale);
      this.world.clouds.setMatrixAt(i, _mat4);
    }
    this.world.clouds.instanceMatrix.needsUpdate = true;
  }

  private updateTitleAutopilot(dt: number): void {
    const t = this.elapsed * 0.21;
    const z = Math.sin(t) * 540;
    const x = getRiverCenterX(z) + Math.cos(t * 1.35) * 125;
    const groundY = getTerrainHeight(x, z);
    const y = Math.max(groundY + 125, 232 + Math.sin(t * 1.6) * 28);

    const t2 = t + 0.04;
    const z2 = Math.sin(t2) * 540;
    const x2 = getRiverCenterX(z2) + Math.cos(t2 * 1.35) * 125;
    const y2 = Math.max(getTerrainHeight(x2, z2) + 125, 232 + Math.sin(t2 * 1.6) * 28);

    this.pPos.set(x, y, z);
    _forward.set(x2 - x, y2 - y, z2 - z).normalize();
    _quatA.setFromUnitVectors(_localFwd, _forward);

    const bankAngle = Math.sin(t * 1.35) * 0.36;
    _quatB.setFromAxisAngle(_localFwd, bankAngle);
    this.pQuat.copy(_quatA).multiply(_quatB);

    this.playerRig.root.position.copy(this.pPos);
    this.playerRig.root.quaternion.copy(this.pQuat);
    this.playerRig.root.visible = true;

    const pulse = 0.72 + Math.sin(this.elapsed * 26) * 0.08;
    for (const ab of this.playerRig.afterburners) {
      ab.scale.set(1, 1, pulse);
    }

    // Sweeping golden-hour hero framing showing sculpted lofted fuselage, pilot canopy & eroded canyon
    _right.copy(_localRight).applyQuaternion(this.pQuat);
    const desiredCamPos = _vecB
      .copy(this.pPos)
      .addScaledVector(_forward, -16.5)
      .addScaledVector(_right, 11.5)
      .addScaledVector(_worldUp, 3.8);

    this.camPos.lerp(desiredCamPos, 1 - Math.exp(-3.6 * dt));
    this.camLookTarget.copy(this.pPos).addScaledVector(_forward, 6).addScaledVector(_worldUp, 1.4);
    this.camera.position.copy(this.camPos);
    this.camera.up.copy(_worldUp);
    this.camera.lookAt(this.camLookTarget);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 52, 4, dt);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Seamless 1.45s camera sweep directly from the Title Screen hero orbit shot
   * into the live chase camera behind the jet's twin afterburners!
   */
  private updateSeamlessLaunchTransition(dt: number): void {
    this.transitionTimer += dt;
    const rawT = Math.min(1, this.transitionTimer / TRANSITION_DURATION);
    // Smooth cubic ease-in-out
    const eased = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

    // Jet flares throttle, gently levels wings & surges forward down canyon
    this.pThrottle = THREE.MathUtils.lerp(0.64, 0.88, eased);
    this.pSpeed = THREE.MathUtils.lerp(108, 134, eased);

    _forward.copy(_localFwd).applyQuaternion(this.pQuat).normalize();
    _up.copy(_localUp).applyQuaternion(this.pQuat).normalize();

    // Gently level wings toward horizon during launch sweep
    _vecA.set(_forward.x, Math.max(-0.08, Math.min(0.12, _forward.y)), _forward.z).normalize();
    _quatA.setFromUnitVectors(_forward, _vecA);
    this.pQuat.slerp(_quatB.copy(_quatA).multiply(this.pQuat), 1 - Math.exp(-4.5 * dt)).normalize();
    // Level roll toward world up
    _right.crossVectors(_forward, _worldUp).normalize();
    _vecB.crossVectors(_right, _forward).normalize();
    _mat4.makeBasis(_right, _vecB, _vecC.copy(_forward).negate());
    _quatB.setFromRotationMatrix(_mat4);
    this.pQuat.slerp(_quatB, 1 - Math.exp(-4.2 * dt)).normalize();

    _forward.copy(_localFwd).applyQuaternion(this.pQuat).normalize();
    _up.copy(_localUp).applyQuaternion(this.pQuat).normalize();

    this.pVel.copy(_forward).multiplyScalar(this.pSpeed);
    this.pPos.addScaledVector(this.pVel, dt);
    const minFloor = Math.max(getTerrainHeight(this.pPos.x, this.pPos.z), RIVER_LEVEL) + 60;
    if (this.pPos.y < minFloor) this.pPos.y = minFloor;

    this.playerRig.root.position.copy(this.pPos);
    this.playerRig.root.quaternion.copy(this.pQuat);
    this.playerRig.root.visible = true;

    // Dramatic afterburner surge flare during launch
    const abLen = 0.85 + eased * 1.15 + Math.sin(this.elapsed * 42) * 0.1;
    for (const ab of this.playerRig.afterburners) {
      ab.scale.set(1.22, 1.22, abLen);
      (ab.material as THREE.MeshBasicMaterial).color.setHex(0x62efff);
    }

    // Target chase camera position & look-at
    const goalDist = this.settings.cameraMode === 'tactical' ? 30 : 21;
    const goalHeight = this.settings.cameraMode === 'tactical' ? 8.8 : 5.4;
    const goalCamPos = _vecA.copy(this.pPos).addScaledVector(_forward, -goalDist).addScaledVector(_up, goalHeight);
    const goalLook = _vecB.copy(this.pPos).addScaledVector(_forward, 48).addScaledVector(_up, 1.2);

    this.camPos.lerpVectors(this.transStartPos, goalCamPos, eased);
    this.camLookTarget.lerpVectors(this.transStartLook, goalLook, eased);
    this.camUp.lerpVectors(this.transStartUp, _up, eased).normalize();

    this.camera.position.copy(this.camPos);
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(this.camLookTarget);
    this.camera.fov = THREE.MathUtils.lerp(this.transStartFov, 68, eased);
    this.camera.updateProjectionMatrix();

    // Smoothly power on the 3D Heading & Horizon Ring in second half of sweep!
    this.ringAlpha = this.settings.graphics.showHeadingRing
      ? THREE.MathUtils.smoothstep(rawT, 0.35, 0.95)
      : 0;
    this.orientationRing.update(this.pPos, this.pQuat, this.ringAlpha);

    if (rawT >= 1) {
      this.pThrottle = 0.72;
      this.setPhase('playing');
      this.emitHudSnapshot();
    }
  }

  private updatePlayer(dt: number, gp: ReturnType<JetGameEngine['pollGamepad']>): void {
    if (this.justPressed.has('KeyC') || gp.cycleCam) {
      this.cycleCamera();
    }

    const pitchKey =
      (this.held.has('KeyS') || this.held.has('ArrowDown') ? 1 : 0) -
      (this.held.has('KeyW') || this.held.has('ArrowUp') ? 1 : 0);
    const rollKey =
      (this.held.has('KeyA') || this.held.has('ArrowLeft') ? 1 : 0) -
      (this.held.has('KeyD') || this.held.has('ArrowRight') ? 1 : 0);
    const yawKey = (this.held.has('KeyQ') ? 1 : 0) - (this.held.has('KeyE') ? 1 : 0);
    const throttleKey =
      (this.held.has('ShiftLeft') || this.held.has('ShiftRight') || this.held.has('KeyR') ? 1 : 0) -
      (this.held.has('ControlLeft') || this.held.has('ControlRight') || this.held.has('KeyF') ? 1 : 0);

    let pitchInput = THREE.MathUtils.clamp(pitchKey + gp.pitch + this.touchInput.pitch, -1, 1);
    if (this.settings.invertPitch) pitchInput = -pitchInput;
    const rollInput = THREE.MathUtils.clamp(rollKey + gp.roll + this.touchInput.roll, -1, 1);
    const yawInput = THREE.MathUtils.clamp(yawKey + gp.yaw + this.touchInput.yaw, -1, 1);
    const throttleInput = THREE.MathUtils.clamp(throttleKey + gp.throttleDelta, -1, 1);

    if (this.touchInput.throttleTarget !== null) {
      this.pThrottle = THREE.MathUtils.damp(this.pThrottle, this.touchInput.throttleTarget, 9, dt);
      if (Math.abs(throttleInput) > 0.05) {
        this.touchInput.throttleTarget = null;
      }
    } else {
      this.pThrottle = THREE.MathUtils.clamp(this.pThrottle + throttleInput * 0.58 * dt, 0.14, 1.0);
    }
    const afterburner = this.pThrottle > 0.86;

    const pitchAuthority = 1.68 * THREE.MathUtils.clamp(this.pSpeed / 92, 0.58, 1.15);
    const rollAuthority = 2.65 * THREE.MathUtils.clamp(this.pSpeed / 85, 0.65, 1.2);
    const yawAuthority = 0.92;

    const dampK = this.settings.stabilityAssist ? 7.2 : 4.2;
    this.pPitchRate = THREE.MathUtils.damp(this.pPitchRate, pitchInput * pitchAuthority, dampK, dt);
    this.pRollRate = THREE.MathUtils.damp(this.pRollRate, rollInput * rollAuthority, dampK, dt);
    this.pYawRate = THREE.MathUtils.damp(this.pYawRate, yawInput * yawAuthority, dampK, dt);

    _up.copy(_localUp).applyQuaternion(this.pQuat);
    _right.copy(_localRight).applyQuaternion(this.pQuat);
    _forward.copy(_localFwd).applyQuaternion(this.pQuat);

    if (this.settings.stabilityAssist && Math.abs(rollInput) < 0.05 && Math.abs(pitchInput) < 0.2 && _up.y > 0.2) {
      const bankErr = Math.asin(THREE.MathUtils.clamp(-_right.y, -1, 1));
      this.pRollRate += bankErr * 0.55 * dt * 4;
    }

    _quatA.setFromAxisAngle(_localRight, this.pPitchRate * dt);
    this.pQuat.multiply(_quatA);
    _quatA.setFromAxisAngle(_localFwd, -this.pRollRate * dt);
    this.pQuat.multiply(_quatA);
    _quatA.setFromAxisAngle(_localUp, this.pYawRate * dt);
    this.pQuat.multiply(_quatA);
    this.pQuat.normalize();

    _forward.copy(_localFwd).applyQuaternion(this.pQuat).normalize();
    _up.copy(_localUp).applyQuaternion(this.pQuat).normalize();
    _right.copy(_localRight).applyQuaternion(this.pQuat).normalize();

    const targetCruiseSpeed = 52 + this.pThrottle * 124 + (afterburner ? 28 : 0);
    const gravityAccel = -_forward.y * 28;
    const turnLoad = Math.abs(this.pPitchRate) + Math.abs(this.pYawRate) * 0.6;
    const inducedDrag = turnLoad * 10.5;

    this.pSpeed += (targetCruiseSpeed - this.pSpeed) * (0.9 * dt) + (gravityAccel - inducedDrag) * dt;
    this.pSpeed = THREE.MathUtils.clamp(this.pSpeed, 42, 224);

    if (this.pSpeed < 54 && _forward.y > 0.2) {
      _quatA.setFromAxisAngle(_localRight, -0.55 * dt);
      this.pQuat.multiply(_quatA).normalize();
    }

    const targetG = 1.0 + Math.abs(this.pPitchRate) * (this.pSpeed / 44);
    this.pGLoad = THREE.MathUtils.damp(this.pGLoad, THREE.MathUtils.clamp(targetG, 0.2, 9.4), 6.5, dt);

    _vecA.copy(_forward).multiplyScalar(this.pSpeed);
    this.pVel.lerp(_vecA, 1 - Math.exp(-5.4 * dt));
    this.pPos.addScaledVector(this.pVel, dt);

    if (this.pPos.y > 760) {
      this.pPos.y = 760;
      if (_forward.y > 0) {
        _quatA.setFromAxisAngle(_localRight, -0.8 * dt);
        this.pQuat.multiply(_quatA).normalize();
      }
    }

    const radialDist = Math.hypot(this.pPos.x, this.pPos.z);
    if (radialDist > PLAY_RADIUS + 180) {
      _vecB.set(-this.pPos.x, 260 - this.pPos.y, -this.pPos.z).normalize();
      _quatA.setFromUnitVectors(_forward, _vecB);
      this.pQuat.slerp(_quatB.copy(_quatA).multiply(this.pQuat), 1 - Math.exp(-1.2 * dt));
      this.pQuat.normalize();
    }

    const terrainY = getTerrainHeight(this.pPos.x, this.pPos.z);
    const aglM = this.pPos.y - Math.max(terrainY, RIVER_LEVEL);
    if (aglM < 3.6) {
      const steepness = -_forward.y;
      if (steepness > 0.58 || this.pHull <= 22) {
        this.spawnExplosion(this.pPos, true);
        this.audio.playExplosion(true);
        this.playerRig.root.visible = false;
        this.damageFromTerrain += this.pHull;
        this.pHull = 0;
        this.finishSortie('terrain_impact', 'Steep terrain impact inside alpine canyon');
        return;
      } else {
        this.pPos.y = Math.max(terrainY, RIVER_LEVEL) + 6.5;
        _quatA.setFromAxisAngle(_localRight, 0.85);
        this.pQuat.multiply(_quatA).normalize();
        this.applyPlayerDamage(18, 'terrain');
        this.spawnExplosion(this.pPos, false, true);
        this.shakeIntensity = Math.max(this.shakeIntensity, 1.4);
      }
    }

    this.playerRig.root.position.copy(this.pPos);
    this.playerRig.root.quaternion.copy(this.pQuat);
    this.playerRig.root.visible = this.settings.cameraMode !== 'cockpit';

    if (this.playerRig.leftStab && this.playerRig.rightStab) {
      this.playerRig.leftStab.rotation.x = THREE.MathUtils.damp(
        this.playerRig.leftStab.rotation.x,
        pitchInput * 0.34 - rollInput * 0.22,
        12,
        dt,
      );
      this.playerRig.rightStab.rotation.x = THREE.MathUtils.damp(
        this.playerRig.rightStab.rotation.x,
        pitchInput * 0.34 + rollInput * 0.22,
        12,
        dt,
      );
    }

    if (this.playerRig.leftFin && this.playerRig.rightFin) {
      this.playerRig.leftFin.rotation.y = THREE.MathUtils.damp(this.playerRig.leftFin.rotation.y, yawInput * 0.22, 12, dt);
      this.playerRig.rightFin.rotation.y = THREE.MathUtils.damp(this.playerRig.rightFin.rotation.y, yawInput * 0.22, 12, dt);
    }

    const abLen = 0.32 + this.pThrottle * 0.95 + (afterburner ? 0.85 : 0) + Math.sin(this.elapsed * 42) * 0.08;
    for (const ab of this.playerRig.afterburners) {
      ab.scale.set(afterburner ? 1.22 : 0.85, afterburner ? 1.22 : 0.85, abLen);
      (ab.material as THREE.MeshBasicMaterial).color.setHex(afterburner ? 0x62efff : 0xffaa52);
    }

    if (this.pHitFlash > 0) {
      this.pHitFlash = Math.max(0, this.pHitFlash - dt * 5);
      for (let i = 0; i < this.playerRig.hitFlashMaterials.length; i++) {
        this.playerRig.hitFlashMaterials[i].color.copy(this.playerRig.baseColors[i]).lerp(_color.setHex(0xff5555), this.pHitFlash);
      }
    }

    // Weapons
    this.cannonCooldown = Math.max(0, this.cannonCooldown - dt);
    const firingCannon = this.held.has('Space') || gp.fireCannon || this.touchInput.fireCannon;
    if (firingCannon && !this.cannonOverheated && this.cannonCooldown <= 0) {
      this.cannonCooldown = 0.072;
      this.cannonHeat = Math.min(1, this.cannonHeat + 0.042);
      if (this.cannonHeat >= 1) this.cannonOverheated = true;

      this.playerRig.noseMuzzle.getWorldPosition(_vecC);
      _vecD.copy(_forward).add(_vecB.set((Math.random() - 0.5) * 0.011, (Math.random() - 0.5) * 0.011, (Math.random() - 0.5) * 0.011)).normalize();
      this.fireBullet(_vecC, _vecD, this.pVel, true, 12);
      this.shotsFired++;
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.07);
      this.audio.playCannon();
    } else {
      const coolRate = this.cannonOverheated ? 0.34 : 0.48;
      this.cannonHeat = Math.max(0, this.cannonHeat - coolRate * dt);
      if (this.cannonOverheated && this.cannonHeat < 0.25) {
        this.cannonOverheated = false;
      }
    }

    if (this.missiles < this.maxMissiles) {
      this.missileReloadTimer += dt;
      if (this.missileReloadTimer >= 7.0) {
        this.missileReloadTimer = 0;
        this.missiles++;
        this.syncMissileVisuals();
      }
    } else {
      this.missileReloadTimer = 0;
    }

    this.updateTargetLock(dt);

    const fireMissileNow = this.justPressed.has('KeyM') || this.rightMouseDown || gp.fireMissile || this.touchInput.missileQueued;
    this.touchInput.missileQueued = false;
    if (fireMissileNow) {
      this.rightMouseDown = false;
      if (this.missiles > 0) {
        this.missiles--;
        this.missilesLaunched++;
        this.syncMissileVisuals();
        const side = this.missiles % 2 === 0 ? -2.4 : 2.4;
        _vecC.copy(this.pPos).addScaledVector(_right, side).addScaledVector(_up, -0.8);
        this.fireMissile(_vecC, this.pQuat, true, this.lockProgress >= 1 ? this.lockedTargetId : null);
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.35);
      }
    }

    this.flareCooldown = Math.max(0, this.flareCooldown - dt);
    const deployFlareNow = this.justPressed.has('KeyX') || gp.deployFlare || this.touchInput.flareQueued;
    this.touchInput.flareQueued = false;
    if (deployFlareNow && this.flares > 0 && this.flareCooldown <= 0) {
      this.flares--;
      this.flareCooldown = 2.4;
      this.deployFlare(this.pPos, this.pVel, true);
    }

    const speedKts = this.pSpeed * 3.15;
    const altFt = this.pPos.y * 12;
    const aglFt = Math.max(0, aglM * 12);
    this.speedSampleSum += speedKts;
    this.altSampleSum += altFt;
    this.speedSampleCount++;
    if (speedKts > this.maxSpeedKts) this.maxSpeedKts = speedKts;
    if (aglFt < this.minAglFt) this.minAglFt = aglFt;
    if (this.pGLoad > this.maxGLoad) this.maxGLoad = this.pGLoad;
    if (speedKts >= 350) this.highSpeedTime += dt;

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.comboCount = 0;
    }
    this.hitConfirmAlpha = Math.max(0, this.hitConfirmAlpha - dt * 3.2);
    if (this.waveBannerTimer > 0) {
      this.waveBannerTimer -= dt;
      if (this.waveBannerTimer <= 0) this.waveBanner = null;
    }
    if (this.killBannerTimer > 0) {
      this.killBannerTimer -= dt;
      if (this.killBannerTimer <= 0) this.killBanner = null;
    }

    const { incoming, urgency } = this.getIncomingMissileInfo();
    this.audio.updateContinuous(
      dt,
      true,
      this.pThrottle,
      THREE.MathUtils.clamp((this.pSpeed - 42) / 180, 0, 1),
      afterburner,
      this.lockProgress,
      this.lockProgress >= 1,
      incoming,
      urgency,
      aglM < 42,
    );
  }

  private getIncomingMissileInfo(): { incoming: boolean; urgency: number } {
    let minD = Infinity;
    for (const m of this.missilePool) {
      if (!m.active || m.fromPlayer || m.distractedByFlare) continue;
      const d = m.pos.distanceTo(this.pPos);
      if (d < minD) minD = d;
    }
    if (minD === Infinity || minD > 750) return { incoming: false, urgency: 0 };
    return { incoming: true, urgency: THREE.MathUtils.clamp(1 - minD / 750, 0, 1) };
  }

  private updateTargetLock(dt: number): void {
    _forward.copy(_localFwd).applyQuaternion(this.pQuat).normalize();
    let bestEnemy: EnemyEntity | null = null;
    let bestScore = Infinity;

    for (const e of this.enemies) {
      if (!e.alive) continue;
      _vecA.subVectors(e.pos, this.pPos);
      const dist = _vecA.length();
      if (dist > 1450) continue;
      _vecA.divideScalar(Math.max(1, dist));
      const dot = _forward.dot(_vecA);
      if (dot < 0.72) continue;
      const score = (1 - dot) * 900 + dist * 0.25;
      if (score < bestScore) {
        bestScore = score;
        bestEnemy = e;
      }
    }

    if (!bestEnemy) {
      this.lockedTargetId = null;
      this.lockProgress = Math.max(0, this.lockProgress - dt * 1.8);
      return;
    }

    if (this.lockedTargetId !== bestEnemy.id) {
      this.lockedTargetId = bestEnemy.id;
      this.lockProgress = 0.08;
    } else {
      const dist = bestEnemy.pos.distanceTo(this.pPos);
      const speedFactor = dist < 680 ? 1.15 : 0.78;
      this.lockProgress = Math.min(1, this.lockProgress + dt * speedFactor);
    }
  }

  private applyPlayerDamage(amount: number, source: 'cannon' | 'missile' | 'terrain' | 'boss'): void {
    if (this.pendingOutcome) return;
    this.pHull = Math.max(0, this.pHull - amount);
    this.waveDamage += amount;
    this.pHitFlash = 1.0;
    this.shakeIntensity = Math.max(this.shakeIntensity, source === 'missile' ? 1.55 : 0.65);
    this.audio.playPlayerHit();

    if (source === 'cannon') this.damageFromCannon += amount;
    else if (source === 'missile') this.damageFromMissile += amount;
    else if (source === 'terrain') this.damageFromTerrain += amount;
    else this.damageFromBoss += amount;

    if (this.pHull <= 0) {
      this.spawnExplosion(this.pPos, true);
      this.audio.playExplosion(true);
      this.playerRig.root.visible = false;
      const cause =
        source === 'missile'
          ? 'Struck by enemy homing missile'
          : source === 'boss'
            ? `Shot down by Ace ${this.bossEncountered ?? 'squadron'}`
            : source === 'terrain'
              ? 'Airframe lost in canyon terrain graze'
              : 'Hull breached by sustained cannon fire';
      this.finishSortie('shot_down', cause);
    }
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      if (!e.alive) continue;

      if (e.kind === 'boss' && e.phase === 1 && e.hp <= e.maxHp * 0.5) {
        e.phase = 2;
        this.showWaveBanner(`${e.name} — PHASE 2 ENGAGED`);
        this.audio.playBossInbound();
        e.flareCooldown = 0;
      }

      e.aiStateTimer -= dt;
      if (e.aiStateTimer <= 0) {
        e.aiStateTimer = e.kind === 'boss' ? 1.8 + Math.random() * 1.4 : 2.5 + Math.random() * 2.5;
        if (Math.random() < 0.55) e.orbitDir = e.orbitDir === 1 ? -1 : 1;
      }

      _vecA.subVectors(this.pPos, e.pos);
      const dist = _vecA.length();
      _vecA.normalize();

      const desire = _vecB.copy(_vecA);
      if (dist < 175) {
        _vecC.crossVectors(_vecA, _worldUp).normalize().multiplyScalar(e.orbitDir);
        desire.copy(_vecC).multiplyScalar(0.85).addScaledVector(_worldUp, 0.35).normalize();
      } else if (e.kind === 'scout' && dist < 440) {
        _vecC.crossVectors(_vecA, _worldUp).normalize().multiplyScalar(e.orbitDir * 0.55);
        desire.add(_vecC).normalize();
      } else if (e.kind === 'boss' && e.phase === 2) {
        _vecC.crossVectors(_vecA, _worldUp).normalize().multiplyScalar(Math.sin(this.elapsed * 1.9 + e.id) * 0.48);
        desire.add(_vecC).normalize();
      }

      const groundHere = getTerrainHeight(e.pos.x, e.pos.z);
      const groundAhead = getTerrainHeight(e.pos.x + e.vel.x * 0.9, e.pos.z + e.vel.z * 0.9);
      const floorNeeded = Math.max(groundHere, groundAhead, RIVER_LEVEL) + 65;
      if (e.pos.y < floorNeeded) {
        desire.y = Math.max(desire.y, 0.72);
        desire.normalize();
      }

      if (Math.hypot(e.pos.x, e.pos.z) > PLAY_RADIUS * 0.88) {
        desire.set(-e.pos.x, 240 - e.pos.y, -e.pos.z).normalize();
      }

      _forward.copy(_localFwd).applyQuaternion(e.quat).normalize();
      _quatA.setFromUnitVectors(_forward, desire);
      _quatB.copy(_quatA).multiply(e.quat);
      const turnRate =
        e.kind === 'boss' ? (e.phase === 2 ? 2.65 : 2.15) : e.kind === 'striker' ? 1.35 : 1.75;
      e.quat.slerp(_quatB, 1 - Math.exp(-turnRate * dt));
      e.quat.normalize();

      _forward.copy(_localFwd).applyQuaternion(e.quat).normalize();
      const targetSpeed =
        e.kind === 'boss' ? (e.phase === 2 ? 124 : 108) : e.kind === 'striker' ? 84 : 96;
      e.speed = THREE.MathUtils.damp(e.speed, targetSpeed, 2.5, dt);
      e.vel.copy(_forward).multiplyScalar(e.speed);
      e.pos.addScaledVector(e.vel, dt);
      e.pos.y = Math.max(e.pos.y, Math.max(groundHere, RIVER_LEVEL) + 26);

      e.rig.root.position.copy(e.pos);
      e.rig.root.quaternion.copy(e.quat);

      const pulse = 0.72 + Math.sin(this.elapsed * 28 + e.id) * 0.12;
      for (const ab of e.rig.afterburners) {
        ab.scale.set(1, 1, pulse);
      }

      if (e.hitFlashTimer > 0) {
        e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt * 6);
        for (let i = 0; i < e.rig.hitFlashMaterials.length; i++) {
          e.rig.hitFlashMaterials[i].color.copy(e.rig.baseColors[i]).lerp(_color.setHex(0xffffff), e.hitFlashTimer);
        }
      }

      const alignDot = _forward.dot(_vecA);
      e.fireCooldown -= dt;
      if (e.fireCooldown <= 0 && dist < 560 && alignDot > 0.9) {
        e.fireCooldown = e.kind === 'boss' ? 0.24 : e.kind === 'striker' ? 0.52 : 0.42;
        e.rig.noseMuzzle.getWorldPosition(_vecC);
        _vecD.copy(_vecA).add(_vecB.set((Math.random() - 0.5) * 0.045, (Math.random() - 0.5) * 0.045, (Math.random() - 0.5) * 0.045)).normalize();
        this.fireBullet(_vecC, _vecD, e.vel, false, e.kind === 'boss' ? 6 : 4);
      }

      if (e.kind === 'striker' || e.kind === 'boss') {
        e.missileCooldown -= dt;
        if (e.chargeTimer > 0) {
          e.chargeTimer -= dt;
          if (e.rig.chargeRing) {
            const mat = e.rig.chargeRing.material as THREE.MeshBasicMaterial;
            const prog = 1 - e.chargeTimer / 1.25;
            mat.opacity = 0.28 + Math.sin(prog * Math.PI) * 0.72;
            e.rig.chargeRing.scale.setScalar(1.65 - prog * 0.9);
            e.rig.chargeRing.lookAt(this.camera.position);
          }
          if (e.chargeTimer <= 0) {
            if (e.rig.chargeRing) (e.rig.chargeRing.material as THREE.MeshBasicMaterial).opacity = 0;
            const salvo = e.kind === 'boss' && e.phase === 2 ? 2 : 1;
            for (let s = 0; s < salvo; s++) {
              _vecC.copy(e.pos).addScaledVector(_localRight.clone().applyQuaternion(e.quat), s === 0 ? -2.5 : 2.5);
              this.fireMissile(_vecC, e.quat, false, -1, e.kind === 'boss');
            }
            e.missileCooldown = e.kind === 'boss' ? (e.phase === 2 ? 6.2 : 8.2) : 10.5;
          }
        } else if (e.missileCooldown <= 0 && dist < 880 && dist > 180 && alignDot > 0.76) {
          e.chargeTimer = 1.25;
        }
      }

      if (e.kind === 'boss') {
        e.flareCooldown = Math.max(0, e.flareCooldown - dt);
        if (e.flareCooldown <= 0) {
          const threatened = this.missilePool.some(
            (m) => m.active && m.fromPlayer && !m.distractedByFlare && m.targetId === e.id && m.pos.distanceTo(e.pos) < 280,
          );
          if (threatened && Math.random() < (e.phase === 2 ? 0.45 : 0.22)) {
            this.deployFlare(e.pos, e.vel, false);
            e.flareCooldown = 12;
          }
        }
      }
    }
  }

  private damageEnemy(enemy: EnemyEntity, amount: number, viaMissile: boolean): void {
    if (!enemy.alive) return;
    enemy.hp -= amount;
    enemy.hitFlashTimer = 1.0;
    this.hitConfirmAlpha = 1.0;
    this.audio.playHitConfirm();

    if (viaMissile) this.missilesHit++;
    else this.shotsHit++;

    if (enemy.hp <= 0) {
      enemy.alive = false;
      this.scene.remove(enemy.rig.root);
      enemy.rig.dispose();

      const isBoss = enemy.kind === 'boss';
      this.spawnExplosion(enemy.pos, isBoss);
      this.audio.playExplosion(isBoss);
      this.hitstopTimer = isBoss ? 0.075 : 0.042;
      this.shakeIntensity = Math.max(this.shakeIntensity, isBoss ? 2.1 : 0.85);

      this.kills++;
      this.waveKills++;
      this.comboCount++;
      this.comboTimer = 7.0;

      const basePts = isBoss ? 2500 : enemy.kind === 'striker' ? 450 : 250;
      const mult = Math.min(3.0, 1 + (this.comboCount - 1) * 0.25);
      this.score += Math.round(basePts * mult);

      if (isBoss) {
        this.bossKills++;
        this.waveBossDefeated = enemy.name;
        this.showKillBanner(`ACE DOWN — ${enemy.name} (+${Math.round(basePts * mult)})`);
      } else {
        this.showKillBanner(`${enemy.name} SPLASHED (+${Math.round(basePts * mult)})`);
      }

      if (this.lockedTargetId === enemy.id) {
        this.lockedTargetId = null;
        this.lockProgress = 0;
      }
    }
  }

  private updateBullets(dt: number): void {
    for (const b of this.bullets) {
      if (!b.active) continue;
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);

      if (b.life <= 0 || b.pos.y < getTerrainHeight(b.pos.x, b.pos.z)) {
        if (b.life > 0) this.spawnParticle(b.pos.x, b.pos.y, b.pos.z, 0, 12, 0, 0.35, 1.5, 0.2, 0xffc682, 0);
        b.active = false;
        b.mesh.visible = false;
        continue;
      }

      if (b.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const hitRad = e.kind === 'boss' ? 10.5 : 7.8;
          if (b.pos.distanceToSquared(e.pos) < hitRad * hitRad) {
            this.spawnExplosion(b.pos, false, true);
            this.damageEnemy(e, b.damage, false);
            b.active = false;
            b.mesh.visible = false;
            break;
          }
        }
      } else if (b.pos.distanceToSquared(this.pPos) < 42) {
        this.applyPlayerDamage(b.damage, 'cannon');
        b.active = false;
        b.mesh.visible = false;
      }
    }
  }

  private updateMissiles(dt: number): void {
    for (const m of this.missilePool) {
      if (!m.active) continue;
      m.life -= dt;
      if (m.life <= 0 || m.pos.y < getTerrainHeight(m.pos.x, m.pos.z)) {
        this.spawnExplosion(m.pos, false, true);
        m.active = false;
        m.mesh.visible = false;
        continue;
      }

      let targetPos: THREE.Vector3 | null = null;
      if (!m.distractedByFlare) {
        if (m.fromPlayer && m.targetId !== null) {
          const e = this.enemies.find((item) => item.alive && item.id === m.targetId);
          if (e) targetPos = e.pos;
        } else if (!m.fromPlayer) {
          targetPos = this.pPos;
        }
      }

      if (targetPos) {
        _vecA.subVectors(targetPos, m.pos).normalize();
        _forward.copy(_localFwd).applyQuaternion(m.quat).normalize();
        _quatA.setFromUnitVectors(_forward, _vecA);
        _quatB.copy(_quatA).multiply(m.quat);
        m.quat.slerp(_quatB, 1 - Math.exp(-m.turnRate * dt)).normalize();
      }

      _forward.copy(_localFwd).applyQuaternion(m.quat).normalize();
      m.vel.copy(_forward).multiplyScalar(m.speed);
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.quaternion.copy(m.quat);

      m.smokeTimer += dt;
      if (m.smokeTimer > 0.022) {
        m.smokeTimer = 0;
        this.spawnParticle(
          m.pos.x,
          m.pos.y,
          m.pos.z,
          (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 4,
          0.72,
          m.fromPlayer ? 0.95 : 1.2,
          2.8,
          m.fromPlayer ? 0xedf5fc : 0xffaa88,
          0,
        );
      }

      if (m.fromPlayer) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const hitRad = e.kind === 'boss' ? 16 : 13;
          if (m.pos.distanceToSquared(e.pos) < hitRad * hitRad) {
            this.spawnExplosion(m.pos, false);
            this.damageEnemy(e, 74, true);
            m.active = false;
            m.mesh.visible = false;
            break;
          }
        }
      } else if (!m.distractedByFlare && m.pos.distanceToSquared(this.pPos) < 14 * 14) {
        this.spawnExplosion(m.pos, false);
        this.applyPlayerDamage(m.isBoss ? 26 : 20, m.isBoss ? 'boss' : 'missile');
        m.active = false;
        m.mesh.visible = false;
      }
    }
  }

  private updateFlares(dt: number): void {
    for (const f of this.flarePool) {
      if (!f.active) continue;
      f.life -= dt;
      f.vel.y -= 14 * dt;
      f.pos.addScaledVector(f.vel, dt);
      f.mesh.position.copy(f.pos);
      f.mesh.scale.setScalar(0.65 + Math.sin(f.life * 28) * 0.25);
      if (f.life <= 0) {
        f.active = false;
        f.mesh.visible = false;
      }
    }
  }

  private updateParticles(dt: number): void {
    let dirty = false;
    const zeroMat = _mat4.makeScale(0, 0, 0);
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.particleMesh.setMatrixAt(i, zeroMat);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      const t = 1 - p.life / p.maxLife;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
      _scaleVec.set(sc, sc, sc);
      _mat4.compose(p.pos, _quatA.identity(), _scaleVec);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (dirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateWaveDirector(dt: number): void {
    if (this.pendingOutcome === 'victory') {
      this.victoryDelayTimer -= dt;
      if (this.victoryDelayTimer <= 0) {
        this.finishSortie('victory', 'Cleared all 6 waves and defeated Boss Ace OBSIDIAN REX');
      }
      return;
    }

    const aliveCount = this.enemies.reduce((acc, e) => acc + (e.alive ? 1 : 0), 0);
    if (aliveCount === 0) {
      if (this.waveTransitionTimer === 0) {
        this.waveHistory.push({
          wave: this.wave,
          durationSec: Math.round((this.elapsed - this.waveStartTime) * 10) / 10,
          kills: this.waveKills,
          damageTaken: Math.round(this.waveDamage),
          bossDefeated: this.waveBossDefeated,
        });
        this.audio.playWaveClear();

        if (this.wave >= MAX_CAMPAIGN_WAVE) {
          this.pendingOutcome = 'victory';
          this.victoryDelayTimer = 2.6;
          this.showWaveBanner('AIRSPACE SECURED — VICTORY');
          return;
        }

        this.waveTransitionTimer = 2.8;
        this.showWaveBanner(`WAVE 0${this.wave} CLEARED — REARMING`);
      } else {
        this.waveTransitionTimer -= dt;
        if (this.waveTransitionTimer <= 0) {
          this.waveTransitionTimer = 0;
          this.spawnWave(this.wave + 1);
        }
      }
    }
  }

  private updateShakeOnly(dt: number): void {
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 3.8);
    this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity * 0.35;
    this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.35;
  }

  private updateCamera(dt: number): void {
    _forward.copy(_localFwd).applyQuaternion(this.pQuat).normalize();
    _up.copy(_localUp).applyQuaternion(this.pQuat).normalize();

    const mode = this.settings.cameraMode;
    const afterburner = this.pThrottle > 0.86;
    const targetFov = mode === 'cockpit' ? (afterburner ? 82 : 74) : afterburner ? 76 : 64;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4.5, dt);
    this.camera.updateProjectionMatrix();

    if (mode === 'cockpit') {
      _vecA.copy(this.pPos).addScaledVector(_up, 0.92).addScaledVector(_forward, 1.9);
      this.camPos.copy(_vecA);
      this.camLookTarget.copy(_vecA).addScaledVector(_forward, 90);
      this.camUp.copy(_up);
    } else {
      const dist = mode === 'tactical' ? 30 : 21;
      const height = mode === 'tactical' ? 8.8 : 5.4;
      const speedLag = (this.pSpeed - 90) * 0.032;

      _vecA
        .copy(this.pPos)
        .addScaledVector(_forward, -(dist + speedLag))
        .addScaledVector(_up, height);

      const camGround = getTerrainHeight(_vecA.x, _vecA.z) + 4.5;
      if (_vecA.y < camGround) _vecA.y = camGround;

      this.camPos.lerp(_vecA, 1 - Math.exp(-9.5 * dt));
      _vecB.copy(this.pPos).addScaledVector(_forward, 48).addScaledVector(_up, 1.2);
      this.camLookTarget.lerp(_vecB, 1 - Math.exp(-14 * dt));
      this.camUp.lerp(_up, 1 - Math.exp(-6.5 * dt)).normalize();
    }

    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 3.8);
    const sx = (Math.random() - 0.5) * this.shakeIntensity * 1.4;
    const sy = (Math.random() - 0.5) * this.shakeIntensity * 1.4;

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.up.copy(this.camUp);
    this.camera.lookAt(this.camLookTarget);
  }

  private updateProjectedHud(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const halfW = w * 0.5;
    const halfH = h * 0.5;

    _forward.copy(_localFwd).applyQuaternion(this.pQuat).normalize();
    _up.copy(_localUp).applyQuaternion(this.pQuat).normalize();
    _right.copy(_localRight).applyQuaternion(this.pQuat).normalize();

    _vecA.copy(this.pPos).addScaledVector(_forward, 260).project(this.camera);
    this.projected.boresightX = halfW + _vecA.x * halfW;
    this.projected.boresightY = halfH - _vecA.y * halfH;

    _vecB.copy(this.pPos).addScaledVector(this.pVel, 2.4).project(this.camera);
    this.projected.velocityVisible = _vecB.z >= -1 && _vecB.z <= 1;
    this.projected.velocityX = halfW + _vecB.x * halfW;
    this.projected.velocityY = halfH - _vecB.y * halfH;

    this.projected.pitchDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(_forward.y, -1, 1)));
    this.projected.rollDeg = THREE.MathUtils.radToDeg(Math.atan2(_right.y, _up.y));

    const target = this.getPriorityTarget();
    if (target) {
      const dist = target.pos.distanceTo(this.pPos);
      _vecC.copy(target.pos).project(this.camera);
      const inFront = _vecC.z >= -1 && _vecC.z <= 1;
      const onScreen = inFront && Math.abs(_vecC.x) <= 0.96 && Math.abs(_vecC.y) <= 0.94;

      this.projected.targetVisible = onScreen;
      this.projected.targetInFront = inFront;
      this.projected.targetX = halfW + _vecC.x * halfW;
      this.projected.targetY = halfH - _vecC.y * halfH;
      this.projected.targetLocked = this.lockedTargetId === target.id && this.lockProgress >= 1;
      this.projected.targetLockProgress = this.lockedTargetId === target.id ? this.lockProgress : 0;
      this.projected.targetKind = target.kind;
      this.projected.targetDistM = Math.round(dist);
      this.projected.targetHpPct = Math.max(0, target.hp / target.maxHp);

      const tFlight = dist / 520;
      _vecD.copy(target.pos).addScaledVector(target.vel, tFlight).project(this.camera);
      this.projected.leadVisible = onScreen && dist < 880 && _vecD.z <= 1;
      this.projected.leadX = halfW + _vecD.x * halfW;
      this.projected.leadY = halfH - _vecD.y * halfH;

      this.projected.offscreenVisible = !onScreen;
      let ox = _vecC.x;
      let oy = _vecC.y;
      if (!inFront) {
        ox = -ox;
        oy = -oy;
      }
      this.projected.offscreenAngle = Math.atan2(-oy, ox);
    } else {
      this.projected.targetVisible = false;
      this.projected.leadVisible = false;
      this.projected.offscreenVisible = false;
    }

    this.callbacks.onProjectedUpdate(this.projected);
  }

  private getPriorityTarget(): EnemyEntity | null {
    if (this.lockedTargetId !== null) {
      const found = this.enemies.find((e) => e.alive && e.id === this.lockedTargetId);
      if (found) return found;
    }
    let nearest: EnemyEntity | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = e.pos.distanceToSquared(this.pPos);
      if (d < bestDist) {
        bestDist = d;
        nearest = e;
      }
    }
    return nearest;
  }

  private emitHudSnapshot(): void {
    _forward.copy(_localFwd).applyQuaternion(this.pQuat).normalize();
    _right.copy(_localRight).applyQuaternion(this.pQuat).normalize();
    _up.copy(_localUp).applyQuaternion(this.pQuat).normalize();

    const flatFwdX = _forward.x;
    const flatFwdZ = _forward.z;
    const headingDeg = (THREE.MathUtils.radToDeg(Math.atan2(flatFwdX, -flatFwdZ)) + 360) % 360;
    const pitchDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(_forward.y, -1, 1)));
    const rollDeg = THREE.MathUtils.radToDeg(Math.atan2(_right.y, _up.y));
    const inverted = _up.y < -0.15;
    const verticalSpeedFpm = Math.round(this.pVel.y * 120);

    const terrainY = getTerrainHeight(this.pPos.x, this.pPos.z);
    const aglM = Math.max(0, this.pPos.y - Math.max(terrainY, RIVER_LEVEL));
    const { incoming, urgency } = this.getIncomingMissileInfo();

    const radarRange = 1350;
    const fLen = Math.hypot(flatFwdX, flatFwdZ) || 1;
    const fx = flatFwdX / fLen;
    const fz = flatFwdZ / fLen;
    const rx = -fz;
    const rz = fx;

    const blips: RadarBlip[] = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const wx = e.pos.x - this.pPos.x;
      const wz = e.pos.z - this.pPos.z;
      const lx = (wx * rx + wz * rz) / radarRange;
      const lz = (wx * fx + wz * fz) / radarRange;
      const mag = Math.hypot(lx, lz);
      const clamp = mag > 0.94 ? 0.94 / mag : 1;
      blips.push({
        dx: lx * clamp,
        dz: lz * clamp,
        dy: e.pos.y - this.pPos.y,
        kind: e.kind,
        isLocked: e.id === this.lockedTargetId && this.lockProgress >= 1,
      });
    }
    for (const m of this.missilePool) {
      if (!m.active || m.fromPlayer || m.distractedByFlare) continue;
      const wx = m.pos.x - this.pPos.x;
      const wz = m.pos.z - this.pPos.z;
      const lx = (wx * rx + wz * rz) / radarRange;
      const lz = (wx * fx + wz * fz) / radarRange;
      if (Math.hypot(lx, lz) <= 1.05) {
        blips.push({ dx: lx, dz: lz, dy: 0, kind: 'missile', isLocked: false });
      }
    }

    const bossEntity = this.enemies.find((e) => e.alive && e.kind === 'boss');
    const boss: BossInfo | null = bossEntity
      ? {
          name: bossEntity.name,
          callsign: bossEntity.callsign,
          hp: Math.max(0, Math.ceil(bossEntity.hp)),
          maxHp: bossEntity.maxHp,
          phase: bossEntity.phase,
          charging: bossEntity.chargeTimer > 0,
        }
      : null;

    const pTarget = this.getPriorityTarget();

    this.callbacks.onHudUpdate({
      speedKts: Math.round(this.pSpeed * 3.15),
      altitudeFt: Math.round(this.pPos.y * 12),
      aglFt: Math.round(aglM * 12),
      headingDeg: Math.round(headingDeg),
      pitchDeg: Math.round(pitchDeg),
      rollDeg: Math.round(rollDeg),
      inverted,
      verticalSpeedFpm,
      throttlePct: Math.round(this.pThrottle * 100),
      afterburner: this.pThrottle > 0.86,
      gLoad: Math.round(this.pGLoad * 10) / 10,
      hull: Math.round(this.pHull),
      maxHull: this.pMaxHull,
      score: Math.round(this.score),
      wave: this.wave,
      enemiesRemaining: this.enemies.filter((e) => e.alive).length,
      kills: this.kills,
      cannonHeat: this.cannonHeat,
      cannonOverheated: this.cannonOverheated,
      missiles: this.missiles,
      maxMissiles: this.maxMissiles,
      missileReloadPct: this.missiles < this.maxMissiles ? this.missileReloadTimer / 7.0 : 1,
      flares: this.flares,
      maxFlares: this.maxFlares,
      flareCooldownPct: this.flareCooldown > 0 ? 1 - this.flareCooldown / 2.4 : 1,
      lockProgress: this.lockProgress,
      lockActive: this.lockProgress >= 1,
      targetKind: pTarget?.kind ?? null,
      targetDistanceM: pTarget ? Math.round(pTarget.pos.distanceTo(this.pPos)) : 0,
      targetHpPct: pTarget ? Math.max(0, pTarget.hp / pTarget.maxHp) : 0,
      incomingMissile: incoming,
      incomingMissileUrgency: urgency,
      pullUpWarning: aglM < 44,
      stallWarning: this.pSpeed < 56,
      boundaryWarning: Math.hypot(this.pPos.x, this.pPos.z) > PLAY_RADIUS,
      hitConfirmAlpha: this.hitConfirmAlpha,
      killBanner: this.killBanner,
      waveBanner: this.waveBanner,
      boss,
      cameraMode: this.settings.cameraMode,
      gamepadConnected: this.gamepadConnected,
      radarBlips: blips,
      fps: this.currentFps,
      comboCount: this.comboCount,
    });
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    if (!this.held.has(e.code)) {
      this.justPressed.add(e.code);
    }
    this.held.add(e.code);

    if (this.phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
      this.startSortie();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.held.delete(e.code);
  };

  private handleBlur = (): void => {
    this.held.clear();
    this.rightMouseDown = false;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.phase === 'playing') e.preventDefault();
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.phase === 'playing' && e.button === 2) {
      e.preventDefault();
      this.rightMouseDown = true;
    }
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.postFx.resize(w, h);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('resize', this.handleResize);
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenu);
    this.renderer.domElement.addEventListener('mousedown', this.handleMouseDown);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.renderer.domElement.removeEventListener('mousedown', this.handleMouseDown);

    this.clearActiveCombat();
    this.tipTrailL.dispose();
    this.tipTrailR.dispose();
    this.vortexTrailL.dispose();
    this.vortexTrailR.dispose();
    this.orientationRing.dispose();
    this.playerRig.dispose();
    this.world.dispose();
    this.postFx.dispose();
    this.audio.dispose();
    for (const d of this.poolDisposables) d.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
