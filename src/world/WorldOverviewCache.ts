import { WorldBiomeSystem } from './WorldBiomeSystem';
import {
  computeWorldOverviewSignature,
  renderOverviewAndMinimapRgba,
  type LandPatchRect,
} from './worldOverviewMath';

export interface WorldOverviewReadyResult {
  sig: string;
  ow: number;
  oh: number;
  mw: number;
  mh: number;
  mmW: number;
  mmH: number;
  overviewSource: CanvasImageSource;
  minimapSource: CanvasImageSource;
  maskSource: CanvasImageSource;
}

interface StoredOverviewRecord {
  sig: string;
  ow: number;
  oh: number;
  mw: number;
  mh: number;
  mmW: number;
  mmH: number;
  overviewBlob: Blob;
  minimapBlob: Blob;
  maskBlob: Blob;
  updatedAt: number;
}

type WorkerResponse =
  | {
      ok: true;
      sig: string;
      format: 'blob';
      ow: number;
      oh: number;
      mw: number;
      mh: number;
      mmW: number;
      mmH: number;
      overviewBlob: Blob;
      minimapBlob: Blob;
      maskBlob: Blob;
    }
  | {
      ok: true;
      sig: string;
      format: 'rgba';
      ow: number;
      oh: number;
      mw: number;
      mh: number;
      mmW: number;
      mmH: number;
      overviewBuffer: ArrayBuffer;
      minimapBuffer: ArrayBuffer;
      maskBuffer: ArrayBuffer;
    }
  | {
      ok: false;
      sig: string;
      error: string;
    };

const DB_NAME = 'rigworld_overview_cache';
const STORE_NAME = 'overviews';
const DB_VERSION = 1;

const readyBySig = new Map<string, WorldOverviewReadyResult>();
const pendingBySig = new Map<string, Promise<WorldOverviewReadyResult | null>>();
const listenersBySig = new Map<string, Set<(res: WorldOverviewReadyResult) => void>>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'sig' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredRecord(sig: string): Promise<StoredOverviewRecord | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(sig);
      req.onsuccess = () => {
        const val = req.result as StoredOverviewRecord | undefined;
        if (
          val &&
          val.sig === sig &&
          val.overviewBlob instanceof Blob &&
          val.minimapBlob instanceof Blob &&
          val.maskBlob instanceof Blob
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeStoredRecord(rec: StoredOverviewRecord): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        const keys = keysReq.result ?? [];
        for (const k of keys) {
          if (k !== rec.sig) store.delete(k);
        }
        store.put(rec);
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function decodeBlobToSource(blob: Blob): Promise<CanvasImageSource | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob);
    } catch {
      // Fallback below
    }
  }
  if (typeof URL === 'undefined' || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function rgbaArrayToCanvas(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  try {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    if (typeof ImageData === 'function') {
      const imgData = new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, w, h);
      ctx.putImageData(imgData, 0, 0);
    } else if (typeof ctx.createImageData === 'function') {
      const imgData = ctx.createImageData(w, h);
      imgData.data.set(rgba);
      ctx.putImageData(imgData, 0, 0);
    } else {
      return null;
    }
    return c;
  } catch {
    return null;
  }
}

function encodeCanvasPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  if (typeof canvas.toBlob !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

function persistCanvasResult(
  res: WorldOverviewReadyResult,
  ovCanvas: HTMLCanvasElement,
  mmCanvas: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
): void {
  void Promise.all([
    encodeCanvasPngBlob(ovCanvas),
    encodeCanvasPngBlob(mmCanvas),
    encodeCanvasPngBlob(maskCanvas),
  ])
    .then(([overviewBlob, minimapBlob, maskBlob]) => {
      if (overviewBlob && minimapBlob && maskBlob) {
        return writeStoredRecord({
          sig: res.sig,
          ow: res.ow,
          oh: res.oh,
          mw: res.mw,
          mh: res.mh,
          mmW: res.mmW,
          mmH: res.mmH,
          overviewBlob,
          minimapBlob,
          maskBlob,
          updatedAt: Date.now(),
        });
      }
      return undefined;
    })
    .catch(() => undefined);
}

function runWorkerCompute(
  sig: string,
  seed: number,
  landPatches: ReadonlyArray<LandPatchRect>,
): Promise<WorkerResponse | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    let worker: Worker | null = null;
    const finish = (val: WorkerResponse | null) => {
      if (settled) return;
      settled = true;
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // noop
        }
        worker = null;
      }
      resolve(val);
    };
    try {
      worker = new Worker(new URL('./worldOverview.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent<WorkerResponse>) => finish(ev.data);
      worker.onerror = () => finish(null);
      worker.postMessage({
        sig,
        seed,
        landPatches: landPatches.map((p) => ({ x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1 })),
      });
    } catch {
      finish(null);
    }
  });
}

