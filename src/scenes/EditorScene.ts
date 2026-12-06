import Phaser from 'phaser';
import { MainScene } from './MainScene';
import { GarageSystem, parseHexColor } from '../systems/GarageSystem';
import {
  RoadNetwork,
  RoadData,
  RoadPoint,
  RoadSurface,
  RoadLanesPerDir,
  RoadGuardrailMode,
  RoadPointGuardrail,
  RoadSnapResult,
  RoadSample,
  BridgeSample,
} from '../systems/RoadNetwork';
import { IntersectionSystem, IntersectionNode, IntersectionControlType, TrafficLightSpec } from '../systems/IntersectionSystem';
import {
  WorldObject,
  WObjType,
  CompoundPart,
  compoundParts,
  isCompound,
  compoundBoundsFromParts,
  GasAccessSide,
  GasStationStyle,
  getGasCanopyCore,
  RESIDENTIAL_GARAGE_VARIANTS,
  EXTERIOR_PARKING_VARIANTS,
} from '../world/WorldObjects';
import { World } from '../world/World';
import { TerrainPaintMaterial, TERRAIN_PAINT_MAP } from '../world/WorldTerrain';
import { PixelatedBrushPreviewCache, TERRAIN_PAINT_CELL_WORLD_PX } from '../world/TerrainPaintMath';
import {
  DEFAULT_EDITOR_GRID_SIZE,
  computeGridAlignedDuplicatePosition,
  computeGridAlignedResize,
  computeVisibleGridLines,
  normalizeEditorGridSize,
  snapCoordToGrid,
  snapPointToGrid,
  type EditorGridSize,
} from '../world/EditorGridMath';
import { TrailerManager } from '../systems/TrailerManager';
import {
  cycleRoofDetail,
  cycleSpriteFlip,
  cycleSpriteShadow,
  cycleSpriteTone,
  pickRandomSpriteStyle,
  readSpriteVisualStyle,
  supportsRoofDetail,
  supportsSpriteVisualStyle,
  writeSpriteVisualStyle,
  type RoofDetailId,
  type SpriteFlipMode,
  type SpriteShadowLevel,
  type SpriteToneId,
  type SpriteVisualStyle,
} from '../systems/SpriteStylePresets';

/** Catalog entry for the 'add' tool (chosen in the UI panel). */
export interface AddObjectSpec {
  type: WObjType;
  w: number;
  h: number;
  variant?: string;
  params?: Record<string, any>;
  label: string;
}

export type EditorTool = 'pan' | 'road' | 'terrain' | 'object' | 'spawn' | 'add' | 'compound';

export interface TerrainUIState {
  material: TerrainPaintMaterial;
  mode: 'paint' | 'erase';
  radius: number;
  clipWater: boolean;
  strokeCount: number;
}

export interface RoadUIState {
  hasSelection: boolean;
  hasPoint: boolean;
  surface: RoadSurface;
  width: number;
  drawing: boolean;
  twistDeg: number;
  oneWay: boolean;
  layer: number;
  lanesPerDir: RoadLanesPerDir;
  guardrail: RoadGuardrailMode;
  pointGuardrail: RoadPointGuardrail;
  tooShort: boolean;
  snapToRoads: boolean;
  isolateSelectedRoad: boolean;
  overlapCount: number;
  overlapIndex: number;
  canWeld: boolean;
  canMerge: boolean;
}

export interface ObjectUIState {
  hasSelection: boolean;
  id: string;
  type: string;
  variant: string;
  angleDeg: number;
  resizable: boolean;
  trailer: string;
  canPaste: boolean;
  rotationSnap: boolean;
  canUndo: boolean;
  isCompound: boolean;
  compoundPartCount: number;
  hubSign: {
    hubId: string;
    name: string;
    badge: string;
    color: string;
    regionRadius: number;
    isCustom: boolean;
    docks: number;
    parkingPads: number;
    garages: number;
  } | null;
  gasCanopy: {
    stationStyle: GasStationStyle;
    accessSide: GasAccessSide;
  } | null;
  buildingFeatures: {
    supportsGarage: boolean;
    supportsParking: boolean;
    garageAccess: boolean;
    exteriorParking: boolean;
  } | null;
  spriteStyle: {
    flip: SpriteFlipMode;
    tone: SpriteToneId;
    shadow: SpriteShadowLevel;
    roofDetail: RoofDetailId;
    supportsRoofDetail: boolean;
  } | null;
}

export interface GridUIState {
  enabled: boolean;
  size: EditorGridSize;
}

export interface EditorUIStateSnapshot {
  editorTool: EditorTool;
  road: RoadUIState;
  object: ObjectUIState;
  terrain: TerrainUIState;
  grid: GridUIState;
}

function gridUIEqual(a: GridUIState, b: GridUIState): boolean {
  return a.enabled === b.enabled && a.size === b.size;
}

function roadUIEqual(a: RoadUIState, b: RoadUIState): boolean {
  return (
    a.hasSelection === b.hasSelection &&
    a.hasPoint === b.hasPoint &&
    a.surface === b.surface &&
    a.width === b.width &&
    a.drawing === b.drawing &&
    a.twistDeg === b.twistDeg &&
    a.oneWay === b.oneWay &&
    a.layer === b.layer &&
    a.lanesPerDir === b.lanesPerDir &&
    a.guardrail === b.guardrail &&
    a.pointGuardrail === b.pointGuardrail &&
    a.tooShort === b.tooShort &&
    a.snapToRoads === b.snapToRoads &&
    a.isolateSelectedRoad === b.isolateSelectedRoad &&
    a.overlapCount === b.overlapCount &&
    a.overlapIndex === b.overlapIndex &&
    a.canWeld === b.canWeld &&
    a.canMerge === b.canMerge
  );
}

function terrainUIEqual(a: TerrainUIState, b: TerrainUIState): boolean {
  return (
    a.material === b.material &&
    a.mode === b.mode &&
    a.radius === b.radius &&
    a.clipWater === b.clipWater &&
    a.strokeCount === b.strokeCount
  );
}

function objectUIEqual(a: ObjectUIState, b: ObjectUIState): boolean {
  if (
    a.hasSelection !== b.hasSelection ||
    a.id !== b.id ||
    a.type !== b.type ||
    a.variant !== b.variant ||
    a.angleDeg !== b.angleDeg ||
    a.resizable !== b.resizable ||
    a.trailer !== b.trailer ||
    a.canPaste !== b.canPaste ||
    a.rotationSnap !== b.rotationSnap ||
    a.canUndo !== b.canUndo ||
    a.isCompound !== b.isCompound ||
    a.compoundPartCount !== b.compoundPartCount
  ) {
    return false;
  }
  if ((a.hubSign === null) !== (b.hubSign === null)) return false;
  if (
    a.hubSign &&
    b.hubSign &&
    (a.hubSign.hubId !== b.hubSign.hubId ||
      a.hubSign.name !== b.hubSign.name ||
      a.hubSign.badge !== b.hubSign.badge ||
      a.hubSign.color !== b.hubSign.color ||
      a.hubSign.regionRadius !== b.hubSign.regionRadius ||
      a.hubSign.isCustom !== b.hubSign.isCustom ||
      a.hubSign.docks !== b.hubSign.docks ||
      a.hubSign.parkingPads !== b.hubSign.parkingPads ||
      a.hubSign.garages !== b.hubSign.garages)
  ) {
    return false;
  }
  if ((a.gasCanopy === null) !== (b.gasCanopy === null)) return false;
  if (
    a.gasCanopy &&
    b.gasCanopy &&
    (a.gasCanopy.stationStyle !== b.gasCanopy.stationStyle ||
      a.gasCanopy.accessSide !== b.gasCanopy.accessSide)
  ) {
    return false;
  }
  if ((a.buildingFeatures === null) !== (b.buildingFeatures === null)) return false;
  if (
    a.buildingFeatures &&
    b.buildingFeatures &&
    (a.buildingFeatures.supportsGarage !== b.buildingFeatures.supportsGarage ||
      a.buildingFeatures.supportsParking !== b.buildingFeatures.supportsParking ||
      a.buildingFeatures.garageAccess !== b.buildingFeatures.garageAccess ||
      a.buildingFeatures.exteriorParking !== b.buildingFeatures.exteriorParking)
  ) {
    return false;
  }
  if ((a.spriteStyle === null) !== (b.spriteStyle === null)) return false;
  if (
    a.spriteStyle &&
    b.spriteStyle &&
    (a.spriteStyle.flip !== b.spriteStyle.flip ||
      a.spriteStyle.tone !== b.spriteStyle.tone ||
      a.spriteStyle.shadow !== b.spriteStyle.shadow ||
      a.spriteStyle.roofDetail !== b.spriteStyle.roofDetail ||
      a.spriteStyle.supportsRoofDetail !== b.spriteStyle.supportsRoofDetail)
  ) {
    return false;
  }
  return true;
}

/**
 * The object-based editor: no tile painting — you edit the world directly.
 * Tools: Estrada (draw/edit spline roads), Objectos (select/move/rotate/delete
 * prefabs), Spawn (place the truck spawn) and Pan (travel the map).
 * Everything already in the world is editable — nothing is paint-once.
 */
export class EditorScene extends Phaser.Scene {
  public mainScene!: MainScene;
  public garageSystem!: GarageSystem;

  public editorTool: EditorTool = 'pan';

  private uiListeners = new Set<(snap: EditorUIStateSnapshot) => void>();
  private lastEmittedUI: EditorUIStateSnapshot | null = null;

  private isDraggingPan: boolean = false;
  private lastDragX: number = 0;
  private lastDragY: number = 0;
  private keySpace: Phaser.Input.Keyboard.Key | null = null;

  // Pinch-to-zoom tracking for touch devices
  private prevPinchDist: number = 0;

  // ---- Gesture model (touch + mouse unified) ----
  // A press becomes, on first significant move, either a TOOL drag (when it
  // starts on something editable) or a PAN; released without moving = a TAP,
  // which executes the tool's click action. Two fingers ALWAYS pan/zoom.
  private gesture: {
    screenX: number; screenY: number;
    worldX: number; worldY: number;
    isPan: boolean;
    toolDrag: boolean;
    decided: boolean;
  } | null = null;

  // ---- Overlay ----
  private gridOverlay!: Phaser.GameObjects.Graphics;
  private roadOverlay!: Phaser.GameObjects.Graphics;

  // ---- Road tool state ----
  private roadNetwork!: RoadNetwork;
  public selectedRoad: RoadData | null = null;
  public selectedPointIndex: number | null = null;
  private roadDrag: {
    road: RoadData | null;
    kind: 'point' | 'pendingPoint' | 'width' | 'twist' | 'road';
    index: number | null;
    grabX: number;
    grabY: number;
    startGrabX?: number;
    startGrabY?: number;
    startP0X?: number;
    startP0Y?: number;
    startBounds?: { minX: number; minY: number; maxX: number; maxY: number } | null;
    pendingUndo?: { json: string; version: number; bytes: number } | null;
  } | null = null;
  private pendingRoad: {
    surface: RoadSurface;
    points: RoadPoint[];
    oneWay: boolean;
    layer: number;
    lanesPerDir: RoadLanesPerDir;
    guardrail: RoadGuardrailMode;
  } | null = null;
  private pointerWorld: { x: number; y: number } = { x: 0, y: 0 };
  private lastPointerIsTouch: boolean = false;
  private rightClickPending: { screenX: number; screenY: number } | null = null;
  private lastClickTime: number = 0;
  private lastClickX: number = 0;
  private lastClickY: number = 0;
  public newRoadSurface: RoadSurface = 'asphalt';
  public newRoadWidth: number = 128;
  public newRoadOneWay: boolean = false;
  public newRoadLayer: number = 0;
  public newRoadLanesPerDir: RoadLanesPerDir = 1;
  public newRoadGuardrail: RoadGuardrailMode = 'none';
  private roadDirtySinceRelease: boolean = false;
  private intersectionsDirtySinceRelease: boolean = false;
  public snapToRoads: boolean = true;
  public isolateSelectedRoad: boolean = false;
  private lastSnapResult: RoadSnapResult | null = null;
  private overlappingRoads: RoadData[] = [];
  private weldCache: { version: number; roadId: string; result: { hasWeldTarget: boolean; hasMergeTarget: boolean } } | null = null;
  private keyShift: Phaser.Input.Keyboard.Key | null = null;
  private keyCtrl: Phaser.Input.Keyboard.Key | null = null;

  // ---- Intersection tool state ----
  public selectedIntersectionNode: IntersectionNode | null = null;
  private intersectionOverlay!: Phaser.GameObjects.Graphics;
  private intersectionSystem!: IntersectionSystem;
  /** Traffic-light world objects created by the editor for signalized nodes. */
  public intersectionTrafficLights: Map<string, string[]> = new Map(); // nodeId -> object ids

  // ---- Object tool state ----
  public selectedObject: WorldObject | null = null;
  /** Multi-selection (CTRL+click): ids of all selected objects. `selectedObject` is the primary. */
  private selectedObjects: Set<string> = new Set();
  private objectDrag: {
    obj: WorldObject; grabX: number; grabY: number;
    mode: 'move' | 'rotate' | 'resize';
    startX?: number; startY?: number;
    corner?: number; startAngle?: number; startPointerAngle?: number;
    startW?: number; startH?: number;
    /** Resize anchor: the OPPOSITE corner's world position at drag start (stays pinned). */
    pinX?: number; pinY?: number;
    /** Group move: starting positions of every selected object (multi-selection). */
    groupStart?: Array<{ id: string; x: number; y: number }>;
  } | null = null;

  // ---- Add tool (place new objects from the catalog) ----
  public addType: AddObjectSpec = { type: 'wall', w: 220, h: 26, label: 'Muro' };

  // ---- Terrain brush tool state ----
  public terrainBrushMaterial: TerrainPaintMaterial = 'concrete';
  public terrainBrushMode: 'paint' | 'erase' = 'paint';
  public terrainBrushRadius: number = 96;
  public terrainBrushClipWater: boolean = true;
  private terrainDrag: { points: Array<{ x: number; y: number }> } | null = null;
  private terrainBrushPreviewCache = new PixelatedBrushPreviewCache();

  /** Rotação com snap para ângulos múltiplos de 45° (ativo por padrão). */
  public rotationSnap: boolean = true;

  /** Snap-to-Grid para alinhar edifícios, objectos, pontos de estrada e spawn. */
  public gridSnap: boolean = true;
  public gridSize: EditorGridSize = DEFAULT_EDITOR_GRID_SIZE;
  private gridSnapIndicator: { x: number; y: number } | null = null;

  /** Limiar (graus) dentro do qual o ângulo salta para o múltiplo mais próximo do passo. */
  public static readonly ROTATION_SNAP_STEP_DEG = 45;
  public static readonly ROTATION_SNAP_THRESHOLD_DEG = 12;

  // ======================================================================
  // UNDO STACK — snapshots do estado completo do mundo antes de cada mutação
  // (sessão de editor: desfaz uma operação de cada vez)
  // ======================================================================

  private undoStack: Array<{ json: string; version: number; bytes: number }> = [];
  private undoBytes: number = 0;
  private readonly undoLimit = 60;
  private readonly undoMaxBytes = 12 * 1024 * 1024; // 12 MB cap on retained undo JSON snapshots

  /** Captura um snapshot do mundo atual sem empilhar na stack de undo. */
  private captureUndoSnapshot(): { json: string; version: number; bytes: number } {
    const json = this.mainScene.world.exportJSON(false);
    return {
      json,
      version: this.mainScene.world.version,
      bytes: json.length * 2, // UTF-16 approximate memory footprint in JS strings
    };
  }

  /** Empilha um snapshot previamente capturado na stack de undo (com deduplicação e teto de memória). */
  private commitUndoSnapshot(snap: { json: string; version: number; bytes: number }) {
    const prev = this.undoStack[this.undoStack.length - 1];
    if (prev && prev.json === snap.json) return;

    this.undoStack.push(snap);
    this.undoBytes += snap.bytes;

    while (
      this.undoStack.length > 1 &&
      (this.undoStack.length > this.undoLimit || this.undoBytes > this.undoMaxBytes)
    ) {
      const evicted = this.undoStack.shift();
      if (evicted) this.undoBytes -= evicted.bytes;
    }
  }

  /** Guarda um snapshot do mundo atual (chamar imediatamente antes de mutar). */
  private pushUndo() {
    this.commitUndoSnapshot(this.captureUndoSnapshot());
  }

