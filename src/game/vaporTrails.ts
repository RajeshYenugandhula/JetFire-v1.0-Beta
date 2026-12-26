import * as THREE from 'three';

const _side = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _tangent = new THREE.Vector3();

/**
 * Continuous tapered triangle-strip ribbon vapor trail (wingtips, vortex roots, missile smoke).
 * Zero per-frame allocations!
 */
export class RibbonTrail {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly maxPoints: number;
  private readonly points: THREE.Vector3[];
  private readonly widths: Float32Array;
  private readonly alphas: Float32Array;
  private head = 0;
  private count = 0;

  constructor(
    maxPoints: number,
    colorHex: number,
    baseOpacity = 0.58,
    additive = false,
  ) {
    this.maxPoints = maxPoints;
    this.points = Array.from({ length: maxPoints }, () => new THREE.Vector3());
    this.widths = new Float32Array(maxPoints);
    this.alphas = new Float32Array(maxPoints);

    // 2 vertices per sample point -> quad strip
    const vertCount = maxPoints * 2;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    for (let i = 0; i < maxPoints - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.geometry.setIndex(indices);

    this.material = new THREE.MeshBasicMaterial({
      color: colorHex,
      vertexColors: true,
      transparent: true,
      opacity: baseOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  public clear(): void {
    this.count = 0;
    this.head = 0;
    this.geometry.setDrawRange(0, 0);
  }

  public pushPoint(pos: THREE.Vector3, width: number, alpha: number): void {
    this.points[this.head].copy(pos);
    this.widths[this.head] = width;
    this.alphas[this.head] = alpha;
    this.head = (this.head + 1) % this.maxPoints;
    if (this.count < this.maxPoints) this.count++;
  }

  public decay(dt: number, fadeSpeed = 1.65): void {
    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - 1 - i + this.maxPoints) % this.maxPoints;
      this.alphas[idx] = Math.max(0, this.alphas[idx] - dt * fadeSpeed);
    }
  }

  public rebuild(camPos: THREE.Vector3, tintR = 1, tintG = 1, tintB = 1): void {
    if (this.count < 2) {
      this.geometry.setDrawRange(0, 0);
      return;
    }

    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    const colAttr = this.geometry.attributes.color as THREE.BufferAttribute;

    for (let i = 0; i < this.count; i++) {
      const idx = (this.head - 1 - i + this.maxPoints) % this.maxPoints;
      const prevIdx = (this.head - 1 - Math.max(0, i - 1) + this.maxPoints) % this.maxPoints;
      const nextIdx = (this.head - 1 - Math.min(this.count - 1, i + 1) + this.maxPoints) % this.maxPoints;

      const p = this.points[idx];
      _tangent.subVectors(this.points[prevIdx], this.points[nextIdx]);
      if (_tangent.lengthSq() < 0.0001) {
        _tangent.set(0, 0, -1);
      } else {
        _tangent.normalize();
      }
      _toCam.subVectors(camPos, p).normalize();
      _side.crossVectors(_tangent, _toCam);
      if (_side.lengthSq() < 0.0001) {
        _side.set(1, 0, 0);
      } else {
        _side.normalize();
      }

      const ageFrac = i / Math.max(1, this.count - 1);
      const taper = 1.0 - ageFrac * 0.72;
      const halfW = this.widths[idx] * 0.5 * taper;
      const alpha = this.alphas[idx] * (1.0 - ageFrac);

      const vA = i * 2;
      const vB = vA + 1;
      posAttr.setXYZ(vA, p.x + _side.x * halfW, p.y + _side.y * halfW, p.z + _side.z * halfW);
      posAttr.setXYZ(vB, p.x - _side.x * halfW, p.y - _side.y * halfW, p.z - _side.z * halfW);

      colAttr.setXYZ(vA, tintR * alpha, tintG * alpha, tintB * alpha);
      colAttr.setXYZ(vB, tintR * alpha, tintG * alpha, tintB * alpha);
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.geometry.setDrawRange(0, (this.count - 1) * 6);
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
