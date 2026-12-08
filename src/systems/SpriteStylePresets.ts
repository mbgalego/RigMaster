/**
 * Curated visual variation presets for 2D world sprites (buildings, props, trees, canopies, static trucks).
 *
 * Stored sparsely in `WorldObject.params` (`spriteFlip`, `spriteTone`, `spriteShadow`, `roofDetail`) so:
 * - Unmodified objects add zero bytes to `rigworld.json`.
 * - Static Canvas2D chunk baking applies filters, mirroring, shadows, and rooftop overlays ONCE per chunk
 *   (zero runtime FPS penalty and zero extra texture downloads).
 * - Editor UI exposes compact single-icon cycle buttons instead of overwhelming menus.
 */

export type SpriteFlipMode = 'none' | 'h' | 'v' | 'hv';

export type SpriteToneId =
  | 'default'
  | 'cool'
  | 'warm'
  | 'dark'
  | 'light'
  | 'bronze'
  | 'emerald'
  | 'weathered';

export type SpriteShadowLevel = 'auto' | 'low' | 'medium' | 'tall' | 'tower';

export type RoofDetailId = 'none' | 'solar' | 'garden' | 'helipad' | 'antennas' | 'weathered';

export interface SpriteVisualStyle {
  flip: SpriteFlipMode;
  tone: SpriteToneId;
  shadow: SpriteShadowLevel;
  roofDetail: RoofDetailId;
}

export interface SpriteFlipPreset {
  id: SpriteFlipMode;
  label: string;
  shortTag: string;
  scaleX: 1 | -1;
  scaleY: 1 | -1;
}

export interface SpriteTonePreset {
  id: SpriteToneId;
  label: string;
  shortTag: string;
  /**
   * Full CSS filter expression baked once into static Canvas2D chunks (supports hue-rotate,
   * sepia, contrast, and >1.0 brightness adjustments).
   */
  canvasFilter: string;
  /**
   * Calibrated 24-bit RGB multiplicative tint for live Phaser WebGL sprites (e.g. editor preview
   * & dynamic props). WebGL sprite tinting multiplies RGB channels in [0, 1] and cannot perform
   * hue rotation or >1.0 brightness boosts, so these hex values are intentionally hand-tuned
   * perceptual approximations paired with `canvasFilter` rather than algebraic equivalents.
   */
  phaserTint: number;
  swatch: string;
}

export interface SpriteShadowPreset {
  id: SpriteShadowLevel;
  label: string;
  shortTag: string;
  alpha: number;
  blur: number;
  offsetX: number;
  offsetY: number;
}

export interface RoofDetailPreset {
  id: RoofDetailId;
  label: string;
  shortTag: string;
}

export const SPRITE_FLIP_ORDER: readonly SpriteFlipMode[] = ['none', 'h', 'v', 'hv'] as const;

export const SPRITE_FLIP_PRESETS: Record<SpriteFlipMode, SpriteFlipPreset> = {
  none: { id: 'none', label: 'Normal', shortTag: '', scaleX: 1, scaleY: 1 },
  h: { id: 'h', label: 'Espelho H', shortTag: 'H', scaleX: -1, scaleY: 1 },
  v: { id: 'v', label: 'Espelho V', shortTag: 'V', scaleX: 1, scaleY: -1 },
  hv: { id: 'hv', label: 'Espelho HV', shortTag: 'HV', scaleX: -1, scaleY: -1 },
};

export const SPRITE_TONE_ORDER: readonly SpriteToneId[] = [
  'default',
  'cool',
  'warm',
  'dark',
  'light',
  'bronze',
  'emerald',
  'weathered',
] as const;

export const SPRITE_TONE_PRESETS: Record<SpriteToneId, SpriteTonePreset> = {
  default: {
    id: 'default',
    label: 'Original',
    shortTag: '',
    canvasFilter: 'none',
    phaserTint: 0xffffff,
    swatch: '#94a3b8',
  },
  cool: {
    id: 'cool',
    label: 'Aço Frio',
    shortTag: 'Frio',
    canvasFilter: 'hue-rotate(16deg) saturate(1.12) brightness(0.98)',
    phaserTint: 0xdbeafe,
    swatch: '#60a5fa',
  },
  warm: {
    id: 'warm',
    label: 'Pedra Quente',
    shortTag: 'Quente',
    canvasFilter: 'sepia(0.24) saturate(1.16) brightness(1.03)',
    phaserTint: 0xfef3c7,
    swatch: '#f59e0b',
  },
  dark: {
    id: 'dark',
    label: 'Grafite',
    shortTag: 'Escuro',
    canvasFilter: 'brightness(0.76) contrast(1.10) saturate(0.84)',
    phaserTint: 0x94a3b8,
    swatch: '#475569',
  },
  light: {
    id: 'light',
    label: 'Claro',
    shortTag: 'Claro',
    canvasFilter: 'brightness(1.16) contrast(0.96) saturate(0.88)',
    phaserTint: 0xf8fafc,
    swatch: '#e2e8f0',
  },
  bronze: {
    id: 'bronze',
    label: 'Bronze',
    shortTag: 'Bronze',
    canvasFilter: 'sepia(0.38) hue-rotate(-14deg) saturate(1.22) brightness(0.92)',
    phaserTint: 0xfed7aa,
    swatch: '#d97706',
  },
  emerald: {
    id: 'emerald',
    label: 'Verde Vidro',
    shortTag: 'Verde',
    canvasFilter: 'hue-rotate(-28deg) saturate(1.18) brightness(0.94)',
    phaserTint: 0xa7f3d0,
    swatch: '#10b981',
  },
  weathered: {
    id: 'weathered',
    label: 'Envelhecido',
    shortTag: 'Gasto',
    canvasFilter: 'sepia(0.32) saturate(0.62) brightness(0.86) contrast(1.06)',
    phaserTint: 0xcbd5e1,
    swatch: '#a8a29e',
  },
};

