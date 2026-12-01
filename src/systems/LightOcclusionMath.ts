/**
 * Pure, Phaser-free 2D Raycast Light Occlusion & Shadow Volume Math Engine.
 *
 * Covers every solid object in the world (buildings, houses, walls, containers, silos,
 * rocks, log piles, trees, lamp posts, traffic lights, gas pumps, wind turbines,
 * static trucks, AI traffic vehicles, loose trailers, parked fleet trucks, and
 * procedural forest tree trunks).
 */

export type ShadowQualityMode = 'full' | 'headlights' | 'off';
export type OccluderCategory = 'structure' | 'prop' | 'pole' | 'tree' | 'vehicle';

export interface Vec2 {
  x: number;
  y: number;
}

export interface OccluderSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Outward unit normal in screen-space (Y-down). */
  nx: number;
  ny: number;
}

export interface OccluderPolygon {
  id: string;
  category: OccluderCategory;
  /** True for tall structures (buildings, silos, containers, dock walls) whose roof sits above headlight height. */
  occludeRoof: boolean;
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  vertices: Vec2[];
  segments: OccluderSegment[];
}

export interface ShadowPolygon {
  /** Convex polygon vertices (3..6 points) clipped to the headlight cone, strictly behind the occluder. */
  points: Vec2[];
  /** Shortest distance from light origin to the casting back-edge. */
  nearDist: number;
  /** Category of the casting occluder (allows tuning shadow opacity for poles/trees vs buildings). */
  category: OccluderCategory;
}

export interface SpatialOccluderGrid {
  cellSize: number;
  cells: Map<string, OccluderPolygon[]>;
  all: OccluderPolygon[];
}

export interface MinimalWorldObject {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  variant?: string;
}

const EPS = 1e-4;
const TWO_PI = Math.PI * 2;

export function normalizeAngle(a: number): number {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
}

/**
 * Determines whether a static world object blocks 2D light rays.
 * Includes every solid structure, prop, tree, and pole while excluding open/see-through
 * wire/iron fences, low bollards/guardrails, and pass-through road archways.
 */
export function isOccludingWorldObject(obj: { type: string; variant?: string }): boolean {
  switch (obj.type) {
    case 'building':
      return obj.variant !== 'archway';
    case 'wall':
      return obj.variant !== 'iron_fence' && obj.variant !== 'chain_fence';
    case 'jersey_barrier':
      return obj.variant !== 'bollards' && obj.variant !== 'guardrail';
    case 'dock_wall':
    case 'container_stack':
    case 'silo':
    case 'rock_outcrop':
    case 'log_pile':
    case 'static_truck':
    case 'pine_tree':
    case 'garden_tree':
    case 'garden_fountain':
    case 'ferry_pedestrian_boarding':
    case 'gas_pump':
    case 'air_water':
    case 'price_sign':
    case 'wind_turbine':
    case 'lamp':
    case 'traffic_light':
      return true;
    default:
      return false;
  }
}

function buildPolygonFromVertices(
  id: string,
  category: OccluderCategory,
  occludeRoof: boolean,
  cx: number,
  cy: number,
  vertices: Vec2[],
): OccluderPolygon {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const segments: OccluderSegment[] = [];
  const n = vertices.length;

  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    if (a.x < minX) minX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.x > maxX) maxX = a.x;
    if (a.y > maxY) maxY = a.y;

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Clockwise winding in Y-down screen space => outward normal is (+dy, -dx) / len
    segments.push({
      ax: a.x,
      ay: a.y,
      bx: b.x,
      by: b.y,
      nx: dy / len,
      ny: -dx / len,
    });
  }

  return { id, category, occludeRoof, cx, cy, minX, minY, maxX, maxY, vertices, segments };
}

/**
 * Extracts a clockwise (Y-down) 4-vertex oriented bounding box occluder with outward edge normals.
 */
export function extractObbPolygon(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  angle: number,
  insetPx = 0,
  category: OccluderCategory = 'structure',
  occludeRoof = false,
): OccluderPolygon {
  const hw = Math.max(2, w * 0.5 - insetPx);
  const hh = Math.max(2, h * 0.5 - insetPx);
  const c = Math.cos(angle);
  const s = Math.sin(angle);

  const vertices: Vec2[] = [
    { x: x + (-hw) * c - (-hh) * s, y: y + (-hw) * s + (-hh) * c },
    { x: x + hw * c - (-hh) * s, y: y + hw * s + (-hh) * c },
    { x: x + hw * c - hh * s, y: y + hw * s + hh * c },
    { x: x + (-hw) * c - hh * s, y: y + (-hw) * s + hh * c },
  ];
  return buildPolygonFromVertices(id, category, occludeRoof, x, y, vertices);
}

