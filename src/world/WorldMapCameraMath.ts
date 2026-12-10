import { WORLD_GEOGRAPHY_CONFIG } from './WorldGeographyConfig';

export interface WorldMapBounds {
  worldMinX: number;
  worldMinY: number;
  worldSpanW: number;
  worldSpanH: number;
}

export interface WorldMapCamera {
  zoom: number;
  centerX: number;
  centerY: number;
}

export const WORLD_MAP_MIN_ZOOM = 1;
export const WORLD_MAP_MAX_ZOOM = 48;
/** Target horizontal world span (~14 km, matching original island scale) when zooming to locate the active truck. */
export const WORLD_MAP_LOCATE_TARGET_SPAN_W = 14000;

export const DEFAULT_WORLD_MAP_BOUNDS: WorldMapBounds = {
  worldMinX: WORLD_GEOGRAPHY_CONFIG.bounds.worldMinX,
  worldMinY: WORLD_GEOGRAPHY_CONFIG.bounds.worldMinY,
  worldSpanW: WORLD_GEOGRAPHY_CONFIG.bounds.worldW - WORLD_GEOGRAPHY_CONFIG.bounds.worldMinX,
  worldSpanH: WORLD_GEOGRAPHY_CONFIG.bounds.worldH - WORLD_GEOGRAPHY_CONFIG.bounds.worldMinY,
};

export const DEFAULT_WORLD_MAP_CAMERA: WorldMapCamera = {
  zoom: WORLD_MAP_MIN_ZOOM,
  centerX: DEFAULT_WORLD_MAP_BOUNDS.worldMinX + DEFAULT_WORLD_MAP_BOUNDS.worldSpanW / 2,
  centerY: DEFAULT_WORLD_MAP_BOUNDS.worldMinY + DEFAULT_WORLD_MAP_BOUNDS.worldSpanH / 2,
};

export function getTruckLocateZoom(bounds: WorldMapBounds = DEFAULT_WORLD_MAP_BOUNDS): number {
  return Math.min(
    WORLD_MAP_MAX_ZOOM,
    Math.max(12, Math.round(bounds.worldSpanW / WORLD_MAP_LOCATE_TARGET_SPAN_W)),
  );
}

export function clampWorldMapCamera(
  zoom: number,
  centerX: number,
  centerY: number,
  bounds: WorldMapBounds = DEFAULT_WORLD_MAP_BOUNDS,
): WorldMapCamera {
  const z = Math.max(WORLD_MAP_MIN_ZOOM, Math.min(WORLD_MAP_MAX_ZOOM, zoom));
  const halfW = bounds.worldSpanW / (2 * z);
  const halfH = bounds.worldSpanH / (2 * z);
  const minCx = bounds.worldMinX + halfW;
  const maxCx = bounds.worldMinX + bounds.worldSpanW - halfW;
  const minCy = bounds.worldMinY + halfH;
  const maxCy = bounds.worldMinY + bounds.worldSpanH - halfH;
  const fallbackCx = bounds.worldMinX + bounds.worldSpanW / 2;
  const fallbackCy = bounds.worldMinY + bounds.worldSpanH / 2;
  return {
    zoom: z,
    centerX: minCx <= maxCx ? Math.max(minCx, Math.min(maxCx, centerX)) : fallbackCx,
    centerY: minCy <= maxCy ? Math.max(minCy, Math.min(maxCy, centerY)) : fallbackCy,
  };
}

export function computeLocateTruckCamera(
  currentZoom: number,
  truckX: number,
  truckY: number,
  bounds: WorldMapBounds = DEFAULT_WORLD_MAP_BOUNDS,
): WorldMapCamera {
  const targetZoom = Math.max(currentZoom, getTruckLocateZoom(bounds));
  return clampWorldMapCamera(targetZoom, truckX, truckY, bounds);
}