export const SPRITE_SHADOW_ORDER: readonly SpriteShadowLevel[] = [
  'auto',
  'low',
  'medium',
  'tall',
  'tower',
] as const;

export const SPRITE_SHADOW_PRESETS: Record<SpriteShadowLevel, SpriteShadowPreset> = {
  auto: { id: 'auto', label: 'Auto', shortTag: '', alpha: 0.42, blur: 10, offsetX: 6, offsetY: 8 },
  low: { id: 'low', label: 'Baixo', shortTag: '1', alpha: 0.34, blur: 7, offsetX: 5, offsetY: 6 },
  medium: { id: 'medium', label: 'Médio', shortTag: '2', alpha: 0.46, blur: 14, offsetX: 11, offsetY: 13 },
  tall: { id: 'tall', label: 'Alto', shortTag: '3', alpha: 0.56, blur: 23, offsetX: 19, offsetY: 23 },
  tower: { id: 'tower', label: 'Torre', shortTag: '4', alpha: 0.64, blur: 32, offsetX: 28, offsetY: 34 },
};

export const ROOF_DETAIL_ORDER: readonly RoofDetailId[] = [
  'none',
  'solar',
  'garden',
  'helipad',
  'antennas',
  'weathered',
] as const;

export const ROOF_DETAIL_PRESETS: Record<RoofDetailId, RoofDetailPreset> = {
  none: { id: 'none', label: 'Limpo', shortTag: '' },
  solar: { id: 'solar', label: 'Solar', shortTag: 'Sol' },
  garden: { id: 'garden', label: 'Jardim', shortTag: 'Jar' },
  helipad: { id: 'helipad', label: 'Heliporto', shortTag: 'H' },
  antennas: { id: 'antennas', label: 'Antenas', shortTag: 'Ant' },
  weathered: { id: 'weathered', label: 'Desgaste', shortTag: 'Pat' },
};

const SPRITE_STYLED_TYPES = new Set<string>([
  'building',
  'container_stack',
  'rock_outcrop',
  'log_pile',
  'pine_tree',
  'garden_tree',
  'garden_bench',
  'garden_fountain',
  'garden_playground',
  'garden_flowerbed',
  'gas_canopy',
  'gas_pump',
  'air_water',
  'price_sign',
  'static_truck',
  'ferry_pedestrian_boarding',
  'ferry_vehicle_ramp',
  'ferry_staging_area',
  'mooring_bollard',
  'quay_fender',
  'crane',
  'silo',
  'wind_turbine',
  'dock_wall',
  'wall',
  'jersey_barrier',
]);

const NON_ROOF_BUILDING_VARIANTS = new Set<string>([
  'crop_field',
  'crop_wheat',
  'farm_pasture',
  'farm_crops',
  'sea_pier',
  'esplanade',
  'plaza_statue',
  'monument',
  'archway',
]);

export function supportsSpriteVisualStyle(type: string): boolean {
  return SPRITE_STYLED_TYPES.has(type);
}

export function supportsRoofDetail(type: string, variant?: string): boolean {
  if (type !== 'building') return false;
  return !NON_ROOF_BUILDING_VARIANTS.has(variant ?? '');
}

export function readSpriteVisualStyle(params?: Record<string, unknown>): SpriteVisualStyle {
  const rawFlip = params?.spriteFlip;
  const rawTone = params?.spriteTone;
  const rawShadow = params?.spriteShadow;
  const rawRoof = params?.roofDetail;

  const flip: SpriteFlipMode =
    typeof rawFlip === 'string' && rawFlip in SPRITE_FLIP_PRESETS ? (rawFlip as SpriteFlipMode) : 'none';
  const tone: SpriteToneId =
    typeof rawTone === 'string' && rawTone in SPRITE_TONE_PRESETS ? (rawTone as SpriteToneId) : 'default';
  const shadow: SpriteShadowLevel =
    typeof rawShadow === 'string' && rawShadow in SPRITE_SHADOW_PRESETS
      ? (rawShadow as SpriteShadowLevel)
      : 'auto';
  const roofDetail: RoofDetailId =
    typeof rawRoof === 'string' && rawRoof in ROOF_DETAIL_PRESETS ? (rawRoof as RoofDetailId) : 'none';

  return { flip, tone, shadow, roofDetail };
}