/**
 * Extracts a clockwise (Y-down) regular N-gon occluder (silos, rocks, tree trunks, poles, masts).
 */
export function extractRegularPolygon(
  id: string,
  x: number,
  y: number,
  radius: number,
  sides = 8,
  angleOffset = 0,
  category: OccluderCategory = 'structure',
  occludeRoof = false,
): OccluderPolygon {
  const r = Math.max(2.5, radius);
  const count = Math.max(4, sides);
  const vertices: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    const t = angleOffset + (i / count) * TWO_PI;
    vertices.push({
      x: x + Math.cos(t) * r,
      y: y + Math.sin(t) * r,
    });
  }
  return buildPolygonFromVertices(id, category, occludeRoof, x, y, vertices);
}

/**
 * Converts any occluding static world object into an accurately sized OccluderPolygon.
 */
export function extractWorldObjectOccluder(obj: MinimalWorldObject): OccluderPolygon | null {
  if (!isOccludingWorldObject(obj)) return null;

  switch (obj.type) {
    case 'silo': {
      const radius = Math.min(obj.w, obj.h) * 0.46;
      return extractRegularPolygon(obj.id, obj.x, obj.y, radius, 8, obj.angle, 'structure', true);
    }
    case 'rock_outcrop': {
      const radius = Math.min(obj.w, obj.h) * 0.4;
      return extractRegularPolygon(obj.id, obj.x, obj.y, radius, 6, obj.angle, 'structure', false);
    }
    case 'pine_tree': {
      // Dense lower conifer trunk + foliage core
      const radius = Math.max(9, Math.min(obj.w, obj.h) * 0.24);
      return extractRegularPolygon(obj.id, obj.x, obj.y, radius, 6, obj.angle, 'tree', false);
    }
    case 'garden_tree': {
      // Ornamental park tree trunk (overhead canopy stays above headlights)
      const radius = Math.max(8, Math.min(obj.w, obj.h) * 0.14);
      return extractRegularPolygon(obj.id, obj.x, obj.y, radius, 6, obj.angle, 'tree', false);
    }
    case 'garden_fountain': {
      const radius = Math.min(obj.w, obj.h) * 0.46;
      return extractRegularPolygon(obj.id, obj.x, obj.y, radius, 8, obj.angle, 'structure', false);
    }
    case 'wind_turbine': {
      const radius = Math.max(10, Math.min(obj.w, obj.h) * 0.14);
      return extractRegularPolygon(obj.id, obj.x, obj.y, radius, 8, obj.angle, 'structure', true);
    }
    case 'lamp':
    case 'traffic_light': {
      // Cylindrical steel pole base (casts slender shadows under headlights)
      return extractRegularPolygon(obj.id, obj.x, obj.y, 4.5, 6, obj.angle, 'pole', false);
    }
    case 'gas_pump':
    case 'air_water':
    case 'price_sign': {
      return extractObbPolygon(obj.id, obj.x, obj.y, obj.w, obj.h, obj.angle, 0.5, 'prop', false);
    }
    case 'static_truck': {
      return extractObbPolygon(obj.id, obj.x, obj.y, obj.w, obj.h, obj.angle, 1, 'vehicle', false);
    }
    default: {
      const isTallRoof =
        obj.type === 'building' ||
        obj.type === 'container_stack' ||
        obj.type === 'dock_wall' ||
        obj.type === 'ferry_pedestrian_boarding';
      const inset = obj.type === 'building' || obj.type === 'container_stack' ? 0.5 : 0;
      return extractObbPolygon(obj.id, obj.x, obj.y, obj.w, obj.h, obj.angle, inset, 'structure', isTallRoof);
    }
  }
}

/**
 * Spatial uniform-grid index for fast AABB occluder lookups.
 */
