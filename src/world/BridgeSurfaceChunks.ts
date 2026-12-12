import Phaser from 'phaser';
import type { BridgeRoadCache, BridgeSample } from '../systems/RoadNetwork';
import { IntersectionSystem } from '../systems/IntersectionSystem';
import { SpriteRegistry } from '../systems/SpriteRegistry';

const CHUNK_SIZE = 1024;
const MAX_CACHE = 24;
const LOOKAHEAD_PX = 200;
const RAMP_PORTAL_Z = 0.28;
const ROAD_DASH_LEN = 26;
const ROAD_DASH_GAP = 22;

interface BridgeChunkEntry {
  key: string;
  cx: number;
  cy: number;
  lowRt: Phaser.GameObjects.RenderTexture | null;
  highRt: Phaser.GameObjects.RenderTexture | null;
  roadVersion: number;
  hasLow: boolean;
  hasHigh: boolean;
  lastUsedFrame: number;
}

/**
 * Chunked GPU RenderTexture renderer for elevated bridge viaducts (`layer === 1`)
 * and their low ramp portals (`z < 0.28`).
 *
 * Replaces flat vector ribbons with `tile_bridge_deck_asphalt` (expansion joints
 * oriented perpendicularly across the carriageway) and modular `prop_bridge_guardrail`
 * parapets along straight & curved viaducts, while leaving procedural Phaser.Graphics
 * fallback cleanly active whenever textures have not streamed yet or on extreme
 * Editor whole-island zoom-outs.
 */
export class BridgeSurfaceChunks {
  private scene: Phaser.Scene;
  private chunks = new Map<string, BridgeChunkEntry>();
  private rtPool: Phaser.GameObjects.RenderTexture[] = [];
  private deckImg: HTMLImageElement | HTMLCanvasElement | null = null;
  private guardrailImg: HTMLImageElement | HTMLCanvasElement | null = null;
  private scratchTex: Phaser.Textures.CanvasTexture | null = null;
  private scratchImg: Phaser.GameObjects.Image | null = null;
  private deckPattern: CanvasPattern | null = null;
  private lightingEnabled = false;
  private elevatedAlpha = 1;
  private frameCounter = 0;
  private fallbackActive = false;
  private static readonly SCRATCH_KEY = '__bridge_surface_chunk_scratch';

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  public isReady(): boolean {
    this.refreshAssets();
    return Boolean(this.deckImg);
  }

  public refreshAssets(): boolean {
    const nextDeck = SpriteRegistry.getSourceImage(this.scene, 'tile_bridge_deck_asphalt');
    const nextRail = SpriteRegistry.getSourceImage(this.scene, 'prop_bridge_guardrail');
    const changed = nextDeck !== this.deckImg || nextRail !== this.guardrailImg;
    if (!changed) return false;
    this.deckImg = nextDeck;
    this.guardrailImg = nextRail;
    this.deckPattern = null;
    if (this.scratchTex && this.deckImg) {
      this.deckPattern = this.scratchTex.getContext().createPattern(this.deckImg, 'repeat');
    }
    this.invalidateAll();
    return true;
  }

  public setLightingEnabled(enabled: boolean): void {
    if (this.lightingEnabled === enabled) return;
    this.lightingEnabled = enabled;
    for (const entry of this.chunks.values()) {
      entry.lowRt?.setLighting(enabled);
      entry.highRt?.setLighting(enabled);
    }
    for (const rt of this.rtPool) {
      rt.setLighting(enabled);
    }
  }

  public setElevatedAlpha(alpha: number): void {
    const clamped = Math.max(0, Math.min(1, alpha));
    if (Math.abs(this.elevatedAlpha - clamped) < 0.002) return;
    this.elevatedAlpha = clamped;
    for (const entry of this.chunks.values()) {
      entry.highRt?.setAlpha(clamped);
    }
  }

  public invalidateAll(): void {
    for (const entry of this.chunks.values()) {
      entry.roadVersion = -1;
    }
  }

