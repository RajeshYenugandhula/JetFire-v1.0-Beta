import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

// Convert a grayscale height canvas into a tangent-space Sobel normal map (linear color space)
function heightFieldToNormalTexture(
  height: Float32Array,
  size: number,
  strength: number,
  anisotropy: number,
  repeat: [number, number],
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      const i = (y * size + x) * 4;
      data[i] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = anisotropy;
  // Normal maps remain linear (default NoColorSpace)
  return tex;
}

// Generate paired PBR maps (albedo + Sobel tangent normal + roughness) for fighter airframes
export function createAirframePbrTextures(
  baseHex: string,
  stripeHex: string,
  seamHex: string,
  renderer: THREE.WebGLRenderer,
): PbrTextureSet {
  const size = 256;
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  // 1. Albedo Canvas (sRGB)
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d')!;

  actx.fillStyle = baseHex;
  actx.fillRect(0, 0, size, size);

  // Subtle brushed metal longitudinal grain
  let seed = 8831;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 420; i++) {
    const y = rand() * size;
    const x = rand() * size;
    const w = 18 + rand() * 80;
    const light = rand() > 0.5;
    actx.fillStyle = light ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.045)';
    actx.fillRect(x, y, w, 1);
  }

  // Distinct panel tone variations (aircraft maintenance panels)
  const panelRects = [
    [0, 0, 128, 64, 0.045],
    [128, 0, 128, 64, -0.035],
    [0, 64, 96, 64, -0.04],
    [96, 64, 160, 64, 0.03],
    [0, 128, 128, 64, 0.04],
    [128, 128, 128, 64, -0.05],
    [0, 192, 160, 64, -0.03],
    [160, 192, 96, 64, 0.05],
  ] as const;
  for (const [x, y, w, h, d] of panelRects) {
    actx.fillStyle = d > 0 ? `rgba(255,255,255,${d})` : `rgba(0,0,0,${-d})`;
    actx.fillRect(x, y, w, h);
  }

  // Tactical squadron livery stripes
  actx.fillStyle = stripeHex;
  actx.fillRect(0, 108, size, 16);
  actx.fillStyle = 'rgba(255,255,255,0.22)';
  actx.fillRect(0, 126, size, 3);
  actx.fillStyle = 'rgba(0,0,0,0.28)';
  actx.fillRect(0, 105, size, 3);

  // Subtle grime / airflow weathering streaks behind panel seams
  const height = new Float32Array(size * size);
  height.fill(0.55);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = 'rgb(108,108,108)'; // base ~0.42 roughness
  rctx.fillRect(0, 0, size, size);

  // Panel roughness shifts
  for (const [x, y, w, h, d] of panelRects) {
    const rVal = Math.round(112 - d * 420);
    rctx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    rctx.fillRect(x, y, w, h);
  }

  // Seams + rivets baked into albedo, height (for normal map), and roughness
  actx.strokeStyle = seamHex;
  actx.lineWidth = 1.5;
  rctx.strokeStyle = 'rgb(195,195,195)'; // matte dirt inside seams
  rctx.lineWidth = 2;

  for (let p = 0; p < size; p += 64) {
    actx.beginPath();
    actx.moveTo(p, 0);
    actx.lineTo(p, size);
    actx.stroke();
    actx.beginPath();
    actx.moveTo(0, p);
    actx.lineTo(size, p);
    actx.stroke();

    rctx.beginPath();
    rctx.moveTo(p, 0);
    rctx.lineTo(p, size);
    rctx.stroke();
    rctx.beginPath();
    rctx.moveTo(0, p);
    rctx.lineTo(size, p);
    rctx.stroke();

    // Recessed seam trenches in height buffer
    for (let i = 0; i < size; i++) {
      height[i * size + p] = 0.12;
      height[i * size + ((p + 1) % size)] = 0.25;
      height[p * size + i] = 0.12;
      height[((p + 1) % size) * size + i] = 0.25;
    }

    // Subtle weathering streaks trailing across panels
    for (let s = 0; s < 14; s++) {
      const sy = p + 6 + rand() * 52;
      actx.fillStyle = 'rgba(18,22,28,0.06)';
      actx.fillRect(p, sy, 14 + rand() * 34, 2);
      rctx.fillStyle = 'rgba(170,170,170,0.28)';
      rctx.fillRect(p, sy, 14 + rand() * 34, 2);
    }
  }

  // Rivets along seams
  actx.fillStyle = 'rgba(20,26,34,0.38)';
  for (let y = 0; y < size; y += 64) {
    for (let x = 8; x < size; x += 12) {
      actx.fillRect(x, y + 4, 2, 2);
      actx.fillRect(x, (y + 60) % size, 2, 2);
      height[(y + 4) * size + x] = 0.85;
      height[((y + 60) % size) * size + x] = 0.85;
    }
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const normalMap = heightFieldToNormalTexture(height, size, 3.8, maxAniso, [1, 1]);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAniso;

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

// Generate paired rock/strata normal + roughness PBR maps for eroded alpine canyons
export function createAlpineTerrainPbr(renderer: THREE.WebGLRenderer): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
} {
  const size = 256;
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const height = new Float32Array(size * size);

  let seed = 2917;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y++) {
    const strata =
      Math.sin(y * 0.147) * 0.18 +
      Math.sin(y * 0.343 + 1.2) * 0.09 +
      Math.sin(y * 0.785) * 0.04;
    for (let x = 0; x < size; x++) {
      const diag = Math.sin((x + y * 0.65) * 0.098) * 0.12 + Math.cos((x * 1.4 - y) * 0.196) * 0.06;
      const crack = Math.pow(Math.abs(Math.sin((x * 0.074 + Math.sin(y * 0.049) * 1.4))), 10) * -0.18;
      const grain = (rand() - 0.5) * 0.09;
      height[y * size + x] = 0.5 + strata + diag + crack + grain;
    }
  }

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rctx = rCanvas.getContext('2d')!;
  const img = rctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    // Rock rough 0.76..0.96, crevices slightly smoother/darker
    const rv = Math.round(THREE.MathUtils.clamp((0.76 + (1 - height[i]) * 0.28) * 255, 165, 248));
    const idx = i * 4;
    img.data[idx] = rv;
    img.data[idx + 1] = rv;
    img.data[idx + 2] = rv;
    img.data[idx + 3] = 255;
  }
  rctx.putImageData(img, 0, 0);

  const normalMap = heightFieldToNormalTexture(height, size, 4.4, maxAniso, [28, 28]);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(28, 28);
  roughnessMap.anisotropy = maxAniso;

  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
