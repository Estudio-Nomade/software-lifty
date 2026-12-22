import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import {
  type FareTariffSnapshotJson,
  type KmTramoLive,
  fareTariffApplyLog,
  fareTariffs,
  fuelPriceLog,
} from '../db/schema';
import { AppError } from './errors';
import { logger } from './logger';
import { type FareInput, type FareResult, calculatePlatformFee } from './pricing';

export type { FareResult } from './pricing';
export type { FareTariffSnapshotJson, KmTramoLive };

const FUEL_REFERENCE_PRICE = 2100;

const CONSUMPTION = {
  auto: 10,
  moto: 37,
} as const;

type VehicleType = 'auto' | 'moto';

interface RateItem {
  base: number;
  fuelShare: number;
}

interface KmTramo {
  min: number;
  max: number;
  base: number;
  fuelShare: number;
}

interface RateConfig {
  tarifaMinima: RateItem;
  tarifaBase: RateItem;
  porKm: KmTramo[];
  porMinuto: RateItem;
}

interface RecalculatedRates {
  changed: true;
  fuelPriceUsed: number;
  fuelReferenceUsed: number;
  fuelDeltaPct: number;
  tarifaMinima: number;
  tarifaBase: number;
  porKm: Array<{ min: number; max: number | null; tarifa: number }>;
  porMinuto: number;
}

interface UnchangedRates {
  changed: false;
  reason: string;
}

/** Seed / basis constants (= RATE_CONFIG.auto absolutes at reference fuel). */
export const AUTO_SEED_TARIFF: FareTariffSnapshotJson = {
  vehicle_type: 'auto',
  tarifa_minima: 1890,
  tarifa_base: 950,
  por_minuto: 68,
  por_km: [
    { min: 0, max: 6, tarifa: 340 },
    { min: 6, max: 11, tarifa: 390 },
    { min: 11, max: null, tarifa: 440 },
  ],
};

export const DEMO_QUOTE = {
  vehicle_type: 'car' as const,
  distance_km: 10,
  duration_minutes: 15,
  commission_rate: 0,
};

const RATE_CONFIG: Record<VehicleType, RateConfig> = {
  auto: {
    tarifaMinima: { base: 1890, fuelShare: 0.05 },
    tarifaBase: { base: 950, fuelShare: 0.1 },
    porKm: [
      { min: 0, max: 6, base: 340, fuelShare: 0.6 },
      { min: 6, max: 11, base: 390, fuelShare: 0.53 },
      { min: 11, max: Number.POSITIVE_INFINITY, base: 440, fuelShare: 0.47 },
    ],
    porMinuto: { base: 68, fuelShare: 0 },
  },
  moto: {
    tarifaMinima: { base: 1690, fuelShare: 0.03 },
    tarifaBase: { base: 650, fuelShare: 0.05 },
    porKm: [
      { min: 0, max: 6, base: 255, fuelShare: 0.21 },
      { min: 6, max: 11, base: 300, fuelShare: 0.18 },
      { min: 11, max: Number.POSITIVE_INFINITY, base: 330, fuelShare: 0.16 },
    ],
    porMinuto: { base: 50, fuelShare: 0 },
  },
};

const FUEL_PRICE_SANITY_RANGE = { min: 500, max: 6000 };
const EXPECTED_UPDATE_FREQUENCY_DAYS = 7;
const APPLY_JUMP_THRESHOLD = 0.25;

let loggedMissingLiveOnce = false;

function indexValue(baseValue: number, fuelShare: number, currentFuelPrice: number): number {
  const fuelDelta = currentFuelPrice / FUEL_REFERENCE_PRICE - 1;
  return baseValue * (1 + fuelShare * fuelDelta);
}

function roundToStep(value: number, step = 5): number {
  return Math.round(value / step) * step;
}

function seedPorKmFromConfig(config: RateConfig): KmTramoLive[] {
  return config.porKm.map((t) => ({
    min: t.min,
    max: t.max === Number.POSITIVE_INFINITY ? null : t.max,
    tarifa: t.base,
  }));
}

