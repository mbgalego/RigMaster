import type Phaser from 'phaser';
import type { Truck } from '../entities/Truck';
import type { Trailer } from '../entities/Trailer';
import type { World } from '../world/World';
import type { WeatherModifier } from './GarageSystem';
import type { TimeOfDaySnapshot } from './TimeOfDaySystem';
import type { LocalWeatherSample } from './WeatherSystem';
import type { TrafficSystem } from './TrafficSystem';
import type { ParkedTruckManager } from './ParkedTruckManager';
import { TRUCK_CATALOG } from './TruckCatalog';
import {
  getEffectiveHeadlightStates,
  getEffectiveRearLightStates,
  getTruckEffectiveRearLightStates,
} from './DamageSystem';
import type {
  CircleOccluderSpec,
  DynamicOccluderSpec,
  HeadlightEmitterSpec,
  LightOcclusionSystem,
} from '../world/LightOcclusionSystem';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface WeatherAmbientResult extends RgbColor {
  ambientHex: number;
  flashBoost: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Pure helper: applies weather overcast / rain / storm / fog attenuation and
 * lightning flash boost over the base time-of-day ambient RGB color.
 */
export function computeWeatherAmbientRgb(
  baseRgb: RgbColor,
  localWeather: Pick<LocalWeatherSample, 'rainIntensity' | 'stormIntensity' | 'fogDensity' | 'cloudCover'>,
  lightningFlashAlpha: number,
): WeatherAmbientResult {
  let { r, g, b } = baseRgb;
  const rainF = localWeather.rainIntensity;
  const stormF = localWeather.stormIntensity;
  const fogF = localWeather.fogDensity;
  const overcastF = Math.max(0, localWeather.cloudCover - 0.35) / 0.65;

  if (rainF > 0.02 || stormF > 0.02 || fogF > 0.02 || overcastF > 0.05) {
    const rMul = 1 - rainF * 0.20 - stormF * 0.16 - fogF * 0.10 - overcastF * 0.06;
    const gMul = 1 - rainF * 0.15 - stormF * 0.13 - fogF * 0.08 - overcastF * 0.05;
    const bMul = 1 - rainF * 0.05 - stormF * 0.06 - fogF * 0.05 - overcastF * 0.02;
    r = Math.round(r * Math.max(0.56, rMul));
    g = Math.round(g * Math.max(0.62, gMul));
    b = Math.round(b * Math.max(0.74, bMul));
  }

  const flashBoost = clamp(lightningFlashAlpha * 1.45, 0, 0.92);
  if (flashBoost > 0.01) {
    r = Math.round(lerp(r, 224, flashBoost));
    g = Math.round(lerp(g, 238, flashBoost));
    b = Math.round(lerp(b, 255, flashBoost));
  }

  return {
    r,
    g,
    b,
    ambientHex: (r << 16) | (g << 8) | b,
    flashBoost,
  };
}

/**
 * Pure helper: automatic ambient-light & adverse-weather headlight sensor with
 * hysteresis so headlights never flicker during twilight transitions.
 */
export function evaluateAutoHeadlights(
  currentlyActive: boolean,
  ambientRgb: RgbColor,
  lampFactor: number,
  localWeather: Pick<LocalWeatherSample, 'rainIntensity' | 'stormIntensity' | 'fogDensity'>,
  forcedWeather: WeatherModifier,
): boolean {
  const ambientLum = (ambientRgb.r * 0.299 + ambientRgb.g * 0.587 + ambientRgb.b * 0.114) / 255;
  const rainF = localWeather.rainIntensity;
  const stormF = localWeather.stormIntensity;
  const fogF = localWeather.fogDensity;

  return currentlyActive
    ? !(ambientLum > 0.84 && lampFactor < 0.14 && rainF < 0.18 && stormF < 0.12 && fogF < 0.20 && forcedWeather === 'clear')
    : (ambientLum < 0.76 || lampFactor >= 0.24 || rainF >= 0.30 || stormF >= 0.18 || fogF >= 0.34 || forcedWeather !== 'clear');
}

/**
 * Pure helper: determines whether the Phaser WebGL Light2D pipeline should be active
 * (bypassed during bright clear daylight to save full-screen shader fill-rate).
 */
export function shouldEnableWebGLLighting(
  snap: Pick<TimeOfDaySnapshot, 'lampFactor' | 'ambientRgb'>,
  localWeather: Pick<LocalWeatherSample, 'rainIntensity' | 'stormIntensity' | 'fogDensity'>,
  flashBoost: number,
  forcedWeather: WeatherModifier,
): boolean {
  return (
    snap.lampFactor >= 0.05 ||
    snap.ambientRgb.r < 244 ||
    snap.ambientRgb.g < 240 ||
    snap.ambientRgb.b < 230 ||
    localWeather.rainIntensity >= 0.22 ||
    localWeather.stormIntensity >= 0.14 ||
    localWeather.fogDensity >= 0.28 ||
    flashBoost > 0.01 ||
    forcedWeather !== 'clear'
  );
}

/** Pure helper: darkens base ocean color (`#0a2338`) by ambient RGB factor. */
export function computeOceanBackgroundHex(r: number, g: number, b: number): number {
  const bgR = Math.round((0x0a * r) / 255);
  const bgG = Math.round((0x23 * g) / 255);
  const bgB = Math.round((0x38 * b) / 255);
  return (bgR << 16) | (bgG << 8) | bgB;
}

export interface LightingUpdateContext {
  snap: TimeOfDaySnapshot;
  cam: Phaser.Cameras.Scene2D.Camera;
  isEditorMode: boolean;
  truck: Truck | null;
  trailer: Trailer | null;
  pupTrailer: Trailer | null;
  world: World | null;
  localWeather: LocalWeatherSample;
  forcedWeather: WeatherModifier;
  lightningFlashAlpha: number;
  nowMs: number;
  lightOcclusionSystem: LightOcclusionSystem | null;
  trafficSystem: TrafficSystem | null;
  parkedTruckManager: ParkedTruckManager | null;
  looseTrailers: readonly Trailer[];
  onLightingActiveChanged: (enabled: boolean) => void;
}

/**
 * Dedicated controller for Phaser 4 WebGL dynamic vehicle lighting (headlight cones,
 * rear brake/reverse lights, weather-modulated ambient color, automatic headlight sensor,
 * and 2D raycast headlight shadow feeding) extracted from `MainScene`.
 */
export class LightingController {
  private scene: Phaser.Scene;
  private webglLightingActive: boolean = false;
  private autoLightsActive: boolean = false;
  private lastSyncedTruck: Truck | null = null;

  private headlightLeft: Phaser.GameObjects.Light | null = null;
  private headlightRight: Phaser.GameObjects.Light | null = null;
  private brakeLight: Phaser.GameObjects.Light | null = null;
  private reverseLight: Phaser.GameObjects.Light | null = null;

  // Reusable per-frame buffers for 2D headlight occlusion (avoids per-frame array allocations)
  private cachedRayEmitters: HeadlightEmitterSpec[] = [];
  private cachedDynamicOccluders: DynamicOccluderSpec[] = [];
  private cachedCircleOccluders: CircleOccluderSpec[] = [];
  private cachedAiOccluders: Array<{ id: string; x: number; y: number; w: number; h: number; angle: number }> = [];
  private cachedTreeTrunks: Array<{ id: string; x: number; y: number; r: number }> = [];
  private cachedRockOccluders: Array<{ id: string; x: number; y: number; r: number }> = [];

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
  }

  public initLightPool(): void {
    this.scene.lights.enable();
    this.scene.lights.setAmbientColor(0xffffff);
    this.headlightLeft = this.scene.lights.addConeLight(0, 0, 360, 0xfff3d1, 0, 0, 0.44, 0.90, 120).setVisible(false);
    this.headlightRight = this.scene.lights.addConeLight(0, 0, 360, 0xfff3d1, 0, 0, 0.44, 0.90, 120).setVisible(false);
    this.brakeLight = this.scene.lights.addLight(0, 0, 155, 0xff1e4d, 0, 55).setVisible(false);
    this.reverseLight = this.scene.lights.addLight(0, 0, 185, 0xf8fafc, 0, 62).setVisible(false);
    this.scene.lights.disable();
  }

  public isActive(): boolean {
    return this.webglLightingActive;
  }

  private setActive(enabled: boolean, onChanged: (enabled: boolean) => void): void {
    if (this.webglLightingActive === enabled) return;
    this.webglLightingActive = enabled;
    if (enabled) {
      this.scene.lights.enable();
    } else {
      this.scene.lights.disable();
    }
    onChanged(enabled);
  }

  public update(ctx: LightingUpdateContext): void {
    const {
      snap,
      cam,
      isEditorMode,
      truck,
      trailer,
      pupTrailer,
      world,
      localWeather,
      forcedWeather,
      lightningFlashAlpha,
      nowMs,
      lightOcclusionSystem,
      trafficSystem,
      parkedTruckManager,
      looseTrailers,
      onLightingActiveChanged,
    } = ctx;

    if (isEditorMode || !truck) {
      lightOcclusionSystem?.hideAll();
      this.setActive(false, onLightingActiveChanged);
      this.scene.lights.setAmbientColor(0xffffff);
      world?.objects?.setAmbientTint(0xffffff);
      world?.terrain?.setAmbientTint(0xffffff);
      cam.setBackgroundColor(0x0a2338);
      this.headlightLeft?.setVisible(false);
      this.headlightRight?.setVisible(false);
      this.brakeLight?.setVisible(false);
      this.reverseLight?.setVisible(false);
      return;
    }

    const { r, g, b, ambientHex, flashBoost } = computeWeatherAmbientRgb(
      snap.ambientRgb,
      localWeather,
      lightningFlashAlpha,
    );

    // Automatic ambient-light & adverse-weather headlight sensor (runs on truck spawn/swap & sensor edge changes)
    const isNewTruck = this.lastSyncedTruck !== truck;
    this.lastSyncedTruck = truck;
    const prevWantAutoOn = this.autoLightsActive;
    const wantAutoOn = evaluateAutoHeadlights(
      this.autoLightsActive,
      { r, g, b },
      snap.lampFactor,
      localWeather,
      forcedWeather,
    );
    this.autoLightsActive = wantAutoOn;
    if (truck.autoHeadlights && (isNewTruck || wantAutoOn !== prevWantAutoOn)) {
      truck.applyAutoHeadlights(wantAutoOn);
    }

    // Only pay the WebGL lighting shader cost when dusk, night, dawn, or real rain/storm/fog dims the scene
    const needsWebGLLighting = shouldEnableWebGLLighting(snap, localWeather, flashBoost, forcedWeather);
    this.setActive(needsWebGLLighting, onLightingActiveChanged);
    if (!needsWebGLLighting) {
      this.scene.lights.setAmbientColor(0xffffff);
      world?.objects?.setAmbientTint(0xffffff);
      world?.terrain?.setAmbientTint(0xffffff);
      cam.setBackgroundColor(0x0a2338);
      this.headlightLeft?.setVisible(false);
      this.headlightRight?.setVisible(false);
      this.brakeLight?.setVisible(false);
      this.reverseLight?.setVisible(false);
      lightOcclusionSystem?.hideAll();
      return;
    }

    this.scene.lights.setAmbientColor(ambientHex);
    world?.objects?.setAmbientTint(ambientHex);
    world?.terrain?.setAmbientTint(ambientHex);
    cam.setBackgroundColor(computeOceanBackgroundHex(r, g, b));

    const lampFactor = snap.lampFactor;
    const a = truck.body.angle;
    const fwdX = Math.sin(a);
    const fwdY = -Math.cos(a);
    const rightX = Math.cos(a);
    const rightY = Math.sin(a);
    const hw = truck.width / 2;
    const hl = truck.length / 2;

    // 1. Truck Headlights (100% Phaser 4 ConeLight shader + smooth MULTIPLY 2D raycast shadows)
    const mode = truck.headlightMode;
    const shadowsActive = (lightOcclusionSystem?.getMode() ?? 'off') !== 'off' && !isEditorMode;
    if (mode === 'off') {
      this.headlightLeft?.setVisible(false).setIntensity(0);
      this.headlightRight?.setVisible(false).setIntensity(0);
      if (world) {
        lightOcclusionSystem?.updateHeadlights(
          world.objects,
          [],
          [],
          [],
          { r, g, b },
          isEditorMode,
          truck.layer,
        );
      }
    } else {
      const isHigh = mode === 'high';
      const radius = isHigh ? 720 : 420;
      const color = isHigh ? 0xeef6ff : 0xfff3d1;
      const intensity = isHigh ? (0.50 + lampFactor * 3.10) : (0.35 + lampFactor * 2.35);
      const inner = isHigh ? 0.26 : 0.34;
      const outer = isHigh ? 0.66 : 0.82;
      const aimSpread = isHigh ? 0.06 : 0.07;
      const z = isHigh ? 180 : 110;
      const heading = a - Math.PI / 2;

      const frontOffset = hl - 4;
      const latOffset = hw - 8;
      const lx = truck.body.position.x + fwdX * frontOffset - rightX * latOffset;
      const ly = truck.body.position.y + fwdY * frontOffset - rightY * latOffset;
      const rx = truck.body.position.x + fwdX * frontOffset + rightX * latOffset;
      const ry = truck.body.position.y + fwdY * frontOffset + rightY * latOffset;

      const { left: leftOut, right: rightOut } = getEffectiveHeadlightStates(truck.damage, nowMs);
      const rayEmitters = this.cachedRayEmitters;
      rayEmitters.length = 0;

      if (this.headlightLeft) {
        if (!leftOut.active) {
          this.headlightLeft.setVisible(false).setIntensity(0);
        } else {
          const leftRadius = radius * (0.62 + 0.38 * leftOut.factor);
          const leftIntensity = intensity * leftOut.factor;
          this.headlightLeft
            .setVisible(true)
            .setPosition(lx, ly)
            .setRadius(leftRadius)
            .setColor(color)
            .setIntensity(leftIntensity)
            .setZ(z)
            .setCone(heading - aimSpread, inner, outer);
          rayEmitters.push({
            x: lx,
            y: ly,
            heading: heading - aimSpread,
            innerHalfAngle: inner * 0.5,
            halfAngle: outer * 0.5,
            radius: leftRadius,
            z,
            color,
            shaderIntensity: leftIntensity,
            intensity: leftOut.factor,
            isHighBeam: isHigh,
          });
        }
      }
      if (this.headlightRight) {
        if (!rightOut.active) {
          this.headlightRight.setVisible(false).setIntensity(0);
        } else {
          const rightRadius = radius * (0.62 + 0.38 * rightOut.factor);
          const rightIntensity = intensity * rightOut.factor;
          this.headlightRight
            .setVisible(true)
            .setPosition(rx, ry)
            .setRadius(rightRadius)
            .setColor(color)
            .setIntensity(rightIntensity)
            .setZ(z)
            .setCone(heading + aimSpread, inner, outer);
          rayEmitters.push({
            x: rx,
            y: ry,
            heading: heading + aimSpread,
            innerHalfAngle: inner * 0.5,
            halfAngle: outer * 0.5,
            radius: rightRadius,
            z,
            color,
            shaderIntensity: rightIntensity,
            intensity: rightOut.factor,
            isHighBeam: isHigh,
          });
        }
      }

      if (shadowsActive && lightOcclusionSystem && world) {
        const dynamicOccluders = this.cachedDynamicOccluders;
        const circleOccluders = this.cachedCircleOccluders;
        dynamicOccluders.length = 0;
        circleOccluders.length = 0;
        const tx = truck.body.position.x;
        const ty = truck.body.position.y;
        const maxDynDist = radius + 240;
        const maxDynDistSq = maxDynDist * maxDynDist;

        // 1) Active AI traffic vehicles on same layer
        if (trafficSystem) {
          const aiVehicles = trafficSystem.getVehicleOccluders(
            truck.layer,
            tx,
            ty,
            maxDynDist,
            this.cachedAiOccluders,
          );
          for (let i = 0; i < aiVehicles.length; i++) {
            const v = aiVehicles[i];
            dynamicOccluders.push({
              id: v.id,
              x: v.x,
              y: v.y,
              w: v.w,
              h: v.h,
              angle: v.angle,
              category: 'vehicle',
            });
          }
        }

        // 2) Loose trailers on same layer
        for (let i = 0; i < looseTrailers.length; i++) {
          const tr = looseTrailers[i];
          if (tr.layer !== truck.layer) continue;
          const dx = tr.body.position.x - tx;
          const dy = tr.body.position.y - ty;
          if (dx * dx + dy * dy > maxDynDistSq) continue;
          dynamicOccluders.push({
            id: `dyn_tr_${i}`,
            x: tr.body.position.x,
            y: tr.body.position.y,
            w: tr.width,
            h: tr.length,
            angle: tr.body.angle,
            category: 'vehicle',
          });
        }

        // 3) Parked fleet trucks & procedural forest tree trunks (ground layer)
        if (truck.layer === 0) {
          if (parkedTruckManager) {
            const parked = parkedTruckManager.getAll();
            for (let i = 0; i < parked.length; i++) {
              const p = parked[i];
              const dx = p.body.position.x - tx;
              const dy = p.body.position.y - ty;
              if (dx * dx + dy * dy > maxDynDistSq) continue;
              const spec = TRUCK_CATALOG[p.fleet.type];
              dynamicOccluders.push({
                id: `dyn_pt_${p.fleet.id}`,
                x: p.body.position.x,
                y: p.body.position.y,
                w: spec?.width ?? 36,
                h: spec?.length ?? 80,
                angle: p.body.angle,
                category: 'vehicle',
              });
            }
          }

          const trunks = world.terrain.getTreeTrunksInAABB(
            tx - maxDynDist,
            ty - maxDynDist,
            tx + maxDynDist,
            ty + maxDynDist,
            {
              originX: tx,
              originY: ty,
              heading,
              halfAngle: outer * 0.5 + aimSpread,
              maxCount: 48,
              out: this.cachedTreeTrunks,
            },
          );
          for (let i = 0; i < trunks.length; i++) {
            const t = trunks[i];
            circleOccluders.push({
              id: t.id,
              x: t.x,
              y: t.y,
              r: Math.max(7, t.r * 1.15),
              category: 'tree',
            });
          }

          const rocks = world.terrain.getRockCollidersInAABB(
            tx - maxDynDist,
            ty - maxDynDist,
            tx + maxDynDist,
            ty + maxDynDist,
            { maxCount: 48, out: this.cachedRockOccluders },
          );
          for (let i = 0; i < rocks.length; i++) {
            const c = rocks[i];
            circleOccluders.push({
              id: c.id,
              x: c.x,
              y: c.y,
              r: Math.max(6, c.r * 1.10),
              category: 'prop',
            });
          }
        }

        lightOcclusionSystem.updateHeadlights(
          world.objects,
          rayEmitters,
          dynamicOccluders,
          circleOccluders,
          { r, g, b },
          isEditorMode,
          truck.layer,
        );
      } else if (world) {
        lightOcclusionSystem?.updateHeadlights(
          world.objects,
          [],
          [],
          [],
          { r, g, b },
          isEditorMode,
          truck.layer,
        );
      }
    }

    // 2. Rear Brake / Tail Light & Reverse Light on rearmost coupled unit
    const rearEntity = pupTrailer || trailer || truck;
    const ra = rearEntity.body.angle;
    const rearLen = rearEntity.length;
    const rearHw = rearEntity.width / 2;
    const tailX = rearEntity.body.position.x - Math.sin(ra) * (rearLen / 2 - 2);
    const tailY = rearEntity.body.position.y + Math.cos(ra) * (rearLen / 2 - 2);
    const rRightX = Math.cos(ra);
    const rRightY = Math.sin(ra);

    const rearOut =
      rearEntity === truck
        ? getTruckEffectiveRearLightStates(truck.damage, nowMs)
        : getEffectiveRearLightStates(rearEntity.rearLights, nowMs);

    const bLeftF = rearOut.brakeLeft.active ? rearOut.brakeLeft.factor : 0;
    const bRightF = rearOut.brakeRight.active ? rearOut.brakeRight.factor : 0;
    const brakeFactor = (bLeftF + bRightF) * 0.5;
    const brakeLatOffset =
      bLeftF > 0 && bRightF === 0 ? -(rearHw - 8) : bRightF > 0 && bLeftF === 0 ? rearHw - 8 : 0;

    if (this.brakeLight) {
      if (brakeFactor <= 0) {
        this.brakeLight.setVisible(false).setIntensity(0);
      } else if (truck.isBraking) {
        this.brakeLight
          .setVisible(true)
          .setPosition(tailX + rRightX * brakeLatOffset, tailY + rRightY * brakeLatOffset)
          .setRadius(155 * (0.58 + 0.42 * brakeFactor))
          .setColor(0xff1e4d)
          .setIntensity((0.55 + lampFactor * 1.15) * brakeFactor)
          .setZ(55);
      } else if (mode !== 'off' && lampFactor > 0.1) {
        this.brakeLight
          .setVisible(true)
          .setPosition(tailX + rRightX * brakeLatOffset, tailY + rRightY * brakeLatOffset)
          .setRadius(95 * (0.58 + 0.42 * brakeFactor))
          .setColor(0xdc2626)
          .setIntensity(lampFactor * 0.65 * brakeFactor)
          .setZ(45);
      } else {
        this.brakeLight.setVisible(false).setIntensity(0);
      }
    }

    const rLeftF = rearOut.reverseLeft.active ? rearOut.reverseLeft.factor : 0;
    const rRightF = rearOut.reverseRight.active ? rearOut.reverseRight.factor : 0;
    const revFactor = (rLeftF + rRightF) * 0.5;
    const revLatOffset =
      rLeftF > 0 && rRightF === 0 ? -(rearHw - 16) : rRightF > 0 && rLeftF === 0 ? rearHw - 16 : 0;

    if (this.reverseLight) {
      if (truck.isReversing && revFactor > 0) {
        this.reverseLight
          .setVisible(true)
          .setPosition(tailX + rRightX * revLatOffset, tailY + rRightY * revLatOffset)
          .setRadius(185 * (0.58 + 0.42 * revFactor))
          .setColor(0xf8fafc)
          .setIntensity((0.75 + lampFactor * 1.60) * revFactor)
          .setZ(62);
      } else {
        this.reverseLight.setVisible(false).setIntensity(0);
      }
    }
  }

  public destroy(): void {
    this.headlightLeft = null;
    this.headlightRight = null;
    this.brakeLight = null;
    this.reverseLight = null;
    this.webglLightingActive = false;
    this.lastSyncedTruck = null;
    this.cachedRayEmitters.length = 0;
    this.cachedDynamicOccluders.length = 0;
    this.cachedCircleOccluders.length = 0;
    this.cachedAiOccluders.length = 0;
    this.cachedTreeTrunks.length = 0;
    this.cachedRockOccluders.length = 0;
  }
}
