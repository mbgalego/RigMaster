import type { LicenseId } from './LicenseSystem';
import { TRUCK_CATALOG, type AxleConfig } from './TruckCatalog';

/**
 * Display-only metadata for specialized trucks showcased as static yard props at
 * the Driving School ("Escola de Camionagem") and in the Map Editor.
 *
 * All authoritative dimensions, colors, license gates, and drivable physics live
 * in `TruckCatalog.ts` (single source of truth).
 */
export type SchoolTruckType =
  | 'school_rigid_4x2'
  | 'tipper_6x4'
  | 'flatbed_crane_6x2'
  | 'concrete_mixer_8x4'
  | 'american_longnose_6x4';

export type SchoolTruckCategory = 'training' | 'construction' | 'crane' | 'heavy_mixer' | 'long_haul';

export interface SchoolTruckDisplaySpec {
  id: SchoolTruckType;
  name: string;
  brand: string;
  category: SchoolTruckCategory;
  axleConfig: AxleConfig;
  requiredLicense: LicenseId;
  /** True for tractor units with a fifth-wheel; false for rigid-body chassis trucks. */
  canCoupleTrailer: boolean;
  /** Authoritative world footprint in pixels (derived from TruckCatalog). */
  width: number;
  length: number;
  cabColor: number;
  accentColor: number;
  spriteUrl: string;
  description: string;
}

/** Backward-compatible alias. */
export type SchoolTruckSpec = SchoolTruckDisplaySpec;

function buildSchoolDisplaySpec(
  id: SchoolTruckType,
  category: SchoolTruckCategory,
  spriteUrl: string,
): SchoolTruckDisplaySpec {
  const spec = TRUCK_CATALOG[id];
  return {
    id,
    name: spec.name,
    brand: spec.brand,
    category,
    axleConfig: spec.axleConfig,
    requiredLicense: spec.requiredLicense,
    canCoupleTrailer: !spec.isRigid,
    width: spec.width,
    length: spec.length,
    cabColor: spec.cabColor,
    accentColor: spec.accentColor,
    spriteUrl,
    description: spec.description,
  };
}

export const SCHOOL_TRUCK_CATALOG: Record<SchoolTruckType, SchoolTruckDisplaySpec> = {
  school_rigid_4x2: buildSchoolDisplaySpec(
    'school_rigid_4x2',
    'training',
    '/assets/sprites/vehicles/trucks/school_rigid_4x2.webp',
  ),
  tipper_6x4: buildSchoolDisplaySpec(
    'tipper_6x4',
    'construction',
    '/assets/sprites/vehicles/trucks/tipper_6x4.webp',
  ),
  flatbed_crane_6x2: buildSchoolDisplaySpec(
    'flatbed_crane_6x2',
    'crane',
    '/assets/sprites/vehicles/trucks/flatbed_crane_6x2.webp',
  ),
  concrete_mixer_8x4: buildSchoolDisplaySpec(
    'concrete_mixer_8x4',
    'heavy_mixer',
    '/assets/sprites/vehicles/trucks/concrete_mixer_8x4.webp',
  ),
  american_longnose_6x4: buildSchoolDisplaySpec(
    'american_longnose_6x4',
    'long_haul',
    '/assets/sprites/vehicles/trucks/american_longnose_6x4.webp',
  ),
};

export const SCHOOL_TRUCK_LIST: readonly SchoolTruckDisplaySpec[] = Object.values(SCHOOL_TRUCK_CATALOG);

export function getSchoolTruckSpec(variant?: string): SchoolTruckDisplaySpec {
  if (variant && variant in SCHOOL_TRUCK_CATALOG) {
    return SCHOOL_TRUCK_CATALOG[variant as SchoolTruckType];
  }
  return SCHOOL_TRUCK_CATALOG.school_rigid_4x2;
}