function snapshotFromConfig(vehicleType: VehicleType): FareTariffSnapshotJson {
  const config = RATE_CONFIG[vehicleType];
  return {
    vehicle_type: 'auto',
    tarifa_minima: config.tarifaMinima.base,
    tarifa_base: config.tarifaBase.base,
    por_minuto: config.porMinuto.base,
    por_km: seedPorKmFromConfig(config),
  };
}

function rowToSnapshot(row: {
  vehicle_type: string;
  tarifa_minima: number;
  tarifa_base: number;
  por_minuto: number;
  por_km: KmTramoLive[];
}): FareTariffSnapshotJson {
  return {
    vehicle_type: 'auto',
    tarifa_minima: row.tarifa_minima,
    tarifa_base: row.tarifa_base,
    por_minuto: row.por_minuto,
    por_km: row.por_km,
  };
}

function normalizePorKmForCalc(
  porKm: KmTramoLive[],
): Array<{ min: number; max: number; tarifa: number }> {
  return porKm.map((t) => ({
    min: t.min,
    max: t.max === null || t.max === undefined ? Number.POSITIVE_INFINITY : t.max,
    tarifa: t.tarifa,
  }));
}

export function computeFareFromSnapshot(
  snapshot: Pick<FareTariffSnapshotJson, 'tarifa_minima' | 'tarifa_base' | 'por_minuto' | 'por_km'>,
  input: Pick<FareInput, 'distance_km' | 'duration_minutes' | 'commission_rate'>,
): FareResult {
  if (!Number.isFinite(input.distance_km) || input.distance_km <= 0) {
    throw new AppError('Distance must be positive', 400, 'BAD_REQUEST');
  }
  if (!Number.isFinite(input.duration_minutes) || input.duration_minutes <= 0) {
    throw new AppError('Duration must be positive', 400, 'BAD_REQUEST');
  }

  const commissionRate = input.commission_rate ?? 0.2;
  const porKm = normalizePorKmForCalc(snapshot.por_km);

  let kmCost = 0;
  let remaining = input.distance_km;
  for (const tramo of porKm) {
    const tramoWidth = (tramo.max === Number.POSITIVE_INFINITY ? remaining : tramo.max) - tramo.min;
    const kmEnTramo = Math.max(0, Math.min(remaining, tramoWidth));
    kmCost += kmEnTramo * tramo.tarifa;
    remaining -= kmEnTramo;
    if (remaining <= 0) break;
  }

  const base_fare = snapshot.tarifa_base;
  const distance_fare = Math.round(kmCost * 100) / 100;
  const time_fare = Math.round(input.duration_minutes * snapshot.por_minuto * 100) / 100;
  let total = Math.round(base_fare + distance_fare + time_fare);

  if (total < snapshot.tarifa_minima) {
    total = snapshot.tarifa_minima;
  }

  const platform_fee = calculatePlatformFee(total, commissionRate);
  const driver_earnings = total - platform_fee;

  return { base_fare, distance_fare, time_fare, total, platform_fee, driver_earnings };
}