function notifyListeners(res: WorldOverviewReadyResult): void {
  const set = listenersBySig.get(res.sig);
  if (!set || set.size === 0) return;
  listenersBySig.delete(res.sig);
  for (const cb of Array.from(set)) {
    try {
      cb(res);
    } catch {
      // Listener errors should never break cache notifications
    }
  }
}

function buildMainThreadFallback(
  sig: string,
  seed: number,
  landPatches: ReadonlyArray<LandPatchRect>,
): WorldOverviewReadyResult | null {
  try {
    const biomeSystem = new WorldBiomeSystem(seed);
    biomeSystem.setLandPatches(landPatches.map((p) => ({ ...p })));
    const raster = renderOverviewAndMinimapRgba(biomeSystem);

    const ovCanvas = rgbaArrayToCanvas(raster.overviewRgba, raster.ow, raster.oh);
    const mmCanvas = rgbaArrayToCanvas(raster.baseRgba, raster.mw, raster.mh);
    const maskCanvas = rgbaArrayToCanvas(raster.maskRgba, raster.mw, raster.mh);
    if (!ovCanvas || !mmCanvas || !maskCanvas) return null;

    const res: WorldOverviewReadyResult = {
      sig,
      ow: raster.ow,
      oh: raster.oh,
      mw: raster.mw,
      mh: raster.mh,
      mmW: raster.mmW,
      mmH: raster.mmH,
      overviewSource: ovCanvas,
      minimapSource: mmCanvas,
      maskSource: maskCanvas,
    };
    readyBySig.set(sig, res);
    notifyListeners(res);
    persistCanvasResult(res, ovCanvas, mmCanvas, maskCanvas);
    return res;
  } catch {
    return null;
  }
}