  private ensureScratch(): CanvasRenderingContext2D | null {
    if (!this.deckImg) return null;
    if (!this.scratchTex) {
      if (this.scene.textures.exists(BridgeSurfaceChunks.SCRATCH_KEY)) {
        this.scene.textures.remove(BridgeSurfaceChunks.SCRATCH_KEY);
      }
      const tex = this.scene.textures.createCanvas(BridgeSurfaceChunks.SCRATCH_KEY, CHUNK_SIZE, CHUNK_SIZE);
      if (!tex) return null;
      this.scratchTex = tex;
      this.scratchImg = new Phaser.GameObjects.Image(
        this.scene,
        0,
        0,
        BridgeSurfaceChunks.SCRATCH_KEY,
      )
        .setOrigin(0, 0)
        .setLighting(false);
    }
    const ctx = this.scratchTex.getContext();
    if (!this.deckPattern && this.deckImg) {
      this.deckPattern = ctx.createPattern(this.deckImg, 'repeat');
    }
    return ctx;
  }

  private acquireRT(worldX: number, worldY: number, depth: number, alpha: number): Phaser.GameObjects.RenderTexture {
    let rt = this.rtPool.pop();
    if (!rt) {
      rt = this.scene.add
        .renderTexture(worldX, worldY, CHUNK_SIZE, CHUNK_SIZE)
        .setOrigin(0, 0)
        .setDepth(depth)
        .setAlpha(alpha)
        .setLighting(this.lightingEnabled);
    } else {
      rt.setPosition(worldX, worldY)
        .setDepth(depth)
        .setAlpha(alpha)
        .setLighting(this.lightingEnabled)
        .setVisible(true);
    }
    return rt;
  }

  private releaseRT(rt: Phaser.GameObjects.RenderTexture | null): null {
    if (rt) {
      rt.setVisible(false);
      this.rtPool.push(rt);
    }
    return null;
  }

  public setFallbackHidden(): void {
    if (!this.fallbackActive) {
      this.fallbackActive = true;
      for (const entry of this.chunks.values()) {
        entry.lowRt?.setVisible(false);
        entry.highRt?.setVisible(false);
      }
    }
  }

  public update(
    view: Phaser.Geom.Rectangle,
    roadVersion: number,
    bridgeCaches: readonly BridgeRoadCache[],
    opts?: { immediate?: boolean },
  ): { active: boolean; fallbackActive: boolean } {
    this.refreshAssets();
    if (!this.deckImg || bridgeCaches.length === 0) {
      this.setFallbackHidden();
      return { active: Boolean(this.deckImg), fallbackActive: !this.deckImg };
    }

    this.frameCounter++;
    const vc0x = Math.floor(view.x / CHUNK_SIZE);
    const vc1x = Math.floor((view.x + view.width) / CHUNK_SIZE);
    const vc0y = Math.floor(view.y / CHUNK_SIZE);
    const vc1y = Math.floor((view.y + view.height) / CHUNK_SIZE);
    const visCount = Math.max(0, vc1x - vc0x + 1) * Math.max(0, vc1y - vc0y + 1);

    if (visCount > MAX_CACHE * 2) {
      this.setFallbackHidden();
      return { active: false, fallbackActive: true };
    }

    if (this.fallbackActive) {
      this.fallbackActive = false;
      for (const entry of this.chunks.values()) {
        if (entry.lowRt) entry.lowRt.setVisible(entry.hasLow);
        if (entry.highRt) entry.highRt.setVisible(entry.hasHigh);
      }
    }

    const immediate = opts?.immediate ?? false;
    const pc0x = Math.floor((view.x - LOOKAHEAD_PX) / CHUNK_SIZE);
    const pc1x = Math.floor((view.x + view.width + LOOKAHEAD_PX) / CHUNK_SIZE);
    const pc0y = Math.floor((view.y - LOOKAHEAD_PX) / CHUNK_SIZE);
    const pc1y = Math.floor((view.y + view.height + LOOKAHEAD_PX) / CHUNK_SIZE);

    const touchingBridges = (cx: number, cy: number): BridgeRoadCache[] => {
      const wx0 = cx * CHUNK_SIZE - 200;
      const wy0 = cy * CHUNK_SIZE - 200;
      const wx1 = (cx + 1) * CHUNK_SIZE + 200;
      const wy1 = (cy + 1) * CHUNK_SIZE + 200;
      const list: BridgeRoadCache[] = [];
      for (const c of bridgeCaches) {
        if (c.maxX < wx0 || c.minX > wx1 || c.maxY < wy0 || c.minY > wy1) continue;
        list.push(c);
      }
      return list;
    };

    let prefetchDone = 0;
    for (let cy = pc0y; cy <= pc1y; cy++) {
      for (let cx = pc0x; cx <= pc1x; cx++) {
        const isVisible = cx >= vc0x && cx <= vc1x && cy >= vc0y && cy <= vc1y;
        const touching = touchingBridges(cx, cy);
        const key = `${cx}_${cy}`;
        const existing = this.chunks.get(key);

        if (touching.length === 0) {
          if (existing) {
            existing.lowRt = this.releaseRT(existing.lowRt);
            existing.highRt = this.releaseRT(existing.highRt);
            existing.hasLow = false;
            existing.hasHigh = false;
            existing.roadVersion = roadVersion;
            existing.lastUsedFrame = this.frameCounter;
          }
          continue;
        }

        if (existing) {
          existing.lastUsedFrame = this.frameCounter;
          if (existing.roadVersion !== roadVersion && (isVisible || immediate || prefetchDone < 2)) {
            this.bakeChunk(existing, roadVersion, touching);
            if (!isVisible) prefetchDone++;
          } else {
            existing.lowRt?.setVisible(existing.hasLow);
            existing.highRt?.setVisible(existing.hasHigh);
          }
        } else if (isVisible || immediate || prefetchDone < 2) {
          const entry: BridgeChunkEntry = {
            key,
            cx,
            cy,
            lowRt: null,
            highRt: null,
            roadVersion: -1,
            hasLow: false,
            hasHigh: false,
            lastUsedFrame: this.frameCounter,
          };
          this.chunks.set(key, entry);
          this.bakeChunk(entry, roadVersion, touching);
          if (!isVisible) prefetchDone++;
        }
      }
    }

    if (this.chunks.size > MAX_CACHE) {
      const candidates: BridgeChunkEntry[] = [];
      for (const entry of this.chunks.values()) {
        if (entry.cx < pc0x - 1 || entry.cx > pc1x + 1 || entry.cy < pc0y - 1 || entry.cy > pc1y + 1) {
          candidates.push(entry);
        }
      }
      candidates.sort((a, b) => a.lastUsedFrame - b.lastUsedFrame);
      for (const evict of candidates) {
        if (this.chunks.size <= MAX_CACHE) break;
        evict.lowRt = this.releaseRT(evict.lowRt);
        evict.highRt = this.releaseRT(evict.highRt);
        this.chunks.delete(evict.key);
      }
    }

    return { active: true, fallbackActive: false };
  }

