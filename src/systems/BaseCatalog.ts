import type { FleetTruckState, GameMode } from './ReputationSystem';

export type BaseYardLevel = 0 | 1 | 2 | 3 | 4;
export type BaseFacilityId = 'dispatchOffice' | 'workshopGarage' | 'fuelPumps';

export interface CompanyProfileState {
  name: string;
  tag: string;
  accentColor: string;
}

export interface PlayerBaseFacilitiesState {
  dispatchOffice: boolean;
  workshopGarage: boolean;
  fuelPumps: boolean;
}

export interface PlayerBaseState {
  owned: boolean;
  yardLevel: BaseYardLevel;
  facilities: PlayerBaseFacilitiesState;
  /** Maps owned truckId -> Base parking slot index (0 .. maxSlots - 1). */
  assignedSlots: Record<string, number>;
}

export interface PersistedCompanyBasePayload {
  company: CompanyProfileState;
  base: PlayerBaseState;
}

export interface BaseYardTierSpec {
  level: BaseYardLevel;
  label: string;
  shortLabel: string;
  slots: number;
  upgradeCostEur: number;
  footprintLabel: string;
  description: string;
}

export interface BaseFacilitySpec {
  id: BaseFacilityId;
  name: string;
  shortName: string;
  costEur: number;
  summary: string;
  perkLabel: string;
}

export const BASE_REPAIR_DISCOUNT = 0.55;
export const BASE_FUEL_DISCOUNT = 0.55;
export const BASE_TOW_BASE_FEE_EUR = 500;
export const BASE_TOW_PER_KM_EUR = 25;
export const BASE_TOW_MIN_EUR = 1_200;

export const DEFAULT_COMPANY_PROFILE: CompanyProfileState = {
  name: 'Transportes Atlântico',
  tag: 'ATL',
  accentColor: '#06b6d4',
};

export const BASE_ACCENT_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#06b6d4', label: 'Ciano Atlântico' },
  { hex: '#f59e0b', label: 'Âmbar Logístico' },
  { hex: '#10b981', label: 'Verde Frota' },
  { hex: '#3b82f6', label: 'Azul Porto' },
  { hex: '#ef4444', label: 'Vermelho Pesado' },
  { hex: '#a855f7', label: 'Roxo Especial' },
];

export const BASE_YARD_TIERS: Record<BaseYardLevel, BaseYardTierSpec> = {
  0: {
    level: 0,
    label: 'Sem Base Própria',
    shortLabel: 'Terreno Livre',
    slots: 0,
    upgradeCostEur: 0,
    footprintLabel: '440 × 300 px',
    description: 'Terreno industrial disponível perto do Porto/Spawn para fundar a tua sede.',
  },
  1: {
    level: 1,
    label: 'Pátio Inicial (Nível 1)',
    shortLabel: 'Nível 1 · 3 vagas',
    slots: 3,
    upgradeCostEur: 22_000,
    footprintLabel: '580 × 400 px',
    description: 'Asfalta o terreno com portão, placa da empresa e 3 vagas. Desbloqueia novas compras nos Stands.',
  },
  2: {
    level: 2,
    label: 'Pátio Médio (Nível 2)',
    shortLabel: 'Nível 2 · 6 vagas',
    slots: 6,
    upgradeCostEur: 28_000,
    footprintLabel: '840 × 520 px',
    description: 'Amplia o parque para 6 camiões, pronto para veículos pesados 6×4 e rígidos.',
  },
  3: {
    level: 3,
    label: 'Pátio Grande (Nível 3)',
    shortLabel: 'Nível 3 · 12 vagas',
    slots: 12,
    upgradeCostEur: 55_000,
    footprintLabel: '1080 × 680 px',
    description: 'Terminal operacional com 12 vagas para operar uma frota multi-bioma completa.',
  },
  4: {
    level: 4,
    label: 'Mega Parque (Nível 4)',
    shortLabel: 'Nível 4 · 24 vagas',
    slots: 24,
    upgradeCostEur: 85_000,
    footprintLabel: '1380 × 920 px',
    description: 'Complexo logístico completo com 24 vagas (todos os 23 camiões do catálogo + 1 vaga livre).',
  },
};