async function resolveOverviewPipeline(
  sig: string,
  seed: number,
  landPatches: ReadonlyArray<LandPatchRect>,
): Promise<WorldOverviewReadyResult | null> {
  try {
    // 1. Check IndexedDB first (warm reload fast-path: ~5-15 ms)
    const cached = await readStoredRecord(sig);
    if (cached) {
      const [overviewSource, minimapSource, maskSource] = await Promise.all([
        decodeBlobToSource(cached.overviewBlob),
        decodeBlobToSource(cached.minimapBlob),
        decodeBlobToSource(cached.maskBlob),
      ]);
      if (overviewSource && minimapSource && maskSource) {
        const res: WorldOverviewReadyResult = {
          sig,
          ow: cached.ow,
          oh: cached.oh,
          mw: cached.mw,
          mh: cached.mh,
          mmW: cached.mmW,
          mmH: cached.mmH,
          overviewSource,
          minimapSource,
          maskSource,
        };
        readyBySig.set(sig, res);
        notifyListeners(res);
        return res;
      }
    }

    // 2. Compute off the main thread in Web Worker (zero main-thread freeze on 1st load)
    const workerRes = await runWorkerCompute(sig, seed, landPatches);
    if (workerRes && workerRes.ok) {
      if (workerRes.format === 'blob') {
        const [overviewSource, minimapSource, maskSource] = await Promise.all([
          decodeBlobToSource(workerRes.overviewBlob),
          decodeBlobToSource(workerRes.minimapBlob),
          decodeBlobToSource(workerRes.maskBlob),
        ]);
        if (overviewSource && minimapSource && maskSource) {
          const res: WorldOverviewReadyResult = {
            sig,
            ow: workerRes.ow,
            oh: workerRes.oh,
            mw: workerRes.mw,
            mh: workerRes.mh,
            mmW: workerRes.mmW,
            mmH: workerRes.mmH,
            overviewSource,
            minimapSource,
            maskSource,
          };
          readyBySig.set(sig, res);
          notifyListeners(res);

          // Persist asynchronously in background
          void writeStoredRecord({
            sig,
            ow: workerRes.ow,
            oh: workerRes.oh,
            mw: workerRes.mw,
            mh: workerRes.mh,
            mmW: workerRes.mmW,
            mmH: workerRes.mmH,
            overviewBlob: workerRes.overviewBlob,
            minimapBlob: workerRes.minimapBlob,
            maskBlob: workerRes.maskBlob,
            updatedAt: Date.now(),
          });
          return res;
        }
      } else {
        const ovCanvas = rgbaArrayToCanvas(
          new Uint8ClampedArray(workerRes.overviewBuffer),
          workerRes.ow,
          workerRes.oh,
        );
        const mmCanvas = rgbaArrayToCanvas(
          new Uint8ClampedArray(workerRes.minimapBuffer),
          workerRes.mw,
          workerRes.mh,
        );
        const maskCanvas = rgbaArrayToCanvas(
          new Uint8ClampedArray(workerRes.maskBuffer),
          workerRes.mw,
          workerRes.mh,
        );
        if (ovCanvas && mmCanvas && maskCanvas) {
          const res: WorldOverviewReadyResult = {
            sig,
            ow: workerRes.ow,
            oh: workerRes.oh,
            mw: workerRes.mw,
            mh: workerRes.mh,
            mmW: workerRes.mmW,
            mmH: workerRes.mmH,
            overviewSource: ovCanvas,
            minimapSource: mmCanvas,
            maskSource: maskCanvas,
          };
          readyBySig.set(sig, res);
          notifyListeners(res);
          persistCanvasResult(res, ovCanvas, mmCanvas, maskCanvas);
          return res;
        }
      }
    }

    // 3. Synchronous main-thread fallback whenever Worker is unavailable, fails, or decode fails
    return buildMainThreadFallback(sig, seed, landPatches);
  } catch {
    return buildMainThreadFallback(sig, seed, landPatches);
  } finally {
    pendingBySig.delete(sig);
    // Drop any unfulfilled listeners if fallback itself cannot allocate canvases (e.g. DOM-less runtime)
    listenersBySig.delete(sig);
  }
}

export const WorldOverviewCache = {
  getSignature(seed: number, landPatches: ReadonlyArray<LandPatchRect>): string {
    return computeWorldOverviewSignature(seed, landPatches);
  },

  prewarm(seed: number, landPatches: ReadonlyArray<LandPatchRect>): string {
    const sig = computeWorldOverviewSignature(seed, landPatches);
    if (typeof window === 'undefined' && typeof document === 'undefined') return sig;
    if (readyBySig.has(sig) || pendingBySig.has(sig)) return sig;
    const task = resolveOverviewPipeline(sig, seed, landPatches).catch(() => null);
    pendingBySig.set(sig, task);
    return sig;
  },

  getPending(sig: string): Promise<WorldOverviewReadyResult | null> | null {
    return pendingBySig.get(sig) ?? null;
  },

  getReady(sig: string): WorldOverviewReadyResult | null {
    return readyBySig.get(sig) ?? null;
  },

  subscribe(sig: string, cb: (res: WorldOverviewReadyResult) => void): () => void {
    const ready = readyBySig.get(sig);
    if (ready) {
      cb(ready);
      return () => {};
    }
    let set = listenersBySig.get(sig);
    if (!set) {
      set = new Set();
      listenersBySig.set(sig, set);
    }
    set.add(cb);
    return () => {
      const cur = listenersBySig.get(sig);
      if (cur) {
        cur.delete(cb);
        if (cur.size === 0) listenersBySig.delete(sig);
      }
    };
  },

  resetForTests(): void {
    readyBySig.clear();
    pendingBySig.clear();
    listenersBySig.clear();
  },
};
