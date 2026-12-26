import * as THREE from 'three';
import { createAlpineTerrainPbr } from './pbrTextures';
import type { WaterQuality } from './types';

export const WORLD_SIZE = 4400;
export const WORLD_HALF = WORLD_SIZE / 2;
export const PLAY_RADIUS = 1380;
export const RIVER_LEVEL = 18;

// Sun direction low on the western sunset horizon (unit vector pointing toward sun)
export const SUN_DIRECTION = new THREE.Vector3(-0.62, 0.21, -0.75).normalize();

// Resolution of pre-baked eroded heightfield grid
const GRID_N = 192;
const erodedGrid = new Float32Array(GRID_N * GRID_N);
const erosionFlowMap = new Float32Array(GRID_N * GRID_N); // tracks carved gullies & sediment
let gridBuilt = false;

// Deterministic river centerline weaving through the alpine valley
export function getRiverCenterX(z: number): number {
  return (
    Math.sin(z * 0.00145) * 260 +
    Math.sin(z * 0.0031 + 1.4) * 95 +
    Math.cos(z * 0.00072 - 0.6) * 140
  );
}

function ridge(v: number): number {
  const s = 1 - Math.abs(Math.sin(v));
  return s * s;
}

// Raw analytical alpine valley baseline before hydraulic & thermal erosion
function rawAlpineHeight(x: number, z: number): number {
  const rx = getRiverCenterX(z);
  const distToRiver = Math.abs(x - rx);

  // Domain warp coordinates slightly so ridges meander organically
  const wx = x + Math.sin(z * 0.0021) * 95 + Math.cos(x * 0.0018 - z * 0.0014) * 65;
  const wz = z + Math.cos(x * 0.0023) * 85;

  const crossPass = Math.exp(-((z * z) / (360 * 360)));
  const valleyHalfWidth = 180 + Math.sin(z * 0.0022 + 0.8) * 55 + crossPass * 145;

  const tRaw = (distToRiver - valleyHalfWidth * 0.4) / (valleyHalfWidth * 2.15);
  const t = Math.max(0, Math.min(1.48, tRaw));
  const wallProfile = t * t * (3 - 2 * Math.min(1, t));

  const radial = Math.hypot(x, z);
  const outerRing = Math.max(0, (radial - 1120) / 860);
  const outerWall = outerRing * outerRing * 290;

  // Multi-octave ridged FBM peaks
  const n1 = ridge(wx * 0.00175 + wz * 0.00115 + 0.3);
  const n2 = ridge(wx * 0.0033 - wz * 0.0028 + 1.7);
  const n3 = ridge(wx * 0.0061 + wz * 0.0052 - 0.9);
  const n4 = Math.sin(wx * 0.0095 - wz * 0.0085) * 0.5 + 0.5;
  const detail = Math.sin(wx * 0.0155 + wz * 0.013) * 0.5 + 0.5;

  const peakFactor = n1 * 0.52 + n2 * 0.28 + n3 * 0.14 + n4 * 0.06;

  // Carved U-shaped glacial valley floor + steep walls
  const riverBed =
    8 +
    Math.min(20, Math.pow(distToRiver / (valleyHalfWidth * 0.52), 2.1) * 16) +
    detail * 4.0;

  const mountainRise =
    wallProfile * (255 + peakFactor * 290 + detail * 38) +
    outerWall * (0.65 + n2 * 0.55);

  // Iconic flanking rock spires inside the cross-valley
  const spire1Dist = Math.hypot(x - (getRiverCenterX(-420) + 190), z + 420);
  const spire2Dist = Math.hypot(x - (getRiverCenterX(460) - 210), z - 460);
  const spire1 = Math.max(0, 1 - spire1Dist / 138);
  const spire2 = Math.max(0, 1 - spire2Dist / 148);
  const spires = (spire1 * spire1 * 185 + spire2 * spire2 * 200) * (0.78 + n2 * 0.35);

  return Math.max(4, riverBed + mountainRise + spires);
}

/**
 * Deterministic droplet hydraulic erosion + thermal talus relaxation (~35-55ms once at boot).
 * Carves natural dendritic gullies, talus fans, and crisp alpine arêtes.
 */
