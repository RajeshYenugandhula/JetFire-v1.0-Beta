import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GRADING_PRESETS } from './storage';
import type { GraphicsSettings } from './types';

// Unified Cinema Post-FX Pass:
// 1. Radial Volumetric Sun Shafts (God Rays)
// 2. Speed + Roll Velocity Motion Blur (razor-sharp center targeting zone preserved!)
// 3. Filmic Color Grading (Lift / Gamma / Gain + Exposure + Contrast + Saturation)
// 4. Subtle Vignette
const CinemaShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAspect: { value: 16 / 9 },
    uSunScreenPos: { value: new THREE.Vector2(0.3, 0.6) },
    uSunVisibility: { value: 0.7 },
    uVolumetricIntensity: { value: 0.72 },
    uMotionBlurStrength: { value: 0.0 },
    uExposure: { value: 1.06 },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.14 },
    uLift: { value: new THREE.Vector3(-0.015, -0.005, 0.025) },
    uGamma: { value: new THREE.Vector3(1.01, 1.0, 0.98) },
    uGain: { value: new THREE.Vector3(1.07, 1.01, 0.93) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uAspect;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisibility;
    uniform float uVolumetricIntensity;
    uniform float uMotionBlurStrength;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uLift;
    uniform vec3 uGamma;
    uniform vec3 uGain;
    varying vec2 vUv;

    // Interleaved Gradient Noise (eliminates discrete stepping / ghosting in radial taps)
    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    void main() {
      vec2 toCenter = vUv - 0.5;
      // Aspect-corrected radial distance so the sharp reticle safe zone is circular
      float edgeDist = length(vec2(toCenter.x * uAspect, toCenter.y));
      float dither = ign(gl_FragCoord.xy);

      // 1. Smooth 12-tap Gaussian-weighted radial motion blur (zero blur in center reticle)
      vec3 baseColor;
      float radialMask = smoothstep(0.18, 0.72, edgeDist);
      float blurAmount = clamp(uMotionBlurStrength, 0.0, 1.0) * radialMask;
      if (blurAmount > 0.002) {
        // Keep direction strictly radial in screen space with smooth capped total span
        vec2 totalVec = toCenter * (blurAmount * 0.064);
        // Clamp extreme corner streak length so even ultrawide monitors stay silky
        float totalLen = length(totalVec);
        if (totalLen > 0.052) {
          totalVec *= 0.052 / totalLen;
        }

        const int BLUR_TAPS = 12;
        vec3 acc = vec3(0.0);
        float wSum = 0.0;
        for (int i = 0; i < BLUR_TAPS; i++) {
          float t = (float(i) + dither * 0.65) / float(BLUR_TAPS);
          // Smooth Gaussian tail centered on the current pixel
          float w = exp(-2.9 * t * t);
          vec2 sampleUv = clamp(vUv - totalVec * t, vec2(0.001), vec2(0.999));
          acc += texture2D(tDiffuse, sampleUv).rgb * w;
          wSum += w;
        }
        baseColor = acc / max(wSum, 0.0001);
      } else {
        baseColor = texture2D(tDiffuse, vUv).rgb;
      }

      // 2. Screen-space radial volumetric light shafts (dithered 10-tap crepuscular rays)
      float shaftStr = uVolumetricIntensity * uSunVisibility;
      if (shaftStr > 0.01) {
        const int RAY_TAPS = 10;
        vec2 rayDelta = (vUv - uSunScreenPos) * (0.46 / float(RAY_TAPS));
        vec2 sampleUv = vUv - rayDelta * (dither * 0.75);
        float illumDecay = 1.0;
        vec3 shafts = vec3(0.0);
        for (int i = 0; i < RAY_TAPS; i++) {
          sampleUv -= rayDelta;
          vec3 s = texture2D(tDiffuse, clamp(sampleUv, vec2(0.001), vec2(0.999))).rgb;
          float lum = dot(s, vec3(0.299, 0.587, 0.114));
          // Isolate bright horizon sky/sunlight bleeding past mountain ridges
          float mask = smoothstep(0.56, 1.15, lum);
          shafts += s * mask * illumDecay;
          illumDecay *= 0.85;
        }
        shafts *= vec3(1.06, 0.82, 0.58) * (0.056 * shaftStr);
        baseColor += shafts;
      }

      // 3. Cinema Color Grading (Exposure -> Lift/Gamma/Gain -> Contrast -> Saturation)
      vec3 col = baseColor * uExposure;
      col = max(vec3(0.0), (col + uLift) * uGain);
      col = pow(max(col, vec3(0.0001)), 1.0 / max(uGamma, vec3(0.2)));
      col = (col - 0.5) * uContrast + 0.5;

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);

      // 4. Subtle cinematic edge vignette (aspect-corrected for even corners)
      float vignette = smoothstep(1.08, 0.36, edgeDist);
      col *= mix(0.8, 1.0, vignette);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class CinemaPostFx {
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private cinemaPass: ShaderPass | null = null;
  private renderer: THREE.WebGLRenderer;
  private isSoftwareGl: boolean;
  private tmpVec = new THREE.Vector3();
  private camDir = new THREE.Vector3();

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    isSoftwareGl: boolean,
    initialSettings: GraphicsSettings,
  ) {
    this.renderer = renderer;
    this.isSoftwareGl = isSoftwareGl;

    if (!isSoftwareGl) {
      const size = new THREE.Vector2();
      renderer.getSize(size);
      const w = Math.max(1, size.x);
      const h = Math.max(1, size.y);
      const composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));

      const bloom = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, w / 2), Math.max(1, h / 2)),
        initialSettings.bloomStrength,
        0.48,
        0.82,
      );
      composer.addPass(bloom);

      const cinema = new ShaderPass(CinemaShader);
      cinema.uniforms.uAspect.value = w / h;
      cinema.renderToScreen = true;
      composer.addPass(cinema);

      this.composer = composer;
      this.bloomPass = bloom;
      this.cinemaPass = cinema;
      this.applySettings(initialSettings);
    }
  }

  public applySettings(settings: GraphicsSettings): void {
    const preset = GRADING_PRESETS[settings.gradingPreset];
    if (this.bloomPass) {
      this.bloomPass.strength = settings.bloomStrength;
      this.bloomPass.enabled = settings.bloomStrength > 0.01;
    }
    if (this.cinemaPass) {
      const u = this.cinemaPass.uniforms;
      u.uVolumetricIntensity.value = settings.volumetricLight;
      u.uExposure.value = settings.exposure;
      u.uContrast.value = settings.contrast;
      u.uSaturation.value = settings.saturation;
      u.uLift.value.set(preset.lift[0], preset.lift[1], preset.lift[2]);
      u.uGamma.value.set(preset.gamma[0], preset.gamma[1], preset.gamma[2]);
      u.uGain.value.set(preset.gain[0], preset.gain[1], preset.gain[2]);
    }
    // Also scale renderer toneMappingExposure slightly so software WebGL reflects Exposure slider!
    this.renderer.toneMappingExposure = 1.02 * settings.exposure;
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, w / 2), Math.max(1, h / 2));
    }
    if (this.cinemaPass) {
      this.cinemaPass.uniforms.uAspect.value = w / h;
    }
  }

  public render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDirection: THREE.Vector3,
    motionBlurFactor: number, // 0..1 smoothly damped from speed + angular turn rate * settings.motionBlur
  ): void {
    if (this.isSoftwareGl || !this.composer || !this.cinemaPass) {
      this.renderer.render(scene, camera);
      return;
    }

    // Project sun direction onto screen UV for accurate volumetric god rays
    camera.getWorldDirection(this.camDir);
    const sunDot = this.camDir.dot(sunDirection);
    const sunVis = THREE.MathUtils.clamp((sunDot + 0.25) / 0.85, 0, 1);

    this.tmpVec.copy(camera.position).addScaledVector(sunDirection, 1800).project(camera);
    const sunU = this.tmpVec.x * 0.5 + 0.5;
    const sunV = this.tmpVec.y * 0.5 + 0.5;

    const u = this.cinemaPass.uniforms;
    u.uSunScreenPos.value.set(
      THREE.MathUtils.clamp(sunU, -0.35, 1.35),
      THREE.MathUtils.clamp(sunV, -0.35, 1.35),
    );
    u.uSunVisibility.value = sunVis;
    u.uMotionBlurStrength.value = THREE.MathUtils.clamp(motionBlurFactor, 0, 1.0);

    this.composer.render();
  }

  public dispose(): void {
    this.bloomPass?.dispose();
    this.composer?.dispose();
  }
}
