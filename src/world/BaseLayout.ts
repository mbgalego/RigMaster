import type { CompoundPart } from './WorldObjects';
import {
  BASE_YARD_TIERS,
  DEFAULT_COMPANY_PROFILE,
  type BaseYardLevel,
  type CompanyProfileState,
  type PlayerBaseState,
} from '../systems/BaseCatalog';

export const PLAYER_BASE_OBJECT_ID = 'wo_player_base';

/**
 * Default world anchor pinned to the north gate entrance right below arterial road rd_9 (y=5120).
 * As the Base evolves from Phase 0 -> Level 1 -> Level 4, the north entrance stays locked here
 * while the yard grows cleanly southward and outward into the open Porto/Industrial parcel.
 */
export const DEFAULT_BASE_GATE_ANCHOR = {
  x: 6660,
  y: 5216,
  angle: 0,
} as const;

export interface BaseZoneRectLocal {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
}

export interface BaseParkingSlotSpec extends BaseZoneRectLocal {
  index: number;
}

export interface PlayerBaseCompoundSpec {
  w: number;
  h: number;
  parts: CompoundPart[];
  gateZoneLocal: BaseZoneRectLocal;
  dispatchZoneLocal: BaseZoneRectLocal | null;
  garageBayLocal: BaseZoneRectLocal | null;
  fuelZoneLocal: BaseZoneRectLocal | null;
  parkingSlotsLocal: BaseParkingSlotSpec[];
}

export interface BaseWorldZone extends BaseZoneRectLocal {
  angle: number;
}

export interface BaseWorldParkingSlot extends BaseWorldZone {
  index: number;
}

export interface PlayerBaseWorldGeometry {
  centerX: number;
  centerY: number;
  angle: number;
  w: number;
  h: number;
  gateZone: BaseWorldZone;
  dispatchZone: BaseWorldZone | null;
  garageBay: BaseWorldZone | null;
  fuelZone: BaseWorldZone | null;
  parkingSlots: BaseWorldParkingSlot[];
}

/**
 * Computes compound center `(cx, cy)` from a north-gate world anchor and compound height `h`.
 */
export function computeBaseCenterFromGateAnchor(
  gateX: number,
  gateY: number,
  angle: number,
  h: number,
): { x: number; y: number } {
  const halfH = h * 0.5;
  return {
    x: Math.round(gateX - Math.sin(angle) * halfH),
    y: Math.round(gateY + Math.cos(angle) * halfH),
  };
}

/**
 * Recovers the north-gate world anchor from an existing Base compound object so editor moves
 * or rotations preserve placement cleanly across in-game upgrades.
 */
export function extractGateAnchorFromBaseObject(obj: {
  x: number;
  y: number;
  h: number;
  angle?: number;
}): { x: number; y: number; angle: number } {
  const angle = Number.isFinite(obj.angle) ? Number(obj.angle) : 0;
  const halfH = (Number.isFinite(obj.h) ? Number(obj.h) : 300) * 0.5;
  return {
    x: Math.round(obj.x + Math.sin(angle) * halfH),
    y: Math.round(obj.y - Math.cos(angle) * halfH),
    angle,
  };
}

export function localToWorldPose(
  centerX: number,
  centerY: number,
  compoundAngle: number,
  local: BaseZoneRectLocal,
): BaseWorldZone {
  const c = Math.cos(compoundAngle);
  const s = Math.sin(compoundAngle);
  return {
    x: Math.round(centerX + c * local.x - s * local.y),
    y: Math.round(centerY + s * local.x + c * local.y),
    w: local.w,
    h: local.h,
    angle: compoundAngle + local.angle,
  };
}

