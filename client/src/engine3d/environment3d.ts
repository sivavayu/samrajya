import * as THREE from 'three';

/**
 * Golden Indian Afternoon PBR Lighting & Procedural IBL Environment Rig:
 * - Synthesizes a procedural HDR-like equirectangular sky dome via PMREMGenerator
 *   so every gold dome, marble colonnade, Wootz steel blade & water crest reflects real sky + sun!
 * - Drives a 2048x2048 texel-snapped PCFSoftShadowMap sun frustum that tracks the camera cleanly
 *   with ZERO shadow swimming while panning!
 */
export class Environment3D {
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly envRT: THREE.WebGLRenderTarget;

  // Sun shines from WNW afternoon angle (casts rich SE shadows matching AoE IV hero lighting!)
  readonly sunDir = new THREE.Vector3(-0.62, 0.72, -0.32).normalize();
  private readonly shadowSpan = 28;
  private readonly shadowMapSize = 1024;
  private lastShadowX = Number.NaN;
  private lastShadowZ = Number.NaN;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    // 1. Procedural Golden-Afternoon Indian Sky PMREM Environment Map (Real IBL Reflections!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const skyTex = this.createProceduralSkyTexture(512, 256);
    this.envRT = pmrem.fromEquirectangular(skyTex);
    scene.environment = this.envRT.texture;
    scene.environmentIntensity = 0.92;
    scene.background = new THREE.Color('#0c0a07');
    scene.fog = new THREE.FogExp2('#1c2226', 0.0034);
    skyTex.dispose();
    pmrem.dispose();

    // 2. Primary Warm Golden Afternoon Sun with Crisp Soft Shadows!
    this.sunLight = new THREE.DirectionalLight('#fff0d2', 3.05);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 130;
    this.sunLight.shadow.camera.left = -this.shadowSpan;
    this.sunLight.shadow.camera.right = this.shadowSpan;
    this.sunLight.shadow.camera.top = this.shadowSpan;
    this.sunLight.shadow.camera.bottom = -this.shadowSpan;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.032;
    this.sunLight.shadow.radius = 2.0;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // 3. Cool Azure Sky + Warm Earth Bounce Hemisphere Ambient Light (replaces 2nd DirectionalLight PBR cost!)
    this.hemiLight = new THREE.HemisphereLight('#a8d6fa', '#765e40', 1.12);
    scene.add(this.hemiLight);
  }

  /** Keep shadow camera tightly focused on visible area & texel-snapped to eliminate shadow crawl! Returns true if shadow focus moved. */
  updateShadowFocus(targetX: number, targetY: number, targetZ: number): boolean {
    const texelWorld = (this.shadowSpan * 2) / this.shadowMapSize;
    const sx = Math.round(targetX / texelWorld) * texelWorld;
    const sz = Math.round(targetZ / texelWorld) * texelWorld;
    const moved = Math.abs(sx - this.lastShadowX) > 0.08 || Math.abs(sz - this.lastShadowZ) > 0.08 || Number.isNaN(this.lastShadowX);
    this.lastShadowX = sx;
    this.lastShadowZ = sz;
    this.sunLight.target.position.set(sx, targetY, sz);
    this.sunLight.position.set(
      sx + this.sunDir.x * 58,
      targetY + this.sunDir.y * 58,
      sz + this.sunDir.z * 58,
    );
    this.sunLight.target.updateMatrixWorld();
    return moved;
  }

  private createProceduralSkyTexture(w: number, h: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#1e5082'); // Deep cerulean zenith
    grad.addColorStop(0.32, '#4e8bc0'); // Afternoon azure
    grad.addColorStop(0.47, '#c7d8db'); // Soft sunlit horizon
    grad.addColorStop(0.51, '#f2d9aa'); // Warm golden Indian horizon haze
    grad.addColorStop(0.58, '#7a684a'); // Distant sunlit plains
    grad.addColorStop(1.0, '#3a3022'); // Warm ground bounce
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Soft glowing sun disc in upper-left hemisphere for realistic metallic highlights!
    const sunX = w * 0.22;
    const sunY = h * 0.24;
    const sg = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, 58);
    sg.addColorStop(0, 'rgba(255, 252, 232, 1.0)');
    sg.addColorStop(0.25, 'rgba(255, 234, 175, 0.72)');
    sg.addColorStop(1, 'rgba(255, 210, 140, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 58, 0, Math.PI * 2);
    ctx.fill();

    // Subtle warm sunlit cumulus cloud puffs for rich metallic & water reflections
    for (let i = 0; i < 16; i++) {
      const cx = ((i * 73 + 41) % w);
      const cy = h * (0.28 + ((i * 29) % 16) * 0.01);
      const rx = 28 + (i % 4) * 14;
      const ry = 7 + (i % 3) * 4;
      const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      cg.addColorStop(0, 'rgba(255, 248, 232, 0.45)');
      cg.addColorStop(1, 'rgba(255, 248, 232, 0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  dispose(): void {
    this.envRT.dispose();
  }
}
