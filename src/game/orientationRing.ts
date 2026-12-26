import * as THREE from 'three';

const _fwd = new THREE.Vector3();
const _localFwd = new THREE.Vector3(0, 0, -1);
const _up = new THREE.Vector3();
const _localUp = new THREE.Vector3(0, 1, 0);

function createCardinalSprite(label: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 96, 64);

  ctx.fillStyle = 'rgba(8, 14, 22, 0.72)';
  ctx.fillRect(14, 10, 68, 44);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(14, 10, 68, 44);

  ctx.fillStyle = color;
  ctx.font = 'bold 30px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 48, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    opacity: 0.9,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 2.1, 1);
  sprite.renderOrder = 10;
  return sprite;
}

/**
 * Diegetic 3D Heading & Horizon Ring locked to TRUE WORLD HORIZON (Y-up).
 * Encircles the player jet so bank angle, pitch climb/dive, cardinal compass
 * heading, and upside-down inversion are unmistakable at a glance.
 */
export class OrientationRing3D {
  public readonly group = new THREE.Group();
  private ringMat: THREE.MeshBasicMaterial;
  private pitchNeedle: THREE.Line;
  private pitchNeedleGeo: THREE.BufferGeometry;
  private pitchNeedleMat: THREE.LineBasicMaterial;
  private noseDot: THREE.Mesh;
  private noseDotMat: THREE.MeshBasicMaterial;
  private zenithDot: THREE.Mesh;
  private cardinals: THREE.Sprite[] = [];
  private disposables: Array<{ dispose: () => void }> = [];

  private readonly radius = 12.6;

  constructor() {
    this.group.renderOrder = 9;

    // 1. True-horizon emerald torus ring
    const ringGeo = new THREE.TorusGeometry(this.radius, 0.085, 8, 96);
    ringGeo.rotateX(Math.PI / 2); // lay flat on XZ world horizon
    this.ringMat = new THREE.MeshBasicMaterial({
      color: '#3ef29c',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      depthTest: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    ringMesh.renderOrder = 9;
    this.group.add(ringMesh);
    this.disposables.push(ringGeo, this.ringMat);

    // 2. Crisp 15-degree compass ticks around the horizon ring
    const tickPositions: number[] = [];
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = THREE.MathUtils.degToRad(deg);
      const isMajor = deg % 90 === 0;
      const isMid = deg % 45 === 0;
      const rIn = this.radius - (isMajor ? 1.15 : isMid ? 0.85 : 0.45);
      const rOut = this.radius + (isMajor ? 0.35 : 0.15);
      tickPositions.push(
        Math.sin(rad) * rIn,
        0,
        -Math.cos(rad) * rIn,
        Math.sin(rad) * rOut,
        0,
        -Math.cos(rad) * rOut,
      );
    }
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPositions, 3));
    const tickMat = new THREE.LineBasicMaterial({
      color: '#5effb4',
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      depthTest: false,
    });
    const ticks = new THREE.LineSegments(tickGeo, tickMat);
    ticks.renderOrder = 9;
    this.group.add(ticks);
    this.disposables.push(tickGeo, tickMat);

    // 3. Cardinal N / E / S / W sprites facing camera on world horizon
    const specs: Array<[string, number, number, string]> = [
      ['N', 0, -this.radius - 1.5, '#ff6d78'], // North highlighted crimson like aviation compass
      ['E', this.radius + 1.5, 0, '#9ce8c7'],
      ['S', 0, this.radius + 1.5, '#9ce8c7'],
      ['W', -this.radius - 1.5, 0, '#9ce8c7'],
    ];
    for (const [label, x, z, col] of specs) {
      const sprite = createCardinalSprite(label, col);
      sprite.position.set(x, 0.2, z);
      this.group.add(sprite);
      this.cardinals.push(sprite);
      this.disposables.push(sprite.material, sprite.material.map!);
    }