  private clearUndoStack() {
    this.undoStack = [];
    this.undoBytes = 0;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /** Restaura o último snapshot, desfazendo a última operação da sessão. */
  public undo() {
    if (this.undoStack.length === 0) return;
    const snap = this.undoStack.pop()!;
    this.undoBytes = Math.max(0, this.undoBytes - snap.bytes);
    this.mainScene.world.importJSON(snap.json);
    this.mainScene.world.version = snap.version + 1;
    this.selectedObject = null;
    this.selectedObjects.clear();
    this.objectDrag = null;
    this.selectedRoad = null;
    this.selectedPointIndex = null;
    this.roadDrag = null;
    this.pendingRoad = null;
    this.terrainDrag = null;
    this.rightClickPending = null;
    this.isolateSelectedRoad = false;
    this.overlappingRoads = [];
    this.lastSnapResult = null;
    this.weldCache = null;
    // Recria as entidades vivas dos atrelados (editor-placed trailers) e sincroniza HUBs
    this.mainScene.rebuildTrailers(true);
    this.garageSystem.syncFromWorld(this.mainScene.world.objects);
  }

  /** Cancela toda a sessão: restaura o mundo ao estado de entrada no editor. */
  public cancelSession() {
    this.mainScene.world.endEditorSession(false);
    this.clearUndoStack();
    this.selectedObject = null;
    this.selectedObjects.clear();
    this.objectDrag = null;
    this.compoundDrag = null;
    this.terrainDrag = null;
    this.selectedRoad = null;
    this.selectedPointIndex = null;
    this.roadDrag = null;
    this.pendingRoad = null;
    this.rightClickPending = null;
    this.isolateSelectedRoad = false;
    this.overlappingRoads = [];
    this.lastSnapResult = null;
    this.weldCache = null;
    this.mainScene.rebuildTrailers(true);
    this.garageSystem.syncFromWorld(this.mainScene.world.objects);
    this.mainScene.world.version++;
  }

  public static readonly MIN_ZOOM = 0.04;
  public static readonly MAX_ZOOM = 1.8;

  constructor() {
    super({ key: 'EditorScene' });
  }

  public create() {
    this.mainScene = this.scene.get('MainScene') as MainScene;
    this.garageSystem = GarageSystem.getInstance();
    this.roadNetwork = RoadNetwork.getInstance();

    // Marca o ponto de partida da sessão de editor (para o botão Cancelar).
    this.mainScene.world.beginEditorSession();
    this.clearUndoStack();
    this.events.once('shutdown', () => {
      this.clearUndoStack();
      this.uiListeners.clear();
      this.lastEmittedUI = null;
    });

    // Enable multi-touch pointers for touch pan & pinch-to-zoom (guard against re-adding across editor toggles)
    if (this.input.manager.pointersTotal < 4) {
      this.input.addPointer(4 - this.input.manager.pointersTotal);
    }

    // Seamless handoff: start the editor camera exactly where the drive camera is looking
    const mainCam = this.mainScene.cameras.main;
    this.cameras.main.setZoom(Phaser.Math.Clamp(mainCam.zoom, EditorScene.MIN_ZOOM, EditorScene.MAX_ZOOM));
    this.cameras.main.centerOn(mainCam.midPoint.x, mainCam.midPoint.y);

    this.gridOverlay = this.add.graphics();
    this.gridOverlay.setDepth(101);

    this.roadOverlay = this.add.graphics();
    this.roadOverlay.setDepth(102);

    this.intersectionOverlay = this.add.graphics();
    this.intersectionOverlay.setDepth(103);

    this.intersectionSystem = IntersectionSystem.getInstance();
    this.input.mouse?.disableContextMenu();

    this.setupPointerInteractions();
    this.setupKeyboardPan();
  }

  private updatePointerKind(pointer: Phaser.Input.Pointer) {
    const ev = pointer.event;
    if (ev && 'pointerType' in ev && typeof ev.pointerType === 'string') {
      this.lastPointerIsTouch = ev.pointerType === 'touch';
    } else {
      this.lastPointerIsTouch = pointer.wasTouch;
    }
  }

  private setupPointerInteractions() {
    // Zoom in editor with mouse wheel (pivots around cursor point)
    this.input.on('wheel', (pointer: Phaser.Input.Pointer, _gameObjects: Phaser.GameObjects.GameObject[], _deltaX: number, deltaY: number) => {
      const zoomFactor = deltaY > 0 ? 0.88 : 1.14;
      const currentZoom = this.cameras.main.zoom;
      const targetZoom = Phaser.Math.Clamp(currentZoom * zoomFactor, EditorScene.MIN_ZOOM, EditorScene.MAX_ZOOM);

      // Pivot zoom at pointer world coordinates
      const worldBefore = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.cameras.main.setZoom(targetZoom);
      const worldAfter = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.cameras.main.scrollX += worldBefore.x - worldAfter.x;
      this.cameras.main.scrollY += worldBefore.y - worldAfter.y;
    });

    // Pointer Down (Pan buttons / two-finger / right-click vs right-drag / pending gesture)
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.updatePointerKind(pointer);
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;

      // Two-Finger Pinch / Pan ALWAYS wins — no matter the active tool, it
      // cancels any pending gesture or in-progress tool drag (while keeping pendingRoad intact).
      if (p1.isDown && p2.isDown) {
        this.cancelGesture();
        this.rightClickPending = null;
        this.prevPinchDist = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
        this.lastDragX = (p1.x + p2.x) / 2;
        this.lastDragY = (p1.y + p2.y) / 2;
        return;
      }

      const isSpaceHeld = this.keySpace && this.keySpace.isDown;
      if (pointer.rightButtonDown() && this.editorTool !== 'pan' && !isSpaceHeld) {
        this.cancelGesture();
        this.rightClickPending = { screenX: pointer.x, screenY: pointer.y };
        this.lastDragX = pointer.x;
        this.lastDragY = pointer.y;
        return;
      }

      const shouldPan = this.editorTool === 'pan' || pointer.middleButtonDown() || pointer.rightButtonDown() || isSpaceHeld;

      if (shouldPan) {
        this.cancelGesture();
        this.rightClickPending = null;
        this.isDraggingPan = true;
        this.lastDragX = pointer.x;
        this.lastDragY = pointer.y;
        return;
      }

      if (this.mainScene.isPointerOverMinimap(pointer)) return;

      // Start a pending gesture. Nothing executes yet: on first significant
      // move it becomes a tool drag (if it starts on something editable) or a
      // pan; if released without moving it counts as a tap (click action).
      const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.gesture = {
        screenX: pointer.x, screenY: pointer.y,
        worldX: wp.x, worldY: wp.y,
        isPan: false, toolDrag: false, decided: false,
      };
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      this.updatePointerKind(pointer);
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;

      // Two-Finger Touch Pinch Zoom & Pan
      if (p1.isDown && p2.isDown) {
        const currentDist = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
        if (this.prevPinchDist > 0) {
          const pinchRatio = currentDist / this.prevPinchDist;
          const newZoom = Phaser.Math.Clamp(this.cameras.main.zoom * pinchRatio, EditorScene.MIN_ZOOM, EditorScene.MAX_ZOOM);
          this.cameras.main.setZoom(newZoom);
        }
        this.prevPinchDist = currentDist;

        // Two-finger pan
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const dx = midX - this.lastDragX;
        const dy = midY - this.lastDragY;
        this.cameras.main.scrollX -= dx / this.cameras.main.zoom;
        this.cameras.main.scrollY -= dy / this.cameras.main.zoom;
        this.lastDragX = midX;
        this.lastDragY = midY;
        return;
      }

      // Promote pending right-click to camera pan if dragged beyond 8px
      if (this.rightClickPending) {
        const dist = Phaser.Math.Distance.Between(
          pointer.x,
          pointer.y,
          this.rightClickPending.screenX,
          this.rightClickPending.screenY,
        );
        if (dist > 8) {
          this.rightClickPending = null;
          this.isDraggingPan = true;
        } else {
          return;
        }
      }

      // Single-Pointer Pan Dragging (with Pan tool, right-drag, middle-drag, or Space+drag)
      if (this.isDraggingPan) {
        const dx = pointer.x - this.lastDragX;
        const dy = pointer.y - this.lastDragY;
        this.cameras.main.scrollX -= dx / this.cameras.main.zoom;
        this.cameras.main.scrollY -= dy / this.cameras.main.zoom;
        this.lastDragX = pointer.x;
        this.lastDragY = pointer.y;
        return;
      }

      const wp = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      this.pointerWorld = { x: wp.x, y: wp.y };

      // Pending gesture: classify on first significant move
      if (this.gesture) {
        const gs = this.gesture;
        if (!gs.decided) {
          const moved = Phaser.Math.Distance.Between(pointer.x, pointer.y, gs.screenX, gs.screenY);
          const threshold = this.editorTool === 'terrain' ? 4 : 12;
          if (moved > threshold) {
            gs.decided = true;
            gs.toolDrag = this.tryStartToolDrag(gs.worldX, gs.worldY);
            if (!gs.toolDrag) {
              gs.isPan = true;
              this.lastDragX = pointer.x;
              this.lastDragY = pointer.y;
            }
          }
        }
        if (gs.isPan) {
          const dx = pointer.x - this.lastDragX;
          const dy = pointer.y - this.lastDragY;
          this.cameras.main.scrollX -= dx / this.cameras.main.zoom;
          this.cameras.main.scrollY -= dy / this.cameras.main.zoom;
          this.lastDragX = pointer.x;
          this.lastDragY = pointer.y;
        } else if (gs.toolDrag) {
          this.applyToolDrag(wp);
        }
      }
    });

    const handlePointerRelease = () => {
      const p1 = this.input.pointer1;
      const p2 = this.input.pointer2;
      if (p1.isDown || p2.isDown) return; // another finger/button still active

      // Short right-click (no drag): finish or cancel active pending road right on the canvas
      if (this.rightClickPending) {
        this.rightClickPending = null;
        if (this.editorTool === 'road' && this.pendingRoad) {
          if (this.pendingRoad.points.length >= 2) {
            this.finishPendingRoad();
          } else {
            this.removeLastPendingPoint();
          }
        }
        this.cancelGesture();
        this.lastSnapResult = null;
        this.isDraggingPan = false;
        this.prevPinchDist = 0;
        return;
      }

      // A gesture that never became a drag is a TAP → run the tool's click action
      if (this.gesture && !this.gesture.isPan && !this.gesture.toolDrag) {
        const gs = this.gesture;
        if (this.editorTool === 'road') this.roadTap(gs.worldX, gs.worldY);
        else if (this.editorTool === 'terrain') this.terrainTap(gs.worldX, gs.worldY);
        else if (this.editorTool === 'object') this.objectTap(gs.worldX, gs.worldY);
        else if (this.editorTool === 'spawn') this.spawnTap(gs.worldX, gs.worldY);
        else if (this.editorTool === 'add') this.addTap(gs.worldX, gs.worldY);
        else if (this.editorTool === 'compound') this.compoundTap(gs.worldX, gs.worldY);
      }
      // Fim de um marquee da ferramenta Composto → consolidar
      if (this.gesture && this.gesture.toolDrag && this.editorTool === 'compound') {
        this.finishCompoundDrag();
      }
      // Fim de um traço da ferramenta Terreno → gravar e re-renderizar chunks tocados
      if (this.gesture && this.gesture.toolDrag && this.editorTool === 'terrain') {
        this.finishTerrainDrag();
      }
      const draggedRoadStartBounds = this.roadDrag?.startBounds ?? null;
      this.cancelGesture();
      this.lastSnapResult = null;
      this.gridSnapIndicator = null;
      this.isDraggingPan = false;
      this.prevPinchDist = 0;
      if (this.intersectionsDirtySinceRelease) {
        this.intersectionsDirtySinceRelease = false;
        this.roadNetwork.rebuildIntersections();
      }
      if (this.roadDirtySinceRelease) {
        this.roadDirtySinceRelease = false;
        if (draggedRoadStartBounds) {
          this.invalidateTerrainRegionBounds(draggedRoadStartBounds);
        }
        if (this.editorTool === 'road' && this.selectedRoad) {
          this.invalidateTerrainForRoad(this.selectedRoad);
        }
        this.garageSystem.syncFromWorld(this.mainScene.world.objects);
        this.mainScene.world.version++; // refresh minimap once per drag
      }
    };

