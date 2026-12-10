/**
 * Pure pixel-generation & content-signature math shared between the main thread
 * (`WorldChunkRenderer`, `MinimapScene`, `WorldOverviewCache`) and the Web Worker
 * (`worldOverview.worker.ts`).
 */

import { WORLD_GEOGRAPHY_CONFIG } from './WorldGeographyConfig';
import { WorldBiomeSystem } from './WorldBiomeSystem';

export interface LandPatchRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const OVERVIEW_CACHE_VERSION = 1;

export const DEFAULT_WORLD_LAND_PATCHES: readonly LandPatchRect[] = [
  { x0: 0, y0: 0, x1: 1800, y1: 1000 }, // Porto (NW coast)
  { x0: 7400, y0: 0, x1: 10600, y1: 900 }, // Estaleiro (NE coast)
  {
    x0: 9200,
    y0: WORLD_GEOGRAPHY_CONFIG.bounds.origH - 900,
    x1: WORLD_GEOGRAPHY_CONFIG.bounds.origW,
    y1: WORLD_GEOGRAPHY_CONFIG.bounds.origH,
  }, // Industrial (SE coast)
  {
    x0: 0,
    y0: WORLD_GEOGRAPHY_CONFIG.bounds.origH - 800,
    x1: 2600,
    y1: WORLD_GEOGRAPHY_CONFIG.bounds.origH,
  }, // Histórico (SW coast)
];

export const REGION_OVERVIEW_RGB: ReadonlyArray<readonly [number, number, number]> = [
  [31, 54, 25], // 0 grass
  [31, 54, 25], // 1 forest
  [51, 48, 26], // 2 farmland
  [38, 43, 51], // 3 urban
  [38, 43, 51], // 4 industrial
  [56, 59, 65], // 5 historic
  [38, 43, 51], // 6 port
  [25, 53, 34], // 7 alpine forest
  [80, 90, 99], // 8 alpine rock
  [130, 144, 157], // 9 alpine summit
  [103, 129, 122], // 10 frosted tundra
  [215, 232, 244], // 11 deep snow
  [142, 208, 236], // 12 frozen glacial lake
  [140, 122, 72], // 13 savanna
  [207, 158, 88], // 14 golden desert dunes
  [165, 88, 58], // 15 red sandstone mesa
  [58, 122, 56], // 16 desert oasis
  [52, 68, 33], // 17 mato scrubland
  [134, 125, 110], // 18 open-pit limestone quarry
  [182, 144, 68], // 19 golden savanna plains
  [124, 108, 56], // 20 savanna kopje & acacia scrub
];

export function getOverviewDimensions(): {
  spanW: number;
  spanH: number;
  step: number;
  ow: number;
  oh: number;
} {
  const bounds = WORLD_GEOGRAPHY_CONFIG.bounds;
  const spanW = bounds.worldW - bounds.worldMinX;
  const spanH = bounds.worldH - bounds.worldMinY;
  const step = Math.max(80, Math.ceil(Math.max(spanW, spanH) / 1024));
  const ow = Math.ceil(spanW / step);
  const oh = Math.ceil(spanH / step);
  return { spanW, spanH, step, ow, oh };
}

export function getMinimapBaseDimensions(): {
  spanW: number;
  spanH: number;
  mmW: number;
  mmH: number;
  px: number;
  mw: number;
  mh: number;
} {
  const bounds = WORLD_GEOGRAPHY_CONFIG.bounds;
  const spanW = bounds.worldW - bounds.worldMinX;
  const spanH = bounds.worldH - bounds.worldMinY;
  const maxSpan = Math.max(spanW, spanH);
  const effScale = Math.min(3 / 128, 2048 / maxSpan);
  const mmW = Math.max(256, Math.round(spanW * effScale));
  const mmH = Math.max(256, Math.round(spanH * effScale));
  const px = 2;
  const mw = Math.ceil(mmW / px);
  const mh = Math.ceil(mmH / px);
  return { spanW, spanH, mmW, mmH, px, mw, mh };
}

