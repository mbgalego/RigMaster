/**
 * Pure painted terrain surface subsystem for RigWorld (`WorldTerrain`).
 *
 * Manages terrain paint materials, stroke simplification, chunk spatial grid,
 * stroke add/erase/clear, JSON serialization + legacy brush migrations, and grip queries.
 * Zero Phaser / DOM dependencies so surface painting & B2 API invariants run in Node tests.
 */

import {
  computePaintStrokeBounds,
  isPixelatedPaintCellFilled,
  pointToPolylineDistSq2D,
  pointToSegmentDistSq2D,
  snapWorldToPaintCell,
  type PaintStrokeBounds,
} from './TerrainPaintMath';

export type TerrainPaintMaterial =
  | 'water_shallow'
  | 'water'
  | 'forest'
  | 'forest_alpine'
  | 'forest_floor'
  | 'grass'
  | 'meadow_lush'
  | 'city_garden'
  | 'farmland'
  | 'dirt'
  | 'sand'
  | 'wet_sand'
  | 'coastal_cliff'
  | 'alpine_rock'
  | 'alpine_summit'
  | 'tundra'
  | 'snow'
  | 'glacier_ice'
  | 'savanna'
  | 'desert_dunes'
  | 'desert_mesa'
  | 'concrete'
  | 'concrete_port'
  | 'asphalt'
  | 'cobble';

export function isWaterPaintMaterial(material: TerrainPaintMaterial): boolean {
  return material === 'water' || material === 'water_shallow';
}

export type TerrainPaintEdgeMode = 'pixelated';

export interface TerrainPaintPoint {
  x: number;
  y: number;
}

export interface TerrainPaintStroke {
  id: string;
  material: TerrainPaintMaterial;
  radius: number;
  edgeMode: TerrainPaintEdgeMode;
  clipWater: boolean;
  points: TerrainPaintPoint[];
}

export interface TerrainPaintStrokeInput {
  material: TerrainPaintMaterial;
  radius: number;
  edgeMode?: TerrainPaintEdgeMode;
  clipWater: boolean;
  points: TerrainPaintPoint[];
  id?: string;
}

export interface TerrainPaintMaterialInfo {
  id: TerrainPaintMaterial;
  label: string;
  shortLabel: string;
  swatch: string;
  minimapColor: string;
  grip: number;
  clearsTrees: boolean;
}

