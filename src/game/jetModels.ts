import * as THREE from 'three';
import type { EnemyKind } from './types';
import { createAirframePbrTextures } from './pbrTextures';

export interface JetRig {
  root: THREE.Group;
  afterburners: THREE.Mesh[];
  missileMeshes: THREE.Mesh[];
  chargeRing: THREE.Mesh | null;
  hitFlashMaterials: THREE.MeshStandardMaterial[];
  baseColors: THREE.Color[];
  wingLeftTip: THREE.Object3D;
  wingRightTip: THREE.Object3D;
  rootVortexL: THREE.Object3D;
  rootVortexR: THREE.Object3D;
  noseMuzzle: THREE.Object3D;
  leftStab: THREE.Object3D | null;
  rightStab: THREE.Object3D | null;
  leftFin: THREE.Object3D | null;
  rightFin: THREE.Object3D | null;
  dispose: () => void;
}

/**
 * Build a smooth multi-station lofted stealth-fighter blended fuselage facing -Z.
 * Cross-sections transition organically from sharp ogive nose -> diamond cockpit chine -> wide twin-engine deck.
 */
function buildLoftedFuselage(): THREE.BufferGeometry {
  // [z, halfWidth, topY, bottomY, chineOffset]
  const stations: Array<[number, number, number, number, number]> = [
    [-7.1, 0.04, 0.0, 0.0, 0.0],
    [-6.1, 0.28, 0.16, -0.14, 0.0],
    [-4.8, 0.56, 0.34, -0.25, -0.02],
    [-3.4, 0.82, 0.44, -0.34, -0.05],
    [-1.6, 1.18, 0.5, -0.4, -0.06],
    [0.2, 1.48, 0.48, -0.44, -0.08],
    [2.0, 1.54, 0.42, -0.44, -0.06],
    [3.6, 1.38, 0.36, -0.38, -0.03],
    [4.6, 1.12, 0.28, -0.3, 0.0],
  ];

  // 8-point sculpted stealth diamond-chine cross-section ring
  const ringPts = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < stations.length; s++) {
    const [z, w, topY, botY, chineY] = stations[s];
    const v = s / (stations.length - 1);
    const ring: Array<[number, number]> = [
      [0, topY],
      [w * 0.55, topY * 0.82],
      [w, chineY], // sharp radar-deflecting chine edge!
      [w * 0.62, botY * 0.88],
      [0, botY],
      [-w * 0.62, botY * 0.88],
      [-w, chineY],
      [-w * 0.55, topY * 0.82],
    ];
    for (let i = 0; i < ringPts; i++) {
      positions.push(ring[i][0], ring[i][1], z);
      uvs.push(i / ringPts, v * 2.0);
    }
  }

  for (let s = 0; s < stations.length - 1; s++) {
    const rowA = s * ringPts;
    const rowB = (s + 1) * ringPts;
    for (let i = 0; i < ringPts; i++) {
      const next = (i + 1) % ringPts;
      indices.push(rowA + i, rowB + i, rowA + next);
      indices.push(rowA + next, rowB + i, rowB + next);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeWingGeometry(
  rootChord: number,
  tipChord: number,
  span: number,
  sweep: number,
  thickness: number,
  mirror: 1 | -1,
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(mirror * span, -sweep);
  shape.lineTo(mirror * span, -sweep - tipChord);
  shape.lineTo(0, -rootChord);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.45,
    bevelSize: 0.09,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness * 0.5, rootChord * 0.35);
  return geo;
}

function makeTailFinGeometry(baseChord: number, tipChord: number, height: number, sweep: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(-baseChord, 0);
  shape.lineTo(-baseChord - sweep + tipChord * 0.35, height);
  shape.lineTo(-sweep, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.045,
    bevelSegments: 1,
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate(0.07, 0, baseChord * 0.4);
  return geo;
}

function makeMissileMesh(disposables: Array<{ dispose: () => void }>): THREE.Mesh {
  const g = new THREE.Group();
  const bodyGeo = new THREE.CylinderGeometry(0.11, 0.11, 2.35, 8);
  bodyGeo.rotateX(Math.PI / 2);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: '#e6ecf2',
    roughness: 0.36,
    metalness: 0.32,
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);

  const noseGeo = new THREE.ConeGeometry(0.11, 0.45, 8);
  noseGeo.rotateX(-Math.PI / 2);
  const noseMat = new THREE.MeshStandardMaterial({
    color: '#2c333d',
    roughness: 0.5,
    metalness: 0.4,
  });
  const nose = new THREE.Mesh(noseGeo, noseMat);
  nose.position.z = -1.4;

  const bandGeo = new THREE.CylinderGeometry(0.118, 0.118, 0.16, 8);
  bandGeo.rotateX(Math.PI / 2);
  const bandMat = new THREE.MeshStandardMaterial({
    color: '#d94545',
    roughness: 0.4,
    metalness: 0.2,
  });
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.position.z = -0.6;

  body.add(nose, band);
  g.add(body);
  disposables.push(bodyGeo, bodyMat, noseGeo, noseMat, bandGeo, bandMat);
  return body;
}

// Construct high-detail lofted procedural fighter jets with full paired PBR texture sets
export function createJetRig(
  variant: 'player' | EnemyKind,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
): JetRig {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const hitFlashMaterials: THREE.MeshStandardMaterial[] = [];
  const baseColors: THREE.Color[] = [];
  const afterburners: THREE.Mesh[] = [];
  const missileMeshes: THREE.Mesh[] = [];

  const isBoss = variant === 'boss';
  const isPlayer = variant === 'player';
  const isStriker = variant === 'striker';

  const palette = isPlayer
    ? {
        hull: '#b8c6d4',
        stripe: '#22876d',
        seam: 'rgba(26,38,52,0.44)',
        dark: '#252e38',
        nozzle: '#474f5c',
        canopy: '#f2ba6d',
        glow: '#5ce7ff',
        accent: '#3ef29c',
        scale: 1.0,
      }
    : isBoss
      ? {
          hull: '#242029',
          stripe: '#dc2b3f',
          seam: 'rgba(255,90,105,0.34)',
          dark: '#16121a',
          nozzle: '#3e3844',
          canopy: '#ff4858',
          glow: '#ff5d35',
          accent: '#ff4d5a',
          scale: 1.48,
        }
      : isStriker
        ? {
            hull: '#50535b',
            stripe: '#cf7130',
            seam: 'rgba(18,18,24,0.48)',
            dark: '#25272d',
            nozzle: '#44464e',
            canopy: '#d98b4c',
            glow: '#ff9642',
            accent: '#ffb443',
            scale: 1.12,
          }
        : {
            hull: '#686d76',
            stripe: '#aa3f4a',
            seam: 'rgba(20,24,30,0.44)',
            dark: '#2c3038',
            nozzle: '#4a4d57',
            canopy: '#e5b272',
            glow: '#ff7840',
            accent: '#ff7a6b',
            scale: 0.94,
          };

  const pbr = createAirframePbrTextures(palette.hull, palette.stripe, palette.seam, renderer);
  disposables.push(pbr);

  const hullMat = new THREE.MeshStandardMaterial({
    map: pbr.map,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: pbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.62,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: palette.dark,
    roughness: 0.72,
    metalness: 0.3,
  });
  const nozzleMat = new THREE.MeshStandardMaterial({
    color: palette.nozzle,
    roughness: 0.22,
    metalness: 0.95,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: palette.accent,
    emissive: palette.accent,
    emissiveIntensity: 0.9,
    roughness: 0.32,
    metalness: 0.22,
  });
  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: palette.canopy,
    roughness: 0.06,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: isSoftwareGl ? 0.56 : 0.68,
    reflectivity: 1.0,
  });
  const burnerMat = new THREE.MeshBasicMaterial({
    color: palette.glow,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  disposables.push(hullMat, darkTrimMat, nozzleMat, accentMat, canopyMat, burnerMat);
  hitFlashMaterials.push(hullMat, darkTrimMat);
  baseColors.push(hullMat.color.clone(), darkTrimMat.color.clone());

  // 1. Sculpted Lofted Blended-Body Stealth Fuselage
  const fuseGeo = buildLoftedFuselage();
  const fuse = new THREE.Mesh(fuseGeo, hullMat);
  fuse.castShadow = !isSoftwareGl;
  fuse.receiveShadow = !isSoftwareGl;
  root.add(fuse);
  disposables.push(fuseGeo);

  // 2. Cockpit Interior Sill + Pilot Helmet Silhouette visible beneath glass
  const tubGeo = new THREE.BoxGeometry(0.76, 0.25, 2.35);
  const tub = new THREE.Mesh(tubGeo, darkTrimMat);
  tub.position.set(0, 0.38, -2.05);
  const helmetGeo = new THREE.SphereGeometry(0.22, 10, 10);
  const helmetMat = new THREE.MeshStandardMaterial({
    color: isPlayer ? '#dce6f0' : '#2a242c',
    roughness: 0.26,
    metalness: 0.35,
  });
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(0, 0.58, -1.9);
  root.add(tub, helmet);
  disposables.push(tubGeo, helmetGeo, helmetMat);

  // 3. Tinted Optical Bubble Canopy Glass
  const canopyGeo = new THREE.CapsuleGeometry(0.47, 2.35, 8, 14);
  canopyGeo.rotateX(Math.PI / 2);
  canopyGeo.scale(1.02, 0.8, 1.0);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0, 0.46, -1.9);
  root.add(canopy);
  disposables.push(canopyGeo);

  // 4. Swept Angular Side Air Intakes (diverterless supersonic ramps)
  const intakeGeo = new THREE.BoxGeometry(0.78, 0.56, 3.85);
  const intakeL = new THREE.Mesh(intakeGeo, darkTrimMat);
  intakeL.position.set(-1.14, -0.09, -0.15);
  intakeL.rotation.y = 0.06;
  const intakeR = new THREE.Mesh(intakeGeo, darkTrimMat);
  intakeR.position.set(1.14, -0.09, -0.15);
  intakeR.rotation.y = -0.06;
  root.add(intakeL, intakeR);
  disposables.push(intakeGeo);

  // 5. Swept Delta Main Wings + Leading-Edge Root Extensions (LERX)
  const wingSpan = isBoss ? 5.7 : isStriker ? 5.0 : 4.5;
  const wingSweep = isBoss ? 3.25 : 2.65;
  const wingLGeo = makeWingGeometry(4.2, 1.02, wingSpan, wingSweep, 0.2, -1);
  const wingRGeo = makeWingGeometry(4.2, 1.02, wingSpan, wingSweep, 0.2, 1);
  const wingL = new THREE.Mesh(wingLGeo, hullMat);
  wingL.position.set(-0.78, -0.02, -0.35);
  wingL.castShadow = !isSoftwareGl;
  const wingR = new THREE.Mesh(wingRGeo, hullMat);
  wingR.position.set(0.78, -0.02, -0.35);
  wingR.castShadow = !isSoftwareGl;
  root.add(wingL, wingR);
  disposables.push(wingLGeo, wingRGeo);

  if (isPlayer || isBoss) {
    const canardLGeo = makeWingGeometry(1.55, 0.35, 1.72, 1.02, 0.12, -1);
    const canardRGeo = makeWingGeometry(1.55, 0.35, 1.72, 1.02, 0.12, 1);
    const canardL = new THREE.Mesh(canardLGeo, hullMat);
    canardL.position.set(-0.74, 0.04, -3.25);
    const canardR = new THREE.Mesh(canardRGeo, hullMat);
    canardR.position.set(0.74, 0.04, -3.25);
    root.add(canardL, canardR);
    disposables.push(canardLGeo, canardRGeo);
  }

  // 6. Twin Canted Vertical Stabilizers (articulated rudders)
  const finGeo = makeTailFinGeometry(2.35, 0.65, isBoss ? 2.2 : 1.8, 1.4);
  const finL = new THREE.Mesh(finGeo, hullMat);
  finL.position.set(-0.92, 0.26, 3.0);
  finL.rotation.z = 0.28;
  finL.castShadow = !isSoftwareGl;
  const finR = new THREE.Mesh(finGeo, hullMat);
  finR.position.set(0.92, 0.26, 3.0);
  finR.rotation.z = -0.28;
  finR.castShadow = !isSoftwareGl;
  root.add(finL, finR);
  disposables.push(finGeo);

  // Ventral stability fins underneath twin exhaust deck
  const vFinGeo = new THREE.BoxGeometry(0.08, 0.56, 1.55);
  const vFinL = new THREE.Mesh(vFinGeo, darkTrimMat);
  vFinL.position.set(-0.88, -0.45, 3.2);
  vFinL.rotation.z = -0.35;
  const vFinR = new THREE.Mesh(vFinGeo, darkTrimMat);
  vFinR.position.set(0.88, -0.45, 3.2);
  vFinR.rotation.z = 0.35;
  root.add(vFinL, vFinR);
  disposables.push(vFinGeo);

  // 7. Twin Horizontal Elevons (articulated pitch/roll control surfaces)
  const stabLGeo = makeWingGeometry(1.92, 0.46, 2.25, 1.25, 0.14, -1);
  const stabRGeo = makeWingGeometry(1.92, 0.46, 2.25, 1.25, 0.14, 1);
  const leftStab = new THREE.Mesh(stabLGeo, darkTrimMat);
  leftStab.position.set(-0.96, -0.02, 3.25);
  const rightStab = new THREE.Mesh(stabRGeo, darkTrimMat);
  rightStab.position.set(0.96, -0.02, 3.25);
  root.add(leftStab, rightStab);
  disposables.push(stabLGeo, stabRGeo);

  // 8. Twin Serrated Titanium Thrust-Vectoring Exhaust Nozzles
  const nozGeo = new THREE.CylinderGeometry(0.41, 0.5, 1.25, 12, 1, false);
  nozGeo.rotateX(Math.PI / 2);
  const nozL = new THREE.Mesh(nozGeo, nozzleMat);
  nozL.position.set(-0.56, -0.02, 4.45);
  const nozR = new THREE.Mesh(nozGeo, nozzleMat);
  nozR.position.set(0.56, -0.02, 4.45);
  root.add(nozL, nozR);
  disposables.push(nozGeo);

  // Glowing inner turbine core rings
  const coreGeo = new THREE.CircleGeometry(0.32, 12);
  const coreMat = new THREE.MeshBasicMaterial({ color: palette.glow });
  const coreL = new THREE.Mesh(coreGeo, coreMat);
  coreL.position.set(-0.56, -0.02, 5.08);
  const coreR = new THREE.Mesh(coreGeo, coreMat);
  coreR.position.set(0.56, -0.02, 5.08);
  root.add(coreL, coreR);
  disposables.push(coreGeo, coreMat);

  // 9. Dynamic Afterburner Shock-Diamond Plasma Cones
  const burnerGeo = new THREE.ConeGeometry(0.36, 3.8, 12);
  burnerGeo.rotateX(Math.PI / 2);
  burnerGeo.translate(0, 0, 1.85);
  const burnerL = new THREE.Mesh(burnerGeo, burnerMat);
  burnerL.position.set(-0.56, -0.02, 4.9);
  const burnerR = new THREE.Mesh(burnerGeo, burnerMat);
  burnerR.position.set(0.56, -0.02, 4.9);
  root.add(burnerL, burnerR);
  afterburners.push(burnerL, burnerR);
  disposables.push(burnerGeo);

  // 10. Wingtip Nav Strobe Beacons / Trim Rails
  const tipGeo = new THREE.BoxGeometry(0.18, 0.14, 1.45);
  const tipL = new THREE.Mesh(tipGeo, isPlayer ? accentMat : darkTrimMat);
  tipL.position.set(-wingSpan - 0.74, -0.02, wingSweep + 0.12);
  const tipR = new THREE.Mesh(tipGeo, isPlayer ? accentMat : darkTrimMat);
  tipR.position.set(wingSpan + 0.74, -0.02, wingSweep + 0.12);
  root.add(tipL, tipR);
  disposables.push(tipGeo);

  // 11. Individual Underwing Pylons + Detachable Mounted Missiles for Player!
  if (isPlayer) {
    const pylonX = [-2.2, 2.2, -3.25, 3.25, -4.35, 4.35];
    const pylonZ = [0.25, 0.25, 0.85, 0.85, 1.55, 1.55];
    const pylonGeo = new THREE.BoxGeometry(0.14, 0.26, 1.4);
    disposables.push(pylonGeo);
    for (let i = 0; i < 6; i++) {
      const pylon = new THREE.Mesh(pylonGeo, darkTrimMat);
      pylon.position.set(pylonX[i], -0.22, pylonZ[i]);
      root.add(pylon);

      const m = makeMissileMesh(disposables);
      m.position.set(pylonX[i], -0.4, pylonZ[i]);
      root.add(m);
      missileMeshes.push(m);
    }
  } else if (isStriker || isBoss) {
    const pylonGeo = new THREE.CylinderGeometry(0.12, 0.12, 2.25, 8);
    pylonGeo.rotateX(Math.PI / 2);
    const p1 = new THREE.Mesh(pylonGeo, darkTrimMat);
    p1.position.set(-2.55, -0.34, 0.6);
    const p2 = new THREE.Mesh(pylonGeo, darkTrimMat);
    p2.position.set(2.55, -0.34, 0.6);
    root.add(p1, p2);
    disposables.push(pylonGeo);
  }

  // Boss/Striker telegraph charge ring before missile launch
  let chargeRing: THREE.Mesh | null = null;
  if (!isPlayer && (isStriker || isBoss)) {
    const ringGeo = new THREE.RingGeometry(1.85, 2.35, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ff4d5a',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    chargeRing = new THREE.Mesh(ringGeo, ringMat);
    chargeRing.position.set(0, 0, -6.2);
    root.add(chargeRing);
    disposables.push(ringGeo, ringMat);
  }

  // Wingtip & high-G root vortex anchors
  const wingLeftTip = new THREE.Object3D();
  wingLeftTip.position.set(-wingSpan - 0.78, -0.02, wingSweep + 0.85);
  const wingRightTip = new THREE.Object3D();
  wingRightTip.position.set(wingSpan + 0.78, -0.02, wingSweep + 0.85);
  const rootVortexL = new THREE.Object3D();
  rootVortexL.position.set(-1.35, 0.14, -0.4);
  const rootVortexR = new THREE.Object3D();
  rootVortexR.position.set(1.35, 0.14, -0.4);
  const noseMuzzle = new THREE.Object3D();
  noseMuzzle.position.set(0, -0.25, -5.8);
  root.add(wingLeftTip, wingRightTip, rootVortexL, rootVortexR, noseMuzzle);

  root.scale.setScalar(palette.scale);

  return {
    root,
    afterburners,
    missileMeshes,
    chargeRing,
    hitFlashMaterials,
    baseColors,
    wingLeftTip,
    wingRightTip,
    rootVortexL,
    rootVortexR,
    noseMuzzle,
    leftStab,
    rightStab,
    leftFin: finL,
    rightFin: finR,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