export function buildSpatialOccluderGrid(
  polys: OccluderPolygon[],
  cellSize = 320,
): SpatialOccluderGrid {
  const cells = new Map<string, OccluderPolygon[]>();
  const inv = 1 / cellSize;

  for (let i = 0; i < polys.length; i++) {
    const p = polys[i];
    const x0 = Math.floor(p.minX * inv);
    const y0 = Math.floor(p.minY * inv);
    const x1 = Math.floor(p.maxX * inv);
    const y1 = Math.floor(p.maxY * inv);

    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const key = `${cx},${cy}`;
        let list = cells.get(key);
        if (!list) {
          list = [];
          cells.set(key, list);
        }
        list.push(p);
      }
    }
  }

  return { cellSize, cells, all: polys };
}

/**
 * Queries all unique OccluderPolygons overlapping the given world-space AABB.
 */
export function querySpatialOccluderGrid(
  grid: SpatialOccluderGrid,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): OccluderPolygon[] {
  const inv = 1 / grid.cellSize;
  const x0 = Math.floor(minX * inv);
  const y0 = Math.floor(minY * inv);
  const x1 = Math.floor(maxX * inv);
  const y1 = Math.floor(maxY * inv);

  const seen = new Set<string>();
  const out: OccluderPolygon[] = [];

  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const list = grid.cells.get(`${cx},${cy}`);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (seen.has(p.id)) continue;
        if (p.maxX < minX || p.minX > maxX || p.maxY < minY || p.minY > maxY) continue;
        seen.add(p.id);
        out.push(p);
      }
    }
  }
  return out;
}

/**
 * Returns true if point (px, py) lies strictly inside (or within margin of) a convex polygon.
 */
export function pointInConvexPolygon(px: number, py: number, poly: OccluderPolygon, margin = 0): boolean {
  if (px < poly.minX - margin || px > poly.maxX + margin || py < poly.minY - margin || py > poly.maxY + margin) {
    return false;
  }
  for (let i = 0; i < poly.segments.length; i++) {
    const seg = poly.segments[i];
    const dist = (px - seg.ax) * seg.nx + (py - seg.ay) * seg.ny;
    if (dist > margin) return false;
  }
  return true;
}

/**
 * Exact ray-segment intersection.
 * Ray origin (ox, oy), unit direction (dx, dy), maximum ray length maxDist.
 * Returns hit distance t in [0, maxDist), or maxDist if no hit.
 */
export function raySegmentIntersection(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  seg: OccluderSegment,
): number {
  const vx = seg.bx - seg.ax;
  const vy = seg.by - seg.ay;
  const denom = dx * vy - dy * vx;
  if (Math.abs(denom) < 1e-9) return maxDist;

  const wx = seg.ax - ox;
  const wy = seg.ay - oy;
  const t = (wx * vy - wy * vx) / denom;
  if (t < 0 || t >= maxDist) return maxDist;

  const u = (wx * dy - wy * dx) / denom;
  if (u < -1e-6 || u > 1 + 1e-6) return maxDist;

  return t;
}

function pushSegmentCircleAngles(
  ox: number,
  oy: number,
  radius: number,
  seg: OccluderSegment,
  pushAngle: (ang: number) => void,
): void {
  const dx = seg.bx - seg.ax;
  const dy = seg.by - seg.ay;
  const fx = seg.ax - ox;
  const fy = seg.ay - oy;
  const a = dx * dx + dy * dy;
  if (a < 1e-6) return;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return;
  const sqrtD = Math.sqrt(disc);
  const u1 = (-b - sqrtD) / (2 * a);
  const u2 = (-b + sqrtD) / (2 * a);
  if (u1 > 0 && u1 < 1) {
    const ix = seg.ax + u1 * dx;
    const iy = seg.ay + u1 * dy;
    const ang = Math.atan2(iy - oy, ix - ox);
    pushAngle(ang - EPS);
    pushAngle(ang + EPS);
  }
  if (u2 > 0 && u2 < 1 && Math.abs(u2 - u1) > 1e-5) {
    const ix = seg.ax + u2 * dx;
    const iy = seg.ay + u2 * dy;
    const ang = Math.atan2(iy - oy, ix - ox);
    pushAngle(ang - EPS);
    pushAngle(ang + EPS);
  }
}

export interface RadialVisibilityOptions {
  /** Number of uniform perimeter samples around 360° (default 48). */
  baseSamples?: number;
  /** Optional emitter object ID to exclude (prevents a streetlamp from self-occluding on its own pole). */
  ignoreId?: string;
  /** Skip low prop occluders (`category === 'prop'`) within this distance (for overhead gas canopies over pumps). */
  excludeLowPropsWithinPx?: number;
  /** Skip thin poles (`category === 'pole'`) within this distance (prevents grazing self-shadowing near luminaire arm). */
  excludePolesWithinPx?: number;
}

