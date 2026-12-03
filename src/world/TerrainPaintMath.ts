/**
 * Pure Phaser-free geometry, world-space coastline noise, and 16 px grid
 * rasterization math for terrain brush painting.
 *
 * Shared between chunk texture baking (`WorldTerrain.compositePaintStrokes`),
 * runtime surface/tire-grip lookups (`WorldTerrain.getPaintedMaterialAt`),
 * and the Editor's stepped live brush preview (`EditorScene`).
 */

export const TERRAIN_PAINT_CELL_WORLD_PX = 16;

export interface PaintPoint2D {
  x: number;
  y: number;
}

export interface PaintCellBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function hash2i(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix | 0, 374761393) +
    Math.imul(iy | 0, 668265263) +
    Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep01(x - ix);
  const fy = smoothstep01(y - iy);
  const a = hash2i(ix, iy, seed);
  const b = hash2i(ix + 1, iy, seed);
  const c = hash2i(ix, iy + 1, seed);
  const d = hash2i(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

function fbm2D(x: number, y: number, seed: number, octaves = 2): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export function pointToSegmentDistSq2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 <= 1e-6) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  const ex = px - (ax + t * dx);
  const ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

export function pointToPolylineDistSq2D(px: number, py: number, pts: readonly PaintPoint2D[]): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) {
    const dx = px - pts[0].x;
    const dy = py - pts[0].y;
    return dx * dx + dy * dy;
  }
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d2 = pointToSegmentDistSq2D(px, py, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    if (d2 < best) best = d2;
  }
  return best;
}

/** Snaps any world coordinate to its owning 16 px grid cell index and world-space center. */
export function snapWorldToPaintCell(wx: number, wy: number): {
  cellX: number;
  cellY: number;
  centerX: number;
  centerY: number;
} {
  const cellX = Math.floor(wx / TERRAIN_PAINT_CELL_WORLD_PX);
  const cellY = Math.floor(wy / TERRAIN_PAINT_CELL_WORLD_PX);
  return {
    cellX,
    cellY,
    centerX: cellX * TERRAIN_PAINT_CELL_WORLD_PX + TERRAIN_PAINT_CELL_WORLD_PX * 0.5,
    centerY: cellY * TERRAIN_PAINT_CELL_WORLD_PX + TERRAIN_PAINT_CELL_WORLD_PX * 0.5,
  };
}

/** Maximum outward coastline noise + dither reach beyond `radius` in world pixels. */
export function computePixelatedEdgeMaxReach(radius: number): number {
  const wiggleAmp = Math.min(44, Math.max(8, radius * 0.22));
  return radius + wiggleAmp + TERRAIN_PAINT_CELL_WORLD_PX * 1.5;
}

/** Computes conservative world-space bounds for a terrain paint stroke including coastline modulation. */
export function computePaintStrokeBounds(
  points: readonly PaintPoint2D[],
  radius: number,
): PaintCellBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = computePixelatedEdgeMaxReach(radius) + TERRAIN_PAINT_CELL_WORLD_PX;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/**
 * Determines whether the `16 × 16` world-pixel cell `(cellX, cellY)` is filled by a
 * brush stroke `(points, radius)`.
 *
 * Combines:
 *  - Solid unbroken core (`dist <= max(8, radius * 0.45)`)
 *  - Natural organic coastline perturbation (`fbm2D` scaled smoothly with radius)
 *  - Subtle 1-cell (`~18 px`) deterministic rim dithering matching sand/water shorelines
 */
