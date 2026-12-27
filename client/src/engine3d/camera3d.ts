import * as THREE from 'three';
import type { MapGrid } from '@samrajya/shared';
import type { CameraState } from '../engine/iso';

export const WATER_Y = 0.0;
export const LAND_BASE_Y = 0.34;
export const ELEV_Y_STEP = 1.25;

/** Compute consistent 3D world vertical Y coordinate for any simulation tile (wx, wy) */
export function getTerrainHeightAt(map: MapGrid | null, wx: number, wy: number): number {
  if (!map) return LAND_BASE_Y;
  const tx = Math.max(0, Math.min(map.width - 1, Math.floor(wx)));
  const ty = Math.max(0, Math.min(map.height - 1, Math.floor(wy)));
  const tile = map.tiles[ty * map.width + tx];
  if (!tile) return LAND_BASE_Y;
  if (tile.terrain === 'water') return WATER_Y;
  if (tile.terrain === 'shallow') return WATER_Y - 0.14;
  return LAND_BASE_Y + (tile.elevation - 1) * ELEV_Y_STEP;
}

/**
 * Age of Empires IV–Style 3D Perspective-Tilt RTS Camera Rig!
 * - Uses crisp 34° telephoto FOV looking down from SE (+X, +Y, +Z along 45° azimuth)
 *   so screen-right = (+X, -Z) and screen-down = (+X, +Z), matching our diamond Minimap & WASD 1:1!
 * - Smoothly lowers camera pitch slightly when zooming in close so you can inspect
 *   Taj domes, gilded cannons, horses, and war elephants heroically up close!
 * - Provides exact 3D projection (worldToScreen) and ground-plane raycasting (screenToWorld).
 */
export class RtsCamera3D {
  readonly camera: THREE.PerspectiveCamera;
  readonly target = new THREE.Vector3(40, LAND_BASE_Y, 40);
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LAND_BASE_Y);
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tmpVec = new THREE.Vector3();

  /** Azimuth in radians: PI/4 = classic isometric SE view! */
  yaw = Math.PI * 0.25;

  constructor(viewWidth: number, viewHeight: number) {
    this.camera = new THREE.PerspectiveCamera(
      34,
      Math.max(0.1, viewWidth / Math.max(1, viewHeight)),
      0.5,
      260,
    );
  }

  /** Sync Three.js camera transform directly from shared CameraState */
  syncFromState(cam: CameraState, map: MapGrid | null): void {
    const aspect = Math.max(0.1, cam.viewWidth / Math.max(1, cam.viewHeight));
    if (Math.abs(this.camera.aspect - aspect) > 0.0005) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    const groundY = getTerrainHeightAt(map, cam.worldX, cam.worldY);
    const focusY = Math.max(LAND_BASE_Y, groundY);
    this.target.set(cam.worldX, focusY, cam.worldY);

    // Distance scales cleanly with zoom (zoom 1.0 -> classic commanding RTS vista, zoom 1.8 -> dramatic close-up!)
    const dist = 26.5 / Math.max(0.5, cam.zoom);
    // Gentle cinematic pitch tilt: ~46 deg zoomed out -> ~36 deg zoomed close
    const zoomT = Math.max(0, Math.min(1, (cam.zoom - 0.6) / 1.2));
    const pitch = THREE.MathUtils.lerp(0.82, 0.65, zoomT);

    const horiz = Math.cos(pitch) * dist;
    const vert = Math.sin(pitch) * dist;

    // Subtle micro-shake offset in camera right/up plane
    const shakeX = (cam.shakeX ?? 0) * 0.025;
    const shakeY = (cam.shakeY ?? 0) * 0.025;

    const cosY = Math.cos(this.yaw);
    const sinY = Math.sin(this.yaw);
    this.camera.position.set(
      this.target.x + cosY * horiz + shakeX,
      this.target.y + vert + shakeY,
      this.target.z + sinY * horiz - shakeX,
    );
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  /** Project any 3D world point (wx, wy, heightAboveGround) to CSS screen pixel coordinates */
  projectWorldToScreen(
    wx: number,
    wy: number,
    worldY: number,
    cam: CameraState,
  ): { x: number; y: number; visible: boolean } {
    this.tmpVec.set(wx, worldY, wy);
    this.tmpVec.project(this.camera);
    const visible = this.tmpVec.z >= -1 && this.tmpVec.z <= 1;
    return {
      x: (this.tmpVec.x * 0.5 + 0.5) * cam.viewWidth,
      y: (-this.tmpVec.y * 0.5 + 0.5) * cam.viewHeight,
      visible,
    };
  }

  /** Exact ray-plane intersection converting screen mouse (sx, sy) -> continuous world (x, y) */
  screenToWorldGround(sx: number, sy: number, cam: CameraState): { x: number; y: number } {
    this.ndc.set((sx / Math.max(1, cam.viewWidth)) * 2 - 1, -(sy / Math.max(1, cam.viewHeight)) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return { x: hit.x, y: hit.z };
    }
    return { x: cam.worldX, y: cam.worldY };
  }

  /** Screen-space scale factor approximating pixels-per-tile at a given world point */
  getScreenScaleAt(wx: number, wy: number, worldY: number, cam: CameraState): number {
    const p0 = this.projectWorldToScreen(wx, wy, worldY, cam);
    const p1 = this.projectWorldToScreen(wx + 0.707, wy - 0.707, worldY, cam);
    return Math.max(0.35, Math.hypot(p1.x - p0.x, p1.y - p0.y) / 48);
  }
}