/**
 * Computes a 360° 2D raycast visibility polygon around (ox, oy) clipped to `radius`.
 * Returns `null` if NO occluder actually blocks any ray inside `radius` (preserving
 * the ultra-fast 1-sprite `WorldLightPools` fast path).
 */
export function computeRadialVisibilityPolygon(
  ox: number,
  oy: number,
  radius: number,
  candidates: OccluderPolygon[],
  optionsOrSamples: number | RadialVisibilityOptions = 48,
): Vec2[] | null {
  if (candidates.length === 0 || radius <= 1) return null;

  const opts: RadialVisibilityOptions =
    typeof optionsOrSamples === 'number' ? { baseSamples: optionsOrSamples } : optionsOrSamples;
  const baseSamples = opts.baseSamples ?? 48;
  const ignoreId = opts.ignoreId;
  const lowPropSq = opts.excludeLowPropsWithinPx ? opts.excludeLowPropsWithinPx * opts.excludeLowPropsWithinPx : 0;
  const poleSq = opts.excludePolesWithinPx ? opts.excludePolesWithinPx * opts.excludePolesWithinPx : 0;

  const minX = ox - radius;
  const maxX = ox + radius;
  const minY = oy - radius;
  const maxY = oy + radius;

  const active: OccluderPolygon[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i];
    if (ignoreId && p.id === ignoreId) continue;
    if (p.maxX < minX || p.minX > maxX || p.maxY < minY || p.minY > maxY) continue;
    if (lowPropSq > 0 && p.category === 'prop') {
      const dx = p.cx - ox;
      const dy = p.cy - oy;
      if (dx * dx + dy * dy <= lowPropSq) continue;
    }
    if (poleSq > 0 && p.category === 'pole') {
      const dx = p.cx - ox;
      const dy = p.cy - oy;
      if (dx * dx + dy * dy <= poleSq) continue;
    }
    if (pointInConvexPolygon(ox, oy, p, -0.5)) continue;
    active.push(p);
  }
  if (active.length === 0) return null;

  const angles: number[] = [];
  const step = TWO_PI / baseSamples;
  for (let i = 0; i < baseSamples; i++) {
    angles.push(-Math.PI + i * step);
  }

  const maxVertDistSq = (radius * 1.02) * (radius * 1.02);
  const pushNorm = (ang: number) => angles.push(normalizeAngle(ang));

  for (let i = 0; i < active.length; i++) {
    const p = active[i];
    for (let v = 0; v < p.vertices.length; v++) {
      const vt = p.vertices[v];
      const vx = vt.x - ox;
      const vy = vt.y - oy;
      if (vx * vx + vy * vy <= maxVertDistSq) {
        const ang = Math.atan2(vy, vx);
        pushNorm(ang - EPS);
        pushNorm(ang);
        pushNorm(ang + EPS);
      }
    }
    for (let s = 0; s < p.segments.length; s++) {
      pushSegmentCircleAngles(ox, oy, radius, p.segments[s], pushNorm);
    }
  }

  angles.sort((a, b) => a - b);

  const hits: Vec2[] = [];
  let anyBlocked = false;
  let lastAng = -999;

  for (let i = 0; i < angles.length; i++) {
    const ang = angles[i];
    if (ang - lastAng < 1e-6) continue;
    lastAng = ang;

    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let bestT = radius;

    for (let pIdx = 0; pIdx < active.length; pIdx++) {
      const segs = active[pIdx].segments;
      for (let s = 0; s < segs.length; s++) {
        const t = raySegmentIntersection(ox, oy, dx, dy, bestT, segs[s]);
        if (t < bestT) bestT = t;
      }
    }

    if (bestT < radius - 0.5) anyBlocked = true;
    hits.push({ x: ox + dx * bestT, y: oy + dy * bestT });
  }

  return anyBlocked ? hits : null;
}

export interface ConeVisibilityResult {
  /** Fan vertices starting with light origin: [origin, hit0, hit1, ..., hitN]. */
  points: Vec2[];
  /** True if at least one ray inside the cone struck an occluder before `radius`. */
  hasOcclusion: boolean;
  /** Number of rays cast. */
  rayCount: number;
}

/**
 * Computes an exact 2D raycast visibility fan restricted to a directional headlight cone.
 */