export function writeSpriteVisualStyle(
  params: Record<string, unknown> | undefined,
  patch: Partial<SpriteVisualStyle>,
): Record<string, unknown> | undefined {
  const next: Record<string, unknown> = { ...(params || {}) };

  if (patch.flip !== undefined) {
    if (patch.flip === 'none') delete next.spriteFlip;
    else next.spriteFlip = patch.flip;
  }
  if (patch.tone !== undefined) {
    if (patch.tone === 'default') delete next.spriteTone;
    else next.spriteTone = patch.tone;
  }
  if (patch.shadow !== undefined) {
    if (patch.shadow === 'auto') delete next.spriteShadow;
    else next.spriteShadow = patch.shadow;
  }
  if (patch.roofDetail !== undefined) {
    if (patch.roofDetail === 'none') delete next.roofDetail;
    else next.roofDetail = patch.roofDetail;
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

function nextInOrder<T>(order: readonly T[], current: T): T {
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export function cycleSpriteFlip(current: SpriteFlipMode): SpriteFlipMode {
  return nextInOrder(SPRITE_FLIP_ORDER, current);
}

export function cycleSpriteTone(current: SpriteToneId): SpriteToneId {
  return nextInOrder(SPRITE_TONE_ORDER, current);
}

export function cycleSpriteShadow(current: SpriteShadowLevel): SpriteShadowLevel {
  return nextInOrder(SPRITE_SHADOW_ORDER, current);
}

export function cycleRoofDetail(current: RoofDetailId): RoofDetailId {
  return nextInOrder(ROOF_DETAIL_ORDER, current);
}

export function hasCustomSpriteStyle(style: SpriteVisualStyle): boolean {
  return (
    style.flip !== 'none' ||
    style.tone !== 'default' ||
    style.shadow !== 'auto' ||
    style.roofDetail !== 'none'
  );
}

/**
 * Multiplies two 24-bit RGB hex colors in linear-normalized [0..255] channel space
 * (e.g. time-of-day ambient tint × `SpriteTonePreset.phaserTint`).
 *
 * Note: Because Phaser's WebGL tint pipeline is strictly multiplicative, tones that brighten
 * or hue-rotate in baked Canvas2D (`canvasFilter`) map to neutral/subtle multiplicative tints
 * here by design so dynamic sprites never clip or invert under night/dusk ambient light.
 */
export function blendRgbTint(ambientHex: number, styleHex: number): number {
  if (styleHex === 0xffffff) return ambientHex;
  if (ambientHex === 0xffffff) return styleHex;
  const r = (((ambientHex >> 16) & 0xff) * ((styleHex >> 16) & 0xff)) / 255;
  const g = (((ambientHex >> 8) & 0xff) * ((styleHex >> 8) & 0xff)) / 255;
  const b = ((ambientHex & 0xff) * (styleHex & 0xff)) / 255;
  return ((Math.round(r) & 0xff) << 16) | ((Math.round(g) & 0xff) << 8) | (Math.round(b) & 0xff);
}

/** Picks a tasteful random sprite variation (guaranteed different from `prev` when possible). */
export function pickRandomSpriteStyle(
  includeRoofDetail: boolean,
  prev?: SpriteVisualStyle,
  rng: () => number = Math.random,
): SpriteVisualStyle {
  const pickDifferent = <T>(list: readonly T[], avoid?: T): T => {
    const candidates = avoid !== undefined && list.length > 1 ? list.filter((x) => x !== avoid) : list;
    return candidates[Math.floor(rng() * candidates.length) % candidates.length];
  };

  const flip = pickDifferent(SPRITE_FLIP_ORDER, prev?.flip);
  const tone = pickDifferent(SPRITE_TONE_ORDER, prev?.tone);
  const shadowPool: readonly SpriteShadowLevel[] = includeRoofDetail
    ? ['auto', 'medium', 'tall', 'tower']
    : ['auto', 'low', 'medium'];
  const shadow = shadowPool[Math.floor(rng() * shadowPool.length) % shadowPool.length];
  // Keep rooftops uncluttered on ~55% of random rolls
  let roofDetail: RoofDetailId = 'none';
  if (includeRoofDetail && rng() < 0.45) {
    const details: readonly RoofDetailId[] = ['solar', 'garden', 'helipad', 'antennas', 'weathered'];
    roofDetail = pickDifferent(details, prev?.roofDetail);
  }
  return { flip, tone, shadow, roofDetail };
}