export function validateFareTariffSnapshot(input: {
  vehicle_type?: string;
  tarifa_minima: number;
  tarifa_base: number;
  por_minuto: number;
  por_km: KmTramoLive[];
}): FareTariffSnapshotJson {
  if (input.vehicle_type !== undefined && input.vehicle_type !== 'auto') {
    throw new AppError('vehicle_type must be auto', 400, 'BAD_REQUEST');
  }

  const scalars = [
    ['tarifa_minima', input.tarifa_minima],
    ['tarifa_base', input.tarifa_base],
    ['por_minuto', input.por_minuto],
  ] as const;

  for (const [name, value] of scalars) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new AppError(`${name} must be a finite number > 0`, 400, 'BAD_REQUEST');
    }
  }

  if (!Array.isArray(input.por_km) || input.por_km.length < 1) {
    throw new AppError('por_km must have at least one tramo', 400, 'BAD_REQUEST');
  }

  for (let i = 0; i < input.por_km.length; i++) {
    const t = input.por_km[i];
    if (typeof t.min !== 'number' || !Number.isFinite(t.min) || t.min < 0) {
      throw new AppError(`por_km[${i}].min must be a finite number >= 0`, 400, 'BAD_REQUEST');
    }
    if (t.max !== null && (typeof t.max !== 'number' || !Number.isFinite(t.max))) {
      throw new AppError(`por_km[${i}].max must be null or a finite number`, 400, 'BAD_REQUEST');
    }
    if (typeof t.tarifa !== 'number' || !Number.isFinite(t.tarifa) || t.tarifa <= 0) {
      throw new AppError(`por_km[${i}].tarifa must be a finite number > 0`, 400, 'BAD_REQUEST');
    }
    if (t.max !== null && t.max <= t.min) {
      throw new AppError(`por_km[${i}].max must be > min`, 400, 'BAD_REQUEST');
    }
    if (i > 0) {
      const prev = input.por_km[i - 1];
      if (t.min < prev.min) {
        throw new AppError('por_km min values must be non-decreasing', 400, 'BAD_REQUEST');
      }
      if (prev.max !== null && t.min < prev.max) {
        throw new AppError('por_km tramos must not overlap', 400, 'BAD_REQUEST');
      }
      if (prev.max !== null && t.min > prev.max) {
        throw new AppError('por_km tramos must be contiguous', 400, 'BAD_REQUEST');
      }
    }
  }

  const last = input.por_km[input.por_km.length - 1];
  if (last.max !== null) {
    throw new AppError('last por_km tramo max must be null (open-ended)', 400, 'BAD_REQUEST');
  }

  return {
    vehicle_type: 'auto',
    tarifa_minima: input.tarifa_minima,
    tarifa_base: input.tarifa_base,
    por_minuto: input.por_minuto,
    por_km: input.por_km,
  };
}

export async function getCurrentFuelPrice(): Promise<number> {
  const [row] = await db
    .select({ price: fuelPriceLog.price })
    .from(fuelPriceLog)
    .orderBy(desc(fuelPriceLog.created_at))
    .limit(1);

  return row?.price ?? FUEL_REFERENCE_PRICE;
}

export async function getFuelPriceStatus() {
  const [last] = await db
    .select()
    .from(fuelPriceLog)
    .orderBy(desc(fuelPriceLog.created_at))
    .limit(1);

  if (!last) {
    return {
      currentPrice: FUEL_REFERENCE_PRICE,
      lastUpdatedAt: null,
      lastUpdatedBy: null,
      daysSinceUpdate: null,
      isStale: true,
    };
  }

  const daysSinceUpdate = (Date.now() - last.created_at.getTime()) / (1000 * 60 * 60 * 24);

  return {
    currentPrice: last.price,
    lastUpdatedAt: last.created_at.toISOString(),
    lastUpdatedBy: last.updated_by,
    daysSinceUpdate: +daysSinceUpdate.toFixed(1),
    isStale: daysSinceUpdate > EXPECTED_UPDATE_FREQUENCY_DAYS,
  };
}

export async function getFuelPriceHistory() {
  return db.select().from(fuelPriceLog).orderBy(desc(fuelPriceLog.created_at)).limit(100);
}

export interface SetFuelPriceMeta {
  updatedBy: string;
  source?: string | null;
  notes?: string | null;
  force?: boolean;
}

export interface SetFuelPriceResult {
  applied: boolean;
  entry?: typeof fuelPriceLog.$inferSelect;
  warning?: string;
  warnings?: string[];
}

export async function setFuelPrice(
  price: number,
  meta: SetFuelPriceMeta,
): Promise<SetFuelPriceResult> {
  const { updatedBy, source = null, notes = null, force = false } = meta;

  if (!updatedBy) {
    throw new AppError(
      'setFuelPrice requiere updatedBy (quién carga el precio)',
      400,
      'BAD_REQUEST',
    );
  }
  if (typeof price !== 'number' || Number.isNaN(price) || price <= 0) {
    throw new AppError('El precio debe ser un número positivo', 400, 'BAD_REQUEST');
  }
  if (price < FUEL_PRICE_SANITY_RANGE.min || price > FUEL_PRICE_SANITY_RANGE.max) {
    throw new AppError(
      `Precio fuera de rango esperado ($${FUEL_PRICE_SANITY_RANGE.min}-$${FUEL_PRICE_SANITY_RANGE.max}). Revisá que no sea un error de tipeo.`,
      400,
      'BAD_REQUEST',
    );
  }

  const currentPrice = await getCurrentFuelPrice();
  const changePct = Math.abs(price / currentPrice - 1);
  const warnings: string[] = [];

  if (changePct > 0.25 && !force) {
    return {
      applied: false,
      warning: `El nuevo precio difiere un ${(changePct * 100).toFixed(1)}% del último cargado ($${currentPrice.toFixed(0)} → $${price}). Si es correcto, reenviá con force: true.`,
    };
  }
  if (changePct > 0.1) {
    warnings.push(
      `Variación importante respecto a la última carga: ${(changePct * 100).toFixed(1)}%`,
    );
  }

  const [entry] = await db
    .insert(fuelPriceLog)
    .values({ price, updated_by: updatedBy, source, notes })
    .returning();

  return { applied: true, entry, warnings: warnings.length > 0 ? warnings : undefined };
}