function fnv1a32(input: string, seed: number): string {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export function computeWorldOverviewSignature(
  seed: number,
  landPatches: ReadonlyArray<LandPatchRect>,
): string {
  const ov = getOverviewDimensions();
  const mm = getMinimapBaseDimensions();
  const payload = JSON.stringify({
    v: OVERVIEW_CACHE_VERSION,
    seed,
    landPatches,
    ow: ov.ow,
    oh: ov.oh,
    mmW: mm.mmW,
    mmH: mm.mmH,
    cfg: WORLD_GEOGRAPHY_CONFIG,
  });
  return `ov_v${OVERVIEW_CACHE_VERSION}_${seed}_${fnv1a32(payload, 0x811c9dc5)}_${fnv1a32(payload, 0x9e3779b1)}`;
}

export function renderTerrainOverviewRgbaInto(
  biomeSystem: WorldBiomeSystem,
  data: Uint8ClampedArray,
): { ow: number; oh: number; spanW: number; spanH: number } {
  const bounds = WORLD_GEOGRAPHY_CONFIG.bounds;
  const { spanW, spanH, step, ow, oh } = getOverviewDimensions();
  const totalPixels = ow * oh;
  const altBuf = new Float32Array(totalPixels);
  altBuf.fill(-1);
  const shadeMask = new Uint8Array(totalPixels);

  for (let y = 0; y < oh; y++) {
    const wy = bounds.worldMinY + (y + 0.5) * step;
    const rowIdx = y * ow;
    const rowOff = rowIdx * 4;
    for (let x = 0; x < ow; x++) {
      const wx = bounds.worldMinX + (x + 0.5) * step;
      const m = biomeSystem.coastMetricFast(wx, wy);
      let r: number;
      let g: number;
      let b: number;
      if (m < -60) {
        r = 10;
        g = 35;
        b = 56;
      } else if (m < 40) {
        r = 17;
        g = 53;
        b = 79;
      } else if (m < 130) {
        const shore = biomeSystem.shoreKindAt(wx, wy);
        if (shore === 'snow') {
          r = 169;
          g = 196;
          b = 214;
        } else if (shore === 'desert') {
          r = 204;
          g = 160;
          b = 93;
        } else if (shore === 'rock') {
          r = 83;
          g = 91;
          b = 99;
        } else {
          r = 138;
          g = 116;
          b = 77;
        }
      } else {
        const alt = biomeSystem.elevationAt(wx, wy, m);
        const pixIdx = rowIdx + x;
        altBuf[pixIdx] = alt;
        const region = biomeSystem.regionAt(wx, wy, m, alt);
        const rgb = REGION_OVERVIEW_RGB[region] ?? REGION_OVERVIEW_RGB[0];
        r = rgb[0];
        g = rgb[1];
        b = rgb[2];
        if ((region >= 7 && region !== 12 && region !== 16) || region === 17 || region === 18 || region === 19 || region === 20) {
          shadeMask[pixIdx] = 1;
        }
      }
      const o = rowOff + x * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }

  // Pass 2: fast finite-difference directional hillshade from the already-computed altBuf
  const invTwoStep = 1 / (2 * step);
  const gradeScale = WORLD_GEOGRAPHY_CONFIG.alpineGradeScale;
  for (let y = 0; y < oh; y++) {
    const rowIdx = y * ow;
    for (let x = 0; x < ow; x++) {
      const idx = rowIdx + x;
      if (shadeMask[idx] === 0) continue;
      const a0 = altBuf[idx];
      const axR = x + 1 < ow ? (altBuf[idx + 1] >= 0 ? altBuf[idx + 1] : 0) : a0;
      const axL = x > 0 ? (altBuf[idx - 1] >= 0 ? altBuf[idx - 1] : 0) : a0;
      const ayD = y + 1 < oh ? (altBuf[idx + ow] >= 0 ? altBuf[idx + ow] : 0) : a0;
      const ayU = y > 0 ? (altBuf[idx - ow] >= 0 ? altBuf[idx - ow] : 0) : a0;
      const dhdx = (axR - axL) * invTwoStep;
      const dhdy = (ayD - ayU) * invTwoStep;
      const slopePercent = Math.sqrt(dhdx * dhdx + dhdy * dhdy) * gradeScale * 100;
      if (slopePercent > 1.5) {
        const dot = (dhdx * 0.707 + dhdy * 0.707) * 16.2;
        const shade = Math.max(-0.55, Math.min(0.55, dot * 3.8));
        const f = 1 + shade;
        const o = idx * 4;
        data[o] = Math.max(0, Math.min(255, Math.round(data[o] * f)));
        data[o + 1] = Math.max(0, Math.min(255, Math.round(data[o + 1] * f)));
        data[o + 2] = Math.max(0, Math.min(255, Math.round(data[o + 2] * f)));
      }
    }
  }

  return { ow, oh, spanW, spanH };
}

export function renderMinimapBaseAndMaskRgba(biomeSystem: WorldBiomeSystem): {
  mw: number;
  mh: number;
  mmW: number;
  mmH: number;
  baseRgba: Uint8ClampedArray;
  maskRgba: Uint8ClampedArray;
} {
  const bounds = WORLD_GEOGRAPHY_CONFIG.bounds;
  const { spanW, spanH, mmW, mmH, px, mw, mh } = getMinimapBaseDimensions();
  const minX = bounds.worldMinX;
  const minY = bounds.worldMinY;
  const scaleX = mmW / spanW;
  const scaleY = mmH / spanH;

  const baseRgba = new Uint8ClampedArray(mw * mh * 4);
  const maskRgba = new Uint8ClampedArray(mw * mh * 4);

  for (let gy = 0; gy < mh; gy++) {
    const my = gy * px;
    const wy = minY + my / scaleY;
    const rowOff = gy * mw * 4;
    for (let gx = 0; gx < mw; gx++) {
      const mx = gx * px;
      const wx = minX + mx / scaleX;
      const m = biomeSystem.coastMetricFast(wx, wy);
      const o = rowOff + gx * 4;

      if (m >= 40) {
        maskRgba[o] = 255;
        maskRgba[o + 1] = 255;
        maskRgba[o + 2] = 255;
        maskRgba[o + 3] = 255;
      }

      let r = 9;
      let g = 31;
      let b = 51; // #091f33 deep ocean base

      if (m < -60) {
        // default #091f33
      } else if (m < 40) {
        r = 17;
        g = 52;
        b = 78; // #11344e
      } else if (m < 130) {
        const shore = biomeSystem.shoreKindAt(wx, wy);
        if (shore === 'snow') {
          r = 168;
          g = 194;
          b = 212; // #a8c2d4
        } else if (shore === 'desert') {
          r = 200;
          g = 155;
          b = 88; // #c89b58
        } else if (shore === 'rock') {
          r = 85;
          g = 94;
          b = 103; // #555e67
        } else {
          r = 138;
          g = 116;
          b = 77; // #8a744d
        }
      } else {
        const alt = biomeSystem.elevationAt(wx, wy, m);
        const region = biomeSystem.regionAt(wx, wy, m, alt);
        if (region === 20) {
          r = 124;
          g = 108;
          b = 56; // #7c6c38 savanna scrub & kopje
        } else if (region === 19) {
          r = 182;
          g = 144;
          b = 68; // #b69044 golden savanna plains
        } else if (region === 18) {
          r = 140;
          g = 130;
          b = 114; // #8c8272
        } else if (region === 17) {
          r = 52;
          g = 70;
          b = 32; // #344620
        } else if (region === 16) {
          r = 58;
          g = 122;
          b = 56; // #3a7a38
        } else if (region === 15) {
          r = 165;
          g = 88;
          b = 58; // #a5583a
        } else if (region === 14) {
          r = 204;
          g = 156;
          b = 86; // #cc9c56
        } else if (region === 13) {
          r = 139;
          g = 121;
          b = 71; // #8b7947
        } else if (region === 12) {
          r = 126;
          g = 201;
          b = 234; // #7ec9ea
        } else if (region === 11) {
          r = 211;
          g = 229;
          b = 242; // #d3e5f2
        } else if (region === 10) {
          r = 98;
          g = 125;
          b = 118; // #627d76
        } else if (alt >= 460) {
          r = 139;
          g = 153;
          b = 168; // #8b99a8
        } else if (alt >= 260) {
          r = 85;
          g = 99;
          b = 112; // #556370
        } else if (alt >= 55) {
          r = 28;
          g = 59;
          b = 37; // #1c3b25
        } else {
          r = 34;
          g = 56;
          b = 31; // #22381f
        }
      }

      baseRgba[o] = r;
      baseRgba[o + 1] = g;
      baseRgba[o + 2] = b;
      baseRgba[o + 3] = 255;
    }
  }

  return { mw, mh, mmW, mmH, baseRgba, maskRgba };
}

/**
 * Combined single-pass rasterizer for the background Worker: computes coast metric,
 * altitude, shoreline, and biome region once per grid cell to produce BOTH the world
 * terrain overview and the minimap base + land-mask images in ~half the CPU time.
 */
export function renderOverviewAndMinimapRgba(biomeSystem: WorldBiomeSystem): {
  ow: number;
  oh: number;
  mw: number;
  mh: number;
  mmW: number;
  mmH: number;
  overviewRgba: Uint8ClampedArray;
  baseRgba: Uint8ClampedArray;
  maskRgba: Uint8ClampedArray;
} {
  const bounds = WORLD_GEOGRAPHY_CONFIG.bounds;
  const { step, ow, oh } = getOverviewDimensions();
  const { mmW, mmH, mw, mh } = getMinimapBaseDimensions();

  const totalOverviewPixels = ow * oh;
  const overviewRgba = new Uint8ClampedArray(totalOverviewPixels * 4);
  const baseRgba = new Uint8ClampedArray(mw * mh * 4);
  const maskRgba = new Uint8ClampedArray(mw * mh * 4);
  const altBuf = new Float32Array(totalOverviewPixels);
  altBuf.fill(-1);
  const shadeMask = new Uint8Array(totalOverviewPixels);

  for (let y = 0; y < oh; y++) {
    const wy = bounds.worldMinY + (y + 0.5) * step;
    const rowIdx = y * ow;
    const ovRowOff = rowIdx * 4;
    const inMinimapY = y < mh;
    const mmRowOff = inMinimapY ? y * mw * 4 : 0;

    for (let x = 0; x < ow; x++) {
      const wx = bounds.worldMinX + (x + 0.5) * step;
      const m = biomeSystem.coastMetricFast(wx, wy);

      let ovR: number;
      let ovG: number;
      let ovB: number;
      let mmR: number;
      let mmG: number;
      let mmB: number;
      const inMinimap = inMinimapY && x < mw;

      if (m < -60) {
        ovR = 10;
        ovG = 35;
        ovB = 56;
        mmR = 9;
        mmG = 31;
        mmB = 51;
      } else if (m < 40) {
        ovR = 17;
        ovG = 53;
        ovB = 79;
        mmR = 17;
        mmG = 52;
        mmB = 78;
      } else if (m < 130) {
        const shore = biomeSystem.shoreKindAt(wx, wy);
        if (shore === 'snow') {
          ovR = 169;
          ovG = 196;
          ovB = 214;
          mmR = 168;
          mmG = 194;
          mmB = 212;
        } else if (shore === 'desert') {
          ovR = 204;
          ovG = 160;
          ovB = 93;
          mmR = 200;
          mmG = 155;
          mmB = 88;
        } else if (shore === 'rock') {
          ovR = 83;
          ovG = 91;
          ovB = 99;
          mmR = 85;
          mmG = 94;
          mmB = 103;
        } else {
          ovR = 138;
          ovG = 116;
          ovB = 77;
          mmR = 138;
          mmG = 116;
          mmB = 77;
        }
      } else {
        const alt = biomeSystem.elevationAt(wx, wy, m);
        const pixIdx = rowIdx + x;
        altBuf[pixIdx] = alt;
        const region = biomeSystem.regionAt(wx, wy, m, alt);

        const rgb = REGION_OVERVIEW_RGB[region] ?? REGION_OVERVIEW_RGB[0];
        ovR = rgb[0];
        ovG = rgb[1];
        ovB = rgb[2];
        if ((region >= 7 && region !== 12 && region !== 16) || region === 17 || region === 18 || region === 19 || region === 20) {
          shadeMask[pixIdx] = 1;
        }

        if (region === 20) {
          mmR = 124;
          mmG = 108;
          mmB = 56;
        } else if (region === 19) {
          mmR = 182;
          mmG = 144;
          mmB = 68;
        } else if (region === 18) {
          mmR = 140;
          mmG = 130;
          mmB = 114;
        } else if (region === 17) {
          mmR = 52;
          mmG = 70;
          mmB = 32;
        } else if (region === 16) {
          mmR = 58;
          mmG = 122;
          mmB = 56;
        } else if (region === 15) {
          mmR = 165;
          mmG = 88;
          mmB = 58;
        } else if (region === 14) {
          mmR = 204;
          mmG = 156;
          mmB = 86;
        } else if (region === 13) {
          mmR = 139;
          mmG = 121;
          mmB = 71;
        } else if (region === 12) {
          mmR = 126;
          mmG = 201;
          mmB = 234;
        } else if (region === 11) {
          mmR = 211;
          mmG = 229;
          mmB = 242;
        } else if (region === 10) {
          mmR = 98;
          mmG = 125;
          mmB = 118;
        } else if (alt >= 460) {
          mmR = 139;
          mmG = 153;
          mmB = 168;
        } else if (alt >= 260) {
          mmR = 85;
          mmG = 99;
          mmB = 112;
        } else if (alt >= 55) {
          mmR = 28;
          mmG = 59;
          mmB = 37;
        } else {
          mmR = 34;
          mmG = 56;
          mmB = 31;
        }
      }

      const oo = ovRowOff + x * 4;
      overviewRgba[oo] = ovR;
      overviewRgba[oo + 1] = ovG;
      overviewRgba[oo + 2] = ovB;
      overviewRgba[oo + 3] = 255;

      if (inMinimap) {
        const mo = mmRowOff + x * 4;
        baseRgba[mo] = mmR;
        baseRgba[mo + 1] = mmG;
        baseRgba[mo + 2] = mmB;
        baseRgba[mo + 3] = 255;
        if (m >= 40) {
          maskRgba[mo] = 255;
          maskRgba[mo + 1] = 255;
          maskRgba[mo + 2] = 255;
          maskRgba[mo + 3] = 255;
        }
      }
    }
  }

  const invTwoStep = 1 / (2 * step);
  const gradeScale = WORLD_GEOGRAPHY_CONFIG.alpineGradeScale;
  for (let y = 0; y < oh; y++) {
    const rowIdx = y * ow;
    for (let x = 0; x < ow; x++) {
      const idx = rowIdx + x;
      if (shadeMask[idx] === 0) continue;
      const a0 = altBuf[idx];
      const axR = x + 1 < ow ? (altBuf[idx + 1] >= 0 ? altBuf[idx + 1] : 0) : a0;
      const axL = x > 0 ? (altBuf[idx - 1] >= 0 ? altBuf[idx - 1] : 0) : a0;
      const ayD = y + 1 < oh ? (altBuf[idx + ow] >= 0 ? altBuf[idx + ow] : 0) : a0;
      const ayU = y > 0 ? (altBuf[idx - ow] >= 0 ? altBuf[idx - ow] : 0) : a0;
      const dhdx = (axR - axL) * invTwoStep;
      const dhdy = (ayD - ayU) * invTwoStep;
      const slopePercent = Math.sqrt(dhdx * dhdx + dhdy * dhdy) * gradeScale * 100;
      if (slopePercent > 1.5) {
        const dot = (dhdx * 0.707 + dhdy * 0.707) * 16.2;
        const shade = Math.max(-0.55, Math.min(0.55, dot * 3.8));
        const f = 1 + shade;
        const o = idx * 4;
        overviewRgba[o] = Math.max(0, Math.min(255, Math.round(overviewRgba[o] * f)));
        overviewRgba[o + 1] = Math.max(0, Math.min(255, Math.round(overviewRgba[o + 1] * f)));
        overviewRgba[o + 2] = Math.max(0, Math.min(255, Math.round(overviewRgba[o + 2] * f)));
      }
    }
  }

  return { ow, oh, mw, mh, mmW, mmH, overviewRgba, baseRgba, maskRgba };
}