export const TERRAIN_PAINT_CATALOG: readonly TerrainPaintMaterialInfo[] = [
  // Água (alinhada com as 2 profundidades reais do mapa original)
  { id: 'water_shallow', label: 'Água Rasa / Costa', shortLabel: 'Água Rasa', swatch: '#113b4d', minimapColor: '#123a56', grip: 0.45, clearsTrees: true },
  { id: 'water', label: 'Água Profunda / Oceano', shortLabel: 'Água Funda', swatch: '#0b2330', minimapColor: '#0a2338', grip: 0.45, clearsTrees: true },
  // Floresta & vegetação
  { id: 'forest', label: 'Floresta (Árvores)', shortLabel: 'Floresta', swatch: '#224529', minimapColor: '#1b3b23', grip: 0.58, clearsTrees: false },
  { id: 'forest_alpine', label: 'Pinhal Alpino', shortLabel: 'Pinhal', swatch: '#1a3b2c', minimapColor: '#143023', grip: 0.58, clearsTrees: false },
  { id: 'forest_floor', label: 'Chão de Bosque', shortLabel: 'Bosque Limpo', swatch: '#2d4f28', minimapColor: '#22401f', grip: 0.62, clearsTrees: true },
  { id: 'grass', label: 'Relva / Prado', shortLabel: 'Relva', swatch: '#3d662e', minimapColor: '#2a4722', grip: 0.60, clearsTrees: false },
  { id: 'meadow_lush', label: 'Prado Verdejante', shortLabel: 'Prado Vivo', swatch: '#56883c', minimapColor: '#44732d', grip: 0.64, clearsTrees: false },
  { id: 'city_garden', label: 'Relvado de Jardim', shortLabel: 'Relva Jardim', swatch: '#4a8f47', minimapColor: '#3f7d3d', grip: 0.72, clearsTrees: true },
  // Solos, costa & serra
  { id: 'farmland', label: 'Terra Agrícola', shortLabel: 'Agrícola', swatch: '#745836', minimapColor: '#634a2d', grip: 0.64, clearsTrees: true },
  { id: 'dirt', label: 'Terra Batida', shortLabel: 'Terra', swatch: '#8f673f', minimapColor: '#825d38', grip: 0.68, clearsTrees: true },
  { id: 'sand', label: 'Areia Seca / Praia', shortLabel: 'Areia Seca', swatch: '#c9af76', minimapColor: '#b29760', grip: 0.58, clearsTrees: true },
  { id: 'wet_sand', label: 'Areia Húmida / Maré', shortLabel: 'Areia Húm.', swatch: '#9c8152', minimapColor: '#866d43', grip: 0.54, clearsTrees: true },
  { id: 'coastal_cliff', label: 'Falésia / Rocha Costa', shortLabel: 'Falésia', swatch: '#525c66', minimapColor: '#434c55', grip: 0.64, clearsTrees: true },
  { id: 'alpine_rock', label: 'Rocha Alpina', shortLabel: 'Rocha', swatch: '#68737e', minimapColor: '#56626e', grip: 0.64, clearsTrees: true },
  { id: 'alpine_summit', label: 'Granito / Cume', shortLabel: 'Cume', swatch: '#9aa8b6', minimapColor: '#8897a6', grip: 0.62, clearsTrees: true },
  // Biomas Neve & Deserto
  { id: 'tundra', label: 'Tundra / Transição Neve', shortLabel: 'Tundra', swatch: '#7c958d', minimapColor: '#6d877e', grip: 0.56, clearsTrees: false },
  { id: 'snow', label: 'Neve Compacta', shortLabel: 'Neve', swatch: '#dcebf5', minimapColor: '#cfe2ef', grip: 0.50, clearsTrees: false },
  { id: 'glacier_ice', label: 'Gelo Glacial (Escorregadio)', shortLabel: 'Gelo', swatch: '#99d6f2', minimapColor: '#7ec5e8', grip: 0.18, clearsTrees: true },
  { id: 'savanna', label: 'Estepe / Transição Deserto', shortLabel: 'Estepe', swatch: '#a99457', minimapColor: '#938047', grip: 0.62, clearsTrees: false },
  { id: 'desert_dunes', label: 'Dunas de Areia', shortLabel: 'Dunas', swatch: '#d8ae68', minimapColor: '#c99b52', grip: 0.48, clearsTrees: true },
  { id: 'desert_mesa', label: 'Cânion / Arenito Vermelho', shortLabel: 'Cânion', swatch: '#b55e3d', minimapColor: '#9e4f31', grip: 0.66, clearsTrees: true },
  // Pavimentos & zonas portuárias
  { id: 'concrete', label: 'Betão / Parque', shortLabel: 'Betão', swatch: '#7c8591', minimapColor: '#4a5360', grip: 0.98, clearsTrees: true },
  { id: 'concrete_port', label: 'Cais / Betão Portuário', shortLabel: 'Cais Porto', swatch: '#56606d', minimapColor: '#444d59', grip: 0.98, clearsTrees: true },
  { id: 'asphalt', label: 'Alcatrão', shortLabel: 'Alcatrão', swatch: '#3d4550', minimapColor: '#363d47', grip: 1.0, clearsTrees: true },
  { id: 'cobble', label: 'Calçada', shortLabel: 'Calçada', swatch: '#6d737d', minimapColor: '#5c616b', grip: 0.92, clearsTrees: true },
] as const;

export const TERRAIN_PAINT_MAP: Record<TerrainPaintMaterial, TerrainPaintMaterialInfo> =
  TERRAIN_PAINT_CATALOG.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<TerrainPaintMaterial, TerrainPaintMaterialInfo>);

export const VALID_PAINT_MATERIALS = new Set<string>(TERRAIN_PAINT_CATALOG.map((m) => m.id));

export type ProceduralTreeStyle = 'deciduous' | 'alpine_pine' | 'snow_pine' | 'palm';

export interface PaintedScatterRule {
  allowsTrees: boolean;
  treeChance: number;
  rockCactusChance: number;
  treeStyle: ProceduralTreeStyle;
}

/**
 * Returns deterministic procedural tree & scatter probabilities for painted terrain brushes.
 * Used both on the continent and on player-created islands over water.
 */
