import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cloud, Crosshair, MapPin, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { GarageSystem, type HubId } from '../systems/GarageSystem';
import type { GameMode } from '../systems/ReputationSystem';
import { WeatherSystem } from '../systems/WeatherSystem';
import type { ActiveMissionState, MissionNavTarget } from '../systems/MissionSystem';
import type { ExamStatus } from '../systems/LicenseSystem';
import type { ExamNavTarget } from '../systems/ExamController';
import {
  formatGpsDistance,
  type GpsHudState,
  type GpsPoiCategory,
} from '../systems/GpsSystem';
import { FERRY_ROUTES, FERRY_TERMINAL_CATALOG } from '../systems/FerrySystem';
import { World } from '../world/World';
import { TERRAIN_PAINT_MAP, isWaterPaintMaterial } from '../world/WorldTerrain';
import { RoadNetwork } from '../systems/RoadNetwork';
import type { MainScene } from '../scenes/MainScene';

interface WorldMapModalProps {
  open: boolean;
  onClose: () => void;
  scene: MainScene | null;
  gameMode: GameMode;
  activeTruckId: string;
  activeTruckPos: { x: number; y: number; angle: number };
  speedKmh: number;
  hubReputation: Record<HubId, number>;
  activeMission: ActiveMissionState | null;
  missionNavTarget: MissionNavTarget | null;
  activeExam?: ExamStatus | null;
  examNavTarget?: ExamNavTarget | null;
  gps?: GpsHudState | null;
  initialFocusTruckId?: string | null;
  initialFocusPoint?: { x: number; y: number; zoom?: number } | null;
  initialPoiFilter?: 'all' | GpsPoiCategory;
  onSwapTruck?: (truckId: string, remoteSandbox: boolean) => void;
  onSetGpsDestination: (dest: {
    x: number;
    y: number;
    label: string;
    subtitle?: string;
    kind?: 'manual_pin' | 'poi';
    colorHex?: number;
    poiId?: string;
  }) => void;
  onCancelGps: () => void;
  onResumeAutoGps: () => void;
}

const WORLD_MIN_X = World.WORLD_MIN_X;
const WORLD_MIN_Y = World.WORLD_MIN_Y;
const WORLD_SPAN_W = World.WORLD_SPAN_W;
const WORLD_SPAN_H = World.WORLD_SPAN_H;
const MIN_ZOOM = 1;
const MAX_ZOOM = 28;

interface MapCamera {
  zoom: number;
  centerX: number;
  centerY: number;
}

const DEFAULT_CAMERA: MapCamera = {
  zoom: 1,
  centerX: WORLD_MIN_X + WORLD_SPAN_W / 2,
  centerY: WORLD_MIN_Y + WORLD_SPAN_H / 2,
};

