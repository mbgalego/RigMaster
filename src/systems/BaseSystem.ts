import { SAVE_KEYS, SaveManager } from './SaveManager';
import { formatEur } from './EconomyMath';
import {
  BASE_FACILITY_SPECS,
  BASE_FUEL_DISCOUNT,
  BASE_REPAIR_DISCOUNT,
  BASE_YARD_TIERS,
  DEFAULT_COMPANY_PROFILE,
  computeBaseRecoveryCostEur,
  createInitialCareerBaseState,
  createSandboxBaseState,
  getBaseSlotCapacity,
  getNextYardLevel,
  minYardLevelForTruckCount,
  sanitizeCompanyProfile,
  type BaseFacilityId,
  type BaseYardLevel,
  type CompanyProfileState,
  type PersistedCompanyBasePayload,
  type PlayerBaseState,
} from './BaseCatalog';
import { ReputationSystem } from './ReputationSystem';
import {
  DEFAULT_BASE_GATE_ANCHOR,
  isPointInsideWorldZone,
  resolvePlayerBaseWorldGeometry,
  type PlayerBaseWorldGeometry,
} from '../world/BaseLayout';

export interface UpgradeYardResult {
  ok: boolean;
  newLevel?: BaseYardLevel;
  spentEur: number;
  reason?: string;
}

export interface PurchaseFacilityResult {
  ok: boolean;
  facilityId: BaseFacilityId;
  spentEur: number;
  reason?: string;
}

export interface BaseSlotPose {
  slotIndex: number;
  x: number;
  y: number;
  angle: number;
  layer: 0;
}

function cloneBaseState(s: PlayerBaseState): PlayerBaseState {
  return {
    owned: Boolean(s.owned),
    yardLevel: s.yardLevel,
    facilities: {
      dispatchOffice: Boolean(s.facilities.dispatchOffice),
      workshopGarage: Boolean(s.facilities.workshopGarage),
      fuelPumps: Boolean(s.facilities.fuelPumps),
    },
    assignedSlots: { ...s.assignedSlots },
  };
}

export class BaseSystem {
  private static instance: BaseSystem | null = null;

  private careerCompany: CompanyProfileState = { ...DEFAULT_COMPANY_PROFILE };
  private careerBase: PlayerBaseState = createInitialCareerBaseState();

  private sandboxCompany: CompanyProfileState = { ...DEFAULT_COMPANY_PROFILE };
  private sandboxBase: PlayerBaseState = createSandboxBaseState();

  private gateAnchor: { x: number; y: number; angle: number } = { ...DEFAULT_BASE_GATE_ANCHOR };
  private listeners: Array<() => void> = [];

  private constructor() {
    this.loadFromStorage();
  }

  public static getInstance(): BaseSystem {
    if (!BaseSystem.instance) {
      BaseSystem.instance = new BaseSystem();
    }
    return BaseSystem.instance;
  }

  public static resetInstanceForTests(): void {
    BaseSystem.instance = null;
  }