export function getPaintedScatterRule(
  material: TerrainPaintMaterial,
  randSelector: number,
): PaintedScatterRule {
  if (TERRAIN_PAINT_MAP[material].clearsTrees) {
    return { allowsTrees: false, treeChance: 0, rockCactusChance: 0, treeStyle: 'deciduous' };
  }
  switch (material) {
    case 'forest':
      return { allowsTrees: true, treeChance: 0.48, rockCactusChance: 0, treeStyle: 'deciduous' };
    case 'forest_alpine':
      return { allowsTrees: true, treeChance: 0.44, rockCactusChance: 0, treeStyle: 'alpine_pine' };
    case 'tundra':
      return {
        allowsTrees: true,
        treeChance: 0.28,
        rockCactusChance: 0,
        treeStyle: randSelector > 0.35 ? 'snow_pine' : 'alpine_pine',
      };
    case 'snow':
      return { allowsTrees: true, treeChance: 0.22, rockCactusChance: 0, treeStyle: 'snow_pine' };
    case 'savanna':
      return {
        allowsTrees: true,
        treeChance: 0.04,
        rockCactusChance: randSelector < 0.55 ? 0.065 : 0,
        treeStyle: 'deciduous',
      };
    case 'meadow_lush':
      return { allowsTrees: true, treeChance: 0.03, rockCactusChance: 0, treeStyle: 'deciduous' };
    case 'grass':
    default:
      return { allowsTrees: true, treeChance: 0.03, rockCactusChance: 0, treeStyle: 'deciduous' };
  }
}

function clampRadius(radius: number): number {
  return Math.max(16, Math.min(480, Math.round(radius)));
}

/** Ramer–Douglas–Peucker polyline simplification keeping terrain paint JSON compact. */
export function simplifyPaintPoints(
  points: TerrainPaintPoint[],
  epsilon: number,
): TerrainPaintPoint[] {
  if (points.length <= 2) {
    return points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  }
  const epsSq = epsilon * epsilon;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const a = points[start];
    const b = points[end];
    let maxD2 = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d2 = pointToSegmentDistSq2D(points[i].x, points[i].y, a.x, a.y, b.x, b.y);
      if (d2 > maxD2) {
        maxD2 = d2;
        maxIdx = i;
      }
    }
    if (maxD2 > epsSq && maxIdx > start) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: TerrainPaintPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push({ x: Math.round(points[i].x), y: Math.round(points[i].y) });
  }
  return out;
}

export class WorldPaintedSurface {
  private readonly chunkSize: number;
  private paintStrokes: TerrainPaintStroke[] = [];
  private paintGrid = new Map<string, TerrainPaintStroke[]>();
  private nextPaintId = 1;

  constructor(chunkSize = 1024) {
    this.chunkSize = chunkSize;
  }

  public strokeBounds(s: TerrainPaintStroke): PaintStrokeBounds {
    return computePaintStrokeBounds(s.points, s.radius);
  }