/**
 * Preview fuel-indexed absolutes from RATE_CONFIG basis.
 * Used only by propose-from-fuel — not by calculateFare / trips.
 */
export async function getEffectiveRates(
  vehicleType: VehicleType,
  currentFuelPrice?: number,
): Promise<RecalculatedRates | UnchangedRates | null> {
  const fuelPrice = currentFuelPrice ?? (await getCurrentFuelPrice());
  const config = RATE_CONFIG[vehicleType];
  if (!config) return null;

  const threshold = 0.05;
  const maxChangePct = 0.15;
  const roundStep = 5;

  const fuelDelta = Math.abs(fuelPrice / FUEL_REFERENCE_PRICE - 1);

  if (fuelDelta < threshold) {
    return {
      changed: false,
      reason: `Variación de nafta (${(fuelDelta * 100).toFixed(1)}%) por debajo del umbral (${threshold * 100}%)`,
    };
  }

  const clamp = (newVal: number, oldVal: number) => {
    const maxUp = oldVal * (1 + maxChangePct);
    const maxDown = oldVal * (1 - maxChangePct);
    return Math.min(Math.max(newVal, maxDown), maxUp);
  };

  const applyAndRound = (item: RateItem) => {
    const raw = indexValue(item.base, item.fuelShare, fuelPrice);
    const clamped = clamp(raw, item.base);
    return roundToStep(clamped, roundStep);
  };

  return {
    changed: true,
    fuelPriceUsed: fuelPrice,
    fuelReferenceUsed: FUEL_REFERENCE_PRICE,
    fuelDeltaPct: +(fuelDelta * 100).toFixed(2),
    tarifaMinima: applyAndRound(config.tarifaMinima),
    tarifaBase: applyAndRound(config.tarifaBase),
    porKm: config.porKm.map((tramo) => ({
      min: tramo.min,
      max: tramo.max === Number.POSITIVE_INFINITY ? null : tramo.max,
      tarifa: applyAndRound(tramo),
    })),
    porMinuto: applyAndRound(config.porMinuto),
  };
}

export async function getLiveFareTariff(
  vehicleType: 'auto' = 'auto',
): Promise<FareTariffSnapshotJson & { updated_at?: string; updated_by?: string | null }> {
  const [row] = await db
    .select()
    .from(fareTariffs)
    .where(and(eq(fareTariffs.vehicle_type, vehicleType), eq(fareTariffs.slot, 'live')))
    .limit(1);

  if (!row) {
    if (!loggedMissingLiveOnce) {
      loggedMissingLiveOnce = true;
      logger.warn('[fare-tariffs] missing live row; falling back to seed constants');
    }
    return { ...AUTO_SEED_TARIFF };
  }

  return {
    ...rowToSnapshot(row),
    updated_at: row.updated_at.toISOString(),
    updated_by: row.updated_by,
  };
}

export async function getDraftFareTariff(
  vehicleType: 'auto' = 'auto',
): Promise<FareTariffSnapshotJson & { updated_at?: string; updated_by?: string | null }> {
  const [row] = await db
    .select()
    .from(fareTariffs)
    .where(and(eq(fareTariffs.vehicle_type, vehicleType), eq(fareTariffs.slot, 'draft')))
    .limit(1);

  if (!row) {
    return { ...AUTO_SEED_TARIFF };
  }

  return {
    ...rowToSnapshot(row),
    updated_at: row.updated_at.toISOString(),
    updated_by: row.updated_by,
  };
}