export const BASE_FACILITY_SPECS: Record<BaseFacilityId, BaseFacilitySpec> = {
  dispatchOffice: {
    id: 'dispatchOffice',
    name: 'Edifício de Despacho',
    shortName: 'Despacho Base',
    costEur: 32_000,
    summary: 'Escritório de operações que permite aceitar e iniciar missões regionais diretamente a partir da Base.',
    perkLabel: 'Aceitar missões na Base',
  },
  workshopGarage: {
    id: 'workshopGarage',
    name: 'Garagem Própria',
    shortName: 'Garagem -55%',
    costEur: 48_000,
    summary: 'Hangar privado com box de manutenção: reparações 55% mais baratas e acesso completo a upgrades e kits.',
    perkLabel: '-55% em reparações',
  },
  fuelPumps: {
    id: 'fuelPumps',
    name: 'Bombas Privadas',
    shortName: 'Bombas -55%',
    costEur: 42_000,
    summary: 'Ilha privada com gasóleo a preço reduzido (-55%) e carregador rápido para camiões elétricos.',
    perkLabel: '-55% em combustível/energia',
  },
};

export const BASE_FACILITY_ORDER: readonly BaseFacilityId[] = [
  'dispatchOffice',
  'workshopGarage',
  'fuelPumps',
];

export function getBaseSlotCapacity(level: BaseYardLevel): number {
  return BASE_YARD_TIERS[level]?.slots ?? 0;
}

export function getNextYardLevel(level: BaseYardLevel): BaseYardLevel | null {
  if (level >= 4) return null;
  return (level + 1) as BaseYardLevel;
}

export function minYardLevelForTruckCount(count: number): BaseYardLevel {
  if (count <= 0) return 0;
  if (count <= 3) return 1;
  if (count <= 6) return 2;
  if (count <= 12) return 3;
  return 4;
}

export function computeBaseRecoveryCostEur(distPx: number, mode: GameMode): number {
  if (mode === 'sandbox') return 0;
  const distKm = Math.max(0, Number.isFinite(distPx) ? distPx / 1000 : 0);
  const raw = BASE_TOW_BASE_FEE_EUR + distKm * BASE_TOW_PER_KM_EUR;
  return Math.max(BASE_TOW_MIN_EUR, Math.round(raw / 10) * 10);
}

export function sanitizeCompanyProfile(input?: Partial<CompanyProfileState> | null): CompanyProfileState {
  const rawName = typeof input?.name === 'string' ? input.name.trim() : '';
  const name = (rawName || DEFAULT_COMPANY_PROFILE.name).slice(0, 32);

  const rawTag = typeof input?.tag === 'string'
    ? input.tag.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
    : '';
  let tag = rawTag.slice(0, 4);
  if (tag.length < 2) {
    const derived = name
      .split(/\s+/)
      .map((w) => w.replace(/[^A-Za-z0-9]/g, '')[0] ?? '')
      .join('')
      .toUpperCase()
      .slice(0, 3);
    tag = derived.length >= 2 ? derived : DEFAULT_COMPANY_PROFILE.tag;
  }

  const rawColor = typeof input?.accentColor === 'string' ? input.accentColor.trim() : '';
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(rawColor)
    ? rawColor.toLowerCase()
    : DEFAULT_COMPANY_PROFILE.accentColor;

  return { name, tag, accentColor };
}

export function createInitialCareerBaseState(): PlayerBaseState {
  return {
    owned: false,
    yardLevel: 0,
    facilities: {
      dispatchOffice: false,
      workshopGarage: false,
      fuelPumps: false,
    },
    assignedSlots: {},
  };
}

export function createSandboxBaseState(fleetIds?: ReadonlyArray<Pick<FleetTruckState, 'id'>>): PlayerBaseState {
  const assignedSlots: Record<string, number> = {};
  if (fleetIds) {
    const cap = getBaseSlotCapacity(4);
    for (let i = 0; i < fleetIds.length && i < cap; i++) {
      assignedSlots[fleetIds[i].id] = i;
    }
  }
  return {
    owned: true,
    yardLevel: 4,
    facilities: {
      dispatchOffice: true,
      workshopGarage: true,
      fuelPumps: true,
    },
    assignedSlots,
  };
}