function buildPerimeterFences(parts: CompoundPart[], w: number, h: number): void {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const fenceThick = 12;
  const gateHalf = 82;

  // North fences flanking the 164px main entrance opening
  const northSegW = Math.max(40, hw - gateHalf);
  const northSegCenter = gateHalf + northSegW * 0.5;
  parts.push(
    {
      type: 'wall',
      x: -northSegCenter,
      y: -hh + fenceThick * 0.5,
      w: northSegW,
      h: fenceThick,
      angle: 0,
      variant: 'chain_fence',
    },
    {
      type: 'wall',
      x: northSegCenter,
      y: -hh + fenceThick * 0.5,
      w: northSegW,
      h: fenceThick,
      angle: 0,
      variant: 'chain_fence',
    },
    // West wall
    {
      type: 'wall',
      x: -hw + fenceThick * 0.5,
      y: 0,
      w: fenceThick,
      h: h - fenceThick * 2,
      angle: 0,
      variant: 'chain_fence',
    },
    // East wall
    {
      type: 'wall',
      x: hw - fenceThick * 0.5,
      y: 0,
      w: fenceThick,
      h: h - fenceThick * 2,
      angle: 0,
      variant: 'chain_fence',
    },
    // South wall
    {
      type: 'wall',
      x: 0,
      y: hh - fenceThick * 0.5,
      w,
      h: fenceThick,
      angle: 0,
      variant: 'chain_fence',
    },
  );
}

function computeDimensionsForState(state: PlayerBaseState): { w: number; h: number } {
  if (!state.owned || state.yardLevel === 0) {
    return { w: 440, h: 300 };
  }
  const hasTopWings = state.facilities.dispatchOffice || state.facilities.workshopGarage;
  const hasFuel = state.facilities.fuelPumps;

  switch (state.yardLevel) {
    case 1:
      return {
        w: hasTopWings ? 700 : hasFuel ? 640 : 580,
        h: hasFuel ? 580 : hasTopWings ? 480 : 400,
      };
    case 2:
      return {
        w: 840,
        h: hasFuel ? 600 : 520,
      };
    case 3:
      return {
        w: 1080,
        h: 820,
      };
    case 4:
    default:
      return {
        w: 1380,
        h: 920,
      };
  }
}

function buildParkingSlotCoords(
  yardLevel: BaseYardLevel,
  w: number,
  h: number,
): BaseParkingSlotSpec[] {
  const slots: BaseParkingSlotSpec[] = [];
  const hh = h * 0.5;
  const bayW = 88;
  const bayH = 132;
  const pitchX = 114;

  const pushRow = (count: number, rowY: number, angle: number, startIdx: number) => {
    const span = (count - 1) * pitchX;
    for (let i = 0; i < count; i++) {
      slots.push({
        index: startIdx + i,
        x: Math.round(-span * 0.5 + i * pitchX),
        y: Math.round(rowY),
        w: bayW,
        h: bayH,
        angle,
      });
    }
  };

  if (yardLevel === 1) {
    pushRow(3, hh - 94, 0, 0);
  } else if (yardLevel === 2) {
    pushRow(6, hh - 94, 0, 0);
  } else if (yardLevel === 3) {
    // South row (6) + Middle row (6) with 136px central driving aisle
    pushRow(6, hh - 92, 0, 0);
    pushRow(6, hh - 360, 0, 6);
  } else if (yardLevel === 4) {
    // South row (10) + Middle row (10) + East-wing row (4) = 24 slots
    pushRow(10, hh - 92, 0, 0);
    pushRow(10, hh - 368, 0, 10);
    const eastPitchX = 112;
    const eastStartX = Math.round(w * 0.5 - 4 * eastPitchX - 18);
    const eastY = -104;
    for (let i = 0; i < 4; i++) {
      slots.push({
        index: 20 + i,
        x: eastStartX + i * eastPitchX,
        y: eastY,
        w: bayW,
        h: bayH,
        angle: 0,
      });
    }
  }

  return slots;
}

/**
 * Generates the exact progressive `compound` parts & interactive zones for any Base progression state.
 * Used both in-game (dynamically swapped on upgrades) and in Editor presets.
 */