function clampCamera(zoom: number, centerX: number, centerY: number): MapCamera {
  const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
  const halfW = WORLD_SPAN_W / (2 * z);
  const halfH = WORLD_SPAN_H / (2 * z);
  const minCx = WORLD_MIN_X + halfW;
  const maxCx = WORLD_MIN_X + WORLD_SPAN_W - halfW;
  const minCy = WORLD_MIN_Y + halfH;
  const maxCy = WORLD_MIN_Y + WORLD_SPAN_H - halfH;
  return {
    zoom: z,
    centerX: minCx <= maxCx ? Math.max(minCx, Math.min(maxCx, centerX)) : DEFAULT_CAMERA.centerX,
    centerY: minCy <= maxCy ? Math.max(minCy, Math.min(maxCy, centerY)) : DEFAULT_CAMERA.centerY,
  };
}

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  open,
  onClose,
  scene,
  activeTruckId,
  activeTruckPos,
  hubReputation,
  activeMission,
  missionNavTarget,
  activeExam,
  examNavTarget,
  gps,
  initialFocusPoint,
  initialPoiFilter,
  onSetGpsDestination,
  onCancelGps,
  onResumeAutoGps,
}) => {
  const [camera, setCamera] = useState<MapCamera>(DEFAULT_CAMERA);
  const [isDragging, setIsDragging] = useState(false);
  const [showWeatherRadar, setShowWeatherRadar] = useState(true);
  const [weatherTick, setWeatherTick] = useState(0);
  const [hasOpened, setHasOpened] = useState(open);
  const [sidebarTab, setSidebarTab] = useState<'destinations' | 'legend'>('destinations');
  const [poiFilter, setPoiFilter] = useState<'all' | GpsPoiCategory>('all');
  const [gpsTick, setGpsTick] = useState(0);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const staticTerrainCacheRef = useRef<{
    cw: number;
    ch: number;
    baseCanvas: HTMLCanvasElement;
    landMaskCanvas: HTMLCanvasElement;
  } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    startCenterX: number;
    startCenterY: number;
    moved: boolean;
  } | null>(null);
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    worldX: number;
    worldY: number;
  } | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    if (open) {
      setHasOpened(true);
      if (initialPoiFilter) {
        setPoiFilter(initialPoiFilter === 'fleet' ? 'all' : initialPoiFilter);
        setSidebarTab('destinations');
      }
      if (initialFocusPoint) {
        setCamera(clampCamera(initialFocusPoint.zoom ?? 2.6, initialFocusPoint.x, initialFocusPoint.y));
      } else {
        setCamera(DEFAULT_CAMERA);
      }
      pointersRef.current.clear();
      dragStateRef.current = null;
      pinchStartRef.current = null;
      setIsDragging(false);
    }
  }, [open, initialFocusPoint, initialPoiFilter]);

  const [hubsVersion, setHubsVersion] = useState(0);
  useEffect(() => GarageSystem.getInstance().subscribe(() => setHubsVersion((v) => v + 1)), []);

  // Subscribe to throttled weather cell pushes while the Strategic World Map is open
  useEffect(() => {
    if (!open) return;
    setWeatherTick((t) => t + 1);
    return WeatherSystem.getInstance().subscribeCells(() => setWeatherTick((t) => t + 1));
  }, [open]);

  const weatherSys = WeatherSystem.getInstance();
  const weatherRadarActive = showWeatherRadar && weatherSys.isDynamicEnabled();
  const weatherCells = useMemo(
    () => (open && weatherRadarActive ? weatherSys.getCells().map((c) => ({ ...c })) : []),
    [open, weatherRadarActive, weatherTick],
  );
  const activeForcedWeather = GarageSystem.getInstance().getActiveModifier();

  const hubs = useMemo(() => GarageSystem.getInstance().getHubs(), [open, hubsVersion]);

  const worldVersion = open && scene?.world ? scene.world.version : -1;
  const roadVersion = open && scene?.world?.roads ? scene.world.roads.version : -1;
  const roadPaths = useMemo(() => {
    if (!open || !scene?.world?.roads) return [];
    const roads = scene.world.roads.roads ?? [];
    return roads.map((r) => {
      const pts = r.points ?? [];
      if (pts.length < 2) return null;
      const lanesPerDir = r.lanesPerDir ?? 1;
      const isConvergedHighway =
        lanesPerDir >= 2 && !r.closed && r.surface !== 'dirt' && r.surface !== 'desert_sand';
      if (isConvergedHighway) {
        const samples = RoadNetwork.sampleRoadWithConvergence(r, 70, roads);
        if (samples.length >= 2) {
          const leftPts: string[] = [];
          const rightPts: string[] = [];
          const multiSegs: string[] = [];
          let multiOpen = false;
          let maxW = 0;
          const nominalW = Math.max(
            samples.reduce((m, sp) => (sp.w > m ? sp.w : m), 0),
            r.oneWay ? (lanesPerDir === 3 ? 208 : 144) : (lanesPerDir === 3 ? 336 : 240),
          );
          const laneW = Math.max(14, (nominalW * 0.5 - 11) / lanesPerDir);
          for (let i = 0; i < samples.length; i++) {
            const p = samples[i];
            if (p.w > maxW) maxW = p.w;
            const hw = p.w * 0.5;
            const nx = -p.ty * hw;
            const ny = p.tx * hw;
            const rx = Math.round(p.x);
            const ry = Math.round(p.y);
            leftPts.push(`${i === 0 ? 'M' : 'L'}${Math.round(p.x + nx)} ${Math.round(p.y + ny)}`);
            rightPts.push(`L${Math.round(p.x - nx)} ${Math.round(p.y - ny)}`);
            const usable = Math.max(0, hw - 11);
            if (!r.oneWay && usable >= 1.32 * laneW) {
              multiSegs.push(`${multiOpen ? 'L' : 'M'}${rx} ${ry}`);
              multiOpen = true;
            } else {
              multiOpen = false;
            }
          }
          rightPts.reverse();
          const areaD = `${leftPts.join(' ')} ${rightPts.join(' ')} Z`;
          const centerD = samples
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${Math.round(p.x)} ${Math.round(p.y)}`)
            .join(' ');
          return {
            id: r.id,
            d: centerD,
            areaD,
            multiD: multiSegs.length >= 2 ? multiSegs.join(' ') : null,
            surface: r.surface,
            layer: r.layer ?? 0,
            lanesPerDir,
            oneWay: Boolean(r.oneWay),
            width: Math.max(90, maxW),
          };
        }
      }
      const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${Math.round(p.x)} ${Math.round(p.y)}`).join(' ');
      return {
        id: r.id,
        d,
        areaD: null as string | null,
        multiD: null as string | null,
        surface: r.surface,
        layer: r.layer ?? 0,
        lanesPerDir,
        oneWay: Boolean(r.oneWay),
        width: Math.max(90, pts.reduce((m, p) => Math.max(m, p.w ?? 0), 0)),
      };
    }).filter((x): x is NonNullable<typeof x> => x !== null);
  }, [open, scene, roadVersion]);

  const repairBays = useMemo(
    () => (open && scene?.world?.objects ? scene.world.objects.repairBays : []),
    [open, scene],
  );

  const drivingSchoolZones = useMemo(
    () => (open && scene?.world?.objects ? scene.world.objects.drivingSchoolZones : []),
    [open, scene],
  );

  const hubDispatchZones = useMemo(
    () => (open && scene?.world?.objects ? scene.world.objects.hubDispatchZones : []),
    [open, scene],
  );

  const dealershipZones = useMemo(
    () => (open && scene?.world?.objects ? scene.world.objects.dealershipZones : []),
    [open, scene],
  );

  const ferryBerths = useMemo(
    () => (open && scene?.world?.objects ? scene.world.objects.ferryBerths : []),
    [open, scene],
  );

  const ferryRouteLines = useMemo(() => {
    if (!open || ferryBerths.length === 0) return [];
    const byId = new Map(ferryBerths.map((b) => [b.terminalId, b]));
    return FERRY_ROUTES.map((r) => {
      const a = byId.get(r.from);
      const b = byId.get(r.to);
      if (!a || !b) return null;
      // Gentle ocean arc control point perpendicular to straight chord so sea lanes curve cleanly over water
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const curveMap: Record<string, number> = {
        shipyard_atlantic: -0.18,
        shipyard_arctic: -0.14,
        downtown_desert: 0.14,
        arctic_desert_fjord: -0.22,
        shipyard_frost: -0.08,
        arctic_frost: -0.14,
        desert_dunes: 0.08,
        downtown_dunes: 0.15,
        shipyard_emerald: -0.16,
        downtown_emerald: 0.14,
        downtown_south_island: -0.07,
        atlantic_south_island: -0.11,
        atlantic_emerald: -0.1,
        south_island_dunes: 0.12,
        emerald_frost: -0.18,
      };
      const curveSign = curveMap[r.id] ?? 0.08;
      const cx = mx - (dy / len) * (len * curveSign);
      const cy = my + (dx / len) * (len * curveSign);
      return {
        id: r.id,
        d: `M${Math.round(a.x)} ${Math.round(a.y)} Q${Math.round(cx)} ${Math.round(cy)} ${Math.round(b.x)} ${Math.round(b.y)}`,
      };
    }).filter((x): x is NonNullable<typeof x> => x !== null);
  }, [open, ferryBerths]);

  const gasPumps = useMemo(
    () =>
      open && scene?.world?.objects
        ? scene.world.objects.objects.filter((o) => o.type === 'gas_pump')
        : [],
    [open, scene],
  );

  const windTurbines = useMemo(
    () =>
      open && scene?.world?.objects
        ? scene.world.objects.objects.filter((o) => o.type === 'wind_turbine')
        : [],
    [open, scene],
  );

  // Live categorized POI list sorted by distance from player truck (dealerships/stands shown; fleet trucks omitted)
  const worldPois = useMemo(() => {
    if (!open || !scene) return [];
    return scene
      .getWorldPois()
      .filter((p) => p.category !== 'fleet')
      .map((p) => ({
        ...p,
        distPx: Math.hypot(p.x - activeTruckPos.x, p.y - activeTruckPos.y),
      }))
      .sort((a, b) => a.distPx - b.distPx);
  }, [open, scene, hubsVersion, activeTruckId, activeTruckPos.x, activeTruckPos.y]);

  const filteredPois = useMemo(
    () => (poiFilter === 'all' ? worldPois : worldPois.filter((p) => p.category === poiFilter)),
    [worldPois, poiFilter],
  );

  const gpsSnapshot = useMemo(() => {
    if (!open || !scene) return null;
    return scene.getGpsRouteSnapshot();
  }, [open, scene, gps, gpsTick, weatherTick]);

  const gpsRoutePathD = useMemo(() => {
    if (!gpsSnapshot?.active || gpsSnapshot.path.length < 2) return null;
    return gpsSnapshot.path
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${Math.round(p.x)} ${Math.round(p.y)}`)
      .join(' ');
  }, [gpsSnapshot]);

  // Bake procedural coastline/biomes once and composite live painted terrain strokes whenever reopened/edited
  const paintStrokeCount = open && scene?.world?.terrain ? scene.world.terrain.getPaintStrokeCount() : 0;
  const terrainBackdropUrl = useMemo(() => {
    if (!hasOpened) return null;
    const terrain = scene?.world?.terrain;
    if (!terrain || typeof document === 'undefined') return null;
    const cw = 640;
    const ch = Math.round((WORLD_SPAN_H / WORLD_SPAN_W) * cw);

    if (
      !staticTerrainCacheRef.current ||
      staticTerrainCacheRef.current.cw !== cw ||
      staticTerrainCacheRef.current.ch !== ch
    ) {
      const baseCanvas = document.createElement('canvas');
      baseCanvas.width = cw;
      baseCanvas.height = ch;
      const baseCtx = baseCanvas.getContext('2d');
      const landMaskCanvas = document.createElement('canvas');
      landMaskCanvas.width = cw;
      landMaskCanvas.height = ch;
      const maskCtx = landMaskCanvas.getContext('2d');
      if (!baseCtx || !maskCtx) return null;

      const img = baseCtx.createImageData(cw, ch);
      const maskImg = maskCtx.createImageData(cw, ch);
      const buf = img.data;
      const maskBuf = maskImg.data;
      const stepX = WORLD_SPAN_W / cw;
      const stepY = WORLD_SPAN_H / ch;

      for (let py = 0; py < ch; py++) {
        const wy = WORLD_MIN_Y + (py + 0.5) * stepY;
        for (let px = 0; px < cw; px++) {
          const wx = WORLD_MIN_X + (px + 0.5) * stepX;
          const m = terrain.coastMetric(wx, wy);
          let r = 11, g = 25, b = 39; // deep ocean
          if (m >= -90 && m < 40) {
            r = 16; g = 45; b = 68; // shallow coastal water
          } else if (m >= 40 && m < 130) {
            const shore = terrain.shoreKindAt(wx, wy);
            if (shore === 'snow') { r = 152; g = 180; b = 200; }
            else if (shore === 'desert') { r = 186; g = 144; b = 84; }
            else if (shore === 'rock') { r = 74; g = 84; b = 94; }
            else { r = 116; g = 102; b = 74; }
          } else if (m >= 130) {
            const region = terrain.regionAt(wx, wy);
            const alt = terrain.elevationAt(wx, wy);
            if (region === 18) { r = 134; g = 125; b = 110; }          // Pedreira Vale da Rocha (Open-Pit Quarry)
            else if (region === 17) { r = 46; g = 68; b = 30; }       // Mato & Heath Scrubland
            else if (region === 16) { r = 46; g = 112; b = 52; }      // Desert Oasis
            else if (region === 15) { r = 148; g = 78; b = 52; }      // Red Canyon Mesa
            else if (region === 14) { r = 182; g = 138; b = 78; }     // Golden Desert Dunes
            else if (region === 13) { r = 120; g = 104; b = 62; }     // Savanna transition
            else if (region === 12) { r = 118; g = 192; b = 228; }    // Frozen Glacial Lake
            else if (region === 11) { r = 186; g = 212; b = 230; }    // Snowfields
            else if (region === 10) { r = 82; g = 112; b = 108; }     // Tundra transition
            else if (region === 3 && wy >= 9950) { r = 38; g = 49; b = 64; } // Downtown Metropolitano
            else if (alt >= 500) { r = 84; g = 98; b = 112; }
            else if (alt >= 280) { r = 53; g = 67; b = 79; }
            else if (alt >= 55) { r = 24; g = 54; b = 42; }
            else { r = 20; g = 42; b = 52; }
            if (alt >= 60) {
              const band = Math.floor(alt / 100);
              const altR = terrain.elevationAt(wx + stepX, wy);
              const altD = terrain.elevationAt(wx, wy + stepY);
              if (Math.floor(altR / 100) !== band || Math.floor(altD / 100) !== band) {
                r = Math.min(255, r + 24);
                g = Math.min(255, g + 28);
                b = Math.min(255, b + 32);
              }
            }
          }
          const idx = (py * cw + px) * 4;
          buf[idx] = r;
          buf[idx + 1] = g;
          buf[idx + 2] = b;
          buf[idx + 3] = 255;

          const onLand = m >= 40 ? 255 : 0;
          maskBuf[idx] = 255;
          maskBuf[idx + 1] = 255;
          maskBuf[idx + 2] = 255;
          maskBuf[idx + 3] = onLand;
        }
      }
      baseCtx.putImageData(img, 0, 0);
      maskCtx.putImageData(maskImg, 0, 0);
      staticTerrainCacheRef.current = { cw, ch, baseCanvas, landMaskCanvas };
    }

    const { baseCanvas, landMaskCanvas } = staticTerrainCacheRef.current;
    const paintStrokes = terrain.getPaintStrokes();
    if (paintStrokes.length === 0) {
      return baseCanvas.toDataURL('image/png');
    }

    const outCanvas = document.createElement('canvas');
    outCanvas.width = cw;
    outCanvas.height = ch;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return baseCanvas.toDataURL('image/png');
    ctx.drawImage(baseCanvas, 0, 0);

    const scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = cw;
    scratchCanvas.height = ch;
    const sctx = scratchCanvas.getContext('2d');

    const scaleX = cw / WORLD_SPAN_W;
    const scaleY = ch / WORLD_SPAN_H;
    const scale = Math.min(scaleX, scaleY);

    const drawStroke = (target: CanvasRenderingContext2D, s: (typeof paintStrokes)[number]) => {
      if (s.points.length === 0) return;
      const color = TERRAIN_PAINT_MAP[s.material]?.minimapColor ?? '#64748b';
      const r = Math.max(0.8, s.radius * scale);
      target.save();
      target.lineCap = 'round';
      target.lineJoin = 'round';
      target.fillStyle = color;
      target.strokeStyle = color;
      if (s.points.length === 1) {
        target.beginPath();
        target.arc((s.points[0].x - WORLD_MIN_X) * scaleX, (s.points[0].y - WORLD_MIN_Y) * scaleY, r, 0, Math.PI * 2);
        target.fill();
      } else {
        target.lineWidth = r * 2;
        target.beginPath();
        for (let i = 0; i < s.points.length; i++) {
          const mx = (s.points[i].x - WORLD_MIN_X) * scaleX;
          const my = (s.points[i].y - WORLD_MIN_Y) * scaleY;
          if (i === 0) target.moveTo(mx, my);
          else target.lineTo(mx, my);
        }
        target.stroke();
      }
      target.restore();
    };

    for (const s of paintStrokes) {
      const clipShore = s.clipWater && !isWaterPaintMaterial(s.material);
      if (clipShore && sctx) {
        sctx.clearRect(0, 0, cw, ch);
        sctx.globalCompositeOperation = 'source-over';
        drawStroke(sctx, s);
        sctx.globalCompositeOperation = 'destination-in';
        sctx.drawImage(landMaskCanvas, 0, 0);
        sctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(scratchCanvas, 0, 0);
      } else {
        drawStroke(ctx, s);
      }
    }

    return outCanvas.toDataURL('image/png');
  }, [scene, hasOpened, worldVersion, paintStrokeCount]);

  const viewW = WORLD_SPAN_W / camera.zoom;
  const viewH = WORLD_SPAN_H / camera.zoom;
  const viewX = camera.centerX - viewW / 2;
  const viewY = camera.centerY - viewH / 2;

  /** Converts a client (screen) coordinate into world coordinates inside the current SVG viewBox. */
  const clientToWorld = useCallback(
    (clientX: number, clientY: number, cam: MapCamera = camera) => {
      const svg = svgRef.current;
      if (!svg) return { x: cam.centerX, y: cam.centerY };
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { x: cam.centerX, y: cam.centerY };
      const vw = WORLD_SPAN_W / cam.zoom;
      const vh = WORLD_SPAN_H / cam.zoom;
      // SVG default preserveAspectRatio="xMidYMid meet" letterboxes along whichever axis has slack
      const scale = Math.min(rect.width / vw, rect.height / vh);
      const renderedW = vw * scale;
      const renderedH = vh * scale;
      const offsetX = (rect.width - renderedW) / 2;
      const offsetY = (rect.height - renderedH) / 2;
      const normX = (clientX - rect.left - offsetX) / renderedW;
      const normY = (clientY - rect.top - offsetY) / renderedH;
      return {
        x: cam.centerX - vw / 2 + normX * vw,
        y: cam.centerY - vh / 2 + normY * vh,
      };
    },
    [camera],
  );

  const handleZoomBy = useCallback(
    (factor: number, pivotClient?: { x: number; y: number }) => {
      setCamera((prev) => {
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, +(prev.zoom * factor).toFixed(3)));
        if (Math.abs(nextZoom - prev.zoom) < 1e-4) return prev;
        if (!pivotClient) {
          return clampCamera(nextZoom, prev.centerX, prev.centerY);
        }
        const before = clientToWorld(pivotClient.x, pivotClient.y, prev);
        const ratio = prev.zoom / nextZoom;
        const nextCx = before.x + (prev.centerX - before.x) * ratio;
        const nextCy = before.y + (prev.centerY - before.y) * ratio;
        return clampCamera(nextZoom, nextCx, nextCy);
      });
    },
    [clientToWorld],
  );

  const handleResetZoom = useCallback(() => {
    setCamera(DEFAULT_CAMERA);
  }, []);

  const handleCenterOnTruck = useCallback(() => {
    setCamera((prev) =>
      clampCamera(Math.max(prev.zoom, 2.2), activeTruckPos.x, activeTruckPos.y),
    );
  }, [activeTruckPos.x, activeTruckPos.y]);

  useEffect(() => {
    if (!open) return;
    const svg = svgRef.current;
    if (!svg) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
      handleZoomBy(factor, { x: e.clientX, y: e.clientY });
    };
    svg.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onNativeWheel);
  }, [open, handleZoomBy]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointersRef.current.size === 2) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const worldMid = clientToWorld(midX, midY);
        pinchStartRef.current = {
          dist: Math.max(1, dist),
          zoom: camera.zoom,
          worldX: worldMid.x,
          worldY: worldMid.y,
        };
        dragStateRef.current = null;
        setIsDragging(true);
      } else if (pointersRef.current.size === 1) {
        dragStateRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          startCenterX: camera.centerX,
          startCenterY: camera.centerY,
          moved: false,
        };
        suppressClickRef.current = false;
      }
    },
    [camera.centerX, camera.centerY, camera.zoom, clientToWorld],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointersRef.current.size === 2 && pinchStartRef.current) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const nextZoom = Math.max(
          MIN_ZOOM,
          Math.min(MAX_ZOOM, pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist)),
        );
        suppressClickRef.current = true;
        setCamera(clampCamera(nextZoom, pinchStartRef.current.worldX, pinchStartRef.current.worldY));
        return;
      }

      const drag = dragStateRef.current;
      const svg = svgRef.current;
      if (!drag || !svg) return;

      const dxPx = e.clientX - drag.startX;
      const dyPx = e.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dxPx, dyPx) < 5) return;
      drag.moved = true;
      suppressClickRef.current = true;
      setIsDragging(true);

      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const scale = Math.min(rect.width / viewW, rect.height / viewH);
      const dxWorld = dxPx / scale;
      const dyWorld = dyPx / scale;
      setCamera((prev) => clampCamera(prev.zoom, drag.startCenterX - dxWorld, drag.startCenterY - dyWorld));
    },
    [viewH, viewW],
  );

  const handlePointerUpOrCancel = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      dragStateRef.current = null;
      setIsDragging(false);
    }
  }, []);

  const handleMapClick = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (suppressClickRef.current) return;
      const pt = clientToWorld(e.clientX, e.clientY);
      const wx = Math.max(WORLD_MIN_X, Math.min(WORLD_MIN_X + WORLD_SPAN_W, Math.round(pt.x)));
      const wy = Math.max(WORLD_MIN_Y, Math.min(WORLD_MIN_Y + WORLD_SPAN_H, Math.round(pt.y)));
      const hubId = GarageSystem.getInstance().findHubForPosition(wx, wy);
      const hubName = GarageSystem.getInstance().getHub(hubId)?.name ?? 'RigWorld';
      onSetGpsDestination({
        x: wx,
        y: wy,
        label: 'Ponto no Mapa',
        subtitle: `Perto de ${hubName}`,
        kind: 'manual_pin',
        colorHex: 0x22d3ee,
      });
      setGpsTick((t) => t + 1);
    },
    [clientToWorld, onSetGpsDestination],
  );

  if (!open) return null;

  // Keep geometry markers proportional and typography razor-sharp (~1 ls = ~1 screen px at 100% zoom)
  const s = (WORLD_SPAN_W / 47104) / Math.pow(camera.zoom, 0.82);
  const ls = (WORLD_SPAN_H / 650) / Math.pow(camera.zoom, 0.88);
  const showDetailLabels = camera.zoom >= 1.45;

  return (
    <div
      data-testid="world-map-modal"
      className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 border border-slate-700/80 w-full max-w-[95vw] sm:max-w-[90vw] lg:max-w-[85vw] xl:max-w-[80vw] 2xl:max-w-[75vw] rounded-xl shadow-2xl flex flex-col max-h-[92dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-3.5 sm:px-6 py-2.5 sm:py-3.5 border-b border-slate-800 flex items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-white tracking-tight leading-snug">
              Mapa Estratégico &amp; GPS — RigWorld
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400">
              Clique em qualquer ponto para definir destino GPS · Arrasta para navegar · Roda/pinça para zoom.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 sm:p-2 -mr-1 sm:mr-0 rounded-lg text-slate-400 hover:text-white hover:bg-slate-900 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Map + Side Info */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden overscroll-contain">
          <div className="relative shrink-0 lg:shrink lg:flex-1 bg-[#0b1320] p-2 sm:p-3 flex items-center justify-center overflow-hidden">
            {/* Floating Zoom & Focus Controls */}
            <div
              data-testid="world-map-zoom-controls"
              className="absolute top-3.5 right-3.5 sm:top-5 sm:right-5 z-10 flex items-center gap-1 bg-slate-950/90 border border-slate-700/80 rounded-lg p-1 shadow-lg backdrop-blur-sm"
            >
              <button
                type="button"
                data-testid="btn-world-map-zoom-out"
                disabled={camera.zoom <= MIN_ZOOM + 0.01}
                onClick={() => handleZoomBy(1 / 1.35)}
                title="Reduzir Zoom"
                aria-label="Reduzir Zoom"
                className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span
                data-testid="world-map-zoom-level"
                className="px-1.5 text-[11px] font-mono tabular-nums text-cyan-300 font-semibold min-w-[42px] text-center select-none"
              >
                {Math.round(camera.zoom * 100)}%
              </span>
              <button
                type="button"
                data-testid="btn-world-map-zoom-in"
                disabled={camera.zoom >= MAX_ZOOM - 0.01}
                onClick={() => handleZoomBy(1.35)}
                title="Aumentar Zoom"
                aria-label="Aumentar Zoom"
                className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-4 bg-slate-700/80 mx-0.5" />
              <button
                type="button"
                data-testid="btn-world-map-center-truck"
                onClick={handleCenterOnTruck}
                title="Centrar no Camião Ativo"
                aria-label="Centrar no Camião Ativo"
                className="p-1.5 rounded text-cyan-300 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="btn-world-map-zoom-reset"
                disabled={camera.zoom <= MIN_ZOOM + 0.01}
                onClick={handleResetZoom}
                title="Ver Todo o Mundo (100%)"
                aria-label="Ver Todo o Mundo"
                className="p-1.5 rounded text-amber-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-4 bg-slate-700/80 mx-0.5" />
              <button
                type="button"
                data-testid="btn-world-map-weather-toggle"
                onClick={() => {
                  if (!weatherSys.isDynamicEnabled() && activeForcedWeather === 'clear') {
                    weatherSys.setDynamicEnabled(true);
                    setShowWeatherRadar(true);
                    setWeatherTick((t) => t + 1);
                  } else {
                    setShowWeatherRadar((prev) => !prev);
                  }
                }}
                title={
                  !weatherSys.isDynamicEnabled() && activeForcedWeather === 'clear'
                    ? 'Meteorologia dinâmica desativada — clicar para ativar'
                    : showWeatherRadar
                      ? 'Ocultar Radar Meteorológico'
                      : 'Mostrar Radar Meteorológico'
                }
                aria-label="Alternar Radar Meteorológico"
                className={`p-1.5 rounded transition-colors ${
                  showWeatherRadar && (weatherSys.isDynamicEnabled() || activeForcedWeather === 'rain' || activeForcedWeather === 'fog' || activeForcedWeather === 'storm')
                    ? 'text-sky-300 bg-sky-500/20 hover:bg-sky-500/30'
                    : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Cloud className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Live Weather Radar Status Badge (bottom-left of Strategic Map) */}
            <div className="absolute bottom-3.5 left-3.5 sm:bottom-5 sm:left-5 z-10 flex items-center gap-2 bg-slate-950/90 border border-slate-700/80 rounded-lg px-2.5 py-1.5 shadow-lg backdrop-blur-sm text-[10px] sm:text-[11px] font-mono text-slate-300">
              {activeForcedWeather === 'storm' || activeForcedWeather === 'rain' || activeForcedWeather === 'fog' ? (
                <span className={activeForcedWeather === 'storm' ? 'text-indigo-300 font-bold' : 'text-sky-300 font-bold'}>
                  Clima Fixo: {activeForcedWeather === 'storm' ? 'Trovoada' : activeForcedWeather === 'rain' ? 'Chuva' : 'Nevoeiro'}
                </span>
              ) : weatherSys.isDynamicEnabled() ? (
                <>
                  <span className="inline-flex items-center gap-1 text-indigo-300">
                    <span className="w-2 h-2 rounded-full bg-indigo-400" />
                    Trovoada
                  </span>
                  <span className="inline-flex items-center gap-1 text-sky-300">
                    <span className="w-2 h-2 rounded-full bg-sky-400" />
                    Chuva
                  </span>
                  <span className="inline-flex items-center gap-1 text-slate-200">
                    <span className="w-2 h-2 rounded-full bg-slate-300" />
                    Nevoeiro
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="text-cyan-300 tabular-nums">
                    Vento {weatherSys.getWindVector().speedKmh} km/h
                  </span>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    weatherSys.setDynamicEnabled(true);
                    setShowWeatherRadar(true);
                    setWeatherTick((t) => t + 1);
                  }}
                  className="text-amber-300 hover:text-amber-200 font-semibold"
                >
                  Clima Fixo (Limpo) · Ativar Dinâmico
                </button>
              )}
            </div>

            <svg
              ref={svgRef}
              data-testid="world-map-svg"
              viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUpOrCancel}
              onPointerCancel={handlePointerUpOrCancel}
              onClick={handleMapClick}
              className={`w-full h-auto lg:h-full max-h-[52dvh] lg:max-h-[65vh] rounded-lg border border-slate-800 bg-[#0b1927] select-none touch-none ${
                isDragging ? 'cursor-grabbing' : 'cursor-crosshair'
              }`}
            >
              <defs>
                <radialGradient id="wm-storm-grad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#818cf8" stopOpacity="0.68" />
                  <stop offset="52%" stopColor="#4f46e5" stopOpacity="0.46" />
                  <stop offset="100%" stopColor="#312e81" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="wm-rain-grad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.60" />
                  <stop offset="55%" stopColor="#0284c7" stopOpacity="0.38" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="wm-fog-grad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#f1f5f9" stopOpacity="0.54" />
                  <stop offset="60%" stopColor="#cbd5e1" stopOpacity="0.30" />
                  <stop offset="100%" stopColor="#94a3b8" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="wm-cloud-grad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.36" />
                  <stop offset="58%" stopColor="#cbd5e1" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#cbd5e1" stopOpacity="0" />
                </radialGradient>
              </defs>
              {/* Ocean background */}
              <rect x={WORLD_MIN_X} y={WORLD_MIN_Y} width={WORLD_SPAN_W} height={WORLD_SPAN_H} fill="#0b1927" />
              {/* Exact WorldTerrain coastline, foothills, alpine massif & topographic contour bands */}
              {terrainBackdropUrl ? (
                <image
                  href={terrainBackdropUrl}
                  x={WORLD_MIN_X}
                  y={WORLD_MIN_Y}
                  width={WORLD_SPAN_W}
                  height={WORLD_SPAN_H}
                  preserveAspectRatio="none"
                />
              ) : (
                <rect x={0} y={0} width={World.WORLD_W} height={World.WORLD_H} rx={900} fill="#122634" opacity={0.85} />
              )}
              {/* Topographic & continental biome region labels */}
              <g pointerEvents="none" style={{ paintOrder: 'stroke' }} stroke="#0b1927" strokeWidth={3.6 * ls} strokeLinejoin="round">
                {showDetailLabels && (
                  <>
                    <text x={-3350} y={-3920} textAnchor="middle" fill="#e2e8f0" fontSize={11 * ls} fontWeight="700" opacity={0.94}>
                      Parque Eólico · 640m
                    </text>
                    <text x={-2350} y={240} textAnchor="middle" fill="#86efac" fontSize={10 * ls} fontWeight="600" opacity={0.9}>
                      Serraria · 210m
                    </text>
                    <text x={3550} y={-2420} textAnchor="middle" fill="#cbd5e1" fontSize={10 * ls} fontWeight="600" opacity={0.88}>
                      Montes do Norte
                    </text>
                    <text x={-2680} y={4450} textAnchor="end" fill="#cbd5e1" fontSize={10 * ls} fontWeight="600" opacity={0.88}>
                      Costa Atlântica
                    </text>
                  </>
                )}
                <text x={6750} y={17800} textAnchor="middle" fill="#93c5fd" fontSize={11 * ls} fontWeight="800" letterSpacing={0.8 * ls} opacity={0.95}>
                  DOWNTOWN METROPOLITANO
                </text>
                <text x={-2600} y={16850} textAnchor="middle" fill="#34d399" fontSize={10.5 * ls} fontWeight="800" letterSpacing={0.6 * ls} opacity={0.96}>
                  ILHA ATLÂNTICA (FERRY)
                </text>
                <text x={8900} y={-14800} textAnchor="middle" fill="#7dd3fc" fontSize={11 * ls} fontWeight="800" letterSpacing={0.7 * ls} opacity={0.96}>
                  ILHA GLACIAL (NEVE · FERRY)
                </text>
                <text x={23500} y={26000} textAnchor="middle" fill="#fbbf24" fontSize={11 * ls} fontWeight="800" letterSpacing={0.7 * ls} opacity={0.96}>
                  ILHA DO SAARA (DESERTO · FERRY)
                </text>
                <text x={-10550} y={1550} textAnchor="middle" fill="#34d399" fontSize={11 * ls} fontWeight="800" letterSpacing={0.7 * ls} opacity={0.96}>
                  ILHA ESMERALDA (SERRA · FERRY)
                </text>
                <text x={6300} y={28900} textAnchor="middle" fill="#c4b5fd" fontSize={11 * ls} fontWeight="800" letterSpacing={0.7 * ls} opacity={0.96}>
                  ILHA SUL (PORTO · FERRY)
                </text>
                <text x={76500} y={-53500} textAnchor="middle" fill="#bae6fd" fontSize={14.5 * ls} fontWeight="800" letterSpacing={1.2 * ls} opacity={0.96}>
                  TERRAS GELADAS DO NORTE (NEVE)
                </text>
                <text x={74500} y={-11500} textAnchor="middle" fill="#86efac" fontSize={14 * ls} fontWeight="800" letterSpacing={1.1 * ls} opacity={0.94}>
                  MATO &amp; FLORESTA CENTRAL
                </text>
                <text x={61500} y={12400} textAnchor="middle" fill="#fcd34d" fontSize={12 * ls} fontWeight="800" letterSpacing={0.8 * ls} opacity={0.95}>
                  PEDREIRA A CÉU ABERTO
                </text>
                <text x={76500} y={54500} textAnchor="middle" fill="#fdba74" fontSize={14.5 * ls} fontWeight="800" letterSpacing={1.2 * ls} opacity={0.96}>
                  DESERTO DO SUL &amp; CÂNIONS
                </text>
              </g>

              {/* Maritime Ferry Sea Lanes */}
              {ferryRouteLines.length > 0 && (
                <g data-testid="world-map-ferry-lanes" pointerEvents="none">
                  {ferryRouteLines.map((lane) => (
                    <path
                      key={lane.id}
                      d={lane.d}
                      fill="none"
                      stroke="#22d3ee"
                      strokeWidth={64 * s}
                      strokeDasharray={`${240 * s} ${180 * s}`}
                      strokeLinecap="round"
                      opacity={0.62}
                    />
                  ))}
                </g>
              )}

              {/* Roads */}
              {roadPaths.map((r) => {
                const sw = r.width * Math.max(0.7, Math.min(1, s * 1.1));
                const isHighway = r.lanesPerDir >= 2;
                const coreStroke =
                  r.layer > 0
                    ? '#f59e0b'
                    : r.surface === 'ice'
                      ? '#38bdf8'
                      : r.surface === 'snow'
                        ? '#94a3b8'
                        : r.surface === 'desert_sand'
                          ? '#d97706'
                          : r.surface === 'dirt'
                            ? '#a16207'
                            : r.surface === 'cobble'
                              ? '#64748b'
                              : isHighway
                                ? '#475569'
                                : '#334155';
                if (isHighway && r.areaD) {
                  return (
                    <g key={r.id}>
                      <path
                        d={r.areaD}
                        fill="#0f172a"
                        stroke="#0f172a"
                        strokeWidth={Math.max(24, 42 * s)}
                        strokeLinejoin="round"
                        opacity={0.92}
                      />
                      <path
                        d={r.areaD}
                        fill={coreStroke}
                        stroke="none"
                        opacity={r.layer > 0 ? 0.94 : 0.9}
                      />
                      {!r.oneWay && r.multiD && (
                        <path
                          d={r.multiD}
                          fill="none"
                          stroke="#fbbf24"
                          strokeWidth={Math.max(16 * s, sw * 0.08)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={0.85}
                        />
                      )}
                    </g>
                  );
                }
                return (
                  <g key={r.id}>
                    {isHighway && (
                      <path
                        d={r.d}
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth={sw + 50 * s}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={0.92}
                      />
                    )}
                    <path
                      d={r.d}
                      fill="none"
                      stroke={coreStroke}
                      strokeWidth={sw}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={r.layer > 0 ? 0.92 : 0.88}
                    />
                    {isHighway && !r.oneWay && (
                      <path
                        d={r.d}
                        fill="none"
                        stroke="#fbbf24"
                        strokeWidth={Math.max(16 * s, sw * 0.08)}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity={0.85}
                      />
                    )}
                  </g>
                );
              })}

              {/* Wind Turbines (crisp alpine turbine icons) */}
              {windTurbines.map((wt, i) => (
                <g key={`wt-${i}`} transform={`translate(${wt.x}, ${wt.y}) scale(${s})`}>
                  <circle cx={0} cy={0} r={115} fill="#e0f2fe" fillOpacity={0.18} stroke="#bae6fd" strokeWidth={20} />
                  <line x1={0} y1={0} x2={0} y2={-165} stroke="#f8fafc" strokeWidth={28} strokeLinecap="round" />
                  <line x1={0} y1={0} x2={142} y2={82} stroke="#f8fafc" strokeWidth={28} strokeLinecap="round" />
                  <line x1={0} y1={0} x2={-142} y2={82} stroke="#f8fafc" strokeWidth={28} strokeLinecap="round" />
                  <circle cx={0} cy={0} r={34} fill="#ef4444" />
                </g>
              ))}

              {/* Repair Bays (subtle green dots) */}
              {repairBays.map((b, i) => (
                <circle key={`rb-${i}`} cx={b.x} cy={b.y} r={90 * s} fill="#10b981" opacity={0.65} />
              ))}

              {/* Gas Pumps (subtle amber dots) */}
              {gasPumps.map((p, i) => (
                <circle key={`gp-${i}`} cx={p.x} cy={p.y} r={80 * s} fill="#f59e0b" opacity={0.55} />
              ))}

              {/* Live Weather Radar & Cloud Layer (seen from above on the Strategic Map) */}
              {showWeatherRadar && (weatherRadarActive || activeForcedWeather === 'storm' || activeForcedWeather === 'rain' || activeForcedWeather === 'fog') && (
                <g data-testid="world-map-weather-layer" pointerEvents="none">
                  {activeForcedWeather === 'storm' || activeForcedWeather === 'rain' || activeForcedWeather === 'fog' ? (
                    <rect
                      x={WORLD_MIN_X}
                      y={WORLD_MIN_Y}
                      width={WORLD_SPAN_W}
                      height={WORLD_SPAN_H}
                      fill={
                        activeForcedWeather === 'storm'
                          ? '#4f46e5'
                          : activeForcedWeather === 'rain'
                            ? '#0284c7'
                            : '#cbd5e1'
                      }
                      opacity={activeForcedWeather === 'storm' ? 0.22 : 0.18}
                    />
                  ) : (
                    weatherCells.map((cell) => {
                      const env = weatherSys.getCellEnvelope(cell);
                      if (env <= 0.02) return null;
                      const deg = (cell.angle * 180) / Math.PI;
                      const isStorm = cell.kind === 'storm';
                      const fillUrl =
                        isStorm
                          ? 'url(#wm-storm-grad)'
                          : cell.kind === 'rain'
                            ? 'url(#wm-rain-grad)'
                            : cell.kind === 'fog'
                              ? 'url(#wm-fog-grad)'
                              : 'url(#wm-cloud-grad)';
                      const strokeColor =
                        isStorm
                          ? '#a5b4fc'
                          : cell.kind === 'rain'
                            ? '#38bdf8'
                            : cell.kind === 'fog'
                              ? '#cbd5e1'
                              : '#e2e8f0';
                      const label =
                        isStorm
                          ? '⚡ Trovoada'
                          : cell.kind === 'rain'
                            ? 'Chuva'
                            : cell.kind === 'fog'
                              ? 'Nevoeiro'
                              : null;
                      return (
                        <g
                          key={cell.id}
                          transform={`translate(${Math.round(cell.x)}, ${Math.round(cell.y)}) rotate(${deg.toFixed(1)})`}
                          opacity={Number((env * cell.intensity).toFixed(2))}
                        >
                          <ellipse
                            cx={0}
                            cy={0}
                            rx={cell.radiusX}
                            ry={cell.radiusY}
                            fill={fillUrl}
                            stroke={strokeColor}
                            strokeWidth={cell.kind === 'clouds' ? 20 * s : isStorm ? 44 * s : 36 * s}
                            strokeDasharray={cell.kind === 'rain' || isStorm ? `${150 * s} ${90 * s}` : undefined}
                            strokeOpacity={cell.kind === 'clouds' ? 0.28 : isStorm ? 0.84 : 0.68}
                          />
                          {/* Secondary organic cloud lobe for natural silhouette */}
                          <ellipse
                            cx={cell.radiusX * 0.24}
                            cy={-cell.radiusY * 0.16}
                            rx={cell.radiusX * 0.62}
                            ry={cell.radiusY * 0.58}
                            fill={fillUrl}
                            opacity={0.78}
                          />
                          {label && (
                            <text
                              x={0}
                              y={0}
                              textAnchor="middle"
                              fill={isStorm ? '#fde047' : cell.kind === 'rain' ? '#bae6fd' : '#f8fafc'}
                              fontSize={11.5 * ls}
                              fontWeight="800"
                              opacity={0.96}
                              style={{ paintOrder: 'stroke' }}
                              stroke="#0b1927"
                              strokeWidth={3.2 * ls}
                              strokeLinejoin="round"
                              transform={`rotate(${(-deg).toFixed(1)})`}
                            >
                              {label}
                            </text>
                          )}
                        </g>
                      );
                    })
                  )}
                </g>
              )}

              {/* Hub labels */}
              {hubs.map((hub) => {
                const labelBelow =
                  !showDetailLabels &&
                  (hub.id === 'harbor' || hub.id === 'historic' || hub.id === 'industrial');
                const labelY = labelBelow
                  ? hub.locationWorld.y + 18 * ls
                  : hub.locationWorld.y - 11.5 * ls;
                const repY = labelBelow
                  ? hub.locationWorld.y + 29 * ls
                  : hub.locationWorld.y + 16.5 * ls;
                return (
                  <g key={hub.id} pointerEvents="none">
                    <circle
                      cx={hub.locationWorld.x}
                      cy={hub.locationWorld.y}
                      r={7 * ls}
                      fill={hub.color}
                      fillOpacity={0.14}
                      stroke={hub.color}
                      strokeWidth={1.7 * ls}
                      strokeOpacity={0.7}
                    />
                    <circle
                      cx={hub.locationWorld.x}
                      cy={hub.locationWorld.y}
                      r={2.6 * ls}
                      fill={hub.color}
                      stroke="#0b1927"
                      strokeWidth={1 * ls}
                    />
                    <text
                      x={hub.locationWorld.x}
                      y={labelY}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize={11.5 * ls}
                      fontWeight="700"
                      style={{ paintOrder: 'stroke' }}
                      stroke="#0b1927"
                      strokeWidth={3.6 * ls}
                      strokeLinejoin="round"
                    >
                      {hub.name}
                    </text>
                    {showDetailLabels && (
                      <text
                        x={hub.locationWorld.x}
                        y={repY}
                        textAnchor="middle"
                        fill="#cbd5e1"
                        fontSize={9.5 * ls}
                        fontWeight="600"
                        fontFamily="monospace"
                        style={{ paintOrder: 'stroke' }}
                        stroke="#0b1927"
                        strokeWidth={3 * ls}
                        strokeLinejoin="round"
                      >
                        {(hubReputation[hub.id] ?? 0).toLocaleString('pt-PT')} rep
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Driving School ("Escola de Camionagem") landmark marker */}
              {drivingSchoolZones.map((school) => (
                <g key={`ds-${school.buildingId}`} data-testid="world-map-driving-school" pointerEvents="none">
                  <circle
                    cx={school.x}
                    cy={school.y}
                    r={9 * ls}
                    fill="#facc15"
                    fillOpacity={0.16}
                    stroke="#facc15"
                    strokeWidth={1.6 * ls}
                    strokeOpacity={0.92}
                  />
                  <rect
                    x={school.x - 6.5 * ls}
                    y={school.y - 6.5 * ls}
                    width={13 * ls}
                    height={13 * ls}
                    rx={2.5 * ls}
                    fill="#0284c7"
                    stroke="#fde047"
                    strokeWidth={1.5 * ls}
                  />
                  <text
                    x={school.x}
                    y={school.y + 3.4 * ls}
                    textAnchor="middle"
                    fill="#fef9c3"
                    fontSize={9.5 * ls}
                    fontWeight="900"
                    fontFamily="monospace"
                  >
                    E
                  </text>
                  {showDetailLabels && (
                    <text
                      x={school.x}
                      y={school.y - 13 * ls}
                      textAnchor="middle"
                      fill="#fde047"
                      fontSize={11 * ls}
                      fontWeight="800"
                      style={{ paintOrder: 'stroke' }}
                      stroke="#0b1927"
                      strokeWidth={3.4 * ls}
                      strokeLinejoin="round"
                    >
                      Escola de Camionagem
                    </text>
                  )}
                </g>
              ))}

              {/* HUB Mission Dispatch HQ building markers */}
              {hubDispatchZones.map((hq) => (
                <g key={`hq-${hq.buildingId}`} data-testid={`world-map-hub-hq-${hq.hubId}`} pointerEvents="none">
                  <rect
                    x={hq.x - 5.5 * ls}
                    y={hq.y - 5.5 * ls}
                    width={11 * ls}
                    height={11 * ls}
                    rx={2.2 * ls}
                    fill="#0f172a"
                    stroke={hq.hubColor}
                    strokeWidth={1.5 * ls}
                  />
                  <text
                    x={hq.x}
                    y={hq.y + 3 * ls}
                    textAnchor="middle"
                    fill={hq.hubColor}
                    fontSize={8.5 * ls}
                    fontWeight="900"
                    fontFamily="monospace"
                  >
                    D
                  </text>
                </g>
              ))}

              {/* Truck Dealerships (Stands) markers */}
              {dealershipZones.map((stand) => (
                <g
                  key={`stand-${stand.buildingId}`}
                  data-testid={`world-map-stand-${stand.dealershipId}`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (suppressClickRef.current) return;
                    onSetGpsDestination({
                      x: Math.round(stand.x),
                      y: Math.round(stand.y),
                      label: stand.name,
                      subtitle: stand.subtitle,
                      kind: 'poi',
                      colorHex: Number.parseInt(stand.accentColor.replace('#', ''), 16) || 0xf59e0b,
                      poiId: `dealership:${stand.dealershipId}`,
                    });
                    setGpsTick((t) => t + 1);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  <polygon
                    points={`${stand.x},${stand.y - 8.5 * ls} ${stand.x + 8.5 * ls},${stand.y} ${stand.x},${stand.y + 8.5 * ls} ${stand.x - 8.5 * ls},${stand.y}`}
                    fill="#0f172a"
                    stroke={stand.accentColor}
                    strokeWidth={1.8 * ls}
                  />
                  <text
                    x={stand.x}
                    y={stand.y + 3.2 * ls}
                    textAnchor="middle"
                    fill={stand.accentColor}
                    fontSize={9 * ls}
                    fontWeight="900"
                    fontFamily="monospace"
                  >
                    S
                  </text>
                  {showDetailLabels && (
                    <text
                      x={stand.x}
                      y={stand.y - 12 * ls}
                      textAnchor="middle"
                      fill={stand.accentColor}
                      fontSize={10 * ls}
                      fontWeight="800"
                      style={{ paintOrder: 'stroke' }}
                      stroke="#0b1927"
                      strokeWidth={3.2 * ls}
                      strokeLinejoin="round"
                    >
                      {stand.shortName}
                    </text>
                  )}
                </g>
              ))}

              {/* Ro-Ro Ferry Terminal markers */}
              {ferryBerths.map((berth) => {
                const spec = FERRY_TERMINAL_CATALOG[berth.terminalId];
                const rad = (berth.angleDeg * Math.PI) / 180;
                const approachX = Math.round(berth.x - Math.cos(rad) * 460);
                const approachY = Math.round(berth.y - Math.sin(rad) * 460);
                const showFerryLabel =
                  showDetailLabels ||
                  berth.terminalId === 'arctic_fjord' ||
                  berth.terminalId === 'desert_fjord';
                return (
                  <g
                    key={`ferry-${berth.objectId}`}
                    data-testid={`world-map-ferry-${berth.terminalId}`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      if (suppressClickRef.current) return;
                      onSetGpsDestination({
                        x: approachX,
                        y: approachY,
                        label: spec.name,
                        subtitle: `${spec.biomeLabel} · GPS (${approachX}, ${approachY})`,
                        kind: 'poi',
                        colorHex: spec.colorHex,
                        poiId: `ferry:${berth.terminalId}`,
                      });
                      setGpsTick((t) => t + 1);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <title>{`${spec.name} — GPS X:${approachX}, Y:${approachY}`}</title>
                    <circle
                      cx={berth.x}
                      cy={berth.y}
                      r={10.5 * ls}
                      fill={spec.color}
                      opacity={0.18}
                    />
                    <circle
                      cx={berth.x}
                      cy={berth.y}
                      r={7.5 * ls}
                      fill="#082f49"
                      stroke={spec.color}
                      strokeWidth={1.8 * ls}
                    />
                    <text
                      x={berth.x}
                      y={berth.y + 3.2 * ls}
                      textAnchor="middle"
                      fill="#e0f2fe"
                      fontSize={9 * ls}
                      fontWeight="900"
                      fontFamily="monospace"
                    >
                      F
                    </text>
                    {showFerryLabel && (
                      <text
                        x={berth.x}
                        y={berth.y - 12 * ls}
                        textAnchor="middle"
                        fill={spec.color}
                        fontSize={10 * ls}
                        fontWeight="800"
                        style={{ paintOrder: 'stroke' }}
                        stroke="#0b1927"
                        strokeWidth={3.2 * ls}
                        strokeLinejoin="round"
                      >
                        {spec.shortName}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Active License Exam Route & Target (Emerald dock or Amber recouple) */}
              {activeExam?.active && (() => {
                const enav = examNavTarget ?? scene?.getActiveExamNavTarget() ?? null;
                if (!enav) return null;
                const isRecouple = enav.phase === 'recouple';
                if (isRecouple) {
                  return (
                    <g data-testid="world-map-exam-recouple-route" pointerEvents="none">
                      <line
                        x1={enav.x}
                        y1={enav.y}
                        x2={enav.dockPos.x}
                        y2={enav.dockPos.y}
                        stroke="#34d399"
                        strokeWidth={28 * s}
                        strokeDasharray={`${110 * s} ${130 * s}`}
                        opacity={0.45}
                      />
                      <circle
                        cx={enav.dockPos.x}
                        cy={enav.dockPos.y}
                        r={7 * ls}
                        fill="#10b981"
                        fillOpacity={0.18}
                        stroke="#34d399"
                        strokeWidth={1.6 * ls}
                        opacity={0.75}
                      />
                      <text
                        x={enav.dockPos.x}
                        y={enav.dockPos.y - 12 * ls}
                        textAnchor="middle"
                        fill="#6ee7b7"
                        fontSize={10.5 * ls}
                        fontWeight="700"
                        opacity={0.92}
                        style={{ paintOrder: 'stroke' }}
                        stroke="#0b1927"
                        strokeWidth={3.2 * ls}
                        strokeLinejoin="round"
                      >
                        Doca do Exame
                      </text>
                      {!(gpsRoutePathD && gpsSnapshot?.isAutoMission) && (
                        <line
                          x1={activeTruckPos.x}
                          y1={activeTruckPos.y}
                          x2={enav.x}
                          y2={enav.y}
                          stroke="#f59e0b"
                          strokeWidth={2.2 * ls}
                          strokeDasharray={`${7 * ls} ${5 * ls}`}
                          opacity={0.92}
                        />
                      )}
                      <circle
                        cx={enav.x}
                        cy={enav.y}
                        r={9 * ls}
                        fill="#f59e0b"
                        fillOpacity={0.28}
                        stroke="#fbbf24"
                        strokeWidth={2 * ls}
                      />
                      <text
                        x={enav.x}
                        y={enav.y - 14 * ls}
                        textAnchor="middle"
                        fill="#fde68a"
                        fontSize={12 * ls}
                        fontWeight="800"
                        style={{ paintOrder: 'stroke' }}
                        stroke="#0b1927"
                        strokeWidth={3.6 * ls}
                        strokeLinejoin="round"
                      >
                        Reengatar
                      </text>
                    </g>
                  );
                }

                const strokeCol = enav.phase === 'align' ? '#fbbf24' : '#34d399';
                const fillCol = enav.phase === 'align' ? '#f59e0b' : '#10b981';
                const textCol = enav.phase === 'align' ? '#fde68a' : '#6ee7b7';
                return (
                  <g data-testid="world-map-exam-route" pointerEvents="none">
                    {!(gpsRoutePathD && gpsSnapshot?.isAutoMission) && (
                      <line
                        x1={activeTruckPos.x}
                        y1={activeTruckPos.y}
                        x2={enav.dockPos.x}
                        y2={enav.dockPos.y}
                        stroke={strokeCol}
                        strokeWidth={2.2 * ls}
                        strokeDasharray={`${7 * ls} ${5 * ls}`}
                        opacity={0.92}
                      />
                    )}
                    <circle
                      cx={enav.dockPos.x}
                      cy={enav.dockPos.y}
                      r={9 * ls}
                      fill={fillCol}
                      fillOpacity={0.28}
                      stroke={strokeCol}
                      strokeWidth={2 * ls}
                    />
                    <text
                      x={enav.dockPos.x}
                      y={enav.dockPos.y - 14 * ls}
                      textAnchor="middle"
                      fill={textCol}
                      fontSize={12 * ls}
                      fontWeight="800"
                      style={{ paintOrder: 'stroke' }}
                      stroke="#0b1927"
                      strokeWidth={3.6 * ls}
                      strokeLinejoin="round"
                    >
                      Doca do Exame ({enav.licenseId})
                    </text>
                  </g>
                );
              })()}

              {/* Active Mission Route & Target (Step 1 Pickup in Amber → Step 2 Delivery in Emerald) */}
              {!activeExam?.active && activeMission && (() => {
                const nav = missionNavTarget ?? scene?.getActiveMissionNavTarget() ?? null;
                const deliveryPos = nav?.deliveryPos ?? {
                  x: activeMission.mission.targetDock.x,
                  y: activeMission.mission.targetDock.y,
                };
                const isPickup = activeMission.phase === 'pickup' && nav?.pickupPos;

                if (isPickup && nav?.pickupPos) {
                  return (
                    <g data-testid="world-map-mission-pickup-route" pointerEvents="none">
                      <line
                        x1={nav.pickupPos.x}
                        y1={nav.pickupPos.y}
                        x2={deliveryPos.x}
                        y2={deliveryPos.y}
                        stroke="#34d399"
                        strokeWidth={1.5 * ls}
                        strokeDasharray={`${5 * ls} ${6 * ls}`}
                        opacity={0.55}
                      />
                      <circle
                        cx={deliveryPos.x}
                        cy={deliveryPos.y}
                        r={7.5 * ls}
                        fill="#10b981"
                        fillOpacity={0.18}
                        stroke="#34d399"
                        strokeWidth={1.6 * ls}
                        opacity={0.8}
                      />
                      <text
                        x={deliveryPos.x}
                        y={deliveryPos.y - 12 * ls}
                        textAnchor="middle"
                        fill="#6ee7b7"
                        fontSize={11 * ls}
                        fontWeight="700"
                        opacity={0.94}
                        style={{ paintOrder: 'stroke' }}
                        stroke="#0b1927"
                        strokeWidth={3.2 * ls}
                        strokeLinejoin="round"
                      >
                        2. Entrega
                      </text>

                      {!(gpsRoutePathD && gpsSnapshot?.isAutoMission) && (
                        <line
                          x1={activeTruckPos.x}
                          y1={activeTruckPos.y}
                          x2={nav.pickupPos.x}
                          y2={nav.pickupPos.y}
                          stroke="#f59e0b"
                          strokeWidth={2.2 * ls}
                          strokeDasharray={`${7 * ls} ${5 * ls}`}
                          opacity={0.92}
                        />
                      )}
                      <circle
                        cx={nav.pickupPos.x}
                        cy={nav.pickupPos.y}
                        r={9 * ls}
                        fill="#f59e0b"
                        fillOpacity={0.28}
                        stroke="#fbbf24"
                        strokeWidth={2 * ls}
                      />
                      <text
                        x={nav.pickupPos.x}
                        y={nav.pickupPos.y - 14 * ls}
                        textAnchor="middle"
                        fill="#fde68a"
                        fontSize={12 * ls}
                        fontWeight="800"
                        style={{ paintOrder: 'stroke' }}
                        stroke="#0b1927"
                        strokeWidth={3.6 * ls}
                        strokeLinejoin="round"
                      >
                        {activeMission.isRigidMission ? '1. Carregar' : '1. Recolha'}
                      </text>
                    </g>
                  );
                }

                return (
                  <g data-testid="world-map-mission-delivery-route" pointerEvents="none">
                    {!(gpsRoutePathD && gpsSnapshot?.isAutoMission) && (
                      <line
                        x1={activeTruckPos.x}
                        y1={activeTruckPos.y}
                        x2={deliveryPos.x}
                        y2={deliveryPos.y}
                        stroke="#34d399"
                        strokeWidth={2.2 * ls}
                        strokeDasharray={`${7 * ls} ${5 * ls}`}
                        opacity={0.92}
                      />
                    )}
                    <circle
                      cx={deliveryPos.x}
                      cy={deliveryPos.y}
                      r={9 * ls}
                      fill="#10b981"
                      fillOpacity={0.28}
                      stroke="#34d399"
                      strokeWidth={2 * ls}
                    />
                    <text
                      x={deliveryPos.x}
                      y={deliveryPos.y - 14 * ls}
                      textAnchor="middle"
                      fill="#6ee7b7"
                      fontSize={12 * ls}
                      fontWeight="800"
                      style={{ paintOrder: 'stroke' }}
                      stroke="#0b1927"
                      strokeWidth={3.6 * ls}
                      strokeLinejoin="round"
                    >
                      Entrega
                    </text>
                  </g>
                );
              })()}

              {/* Active Road-Following GPS Route Polyline & Manual Destination Pin */}
              {gpsRoutePathD && gpsSnapshot?.destination && (() => {
                const routeHex = `#${(gpsSnapshot.destination.colorHex ?? 0x22d3ee).toString(16).padStart(6, '0')}`;
                const dest = gpsSnapshot.destination;
                return (
                  <g data-testid="world-map-gps-route" pointerEvents="none">
                    <path
                      d={gpsRoutePathD}
                      fill="none"
                      stroke="#020617"
                      strokeWidth={4.6 * ls}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.85}
                    />
                    <path
                      d={gpsRoutePathD}
                      fill="none"
                      stroke={routeHex}
                      strokeWidth={2.6 * ls}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.96}
                    />
                    {!gpsSnapshot.isAutoMission && (
                      <g data-testid="world-map-gps-pin">
                        <circle
                          cx={dest.x}
                          cy={dest.y}
                          r={9.5 * ls}
                          fill={routeHex}
                          fillOpacity={0.24}
                          stroke={routeHex}
                          strokeWidth={2 * ls}
                        />
                        <circle
                          cx={dest.x}
                          cy={dest.y}
                          r={3.8 * ls}
                          fill="#f8fafc"
                          stroke="#020617"
                          strokeWidth={1.2 * ls}
                        />
                        <text
                          x={dest.x}
                          y={dest.y - 14 * ls}
                          textAnchor="middle"
                          fill="#a5f3fc"
                          fontSize={12 * ls}
                          fontWeight="800"
                          style={{ paintOrder: 'stroke' }}
                          stroke="#0b1927"
                          strokeWidth={3.6 * ls}
                          strokeLinejoin="round"
                        >
                          {dest.label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })()}



              {/* Player Active Truck */}
              <g
                pointerEvents="none"
                transform={`translate(${activeTruckPos.x}, ${activeTruckPos.y}) rotate(${(activeTruckPos.angle * 180) / Math.PI}) scale(${ls / 22})`}
              >
                <polygon
                  points="0,-260 170,185 0,100 -170,185"
                  fill="#22d3ee"
                  stroke="#ffffff"
                  strokeWidth={36}
                />
              </g>
            </svg>
          </div>

          {/* Right Panel: GPS Destinations List, Active Route, Truck Inspector & Legend */}
          <div className="w-full lg:w-72 xl:w-80 2xl:w-96 lg:min-h-0 lg:flex lg:flex-col border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-950 shrink-0">
            {/* Sidebar Segmented Switcher */}
            <div className="p-2.5 sm:p-3 border-b border-slate-800 shrink-0">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
                <button
                  type="button"
                  data-testid="tab-worldmap-destinations"
                  onClick={() => setSidebarTab('destinations')}
                  className={`py-1.5 px-2 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                    sidebarTab === 'destinations'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Destinos GPS
                </button>
                <button
                  type="button"
                  data-testid="tab-worldmap-legend"
                  onClick={() => setSidebarTab('legend')}
                  className={`py-1.5 px-2 rounded text-xs font-semibold transition-colors whitespace-nowrap ${
                    sidebarTab === 'legend'
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Legenda
                </button>
              </div>
            </div>

            {/* Active GPS Route Card (always visible at top when active, or resume prompt if muted) */}
            {(gpsSnapshot?.active || gpsSnapshot?.mutedAutoAvailable) && (
              <div className="px-3 py-2.5 border-b border-slate-800 bg-slate-900/60 shrink-0 space-y-2">
                {gpsSnapshot.active && gpsSnapshot.destination ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-cyan-400">
                          {gpsSnapshot.isAutoMission ? 'GPS Automático' : 'Destino GPS Ativo'}
                        </div>
                        <div className="text-xs font-bold text-white truncate">
                          {gpsSnapshot.destination.label}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
                          {formatGpsDistance(gpsSnapshot.remainingDistPx)}
                          {gpsSnapshot.destination.subtitle ? ` · ${gpsSnapshot.destination.subtitle}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="btn-cancel-gps-map"
                        onClick={() => {
                          onCancelGps();
                          setGpsTick((t) => t + 1);
                        }}
                        className="shrink-0 px-2 py-1 rounded text-[11px] font-semibold bg-slate-900 hover:bg-red-950 text-red-300 border border-slate-700 hover:border-red-800 transition-colors whitespace-nowrap"
                      >
                        Cancelar GPS
                      </button>
                    </div>
                    {!gpsSnapshot.isAutoMission && gpsSnapshot.mutedAutoAvailable && (
                      <button
                        type="button"
                        onClick={() => {
                          onResumeAutoGps();
                          setGpsTick((t) => t + 1);
                        }}
                        className="w-full py-1 px-2 rounded text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 transition-colors"
                      >
                        Voltar à rota da missão/exame
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onResumeAutoGps();
                      setGpsTick((t) => t + 1);
                    }}
                    className="w-full py-1.5 px-2.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 transition-colors"
                  >
                    Retomar GPS da Missão / Exame
                  </button>
                )}
              </div>
            )}

            {/* Tab Content */}
            {sidebarTab === 'destinations' ? (
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Category Filter Row */}
                <div className="px-3 pt-2.5 pb-2 border-b border-slate-800/80 shrink-0 space-y-2">
                  <div className="relative">
                    <div className="flex items-center gap-1 overflow-x-auto scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent hover:scrollbar-thumb-slate-500 focus-within:scrollbar-thumb-slate-500 pr-8 pb-1" role="tablist" aria-label="Categorias de destinos GPS">
                      {(
                        [
                          { id: 'all', label: 'Todos' },
                          { id: 'ferry', label: 'Ferries' },
                          { id: 'dealership', label: 'Stands' },
                          { id: 'hub', label: 'Hubs' },
                          { id: 'special', label: 'Especiais' },
                          { id: 'service', label: 'Serviços' },
                        ] as Array<{ id: 'all' | GpsPoiCategory; label: string }>
                      ).map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          role="tab"
                          aria-selected={poiFilter === cat.id}
                          data-testid={`btn-poi-filter-${cat.id}`}
                          onClick={() => setPoiFilter(cat.id)}
                          className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            poiFilter === cat.id
                              ? 'bg-slate-200 text-slate-950'
                              : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                    {/* Right fade gradient to indicate horizontal scroll */}
                    <div className="absolute right-0 top-0 bottom-0 w-10 pointer-events-none bg-gradient-to-l from-slate-950 to-transparent" aria-hidden="true" />
                  </div>
                  {!gpsSnapshot?.active && (
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Selecione um local abaixo ou clique em qualquer ponto no mapa.
                    </p>
                  )}
                </div>

                {/* Scrollable POI List */}
                <div
                  data-testid="gps-poi-list"
                  className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 space-y-1 max-h-[36dvh] lg:max-h-none pb-4"
                >
                  <div className="absolute bottom-0 left-0 right-0 h-8 pointer-events-none bg-gradient-to-t from-slate-950 to-transparent" aria-hidden="true" />
                  {filteredPois.map((poi) => {
                    const isCurrentDest =
                      gpsSnapshot?.active && gpsSnapshot.destination?.poiId === poi.id;
                    return (
                      <button
                        key={poi.id}
                        type="button"
                        data-testid={`poi-item-${poi.id}`}
                        onClick={() => {
                          onSetGpsDestination({
                            x: poi.x,
                            y: poi.y,
                            label: poi.name,
                            subtitle: poi.subtitle,
                            kind: 'poi',
                            colorHex: 0x22d3ee,
                            poiId: poi.id,
                          });
                          setGpsTick((t) => t + 1);
                          if (camera.zoom > 1.2) {
                            setCamera((prev) => clampCamera(prev.zoom, poi.x, poi.y));
                          }
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors flex items-center justify-between gap-2 ${
                          isCurrentDest
                            ? 'bg-cyan-500/15 border-cyan-400/70 text-white'
                            : 'bg-slate-900/60 border-slate-800/80 hover:border-slate-600 hover:bg-slate-900 text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: poi.color }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs font-semibold truncate">{poi.name}</span>
                              {poi.category === 'ferry' && (
                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-[9px] font-mono font-bold text-cyan-300 shrink-0">
                                  FERRY
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">{poi.subtitle}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 text-[11px] font-mono tabular-nums text-slate-300">
                          <span>{formatGpsDistance(poi.distPx)}</span>
                          <MapPin
                            className={`w-3.5 h-3.5 ${
                              isCurrentDest ? 'text-cyan-300' : 'text-slate-500'
                            }`}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3 text-[11px] sm:text-xs text-slate-400">
                <h3 className="text-xs font-semibold text-slate-200">Legenda do Mapa</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
                  <div>Seta ciano — Camião ativo</div>
                  <div>Linha ciano / âmbar / verde — Rota GPS</div>
                  <div>Estrada castanha — Terra batida</div>
                  <div>Traço âmbar — Viadutos (Piso 1)</div>
                  <div>Faixa dupla / tripla com centro âmbar — Autoestrada (2×2 / 2×3 vias)</div>
                  <div>Verde / Âmbar — Oficinas / Bombas</div>
                  <div>Ícone azul/amarelo [E] — Escola de Camionagem</div>
                  <div>Círculo ciano [F] + linha tracejada — Terminais &amp; Rotas Ferry Ro-Ro</div>
                  <div>Losango colorido [S] — Stands de Camiões (5)</div>
                  <div>Hélice branca — Torres Eólicas (Serra NW)</div>
                  <div>Índigo / Azul / Névoa — Trovoada, chuva, nevoeiro</div>
                </div>
              </div>
            )}

            {/* Active Exam / Mission Footer Summary */}
            {activeExam?.active && (() => {
              const enav = examNavTarget ?? scene?.getActiveExamNavTarget() ?? null;
              if (!enav) return null;
              return (
                <div className="border-t border-slate-800 px-3 py-2.5 text-xs space-y-0.5 shrink-0 bg-slate-950">
                  <div className={`font-semibold ${enav.phase === 'dock' ? 'text-emerald-300' : 'text-amber-300'}`}>
                    Exame Ativo · Classe {enav.licenseId}
                  </div>
                  <div className="text-slate-200 truncate">{enav.examTitle}</div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {enav.targetHubName} · {formatGpsDistance(enav.distPx)}
                  </div>
                </div>
              );
            })()}

            {!activeExam?.active && activeMission && (() => {
              const nav = missionNavTarget ?? scene?.getActiveMissionNavTarget() ?? null;
              return (
                <div className="border-t border-slate-800 px-3 py-2.5 text-xs space-y-0.5 shrink-0 bg-slate-950">
                  <div className={`font-semibold ${activeMission.phase === 'pickup' ? 'text-amber-300' : 'text-emerald-300'}`}>
                    {activeMission.phase === 'pickup'
                      ? activeMission.isRigidMission
                        ? 'Missão Ativa · 1/2 Carregar'
                        : 'Missão Ativa · 1/2 Recolha'
                      : activeMission.isRigidMission && activeMission.totalStops > 1
                        ? `Missão Ativa · Paragem ${activeMission.currentStopIndex + 1}/${activeMission.totalStops}`
                        : 'Missão Ativa · 2/2 Entrega'}
                  </div>
                  <div className="text-slate-200 truncate">{activeMission.mission.title}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {activeMission.phase === 'pickup' && nav
                      ? `${nav.trailerLabel} · ${nav.pickupHubName}`
                      : `${activeMission.mission.targetHubName} (${activeMission.mission.targetDock.label})`}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};