function ensureErodedGrid(): void {
  if (gridBuilt) return;
  gridBuilt = true;

  for (let gz = 0; gz < GRID_N; gz++) {
    const z = (gz / (GRID_N - 1)) * WORLD_SIZE - WORLD_HALF;
    for (let gx = 0; gx < GRID_N; gx++) {
      const x = (gx / (GRID_N - 1)) * WORLD_SIZE - WORLD_HALF;
      erodedGrid[gz * GRID_N + gx] = rawAlpineHeight(x, z);
    }
  }
  erosionFlowMap.fill(0);

  let seed = 918273;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Hydraulic droplet erosion pass (26,000 droplets carving gullies down mountain flanks)
  const droplets = 26000;
  const maxSteps = 28;
  const inertia = 0.25;
  const gravity = 4.0;
  const erodeSpeed = 0.26;
  const depositSpeed = 0.22;
  const evapSpeed = 0.04;
  const capFactor = 5.2;

  for (let d = 0; d < droplets; d++) {
    let px = 2 + rand() * (GRID_N - 5);
    let pz = 2 + rand() * (GRID_N - 5);
    let dirX = 0;
    let dirZ = 0;
    let speed = 1.0;
    let water = 1.0;
    let sediment = 0.0;

    for (let step = 0; step < maxSteps; step++) {
      const ix = px | 0;
      const iz = pz | 0;
      if (ix < 1 || ix >= GRID_N - 2 || iz < 1 || iz >= GRID_N - 2) break;

      const fx = px - ix;
      const fz = pz - iz;
      const idx = iz * GRID_N + ix;

      const h00 = erodedGrid[idx];
      const h10 = erodedGrid[idx + 1];
      const h01 = erodedGrid[idx + GRID_N];
      const h11 = erodedGrid[idx + GRID_N + 1];

      const gradX = (h10 - h00) * (1 - fz) + (h11 - h01) * fz;
      const gradZ = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
      const curH = h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;

      dirX = dirX * inertia - gradX * (1 - inertia);
      dirZ = dirZ * inertia - gradZ * (1 - inertia);
      const len = Math.hypot(dirX, dirZ);
      if (len < 0.0001) break;
      dirX /= len;
      dirZ /= len;

      const nx = px + dirX;
      const nz = pz + dirZ;
      if (nx < 1 || nx >= GRID_N - 2 || nz < 1 || nz >= GRID_N - 2) break;

      const nix = nx | 0;
      const niz = nz | 0;
      const nfx = nx - nix;
      const nfz = nz - niz;
      const nIdx = niz * GRID_N + nix;
      const newH =
        erodedGrid[nIdx] * (1 - nfx) * (1 - nfz) +
        erodedGrid[nIdx + 1] * nfx * (1 - nfz) +
        erodedGrid[nIdx + GRID_N] * (1 - nfx) * nfz +
        erodedGrid[nIdx + GRID_N + 1] * nfx * nfz;

      const deltaH = newH - curH;
      const capacity = Math.max(-deltaH, 0.25) * speed * water * capFactor;

      if (sediment > capacity || deltaH > 0) {
        const deposit = deltaH > 0 ? Math.min(deltaH, sediment) : (sediment - capacity) * depositSpeed;
        sediment -= deposit;
        erodedGrid[idx] += deposit * (1 - fx) * (1 - fz);
        erodedGrid[idx + 1] += deposit * fx * (1 - fz);
        erodedGrid[idx + GRID_N] += deposit * (1 - fx) * fz;
        erodedGrid[idx + GRID_N + 1] += deposit * fx * fz;
        erosionFlowMap[idx] += deposit * 0.14;
      } else {
        const erode = Math.min((capacity - sediment) * erodeSpeed, -deltaH);
        const w00 = (1 - fx) * (1 - fz);
        const w10 = fx * (1 - fz);
        const w01 = (1 - fx) * fz;
        const w11 = fx * fz;
        erodedGrid[idx] -= erode * w00;
        erodedGrid[idx + 1] -= erode * w10;
        erodedGrid[idx + GRID_N] -= erode * w01;
        erodedGrid[idx + GRID_N + 1] -= erode * w11;
        sediment += erode;
        erosionFlowMap[idx] -= erode * 0.24; // negative = carved gully!
      }

      speed = Math.sqrt(Math.max(0.01, speed * speed + deltaH * gravity));
      water *= 1 - evapSpeed;
      px = nx;
      pz = nz;
      if (water < 0.04) break;
    }
  }

  // Fast 2-pass thermal talus smoothing on over-steep cliffs so ridges look jagged yet natural
  const talus = 18;
  for (let pass = 0; pass < 2; pass++) {
    for (let gz = 1; gz < GRID_N - 1; gz++) {
      for (let gx = 1; gx < GRID_N - 1; gx++) {
        const idx = gz * GRID_N + gx;
        const h = erodedGrid[idx];
        const avgN =
          (erodedGrid[idx - 1] + erodedGrid[idx + 1] + erodedGrid[idx - GRID_N] + erodedGrid[idx + GRID_N]) * 0.25;
        const diff = h - avgN;
        if (Math.abs(diff) > talus) {
          erodedGrid[idx] -= Math.sign(diff) * (Math.abs(diff) - talus) * 0.35;
        }
      }
    }
  }
}