    this.input.on('pointerup', handlePointerRelease);
    this.input.on('pointercancel', handlePointerRelease);
  }

  /** Ends the current gesture and any in-progress tool drag (data is kept). */
  private cancelGesture() {
    this.gesture = null;
    this.roadDrag = null;
    this.objectDrag = null;
    this.compoundDrag = null;
    this.terrainDrag = null;
    this.gridSnapIndicator = null;
  }

  /** On first significant move of a gesture: begin a tool drag when the press started on something editable. */
  private tryStartToolDrag(x: number, y: number): boolean {
    if (this.editorTool === 'road') return this.tryStartRoadDrag(x, y);
    if (this.editorTool === 'terrain') return this.tryStartTerrainDrag(x, y);
    if (this.editorTool === 'object') return this.tryStartObjectDrag(x, y);
    if (this.editorTool === 'compound') return this.tryStartCompoundDrag(x, y);
    return false; // pan / spawn / add gestures become a pan
  }

  private applyToolDrag(wp: { x: number; y: number }) {
    if (this.roadDrag) this.applyRoadDrag(wp);
    else if (this.terrainDrag) this.applyTerrainDrag(wp);
    else if (this.objectDrag) this.applyObjectDrag(wp);
    else if (this.compoundDrag) this.applyCompoundDrag(wp);
  }

  /** True when focus is inside an HTML text input/textarea (e.g. Hub Sign Inspector). */
  private isTypingInInput(e?: KeyboardEvent): boolean {
    const check = (el: EventTarget | Element | null | undefined): boolean => {
      if (!el || !(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    return check(e?.target) || check(typeof document !== 'undefined' ? document.activeElement : null);
  }

  private editorCursors: {
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
  } | null = null;

  private setupKeyboardPan() {
    if (!this.input.keyboard) return;

    this.keySpace = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE, false);
    this.keyShift = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT, false);
    this.keyCtrl = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.CTRL, false);
    this.editorCursors = {
      up: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.UP, false),
      down: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN, false),
      left: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT, false),
      right: this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT, false),
    };

    // Instant Drive Test with Tab
    this.input.keyboard.on('keydown-TAB', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      e.preventDefault();
      if (this.mainScene.isEditorMode) this.mainScene.toggleEditorMode();
    });

    // Road tool shortcuts
    this.input.keyboard.on('keydown-ENTER', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if (this.editorTool === 'road') this.finishPendingRoad();
    });
    this.input.keyboard.on('keydown-ESC', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if (this.editorTool === 'road') {
        this.pendingRoad = null;
        this.rightClickPending = null;
        this.selectedRoad = null;
        this.selectedPointIndex = null;
        this.isolateSelectedRoad = false;
        this.overlappingRoads = [];
        this.lastSnapResult = null;
      } else if (this.editorTool === 'object') {
        this.selectedObject = null;
        this.selectedObjects.clear();
      } else if (this.editorTool === 'compound') {
        this.selectedObject = null;
        this.selectedObjects.clear();
      } else if (this.editorTool === 'terrain') {
        if (this.terrainDrag) this.terrainDrag = null;
        else if (this.terrainBrushMode === 'erase') this.terrainBrushMode = 'paint';
      }
    });
    this.input.keyboard.on('keydown-BACKSPACE', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if (this.editorTool === 'road' && this.pendingRoad) {
        this.pendingRoad.points.pop();
        if (this.pendingRoad.points.length === 0) this.pendingRoad = null;
      }
    });
    this.input.keyboard.on('keydown-DELETE', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if (this.editorTool === 'road') this.deleteSelectedRoad();
      else if (this.editorTool === 'object') this.deleteSelectedObject();
      else if (this.editorTool === 'compound' && this.selectedObject) this.deleteSelectedObject();
    });
    // Rotate the selected object with R (+15°) / Shift+R (−15°)
    this.input.keyboard.on('keydown-R', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if (this.editorTool === 'object' && this.selectedObject) {
        this.rotateSelectedObject(e.shiftKey ? -15 : 15);
      }
    });

    // Toggle rotation snap to 45° multiples with Shift+S
    this.input.keyboard.on('keydown-S', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if (e.shiftKey && this.editorTool === 'object') {
        this.toggleRotationSnap();
      }
    });

    // Toggle Snap-to-Grid with G
    this.input.keyboard.on('keydown-G', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      this.toggleGridSnap();
    });

    // Undo last object operation with Ctrl+Z
    this.input.keyboard.on('keydown-Z', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if ((e.ctrlKey || e.metaKey) && !e.repeat && this.canUndo()) {
        e.preventDefault();
        const now = performance.now();
        if (now - this.lastUndoKeyAt < 150) return;
        this.lastUndoKeyAt = now;
        this.undo();
      }
    });

    // Duplicate / copy / paste the selected object (Ctrl+D / Ctrl+C / Ctrl+V)
    // Guards: ignore auto-repeat and debounce — Phaser 4 can deliver the same
    // keydown twice, which would duplicate/paste multiple objects at once.
    this.input.keyboard.on('keydown-D', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if (!(e.ctrlKey || e.metaKey) || e.repeat || this.editorTool !== 'object') return;
      e.preventDefault();
      const now = performance.now();
      if (now - this.lastDupKeyAt < 150) return;
      this.lastDupKeyAt = now;
      this.duplicateSelectedObject();
    });
    this.input.keyboard.on('keydown-C', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if ((e.ctrlKey || e.metaKey) && !e.repeat && this.editorTool === 'object' && this.selectedObject) {
        e.preventDefault();
        this.copySelectedObject();
      }
    });
    this.input.keyboard.on('keydown-V', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e)) return;
      if (!(e.ctrlKey || e.metaKey) || e.repeat || !this.clipboard) return;
      e.preventDefault();
      const now = performance.now();
      if (now - this.lastPasteKeyAt < 150) return;
      this.lastPasteKeyAt = now;
      this.pasteClipboard();
    });

    // Terrain brush shortcuts: [ / ] size, X toggle paint/erase
    this.input.keyboard.on('keydown-OPEN_BRACKET', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e) || this.editorTool !== 'terrain') return;
      this.setTerrainBrushRadius(this.terrainBrushRadius - 16);
    });
    this.input.keyboard.on('keydown-CLOSED_BRACKET', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e) || this.editorTool !== 'terrain') return;
      this.setTerrainBrushRadius(this.terrainBrushRadius + 16);
    });
    this.input.keyboard.on('keydown-X', (e: KeyboardEvent) => {
      if (this.isTypingInInput(e) || this.editorTool !== 'terrain' || e.ctrlKey || e.metaKey) return;
      this.terrainBrushMode = this.terrainBrushMode === 'paint' ? 'erase' : 'paint';
    });
  }

  // ======================================================================
  // TOOL SWITCHING
  // ======================================================================

  public setTool(tool: 'pan' | 'road' | 'terrain' | 'object' | 'spawn' | 'add' | 'compound') {
    this.editorTool = tool;
    this.gridSnapIndicator = null;
    if (tool !== 'road') {
      this.pendingRoad = null;
      this.roadDrag = null;
      this.rightClickPending = null;
      this.selectedRoad = null;
      this.selectedPointIndex = null;
      this.isolateSelectedRoad = false;
      this.overlappingRoads = [];
      this.lastSnapResult = null;
    }
    if (tool !== 'object') {
      this.selectedObject = null;
      this.selectedObjects.clear();
      this.objectDrag = null;
    }
    if (tool !== 'compound') this.compoundDrag = null;
    if (tool !== 'terrain') {
      this.terrainDrag = null;
      this.terrainBrushPreviewCache.invalidate();
    }
    // Intersection selection persists across tools so the user can toggle
    // signals from any tool; cleared explicitly via clearIntersectionSelection.
  }

  // ======================================================================
  // TERRAIN BRUSH TOOL (freeform surface painting + shoreline-safe eraser)
  // ======================================================================

  private terrainTap(x: number, y: number) {
    const pt = { x: Math.round(x), y: Math.round(y) };
    if (this.terrainBrushMode === 'erase') {
      const snap = this.captureUndoSnapshot();
      const changed = this.mainScene.world.terrain.erasePaintAt([pt], this.terrainBrushRadius);
      if (changed) {
        this.commitUndoSnapshot(snap);
        this.mainScene.world.version++;
      }
      return;
    }
    this.pushUndo();
    this.mainScene.world.terrain.addPaintStroke({
      material: this.terrainBrushMaterial,
      radius: this.terrainBrushRadius,
      clipWater: this.terrainBrushClipWater,
      points: [pt],
    });
    this.mainScene.world.version++;
  }

  private tryStartTerrainDrag(x: number, y: number): boolean {
    this.terrainDrag = { points: [{ x: Math.round(x), y: Math.round(y) }] };
    return true;
  }

  private applyTerrainDrag(wp: { x: number; y: number }) {
    if (!this.terrainDrag) return;
    const pts = this.terrainDrag.points;
    const last = pts[pts.length - 1];
    const minStep = Math.max(6, this.terrainBrushRadius * 0.14);
    if (!last || Phaser.Math.Distance.Between(wp.x, wp.y, last.x, last.y) >= minStep) {
      pts.push({ x: Math.round(wp.x), y: Math.round(wp.y) });
    }
  }

  private finishTerrainDrag() {
    if (!this.terrainDrag || this.terrainDrag.points.length === 0) {
      this.terrainDrag = null;
      return;
    }
    const pts = this.terrainDrag.points;
    this.terrainDrag = null;

    if (this.terrainBrushMode === 'erase') {
      const snap = this.captureUndoSnapshot();
      const changed = this.mainScene.world.terrain.erasePaintAt(pts, this.terrainBrushRadius);
      if (changed) {
        this.commitUndoSnapshot(snap);
        this.mainScene.world.version++;
      }
      return;
    }

    this.pushUndo();
    this.mainScene.world.terrain.addPaintStroke({
      material: this.terrainBrushMaterial,
      radius: this.terrainBrushRadius,
      clipWater: this.terrainBrushClipWater,
      points: pts,
    });
    this.mainScene.world.version++;
  }

  public setTerrainBrushMaterial(material: TerrainPaintMaterial) {
    this.terrainBrushMaterial = material;
    this.terrainBrushMode = 'paint';
  }

  public setTerrainBrushMode(mode: 'paint' | 'erase') {
    this.terrainBrushMode = mode;
  }

  public setTerrainBrushRadius(radius: number) {
    this.terrainBrushRadius = Phaser.Math.Clamp(Math.round(radius), 24, 360);
  }

  public setTerrainBrushClipWater(clipWater: boolean) {
    this.terrainBrushClipWater = clipWater;
  }

  public clearAllTerrainPaints() {
    if (this.mainScene.world.terrain.getPaintStrokeCount() === 0) return;
    const snap = this.captureUndoSnapshot();
    const changed = this.mainScene.world.terrain.clearAllPaintStrokes();
    if (changed) {
      this.commitUndoSnapshot(snap);
      this.mainScene.world.version++;
    }
  }

  public getTerrainUIState(): TerrainUIState {
    return {
      material: this.terrainBrushMaterial,
      mode: this.terrainBrushMode,
      radius: this.terrainBrushRadius,
      clipWater: this.terrainBrushClipWater,
      strokeCount: this.mainScene?.world?.terrain?.getPaintStrokeCount() ?? 0,
    };
  }

  public toggleGridSnap(): boolean {
    this.gridSnap = !this.gridSnap;
    this.gridSnapIndicator = null;
    this.emitUIState(true);
    return this.gridSnap;
  }

  public setGridSnap(enabled: boolean): void {
    if (this.gridSnap === enabled) return;
    this.gridSnap = enabled;
    this.gridSnapIndicator = null;
    this.emitUIState(true);
  }

  public setGridSize(size: number): void {
    const next = normalizeEditorGridSize(size);
    if (this.gridSize === next) return;
    this.gridSize = next;
    this.emitUIState(true);
  }

  public isGridSnapActive(): boolean {
    return this.gridSnap && !this.keyShift?.isDown;
  }

  public snapWorldPoint(x: number, y: number): { x: number; y: number } {
    if (this.isGridSnapActive()) {
      return snapPointToGrid(x, y, this.gridSize);
    }
    return { x: Math.round(x), y: Math.round(y) };
  }

  public getGridUIState(): GridUIState {
    return {
      enabled: this.gridSnap,
      size: this.gridSize,
    };
  }

  /** Subscribes React UI to EditorScene state snapshots with shallow change detection. */
  public subscribeUI(listener: (snap: EditorUIStateSnapshot) => void): () => void {
    this.uiListeners.add(listener);
    const snap: EditorUIStateSnapshot = {
      editorTool: this.editorTool,
      road: this.getRoadUIState(),
      object: this.getObjectUIState(),
      terrain: this.getTerrainUIState(),
      grid: this.getGridUIState(),
    };
    this.lastEmittedUI = snap;
    listener(snap);
    return () => {
      this.uiListeners.delete(listener);
    };
  }

  /** Pushes updated UI state to subscribers only when at least one field actually changed. */
  public emitUIState(force = false): void {
    if (this.uiListeners.size === 0 || !this.mainScene) return;
    const road = this.getRoadUIState();
    const object = this.getObjectUIState();
    const terrain = this.getTerrainUIState();
    const grid = this.getGridUIState();
    const prev = this.lastEmittedUI;
    if (
      !force &&
      prev &&
      prev.editorTool === this.editorTool &&
      roadUIEqual(prev.road, road) &&
      objectUIEqual(prev.object, object) &&
      terrainUIEqual(prev.terrain, terrain) &&
      gridUIEqual(prev.grid, grid)
    ) {
      return;
    }
    const next: EditorUIStateSnapshot = {
      editorTool: this.editorTool,
      road: prev && roadUIEqual(prev.road, road) ? prev.road : road,
      object: prev && objectUIEqual(prev.object, object) ? prev.object : object,
      terrain: prev && terrainUIEqual(prev.terrain, terrain) ? prev.terrain : terrain,
      grid: prev && gridUIEqual(prev.grid, grid) ? prev.grid : grid,
    };
    this.lastEmittedUI = next;
    for (const listener of this.uiListeners) {
      listener(next);
    }
  }

  // ======================================================================
  // ROAD TOOL (draw by taps, select, drag; extend + twist on selected road)
  // ======================================================================

  /** Computes snapped coordinates when auto-snap is enabled (holding Shift bypasses temporarily). */
  private resolveSnap(
    x: number,
    y: number,
    layer: number,
    excludeRoadId?: string,
    prevPoint?: { x: number; y: number },
    prevPrevPoint?: { x: number; y: number },
  ): { x: number; y: number; snap: RoadSnapResult | null } {
    if (this.keyShift?.isDown) {
      return { x: Math.round(x), y: Math.round(y), snap: null };
    }
    if (this.snapToRoads) {
      const snapDist = Phaser.Math.Clamp(22 / this.cameras.main.zoom, 16, 40);
      const snap = this.roadNetwork.findRoadSnap(x, y, {
        snapDist,
        excludeRoadId,
        layer,
        prevPoint,
        prevPrevPoint,
      });
      if (snap) return { x: snap.x, y: snap.y, snap };
    }
    if (this.gridSnap) {
      const pt = snapPointToGrid(x, y, this.gridSize);
      return { x: pt.x, y: pt.y, snap: null };
    }
    return { x: Math.round(x), y: Math.round(y), snap: null };
  }

  /** Tap action of the road tool (called on gesture release without drag). */
  private roadTap(x: number, y: number) {
    const z = this.cameras.main.zoom;
    const handleTol = Phaser.Math.Clamp((this.lastPointerIsTouch ? 20 : 15) / z, this.lastPointerIsTouch ? 14 : 10, 48);
    const pendingTol = Phaser.Math.Clamp((this.lastPointerIsTouch ? 24 : 16) / z, this.lastPointerIsTouch ? 18 : 12, 56);
    const bodySlack = Phaser.Math.Clamp(8 / z, 5, 22);

    const now = this.time.now;
    const isDouble = now - this.lastClickTime < 350 && Phaser.Math.Distance.Between(x, y, this.lastClickX, this.lastClickY) < handleTol * 2;
    this.lastClickTime = now;
    this.lastClickX = x;
    this.lastClickY = y;

    if (this.pendingRoad) {
      const pts = this.pendingRoad.points;
      const lastIdx = pts.length - 1;
      const lastPt = pts[lastIdx];

      // Tapping / clicking again on the last placed point immediately finishes (≥2 pts) or cancels (1 pt).
      // Desktop double-click in place also lands here on the 2nd click without adding an extra point.
      if (lastPt && Phaser.Math.Distance.Between(x, y, lastPt.x, lastPt.y) <= pendingTol) {
        if (pts.length >= 2) {
          this.finishPendingRoad();
        } else {
          this.removeLastPendingPoint();
        }
        return;
      }

      // Avoid piling a redundant point directly on top of an earlier pending vertex
      for (let i = 0; i < lastIdx; i++) {
        if (Phaser.Math.Distance.Between(x, y, pts[i].x, pts[i].y) <= pendingTol) {
          return;
        }
      }

      const prev = lastPt;
      const prevPrev = pts.length >= 2 ? pts[lastIdx - 1] : undefined;
      const res = this.resolveSnap(x, y, this.pendingRoad.layer, undefined, prev, prevPrev);
      if (!prev || Phaser.Math.Distance.Between(res.x, res.y, prev.x, prev.y) > 24) {
        pts.push({ x: res.x, y: res.y, w: this.newRoadWidth });
        this.lastSnapResult = null;
      }
      return;
    }

    // 1. Selected road handles ALWAYS take priority over neighbouring roads & intersection nodes
    if (this.selectedRoad) {
      const selHandle = this.roadNetwork.hitTestHandle(x, y, handleTol, this.selectedRoad.id);
      if (selHandle) {
        this.selectedPointIndex = selHandle.index;
        return;
      }
    }

    // 2. When isolated, all taps only operate on the selected road (never switch or accidentally clear)
    if (this.isolateSelectedRoad && this.selectedRoad) {
      if (isDouble && this.roadNetwork.hitTestRoad(x, y, bodySlack, this.selectedRoad.id, true)) {
        const snap = this.captureUndoSnapshot();
        const inserted = this.roadNetwork.insertPoint(x, y, this.selectedRoad.id, true);
        if (inserted) {
          this.commitUndoSnapshot(snap);
          this.selectedRoad = inserted.road;
          this.selectedPointIndex = inserted.index;
          this.invalidateTerrainForRoad(inserted.road);
          this.mainScene.world.version++;
        }
      } else if (this.roadNetwork.hitTestRoad(x, y, bodySlack, this.selectedRoad.id, true)) {
        this.selectedPointIndex = null;
      }
      return;
    }

    // 3. Intersection node (only when NOT tapping any control-point handle)
    const anyHandle = this.roadNetwork.hitTestHandle(x, y, handleTol);
    if (!anyHandle) {
      const nodeTol = Phaser.Math.Clamp(16 / z, 10, 28);
      const node = this.intersectionSystem.getNodeAt(x, y, nodeTol);
      if (node) {
        this.selectedIntersectionNode = node;
        this.selectedRoad = null;
        this.selectedPointIndex = null;
        this.overlappingRoads = [];
        this.roadDrag = null;
        this.drawIntersectionOverlay();
        return;
      }
    }

    // 4. Road body → select (stick to current selectedRoad if cursor is also on it;
    //    double-click inserts a control point right onto the active road)
    const candidates = this.roadNetwork.hitTestRoadAll(x, y, bodySlack);
    if (candidates.length > 0) {
      this.overlappingRoads = candidates;
      this.selectedIntersectionNode = null;
      this.drawIntersectionOverlay();

      const activeCandidate = this.selectedRoad && candidates.some((r) => r.id === this.selectedRoad!.id)
        ? this.selectedRoad
        : candidates[0];

      if (isDouble) {
        const snap = this.captureUndoSnapshot();
        const inserted = this.roadNetwork.insertPoint(x, y, activeCandidate.id, true);
        if (inserted) {
          this.commitUndoSnapshot(snap);
          this.selectedRoad = inserted.road;
          this.selectedPointIndex = inserted.index;
          this.invalidateTerrainForRoad(inserted.road);
          this.mainScene.world.version++;
        }
        this.roadDrag = null;
        return;
      }

      if (this.selectedRoad !== activeCandidate) {
        this.selectedRoad = activeCandidate;
        this.selectedPointIndex = null;
      } else if (anyHandle && anyHandle.road.id === activeCandidate.id) {
        this.selectedPointIndex = anyHandle.index;
      } else {
        this.selectedPointIndex = null;
      }
      return;
    }

    // 5. Handle outside carriageway bounds → select that road & handle
    if (anyHandle) {
      this.selectedRoad = anyHandle.road;
      this.selectedPointIndex = anyHandle.index;
      this.overlappingRoads = [anyHandle.road];
      return;
    }

    // 6. Empty ground → start a new road (snaps start cleanly if near another road end/axis)
    this.selectedRoad = null;
    this.selectedPointIndex = null;
    this.overlappingRoads = [];
    this.isolateSelectedRoad = false;
    const startSnap = this.resolveSnap(x, y, this.newRoadLayer);
    this.pendingRoad = {
      surface: this.newRoadSurface,
      points: [{ x: startSnap.x, y: startSnap.y, w: this.newRoadWidth }],
      oneWay: this.newRoadOneWay,
      layer: this.newRoadLayer,
      lanesPerDir: this.newRoadLanesPerDir,
      guardrail: this.newRoadGuardrail,
    };
  }

  /** Begins a road drag when the press started on a handle or a road body. */
  private tryStartRoadDrag(x: number, y: number): boolean {
    const z = this.cameras.main.zoom;
    const handleTol = Phaser.Math.Clamp((this.lastPointerIsTouch ? 20 : 15) / z, this.lastPointerIsTouch ? 14 : 10, 48);
    const pendingTol = Phaser.Math.Clamp((this.lastPointerIsTouch ? 24 : 16) / z, this.lastPointerIsTouch ? 18 : 12, 56);
    const bodySlack = Phaser.Math.Clamp(8 / z, 5, 22);

    // 0. While drawing a road, dragging any placed pending point adjusts it smoothly;
    //    dragging outside pending points returns false so empty-ground drag / 1-finger pan works uninterrupted!
    if (this.pendingRoad) {
      const pts = this.pendingRoad.points;
      for (let i = pts.length - 1; i >= 0; i--) {
        if (Phaser.Math.Distance.Between(x, y, pts[i].x, pts[i].y) <= pendingTol) {
          this.roadDrag = { road: null, kind: 'pendingPoint', index: i, grabX: x, grabY: y };
          return true;
        }
      }
      return false;
    }

    // 1. Selected road handles ALWAYS take priority over adjacent roads & intersections
    if (this.selectedRoad) {
      const wi = this.roadNetwork.hitTestWidthHandle(this.selectedRoad, x, y, handleTol);
      if (wi !== null) {
        this.selectedPointIndex = wi;
        this.roadDrag = {
          road: this.selectedRoad, kind: 'width', index: wi, grabX: x, grabY: y,
          startBounds: { ...this.roadNetwork.getRoadBounds(this.selectedRoad) },
          pendingUndo: this.captureUndoSnapshot(),
        };
        return true;
      }

      if (!this.selectedRoad.closed && this.selectedRoad.points.length >= 2) {
        for (const which of ['start', 'end'] as const) {
          const hp = RoadNetwork.extendHandlePos(this.selectedRoad, which);
          if (Phaser.Math.Distance.Between(x, y, hp.x, hp.y) <= handleTol) {
            this.pushUndo();
            const startBounds = { ...this.roadNetwork.getRoadBounds(this.selectedRoad) };
            const end = which === 'end'
              ? this.selectedRoad.points[this.selectedRoad.points.length - 1]
              : this.selectedRoad.points[0];
            const idx = which === 'end'
              ? this.selectedRoad.points.length
              : 0;
            const point = { x: Math.round(hp.x), y: Math.round(hp.y), w: end?.w ?? this.newRoadWidth };
            this.roadNetwork.addPointAtEnd(this.selectedRoad.id, which, point);
            this.selectedPointIndex = idx;
            this.roadDrag = { road: this.selectedRoad, kind: 'point', index: idx, grabX: hp.x, grabY: hp.y, startBounds };
            this.roadDirtySinceRelease = true;
            return true;
          }
        }
      }

      if (this.selectedPointIndex !== null) {
        const tp = this.twistHandlePos(this.selectedRoad, this.selectedPointIndex);
        if (tp && Phaser.Math.Distance.Between(x, y, tp.x, tp.y) <= handleTol) {
          this.roadDrag = {
            road: this.selectedRoad, kind: 'twist', index: this.selectedPointIndex, grabX: x, grabY: y,
            startBounds: { ...this.roadNetwork.getRoadBounds(this.selectedRoad) },
            pendingUndo: this.captureUndoSnapshot(),
          };
          return true;
        }
      }

      // Control-point handle on the selected road (strictly prioritised over neighbouring roads)
      const selPt = this.roadNetwork.hitTestHandle(x, y, handleTol, this.selectedRoad.id);
      if (selPt) {
        this.selectedPointIndex = selPt.index;
        this.roadDrag = {
          road: this.selectedRoad, kind: 'point', index: selPt.index, grabX: x, grabY: y,
          startBounds: { ...this.roadNetwork.getRoadBounds(this.selectedRoad) },
          pendingUndo: this.captureUndoSnapshot(),
        };
        return true;
      }

      // Body of the selected road (protects against grabbing an overlapping road handle/body underneath)
      const selBody = this.roadNetwork.hitTestRoad(x, y, bodySlack, this.selectedRoad.id, true);
      if (selBody) {
        const p0 = selBody.points[0];
        this.roadDrag = {
          road: selBody, kind: 'road', index: null, grabX: x, grabY: y,
          startGrabX: x, startGrabY: y,
          startP0X: p0?.x ?? x, startP0Y: p0?.y ?? y,
          startBounds: { ...this.roadNetwork.getRoadBounds(selBody) },
          pendingUndo: this.captureUndoSnapshot(),
        };
        return true;
      }

      // In isolated mode, never touch any other road
      if (this.isolateSelectedRoad) return false;
    }

    // 2. Position handle of any road (nearest within tolerance)
    const handle = this.roadNetwork.hitTestHandle(x, y, handleTol);
    if (handle) {
      this.selectedRoad = handle.road;
      this.selectedPointIndex = handle.index;
      this.overlappingRoads = [handle.road];
      this.roadDrag = {
        road: handle.road, kind: 'point', index: handle.index, grabX: x, grabY: y,
        startBounds: { ...this.roadNetwork.getRoadBounds(handle.road) },
        pendingUndo: this.captureUndoSnapshot(),
      };
      return true;
    }

    // 3. Road body → select + drag the whole road from this grab point
    const candidates = this.roadNetwork.hitTestRoadAll(x, y, bodySlack);
    const body = candidates[0] ?? null;
    if (body) {
      const p0 = body.points[0];
      this.selectedRoad = body;
      this.selectedPointIndex = null;
      this.overlappingRoads = candidates;
      this.roadDrag = {
        road: body, kind: 'road', index: null, grabX: x, grabY: y,
        startGrabX: x, startGrabY: y,
        startP0X: p0?.x ?? x, startP0Y: p0?.y ?? y,
        startBounds: { ...this.roadNetwork.getRoadBounds(body) },
        pendingUndo: this.captureUndoSnapshot(),
      };
      return true;
    }

    return false;
  }

  private applyRoadDrag(wp: { x: number; y: number }) {
    if (!this.roadDrag) return;
    const d = this.roadDrag;

    if (d.kind === 'pendingPoint' && d.index !== null) {
      if (!this.pendingRoad) return;
      const pts = this.pendingRoad.points;
      const idx = d.index;
      if (!pts[idx]) return;
      let prevPt: { x: number; y: number } | undefined;
      let prevPrevPt: { x: number; y: number } | undefined;
      if (idx > 0) {
        prevPt = pts[idx - 1];
        if (idx >= 2) prevPrevPt = pts[idx - 2];
      } else if (pts.length >= 2) {
        prevPt = pts[1];
        if (pts.length >= 3) prevPrevPt = pts[2];
      }
      const res = this.resolveSnap(wp.x, wp.y, this.pendingRoad.layer, undefined, prevPt, prevPrevPt);
      this.lastSnapResult = res.snap;
      pts[idx].x = res.x;
      pts[idx].y = res.y;
      this.pointerWorld = { x: res.x, y: res.y };
      return;
    }

    if (!d.road) return;

    const flushUndo = () => {
      if (d.pendingUndo) {
        this.commitUndoSnapshot(d.pendingUndo);
        d.pendingUndo = null;
      }
    };

    if (d.kind === 'width' && d.index !== null) {
      const p = d.road.points[d.index];
      if (p) {
        const nrm = RoadNetwork.pointNormal(d.road, d.index);
        const proj = Math.abs((wp.x - p.x) * nrm.nx + (wp.y - p.y) * nrm.ny) * 2;
        const clampedW = Phaser.Math.Clamp(Math.round(proj), 44, 480);
        if (clampedW !== Math.round(p.w)) {
          flushUndo();
          this.roadNetwork.setPointWidth(d.road.id, d.index, clampedW, true);
          this.roadDirtySinceRelease = true;
          this.intersectionsDirtySinceRelease = true;
        }
      }
    } else if (d.kind === 'point' && d.index !== null) {
      const pts = d.road.points;
      const n = pts.length;
      const idx = d.index;
      const p = pts[idx];
      if (!p) return;
      let prevPt: { x: number; y: number } | undefined;
      let prevPrevPt: { x: number; y: number } | undefined;
      if (!d.road.closed && n >= 2) {
        if (idx === n - 1) {
          prevPt = pts[idx - 1];
          if (n >= 3) prevPrevPt = pts[idx - 2];
        } else if (idx === 0) {
          prevPt = pts[1];
          if (n >= 3) prevPrevPt = pts[2];
        }
      }
      const res = this.resolveSnap(wp.x, wp.y, d.road.layer ?? 0, d.road.id, prevPt, prevPrevPt);
      this.lastSnapResult = res.snap;
      this.gridSnapIndicator = !res.snap && this.isGridSnapActive() ? { x: res.x, y: res.y } : null;
      const prevX = p.x;
      const prevY = p.y;
      this.roadNetwork.movePoint(d.road.id, idx, res.x, res.y, true);
      if (p.x !== prevX || p.y !== prevY) {
        flushUndo();
        this.roadDirtySinceRelease = true;
        this.intersectionsDirtySinceRelease = true;
      }
    } else if (d.kind === 'twist' && d.index !== null) {
      const p = d.road.points[d.index];
      if (p) {
        const base = RoadNetwork.baseTangentAngle(d.road, d.index);
        let delta = Math.atan2(wp.y - p.y, wp.x - p.x) - base;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        const clamped = Phaser.Math.Clamp(delta, -Math.PI / 3, Math.PI / 3);
        if (Math.abs(clamped - (p.twist ?? 0)) > 0.001) {
          flushUndo();
          this.roadNetwork.setPointTwist(d.road.id, d.index, clamped, true);
          this.roadDirtySinceRelease = true;
          this.intersectionsDirtySinceRelease = true;
        }
      }
    } else {
      const curP0 = d.road.points[0];
      if (curP0 && d.startP0X !== undefined && d.startP0Y !== undefined && d.startGrabX !== undefined && d.startGrabY !== undefined) {
        const rawP0X = d.startP0X + (wp.x - d.startGrabX);
        const rawP0Y = d.startP0Y + (wp.y - d.startGrabY);
        const targetP0 = this.snapWorldPoint(rawP0X, rawP0Y);
        const dx = Math.round(targetP0.x - curP0.x);
        const dy = Math.round(targetP0.y - curP0.y);
        this.gridSnapIndicator = this.isGridSnapActive() ? targetP0 : null;
        if (dx !== 0 || dy !== 0) {
          flushUndo();
          this.roadNetwork.translateRoad(d.road.id, dx, dy, true);
          this.roadDirtySinceRelease = true;
          this.intersectionsDirtySinceRelease = true;
        }
      } else {
        const dx = Math.round(wp.x - d.grabX);
        const dy = Math.round(wp.y - d.grabY);
        if (dx !== 0 || dy !== 0) {
          flushUndo();
          this.roadNetwork.translateRoad(d.road.id, dx, dy, true);
          d.grabX += dx;
          d.grabY += dy;
          this.roadDirtySinceRelease = true;
          this.intersectionsDirtySinceRelease = true;
        }
      }
    }
  }

  private invalidateTerrainRegionBounds(
    b: { minX: number; minY: number; maxX: number; maxY: number },
    extraPad: number = 96,
  ) {
    this.mainScene.world.terrain.invalidateRegion(
      b.minX - extraPad,
      b.minY - extraPad,
      b.maxX + extraPad,
      b.maxY + extraPad,
      true,
    );
  }

  private invalidateTerrainForRoad(road: RoadData | null | undefined, extraPad: number = 96) {
    if (!road || road.points.length === 0) return;
    const b = this.roadNetwork.getRoadBounds(road);
    this.invalidateTerrainRegionBounds(b, extraPad);
  }

  public finishPendingRoad() {
    if (!this.pendingRoad) return;
    if (this.pendingRoad.points.length >= 2) {
      this.pushUndo();
      const road = this.roadNetwork.addRoad(
        this.pendingRoad.surface,
        this.pendingRoad.points,
        false,
        this.pendingRoad.oneWay,
        this.pendingRoad.layer,
        this.pendingRoad.guardrail,
        this.pendingRoad.lanesPerDir,
      );
      this.invalidateTerrainForRoad(road);
      this.selectedRoad = road;
      this.overlappingRoads = [road];
    }
    this.pendingRoad = null;
    this.rightClickPending = null;
    this.selectedPointIndex = null;
    this.lastSnapResult = null;
    this.mainScene.world.version++;
  }

  public removeLastPendingPoint() {
    if (!this.pendingRoad) return;
    this.pendingRoad.points.pop();
    if (this.pendingRoad.points.length === 0) {
      this.pendingRoad = null;
      this.lastSnapResult = null;
    }
  }

  public deleteSelectedRoad() {
    if (!this.selectedRoad) return;
    const deleted = this.selectedRoad;
    const deletedBounds = { ...this.roadNetwork.getRoadBounds(deleted) };
    this.pushUndo();
    this.roadNetwork.removeRoad(deleted.id);
    this.invalidateTerrainRegionBounds(deletedBounds);
    this.selectedRoad = null;
    this.selectedPointIndex = null;
    this.roadDrag = null;
    this.isolateSelectedRoad = false;
    this.overlappingRoads = [];
    this.mainScene.world.version++;
  }

  public setRoadSurface(surface: RoadSurface) {
    this.newRoadSurface = surface;
    if (this.selectedRoad) {
      this.pushUndo();
      this.roadNetwork.setRoadSurface(this.selectedRoad.id, surface);
      this.mainScene.world.version++;
    }
  }

  public setRoadLanesPerDir(lanesPerDir: RoadLanesPerDir) {
    const norm: RoadLanesPerDir = lanesPerDir >= 3 ? 3 : lanesPerDir === 2 ? 2 : 1;
    this.newRoadLanesPerDir = norm;
    const targetOneWay = this.selectedRoad ? Boolean(this.selectedRoad.oneWay) : this.pendingRoad ? this.pendingRoad.oneWay : this.newRoadOneWay;
    const recommendedW = targetOneWay
      ? (norm === 3 ? 208 : norm === 2 ? 144 : 96)
      : (norm === 3 ? 336 : norm === 2 ? 240 : 128);

    if (this.pendingRoad) {
      this.pendingRoad.lanesPerDir = norm;
      if (norm >= 2) {
        for (const p of this.pendingRoad.points) {
          if (p.w < recommendedW) p.w = recommendedW;
        }
        if (this.newRoadWidth < recommendedW) this.newRoadWidth = recommendedW;
      }
    }
    if (this.selectedRoad) {
      this.pushUndo();
      this.roadNetwork.setRoadLanesPerDir(this.selectedRoad.id, norm);
      if (norm >= 2) {
        const minW = Math.min(...this.selectedRoad.points.map((p) => p.w));
        if (minW < recommendedW) {
          for (let i = 0; i < this.selectedRoad.points.length; i++) {
            if (this.selectedRoad.points[i].w < recommendedW) {
              this.roadNetwork.setPointWidth(this.selectedRoad.id, i, recommendedW, true);
            }
          }
          this.roadNetwork.rebuildIntersections();
        }
      }
      this.invalidateTerrainForRoad(this.selectedRoad);
      this.mainScene.world.version++;
    } else if (!this.pendingRoad) {
      this.newRoadWidth = recommendedW;
    }
  }

  public nudgeRoadWidth(delta: number) {
    if (this.selectedRoad && this.selectedPointIndex !== null) {
      const p = this.selectedRoad.points[this.selectedPointIndex];
      if (p) {
        this.pushUndo();
        this.roadNetwork.setPointWidth(this.selectedRoad.id, this.selectedPointIndex, p.w + delta);
        this.invalidateTerrainForRoad(this.selectedRoad);
        this.mainScene.world.version++;
      }
    } else if (this.selectedRoad) {
      this.pushUndo();
      this.roadNetwork.nudgeRoadWidth(this.selectedRoad.id, delta);
      this.invalidateTerrainForRoad(this.selectedRoad);
      this.mainScene.world.version++;
    } else {
      this.newRoadWidth = Phaser.Math.Clamp(this.newRoadWidth + delta, 48, 480);
    }
  }

  /** Screen position of the twist handle (edge-direction knob) of a point. */
  private twistHandlePos(road: RoadData, i: number): { x: number; y: number } | null {
    const p = road.points[i];
    if (!p) return null;
    const t = RoadNetwork.pointTangent(road, i);
    const dist = p.w / 2 + 52;
    return { x: p.x + t.tx * dist, y: p.y + t.ty * dist };
  }

  /** Toggle single/double direction — acts on the selection, pending road, or as default for new roads */
  public setRoadOneWay(oneWay: boolean) {
    this.newRoadOneWay = oneWay;
    if (this.pendingRoad) {
      this.pendingRoad.oneWay = oneWay;
    }
    if (this.selectedRoad) {
      this.pushUndo();
      this.roadNetwork.setRoadOneWay(this.selectedRoad.id, oneWay);
      this.mainScene.world.version++;
    }
  }

  /** Toggle ground (0) vs bridge/viaduct (1) — acts on pending/selected road or default for new roads */
  public setRoadLayer(layer: number) {
    const nextLayer = layer > 0 ? 1 : 0;
    this.newRoadLayer = nextLayer;
    if (this.pendingRoad) {
      this.pendingRoad.layer = nextLayer;
    }
    if (this.selectedRoad) {
      this.pushUndo();
      this.roadNetwork.setRoadLayer(this.selectedRoad.id, nextLayer);
      this.mainScene.world.version++;
    }
  }

  /** Set protective roadside guardrail mode ('none' | 'curves' | 'both' | 'left' | 'right') for ground roads */
  public setRoadGuardrail(mode: RoadGuardrailMode) {
    this.newRoadGuardrail = mode;
    if (this.pendingRoad) {
      this.pendingRoad.guardrail = mode;
    }
    if (this.selectedRoad) {
      this.pushUndo();
      this.roadNetwork.setRoadGuardrail(this.selectedRoad.id, mode);
      this.mainScene.world.version++;
    }
  }

  /** Set per-section guardrail override around the selected control point ('auto' | 'none' | 'left' | 'right' | 'both') */
  public setPointGuardrail(mode: RoadPointGuardrail) {
    if (!this.selectedRoad || this.selectedPointIndex === null) return;
    this.pushUndo();
    this.roadNetwork.setPointGuardrail(this.selectedRoad.id, this.selectedPointIndex, mode);
    this.mainScene.world.version++;
  }

  public nudgeTwist(deltaDeg: number) {
    if (!this.selectedRoad || this.selectedPointIndex === null) return;
    const p = this.selectedRoad.points[this.selectedPointIndex];
    if (!p) return;
    this.pushUndo();
    this.roadNetwork.setPointTwist(this.selectedRoad.id, this.selectedPointIndex, (p.twist ?? 0) + Phaser.Math.DegToRad(deltaDeg));
    this.invalidateTerrainForRoad(this.selectedRoad);
    this.mainScene.world.version++;
  }

  public resetTwist() {
    if (!this.selectedRoad || this.selectedPointIndex === null) return;
    this.pushUndo();
    this.roadNetwork.setPointTwist(this.selectedRoad.id, this.selectedPointIndex, 0);
    this.invalidateTerrainForRoad(this.selectedRoad);
    this.mainScene.world.version++;
  }

  public toggleRoadSnap() {
    this.snapToRoads = !this.snapToRoads;
    this.lastSnapResult = null;
  }

  public toggleIsolateRoad() {
    if (!this.selectedRoad) {
      this.isolateSelectedRoad = false;
      return;
    }
    this.isolateSelectedRoad = !this.isolateSelectedRoad;
  }

  public cycleOverlappingRoad() {
    if (this.overlappingRoads.length < 2) return;
    const curIdx = this.selectedRoad ? this.overlappingRoads.findIndex((r) => r.id === this.selectedRoad!.id) : -1;
    const next = this.overlappingRoads[(curIdx + 1) % this.overlappingRoads.length];
    this.selectedRoad = next;
    this.selectedPointIndex = null;
    this.roadDrag = null;
  }

  public weldSelectedRoadEnds(): { snappedCount: number; widthMatched: boolean } {
    if (!this.selectedRoad) return { snappedCount: 0, widthMatched: false };
    const status = this.roadNetwork.canWeldRoadEnds(this.selectedRoad.id, 90);
    if (!status.hasWeldTarget) return { snappedCount: 0, widthMatched: false };
    this.pushUndo();
    const res = this.roadNetwork.weldRoadEndpoints(this.selectedRoad.id, 90);
    if (res.snappedCount > 0) {
      this.invalidateTerrainForRoad(this.selectedRoad);
      this.mainScene.world.version++;
    }
    return res;
  }

  public mergeSelectedWithAdjacent(): boolean {
    if (!this.selectedRoad) return false;
    const status = this.roadNetwork.canWeldRoadEnds(this.selectedRoad.id, 75);
    if (!status.hasMergeTarget) return false;
    this.pushUndo();
    const merged = this.roadNetwork.mergeAdjacentRoads(this.selectedRoad.id, 75);
    if (!merged) return false;
    this.invalidateTerrainForRoad(merged);
    this.selectedRoad = merged;
    this.selectedPointIndex = null;
    this.overlappingRoads = [merged];
    this.mainScene.world.version++;
    return true;
  }

  public getRoadUIState(): RoadUIState {
    const selPoint = this.selectedRoad && this.selectedPointIndex !== null ? this.selectedRoad.points[this.selectedPointIndex] : null;
    const layer = this.selectedRoad
      ? (this.selectedRoad.layer ?? 0)
      : this.pendingRoad
        ? this.pendingRoad.layer
        : this.newRoadLayer;
    const guardrail: RoadGuardrailMode = this.selectedRoad
      ? (this.selectedRoad.guardrail ?? 'none')
      : this.pendingRoad
        ? this.pendingRoad.guardrail
        : this.newRoadGuardrail;
    const pointGuardrail: RoadPointGuardrail = selPoint?.guardrail ?? 'auto';
    let tooShort = false;
    if (layer > 0) {
      if (this.selectedRoad) {
        const cache = this.roadNetwork.getBridgeCaches().find((c) => c.road.id === this.selectedRoad!.id);
        tooShort = cache?.tooShort ?? false;
      } else if (this.pendingRoad && this.pendingRoad.points.length >= 2) {
        const b = RoadNetwork.sampleBridgeRoad({
          id: '_pending',
          surface: this.pendingRoad.surface,
          closed: false,
          layer,
          points: this.pendingRoad.points,
        }, 26);
        tooShort = b.tooShort;
      }
    }
    let weldState = { hasWeldTarget: false, hasMergeTarget: false };
    if (this.mainScene?.isEditorMode && this.editorTool === 'road' && this.selectedRoad) {
      const ver = this.roadNetwork.version;
      const rid = this.selectedRoad.id;
      if (!this.weldCache || this.weldCache.version !== ver || this.weldCache.roadId !== rid) {
        this.weldCache = {
          version: ver,
          roadId: rid,
          result: this.roadNetwork.canWeldRoadEnds(rid, 90),
        };
      }
      weldState = this.weldCache.result;
    }
    const overlapIndex = this.selectedRoad
      ? Math.max(0, this.overlappingRoads.findIndex((r) => r.id === this.selectedRoad!.id))
      : 0;
    return {
      hasSelection: !!this.selectedRoad,
      hasPoint: !!selPoint,
      surface: this.selectedRoad ? this.selectedRoad.surface : this.newRoadSurface,
      width: selPoint ? selPoint.w : this.selectedRoad ? this.selectedRoad.points[0]?.w ?? this.newRoadWidth : this.newRoadWidth,
      drawing: !!this.pendingRoad,
      twistDeg: selPoint ? Math.round(Phaser.Math.RadToDeg(selPoint.twist ?? 0)) : 0,
      oneWay: this.selectedRoad ? !!this.selectedRoad.oneWay : this.pendingRoad ? this.pendingRoad.oneWay : this.newRoadOneWay,
      layer,
      lanesPerDir: this.selectedRoad
        ? (this.selectedRoad.lanesPerDir ?? 1)
        : this.pendingRoad
          ? this.pendingRoad.lanesPerDir
          : this.newRoadLanesPerDir,
      guardrail,
      pointGuardrail,
      tooShort,
      snapToRoads: this.snapToRoads,
      isolateSelectedRoad: this.isolateSelectedRoad,
      overlapCount: this.overlappingRoads.length,
      overlapIndex,
      canWeld: weldState.hasWeldTarget,
      canMerge: weldState.hasMergeTarget,
    };
  }

  // ======================================================================
  // INTERSECTION TOOL (select node, toggle signals, visualise phases)
  // ======================================================================

  /** Set the traffic control mode (`none` | `signal` | `stop` | `yield`) on the selected intersection node. */
  public setIntersectionControl(controlType: IntersectionControlType): IntersectionControlType {
    const node = this.selectedIntersectionNode;
    if (!node) return 'none';
    this.pushUndo();
    this.removeIntersectionTrafficLights(node.id);
    this.intersectionSystem.setControlType(node.id, controlType);
    if (controlType === 'signal') {
      this.createIntersectionTrafficLights(node.id);
    } else if (controlType === 'stop' || controlType === 'yield') {
      this.createIntersectionControlSigns(node.id, controlType);
    }
    this.mainScene.world.objects.version++;
    this.mainScene.world.version++;
    this.drawIntersectionOverlay();
    return controlType;
  }

  /** Toggle traffic lights on the currently selected intersection node. */
  public toggleIntersectionSignalized(): boolean {
    const node = this.selectedIntersectionNode;
    if (!node) return false;
    const next: IntersectionControlType = node.signalized ? 'none' : 'signal';
    return this.setIntersectionControl(next) === 'signal';
  }

  /** Create traffic-light world objects for a signalized node. */
  private createIntersectionTrafficLights(nodeId: string): void {
    this.removeIntersectionTrafficLights(nodeId);
    const specs = this.intersectionSystem.getTrafficLightSpecs(nodeId, this.mainScene.roadNetwork);
    const ids: string[] = [];
    for (const spec of specs) {
      const o = this.mainScene.world.objects.add('traffic_light', spec.x, spec.y, 22, 22, {
        angle: spec.angle,
        params: spec.params,
      });
      ids.push(o.id);
    }
    this.intersectionTrafficLights.set(nodeId, ids);
  }

  /** Create STOP or Yield (Cedência) sign world objects (with automatic asphalt markings) for a node. */
  private createIntersectionControlSigns(nodeId: string, variant: 'stop' | 'yield'): void {
    this.removeIntersectionTrafficLights(nodeId);
    const specs = this.intersectionSystem.getControlSignSpecs(nodeId, variant, this.mainScene.roadNetwork);
    const ids: string[] = [];
    for (const spec of specs) {
      const o = this.mainScene.world.objects.add('sign', spec.x, spec.y, 22, 22, {
        angle: spec.angle,
        variant: spec.variant,
        params: spec.params,
      });
      ids.push(o.id);
    }
    this.intersectionTrafficLights.set(nodeId, ids);
  }

  /** Remove all intersection-generated traffic lights or control signs for a node. */
  public removeIntersectionTrafficLights(nodeId: string): void {
    const tracked = new Set<string>(this.intersectionTrafficLights.get(nodeId) ?? []);
    for (const obj of this.mainScene.world.objects.objects) {
      if (obj.params?.intersectionNode === nodeId) {
        tracked.add(obj.id);
      }
    }
    for (const id of tracked) {
      this.mainScene.world.objects.remove(id);
    }
    this.intersectionTrafficLights.delete(nodeId);
  }

  /**
   * Automatically resolves and attaches road-marking alignment parameters
   * (transverse stop/yield line + 'STOP' / yield triangle stencil) whenever
   * a traffic light, STOP sign, or Yield sign is placed or moved next to a road.
   */
  private attachRoadMarkingForObject(o: WorldObject, autoOrientSignal = false): void {
    const isControlledSign = o.type === 'sign' && (o.variant === 'stop' || o.variant === 'yield');
    if (o.type !== 'traffic_light' && !isControlledSign) return;

    const resolved = IntersectionSystem.resolveRoadMarkingParams(o.x, o.y, this.mainScene.roadNetwork);
    if (resolved) {
      const nextParams: Record<string, any> = {
        ...(o.params || {}),
        approachAngle: resolved.approachAngle,
        roadWidth: resolved.roadWidth,
        shoulderMargin: resolved.shoulderMargin,
        stopLineOffset: resolved.stopLineOffset,
        stopLineWidth: resolved.stopLineWidth,
      };
      if (resolved.oneWay) nextParams.oneWay = true;
      else delete nextParams.oneWay;
      if (o.type === 'traffic_light') {
        nextParams.dir = resolved.dir;
        if (autoOrientSignal) {
          const facing = Phaser.Math.Angle.Wrap(resolved.approachAngle + Math.PI / 2);
          this.mainScene.world.objects.setObjectAngle(o.id, facing);
          o.angle = facing;
        }
      }
      o.params = nextParams;
      this.mainScene.world.objects.version++;
    } else if (o.params && o.params.approachAngle !== undefined) {
      const nextParams = { ...o.params };
      delete nextParams.approachAngle;
      delete nextParams.roadWidth;
      delete nextParams.shoulderMargin;
      delete nextParams.stopLineOffset;
      delete nextParams.stopLineWidth;
      delete nextParams.oneWay;
      o.params = nextParams;
      this.mainScene.world.objects.version++;
    }
  }

  /** Remove intersection node selection and any traffic lights tied to deleted roads. */
  public clearIntersectionSelection(): void {
    this.selectedIntersectionNode = null;
    this.drawIntersectionOverlay();
  }

  /** UI state for the intersection panel. */
  public getIntersectionUIState(): {
    hasNode: boolean;
    nodeId: string;
    signalized: boolean;
    controlType: IntersectionControlType;
    armCount: number;
    phaseCount: number;
    layer: number;
  } | null {
    const n = this.selectedIntersectionNode;
    if (!n) return null;
    return {
      hasNode: true,
      nodeId: n.id,
      signalized: n.signalized,
      controlType: n.controlType ?? (n.signalized ? 'signal' : 'none'),
      armCount: n.arms.length,
      phaseCount: n.phases.length,
      layer: n.layer,
    };
  }

  // ======================================================================
  // OBJECT TOOL (select / move / free-rotate / resize / delete prefabs)
  // ======================================================================

  /** Types whose width/height can be dragged from the corner handles */
  private static readonly RESIZABLE_TYPES = new Set<string>([
    'wall', 'entrance', 'entrance_y', 'entrance_gas', 'road_entry', 'road_entry_y', 'road_turnout',
    'parking_lot', 'building', 'jersey_barrier', 'container_stack', 'dock', 'gas_canopy', 'silo',
    'crane', 'roundabout', 'crosswalk', 'pad_asphalt', 'pad_dirt', 'dock_wall', 'parking_pad',
    'wind_turbine', 'log_pile', 'rock_outcrop', 'pine_tree',
    'garden_bench', 'garden_fountain', 'garden_playground', 'garden_flowerbed', 'garden_tree',
    'ferry_pedestrian_boarding', 'ferry_vehicle_ramp', 'ferry_staging_area', 'mooring_bollard', 'quay_fender',
  ]);

  private isResizable(o: WorldObject): boolean {
    return EditorScene.RESIZABLE_TYPES.has(o.type);
  }

  /** Position of the free-rotation knob (above the object, rotating with it) */
  private rotationHandlePos(o: WorldObject): { x: number; y: number } {
    const c = Math.cos(o.angle), s = Math.sin(o.angle);
    const d = Math.max(o.w, o.h) / 2 + 20;
    // Local (0, −d) rotated by the object's angle → (s·d, −c·d)
    return { x: o.x + s * d, y: o.y - c * d };
  }

  /** Position of a resize corner handle (corner: 0..3, in the object's local frame).
   *  `opposite` returns the diagonally opposite corner instead (the resize anchor). */
  private resizeCornerPos(o: WorldObject, corner: number, opposite: boolean = false): { x: number; y: number } {
    const c = Math.cos(o.angle), s = Math.sin(o.angle);
    const flip = opposite ? -1 : 1;
    const sx = (corner % 2 === 0 ? -1 : 1) * flip;
    const sy = (corner < 2 ? -1 : 1) * flip;
    const lx = (o.w / 2) * sx, ly = (o.h / 2) * sy;
    return { x: o.x + c * lx - s * ly, y: o.y + s * lx + c * ly };
  }

  /** Tap action: select the object under the pointer, or deselect.
   *  With CTRL held, toggles the object in/out of the multi-selection (like the
   *  Composto marquee, but without grouping). */
  private objectTap(x: number, y: number) {
    const tol = 10 / this.cameras.main.zoom;
    const hit = this.mainScene.world.objects.hitTest(x, y, tol);
    const multi = !!this.keyCtrl?.isDown;
    if (multi) {
      if (hit) {
        if (this.selectedObjects.has(hit.id)) {
          this.selectedObjects.delete(hit.id);
          if (this.selectedObject?.id === hit.id) {
            const nextId = this.selectedObjects.values().next().value;
            this.selectedObject = nextId ? this.mainScene.world.objects.get(nextId) : null;
          }
        } else {
          this.selectedObjects.add(hit.id);
          this.selectedObject = hit;
        }
      }
      // CTRL+click on empty space keeps the current multi-selection
    } else {
      this.selectedObjects = new Set(hit ? [hit.id] : []);
      this.selectedObject = hit;
    }
    this.objectDrag = null;
  }

  /** Begins an object drag: rotation knob → resize corners → move the body. */
  private tryStartObjectDrag(x: number, y: number): boolean {
    const tol = 12 / this.cameras.main.zoom;
    const sel = this.selectedObject;

    // 1. Free-rotation knob of the current selection
    if (sel) {
      const rp = this.rotationHandlePos(sel);
      if (Phaser.Math.Distance.Between(x, y, rp.x, rp.y) <= tol) {
        this.pushUndo();
        this.objectDrag = {
          obj: sel, grabX: x, grabY: y, mode: 'rotate',
          startAngle: sel.angle,
          startPointerAngle: Math.atan2(y - sel.y, x - sel.x),
        };
        return true;
      }

      // 2. Resize corner handles (resizable types only)
      if (this.isResizable(sel)) {
        for (let corner = 0; corner < 4; corner++) {
          const cp = this.resizeCornerPos(sel, corner);
          if (Phaser.Math.Distance.Between(x, y, cp.x, cp.y) <= tol) {
            this.pushUndo();
            const pin = this.resizeCornerPos(sel, corner, true); // opposite corner stays put
            this.objectDrag = { obj: sel, grabX: x, grabY: y, mode: 'resize', corner, startW: sel.w, startH: sel.h, pinX: pin.x, pinY: pin.y };
            return true;
          }
        }
      }
    }

    // 3. Body hit → select + move
    const hit = this.mainScene.world.objects.hitTest(x, y, 10 / this.cameras.main.zoom);
    if (!hit) return false;
    this.pushUndo();
    // Group move when dragging a body that is part of an active multi-selection.
    let groupStart: Array<{ id: string; x: number; y: number }> | undefined;
    if (this.selectedObjects.size > 1 && this.selectedObjects.has(hit.id)) {
      groupStart = Array.from(this.selectedObjects).map((id) => {
        const so = this.mainScene.world.objects.get(id);
        return { id, x: so?.x ?? 0, y: so?.y ?? 0 };
      });
      this.selectedObject = hit; // primary = the one grabbed
    } else {
      this.selectedObjects = new Set([hit.id]);
      this.selectedObject = hit;
    }
    this.objectDrag = { obj: hit, grabX: x, grabY: y, startX: hit.x, startY: hit.y, mode: 'move', groupStart };
    return true;
  }

  private applyObjectDrag(wp: { x: number; y: number }) {
    if (!this.objectDrag) return;
    const d = this.objectDrag;
    const o = d.obj;

    if (d.mode === 'rotate') {
      const delta = Math.atan2(wp.y - o.y, wp.x - o.x) - (d.startPointerAngle ?? 0);
      let targetAngle = (d.startAngle ?? o.angle) + delta;
      // Snap da rotação para ângulos múltiplos de 45° quando o ponteiro está
      // perto deles — útil para alinhar objectos com a malha viária.
      if (this.rotationSnap) {
        const step = Phaser.Math.DegToRad(EditorScene.ROTATION_SNAP_STEP_DEG);
        const threshold = Phaser.Math.DegToRad(EditorScene.ROTATION_SNAP_THRESHOLD_DEG);
        const snapped = Math.round(targetAngle / step) * step;
        if (Math.abs(targetAngle - snapped) < threshold) {
          targetAngle = snapped;
        }
      }
      this.mainScene.world.objects.setObjectAngle(o.id, targetAngle);
      o.angle = this.mainScene.world.objects.get(o.id)!.angle; // follow the knob visually
      if (o.type === 'trailer') TrailerManager.getInstance(this.mainScene).syncForObject(o);
      this.roadDirtySinceRelease = true;
      return;
    }

    if (d.mode === 'resize' && this.isResizable(o)) {
      // Anchored resize: the OPPOSITE corner (captured in world space at drag
      // start) stays pinned; the box grows only toward the dragged direction.
      const pinX = d.pinX ?? o.x;
      const pinY = d.pinY ?? o.y;
      const snapActive = this.isGridSnapActive();
      const resized = computeGridAlignedResize({
        pinX,
        pinY,
        pointerX: wp.x,
        pointerY: wp.y,
        angle: o.angle,
        gridSize: this.gridSize,
        snapEnabled: snapActive,
        minSize: 20,
      });
      this.mainScene.world.objects.resizeObject(o.id, resized.w, resized.h);
      const cur = this.mainScene.world.objects.get(o.id)!;
      o.w = cur.w; o.h = cur.h;
      this.mainScene.world.objects.moveObject(o.id, resized.x, resized.y);
      const moved = this.mainScene.world.objects.get(o.id)!;
      o.x = moved.x; o.y = moved.y;
      this.gridSnapIndicator =
        snapActive && Math.abs(Math.sin(2 * o.angle)) < 0.01
          ? snapPointToGrid(wp.x, wp.y, this.gridSize)
          : null;
      this.roadDirtySinceRelease = true;
      return;
    }

    const snapActive = this.isGridSnapActive();
    const rawX = (d.startX ?? o.x) + (wp.x - d.grabX);
    const rawY = (d.startY ?? o.y) + (wp.y - d.grabY);
    const target = snapActive
      ? snapPointToGrid(rawX, rawY, this.gridSize)
      : { x: Math.round(rawX), y: Math.round(rawY) };
    this.gridSnapIndicator = snapActive ? target : null;
    if (target.x !== o.x || target.y !== o.y) {
      if (d.groupStart && d.groupStart.length > 1) {
        // Move the whole selection by the same delta (primary stays snapped to grid).
        const dx = target.x - (d.startX ?? o.x);
        const dy = target.y - (d.startY ?? o.y);
        for (const gs of d.groupStart) {
          const so = this.mainScene.world.objects.get(gs.id);
          if (!so) continue;
          this.mainScene.world.objects.moveObject(gs.id, Math.round(gs.x + dx), Math.round(gs.y + dy));
          const moved = this.mainScene.world.objects.get(gs.id);
          if (moved) { so.x = moved.x; so.y = moved.y; }
          this.attachRoadMarkingForObject(so, false);
          if (so.type === 'trailer') TrailerManager.getInstance(this.mainScene).syncForObject(so);
        }
        if (o.type === 'hub_sign') this.garageSystem.syncFromWorld(this.mainScene.world.objects);
      } else {
        this.mainScene.world.objects.moveObject(o.id, target.x, target.y);
        o.x = target.x;
        o.y = target.y;
        this.attachRoadMarkingForObject(o, false);
        if (o.type === 'trailer') TrailerManager.getInstance(this.mainScene).syncForObject(o);
        if (o.type === 'hub_sign') this.garageSystem.syncFromWorld(this.mainScene.world.objects);
      }
      this.roadDirtySinceRelease = true; // minimap refresh on release
    }
  }

  public rotateSelectedObject(deltaDeg: number) {
    if (!this.selectedObject) return;
    this.pushUndo();
    this.mainScene.world.objects.rotateObject(this.selectedObject.id, Phaser.Math.DegToRad(deltaDeg));
    if (this.selectedObject.type === 'trailer') {
      TrailerManager.getInstance(this.mainScene).syncForObject(this.selectedObject);
    }
    this.mainScene.world.version++;
    this.emitUIState();
  }

  /** Alterna o snap de rotação para ângulos múltiplos de 45°. */
  public toggleRotationSnap() {
    this.rotationSnap = !this.rotationSnap;
    this.mainScene.world.version++;
  }

  public deleteSelectedObject() {
    const ids = this.selectedObjects.size > 0
      ? Array.from(this.selectedObjects)
      : this.selectedObject
        ? [this.selectedObject.id]
        : [];
    if (ids.length === 0) return;
    this.pushUndo();
    let deletedType: string | null = null;
    for (const id of ids) {
      const o = this.mainScene.world.objects.get(id);
      if (!o) continue;
      deletedType = o.type;
      // Editor-placed trailer: kill the live entity backing the data object
      if (o.type === 'trailer') {
        TrailerManager.getInstance(this.mainScene).removeForObject(o.id);
      }
      this.mainScene.world.objects.remove(o.id);
    }
    this.selectedObjects.clear();
    this.selectedObject = null;
    this.objectDrag = null;
    if (deletedType === 'hub_sign' || deletedType === 'dock' || deletedType === 'building') {
      this.garageSystem.syncFromWorld(this.mainScene.world.objects);
    }
    this.mainScene.world.version++;
  }

  // ======================================================================
  // DUPLICATE / COPY / PASTE (editor clipboard for world objects)
  // ======================================================================

  private clipboard: {
    type: WObjType; w: number; h: number; angle: number;
    variant?: string; params?: Record<string, any>;
    cx: number; cy: number; // original position (fallback paste point)
  } | null = null;

  /** Debounce timestamps for the Ctrl+D / Ctrl+V shortcuts (double keydown guard). */
  private lastDupKeyAt = 0;
  private lastPasteKeyAt = 0;
  private lastUndoKeyAt = 0;

  public hasClipboard(): boolean {
    return !!this.clipboard;
  }

  /** Generates a unique HubId for newly created, duplicated, or pasted `hub_sign` objects. */
  private generateUniqueHubId(base: string = 'custom_hub'): string {
    const used = new Set<string>(this.garageSystem.getHubs().map((h) => h.id));
    for (const s of this.mainScene.world.objects.hubSigns) {
      if (typeof s.params?.hubId === 'string') used.add(s.params.hubId);
    }
    const cleanBase = base.replace(/[^a-z0-9_]/gi, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').toLowerCase() || 'custom_hub';
    let idx = 1;
    while (used.has(`${cleanBase}_${idx}`)) idx++;
    return `${cleanBase}_${idx}`;
  }

  /** Builds fresh params for a cloned/pasted hub_sign so it creates a distinct dynamic HUB. */
  private prepareClonedParams(type: WObjType, rawParams?: Record<string, any>): Record<string, any> | undefined {
    if (!rawParams) return undefined;
    const cloned = { ...rawParams };
    if (type === 'hub_sign') {
      const nextId = this.generateUniqueHubId('custom_hub');
      const numMatch = nextId.match(/_(\d+)$/);
      const suffix = numMatch ? numMatch[1] : '';
      cloned.hubId = nextId;
      cloned.name = cloned.name ? `${cloned.name} ${suffix}`.trim() : `Novo HUB ${suffix}`.trim();
      cloned.badge = `HUB${suffix}`.slice(0, 8);
    }
    return cloned;
  }

  /** Clone the selected object right next to it and select the clone. */
  public duplicateSelectedObject() {
    const src = this.selectedObject;
    if (!src) return;
    this.pushUndo();
    const pos = computeGridAlignedDuplicatePosition(
      src.x,
      src.y,
      src.w,
      src.h,
      this.gridSize,
      this.isGridSnapActive(),
    );
    const o = this.mainScene.world.objects.add(
      src.type,
      pos.x,
      pos.y,
      src.w, src.h,
      { angle: src.angle, variant: src.variant, params: this.prepareClonedParams(src.type, src.params) },
    );
    this.attachRoadMarkingForObject(o, true);
    if (o.type === 'trailer') TrailerManager.getInstance(this.mainScene).spawnObjectTrailer(o);
    if (o.type === 'hub_sign' || o.type === 'dock' || o.type === 'building') {
      this.garageSystem.syncFromWorld(this.mainScene.world.objects);
    }
    this.mainScene.world.version++;
    this.selectedObject = o;
    this.objectDrag = null;
  }

  /** Store the selected object in the editor clipboard (Ctrl+C). */
  public copySelectedObject() {
    const o = this.selectedObject;
    if (!o) return;
    this.clipboard = {
      type: o.type, w: o.w, h: o.h, angle: o.angle,
      variant: o.variant, params: o.params ? { ...o.params } : undefined,
      cx: o.x, cy: o.y,
    };
  }

  /** Paste the clipboard object under the current pointer (Ctrl+V); falls back
   *  to a spot next to the copied object when the pointer hasn't moved yet. */
  public pasteClipboard() {
    if (!this.clipboard) return;
    this.pushUndo();
    const cb = this.clipboard;
    const rawAt = (this.pointerWorld.x || this.pointerWorld.y)
      ? { x: this.pointerWorld.x, y: this.pointerWorld.y }
      : { x: cb.cx + Math.max(this.gridSize, 40), y: cb.cy + Math.max(this.gridSize, 40) };
    const at = this.snapWorldPoint(rawAt.x, rawAt.y);
    const o = this.mainScene.world.objects.add(
      cb.type, at.x, at.y, cb.w, cb.h,
      { angle: cb.angle, variant: cb.variant, params: this.prepareClonedParams(cb.type, cb.params) },
    );
    this.attachRoadMarkingForObject(o, true);
    if (o.type === 'trailer') TrailerManager.getInstance(this.mainScene).spawnObjectTrailer(o);
    if (o.type === 'hub_sign' || o.type === 'dock' || o.type === 'building') {
      this.garageSystem.syncFromWorld(this.mainScene.world.objects);
    }
    this.mainScene.world.version++;
    this.selectedObject = o;
    this.objectDrag = null;
    if (this.editorTool !== 'object') this.setTool('object');
  }

  // ======================================================================
  // COMPOUND OBJECTS (marquee: arrasta um rectângulo à volta dos objectos
  // do mapa → tudo o que ficar dentro torna-se um novo objecto composto)
  // ======================================================================

  /** Marquee em curso (coordenadas de mundo). null = sem drag activo. */
  private compoundDrag: { x0: number; y0: number; x1: number; y1: number } | null = null;

  /** Tipos que NUNCA podem ser capturados como partes de um composto. */
  private canCapture(o: WorldObject): boolean {
    if (o.temp) return false;
    if (o.type === 'compound' || o.type === 'trailer' || o.type === 'exam_dock' || o.type === 'hub_sign') return false;
    return true;
  }

  /** Tap com a ferramenta Composto: seleciona um composto (ou desselecciona). */
  private compoundTap(x: number, y: number) {
    const tol = 10 / this.cameras.main.zoom;
    const hit = this.mainScene.world.objects.hitTest(x, y, tol);
    this.selectedObject = hit && hit.type === 'compound' ? hit : null;
    this.compoundDrag = null;
  }

  /** Primeiro movimento significativo com a ferramenta Composto → marquee. */
  private tryStartCompoundDrag(x: number, y: number): boolean {
    this.compoundDrag = { x0: x, y0: y, x1: x, y1: y };
    return true;
  }

  private applyCompoundDrag(wp: { x: number; y: number }) {
    if (this.compoundDrag) {
      this.compoundDrag.x1 = wp.x;
      this.compoundDrag.y1 = wp.y;
    }
  }

  /** Fim do marquee: cria um composto novo OU acrescenta partes ao composto selecionado. */
  private finishCompoundDrag() {
    const d = this.compoundDrag;
    if (!d) return;
    this.compoundDrag = null;

    const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1);
    const y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
    if (x1 - x0 < 8 && y1 - y0 < 8) return; // rectângulo demasiado pequeno

    // Captura: objectos cujo CENTRO está dentro do rectângulo
    const captured = this.mainScene.world.objects.objects.filter((o) =>
      this.canCapture(o) && o.x >= x0 && o.x <= x1 && o.y >= y0 && o.y <= y1);
    if (captured.length === 0) return;

    const sel = this.selectedObject;
    if (sel && sel.type === 'compound') this.addPartsToCompound(sel, captured);
    else this.createCompoundFromObjects(captured);
  }

  /**
   * Cria um novo composto a partir dos objectos capturados pelo marquee.
   * Centro = centro da caixa delimitadora; as partes ficam com coordenadas
   * relativas a esse centro (ângulo do composto = 0 na criação).
   */
  private createCompoundFromObjects(captured: WorldObject[]) {
    this.pushUndo();
    // Caixa delimitadora ABSOLUTA dos objectos capturados
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const o of captured) {
      bx0 = Math.min(bx0, o.x - o.w / 2); bx1 = Math.max(bx1, o.x + o.w / 2);
      by0 = Math.min(by0, o.y - o.h / 2); by1 = Math.max(by1, o.y + o.h / 2);
    }
    const cx = Math.round((bx0 + bx1) / 2);
    const cy = Math.round((by0 + by1) / 2);

    const parts: CompoundPart[] = captured.map((o) => ({
      type: o.type,
      x: o.x - cx, y: o.y - cy,      // relativo ao centro do composto
      angle: o.angle,                 // relativo ao ângulo do composto (0)
      w: o.w, h: o.h,
      variant: o.variant,
      params: o.params ? JSON.parse(JSON.stringify(o.params)) : undefined,
    }));

    const w = Math.max(20, Math.ceil(bx1 - bx0));
    const h = Math.max(20, Math.ceil(by1 - by0));

    // Remove os originais ANTES de criar (para libertar os colliders)
    for (const o of captured) this.mainScene.world.objects.remove(o.id);
    const compound = this.mainScene.world.objects.add('compound', cx, cy, w, h, { params: { parts } });
    this.mainScene.world.version++;

    this.selectedObject = compound;
    this.objectDrag = null;
    this.roadDirtySinceRelease = true;
  }

  /** Acrescenta os objectos capturados como novas partes do composto selecionado. */
  private addPartsToCompound(compound: WorldObject, captured: WorldObject[]) {
    this.pushUndo();
    const c = Math.cos(compound.angle), s = Math.sin(compound.angle);
    const existing = compoundParts(compound);
    const added: CompoundPart[] = captured.map((o) => {
      const dx = o.x - compound.x, dy = o.y - compound.y;
      return {
        type: o.type,
        x: dx * c + dy * s,          // mundo → local do composto
        y: -dx * s + dy * c,
        angle: o.angle - compound.angle,
        w: o.w, h: o.h,
        variant: o.variant,
        params: o.params ? JSON.parse(JSON.stringify(o.params)) : undefined,
      };
    });
    const parts = [...existing, ...added];
    for (const o of captured) this.mainScene.world.objects.remove(o.id);
    this.mainScene.world.objects.setCompoundParts(compound.id, parts, compoundBoundsFromParts(parts));
    this.mainScene.world.version++;
    this.roadDirtySinceRelease = true;
  }

  /** Extrai uma parte do composto de volta ao mapa como objecto solto. */
  public extractCompoundPart(index: number) {
    const compound = this.selectedObject;
    if (!compound || compound.type !== 'compound') return;
    const parts = compoundParts(compound);
    const part = parts[index];
    if (!part) return;
    this.pushUndo();
    const c = Math.cos(compound.angle), s = Math.sin(compound.angle);
    const wx = compound.x + c * part.x - s * part.y;
    const wy = compound.y + s * part.x + c * part.y;
    this.mainScene.world.objects.add(
      part.type, Math.round(wx), Math.round(wy), part.w, part.h,
      { angle: compound.angle + part.angle, variant: part.variant, params: part.params ? { ...part.params } : undefined },
    );
    this.mainScene.world.objects.setCompoundParts(
      compound.id, parts.filter((_, i) => i !== index), undefined);
    this.mainScene.world.version++;
    this.roadDirtySinceRelease = true;
  }

  /** Desagrupa o composto: remove-o e recria as partes como objectos soltos nas posições absolutas. */
  public ungroupCompound() {
    const compound = this.selectedObject;
    if (!compound || compound.type !== 'compound') return;
    this.pushUndo();
    const c = Math.cos(compound.angle), s = Math.sin(compound.angle);
    for (const part of compoundParts(compound)) {
      const wx = compound.x + c * part.x - s * part.y;
      const wy = compound.y + s * part.x + c * part.y;
      this.mainScene.world.objects.add(
        part.type, Math.round(wx), Math.round(wy), part.w, part.h,
        { angle: compound.angle + part.angle, variant: part.variant, params: part.params ? { ...part.params } : undefined },
      );
    }
    this.mainScene.world.objects.remove(compound.id);
    this.mainScene.world.version++;
    this.selectedObject = null;
    this.selectedObjects.clear();
    this.objectDrag = null;
    this.roadDirtySinceRelease = true;
  }

  /** Clona o composto selecionado como uma nova variação (não altera o original). */
  public duplicateCompoundAsVariation() {
    const src = this.selectedObject;
    if (!src || src.type !== 'compound') return;
    this.pushUndo();
    const parts: CompoundPart[] = compoundParts(src).map((p) => ({
      ...p, params: p.params ? JSON.parse(JSON.stringify(p.params)) : undefined,
    }));
    const rawStep = this.isGridSnapActive() ? Math.max(this.gridSize, snapCoordToGrid(60, this.gridSize)) : 60;
    const pos = this.snapWorldPoint(src.x + rawStep, src.y + rawStep);
    const o = this.mainScene.world.objects.add(
      'compound', pos.x, pos.y, src.w, src.h,
      { angle: src.angle, variant: src.variant, params: { parts } },
    );
    this.mainScene.world.version++;
    this.selectedObject = o;
    this.objectDrag = null;
    this.roadDirtySinceRelease = true;
  }

  public getObjectUIState(): ObjectUIState {
    const o = this.selectedObject;
    let hubSign: {
      hubId: string;
      name: string;
      badge: string;
      color: string;
      regionRadius: number;
      isCustom: boolean;
      docks: number;
      parkingPads: number;
      garages: number;
    } | null = null;
    if (o && o.type === 'hub_sign') {
      const hubId =
        typeof o.params?.hubId === 'string' && o.params.hubId.trim().length > 0
          ? o.params.hubId.trim()
          : o.id;
      const hub = this.garageSystem.hasHub(hubId) ? this.garageSystem.getHub(hubId) : null;
      const stats = this.garageSystem.getHubStats(hubId, this.mainScene.world.objects);
      hubSign = {
        hubId,
        name: String(o.params?.name ?? hub?.name ?? 'Novo HUB'),
        badge: String(o.params?.badge ?? hub?.badge ?? 'HUB'),
        color: String(o.params?.color ?? hub?.color ?? '#38bdf8'),
        regionRadius: Math.round(Number(o.params?.regionRadius ?? hub?.regionRadius ?? 2200)),
        isCustom: hub ? Boolean(hub.isCustom) : true,
        docks: stats.docks,
        parkingPads: stats.parkingPads,
        garages: stats.garages,
      };
    }
    let gasCanopy: { stationStyle: GasStationStyle; accessSide: GasAccessSide } | null = null;
    if (o && o.type === 'gas_canopy') {
      const core = getGasCanopyCore(o);
      gasCanopy = { stationStyle: core.style, accessSide: core.accessSide };
    }
    let buildingFeatures: {
      supportsGarage: boolean;
      supportsParking: boolean;
      garageAccess: boolean;
      exteriorParking: boolean;
    } | null = null;
    if (o && o.type === 'building') {
      const v = o.variant ?? '';
      const supportsGarage = RESIDENTIAL_GARAGE_VARIANTS.has(v);
      const supportsParking = EXTERIOR_PARKING_VARIANTS.has(v);
      if (supportsGarage || supportsParking) {
        buildingFeatures = {
          supportsGarage,
          supportsParking,
          garageAccess: Boolean(o.params?.garageAccess),
          exteriorParking: Boolean(o.params?.exteriorParking),
        };
      }
    }
    let spriteStyle: ObjectUIState['spriteStyle'] = null;
    if (o && supportsSpriteVisualStyle(o.type)) {
      const style = readSpriteVisualStyle(o.params);
      spriteStyle = {
        ...style,
        supportsRoofDetail: supportsRoofDetail(o.type, o.variant),
      };
    }
    return {
      hasSelection: !!o,
      id: o ? o.id : '',
      type: o ? o.type : '',
      variant: o && o.type === 'parking_pad' ? String(o.variant || 'asphalt') : String(o?.variant || ''),
      angleDeg: o ? Math.round(Phaser.Math.RadToDeg(o.angle)) : 0,
      resizable: o ? this.isResizable(o) : false,
      trailer: o && o.type === 'trailer' ? String(o.params?.trailer || 'standard') : '',
      canPaste: !!this.clipboard,
      rotationSnap: this.rotationSnap,
      canUndo: this.canUndo(),
      isCompound: o ? isCompound(o) : false,
      compoundPartCount: o && isCompound(o) ? compoundParts(o).length : 0,
      hubSign,
      gasCanopy,
      buildingFeatures,
      spriteStyle,
    };
  }

  /** Draw intersection nodes, arms and phases on the editor overlay. */
  public drawIntersectionOverlay(): void {
    const g = this.intersectionOverlay;
    g.clear();
    const z = this.cameras.main.zoom;

    // Draw ALL nodes (faint) so the user can see where intersections are
    for (const n of this.intersectionSystem.nodes) {
      const isSel = this.selectedIntersectionNode?.id === n.id;

      // Node centre
      g.fillStyle(isSel ? 0xffd166 : 0x00f0ff, isSel ? 0.9 : 0.35);
      g.beginPath();
      g.arc(n.x, n.y, (isSel ? 10 : 6) / z, 0, Math.PI * 2);
      g.fillPath();
      g.lineStyle(1.5 / z, 0x0b1220, 0.9);
      g.beginPath();
      g.arc(n.x, n.y, (isSel ? 10 : 6) / z, 0, Math.PI * 2);
      g.strokePath();

      // Arms + phases (only for the selected node, or faintly for all)
      const showArms = isSel;
      for (const arm of n.arms) {
        // Phase colour
        const phase = n.phases.find((p) => p.armIndices.includes(n.arms.indexOf(arm)));
        const phaseIdx = phase ? phase.index : 0;
        const phaseColors = [0x00f0ff, 0xffd166, 0x4ade80, 0xf472b6, 0xa78bfa, 0xfb923c];
        const col = phaseColors[phaseIdx % phaseColors.length];

        // Line from node centre along the arm (away from node)
        const len = Math.max(arm.width, 60);
        const ex = n.x + Math.cos(arm.exitAngle) * len;
        const ey = n.y + Math.sin(arm.exitAngle) * len;

        g.lineStyle(showArms ? 3 / z : 1 / z, col, showArms ? 0.9 : 0.25);
        g.beginPath();
        g.moveTo(n.x, n.y);
        g.lineTo(ex, ey);
        g.strokePath();

        // Small dot at the entry point
        g.fillStyle(col, 1);
        g.fillRect(arm.entryX - 2 / z, arm.entryY - 2 / z, 4 / z, 4 / z);
      }

      // Label with node id + signal status
      if (isSel || n.signalized) {
        const label = `INT ${n.layer}${n.signalized ? ' ●' : ''}`;
        g.fillStyle(0x000000, 0.6);
        g.fillRect(n.x - 40 / z, n.y - 14 / z, 80 / z, 10 / z);
        g.fillStyle(0xffffff, 1);
        // Note: text not drawn in Graphics; label shown via UI panel instead
      }
    }
  }

  /** Switches the pure visual style of a universal parking pad (re-bakes static chunks immediately). */
  public setParkingPadVariant(id: string, variant: string) {
    this.pushUndo();
    const o = this.mainScene.world.objects.get(id);
    if (!o || o.type !== 'parking_pad') return;
    o.variant = variant;
    if (o.params && 'trailer' in o.params) {
      delete o.params.trailer;
    }
    this.mainScene.world.objects.version++;
    this.mainScene.world.version++;
  }

  /** Switches the trailer type of an editor-placed trailer object and respawns its live entity. */
  public setTrailerPadType(id: string, trailer: string) {
    this.pushUndo();
    const o = this.mainScene.world.objects.get(id);
    if (!o || o.type !== 'trailer') return;
    o.params = { ...(o.params || {}), trailer };
    TrailerManager.getInstance(this.mainScene).removeForObject(id);
    TrailerManager.getInstance(this.mainScene).spawnObjectTrailer(o);
    this.mainScene.world.objects.version++;
    this.mainScene.world.version++;
    this.emitUIState();
  }

  /** Updates editable metadata of a selected `hub_sign` object and syncs GarageSystem immediately. */
  public updateHubSignParams(
    id: string,
    patch: Partial<{ name: string; badge: string; color: string; regionRadius: number }>,
  ) {
    const o = this.mainScene.world.objects.get(id);
    if (!o || o.type !== 'hub_sign') return;
    const next = { ...(o.params || {}) };
    if (patch.name !== undefined) next.name = patch.name.slice(0, 32);
    if (patch.badge !== undefined) next.badge = patch.badge.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 8);
    if (patch.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(patch.color)) next.color = patch.color;
    if (patch.regionRadius !== undefined && Number.isFinite(patch.regionRadius)) {
      next.regionRadius = Phaser.Math.Clamp(Math.round(patch.regionRadius), 600, 6000);
    }
    o.params = next;
    this.garageSystem.syncFromWorld(this.mainScene.world.objects);
    this.mainScene.world.objects.version++;
    this.mainScene.world.version++;
    this.emitUIState();
  }

  /** Switches road-access side or station scale on a selected `gas_canopy` forecourt apron. */
  public setGasCanopyConfig(
    id: string,
    patch: Partial<{ stationStyle: GasStationStyle; accessSide: GasAccessSide }>,
  ) {
    this.pushUndo();
    const o = this.mainScene.world.objects.get(id);
    if (!o || o.type !== 'gas_canopy') return;
    const prev = getGasCanopyCore(o);
    const nextStyle: GasStationStyle = patch.stationStyle ?? prev.style;
    const nextSide: GasAccessSide = patch.accessSide ?? prev.accessSide;
    o.params = { ...(o.params || {}), stationStyle: nextStyle, accessSide: nextSide };

    // Keep aspect ratio coherent when switching scale or horizontal <-> vertical road sides
    let nextW = o.w;
    let nextH = o.h;
    if (patch.stationStyle && patch.stationStyle !== prev.style) {
      if (nextSide === 'through') {
        nextW = nextStyle === 'secondary' ? 270 : 480;
        nextH = nextStyle === 'secondary' ? 480 : 740;
      } else if (nextSide === 'top' || nextSide === 'bottom') {
        nextW = nextStyle === 'secondary' ? 520 : 860;
        nextH = nextStyle === 'secondary' ? 380 : 640;
      } else {
        nextW = nextStyle === 'secondary' ? 380 : 640;
        nextH = nextStyle === 'secondary' ? 520 : 860;
      }
    } else if (patch.accessSide && patch.accessSide !== prev.accessSide) {
      const prevHoriz = prev.accessSide === 'top' || prev.accessSide === 'bottom';
      const nextHoriz = nextSide === 'top' || nextSide === 'bottom';
      if (nextSide === 'through') {
        nextW = nextStyle === 'secondary' ? 270 : 480;
        nextH = nextStyle === 'secondary' ? 480 : 740;
      } else if (prev.accessSide === 'through') {
        nextW = nextHoriz ? (nextStyle === 'secondary' ? 520 : 860) : (nextStyle === 'secondary' ? 380 : 640);
        nextH = nextHoriz ? (nextStyle === 'secondary' ? 380 : 640) : (nextStyle === 'secondary' ? 520 : 860);
      } else if (prevHoriz !== nextHoriz) {
        nextW = o.h;
        nextH = o.w;
      }
    }
    this.mainScene.world.objects.resizeObject(id, nextW, nextH);
    this.mainScene.world.version++;
    this.emitUIState();
  }

  /** Toggles residential garage driveway/ramp or exterior parking apron on a selected city building. */
  public setBuildingFeatures(
    id: string,
    patch: Partial<{ garageAccess: boolean; exteriorParking: boolean }>,
  ) {
    this.pushUndo();
    const o = this.mainScene.world.objects.get(id);
    if (!o || o.type !== 'building') return;
    const next: Record<string, any> = { ...(o.params || {}) };
    if (patch.garageAccess !== undefined) {
      if (patch.garageAccess) next.garageAccess = true;
      else delete next.garageAccess;
    }
    if (patch.exteriorParking !== undefined) {
      if (patch.exteriorParking) next.exteriorParking = true;
      else delete next.exteriorParking;
    }
    o.params = Object.keys(next).length > 0 ? next : undefined;
    this.mainScene.world.objects.rebuildIndex();
    this.mainScene.world.version++;
    this.emitUIState();
  }

  /** Applies a partial visual style patch to the currently selected sprite-backed object. */
  private patchSelectedSpriteStyle(patch: Partial<SpriteVisualStyle>) {
    const o = this.selectedObject;
    if (!o || !supportsSpriteVisualStyle(o.type)) return;
    this.pushUndo();
    o.params = writeSpriteVisualStyle(o.params, patch);
    this.mainScene.world.objects.version++;
    this.mainScene.world.version++;
    this.emitUIState();
  }

  /** Cycles horizontal/vertical mirroring: Normal → H → V → HV → Normal. */
  public cycleSelectedSpriteFlip() {
    const o = this.selectedObject;
    if (!o || !supportsSpriteVisualStyle(o.type)) return;
    const cur = readSpriteVisualStyle(o.params);
    this.patchSelectedSpriteStyle({ flip: cycleSpriteFlip(cur.flip) });
  }

  /** Cycles architectural/material tint & tone presets. */
  public cycleSelectedSpriteTone() {
    const o = this.selectedObject;
    if (!o || !supportsSpriteVisualStyle(o.type)) return;
    const cur = readSpriteVisualStyle(o.params);
    this.patchSelectedSpriteStyle({ tone: cycleSpriteTone(cur.tone) });
  }

  /** Cycles apparent shadow/height depth: Auto → Baixo → Médio → Alto → Torre → Auto. */
  public cycleSelectedSpriteShadow() {
    const o = this.selectedObject;
    if (!o || !supportsSpriteVisualStyle(o.type)) return;
    const cur = readSpriteVisualStyle(o.params);
    this.patchSelectedSpriteStyle({ shadow: cycleSpriteShadow(cur.shadow) });
  }

  /** Cycles rooftop overlay detail (solar, garden, helipad, antennas, weathered) on buildings. */
  public cycleSelectedRoofDetail() {
    const o = this.selectedObject;
    if (!o || !supportsRoofDetail(o.type, o.variant)) return;
    const cur = readSpriteVisualStyle(o.params);
    this.patchSelectedSpriteStyle({ roofDetail: cycleRoofDetail(cur.roofDetail) });
  }

  /** Rolls a quick, tasteful random visual variation for the selected sprite object. */
  public randomizeSelectedSpriteStyle() {
    const o = this.selectedObject;
    if (!o || !supportsSpriteVisualStyle(o.type)) return;
    const cur = readSpriteVisualStyle(o.params);
    const next = pickRandomSpriteStyle(supportsRoofDetail(o.type, o.variant), cur);
    this.patchSelectedSpriteStyle(next);
  }

  /** Resets all sprite style overrides on the selected object back to defaults. */
  public resetSelectedSpriteStyle() {
    this.patchSelectedSpriteStyle({ flip: 'none', tone: 'default', shadow: 'auto', roofDetail: 'none' });
  }

  // ======================================================================
  // SPAWN TOOL + ADD-OBJECT TOOL
  // ======================================================================

  private spawnTap(x: number, y: number) {
    const pt = this.snapWorldPoint(x, y);
    this.mainScene.world.spawnPoint = { x: pt.x, y: pt.y, angle: 0 };
    this.mainScene.world.version++;
  }

  /** Object type catalog entry for the 'add' tool (set from the UI panel). */
  public setAddObjectType(spec: AddObjectSpec) {
    this.addType = spec;
  }

  /** Tap action of the 'add' tool: place a new object and jump straight into
   *  the Objectos tool so it can be moved/rotated/resized immediately. */
  private addTap(x: number, y: number) {
    this.pushUndo();
    const pt = this.snapWorldPoint(x, y);
    const spec = this.addType;
    if (spec.type === 'trailer') {
      // Editor-placed loose trailer: data-only world object + live entity
      const o = this.mainScene.world.objects.add('trailer', pt.x, pt.y, spec.w, spec.h, {
        angle: Math.PI, // depot posture: nose SOUTH, tractor reverses into it
        params: spec.params,
      });
      TrailerManager.getInstance(this.mainScene).spawnObjectTrailer(o);
      this.mainScene.world.version++;
      this.selectedObject = o;
      this.setTool('object');
      return;
    }
    let params = spec.params ? { ...spec.params } : undefined;
    if (spec.type === 'compound' && Array.isArray(params?.parts)) {
      params = {
        ...params,
        parts: (params.parts as Array<Record<string, unknown>>).map((p) => ({
          ...p,
          params: p.params && typeof p.params === 'object' ? { ...(p.params as Record<string, unknown>) } : undefined,
        })),
      };
    }
    if (spec.type === 'hub_sign') {
      const nextId = this.generateUniqueHubId('custom_hub');
      const numMatch = nextId.match(/_(\d+)$/);
      const suffix = numMatch ? numMatch[1] : '1';
      params = {
        hubId: nextId,
        name: `Novo HUB ${suffix}`,
        badge: `HUB${suffix}`.slice(0, 8),
        color: '#38bdf8',
        regionRadius: 2200,
        ...(spec.params || {}),
      };
      // Ensure a freshly placed catalog sign always gets the newly generated unique hubId
      params.hubId = nextId;
    }
    const o = this.mainScene.world.objects.add(spec.type, pt.x, pt.y, spec.w, spec.h, {
      variant: spec.variant,
      params,
    });
    this.attachRoadMarkingForObject(o, true);
    if (o.type === 'hub_sign' || o.type === 'dock' || o.type === 'building') {
      this.garageSystem.syncFromWorld(this.mainScene.world.objects);
    }
    this.mainScene.world.version++;
    this.selectedObject = o;
    this.setTool('object'); // immediate editing — App polls editorTool to sync the dock
  }

  // ======================================================================
  // OVERLAY (selection handles, drawing preview, spawn marker)
  // ======================================================================

  private drawGridOverlay(z: number) {
    const gg = this.gridOverlay;
    if (!gg) return;
    gg.clear();
    if (!this.gridSnap || this.editorTool === 'terrain') return;

    const view = this.cameras.main.worldView;
    if (!view || view.width <= 0 || view.height <= 0) return;

    const grid = computeVisibleGridLines(view.x, view.y, view.width, view.height, z, this.gridSize);

    for (const line of grid.vertical) {
      if (line.isOrigin) {
        gg.lineStyle(1.8 / z, 0x22d3ee, 0.34);
      } else if (line.isMajor) {
        gg.lineStyle(1.3 / z, 0x38bdf8, 0.2);
      } else {
        gg.lineStyle(1 / z, 0x94a3b8, 0.11);
      }
      gg.lineBetween(line.coord, grid.minY, line.coord, grid.maxY);
    }

    for (const line of grid.horizontal) {
      if (line.isOrigin) {
        gg.lineStyle(1.8 / z, 0x22d3ee, 0.34);
      } else if (line.isMajor) {
        gg.lineStyle(1.3 / z, 0x38bdf8, 0.2);
      } else {
        gg.lineStyle(1 / z, 0x94a3b8, 0.11);
      }
      gg.lineBetween(grid.minX, line.coord, grid.maxX, line.coord);
    }
  }

  private drawOverlay() {
    const g = this.roadOverlay;
    g.clear();
    const z = this.cameras.main.zoom;
    this.drawGridOverlay(z);

    // Spawn marker (always visible in the editor)
    const sp = this.mainScene.world.spawnPoint;
    g.fillStyle(0x00f0ff, 0.4);
    g.fillCircle(sp.x, sp.y, 28);
    g.lineStyle(3, 0x00f0ff, 0.9);
    g.strokeCircle(sp.x, sp.y, 28);
    g.lineStyle(2, 0x00f0ff, 0.8);
    g.lineBetween(sp.x, sp.y - 40, sp.x, sp.y + 40);
    g.lineBetween(sp.x - 40, sp.y, sp.x + 40, sp.y);

    // Multi-selection outlines (CTRL+click) — highlight every selected object
    if (this.editorTool === 'object' && this.selectedObjects.size > 0) {
      for (const id of this.selectedObjects) {
        const o = this.mainScene.world.objects.get(id);
        if (!o || o.id === this.selectedObject?.id) continue; // primary gets full handles below
        this.rotatedRectPath(g, o, 2.5 / z);
        g.lineStyle(2 / z, 0x38bdf8, 0.9);
        g.strokePath();
      }
    }

    // Selected object outline + editing handles
    if (this.selectedObject && this.editorTool === 'object') {
      const o = this.selectedObject;
      // HUB coverage radius preview when a hub_sign is selected
      if (o.type === 'hub_sign') {
        const radius = Math.max(400, Number(o.params?.regionRadius) || 2200);
        const col = parseHexColor(o.params?.color, 0x38bdf8);
        g.fillStyle(col, 0.045);
        g.fillCircle(o.x, o.y, radius);
        g.lineStyle(2.2 / z, col, 0.55);
        g.strokeCircle(o.x, o.y, radius);
      }
      this.rotatedRectPath(g, o, 3 / z);
      g.lineStyle(2.5 / z, 0xfacc15, 0.95);
      g.strokePath();
      g.fillStyle(0xfacc15, 0.95);
      g.beginPath();
      g.arc(o.x, o.y, 5 / z, 0, Math.PI * 2);
      g.fillPath();

      // Resize corner handles (resizable types only)
      if (this.isResizable(o)) {
        for (let corner = 0; corner < 4; corner++) {
          const cp = this.resizeCornerPos(o, corner);
          const hs = 6 / z;
          g.fillStyle(0xffffff, 0.95);
          g.fillRect(cp.x - hs / 2, cp.y - hs / 2, hs, hs);
          g.lineStyle(1.5 / z, 0x0b1220, 1);
          g.strokeRect(cp.x - hs / 2, cp.y - hs / 2, hs, hs);
        }
      }

      // Free-rotation knob (small pink dot above the object, rotates with it)
      const rp = this.rotationHandlePos(o);
      g.lineStyle(1.2 / z, 0xe879f9, 0.55);
      g.beginPath();
      g.moveTo(o.x, o.y);
      g.lineTo(rp.x, rp.y);
      g.strokePath();
      g.fillStyle(0xe879f9, 0.95);
      g.beginPath();
      g.arc(rp.x, rp.y, 3.5 / z, 0, Math.PI * 2);
      g.fillPath();
      g.lineStyle(1.2 / z, 0x0b1220, 1);
      g.beginPath();
      g.arc(rp.x, rp.y, 3.5 / z, 0, Math.PI * 2);
      g.strokePath();
    }

    // Road tool: selected road + pending drawing
    if (this.editorTool === 'road') {
      this.drawRoadSelection(g, z);
      this.drawRoadPreview(g, z);
    }

    // Compound tool: marquee rect + captured-object highlight + selected compound outline
    if (this.editorTool === 'compound') {
      const sel = this.selectedObject;
      if (sel && sel.type === 'compound') {
        this.rotatedRectPath(g, sel, 3 / z);
        g.lineStyle(2.5 / z, 0xa78bfa, 0.95);
        g.strokePath();
      }
      if (this.compoundDrag) {
        const d = this.compoundDrag;
        const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1);
        const y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
        // Highlight captured objects (centre inside the marquee)
        g.lineStyle(1.5 / z, 0xa78bfa, 0.85);
        for (const o of this.mainScene.world.objects.objects) {
          if (!this.canCapture(o)) continue;
          if (o.x < x0 || o.x > x1 || o.y < y0 || o.y > y1) continue;
          this.rotatedRectPath(g, o, 2 / z);
          g.strokePath();
        }
        // Marquee rectangle (dashed look via two strokes)
        g.lineStyle(2.5 / z, 0xa78bfa, 0.9);
        g.strokeRect(x0, y0, x1 - x0, y1 - y0);
        g.lineStyle(1 / z, 0x0b1220, 0.6);
        g.strokeRect(x0 + 2.5 / z, y0 + 2.5 / z, Math.max(0, x1 - x0 - 5 / z), Math.max(0, y1 - y0 - 5 / z));
      } else if (!sel) {
        // Hint dot at pointer: this tool drags a selection rectangle
        const wp = this.pointerWorld;
        if (wp) {
          g.lineStyle(1.5 / z, 0xa78bfa, 0.55);
          g.strokeRect(wp.x - 14 / z, wp.y - 14 / z, 28 / z, 28 / z);
          g.lineBetween(wp.x - 20 / z, wp.y, wp.x + 20 / z, wp.y);
          g.lineBetween(wp.x, wp.y - 20 / z, wp.x, wp.y + 20 / z);
        }
      }
    }

    // Terrain brush tool: live brush footprint cursor & active stroke preview
    if (this.editorTool === 'terrain') {
      const isErase = this.terrainBrushMode === 'erase';
      const brushCol = isErase
        ? 0xf43f5e
        : parseHexColor(TERRAIN_PAINT_MAP[this.terrainBrushMaterial]?.swatch, 0x38bdf8);
      const r = this.terrainBrushRadius;

      if (this.terrainDrag && this.terrainDrag.points.length > 0) {
        const pts = this.terrainDrag.points;
        // Centerline trace
        if (pts.length >= 2) {
          g.lineStyle(2.4 / z, brushCol, 0.9);
          g.beginPath();
          pts.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
          g.strokePath();
        }
        // Sampled brush footprint rings along the live drag path (zero alpha-stacking mud)
        const ringSpacing = Math.max(16, r * 0.65);
        let acc = ringSpacing;
        g.lineStyle(1.4 / z, brushCol, 0.45);
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          if (i === 0) {
            g.strokeCircle(p.x, p.y, r);
            acc = 0;
          } else {
            const prev = pts[i - 1];
            acc += Phaser.Math.Distance.Between(prev.x, prev.y, p.x, p.y);
            if (acc >= ringSpacing || i === pts.length - 1) {
              g.strokeCircle(p.x, p.y, r);
              acc = 0;
            }
          }
        }
      }

      // Active brush cursor footprint at pointer (aligned 1:1 to 16 px pixelated coastline grid)
      const wp = this.pointerWorld;
      if (wp && (!this.lastPointerIsTouch || this.terrainDrag)) {
        if (isErase) {
          g.fillStyle(brushCol, 0.14);
          g.fillCircle(wp.x, wp.y, r);
          g.lineStyle(2.4 / z, brushCol, 0.95);
          g.strokeCircle(wp.x, wp.y, r);
          g.lineStyle(1.1 / z, 0x0b1220, 0.7);
          g.strokeCircle(wp.x, wp.y, r + 2 / z);
        } else {
          const preview = this.terrainBrushPreviewCache.get(wp.x, wp.y, r);
          g.fillStyle(brushCol, 0.22);
          for (const cell of preview.cells) {
            g.fillRect(cell.x, cell.y, TERRAIN_PAINT_CELL_WORLD_PX, TERRAIN_PAINT_CELL_WORLD_PX);
          }
          g.lineStyle(2.2 / z, brushCol, 0.95);
          for (const seg of preview.perimeter) {
            g.lineBetween(seg.x1, seg.y1, seg.x2, seg.y2);
          }
        }
        const ch = 6 / z;
        g.lineStyle(1.8 / z, isErase ? 0xfda4af : 0xffffff, 0.85);
        if (isErase) {
          g.lineBetween(wp.x - ch, wp.y - ch, wp.x + ch, wp.y + ch);
          g.lineBetween(wp.x - ch, wp.y + ch, wp.x + ch, wp.y - ch);
        } else {
          g.lineBetween(wp.x - ch, wp.y, wp.x + ch, wp.y);
          g.lineBetween(wp.x, wp.y - ch, wp.x, wp.y + ch);
        }
      }
    }

    // Add tool: live footprint ghost + snapped center marker before clicking
    if (this.editorTool === 'add' && !this.lastPointerIsTouch && this.pointerWorld) {
      const pt = this.snapWorldPoint(this.pointerWorld.x, this.pointerWorld.y);
      const spec = this.addType;
      g.fillStyle(0xa78bfa, 0.14);
      g.fillRect(pt.x - spec.w / 2, pt.y - spec.h / 2, spec.w, spec.h);
      g.lineStyle(2 / z, 0xa78bfa, 0.85);
      g.strokeRect(pt.x - spec.w / 2, pt.y - spec.h / 2, spec.w, spec.h);
      const ch = 8 / z;
      g.lineStyle(1.6 / z, this.isGridSnapActive() ? 0x22d3ee : 0xa78bfa, 0.95);
      g.lineBetween(pt.x - ch, pt.y, pt.x + ch, pt.y);
      g.lineBetween(pt.x, pt.y - ch, pt.x, pt.y + ch);
      if (this.isGridSnapActive()) {
        g.strokeCircle(pt.x, pt.y, 5 / z);
      }
    }

    // Spawn tool: snapped placement crosshair
    if (this.editorTool === 'spawn' && !this.lastPointerIsTouch && this.pointerWorld) {
      const pt = this.snapWorldPoint(this.pointerWorld.x, this.pointerWorld.y);
      const ch = 10 / z;
      g.lineStyle(1.8 / z, 0x34d399, 0.9);
      g.strokeCircle(pt.x, pt.y, 7 / z);
      g.lineBetween(pt.x - ch, pt.y, pt.x + ch, pt.y);
      g.lineBetween(pt.x, pt.y - ch, pt.x, pt.y + ch);
    }

    // Active drag Grid Snap crosshair marker
    if (this.gridSnapIndicator) {
      const pt = this.gridSnapIndicator;
      const ch = 9 / z;
      g.lineStyle(1.8 / z, 0x22d3ee, 0.95);
      g.strokeCircle(pt.x, pt.y, 6 / z);
      g.lineBetween(pt.x - ch, pt.y, pt.x + ch, pt.y);
      g.lineBetween(pt.x, pt.y - ch, pt.x, pt.y + ch);
    }
  }

  private rotatedRectPath(g: Phaser.GameObjects.Graphics, o: WorldObject, pad: number) {
    const c = Math.cos(o.angle), s = Math.sin(o.angle);
    const hw = o.w / 2 + pad, hh = o.h / 2 + pad;
    const corners = [
      { x: o.x + c * hw - s * -hh, y: o.y + s * hw + c * -hh },
      { x: o.x + c * hw - s * hh, y: o.y + s * hw + c * hh },
      { x: o.x + c * -hw - s * hh, y: o.y + s * -hw + c * hh },
      { x: o.x + c * -hw - s * -hh, y: o.y + s * -hw + c * -hh },
    ];
    g.beginPath();
    corners.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
    g.closePath();
  }

  private drawSnapMarker(g: Phaser.GameObjects.Graphics, z: number, snap: RoadSnapResult | null) {
    if (!snap) return;
    const isAlign = snap.kind === 'align';
    const col = snap.kind === 'endpoint' ? 0x34d058 : snap.kind === 'centerline' ? 0x22d3ee : 0xfacc15;
    if (isAlign && snap.guideFrom) {
      g.lineStyle(1.5 / z, col, 0.75);
      g.beginPath();
      g.moveTo(snap.guideFrom.x, snap.guideFrom.y);
      g.lineTo(snap.x, snap.y);
      g.strokePath();
    }
    const r = 10 / z;
    g.lineStyle(2.5 / z, col, 0.95);
    g.beginPath();
    g.arc(snap.x, snap.y, r, 0, Math.PI * 2);
    g.strokePath();
    g.fillStyle(col, 0.3);
    g.fillCircle(snap.x, snap.y, r * 0.65);
  }

  private drawRoadSelection(g: Phaser.GameObjects.Graphics, z: number) {
    // Draw subtle section seams & endpoints for non-selected roads in view so adjacent sections are clearly distinguishable
    const view = this.cameras.main.worldView;
    const m = 220;
    const neighborAlpha = this.isolateSelectedRoad ? 0.16 : 0.42;
    for (const r of this.roadNetwork.roads) {
      if (r === this.selectedRoad || r.points.length < 2) continue;
      const b = this.roadNetwork.getRoadBounds(r);
      if (b.maxX < view.x - m || b.minX > view.x + view.width + m || b.maxY < view.y - m || b.minY > view.y + view.height + m) {
        continue;
      }
      const pts = r.points;
      g.lineStyle(1.2 / z, 0x94a3b8, neighborAlpha * 0.6);
      g.beginPath();
      pts.forEach((pt, idx) => (idx === 0 ? g.moveTo(pt.x, pt.y) : g.lineTo(pt.x, pt.y)));
      if (r.closed) g.closePath();
      g.strokePath();
      const dotR = 3.5 / z;
      for (let i = 0; i < pts.length; i++) {
        const isEnd = !r.closed && (i === 0 || i === pts.length - 1);
        g.fillStyle(isEnd ? 0x38bdf8 : 0x94a3b8, neighborAlpha);
        g.fillCircle(pts[i].x, pts[i].y, isEnd ? dotR * 1.25 : dotR * 0.85);
      }
    }

    const road = this.selectedRoad;
    if (!road) {
      if (!this.pendingRoad) this.drawSnapMarker(g, z, this.lastSnapResult);
      return;
    }
    const isBridge = (road.layer ?? 0) > 0;
    const bridgeSamples = isBridge
      ? (this.roadNetwork.getBridgeCaches().find((c) => c.road === road)?.samples ?? null)
      : null;
    const samples = bridgeSamples ?? this.roadNetwork.getRoadSamples(road, 26);
    if (samples.length === 0) return;

    // Outline along both ribbon edges (bridges highlight ramps in amber, deck in cyan; isolated gets outer gold halo)
    if (bridgeSamples && bridgeSamples.length >= 2) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < bridgeSamples.length - 1; i++) {
          const a = bridgeSamples[i], b = bridgeSamples[i + 1];
          const zMid = (a.z + b.z) * 0.5;
          g.lineStyle(2.5 / z, zMid >= 0.94 ? 0x38bdf8 : 0xf59e0b, 0.95);
          const offA = a.w / 2 + 4 / z;
          const offB = b.w / 2 + 4 / z;
          g.beginPath();
          g.moveTo(a.x - a.ty * offA * side, a.y + a.tx * offA * side);
          g.lineTo(b.x - b.ty * offB * side, b.y + b.tx * offB * side);
          g.strokePath();
        }
      }
    } else {
      g.lineStyle(this.isolateSelectedRoad ? 3 / z : 2 / z, this.isolateSelectedRoad ? 0xfacc15 : 0x00f0ff, 0.92);
      for (const side of [-1, 1]) {
        g.beginPath();
        samples.forEach((s, i) => {
          const off = s.w / 2 + 3 / z;
          const px = s.x - s.ty * off * side;
          const py = s.y + s.tx * off * side;
          if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
        });
        g.strokePath();
      }
    }

    // Control-point handles + width handles
    const hs = 8 / z;
    road.points.forEach((p, i) => {
      const active = !!this.roadDrag && this.roadDrag.road === road && this.roadDrag.index === i && this.roadDrag.kind === 'point';
      const isSelPoint = this.selectedPointIndex === i;
      const size = active || isSelPoint ? hs * 1.35 : hs;
      g.fillStyle(active || isSelPoint ? 0xfacc15 : 0x00f0ff, 0.95);
      g.fillRect(p.x - size / 2, p.y - size / 2, size, size);
      g.lineStyle(1.5 / z, 0x0b1220, 1);
      g.strokeRect(p.x - size / 2, p.y - size / 2, size, size);

      const wh = RoadNetwork.widthHandlePos(road, i);
      const rr = 5.5 / z;
      const wActive = !!this.roadDrag && this.roadDrag.road === road && this.roadDrag.index === i && this.roadDrag.kind === 'width';
      g.lineStyle(1.5 / z, 0x94a3b8, 0.5);
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(wh.x, wh.y);
      g.strokePath();
      g.fillStyle(wActive ? 0xfacc15 : 0xf97316, 0.95);
      g.beginPath();
      g.arc(wh.x, wh.y, rr, 0, Math.PI * 2);
      g.fillPath();
      g.lineStyle(1.5 / z, 0x0b1220, 1);
      g.beginPath();
      g.arc(wh.x, wh.y, rr, 0, Math.PI * 2);
      g.strokePath();

      // Twist knob (edge-direction adjustment) on the selected point only
      if (this.selectedPointIndex === i) {
        const tp = this.twistHandlePos(road, i);
        if (tp) {
          const tActive = !!this.roadDrag && this.roadDrag.road === road && this.roadDrag.index === i && this.roadDrag.kind === 'twist';
          g.lineStyle(1.5 / z, 0xa78bfa, 0.75);
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(tp.x, tp.y);
          g.strokePath();
          // Arrow head pointing along the (twisted) tangent
          g.fillStyle(tActive ? 0xfacc15 : 0xa78bfa, 0.95);
          g.beginPath();
          g.arc(tp.x, tp.y, 4.5 / z, 0, Math.PI * 2);
          g.fillPath();
          g.lineStyle(1.5 / z, 0x0b1220, 1);
          g.beginPath();
          g.arc(tp.x, tp.y, 4.5 / z, 0, Math.PI * 2);
          g.strokePath();
        }
      }
    });

    // Extend handles at both open ends (drag them to lengthen the road)
    if (!road.closed && road.points.length >= 2) {
      for (const which of ['start', 'end'] as const) {
        const hp = RoadNetwork.extendHandlePos(road, which);
        const er = 6 / z;
        g.lineStyle(1.5 / z, 0x34d058, 0.9);
        g.beginPath();
        g.arc(hp.x, hp.y, er, 0, Math.PI * 2);
        g.strokePath();
        g.lineStyle(1.5 / z, 0x34d058, 0.9);
        g.beginPath();
        g.moveTo(hp.x - er * 0.55, hp.y);
        g.lineTo(hp.x + er * 0.55, hp.y);
        g.moveTo(hp.x, hp.y - er * 0.55);
        g.lineTo(hp.x, hp.y + er * 0.55);
        g.strokePath();
      }
    }

    this.drawSnapMarker(g, z, this.lastSnapResult);
  }

  private drawRoadPreview(g: Phaser.GameObjects.Graphics, z: number) {
    if (!this.pendingRoad) return;
    const pts = this.pendingRoad.points;
    const isDraggingPending = this.roadDrag?.kind === 'pendingPoint';
    const showHoverSegment = !this.lastPointerIsTouch && !isDraggingPending;

    const prev = pts[pts.length - 1];
    const prevPrev = pts.length >= 2 ? pts[pts.length - 2] : undefined;
    const snapped = showHoverSegment
      ? this.resolveSnap(
          this.pointerWorld.x,
          this.pointerWorld.y,
          this.pendingRoad.layer,
          undefined,
          prev,
          prevPrev,
        )
      : null;

    const previewPts = snapped ? [...pts, { x: snapped.x, y: snapped.y, w: this.newRoadWidth }] : pts;
    const previewLanes = this.pendingRoad.lanesPerDir ?? 1;
    const previewOneWay = Boolean(this.pendingRoad.oneWay);
    const preview: RoadData = {
      id: '_preview',
      surface: this.pendingRoad.surface,
      closed: false,
      ...(previewOneWay ? { oneWay: true } : {}),
      ...(previewLanes > 1 ? { lanesPerDir: previewLanes } : {}),
      layer: this.pendingRoad.layer,
      points: previewPts,
    };
    const isBridge = this.pendingRoad.layer > 0;
    const col = isBridge
      ? 0xf59e0b
      : this.pendingRoad.surface === 'ice'
        ? 0x7dd3fc
        : this.pendingRoad.surface === 'snow'
          ? 0xe2e8f0
          : this.pendingRoad.surface === 'desert_sand'
            ? 0xfbbf24
            : this.pendingRoad.surface === 'dirt'
              ? 0x9a7040
              : this.pendingRoad.surface === 'cobble'
                ? 0x8a93a8
                : 0x38bdf8;

    if (previewPts.length >= 2) {
      const samples: BridgeSample[] | RoadSample[] = isBridge
        ? RoadNetwork.sampleBridgeRoadWithConvergence(preview, 26, this.roadNetwork.roads).samples
        : RoadNetwork.sampleRoadWithConvergence(preview, 26, this.roadNetwork.roads);
      if (samples.length >= 2) {
        for (let i = 0; i < samples.length - 1; i++) {
          const a = samples[i], b = samples[i + 1];
          const anx = -a.ty * (a.w / 2), any = a.tx * (a.w / 2);
          const bnx = -b.ty * (b.w / 2), bny = b.tx * (b.w / 2);
          const zMid = isBridge ? ((a.z ?? 0) + (b.z ?? 0)) * 0.5 : 0;
          g.fillStyle(isBridge && zMid >= 0.94 ? 0x38bdf8 : col, 0.32);
          g.beginPath();
          g.moveTo(a.x + anx, a.y + any);
          g.lineTo(b.x + bnx, b.y + bny);
          g.lineTo(b.x - bnx, b.y - bny);
          g.lineTo(a.x - anx, a.y - any);
          g.closePath();
          g.fillPath();
        }
        g.lineStyle(2 / z, col, 0.9);
        g.beginPath();
        samples.forEach((s, i) => (i === 0 ? g.moveTo(s.x, s.y) : g.lineTo(s.x, s.y)));
        g.strokePath();

        if (previewLanes >= 2 && this.pendingRoad.surface !== 'dirt' && this.pendingRoad.surface !== 'desert_sand') {
          const nominalW = Math.max(
            samples.reduce((m, s) => (s.w > m ? s.w : m), 0),
            previewOneWay ? (previewLanes === 3 ? 208 : 144) : (previewLanes === 3 ? 336 : 240),
          );
          const EDGE = 5;
          const INNER = 6;
          if (!previewOneWay) {
            const laneW = Math.max(14, (nominalW * 0.5 - EDGE - INNER) / previewLanes);
            for (const side of [-1, 1]) {
              for (let k = 1; k < previewLanes; k++) {
                const off = side * (INNER + k * laneW);
                const minHalf = (k + 0.34) * laneW;
                g.lineStyle(1.4 / z, 0xf8fafc, 0.55);
                let drawing = false;
                for (let i = 0; i < samples.length; i++) {
                  const sPt = samples[i];
                  const usable = Math.max(0, sPt.w * 0.5 - EDGE - INNER);
                  if (usable >= minHalf) {
                    const lx = sPt.x - sPt.ty * off;
                    const ly = sPt.y + sPt.tx * off;
                    if (!drawing) {
                      g.beginPath();
                      g.moveTo(lx, ly);
                      drawing = true;
                    } else {
                      g.lineTo(lx, ly);
                    }
                  } else if (drawing) {
                    g.strokePath();
                    drawing = false;
                  }
                }
                if (drawing) g.strokePath();
              }
            }
          }
        }
      }
    }

    const hs = (this.lastPointerIsTouch ? 9.5 : 7.5) / z;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const isActive = isDraggingPending && this.roadDrag?.index === i;
      const isLastFinishable = pts.length >= 2 && i === pts.length - 1;

      if (isLastFinishable) {
        const haloR = (this.lastPointerIsTouch ? 16 : 12.5) / z;
        g.fillStyle(0x34d058, isActive ? 0.35 : 0.22);
        g.fillCircle(p.x, p.y, haloR);
        g.lineStyle(2.2 / z, isActive ? 0xfacc15 : 0x34d058, 0.95);
        g.strokeCircle(p.x, p.y, haloR);
        // Subtle checkmark inside the final vertex indicating tap/click-to-finish
        g.lineStyle(2.2 / z, 0xffffff, 0.95);
        g.beginPath();
        g.moveTo(p.x - haloR * 0.36, p.y + haloR * 0.04);
        g.lineTo(p.x - haloR * 0.08, p.y + haloR * 0.32);
        g.lineTo(p.x + haloR * 0.4, p.y - haloR * 0.28);
        g.strokePath();
      } else {
        const size = isActive ? hs * 1.35 : hs;
        g.fillStyle(isActive ? 0xfacc15 : col, 0.98);
        g.fillRect(p.x - size / 2, p.y - size / 2, size, size);
        g.lineStyle(1.5 / z, 0x0b1220, 1);
        g.strokeRect(p.x - size / 2, p.y - size / 2, size, size);
        if (pts.length === 1) {
          g.lineStyle(1.5 / z, col, 0.7);
          g.strokeCircle(p.x, p.y, size * 1.35);
        }
      }
    }

    const activeSnap = isDraggingPending ? this.lastSnapResult : snapped?.snap ?? null;
    this.drawSnapMarker(g, z, activeSnap);

    // Intersection overlay (nodes, arms, phases)
    this.drawIntersectionOverlay();
  }

  // ======================================================================
  // NAVIGATION / CAMERA
  // ======================================================================

  public update(_time: number, delta: number) {
    // Smooth camera panning with keyboard arrows when in editor (never while typing in HTML inputs)
    if (!this.isTypingInInput() && this.editorCursors) {
      const panSpeed = (750 * (delta / 1000)) / this.cameras.main.zoom;
      if (this.editorCursors.left.isDown) this.cameras.main.scrollX -= panSpeed;
      if (this.editorCursors.right.isDown) this.cameras.main.scrollX += panSpeed;
      if (this.editorCursors.up.isDown) this.cameras.main.scrollY -= panSpeed;
      if (this.editorCursors.down.isDown) this.cameras.main.scrollY += panSpeed;
    }

    // Keep the MainScene camera perfectly in sync with the editor camera
    const mainCam = this.mainScene.cameras.main;
    mainCam.setZoom(this.cameras.main.zoom);
    mainCam.setScroll(this.cameras.main.scrollX, this.cameras.main.scrollY);

    // Editor overlay (spawn marker, selections, drawing preview)
    this.drawOverlay();
    this.emitUIState();
  }

  public zoomIn() {
    this.cameras.main.setZoom(Phaser.Math.Clamp(this.cameras.main.zoom * 1.25, EditorScene.MIN_ZOOM, EditorScene.MAX_ZOOM));
  }

  public zoomOut() {
    this.cameras.main.setZoom(Phaser.Math.Clamp(this.cameras.main.zoom * 0.8, EditorScene.MIN_ZOOM, EditorScene.MAX_ZOOM));
  }

  public resetView() {
    this.cameras.main.centerOn(
      World.WORLD_MIN_X + World.WORLD_SPAN_W / 2,
      World.WORLD_MIN_Y + World.WORLD_SPAN_H / 2,
    );
  }
}