export function computeConeVisibilityPolygon(
  ox: number,
  oy: number,
  dirAngle: number,
  halfAngleRad: number,
  radius: number,
  candidates: OccluderPolygon[],
  arcSteps = 18,
): ConeVisibilityResult {
  const half = Math.max(0.05, Math.min(Math.PI * 0.95, halfAngleRad));
  const minX = ox - radius;
  const maxX = ox + radius;
  const minY = oy - radius;
  const maxY = oy + radius;

  const active: OccluderPolygon[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const p = candidates[i];
    if (p.maxX < minX || p.minX > maxX || p.maxY < minY || p.minY > maxY) continue;
    if (pointInConvexPolygon(ox, oy, p, -0.5)) continue;
    active.push(p);
  }

  const relAngles: number[] = [];
  for (let i = 0; i <= arcSteps; i++) {
    relAngles.push(-half + (i / arcSteps) * (half * 2));
  }

  const maxVertDistSq = (radius * 1.02) * (radius * 1.02);
  const pushRelFromWorld = (worldAng: number) => {
    const rel = normalizeAngle(worldAng - dirAngle);
    if (rel > -half && rel < half) {
      relAngles.push(rel);
    }
  };

  for (let i = 0; i < active.length; i++) {
    const p = active[i];
    for (let v = 0; v < p.vertices.length; v++) {
      const vt = p.vertices[v];
      const vx = vt.x - ox;
      const vy = vt.y - oy;
      if (vx * vx + vy * vy <= maxVertDistSq) {
        const rel = normalizeAngle(Math.atan2(vy, vx) - dirAngle);
        if (Math.abs(rel) <= half) {
          if (rel - EPS > -half) relAngles.push(rel - EPS);
          relAngles.push(rel);
          if (rel + EPS < half) relAngles.push(rel + EPS);
        }
      }
    }
    for (let s = 0; s < p.segments.length; s++) {
      pushSegmentCircleAngles(ox, oy, radius, p.segments[s], pushRelFromWorld);
    }
  }

  relAngles.sort((a, b) => a - b);

  const points: Vec2[] = [{ x: ox, y: oy }];
  let hasOcclusion = false;
  let lastRel = -999;
  let rayCount = 0;

  for (let i = 0; i < relAngles.length; i++) {
    const rel = relAngles[i];
    if (rel - lastRel < 1e-6) continue;
    lastRel = rel;
    rayCount++;

    const worldAng = dirAngle + rel;
    const dx = Math.cos(worldAng);
    const dy = Math.sin(worldAng);
    let bestT = radius;

    for (let pIdx = 0; pIdx < active.length; pIdx++) {
      const segs = active[pIdx].segments;
      for (let s = 0; s < segs.length; s++) {
        const t = raySegmentIntersection(ox, oy, dx, dy, bestT, segs[s]);
        if (t < bestT) bestT = t;
      }
    }

    if (bestT < radius - 0.5) hasOcclusion = true;
    points.push({ x: ox + dx * bestT, y: oy + dy * bestT });
  }

  return { points, hasOcclusion, rayCount };
}

function clipPolygonHalfPlane(
  poly: Vec2[],
  ox: number,
  oy: number,
  nx: number,
  ny: number,
): Vec2[] {
  if (poly.length < 3) return [];
  const out: Vec2[] = [];
  let prev = poly[poly.length - 1];
  let prevD = (prev.x - ox) * nx + (prev.y - oy) * ny;

  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const currD = (curr.x - ox) * nx + (curr.y - oy) * ny;

    if (currD >= 0) {
      if (prevD < 0) {
        const t = prevD / (prevD - currD);
        out.push({
          x: prev.x + (curr.x - prev.x) * t,
          y: prev.y + (curr.y - prev.y) * t,
        });
      }
      out.push(curr);
    } else if (prevD >= 0) {
      const t = prevD / (prevD - currD);
      out.push({
        x: prev.x + (curr.x - prev.x) * t,
        y: prev.y + (curr.y - prev.y) * t,
      });
    }

    prev = curr;
    prevD = currD;
  }

  return out;
}

function pointToSegmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Computes the roof shadow polygon for a tall structure (`occludeRoof = true`):
 * front-facing wall edges are inset inward by `rimInsetPx` (so the vertical façade edge facing
 * the headlights catches a crisp realistic highlight), while back-facing edges stay flush at 0px
 * so the roof merges seamlessly with the extruded shadow behind the building.
 */