export function isPixelatedPaintCellFilled(
  cellX: number,
  cellY: number,
  points: readonly PaintPoint2D[],
  radius: number,
  seed = 1337,
): boolean {
  if (points.length === 0 || radius <= 0) return false;
  const cx = cellX * TERRAIN_PAINT_CELL_WORLD_PX + TERRAIN_PAINT_CELL_WORLD_PX * 0.5;
  const cy = cellY * TERRAIN_PAINT_CELL_WORLD_PX + TERRAIN_PAINT_CELL_WORLD_PX * 0.5;

  const maxReach = computePixelatedEdgeMaxReach(radius);
  const distSq = pointToPolylineDistSq2D(cx, cy, points);
  if (distSq > maxReach * maxReach) return false;

  const dist = Math.sqrt(distSq);
  // Always keep a solid unbroken core even at minimum brush radii
  if (dist <= Math.max(8, radius * 0.45)) return true;

  // Natural noisy coastline perturbation (world-space so chunk boundaries are 100% seamless)
  const wiggleAmp = Math.min(44, Math.max(8, radius * 0.22));
  const coastalNoise = fbm2D(cx * 0.016, cy * 0.016, seed, 2) - 0.5;
  const fineCove = valueNoise2D(cx * 0.052 + 13.7, cy * 0.052 + 5.1, seed + 409) - 0.5;
  const effectiveEdge = radius + coastalNoise * 2 * wiggleAmp * 0.78 + fineCove * 2 * wiggleAmp * 0.22;

  // Subtle ~1-cell dither band around the noisy coastline limit
  const rimHalf = TERRAIN_PAINT_CELL_WORLD_PX * 0.55;
  const signedDist = dist - effectiveEdge;
  if (signedDist <= -rimHalf) return true;
  if (signedDist >= rimHalf) return false;

  const fillProb = 0.5 - signedDist / (rimHalf * 2);
  const ditherThreshold = hash2i(cellX, cellY, seed + 911);
  return ditherThreshold < fillProb;
}

export interface SteppedEdgeSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SteppedCellRect {
  x: number;
  y: number;
}

/**
 * Computes the `16 px` filled cells and outer exposed perimeter segments for a circular
 * brush preview at `(wx, wy)`, allowing the Editor to preview the exact noisy pixelated
 * coastline footprint in real time.
 */
export function buildPixelatedBrushPreview(
  wx: number,
  wy: number,
  radius: number,
  seed = 1337,
): { cells: SteppedCellRect[]; perimeter: SteppedEdgeSegment[] } {
  const maxReach = computePixelatedEdgeMaxReach(radius);
  const minCX = Math.floor((wx - maxReach) / TERRAIN_PAINT_CELL_WORLD_PX);
  const maxCX = Math.floor((wx + maxReach) / TERRAIN_PAINT_CELL_WORLD_PX);
  const minCY = Math.floor((wy - maxReach) / TERRAIN_PAINT_CELL_WORLD_PX);
  const maxCY = Math.floor((wy + maxReach) / TERRAIN_PAINT_CELL_WORLD_PX);

  const wCells = maxCX - minCX + 1;
  const hCells = maxCY - minCY + 1;
  const grid = new Uint8Array(wCells * hCells);
  const pts: PaintPoint2D[] = [{ x: Math.round(wx), y: Math.round(wy) }];
  const cells: SteppedCellRect[] = [];

  for (let gy = 0; gy < hCells; gy++) {
    const cy = minCY + gy;
    const rowOff = gy * wCells;
    for (let gx = 0; gx < wCells; gx++) {
      const cx = minCX + gx;
      if (isPixelatedPaintCellFilled(cx, cy, pts, radius, seed)) {
        grid[rowOff + gx] = 1;
        cells.push({
          x: cx * TERRAIN_PAINT_CELL_WORLD_PX,
          y: cy * TERRAIN_PAINT_CELL_WORLD_PX,
        });
      }
    }
  }

  const perimeter: SteppedEdgeSegment[] = [];
  for (let gy = 0; gy < hCells; gy++) {
    const wyTop = (minCY + gy) * TERRAIN_PAINT_CELL_WORLD_PX;
    const wyBot = wyTop + TERRAIN_PAINT_CELL_WORLD_PX;
    const rowOff = gy * wCells;
    for (let gx = 0; gx < wCells; gx++) {
      if (grid[rowOff + gx] === 0) continue;
      const wxLeft = (minCX + gx) * TERRAIN_PAINT_CELL_WORLD_PX;
      const wxRight = wxLeft + TERRAIN_PAINT_CELL_WORLD_PX;

      if (gy === 0 || grid[rowOff - wCells + gx] === 0) {
        perimeter.push({ x1: wxLeft, y1: wyTop, x2: wxRight, y2: wyTop });
      }
      if (gy === hCells - 1 || grid[rowOff + wCells + gx] === 0) {
        perimeter.push({ x1: wxLeft, y1: wyBot, x2: wxRight, y2: wyBot });
      }
      if (gx === 0 || grid[rowOff + gx - 1] === 0) {
        perimeter.push({ x1: wxLeft, y1: wyTop, x2: wxLeft, y2: wyBot });
      }
      if (gx === wCells - 1 || grid[rowOff + gx + 1] === 0) {
        perimeter.push({ x1: wxRight, y1: wyTop, x2: wxRight, y2: wyBot });
      }
    }
  }

  return { cells, perimeter };
}