async function upsertSlot(
  slot: 'live' | 'draft',
  snapshot: FareTariffSnapshotJson,
  updatedBy: string | null,
) {
  const [existing] = await db
    .select({ id: fareTariffs.id })
    .from(fareTariffs)
    .where(and(eq(fareTariffs.vehicle_type, 'auto'), eq(fareTariffs.slot, slot)))
    .limit(1);

  const values = {
    vehicle_type: 'auto' as const,
    slot,
    tarifa_minima: snapshot.tarifa_minima,
    tarifa_base: snapshot.tarifa_base,
    por_minuto: snapshot.por_minuto,
    por_km: snapshot.por_km,
    updated_at: new Date(),
    updated_by: updatedBy,
  };

  if (existing) {
    const [row] = await db
      .update(fareTariffs)
      .set(values)
      .where(eq(fareTariffs.id, existing.id))
      .returning();
    return row;
  }

  const [row] = await db.insert(fareTariffs).values(values).returning();
  return row;
}

export async function saveDraftFareTariff(
  input: {
    tarifa_minima: number;
    tarifa_base: number;
    por_minuto: number;
    por_km: KmTramoLive[];
    vehicle_type?: string;
  },
  updatedBy: string,
) {
  const snapshot = validateFareTariffSnapshot(input);
  const row = await upsertSlot('draft', snapshot, updatedBy);
  return {
    ...rowToSnapshot(row),
    updated_at: row.updated_at.toISOString(),
    updated_by: row.updated_by,
  };
}

export async function proposeDraftFromFuel(
  updatedBy: string,
  opts: { force_basis?: boolean } = {},
) {
  const fuelPrice = await getCurrentFuelPrice();
  const rates = opts.force_basis ? null : await getEffectiveRates('auto', fuelPrice);

  let snapshot: FareTariffSnapshotJson;
  let reason: string | undefined;

  if (opts.force_basis) {
    snapshot = snapshotFromConfig('auto');
    reason = 'force_basis: draft set to RATE_CONFIG bases';
  } else if (!rates || rates.changed === false) {
    snapshot = snapshotFromConfig('auto');
    reason =
      rates && rates.changed === false ? rates.reason : 'No effective rates; draft set to bases';
  } else {
    snapshot = {
      vehicle_type: 'auto',
      tarifa_minima: rates.tarifaMinima,
      tarifa_base: rates.tarifaBase,
      por_minuto: rates.porMinuto,
      por_km: rates.porKm.map((t) => ({
        min: t.min,
        max: t.max,
        tarifa: t.tarifa,
      })),
    };
  }

  const draft = await saveDraftFareTariff(snapshot, updatedBy);
  const live = await getLiveFareTariff('auto');

  return {
    draft,
    live,
    meta: {
      fuel_price: fuelPrice,
      fuel_reference: FUEL_REFERENCE_PRICE,
      reason,
      rates_changed: rates?.changed === true,
      fuel_delta_pct: rates && rates.changed === true ? rates.fuelDeltaPct : undefined,
    },
  };
}

export type ApplyFareTariffResult =
  | {
      applied: false;
      warning: string;
      demo_total_before: number;
      demo_total_after: number;
      delta_pct: number;
    }
  | {
      applied: true;
      live: FareTariffSnapshotJson & { updated_at?: string; updated_by?: string | null };
      log_entry_id: string;
      demo_total_before: number;
      demo_total_after: number;
      delta_pct: number;
    };