  private indexStroke(s: TerrainPaintStroke): void {
    if (s.points.length === 0) return;
    const b = this.strokeBounds(s);
    const c0x = Math.floor(b.minX / this.chunkSize);
    const c1x = Math.floor(b.maxX / this.chunkSize);
    const c0y = Math.floor(b.minY / this.chunkSize);
    const c1y = Math.floor(b.maxY / this.chunkSize);
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const key = `${cx}_${cy}`;
        let list = this.paintGrid.get(key);
        if (!list) {
          list = [];
          this.paintGrid.set(key, list);
        }
        list.push(s);
      }
    }
  }

  private rebuildPaintGrid(): void {
    this.paintGrid.clear();
    for (const s of this.paintStrokes) {
      this.indexStroke(s);
    }
  }

  public getPaintStrokes(): readonly TerrainPaintStroke[] {
    return this.paintStrokes;
  }

  public getPaintStrokeCount(): number {
    return this.paintStrokes.length;
  }

  public getChunkStrokes(cx: number, cy: number): readonly TerrainPaintStroke[] | undefined {
    return this.paintGrid.get(`${cx}_${cy}`);
  }

  /** Appends a new simplified freeform terrain paint stroke and returns it with its dirty bounds. */
  public addPaintStroke(
    input: TerrainPaintStrokeInput,
  ): { stroke: TerrainPaintStroke; bounds: PaintStrokeBounds } | null {
    if (!VALID_PAINT_MATERIALS.has(input.material) || !input.points || input.points.length === 0) {
      return null;
    }
    const radius = clampRadius(input.radius);
    const simplified = simplifyPaintPoints(input.points, Math.max(4, radius * 0.08));
    if (simplified.length === 0) return null;

    const stroke: TerrainPaintStroke = {
      id: input.id || `tp_${this.nextPaintId++}`,
      material: input.material,
      radius,
      edgeMode: input.edgeMode ?? 'pixelated',
      clipWater: input.clipWater !== false,
      points: simplified,
    };
    this.paintStrokes.push(stroke);
    this.indexStroke(stroke);
    return { stroke, bounds: this.strokeBounds(stroke) };
  }

  /** Erases painted terrain along an eraser path and returns affected dirty bounds if modified. */
  public erasePaintAt(
    eraserPoints: TerrainPaintPoint[],
    eraseRadius: number,
  ): { changed: boolean; dirtyBounds?: PaintStrokeBounds } {
    if (this.paintStrokes.length === 0 || eraserPoints.length === 0) {
      return { changed: false };
    }
    const eRadius = clampRadius(eraseRadius);
    let eMinX = Infinity;
    let eMinY = Infinity;
    let eMaxX = -Infinity;
    let eMaxY = -Infinity;
    for (const p of eraserPoints) {
      if (p.x < eMinX) eMinX = p.x;
      if (p.y < eMinY) eMinY = p.y;
      if (p.x > eMaxX) eMaxX = p.x;
      if (p.y > eMaxY) eMaxY = p.y;
    }

    let changed = false;
    let dirtyMinX = Infinity;
    let dirtyMinY = Infinity;
    let dirtyMaxX = -Infinity;
    let dirtyMaxY = -Infinity;
    const expandDirty = (b: PaintStrokeBounds) => {
      if (b.minX < dirtyMinX) dirtyMinX = b.minX;
      if (b.minY < dirtyMinY) dirtyMinY = b.minY;
      if (b.maxX > dirtyMaxX) dirtyMaxX = b.maxX;
      if (b.maxY > dirtyMaxY) dirtyMaxY = b.maxY;
    };

    const nextList: TerrainPaintStroke[] = [];
    for (const s of this.paintStrokes) {
      const b = this.strokeBounds(s);
      if (
        b.maxX < eMinX - eRadius ||
        b.minX > eMaxX + eRadius ||
        b.maxY < eMinY - eRadius ||
        b.minY > eMaxY + eRadius
      ) {
        nextList.push(s);
        continue;
      }

      const cutDist = eRadius + s.radius * 0.42;
      const cutDistSq = cutDist * cutDist;

      if (s.points.length === 1) {
        const pt = s.points[0];
        if (pointToPolylineDistSq2D(pt.x, pt.y, eraserPoints) <= cutDistSq) {
          changed = true;
          expandDirty(b);
          continue;
        }
        nextList.push(s);
        continue;
      }

      const step = Math.max(12, Math.min(s.radius, eRadius) * 0.45);
      const dense: TerrainPaintPoint[] = [];
      for (let i = 0; i < s.points.length - 1; i++) {
        const a = s.points[i];
        const bPt = s.points[i + 1];
        const segLen = Math.hypot(bPt.x - a.x, bPt.y - a.y);
        const n = Math.max(1, Math.ceil(segLen / step));
        for (let k = 0; k < n; k++) {
          const t = k / n;
          dense.push({ x: a.x + (bPt.x - a.x) * t, y: a.y + (bPt.y - a.y) * t });
        }
      }
      dense.push(s.points[s.points.length - 1]);

      let hitAny = false;
      const runs: TerrainPaintPoint[][] = [];
      let current: TerrainPaintPoint[] = [];
      for (const pt of dense) {
        const erased = pointToPolylineDistSq2D(pt.x, pt.y, eraserPoints) <= cutDistSq;
        if (erased) {
          hitAny = true;
          if (current.length > 0) {
            runs.push(current);
            current = [];
          }
        } else {
          current.push(pt);
        }
      }
      if (current.length > 0) runs.push(current);

      if (!hitAny) {
        nextList.push(s);
        continue;
      }

      changed = true;
      expandDirty(b);
      for (let rIdx = 0; rIdx < runs.length; rIdx++) {
        const run = runs[rIdx];
        if (run.length === 0) continue;
        const simplified = simplifyPaintPoints(run, Math.max(4, s.radius * 0.08));
        nextList.push({
          ...s,
          id: rIdx === 0 ? s.id : `tp_${this.nextPaintId++}`,
          points: simplified,
        });
      }
    }

    if (!changed) return { changed: false };
    this.paintStrokes = nextList;
    this.rebuildPaintGrid();
    return Number.isFinite(dirtyMinX)
      ? { changed: true, dirtyBounds: { minX: dirtyMinX, minY: dirtyMinY, maxX: dirtyMaxX, maxY: dirtyMaxY } }
      : { changed: true };
  }

  public clearAllPaintStrokes(): { changed: boolean; dirtyBounds?: PaintStrokeBounds } {
    if (this.paintStrokes.length === 0) return { changed: false };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of this.paintStrokes) {
      const b = this.strokeBounds(s);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    this.paintStrokes = [];
    this.paintGrid.clear();
    return Number.isFinite(minX)
      ? { changed: true, dirtyBounds: { minX, minY, maxX, maxY } }
      : { changed: true };
  }

  public clear(): void {
    this.paintStrokes = [];
    this.paintGrid.clear();
  }

  public toPaintJSON(): TerrainPaintStroke[] {
    return this.paintStrokes.map((s) => ({
      id: s.id,
      material: s.material,
      radius: s.radius,
      edgeMode: 'pixelated',
      clipWater: s.clipWater,
      points: s.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
    }));
  }

  public fromPaintJSON(raw: unknown): void {
    this.paintStrokes = [];
    this.paintGrid.clear();
    let maxNum = 0;
    let migratedFlowerGardenCount = 0;
    let migratedWaterDeepCount = 0;
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;
        const isLegacyFlowerGarden = r.material === 'flower_garden';
        const isLegacyWaterDeep = r.material === 'water_deep';
        if (isLegacyFlowerGarden) migratedFlowerGardenCount += 1;
        if (isLegacyWaterDeep) migratedWaterDeepCount += 1;
        const rawMaterial = isLegacyFlowerGarden
          ? 'city_garden'
          : isLegacyWaterDeep
            ? 'water'
            : r.material;
        if (typeof rawMaterial !== 'string' || !VALID_PAINT_MATERIALS.has(rawMaterial)) continue;
        if (!Array.isArray(r.points) || r.points.length === 0) continue;
        const pts: TerrainPaintPoint[] = [];
        for (const p of r.points) {
          const pt = p as { x?: unknown; y?: unknown } | null;
          if (pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y))) {
            pts.push({ x: Math.round(Number(pt.x)), y: Math.round(Number(pt.y)) });
          }
        }
        if (pts.length === 0) continue;
        const id = typeof r.id === 'string' && r.id.length > 0 ? r.id : `tp_${++maxNum}`;
        const m = /^tp_(\d+)$/.exec(id);
        if (m) maxNum = Math.max(maxNum, Number(m[1]));
        // All legacy strokes automatically convert to unified 16 px pixelated coastline edges
        const stroke: TerrainPaintStroke = {
          id,
          material: rawMaterial as TerrainPaintMaterial,
          radius: clampRadius(Number(r.radius) || 80),
          edgeMode: 'pixelated',
          clipWater: r.clipWater !== false,
          points: pts,
        };
        this.paintStrokes.push(stroke);
      }
    }
    if (migratedFlowerGardenCount > 0) {
      console.warn(
        `[WorldTerrain] Migrated ${migratedFlowerGardenCount} legacy "flower_garden" paint stroke(s) to "city_garden".`,
      );
    }
    if (migratedWaterDeepCount > 0) {
      console.warn(
        `[WorldTerrain] Migrated ${migratedWaterDeepCount} legacy "water_deep" paint stroke(s) to "water".`,
      );
    }
    this.nextPaintId = Math.max(this.nextPaintId, maxNum + 1);
    this.rebuildPaintGrid();
  }

  public getPaintedMaterialAt(
    x: number,
    y: number,
    isWaterFn: (wx: number, wy: number) => boolean,
  ): TerrainPaintMaterial | null {
    if (this.paintStrokes.length === 0) return null;
    const key = `${Math.floor(x / this.chunkSize)}_${Math.floor(y / this.chunkSize)}`;
    const list = this.paintGrid.get(key);
    if (!list || list.length === 0) return null;

    const { cellX, cellY, centerX, centerY } = snapWorldToPaintCell(x, y);
    let effectiveWater: boolean | null = null;
    let result: TerrainPaintMaterial | null = null;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!isPixelatedPaintCellFilled(cellX, cellY, s.points, s.radius)) continue;
      const isWaterBrush = isWaterPaintMaterial(s.material);
      if (s.clipWater && !isWaterBrush) {
        if (effectiveWater === null) effectiveWater = isWaterFn(centerX, centerY);
        if (effectiveWater) continue;
      }
      result = s.material;
      effectiveWater = isWaterBrush;
    }
    return result;
  }

  public paintedGripAt(
    x: number,
    y: number,
    isWaterFn: (wx: number, wy: number) => boolean,
  ): number {
    const mat = this.getPaintedMaterialAt(x, y, isWaterFn);
    return mat ? TERRAIN_PAINT_MAP[mat].grip : 0;
  }
}