  private bakeChunk(entry: BridgeChunkEntry, roadVersion: number, touching: readonly BridgeRoadCache[]): void {
    const ctx = this.ensureScratch();
    if (!ctx || !this.scratchTex || !this.scratchImg) return;

    const worldX = entry.cx * CHUNK_SIZE;
    const worldY = entry.cy * CHUNK_SIZE;

    const bakeBand = (band: 'low' | 'high'): boolean => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, CHUNK_SIZE, CHUNK_SIZE);
      ctx.save();
      ctx.translate(-worldX, -worldY);
      let drew = false;
      for (const cache of touching) {
        if (this.drawBridgeBand(ctx, cache, band, worldX, worldY)) {
          drew = true;
        }
      }
      ctx.restore();
      return drew;
    };

    const hasLow = bakeBand('low');
    if (hasLow) {
      if (!entry.lowRt) entry.lowRt = this.acquireRT(worldX, worldY, 3.5, 1);
      else entry.lowRt.setPosition(worldX, worldY).setDepth(3.5).setAlpha(1);
      entry.lowRt.clear();
      this.scratchTex.refresh();
      entry.lowRt.draw(this.scratchImg, 0, 0);
      entry.lowRt.render();
      entry.lowRt.setVisible(true);
    } else {
      entry.lowRt = this.releaseRT(entry.lowRt);
    }

    const hasHigh = bakeBand('high');
    if (hasHigh) {
      if (!entry.highRt) entry.highRt = this.acquireRT(worldX, worldY, 16, this.elevatedAlpha);
      else entry.highRt.setPosition(worldX, worldY).setDepth(16).setAlpha(this.elevatedAlpha);
      entry.highRt.clear();
      this.scratchTex.refresh();
      entry.highRt.draw(this.scratchImg, 0, 0);
      entry.highRt.render();
      entry.highRt.setVisible(true);
    } else {
      entry.highRt = this.releaseRT(entry.highRt);
    }

    entry.hasLow = hasLow;
    entry.hasHigh = hasHigh;
    entry.roadVersion = roadVersion;
  }

  private drawBridgeBand(
    ctx: CanvasRenderingContext2D,
    cache: BridgeRoadCache,
    band: 'low' | 'high',
    worldX: number,
    worldY: number,
  ): boolean {
    const { road, samples, totalLen } = cache;
    if (samples.length < 2) return false;
    const vx0 = worldX - 200;
    const vy0 = worldY - 200;
    const vx1 = worldX + CHUNK_SIZE + 200;
    const vy1 = worldY + CHUNK_SIZE + 200;
    const inView = (s: BridgeSample) => s.x >= vx0 && s.x <= vx1 && s.y >= vy0 && s.y <= vy1;
    const zMatch = (zMid: number) => (band === 'low' ? zMid < RAMP_PORTAL_Z : zMid >= RAMP_PORTAL_Z);

    let drew = false;

    // 1. Textured asphalt bridge deck polygon runs (aligned per heading so expansion joints stay transverse)
    if (this.deckPattern) {
      let runStart = -1;
      let runDirTx = 1;
      let runDirTy = 0;

      const flushDeckRun = (startIdx: number, endIdx: number) => {
        if (endIdx <= startIdx) return;
        ctx.beginPath();
        for (let k = startIdx; k <= endIdx; k++) {
          const s = samples[k];
          const nx = -s.ty * (s.w * 0.5);
          const ny = s.tx * (s.w * 0.5);
          if (k === startIdx) ctx.moveTo(s.x + nx, s.y + ny);
          else ctx.lineTo(s.x + nx, s.y + ny);
        }
        for (let k = endIdx; k >= startIdx; k--) {
          const s = samples[k];
          const nx = -s.ty * (s.w * 0.5);
          const ny = s.tx * (s.w * 0.5);
          ctx.lineTo(s.x - nx, s.y - ny);
        }
        ctx.closePath();

        const midS = samples[Math.floor((startIdx + endIdx) * 0.5)];
        const deg = (Math.atan2(midS.ty, midS.tx) * 180) / Math.PI + 90;
        if (typeof DOMMatrix !== 'undefined' && typeof this.deckPattern?.setTransform === 'function') {
          this.deckPattern.setTransform(new DOMMatrix().rotate(deg).scale(0.5, 0.5));
        }
        ctx.fillStyle = this.deckPattern!;
        ctx.fill();
        // Tonal glaze matching road_asphalt in MainScene so lane markings stay high-contrast
        ctx.fillStyle = 'rgba(13, 18, 26, 0.30)';
        ctx.fill();
        drew = true;
      };

      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        const cusp = a.tx * b.tx + a.ty * b.ty < 0.2;
        const zAvg = (a.z + b.z) * 0.5;
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const vis = !cusp && zMatch(zAvg) && mx >= vx0 && mx <= vx1 && my >= vy0 && my <= vy1;
        if (vis) {
          if (runStart < 0) {
            runStart = i;
            runDirTx = a.tx;
            runDirTy = a.ty;
          } else if (a.tx * runDirTx + a.ty * runDirTy < 0.96) {
            flushDeckRun(runStart, i);
            runStart = i;
            runDirTx = a.tx;
            runDirTy = a.ty;
          }
        } else if (runStart >= 0) {
          flushDeckRun(runStart, i);
          runStart = -1;
        }
      }
      if (runStart >= 0) {
        flushDeckRun(runStart, samples.length - 1);
      }
    }

    if (!drew) return false;

    // 2. Road edge lines
    if (road.surface !== 'dirt') {
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      for (const side of [-1, 1]) {
        let drawing = false;
        ctx.beginPath();
        for (let i = 0; i < samples.length - 1; i++) {
          const a = samples[i];
          const b = samples[i + 1];
          if (a.tx * b.tx + a.ty * b.ty < 0.2) {
            if (drawing) { ctx.stroke(); ctx.beginPath(); drawing = false; }
            continue;
          }
          const zMid = (a.z + b.z) * 0.5;
          if (!zMatch(zMid) || (!inView(a) && !inView(b))) {
            if (drawing) { ctx.stroke(); ctx.beginPath(); drawing = false; }
            continue;
          }
          const offA = a.w * 0.5 - 5;
          const offB = b.w * 0.5 - 5;
          const ax = a.x - a.ty * offA * side;
          const ay = a.y + a.tx * offA * side;
          const bx = b.x - b.ty * offB * side;
          const by = b.y + b.tx * offB * side;
          if (!drawing) {
            ctx.moveTo(ax, ay);
            drawing = true;
          }
          ctx.lineTo(bx, by);
        }
        if (drawing) ctx.stroke();
      }
    }

    // 3. Centreline / multi-lane highway dividers or one-way chevrons
    const lanesPerDir = road.lanesPerDir ?? 1;
    if (lanesPerDir >= 2 && road.surface !== 'dirt' && road.surface !== 'desert_sand') {
      this.drawMultiLaneMarkings2D(ctx, samples, lanesPerDir, Boolean(road.oneWay), zMatch, vx0, vy0, vx1, vy1);
    } else if (road.oneWay) {
      this.drawDirectionChevrons2D(ctx, samples, zMatch, vx0, vy0, vx1, vy1);
    } else {
      const PERIOD = ROAD_DASH_LEN + ROAD_DASH_GAP;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.9)';
      ctx.lineWidth = 5;
      let s = 0;
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i];
        const b = samples[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 0.001) continue;
        if (a.tx * b.tx + a.ty * b.ty < 0.2) { s += len; continue; }
        let t = 0;
        while (t < len) {
          const phase = s % PERIOD;
          if (phase < ROAD_DASH_LEN) {
            const run = Math.min(len - t, ROAD_DASH_LEN - phase);
            const t1 = t + run;
            const mx = (a.x + b.x) * 0.5;
            const my = (a.y + b.y) * 0.5;
            const zMid = Phaser.Math.Linear(a.z, b.z, (t + t1) / (2 * len));
            if (zMatch(zMid) && mx >= vx0 && mx <= vx1 && my >= vy0 && my <= vy1) {
              ctx.beginPath();
              ctx.moveTo(Phaser.Math.Linear(a.x, b.x, t / len), Phaser.Math.Linear(a.y, b.y, t / len));
              ctx.lineTo(Phaser.Math.Linear(a.x, b.x, t1 / len), Phaser.Math.Linear(a.y, b.y, t1 / len));
              ctx.stroke();
            }
            s += run;
            t = t1;
          } else {
            const run = Math.min(len - t, PERIOD - phase);
            s += run;
            t += run;
          }
        }
      }
    }

    // 4. Ramp uphill slope chevrons
    if (!road.closed) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 2.5;
      for (let i = 1; i < samples.length - 1; i += 3) {
        const s = samples[i];
        if (s.z < 0.08 || s.z >= 0.92 || !zMatch(s.z) || !inView(s)) continue;
        const dirSign = s.s < totalLen * 0.5 ? 1 : -1;
        const ux = s.tx * dirSign;
        const uy = s.ty * dirSign;
        const nx = -uy;
        const ny = ux;
        for (const side of [-1, 1]) {
          const off = Math.max(10, s.w * 0.5 - 14);
          const cx = s.x - s.ty * off * side;
          const cy = s.y + s.tx * off * side;
          ctx.beginPath();
          ctx.moveTo(cx - ux * 5 + nx * 6, cy - uy * 5 + ny * 6);
          ctx.lineTo(cx + ux * 5, cy + uy * 5);
          ctx.lineTo(cx - ux * 5 - nx * 6, cy - uy * 5 - ny * 6);
          ctx.stroke();
        }
      }
    }

    // 5. Ramp retaining walls & textured bridge guardrails (`prop_bridge_guardrail`)
    let startClear = 12;
    let endClear = 12;
    if (!road.closed) {
      const p0 = samples[0];
      const pLast = samples[samples.length - 1];
      for (const n of IntersectionSystem.getInstance().nodes) {
        if (n.layer !== 0) continue;
        const maxW = n.arms.reduce((m, arm) => Math.max(m, arm.width), 0);
        if (Phaser.Math.Distance.Between(p0.x, p0.y, n.x, n.y) < maxW * 0.5 + 45) {
          startClear = Math.max(startClear, maxW * 0.5 + 10);
        }
        if (Phaser.Math.Distance.Between(pLast.x, pLast.y, n.x, n.y) < maxW * 0.5 + 45) {
          endClear = Math.max(endClear, maxW * 0.5 + 10);
        }
      }
    }

    const railImg = this.guardrailImg;
    if (railImg && railImg.width > 0 && railImg.height > 0) {
      const drawRailStrip = (kind: 'ramp_wall' | 'deck_rail', visualH: number) => {
        const natTileW = visualH * (railImg.width / railImg.height);
        for (const side of [-1, 1] as const) {
          let railArc = 0;
          for (let i = 0; i < samples.length - 1; i++) {
            const a = samples[i];
            const b = samples[i + 1];
            if (a.tx * b.tx + a.ty * b.ty < 0.2) continue;
            const sMid = (a.s + b.s) * 0.5;
            const zMid = (a.z + b.z) * 0.5;
            const heightMatch =
              kind === 'deck_rail'
                ? zMid >= 0.94 && zMatch(zMid)
                : zMid < 0.94 && zMatch(zMid);
            const active =
              zMid >= 0.05 &&
              (road.closed || (sMid >= startClear && sMid <= totalLen - endClear)) &&
              heightMatch &&
              (inView(a) || inView(b));
            if (!active) {
              railArc = 0;
              continue;
            }
            const offA = a.w * 0.5 + 5;
            const offB = b.w * 0.5 + 5;
            const ax = a.x - a.ty * offA * side;
            const ay = a.y + a.tx * offA * side;
            const bx = b.x - b.ty * offB * side;
            const by = b.y + b.tx * offB * side;
            const dx = bx - ax;
            const dy = by - ay;
            const segLen = Math.hypot(dx, dy);
            if (segLen < 0.5) continue;

            const segAng = Math.atan2(dy, dx);
            let drawn = 0;
            while (drawn < segLen) {
              const phase = railArc % natTileW;
              const remTile = natTileW - phase;
              const step = Math.min(segLen - drawn, remTile);
              const u0 = (phase / natTileW) * railImg.width;
              const srcW = Math.max(1, (step / natTileW) * railImg.width);
              const frac0 = drawn / segLen;
              const sxPos = ax + dx * frac0;
              const syPos = ay + dy * frac0;

              ctx.save();
              ctx.translate(sxPos, syPos);
              ctx.rotate(segAng);
              if (side < 0) ctx.scale(1, -1);
              ctx.drawImage(
                railImg,
                u0,
                0,
                srcW,
                railImg.height,
                0,
                -visualH * 0.5,
                step + 0.6,
                visualH,
              );
              ctx.restore();

              drawn += step;
              railArc += step;
            }
          }
        }
      };

      drawRailStrip('ramp_wall', 12);
      drawRailStrip('deck_rail', 15);
    } else {
      // Vector fallback if only the deck tile is loaded so far
      const strokeBarriers = (kind: 'ramp_wall' | 'deck_rail', lw: number, stroke: string) => {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        for (const side of [-1, 1]) {
          let drawing = false;
          ctx.beginPath();
          for (let i = 0; i < samples.length - 1; i++) {
            const a = samples[i];
            const b = samples[i + 1];
            if (a.tx * b.tx + a.ty * b.ty < 0.2) {
              if (drawing) { ctx.stroke(); ctx.beginPath(); drawing = false; }
              continue;
            }
            const sMid = (a.s + b.s) * 0.5;
            const zMid = (a.z + b.z) * 0.5;
            const heightMatch =
              kind === 'deck_rail'
                ? zMid >= 0.94 && zMatch(zMid)
                : zMid < 0.94 && zMatch(zMid);
            const active =
              zMid >= 0.05 &&
              (road.closed || (sMid >= startClear && sMid <= totalLen - endClear)) &&
              heightMatch &&
              (inView(a) || inView(b));
            if (!active) {
              if (drawing) { ctx.stroke(); ctx.beginPath(); drawing = false; }
              continue;
            }
            const offA = a.w * 0.5 + 5;
            const offB = b.w * 0.5 + 5;
            const ax = a.x - a.ty * offA * side;
            const ay = a.y + a.tx * offA * side;
            const bx = b.x - b.ty * offB * side;
            const by = b.y + b.tx * offB * side;
            if (!drawing) { ctx.moveTo(ax, ay); drawing = true; }
            ctx.lineTo(bx, by);
          }
          if (drawing) ctx.stroke();
        }
      };
      strokeBarriers('ramp_wall', 8, 'rgba(51, 65, 85, 0.95)');
      strokeBarriers('ramp_wall', 3, 'rgba(100, 116, 139, 0.95)');
      strokeBarriers('deck_rail', 9, 'rgba(30, 41, 59, 0.96)');
      strokeBarriers('deck_rail', 4, 'rgba(148, 163, 184, 0.98)');
    }

    return true;
  }

  private drawMultiLaneMarkings2D(
    ctx: CanvasRenderingContext2D,
    samples: BridgeSample[],
    lanesPerDir: number,
    oneWay: boolean,
    zMatch: (z: number) => boolean,
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
  ): void {
    const nominalFullW = Math.max(
      samples.reduce((m, s) => (s.w > m ? s.w : m), 0),
      oneWay ? (lanesPerDir === 3 ? 208 : 144) : (lanesPerDir === 3 ? 336 : 240),
    );
    const INNER = 6;
    const EDGE = 5;

    if (!oneWay) {
      const laneW = Math.max(14, (nominalFullW * 0.5 - EDGE - INNER) / lanesPerDir);
      const usableHalf = (w: number) => Math.max(0, w * 0.5 - EDGE - INNER);
      const multiMedianActive = (s: BridgeSample) => usableHalf(s.w) >= 1.32 * laneW;
      const singleThroatActive = (s: BridgeSample) => usableHalf(s.w) < 1.32 * laneW;

      this.drawDashedOffset2D(ctx, samples, () => 0, zMatch, vx0, vy0, vx1, vy1, 5, 'rgba(250, 204, 21, 0.9)', ROAD_DASH_LEN, ROAD_DASH_GAP, singleThroatActive);
      this.drawSolidOffset2D(ctx, samples, () => 0, zMatch, vx0, vy0, vx1, vy1, 5.5, 'rgba(15, 23, 42, 0.84)', multiMedianActive);
      this.drawSolidOffset2D(ctx, samples, () => -4.2, zMatch, vx0, vy0, vx1, vy1, 2.4, 'rgba(251, 191, 36, 0.94)', multiMedianActive);
      this.drawSolidOffset2D(ctx, samples, () => 4.2, zMatch, vx0, vy0, vx1, vy1, 2.4, 'rgba(251, 191, 36, 0.94)', multiMedianActive);

      for (const side of [-1, 1]) {
        for (let k = 1; k < lanesPerDir; k++) {
          const fixedOffset = side * (INNER + k * laneW);
          const thresholdHalf = (k + 0.34) * laneW;
          this.drawDashedOffset2D(
            ctx,
            samples,
            () => fixedOffset,
            zMatch,
            vx0, vy0, vx1, vy1,
            2.6,
            'rgba(248, 250, 252, 0.82)',
            24,
            24,
            (s) => usableHalf(s.w) >= thresholdHalf,
          );
        }
      }
    } else {
      const laneW = Math.max(14, (nominalFullW - 2 * EDGE) / lanesPerDir);
      const usableFull = (w: number) => Math.max(0, w - 2 * EDGE);
      for (let k = 1; k < lanesPerDir; k++) {
        const thresholdFull = (k + 0.34) * laneW;
        this.drawDashedOffset2D(
          ctx,
          samples,
          (w) => Math.max(12, w * 0.5 - EDGE) - k * laneW,
          zMatch,
          vx0, vy0, vx1, vy1,
          2.6,
          'rgba(248, 250, 252, 0.82)',
          24,
          24,
          (s) => usableFull(s.w) >= thresholdFull,
        );
      }
      this.drawDirectionChevrons2D(ctx, samples, zMatch, vx0, vy0, vx1, vy1);
    }
  }

  private drawSolidOffset2D(
    ctx: CanvasRenderingContext2D,
    samples: BridgeSample[],
    offsetFn: (w: number) => number,
    zMatch: (z: number) => boolean,
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
    lw: number,
    stroke: string,
    activeFn?: (s: BridgeSample) => boolean,
  ): void {
    const inView = (s: BridgeSample) => s.x >= vx0 - 200 && s.x <= vx1 + 200 && s.y >= vy0 - 200 && s.y <= vy1 + 200;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    let drawing = false;
    ctx.beginPath();
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      if (a.tx * b.tx + a.ty * b.ty < 0.2 || (activeFn && (!activeFn(a) || !activeFn(b)))) {
        if (drawing) { ctx.stroke(); ctx.beginPath(); drawing = false; }
        continue;
      }
      const zMid = (a.z + b.z) * 0.5;
      if (!zMatch(zMid) || (!inView(a) && !inView(b))) {
        if (drawing) { ctx.stroke(); ctx.beginPath(); drawing = false; }
        continue;
      }
      const offA = offsetFn(a.w);
      const offB = offsetFn(b.w);
      const ax = a.x - a.ty * offA;
      const ay = a.y + a.tx * offA;
      const bx = b.x - b.ty * offB;
      const by = b.y + b.tx * offB;
      if (!drawing) { ctx.moveTo(ax, ay); drawing = true; }
      ctx.lineTo(bx, by);
    }
    if (drawing) ctx.stroke();
  }

  private drawDashedOffset2D(
    ctx: CanvasRenderingContext2D,
    samples: BridgeSample[],
    offsetFn: (w: number) => number,
    zMatch: (z: number) => boolean,
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
    lw: number,
    stroke: string,
    dashOn: number,
    dashGap: number,
    activeFn?: (s: BridgeSample) => boolean,
  ): void {
    const PERIOD = dashOn + dashGap;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    let s = 0;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.001) continue;
      if (a.tx * b.tx + a.ty * b.ty < 0.2 || (activeFn && (!activeFn(a) || !activeFn(b)))) {
        s += len;
        continue;
      }
      const offA = offsetFn(a.w);
      const offB = offsetFn(b.w);
      const ax = a.x - a.ty * offA;
      const ay = a.y + a.tx * offA;
      const bx = b.x - b.ty * offB;
      const by = b.y + b.tx * offB;
      let t = 0;
      while (t < len) {
        const phase = s % PERIOD;
        if (phase < dashOn) {
          const run = Math.min(len - t, dashOn - phase);
          const t1 = t + run;
          const mx = (ax + bx) * 0.5;
          const my = (ay + by) * 0.5;
          const zMid = Phaser.Math.Linear(a.z, b.z, (t + t1) / (2 * len));
          if (zMatch(zMid) && mx >= vx0 && mx <= vx1 && my >= vy0 && my <= vy1) {
            ctx.beginPath();
            ctx.moveTo(Phaser.Math.Linear(ax, bx, t / len), Phaser.Math.Linear(ay, by, t / len));
            ctx.lineTo(Phaser.Math.Linear(ax, bx, t1 / len), Phaser.Math.Linear(ay, by, t1 / len));
            ctx.stroke();
          }
          s += run;
          t = t1;
        } else {
          const run = Math.min(len - t, PERIOD - phase);
          s += run;
          t += run;
        }
      }
    }
  }

  private drawDirectionChevrons2D(
    ctx: CanvasRenderingContext2D,
    samples: BridgeSample[],
    zMatch: (z: number) => boolean,
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
  ): void {
    const STEP = 420;
    let s = 0;
    let next = STEP * 0.5;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.lineWidth = 4;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 0.001) continue;
      while (next <= s + len) {
        const t = (next - s) / len;
        const px = Phaser.Math.Linear(a.x, b.x, t);
        const py = Phaser.Math.Linear(a.y, b.y, t);
        const z = Phaser.Math.Linear(a.z, b.z, t);
        if (zMatch(z) && px >= vx0 && px <= vx1 && py >= vy0 && py <= vy1) {
          const tx = Phaser.Math.Linear(a.tx, b.tx, t);
          const ty = Phaser.Math.Linear(a.ty, b.ty, t);
          const bx = -ty;
          const by = tx;
          const r = 14;
          ctx.beginPath();
          ctx.moveTo(px - tx * r + bx * r * 0.8, py - ty * r + by * r * 0.8);
          ctx.lineTo(px + tx * r * 0.6, py + ty * r * 0.6);
          ctx.lineTo(px - tx * r - bx * r * 0.8, py - ty * r - by * r * 0.8);
          ctx.stroke();
        }
        next += STEP;
      }
      s += len;
    }
  }

  public destroy(): void {
    for (const entry of this.chunks.values()) {
      entry.lowRt?.destroy();
      entry.highRt?.destroy();
    }
    this.chunks.clear();
    for (const rt of this.rtPool) {
      rt.destroy();
    }
    this.rtPool = [];
    this.scratchImg?.destroy();
    this.scratchImg = null;
    this.scratchTex = null;
    this.deckPattern = null;
    this.deckImg = null;
    this.guardrailImg = null;
    if (this.scene.textures.exists(BridgeSurfaceChunks.SCRATCH_KEY)) {
      this.scene.textures.remove(BridgeSurfaceChunks.SCRATCH_KEY);
    }
  }
}
