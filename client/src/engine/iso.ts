export const TILE_W = 64;
export const TILE_H = 32;
export const ELEV_STEP_PX = 14;

export interface CameraState {
  /** World tile coordinates at center of viewport */
  worldX: number;
  worldY: number;
  zoom: number;
  viewWidth: number;
  viewHeight: number;
  shakeX?: number;
  shakeY?: number;
}

/** Convert continuous world tile coords (wx, wy, elevation) to screen pixels */
export function worldToScreen(
  wx: number,
  wy: number,
  elevation: number,
  cam: CameraState,
): { x: number; y: number } {
  const dx = wx - cam.worldX;
  const dy = wy - cam.worldY;
  const isoX = (dx - dy) * (TILE_W * 0.5) * cam.zoom;
  const isoY = ((dx + dy) * (TILE_H * 0.5) - (elevation - 1) * ELEV_STEP_PX) * cam.zoom;
  return {
    x: cam.viewWidth * 0.5 + isoX + (cam.shakeX ?? 0),
    y: cam.viewHeight * 0.5 + isoY + (cam.shakeY ?? 0),
  };
}

/** Convert screen pixel coords back to continuous world tile coords (at elevation=1 plane) */
export function screenToWorld(
  sx: number,
  sy: number,
  cam: CameraState,
): { x: number; y: number } {
  const isoX = (sx - (cam.shakeX ?? 0) - cam.viewWidth * 0.5) / (TILE_W * 0.5 * cam.zoom);
  const isoY = (sy - (cam.shakeY ?? 0) - cam.viewHeight * 0.5) / (TILE_H * 0.5 * cam.zoom);
  const dx = (isoX + isoY) * 0.5;
  const dy = (isoY - isoX) * 0.5;
  return {
    x: cam.worldX + dx,
    y: cam.worldY + dy,
  };
}

export function clampCamera(cam: CameraState, mapWidth: number, mapHeight: number): void {
  cam.worldX = Math.max(0, Math.min(mapWidth, cam.worldX));
  cam.worldY = Math.max(0, Math.min(mapHeight, cam.worldY));
  cam.zoom = Math.max(0.55, Math.min(1.85, cam.zoom));
}
