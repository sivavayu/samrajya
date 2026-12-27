import React, { useEffect, useRef } from 'react';
import type { FogSnapshot, GameSnapshot, MapGrid, TerrainType } from '@samrajya/shared';
import { TILE_H, TILE_W, type CameraState } from '../engine/iso';

interface MinimapProps {
  map: MapGrid;
  snapshot: GameSnapshot;
  fog: FogSnapshot | null;
  camera: CameraState;
  onPanTo: (worldX: number, worldY: number) => void;
  onRightClickMap: (worldX: number, worldY: number) => void;
}

const MINI_TERRAIN: Record<TerrainType, string> = {
  grass: '#647d41',
  fertile: '#486d33',
  forest: '#344f27',
  desert: '#c8a96e',
  sandstone: '#a88050',
  hill: '#848b52',
  mountain: '#5e5850',
  water: '#1d5b72',
  shallow: '#4f8b8d',
};

/**
 * Classic Age of Empires–style 45° isometric diamond minimap:
 * Screen-up/down/left/right matches world camera panning 1-to-1!
 */
export const Minimap: React.FC<MinimapProps> = ({
  map,
  snapshot,
  fog,
  camera,
  onPanTo,
  onRightClickMap,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const w = 188;
  const h = 158;

  const worldToMini = (wx: number, wy: number) => {
    const nx = wx / map.width;
    const ny = wy / map.height;
    const padX = 10;
    const padY = 8;
    const halfW = (w - padX * 2) * 0.5;
    const halfH = (h - padY * 2) * 0.5;
    return {
      x: w * 0.5 + (nx - ny) * halfW,
      y: padY + (nx + ny) * halfH,
    };
  };

  const miniToWorld = (mx: number, my: number) => {
    const padX = 10;
    const padY = 8;
    const halfW = (w - padX * 2) * 0.5;
    const halfH = (h - padY * 2) * 0.5;
    const u = (mx - w * 0.5) / halfW; // nx - ny
    const v = (my - padY) / halfH; // nx + ny
    const nx = Math.max(0, Math.min(1, (u + v) * 0.5));
    const ny = Math.max(0, Math.min(1, (v - u) * 0.5));
    return { wx: nx * map.width, wy: ny * map.height };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0e0b08';
    ctx.fillRect(0, 0, w, h);

    // Subtle brass diamond border backdrop
    const top = worldToMini(0, 0);
    const right = worldToMini(map.width, 0);
    const bot = worldToMini(map.width, map.height);
    const left = worldToMini(0, map.height);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(bot.x, bot.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.fillStyle = '#15110c';
    ctx.fill();
    ctx.clip();

    // Draw isometric terrain pixels + 3-state fog
    const step = map.width > 80 ? 2 : 1;
    const dotW = ((w - 20) / map.width) * step * 1.45;
    const dotH = ((h - 16) / map.height) * step * 1.45;
    for (let y = 0; y < map.height; y += step) {
      for (let x = 0; x < map.width; x += step) {
        const idx = y * map.width + x;
        const f = fog ? fog.cells[idx] : 2;
        if (f === 0) continue;
        const p = worldToMini(x + 0.5, y + 0.5);
        ctx.fillStyle = MINI_TERRAIN[map.tiles[idx].terrain];
        ctx.fillRect(p.x - dotW * 0.5, p.y - dotH * 0.5, dotW, dotH);
        if (f === 1) {
          ctx.fillStyle = 'rgba(10, 8, 6, 0.48)';
          ctx.fillRect(p.x - dotW * 0.5, p.y - dotH * 0.5, dotW, dotH);
        }
      }
    }

    // Gold mines & Relics
    for (const r of snapshot.resources) {
      if (r.kind === 'gold_mine' || r.kind === 'relic') {
        const p = worldToMini(r.x, r.y);
        ctx.fillStyle = r.kind === 'relic' ? '#ffffff' : '#ffd54f';
        ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
      }
    }

    const colorByPlayer = new Map<number, string>();
    for (const p of snapshot.players) colorByPlayer.set(p.id, p.color);

    // Buildings
    for (const b of snapshot.buildings) {
      const p = worldToMini(b.tileX + b.size * 0.5, b.tileY + b.size * 0.5);
      ctx.fillStyle = colorByPlayer.get(b.ownerId) ?? '#fff';
      const sz = Math.max(3, b.size * 1.8);
      ctx.fillRect(p.x - sz * 0.5, p.y - sz * 0.5, sz, sz);
    }

    // Units
    for (const u of snapshot.units) {
      const p = worldToMini(u.x, u.y);
      ctx.fillStyle = colorByPlayer.get(u.ownerId) ?? '#fff';
      ctx.fillRect(p.x - 1.2, p.y - 1.2, 2.5, 2.5);
    }

    // Red attack pings
    for (const fx of snapshot.effects) {
      if (fx.kind === 'ping') {
        const p = worldToMini(fx.x, fx.y);
        ctx.strokeStyle = '#ff4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Accurate Screen-Aligned Camera Viewport Box!
    const camP = worldToMini(camera.worldX, camera.worldY);
    const viewTilesX = camera.viewWidth / (TILE_W * camera.zoom);
    const viewTilesY = camera.viewHeight / (TILE_H * camera.zoom);
    const boxW = (viewTilesX / map.width) * (w - 20);
    const boxH = (viewTilesY / map.height) * (h - 16);
    ctx.strokeStyle = '#fff5cc';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(camP.x - boxW * 0.5, camP.y - boxH * 0.5, boxW, boxH);

    ctx.restore();

    // Antique gold diamond frame outline
    ctx.strokeStyle = 'rgba(230, 184, 76, 0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(bot.x, bot.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
    ctx.stroke();
  }, [map, snapshot, fog, camera.worldX, camera.worldY, camera.zoom, camera.viewWidth, camera.viewHeight]);

  const toWorld = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * w;
    const my = ((e.clientY - rect.top) / rect.height) * h;
    return miniToWorld(mx, my);
  };

  return (
    <canvas
      ref={canvasRef}
      width={w}
      height={h}
      className="minimap-canvas"
      title="Left-click/drag to pan · Right-click to march selected units"
      onMouseDown={(e) => {
        if (e.button === 0) {
          draggingRef.current = true;
          const { wx, wy } = toWorld(e);
          onPanTo(wx, wy);
        }
      }}
      onMouseMove={(e) => {
        if (draggingRef.current) {
          const { wx, wy } = toWorld(e);
          onPanTo(wx, wy);
        }
      }}
      onMouseUp={() => {
        draggingRef.current = false;
      }}
      onMouseLeave={() => {
        draggingRef.current = false;
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const { wx, wy } = toWorld(e);
        onRightClickMap(wx, wy);
      }}
    />
  );
};