    // 4. Nose Pitch/Heading Vector Needle (shows exact angle relative to horizon ring!)
    this.pitchNeedleGeo = new THREE.BufferGeometry();
    this.pitchNeedleGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    this.pitchNeedleMat = new THREE.LineBasicMaterial({
      color: '#ffb443',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      depthTest: false,
    });
    this.pitchNeedle = new THREE.Line(this.pitchNeedleGeo, this.pitchNeedleMat);
    this.pitchNeedle.renderOrder = 10;
    this.group.add(this.pitchNeedle);
    this.disposables.push(this.pitchNeedleGeo, this.pitchNeedleMat);

    // 5. Glowing nose indicator pip where jet vector pierces the horizon sphere
    const dotGeo = new THREE.SphereGeometry(0.45, 10, 10);
    this.noseDotMat = new THREE.MeshBasicMaterial({
      color: '#ffb443',
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      depthTest: false,
    });
    this.noseDot = new THREE.Mesh(dotGeo, this.noseDotMat);
    this.noseDot.renderOrder = 11;
    this.group.add(this.noseDot);
    this.disposables.push(dotGeo, this.noseDotMat);

    // 6. Subtle vertical "UP" pole indicator so inversion reads immediately
    const zGeo = new THREE.ConeGeometry(0.38, 1.15, 6);
    const zMat = new THREE.MeshBasicMaterial({
      color: '#62efff',
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      depthTest: false,
    });
    this.zenithDot = new THREE.Mesh(zGeo, zMat);
    this.zenithDot.position.set(0, 4.9, 0);
    this.zenithDot.renderOrder = 10;
    this.group.add(this.zenithDot);
    this.disposables.push(zGeo, zMat);
  }

  public update(jetPos: THREE.Vector3, jetQuat: THREE.Quaternion, visibleAlpha: number): void {
    this.group.visible = visibleAlpha > 0.02;
    if (!this.group.visible) return;

    this.group.position.copy(jetPos);
    // Ring ALWAYS stays level with true world horizon (identity rotation!)
    this.group.rotation.set(0, 0, 0);

    _fwd.copy(_localFwd).applyQuaternion(jetQuat).normalize();
    _up.copy(_localUp).applyQuaternion(jetQuat).normalize();

    const inverted = _up.y < -0.15;
    const ringHex = inverted ? '#ff4d5a' : '#3ef29c';
    this.ringMat.color.set(ringHex);
    this.ringMat.opacity = 0.42 * visibleAlpha;

    const accentHex = inverted ? '#ff6f7a' : _fwd.y > 0.14 ? '#62efff' : '#ffb443';
    this.pitchNeedleMat.color.set(accentHex);
    this.pitchNeedleMat.opacity = 0.88 * visibleAlpha;
    this.noseDotMat.color.set(accentHex);
    this.noseDotMat.opacity = 0.95 * visibleAlpha;

    for (const s of this.cardinals) {
      s.material.opacity = 0.9 * visibleAlpha;
    }
    (this.zenithDot.material as THREE.MeshBasicMaterial).opacity = 0.55 * visibleAlpha;
    // Flip zenith arrow color warning when jet roof points downward
    (this.zenithDot.material as THREE.MeshBasicMaterial).color.set(inverted ? '#ff4d5a' : '#62efff');

    // Update nose projection needle: center -> flat horizon heading -> actual pitched nose point
    const nx = _fwd.x * this.radius;
    const ny = _fwd.y * this.radius;
    const nz = _fwd.z * this.radius;

    const horizLen = Math.hypot(_fwd.x, _fwd.z) || 0.001;
    const hx = (_fwd.x / horizLen) * this.radius;
    const hz = (_fwd.z / horizLen) * this.radius;

    const attr = this.pitchNeedleGeo.attributes.position as THREE.BufferAttribute;
    attr.setXYZ(0, 0, 0, 0);
    attr.setXYZ(1, nx, ny, nz);
    attr.setXYZ(2, hx, 0, hz); // vertical drop line straight to horizon ring!
    attr.needsUpdate = true;

    this.noseDot.position.set(nx, ny, nz);
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