// Fast O(1) bilinear lookup matching the rendered eroded terrain mesh 1:1
export function getTerrainHeight(x: number, z: number): number {
  ensureErodedGrid();
  const u = ((x + WORLD_HALF) / WORLD_SIZE) * (GRID_N - 1);
  const v = ((z + WORLD_HALF) / WORLD_SIZE) * (GRID_N - 1);
  const gx = Math.max(0, Math.min(GRID_N - 2, Math.floor(u)));
  const gz = Math.max(0, Math.min(GRID_N - 2, Math.floor(v)));
  const fx = Math.max(0, Math.min(1, u - gx));
  const fz = Math.max(0, Math.min(1, v - gz));

  const idx = gz * GRID_N + gx;
  const h00 = erodedGrid[idx];
  const h10 = erodedGrid[idx + 1];
  const h01 = erodedGrid[idx + GRID_N];
  const h11 = erodedGrid[idx + GRID_N + 1];
  const top = h00 + (h10 - h00) * fx;
  const bot = h01 + (h11 - h01) * fx;
  return top + (bot - top) * fz;
}

function getErosionFlowAt(x: number, z: number): number {
  const gx = Math.max(0, Math.min(GRID_N - 1, Math.round(((x + WORLD_HALF) / WORLD_SIZE) * (GRID_N - 1))));
  const gz = Math.max(0, Math.min(GRID_N - 1, Math.round(((z + WORLD_HALF) / WORLD_SIZE) * (GRID_N - 1))));
  return erosionFlowMap[gz * GRID_N + gx];
}

// Soft procedural cloud puff canvas texture
function createCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const puffs = [
    { x: 128, y: 132, r: 78, a: 0.56 },
    { x: 82, y: 140, r: 62, a: 0.45 },
    { x: 174, y: 142, r: 60, a: 0.45 },
    { x: 108, y: 108, r: 58, a: 0.48 },
    { x: 152, y: 112, r: 54, a: 0.42 },
  ];

  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.r);
    g.addColorStop(0, `rgba(255, 224, 196, ${p.a})`);
    g.addColorStop(0.5, `rgba(232, 158, 134, ${p.a * 0.55})`);
    g.addColorStop(1, 'rgba(130, 88, 108, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface AlpineWorldHandles {
  group: THREE.Group;
  clouds: THREE.InstancedMesh;
  cloudData: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; speed: number }>;
  updateEnvironment: (elapsed: number, waterQuality: WaterQuality, volumetricLight: number) => void;
  dispose: () => void;
}