export function buildPlayerBaseCompoundSpec(
  state: PlayerBaseState,
  company: CompanyProfileState = DEFAULT_COMPANY_PROFILE,
): PlayerBaseCompoundSpec {
  const { w, h } = computeDimensionsForState(state);
  const hw = w * 0.5;
  const hh = h * 0.5;
  const parts: CompoundPart[] = [];

  // Phase 0: Compact unowned industrial dirt plot with road tie-in and sale totem
  if (!state.owned || state.yardLevel === 0) {
    parts.push({
      type: 'pad_dirt',
      x: 0,
      y: 0,
      w,
      h,
      angle: 0,
    });
    parts.push({
      type: 'road_entry',
      x: 0,
      y: -hh,
      w: 148,
      h: 64,
      angle: 0,
      params: { lanes: 1 },
    });
    buildPerimeterFences(parts, w, h);
    parts.push(
      {
        type: 'lamp',
        x: -92,
        y: -hh + 18,
        w: 14,
        h: 14,
        angle: 0,
      },
      {
        type: 'lamp',
        x: 92,
        y: -hh + 18,
        w: 14,
        h: 14,
        angle: 0,
      },
      {
        type: 'price_sign',
        x: -135,
        y: -hh + 62,
        w: 44,
        h: 96,
        angle: 0,
        params: { isBaseSaleSign: true },
      },
    );

    return {
      w,
      h,
      parts,
      gateZoneLocal: { x: 0, y: -hh + 72, w: 185, h: 100, angle: 0 },
      dispatchZoneLocal: null,
      garageBayLocal: null,
      fuelZoneLocal: null,
      parkingSlotsLocal: [],
    };
  }

  // Owned Yard Level 1..4: Paved asphalt lot + road tie-in + perimeter fences + lighting
  parts.push({
    type: 'pad_asphalt',
    x: 0,
    y: 0,
    w,
    h,
    angle: 0,
  });
  parts.push({
    type: 'road_entry',
    x: 0,
    y: -hh,
    w: 148,
    h: 64,
    angle: 0,
    params: { lanes: 1 },
  });
  buildPerimeterFences(parts, w, h);
  parts.push(
    {
      type: 'lamp',
      x: -94,
      y: -hh + 20,
      w: 14,
      h: 14,
      angle: 0,
    },
    {
      type: 'lamp',
      x: 94,
      y: -hh + 20,
      w: 14,
      h: 14,
      angle: Math.PI,
    },
  );

  // Parking bay visual markings (`parking_pad` tagged `isBaseSlot: true` so MissionSystem ignores them)
  const parkingSlotsLocal = buildParkingSlotCoords(state.yardLevel, w, h);
  const slotCap = BASE_YARD_TIERS[state.yardLevel].slots;
  for (let i = 0; i < parkingSlotsLocal.length && i < slotCap; i++) {
    const slot = parkingSlotsLocal[i];
    parts.push({
      type: 'parking_pad',
      x: slot.x,
      y: slot.y,
      w: slot.w,
      h: slot.h,
      angle: slot.angle,
      variant: 'clean',
      params: {
        isBaseSlot: true,
        slotIndex: slot.index,
      },
    });
  }

  // Facility 1: Dispatch Office (Top-West inside gate)
  let dispatchZoneLocal: BaseZoneRectLocal | null = null;
  if (state.facilities.dispatchOffice) {
    const bW = 166;
    const bH = 98;
    const bX = Math.round(-hw + 122);
    const bY = Math.round(-hh + 74);
    parts.push({
      type: 'building',
      x: bX,
      y: bY,
      w: bW,
      h: bH,
      angle: 0,
      variant: 'port_office',
      params: {
        isBaseDispatch: true,
        companyName: company.name,
        companyTag: company.tag,
        accentColor: company.accentColor,
      },
    });
    dispatchZoneLocal = {
      x: bX,
      y: Math.round(bY + bH * 0.5 + 62),
      w: 170,
      h: 96,
      angle: 0,
    };
  }

  // Facility 2: Own Workshop Garage (Top-East inside gate)
  let garageBayLocal: BaseZoneRectLocal | null = null;
  if (state.facilities.workshopGarage) {
    const gW = 204;
    const gH = 112;
    const gX = Math.round(hw - 134);
    const gY = Math.round(-hh + 80);
    parts.push({
      type: 'building',
      x: gX,
      y: gY,
      w: gW,
      h: gH,
      angle: 0,
      variant: 'garage',
      params: {
        isBaseGarage: true,
        companyName: company.name,
        companyTag: company.tag,
        accentColor: company.accentColor,
      },
    });
    const bayDepth = 115;
    garageBayLocal = {
      x: gX,
      y: Math.round(gY + gH * 0.5 + bayDepth * 0.5 + 10),
      w: Math.min(Math.max(120, gW - 20), 230),
      h: bayDepth,
      angle: 0,
    };
  }

  // Facility 3: Private Fuel & EV Charging Island (Mid-West corridor)
  let fuelZoneLocal: BaseZoneRectLocal | null = null;
  if (state.facilities.fuelPumps) {
    const fX = Math.round(-hw + 132);
    const fY = state.yardLevel >= 3 ? -104 : Math.round(-hh + 318);
    parts.push(
      {
        type: 'parking_pad',
        x: fX,
        y: fY,
        w: 196,
        h: 122,
        angle: 0,
        variant: 'hazard',
        params: { isBaseSlot: true, isBaseFuelApron: true },
      },
      {
        type: 'gas_pump',
        x: fX,
        y: fY,
        w: 44,
        h: 102,
        angle: Math.PI * 0.5,
        params: {
          isBaseFuel: true,
          companyTag: company.tag,
          accentColor: company.accentColor,
        },
      },
      {
        type: 'air_water',
        x: Math.round(-hw + 34),
        y: fY,
        w: 34,
        h: 68,
        angle: 0,
      },
    );
    fuelZoneLocal = {
      x: fX,
      y: fY,
      w: 220,
      h: 155,
      angle: 0,
    };
  }

  // High-power yard floodlight on expanded company yards
  if (state.yardLevel >= 2) {
    parts.push({
      type: 'lamp',
      x: 0,
      y: Math.round(hh - 26),
      w: 22,
      h: 22,
      variant: 'floodlight',
      angle: -Math.PI * 0.5,
    });
  }

  return {
    w,
    h,
    parts,
    gateZoneLocal: { x: 0, y: Math.round(-hh + 56), w: 170, h: 88, angle: 0 },
    dispatchZoneLocal,
    garageBayLocal,
    fuelZoneLocal,
    parkingSlotsLocal,
  };
}

