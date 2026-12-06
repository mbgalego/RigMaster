/// <reference lib="webworker" />

import { WorldBiomeSystem } from './WorldBiomeSystem';
import {
  renderOverviewAndMinimapRgba,
  type LandPatchRect,
} from './worldOverviewMath';

interface WorkerRequest {
  sig: string;
  seed: number;
  landPatches: LandPatchRect[];
}

async function encodePngBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.convertToBlob !== 'function') return null;
  const imgData = new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, width, height);
  ctx.putImageData(imgData, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { sig, seed, landPatches } = ev.data;
  try {
    const biomeSystem = new WorldBiomeSystem(seed);
    biomeSystem.setLandPatches(landPatches);

    const res = renderOverviewAndMinimapRgba(biomeSystem);

    if (typeof OffscreenCanvas !== 'undefined') {
      const [overviewBlob, minimapBlob, maskBlob] = await Promise.all([
        encodePngBlob(res.overviewRgba, res.ow, res.oh),
        encodePngBlob(res.baseRgba, res.mw, res.mh),
        encodePngBlob(res.maskRgba, res.mw, res.mh),
      ]);
      if (overviewBlob && minimapBlob && maskBlob) {
        self.postMessage({
          ok: true,
          sig,
          format: 'blob',
          ow: res.ow,
          oh: res.oh,
          mw: res.mw,
          mh: res.mh,
          mmW: res.mmW,
          mmH: res.mmH,
          overviewBlob,
          minimapBlob,
          maskBlob,
        });
        return;
      }
    }

    const ovBuf = res.overviewRgba.buffer as ArrayBuffer;
    const mmBuf = res.baseRgba.buffer as ArrayBuffer;
    const maskBuf = res.maskRgba.buffer as ArrayBuffer;
    self.postMessage(
      {
        ok: true,
        sig,
        format: 'rgba',
        ow: res.ow,
        oh: res.oh,
        mw: res.mw,
        mh: res.mh,
        mmW: res.mmW,
        mmH: res.mmH,
        overviewBuffer: ovBuf,
        minimapBuffer: mmBuf,
        maskBuffer: maskBuf,
      },
      [ovBuf, mmBuf, maskBuf],
    );
  } catch (err) {
    self.postMessage({
      ok: false,
      sig,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