export function buildAlpineWorld(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): AlpineWorldHandles {
  ensureErodedGrid();

  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Sunset Sky Dome Shader (cobalt zenith -> dusty rose -> glowing amber horizon + solar disc)
  const skyGeo = new THREE.SphereGeometry(2880, 40, 26);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: SUN_DIRECTION.clone() },
      uZenith: { value: new THREE.Color('#101f3d') },
      uMidSky: { value: new THREE.Color('#423763') },
      uDuskBand: { value: new THREE.Color('#bd5d62') },
      uHorizon: { value: new THREE.Color('#f6a052') },
      uSunColor: { value: new THREE.Color('#fff2c9') },
      uGround: { value: new THREE.Color('#272030') },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldDir;
      uniform vec3 uSunDir;
      uniform vec3 uZenith;
      uniform vec3 uMidSky;
      uniform vec3 uDuskBand;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uGround;

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;

        vec3 col = mix(uHorizon, uDuskBand, smoothstep(-0.02, 0.14, h));
        col = mix(col, uMidSky, smoothstep(0.11, 0.36, h));
        col = mix(col, uZenith, smoothstep(0.32, 0.85, h));

        if (h < 0.0) {
          col = mix(uHorizon * 0.72, uGround, smoothstep(0.0, -0.25, h));
        }

        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float haloWide = pow(sunDot, 4.0) * 0.38;
        float haloMid = pow(sunDot, 24.0) * 0.62;
        float sunDisc = smoothstep(0.9984, 0.9994, sunDot);
        col += vec3(1.0, 0.58, 0.30) * haloWide * smoothstep(-0.12, 0.08, h);
        col += vec3(1.0, 0.78, 0.45) * haloMid;
        col = mix(col, uSunColor * 1.4, sunDisc);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  group.add(skyMesh);
  disposables.push(skyGeo, skyMat);

  // 2. Hydraulically Eroded Alpine Canyon Terrain Mesh + Paired PBR Maps
  const segments = GRID_N - 1;
  const terrainGeo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const vertexCount = posAttr.count;
  const heights = new Float32Array(vertexCount);
  const colors = new Float32Array(vertexCount * 3);

  for (let i = 0; i < vertexCount; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);
    heights[i] = y;
  }

  terrainGeo.computeVertexNormals();
  const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;

  const colShore = new THREE.Color('#5a4f46');
  const colMeadow = new THREE.Color('#324634');
  const colPine = new THREE.Color('#243830');
  const colSlate = new THREE.Color('#474d59');
  const colCliff = new THREE.Color('#5d5053');
  const colSilt = new THREE.Color('#6a5b52');
  const colGully = new THREE.Color('#343944');
  const colSnow = new THREE.Color('#f0ecf0');
  const colSunsetSnow = new THREE.Color('#f9dac0');
  const tmpColor = new THREE.Color();
  const snowMix = new THREE.Color();

  for (let i = 0; i < vertexCount; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = heights[i];
    const ny = normAttr.getY(i);
    const nx = normAttr.getX(i);
    const nz = normAttr.getZ(i);
    const slope = Math.max(0, Math.min(1, ny));
    const sunFacing = Math.max(0, nx * SUN_DIRECTION.x + ny * SUN_DIRECTION.y + nz * SUN_DIRECTION.z);
    const flow = getErosionFlowAt(x, z);

    if (y < RIVER_LEVEL + 8) {
      tmpColor.copy(colShore).lerp(colMeadow, Math.max(0, (y - RIVER_LEVEL) / 8));
    } else if (y < 145) {
      const t = (y - (RIVER_LEVEL + 8)) / 119;
      tmpColor.copy(colMeadow).lerp(colPine, t);
      if (slope < 0.72) {
        tmpColor.lerp(colSlate, Math.min(1, (0.72 - slope) * 3.2));
      }
    } else if (y < 258) {
      const t = (y - 145) / 113;
      tmpColor.copy(colPine).lerp(colSlate, Math.min(1, t * 1.15));
      if (slope < 0.78) {
        tmpColor.lerp(colCliff, Math.min(1, (0.78 - slope) * 2.5));
      }
    } else {
      tmpColor.copy(colCliff).lerp(colSlate, 0.42);
      const snowAmount =
        THREE.MathUtils.smoothstep(y, 260, 355) * THREE.MathUtils.smoothstep(slope, 0.54, 0.82);
      snowMix.copy(colSnow).lerp(colSunsetSnow, sunFacing * 0.68);
      tmpColor.lerp(snowMix, snowAmount);
    }

    // Highlight hydraulic erosion channels & alluvial sediment fans!
    if (flow < -0.15) {
      tmpColor.lerp(colGully, Math.min(0.55, -flow * 0.25));
    } else if (flow > 0.12 && y < 220) {
      tmpColor.lerp(colSilt, Math.min(0.45, flow * 0.3));
    }

    const crevice = THREE.MathUtils.clamp(0.84 + sunFacing * 0.26, 0.74, 1.1);
    tmpColor.multiplyScalar(crevice);

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainPbr = createAlpineTerrainPbr(renderer);
  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1.0,
    roughnessMap: terrainPbr.roughnessMap,
    normalMap: terrainPbr.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    metalness: 0.04,
  });

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = !isSoftwareGl;
  terrainMesh.castShadow = false;
  group.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat, terrainPbr);

  // 3. Light Animated Glacial River Water Shader (flowing ripples + Fresnel sky + sun glint + shoreline foam)
  const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE * 0.96, WORLD_SIZE * 0.96, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  const waterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIRECTION.clone() },
    uFogColor: { value: new THREE.Color('#8e5c62') },
    uFogDensity: { value: 0.00044 },
    uHighQuality: { value: 1.0 },
  };
  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: waterUniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      varying float vFogDepth;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uHighQuality;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      float wave(vec2 p, float freq, float speed, vec2 dir) {
        return sin(dot(p, dir) * freq + uTime * speed);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        // Flowing downstream along +Z / subtle meandering current
        vec2 flow = vec2(p.x * 0.045, p.y * 0.045 - uTime * 0.55);

        float w1 = wave(flow, 2.3, 1.1, vec2(0.8, 0.6));
        float w2 = wave(flow, 3.7, -1.6, vec2(-0.55, 0.83));
        float w3 = uHighQuality > 0.5 ? wave(p * 0.09, 1.8, 2.4, vec2(0.32, -0.95)) : 0.0;
        float w4 = uHighQuality > 0.5 ? wave(p * 0.16, 1.3, 3.1, vec2(-0.92, 0.39)) : 0.0;

        vec3 N = normalize(vec3(
          (w1 * 0.08 + w2 * 0.06 + w3 * 0.04 + w4 * 0.03),
          1.0,
          (w1 * 0.05 - w2 * 0.07 + w3 * 0.05 - w4 * 0.025)
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);

        // Deep glacial teal-slate water + sunset sky Fresnel bounce
        vec3 deepCol = vec3(0.08, 0.18, 0.28);
        vec3 skyRefl = mix(vec3(0.28, 0.32, 0.52), vec3(0.96, 0.62, 0.38), pow(max(dot(reflect(-V, N), normalize(uSunDir)), 0.0), 2.5));
        vec3 col = mix(deepCol, skyRefl, 0.24 + fresnel * 0.68);

        // Sharp sparkling sunset sun specular path
        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(dot(N, H), 0.0), uHighQuality > 0.5 ? 160.0 : 90.0);
        float specBroad = pow(max(dot(N, H), 0.0), 28.0) * 0.35;
        col += vec3(1.0, 0.85, 0.62) * (spec * 1.9 + specBroad);

        // Subtle glacial whitecap / foam shimmer along wave crests
        float crest = smoothstep(0.92, 1.65, w1 + w2 * 0.7 + w3 * 0.4) * uHighQuality;
        col = mix(col, vec3(0.86, 0.91, 0.96), crest * 0.22);

        // Match exponential dusk horizon fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 0.92);
      }
    `,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = RIVER_LEVEL;
  group.add(waterMesh);
  disposables.push(waterGeo, waterMat);

  // 4. Soft 3D Volumetric Sunbeam Haze Shafts slicing diagonally across the canyon
  const beamGroup = new THREE.Group();
  const beamGeo = new THREE.PlaneGeometry(240, 820);
  const beamMat = new THREE.MeshBasicMaterial({
    color: '#ffbe7d',
    transparent: true,
    opacity: 0.075,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamConfigs = [
    [-260, 290, -520, 0.22],
    [140, 310, -180, -0.18],
    [-120, 280, 240, 0.28],
    [290, 320, -780, 0.14],
    [-340, 300, 620, -0.25],
  ];
  for (const [bx, by, bz, ry] of beamConfigs) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(bx, by, bz);
    beam.rotation.set(0.32, ry, -0.68); // angled along SUN_DIRECTION
    beamGroup.add(beam);
  }
  group.add(beamGroup);
  disposables.push(beamGeo, beamMat);

  // 5. Instanced Conifer Pine Groves (grounded flush on eroded terrain height!)
  const treeCount = 540;
  const pineProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(1.4, 0),
    new THREE.Vector2(1.4, 4.5),
    new THREE.Vector2(6.2, 4.2),
    new THREE.Vector2(2.6, 11.5),
    new THREE.Vector2(5.1, 11.0),
    new THREE.Vector2(1.9, 17.5),
    new THREE.Vector2(3.6, 17.0),
    new THREE.Vector2(0.05, 24.5),
  ];
  const pineGeo = new THREE.LatheGeometry(pineProfile, 7);
  pineGeo.computeVertexNormals();
  const pineMat = new THREE.MeshStandardMaterial({
    color: '#243c32',
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });
  const pines = new THREE.InstancedMesh(pineGeo, pineMat, treeCount);
  pines.castShadow = false;
  pines.receiveShadow = !isSoftwareGl;

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  let seed = 4201;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  let placedTrees = 0;
  for (let attempt = 0; attempt < 2800 && placedTrees < treeCount; attempt++) {
    const x = (rand() - 0.5) * 2800;
    const z = (rand() - 0.5) * 2800;
    const y = getTerrainHeight(x, z);
    if (y < RIVER_LEVEL + 6 || y > 170) continue;
    const dyx = Math.abs(getTerrainHeight(x + 8, z) - y);
    const dyz = Math.abs(getTerrainHeight(x, z + 8) - y);
    if (dyx > 7.5 || dyz > 7.5) continue;

    const scale = 0.72 + rand() * 0.78;
    dummy.position.set(x, y - 0.8, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(scale, scale * (0.9 + rand() * 0.35), scale);
    dummy.updateMatrix();
    pines.setMatrixAt(placedTrees, dummy.matrix);

    const gShift = (rand() - 0.5) * 0.12;
    tint.setRGB(
      THREE.MathUtils.clamp(0.14 + gShift * 0.4, 0.08, 0.25),
      THREE.MathUtils.clamp(0.27 + gShift, 0.16, 0.39),
      THREE.MathUtils.clamp(0.2 + gShift * 0.5, 0.12, 0.3),
    );
    pines.setColorAt(placedTrees, tint);
    placedTrees++;
  }
  pines.count = placedTrees;
  pines.instanceMatrix.needsUpdate = true;
  if (pines.instanceColor) pines.instanceColor.needsUpdate = true;
  pines.computeBoundingSphere();
  group.add(pines);
  disposables.push(pineGeo, pineMat);

  // 6. Instanced Alpine Rock Spires
  const rockCount = 140;
  const rockGeo = new THREE.DodecahedronGeometry(14, 0);
  rockGeo.scale(1.15, 1.85, 0.95);
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({
    color: '#515058',
    roughness: 0.95,
    metalness: 0.05,
    flatShading: true,
  });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  let placedRocks = 0;
  for (let attempt = 0; attempt < 900 && placedRocks < rockCount; attempt++) {
    const x = (rand() - 0.5) * 2600;
    const z = (rand() - 0.5) * 2600;
    const y = getTerrainHeight(x, z);
    if (y < RIVER_LEVEL + 18 || y > 330) continue;
    dummy.position.set(x, y - 4, z);
    dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
    dummy.scale.set(0.7 + rand() * 1.4, 0.65 + rand() * 1.35, 0.7 + rand() * 1.4);
    dummy.updateMatrix();
    rocks.setMatrixAt(placedRocks, dummy.matrix);

    const shade = 0.3 + rand() * 0.14;
    tint.setRGB(shade * 1.05, shade * 0.96, shade * 1.02);
    rocks.setColorAt(placedRocks, tint);
    placedRocks++;
  }
  rocks.count = placedRocks;
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.computeBoundingSphere();
  group.add(rocks);
  disposables.push(rockGeo, rockMat);

  // 7. Drifting Sunset Cloud Strata
  const cloudCount = 54;
  const cloudGeo = new THREE.PlaneGeometry(1, 1);
  cloudGeo.rotateX(-Math.PI / 2);
  const cloudTex = createCloudTexture();
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  clouds.frustumCulled = false;

  const cloudData: AlpineWorldHandles['cloudData'] = [];
  for (let i = 0; i < cloudCount; i++) {
    const cx = (rand() - 0.5) * 3400;
    const cy = 445 + rand() * 210;
    const cz = (rand() - 0.5) * 3400;
    const sx = 220 + rand() * 260;
    const sz = 140 + rand() * 190;
    const speed = 6 + rand() * 9;
    cloudData.push({ x: cx, y: cy, z: cz, sx, sy: 1, sz, speed });
    dummy.position.set(cx, cy, cz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(sx, 1, sz);
    dummy.updateMatrix();
    clouds.setMatrixAt(i, dummy.matrix);
  }
  clouds.instanceMatrix.needsUpdate = true;
  group.add(clouds);
  disposables.push(cloudGeo, cloudMat, cloudTex);

  // Horizon-matched dusk fog
  scene.fog = new THREE.FogExp2('#8e5c62', 0.00044);
  scene.background = new THREE.Color('#423763');

  scene.add(group);

  return {
    group,
    clouds,
    cloudData,
    updateEnvironment: (elapsed, waterQuality, volumetricLight) => {
      waterUniforms.uTime.value = elapsed;
      waterUniforms.uHighQuality.value = waterQuality === 'high' ? 1.0 : 0.0;
      beamMat.opacity = 0.095 * volumetricLight;
      beamGroup.visible = volumetricLight > 0.03;
    },
    dispose: () => {
      scene.remove(group);
      for (const d of disposables) d.dispose();
    },
  };
}