export function computeRoofShadowPolygon(
  ox: number,
  oy: number,
  poly: OccluderPolygon,
  rimInsetPx = 2.5,
): Vec2[] | null {
  let roof: Vec2[] = poly.vertices;
  for (let s = 0; s < poly.segments.length; s++) {
    const seg = poly.segments[s];
    const perpDist = (seg.ax - ox) * seg.nx + (seg.ay - oy) * seg.ny;
    if (perpDist <= 0.1) {
      // Front-facing edge: inset inward by rimInsetPx to leave a thin illuminated façade lip
      const px = seg.ax - seg.nx * rimInsetPx;
      const py = seg.ay - seg.ny * rimInsetPx;
      roof = clipPolygonHalfPlane(roof, px, py, -seg.nx, -seg.ny);
      if (roof.length < 3) return null;
    }
  }
  return roof;
}

/**
 * Computes back-face extruded shadow-volume polygons strictly BEHIND each occluder inside a
 * directional headlight cone, plus roof shadow masks for tall structures (`occludeRoof = true`)
 * so ground-level truck headlights never illuminate building, silo, or container roofs.
 */
export function computeConeShadowPolygons(
  ox: number,
  oy: number,
  dirAngle: number,
  halfAngleRad: number,
  radius: number,
  candidates: OccluderPolygon[],
): ShadowPolygon[] {
  if (candidates.length === 0 || radius <= 1) return [];

  const half = Math.max(0.05, Math.min(Math.PI * 0.49, halfAngleRad));
  const minX = ox - radius;
  const maxX = ox + radius;
  const minY = oy - radius;
  const maxY = oy + radius;

  const leftAng = dirAngle - half;
  const rightAng = dirAngle + half;
  const leftNx = -Math.sin(leftAng);
  const leftNy = Math.cos(leftAng);
  const rightNx = Math.sin(rightAng);
  const rightNy = -Math.cos(rightAng);

  const fwdX = Math.cos(dirAngle);
  const fwdY = Math.sin(dirAngle);
  const farOx = ox + fwdX * (radius * 1.06);
  const farOy = oy + fwdY * (radius * 1.06);

  const maxExtCap = radius * 60;
  const shadows: ShadowPolygon[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const poly = candidates[i];
    if (poly.maxX < minX || poly.minX > maxX || poly.maxY < minY || poly.minY > maxY) continue;
    if (pointInConvexPolygon(ox, oy, poly, 0.5)) continue;

    let minPolyNearDist = Infinity;

    for (let s = 0; s < poly.segments.length; s++) {
      const seg = poly.segments[s];
      // Signed perpendicular distance from light to the edge line along its outward normal.
      const perpDist = (seg.ax - ox) * seg.nx + (seg.ay - oy) * seg.ny;
      const segDist = pointToSegmentDistance(ox, oy, seg.ax, seg.ay, seg.bx, seg.by);
      if (segDist < minPolyNearDist) minPolyNearDist = segDist;
      if (perpDist <= 0.1) continue;
      if (segDist >= radius * 0.99) continue;

      const dA = Math.hypot(seg.ax - ox, seg.ay - oy);
      const dB = Math.hypot(seg.bx - ox, seg.by - oy);
      const invA = dA > 1e-4 ? 1 / dA : 1;
      const invB = dB > 1e-4 ? 1 / dB : 1;

      const safePerp = Math.max(4, perpDist);
      const lenA = Math.min(maxExtCap, Math.max(radius * 1.4, (radius * 1.35 * dA) / safePerp));
      const lenB = Math.min(maxExtCap, Math.max(radius * 1.4, (radius * 1.35 * dB) / safePerp));

      const aExtX = seg.ax + (seg.ax - ox) * invA * lenA;
      const aExtY = seg.ay + (seg.ay - oy) * invA * lenA;
      const bExtX = seg.bx + (seg.bx - ox) * invB * lenB;
      const bExtY = seg.by + (seg.by - oy) * invB * lenB;

      // Clockwise winding in Y-down screen space (matching roof polygons) so overlapping shadows
      // and roofs always add constructively (+1 + 1 = +2) under Canvas2D 'nonzero' fill, never cancel!
      let clipped: Vec2[] = [
        { x: seg.ax, y: seg.ay },
        { x: aExtX, y: aExtY },
        { x: bExtX, y: bExtY },
        { x: seg.bx, y: seg.by },
      ];

      clipped = clipPolygonHalfPlane(clipped, ox, oy, leftNx, leftNy);
      if (clipped.length < 3) continue;
      clipped = clipPolygonHalfPlane(clipped, ox, oy, rightNx, rightNy);
      if (clipped.length < 3) continue;
      clipped = clipPolygonHalfPlane(clipped, farOx, farOy, -fwdX, -fwdY);
      if (clipped.length < 3) continue;

      shadows.push({ points: clipped, nearDist: segDist, category: poly.category });
    }

    // Tall structures (buildings, silos, containers, dock walls, wind turbine towers):
    // mask out the roof interior so horizontal ground-level headlights only kiss the front façade rim.
    if (poly.occludeRoof && minPolyNearDist < radius * 0.99) {
      let roof = computeRoofShadowPolygon(ox, oy, poly, 2.5);
      if (roof && roof.length >= 3) {
        roof = clipPolygonHalfPlane(roof, ox, oy, leftNx, leftNy);
        if (roof.length >= 3) roof = clipPolygonHalfPlane(roof, ox, oy, rightNx, rightNy);
        if (roof.length >= 3) roof = clipPolygonHalfPlane(roof, farOx, farOy, -fwdX, -fwdY);
        if (roof.length >= 3) {
          shadows.push({ points: roof, nearDist: minPolyNearDist, category: poly.category });
        }
      }
    }
  }

  return shadows;
}