export function resolvePlayerBaseWorldGeometry(
  state: PlayerBaseState,
  company: CompanyProfileState,
  gateAnchor: { x: number; y: number; angle: number } = DEFAULT_BASE_GATE_ANCHOR,
): PlayerBaseWorldGeometry {
  const spec = buildPlayerBaseCompoundSpec(state, company);
  const center = computeBaseCenterFromGateAnchor(
    gateAnchor.x,
    gateAnchor.y,
    gateAnchor.angle,
    spec.h,
  );
  return {
    centerX: center.x,
    centerY: center.y,
    angle: gateAnchor.angle,
    w: spec.w,
    h: spec.h,
    gateZone: localToWorldPose(center.x, center.y, gateAnchor.angle, spec.gateZoneLocal),
    dispatchZone: spec.dispatchZoneLocal
      ? localToWorldPose(center.x, center.y, gateAnchor.angle, spec.dispatchZoneLocal)
      : null,
    garageBay: spec.garageBayLocal
      ? localToWorldPose(center.x, center.y, gateAnchor.angle, spec.garageBayLocal)
      : null,
    fuelZone: spec.fuelZoneLocal
      ? localToWorldPose(center.x, center.y, gateAnchor.angle, spec.fuelZoneLocal)
      : null,
    parkingSlots: spec.parkingSlotsLocal.map((slot) => ({
      ...localToWorldPose(center.x, center.y, gateAnchor.angle, slot),
      index: slot.index,
    })),
  };
}

export function isPointInsideWorldZone(
  px: number,
  py: number,
  zone: BaseWorldZone,
  padPx: number = 0,
): boolean {
  const dx = px - zone.x;
  const dy = py - zone.y;
  const c = Math.cos(-zone.angle);
  const s = Math.sin(-zone.angle);
  const lx = dx * c - dy * s;
  const ly = dx * s + dy * c;
  return Math.abs(lx) <= zone.w * 0.5 + padPx && Math.abs(ly) <= zone.h * 0.5 + padPx;
}
