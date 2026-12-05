/**
 * Pure mathematical helpers for Editor Snap-to-Grid & adaptive grid line generation.
 * Kept free of Phaser/DOM imports so editor snapping behavior is unit-testable in Node.
 */

export const EDITOR_GRID_SIZES = [16, 32, 64, 128] as const;
export type EditorGridSize = (typeof EDITOR_GRID_SIZES)[number];
export const DEFAULT_EDITOR_GRID_SIZE: EditorGridSize = 32;

/** Normalizes any requested grid step to the nearest supported preset. */
export function normalizeEditorGridSize(size: number): EditorGridSize {
  if (!Number.isFinite(size)) return DEFAULT_EDITOR_GRID_SIZE;
  let best: EditorGridSize = DEFAULT_EDITOR_GRID_SIZE;
  let bestDist = Infinity;
  for (const preset of EDITOR_GRID_SIZES) {
    const dist = Math.abs(preset - size);
    if (dist < bestDist) {
      bestDist = dist;
      best = preset;
    }
  }
  return best;
}

/** Snaps a single 1D world coordinate to the nearest multiple of `gridSize` (never `-0`). */
export function snapCoordToGrid(value: number, gridSize: number): number {
  const step = Math.max(1, Math.round(gridSize));
  const snapped = Math.round(value / step) * step;
  return snapped === 0 ? 0 : snapped;
}

/** Snaps a 2D world point to the nearest grid intersection. */
export function snapPointToGrid(x: number, y: number, gridSize: number): { x: number; y: number } {
  return {
    x: snapCoordToGrid(x, gridSize),
    y: snapCoordToGrid(y, gridSize),
  };
}

/** Snaps a dimension (`w` or `h`) to clean grid multiples without dropping below `minSize`. */
export function snapDimensionToGrid(size: number, gridSize: number, minSize = 20): number {
  const step = Math.max(1, Math.round(gridSize));
  const snapped = Math.round(size / step) * step;
  if (snapped >= minSize) return snapped;
  return Math.ceil(minSize / step) * step;
}

export interface GridResizeInput {
  pinX: number;
  pinY: number;
  pointerX: number;
  pointerY: number;
  angle: number;
  gridSize: number;
  snapEnabled: boolean;
  minSize?: number;
}

/**
 * Computes `{ x, y, w, h }` for anchored corner resizing.
 * - For axis-aligned objects (`0° / 90° / 180° / 270°`), the dragged corner itself snaps to the world grid
 *   so buildings/walls align flush edge-to-edge with adjacent grid-aligned elements.
 * - For angled objects, local width & height snap cleanly to multiples of `gridSize`.
 */
export function computeGridAlignedResize(input: GridResizeInput): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  const minSize = input.minSize ?? 20;
  const c = Math.cos(input.angle);
  const s = Math.sin(input.angle);

  let targetX = input.pointerX;
  let targetY = input.pointerY;
  const isAxisAligned = Math.abs(Math.sin(2 * input.angle)) < 0.01;

  if (input.snapEnabled && isAxisAligned) {
    const snappedCorner = snapPointToGrid(targetX, targetY, input.gridSize);
    targetX = snappedCorner.x;
    targetY = snappedCorner.y;
  }

  const plx = c * (targetX - input.pinX) + s * (targetY - input.pinY);
  const ply = -s * (targetX - input.pinX) + c * (targetY - input.pinY);

  const rawW = Math.abs(plx);
  const rawH = Math.abs(ply);
  const w =
    input.snapEnabled && !isAxisAligned
      ? snapDimensionToGrid(rawW, input.gridSize, minSize)
      : Math.max(minSize, Math.round(rawW));
  const h =
    input.snapEnabled && !isAxisAligned
      ? snapDimensionToGrid(rawH, input.gridSize, minSize)
      : Math.max(minSize, Math.round(rawH));

  const ncx = (plx >= 0 ? 1 : -1) * (w / 2);
  const ncy = (ply >= 0 ? 1 : -1) * (h / 2);
  const x = Math.round(input.pinX + ncx * c - ncy * s);
  const y = Math.round(input.pinY + ncx * s + ncy * c);

  return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y, w, h };
}

/**
 * Computes a grid-aligned clone position when duplicating an object so the clone sits nearby
 * cleanly on the active grid.
 */
export function computeGridAlignedDuplicatePosition(
  srcX: number,
  srcY: number,
  _srcW: number,
  srcH: number,
  gridSize: number,
  snapEnabled: boolean,
): { x: number; y: number } {
  const rawStepX = snapEnabled ? Math.max(gridSize, 32) : 40;
  const rawStepY = Math.max(40, srcH / 2 + 24);
  if (!snapEnabled) {
    return {
      x: Math.round(srcX + rawStepX),
      y: Math.round(srcY + rawStepY),
    };
  }
  const stepY = Math.max(gridSize, snapCoordToGrid(rawStepY, gridSize));
  return snapPointToGrid(srcX + rawStepX, srcY + stepY, gridSize);
}

export interface GridLineEntry {
  coord: number;
  isMajor: boolean;
  isOrigin: boolean;
}

export interface VisibleGridSpec {
  step: number;
  majorStep: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  vertical: GridLineEntry[];
  horizontal: GridLineEntry[];
}

/**
 * Computes zoom-adaptive grid lines for the current camera viewport.
 * Automatically scales spacing by powers of 2 when zoomed out so lines stay ≥ 14 screen px apart
 * (O(1) line count and clean readability across all zoom levels `0.04..1.8`).
 */
export function computeVisibleGridLines(
  viewX: number,
  viewY: number,
  viewW: number,
  viewH: number,
  zoom: number,
  baseGridSize: number,
): VisibleGridSpec {
  const safeZoom = Math.max(0.02, zoom);
  const safeBase = Math.max(4, Math.round(baseGridSize));
  let multiplier = 1;
  while (safeBase * multiplier * safeZoom < 14 && multiplier < 128) {
    multiplier *= 2;
  }

  const step = safeBase * multiplier;
  const majorStep = step * 4;

  const pad = step;
  const minX = Math.floor((viewX - pad) / step) * step;
  const maxX = Math.ceil((viewX + viewW + pad) / step) * step;
  const minY = Math.floor((viewY - pad) / step) * step;
  const maxY = Math.ceil((viewY + viewH + pad) / step) * step;

  const vertical: GridLineEntry[] = [];
  for (let x = minX; x <= maxX && vertical.length < 240; x += step) {
    const cx = x === 0 ? 0 : x;
    vertical.push({
      coord: cx,
      isOrigin: cx === 0,
      isMajor: cx % majorStep === 0,
    });
  }

  const horizontal: GridLineEntry[] = [];
  for (let y = minY; y <= maxY && horizontal.length < 240; y += step) {
    const cy = y === 0 ? 0 : y;
    horizontal.push({
      coord: cy,
      isOrigin: cy === 0,
      isMajor: cy % majorStep === 0,
    });
  }

  return {
    step,
    majorStep,
    minX,
    maxX,
    minY,
    maxY,
    vertical,
    horizontal,
  };
}