/**
 * Maximum effective unclamped Phaser 4 `ApplyLighting.glsl` light multiplier before typical
 * dark/medium surface albedos (~0.22 asphalt/containers/roofs) saturate the 8-bit framebuffer at 1.0.
 */
export const MAX_EFFECTIVE_HEADLIGHT_LIGHT = 4.5;

export interface PhaserConePowerParams {
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  /** Cosine of Phaser's ACTUAL outer half-angle (`Math.cos(coneOuterAngle * 0.5)`). */
  cosOuter: number;
  /** `1 / Math.max(1e-4, cosInner - cosOuter)`. */
  invCosSpan: number;
  invRadiusSq: number;
  z: number;
  zSq: number;
  shaderIntensity: number;
}

/**
 * Exact Phaser 4 `DefineLights.glsl` per-pixel headlight power contribution on a flat top-down surface.
 * Note: `cosOuter` / `cosInner` MUST use Phaser's actual half-angles (`coneOuterAngle * 0.5`, `coneInnerAngle * 0.5`).
 */
export function evalPhaserConePower(wx: number, wy: number, p: PhaserConePowerParams): number {
  const dx = wx - p.x;
  const dy = wy - p.y;
  const d2Sq = dx * dx + dy * dy;
  const d3Sq = d2Sq + p.zSq;
  const atten = 1 - d3Sq * p.invRadiusSq;
  if (atten <= 0) return 0;

  let coneAtten = 1;
  if (d2Sq > 1e-4) {
    const invD2 = 1 / Math.sqrt(d2Sq);
    const coneDot = (dx * p.dirX + dy * p.dirY) * invD2;
    if (coneDot <= p.cosOuter) return 0;
    const t = (coneDot - p.cosOuter) * p.invCosSpan;
    if (t < 1) {
      coneAtten = t * t * (3 - 2 * t);
    }
  }

  const diffuse = p.z / Math.sqrt(d3Sq);
  return atten * coneAtten * diffuse * p.shaderIntensity;
}

/**
 * Exact `MULTIPLY` shadow channel byte (`0..255`) inverting Phaser 4's unclamped `ApplyLighting.glsl`
 * (`fragColor * (uAmbientLightColor + finalColor)`), eliminating close-range light leak on dark
 * surfaces while never over-darkening pixels outside the true headlight cone.
 */
export function solveHeadlightShadowByte(
  amb: number,
  unoccludedAdd: number,
  visibleAdd: number,
): number {
  let lit = amb + unoccludedAdd;
  if (lit > MAX_EFFECTIVE_HEADLIGHT_LIGHT) lit = MAX_EFFECTIVE_HEADLIGHT_LIGHT;
  let vis = amb + visibleAdd;
  if (vis > MAX_EFFECTIVE_HEADLIGHT_LIGHT) vis = MAX_EFFECTIVE_HEADLIGHT_LIGHT;
  if (lit <= 1e-5) return 255;
  const ratio = vis / lit;
  return ratio >= 1 ? 255 : Math.max(0, Math.round(ratio * 255));
}