  public reloadFromStorage(): void {
    this.careerCompany = { ...DEFAULT_COMPANY_PROFILE };
    this.careerBase = createInitialCareerBaseState();
    this.loadFromStorage();
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  private isSandbox(): boolean {
    return ReputationSystem.getInstance().isSandbox();
  }

  // ---- Company Identity ----

  public getCompanyProfile(): CompanyProfileState {
    const src = this.isSandbox() ? this.sandboxCompany : this.careerCompany;
    return { ...src };
  }

  public updateCompanyProfile(patch: Partial<CompanyProfileState>): CompanyProfileState {
    if (this.isSandbox()) {
      this.sandboxCompany = sanitizeCompanyProfile({ ...this.sandboxCompany, ...patch });
      this.notify();
      return { ...this.sandboxCompany };
    }
    this.careerCompany = sanitizeCompanyProfile({ ...this.careerCompany, ...patch });
    this.saveToStorage();
    this.notify();
    return { ...this.careerCompany };
  }

  // ---- Base State & Slots ----

  public getBaseState(): PlayerBaseState {
    if (this.isSandbox()) {
      const fleetIds = ReputationSystem.getInstance().getAcquiredFleet();
      this.sandboxBase = createSandboxBaseState(fleetIds);
      return cloneBaseState(this.sandboxBase);
    }
    return cloneBaseState(this.careerBase);
  }

  public isOwned(): boolean {
    if (this.isSandbox()) return true;
    return this.careerBase.owned && this.careerBase.yardLevel > 0;
  }

  public getYardLevel(): BaseYardLevel {
    if (this.isSandbox()) return 4;
    return this.careerBase.owned ? this.careerBase.yardLevel : 0;
  }

  public getSlotCapacity(): number {
    return getBaseSlotCapacity(this.getYardLevel());
  }

  public getUsedSlotCount(): number {
    const rep = ReputationSystem.getInstance();
    if (this.isSandbox()) {
      return Math.min(this.getSlotCapacity(), rep.getAcquiredFleet().length);
    }
    return rep.getCareerClaimedTruckIds().length;
  }

  public hasFreeSlot(): boolean {
    if (this.isSandbox()) return true;
    if (!this.careerBase.owned) return false;
    return this.getUsedSlotCount() < this.getSlotCapacity() && this.getFreeSlotIndex() !== null;
  }

  public getFreeSlotIndex(): number | null {
    const cap = this.getSlotCapacity();
    if (cap <= 0) return null;
    const state = this.isSandbox() ? this.getBaseState() : this.careerBase;
    const claimedSet = new Set(
      this.isSandbox()
        ? ReputationSystem.getInstance().getAcquiredFleet().map((t) => t.id)
        : ReputationSystem.getInstance().getCareerClaimedTruckIds(),
    );
    const usedIndices = new Set<number>();
    for (const [truckId, idx] of Object.entries(state.assignedSlots)) {
      if (claimedSet.has(truckId) && Number.isInteger(idx) && idx >= 0 && idx < cap) {
        usedIndices.add(idx);
      }
    }
    for (let i = 0; i < cap; i++) {
      if (!usedIndices.has(i)) return i;
    }
    return null;
  }

  public getAssignedSlotIndex(truckId: string): number | null {
    const state = this.getBaseState();
    const cap = getBaseSlotCapacity(state.yardLevel);
    const idx = state.assignedSlots[truckId];
    return typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && idx < cap ? idx : null;
  }

  /**
   * Assigns (or preserves) a deterministic Base parking slot for an owned truck.
   */
  public assignSlotForTruck(truckId: string, preferredSlot?: number): number | null {
    if (this.isSandbox()) {
      const fleet = ReputationSystem.getInstance().getAcquiredFleet();
      const idx = fleet.findIndex((t) => t.id === truckId);
      return idx >= 0 && idx < getBaseSlotCapacity(4) ? idx : 0;
    }
    if (!this.careerBase.owned) return null;
    const cap = getBaseSlotCapacity(this.careerBase.yardLevel);
    const existing = this.careerBase.assignedSlots[truckId];
    if (typeof existing === 'number' && Number.isInteger(existing) && existing >= 0 && existing < cap) {
      return existing;
    }
    const used = new Set(Object.values(this.careerBase.assignedSlots));
    if (
      typeof preferredSlot === 'number' &&
      Number.isInteger(preferredSlot) &&
      preferredSlot >= 0 &&
      preferredSlot < cap &&
      !used.has(preferredSlot)
    ) {
      this.careerBase.assignedSlots[truckId] = preferredSlot;
      this.saveToStorage();
      this.notify();
      return preferredSlot;
    }
    for (let i = 0; i < cap; i++) {
      if (!used.has(i)) {
        this.careerBase.assignedSlots[truckId] = i;
        this.saveToStorage();
        this.notify();
        return i;
      }
    }
    return null;
  }

  public syncSlotsWithFleet(claimedTruckIds: readonly string[], persist: boolean = true): void {
    if (this.isSandbox() || !this.careerBase.owned) return;
    const cap = getBaseSlotCapacity(this.careerBase.yardLevel);
    const claimedSet = new Set(claimedTruckIds);
    const nextAssigned: Record<string, number> = {};
    const used = new Set<number>();
    let changed = false;

    for (const [id, slot] of Object.entries(this.careerBase.assignedSlots)) {
      if (claimedSet.has(id) && Number.isInteger(slot) && slot >= 0 && slot < cap && !used.has(slot)) {
        nextAssigned[id] = slot;
        used.add(slot);
      } else {
        changed = true;
      }
    }

    for (const id of claimedTruckIds) {
      if (id in nextAssigned) continue;
      for (let i = 0; i < cap; i++) {
        if (!used.has(i)) {
          nextAssigned[id] = i;
          used.add(i);
          changed = true;
          break;
        }
      }
    }

    if (changed) {
      this.careerBase.assignedSlots = nextAssigned;
      if (persist) this.saveToStorage();
      this.notify();
    }
  }

  // ---- Gameplay Rules & Discounts ----

  public canAcquireNewTruckInCareer(currentClaimedCount: number): { ok: boolean; reason?: string } {
    if (this.isSandbox()) return { ok: true };
    if (!this.careerBase.owned || this.careerBase.yardLevel === 0) {
      return {
        ok: false,
        reason: `Precisas de comprar o Pátio Base (Nível 1 · ${formatEur(BASE_YARD_TIERS[1].upgradeCostEur)}) antes de adquirir mais camiões.`,
      };
    }
    const cap = getBaseSlotCapacity(this.careerBase.yardLevel);
    if (currentClaimedCount >= cap) {
      const nextLv = getNextYardLevel(this.careerBase.yardLevel);
      return {
        ok: false,
        reason: nextLv
          ? `Pátio Base cheio (${currentClaimedCount}/${cap} vagas). Expande para o ${BASE_YARD_TIERS[nextLv].label} em Empresa & Base.`
          : `Capacidade máxima da Base atingida (${cap}/${cap} vagas).`,
      };
    }
    return { ok: true };
  }

  public canStartMissionsFromMenu(): boolean {
    return this.isSandbox();
  }

  public canStartMissionsFromBase(): boolean {
    if (this.isSandbox()) return true;
    return this.careerBase.owned && this.careerBase.facilities.dispatchOffice;
  }

  public hasWorkshopGarage(): boolean {
    if (this.isSandbox()) return true;
    return this.careerBase.owned && this.careerBase.facilities.workshopGarage;
  }

  public hasFuelPumps(): boolean {
    if (this.isSandbox()) return true;
    return this.careerBase.owned && this.careerBase.facilities.fuelPumps;
  }

  public getRepairDiscountRate(): number {
    if (this.isSandbox()) return 0;
    return this.hasWorkshopGarage() ? BASE_REPAIR_DISCOUNT : 0;
  }

  public getFuelDiscountRate(): number {
    if (this.isSandbox()) return 0;
    return this.hasFuelPumps() ? BASE_FUEL_DISCOUNT : 0;
  }

  // ---- Purchases & Upgrades ----

  public purchaseBaseOrExpandYard(): UpgradeYardResult {
    if (this.isSandbox()) {
      return {
        ok: false,
        spentEur: 0,
        reason: 'Em modo Sandbox a Base já está no Nível 4 (24 vagas) com tudo desbloqueado.',
      };
    }
    const nextLevel = getNextYardLevel(this.careerBase.yardLevel);
    if (!nextLevel) {
      return {
        ok: false,
        spentEur: 0,
        reason: 'O pátio já atingiu o Nível 4 (Mega Parque · 24 vagas).',
      };
    }
    const tier = BASE_YARD_TIERS[nextLevel];
    const rep = ReputationSystem.getInstance();
    if (!rep.spendMoney(tier.upgradeCostEur, 'base')) {
      return {
        ok: false,
        spentEur: 0,
        reason: `Saldo insuficiente: precisa de ${formatEur(tier.upgradeCostEur)} (saldo atual: ${formatEur(rep.getMoney())}).`,
      };
    }

    this.careerBase.owned = true;
    this.careerBase.yardLevel = nextLevel;
    this.syncSlotsWithFleet(rep.getCareerClaimedTruckIds(), false);
    this.saveToStorage();
    this.notify();
    return { ok: true, newLevel: nextLevel, spentEur: tier.upgradeCostEur };
  }

  public purchaseFacility(facilityId: BaseFacilityId): PurchaseFacilityResult {
    if (this.isSandbox()) {
      return {
        ok: false,
        facilityId,
        spentEur: 0,
        reason: 'Em modo Sandbox todas as instalações já estão operacionais.',
      };
    }
    if (!this.careerBase.owned || this.careerBase.yardLevel < 1) {
      return {
        ok: false,
        facilityId,
        spentEur: 0,
        reason: 'Compra primeiro o Pátio Base (Nível 1) antes de construir instalações.',
      };
    }
    if (this.careerBase.facilities[facilityId]) {
      return {
        ok: false,
        facilityId,
        spentEur: 0,
        reason: `${BASE_FACILITY_SPECS[facilityId].name} já está construído.`,
      };
    }
    const spec = BASE_FACILITY_SPECS[facilityId];
    const rep = ReputationSystem.getInstance();
    if (!rep.spendMoney(spec.costEur, 'base')) {
      return {
        ok: false,
        facilityId,
        spentEur: 0,
        reason: `Saldo insuficiente: precisa de ${formatEur(spec.costEur)} (saldo atual: ${formatEur(rep.getMoney())}).`,
      };
    }

    this.careerBase.facilities[facilityId] = true;
    this.saveToStorage();
    this.notify();
    return { ok: true, facilityId, spentEur: spec.costEur };
  }

  // ---- World Geometry & Recovery ----

  public setGateAnchor(anchor: { x: number; y: number; angle: number }): void {
    if (
      Math.abs(anchor.x - this.gateAnchor.x) < 1 &&
      Math.abs(anchor.y - this.gateAnchor.y) < 1 &&
      Math.abs(anchor.angle - this.gateAnchor.angle) < 0.001
    ) {
      return;
    }
    this.gateAnchor = {
      x: Math.round(anchor.x),
      y: Math.round(anchor.y),
      angle: anchor.angle,
    };
  }

  public getGateAnchor(): { x: number; y: number; angle: number } {
    return { ...this.gateAnchor };
  }

  public getWorldGeometry(): PlayerBaseWorldGeometry {
    return resolvePlayerBaseWorldGeometry(
      this.getBaseState(),
      this.getCompanyProfile(),
      this.gateAnchor,
    );
  }

  public getSlotWorldPose(slotIndex: number): BaseSlotPose | null {
    const geom = this.getWorldGeometry();
    const slot = geom.parkingSlots[slotIndex];
    if (!slot) return null;
    return {
      slotIndex: slot.index,
      x: slot.x,
      y: slot.y,
      angle: slot.angle,
      layer: 0,
    };
  }

  public isPointInBaseArea(x: number, y: number, marginPx: number = 36): boolean {
    const geom = this.getWorldGeometry();
    return isPointInsideWorldZone(
      x,
      y,
      {
        x: geom.centerX,
        y: geom.centerY,
        w: geom.w,
        h: geom.h,
        angle: geom.angle,
      },
      marginPx,
    );
  }

  public computeRecoveryQuote(
    truckX: number,
    truckY: number,
  ): { distPx: number; costEur: number } {
    const geom = this.getWorldGeometry();
    const distPx = Math.hypot(truckX - geom.centerX, truckY - geom.centerY);
    const mode = this.isSandbox() ? 'sandbox' : 'career';
    return {
      distPx: Math.round(distPx),
      costEur: computeBaseRecoveryCostEur(distPx, mode),
    };
  }

  public resetCareerState(): void {
    this.careerCompany = { ...DEFAULT_COMPANY_PROFILE };
    this.careerBase = createInitialCareerBaseState();
    SaveManager.removeKey(SAVE_KEYS.companyBase);
    this.notify();
  }

  // ---- Persistence & Legacy Migration ----

  public saveToStorage(): void {
    const payload: PersistedCompanyBasePayload = {
      company: { ...this.careerCompany },
      base: cloneBaseState(this.careerBase),
    };
    SaveManager.writeJson(SAVE_KEYS.companyBase, payload);
  }

  private loadFromStorage(): void {
    const raw = SaveManager.readJson<Partial<PersistedCompanyBasePayload>>(SAVE_KEYS.companyBase);
    if (raw && typeof raw === 'object') {
      this.careerCompany = sanitizeCompanyProfile(raw.company);
      if (raw.base && typeof raw.base === 'object') {
        const b = raw.base;
        const lvNum = Number(b.yardLevel);
        const yardLevel: BaseYardLevel =
          lvNum === 1 || lvNum === 2 || lvNum === 3 || lvNum === 4 ? lvNum : 0;
        const owned = Boolean(b.owned) && yardLevel > 0;
        const assignedSlots: Record<string, number> = {};
        if (b.assignedSlots && typeof b.assignedSlots === 'object') {
          const cap = getBaseSlotCapacity(yardLevel);
          const used = new Set<number>();
          for (const [k, v] of Object.entries(b.assignedSlots)) {
            const idx = Number(v);
            if (typeof k === 'string' && Number.isInteger(idx) && idx >= 0 && idx < cap && !used.has(idx)) {
              assignedSlots[k] = idx;
              used.add(idx);
            }
          }
        }
        this.careerBase = {
          owned,
          yardLevel: owned ? yardLevel : 0,
          facilities: {
            dispatchOffice: owned && Boolean(b.facilities?.dispatchOffice),
            workshopGarage: owned && Boolean(b.facilities?.workshopGarage),
            fuelPumps: owned && Boolean(b.facilities?.fuelPumps),
          },
          assignedSlots,
        };
      }
      return;
    }

    // Legacy migration: if player already acquired > 1 Career truck before Base existed,
    // automatically grant an appropriately sized yard so existing trucks keep working smoothly.
    const rep = ReputationSystem.getInstance();
    if (rep.hasSavedFleetState()) {
      const claimedIds = rep.getCareerClaimedTruckIds();
      if (claimedIds.length > 1) {
        const minLevel = minYardLevelForTruckCount(claimedIds.length);
        this.careerBase = {
          owned: true,
          yardLevel: minLevel,
          facilities: {
            dispatchOffice: false,
            workshopGarage: false,
            fuelPumps: false,
          },
          assignedSlots: {},
        };
        this.syncSlotsWithFleet(claimedIds, false);
        this.saveToStorage();
      }
    }
  }
}