export async function applyDraftFareTariff(
  appliedBy: string,
  opts: { force?: boolean; notes?: string | null } = {},
): Promise<ApplyFareTariffResult> {
  const force = opts.force ?? false;
  const notes = opts.notes ?? null;

  const liveBefore = await getLiveFareTariff('auto');
  const draft = await getDraftFareTariff('auto');

  const beforeSnap: FareTariffSnapshotJson = {
    vehicle_type: 'auto',
    tarifa_minima: liveBefore.tarifa_minima,
    tarifa_base: liveBefore.tarifa_base,
    por_minuto: liveBefore.por_minuto,
    por_km: liveBefore.por_km,
  };
  const afterSnap: FareTariffSnapshotJson = {
    vehicle_type: 'auto',
    tarifa_minima: draft.tarifa_minima,
    tarifa_base: draft.tarifa_base,
    por_minuto: draft.por_minuto,
    por_km: draft.por_km,
  };

  const demoBefore = computeFareFromSnapshot(beforeSnap, DEMO_QUOTE);
  const demoAfter = computeFareFromSnapshot(afterSnap, DEMO_QUOTE);
  const delta_pct =
    demoBefore.total === 0
      ? demoAfter.total === 0
        ? 0
        : 1
      : Math.abs(demoAfter.total / demoBefore.total - 1);

  if (delta_pct > APPLY_JUMP_THRESHOLD && !force) {
    return {
      applied: false,
      warning: `La cotización demo (10 km / 15 min) cambia un ${(delta_pct * 100).toFixed(1)}% ($${demoBefore.total} → $${demoAfter.total}). Reenviá con force: true si es correcto.`,
      demo_total_before: demoBefore.total,
      demo_total_after: demoAfter.total,
      delta_pct,
    };
  }

  const liveRow = await upsertSlot('live', afterSnap, appliedBy);
  const fuelPrice = await getCurrentFuelPrice();

  const [logEntry] = await db
    .insert(fareTariffApplyLog)
    .values({
      vehicle_type: 'auto',
      applied_by: appliedBy,
      before_snapshot: beforeSnap,
      after_snapshot: afterSnap,
      fuel_price_at_apply: fuelPrice,
      force,
      demo_total_before: demoBefore.total,
      demo_total_after: demoAfter.total,
      delta_pct,
      notes,
    })
    .returning();

  return {
    applied: true,
    live: {
      ...rowToSnapshot(liveRow),
      updated_at: liveRow.updated_at.toISOString(),
      updated_by: liveRow.updated_by,
    },
    log_entry_id: logEntry.id,
    demo_total_before: demoBefore.total,
    demo_total_after: demoAfter.total,
    delta_pct,
  };
}

export async function getFareTariffApplyHistory(limit = 50) {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  return db
    .select()
    .from(fareTariffApplyLog)
    .orderBy(desc(fareTariffApplyLog.applied_at))
    .limit(safeLimit);
}

export async function previewFareFromSource(input: {
  distance_km: number;
  duration_minutes: number;
  source: 'live' | 'draft';
  commission_rate?: number;
}) {
  const snap =
    input.source === 'draft' ? await getDraftFareTariff('auto') : await getLiveFareTariff('auto');
  const fare = computeFareFromSnapshot(snap, {
    distance_km: input.distance_km,
    duration_minutes: input.duration_minutes,
    commission_rate: input.commission_rate ?? 0,
  });
  return { source: input.source, snapshot: snap, fare };
}

function mapToVehicleType(inputType: string): VehicleType {
  if (inputType === 'car' || inputType === 'auto') return 'auto';
  if (inputType === 'motorcycle' || inputType === 'moto') return 'moto';
  throw new AppError('Invalid vehicle type', 400, 'BAD_REQUEST');
}

export async function calculateFare(input: FareInput): Promise<FareResult> {
  const vehicleType = mapToVehicleType(input.vehicle_type);

  if (!Number.isFinite(input.distance_km) || input.distance_km <= 0) {
    throw new AppError('Distance must be positive', 400, 'BAD_REQUEST');
  }
  if (!Number.isFinite(input.duration_minutes) || input.duration_minutes <= 0) {
    throw new AppError('Duration must be positive', 400, 'BAD_REQUEST');
  }

  if (vehicleType === 'moto') {
    const config = RATE_CONFIG.moto;
    return computeFareFromSnapshot(
      {
        tarifa_minima: config.tarifaMinima.base,
        tarifa_base: config.tarifaBase.base,
        por_minuto: config.porMinuto.base,
        por_km: seedPorKmFromConfig(config),
      },
      input,
    );
  }

  const live = await getLiveFareTariff('auto');
  return computeFareFromSnapshot(live, input);
}

// Keep consumption exported for any residual callers / docs.
export { CONSUMPTION, FUEL_REFERENCE_PRICE, RATE_CONFIG };
