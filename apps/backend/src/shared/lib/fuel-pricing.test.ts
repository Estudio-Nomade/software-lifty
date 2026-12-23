process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://lifty:lifty@localhost:5433/lifty_test';

import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import { getDb, resetDb } from '../db/client';
import { fareTariffApplyLog, fareTariffs, fuelPriceLog } from '../db/schema';
import {
  AUTO_SEED_TARIFF,
  applyDraftFareTariff,
  calculateFare,
  proposeDraftFromFuel,
  saveDraftFareTariff,
} from './fuel-pricing';

async function setFuelPrice(price: number) {
  await getDb().insert(fuelPriceLog).values({ price, updated_by: 'test' });
}

async function ensureSeedTariffs() {
  for (const slot of ['live', 'draft'] as const) {
    const [existing] = await getDb()
      .select({ id: fareTariffs.id })
      .from(fareTariffs)
      .where(and(eq(fareTariffs.vehicle_type, 'auto'), eq(fareTariffs.slot, slot)))
      .limit(1);

    if (existing) {
      await getDb()
        .update(fareTariffs)
        .set({
          tarifa_minima: AUTO_SEED_TARIFF.tarifa_minima,
          tarifa_base: AUTO_SEED_TARIFF.tarifa_base,
          por_minuto: AUTO_SEED_TARIFF.por_minuto,
          por_km: AUTO_SEED_TARIFF.por_km,
          updated_by: 'test-seed',
          updated_at: new Date(),
        })
        .where(eq(fareTariffs.id, existing.id));
    } else {
      await getDb().insert(fareTariffs).values({
        vehicle_type: 'auto',
        slot,
        tarifa_minima: AUTO_SEED_TARIFF.tarifa_minima,
        tarifa_base: AUTO_SEED_TARIFF.tarifa_base,
        por_minuto: AUTO_SEED_TARIFF.por_minuto,
        por_km: AUTO_SEED_TARIFF.por_km,
        updated_by: 'test-seed',
      });
    }
  }
}

beforeEach(async () => {
  await getDb().delete(fareTariffApplyLog);
  await getDb().delete(fareTariffs);
  await getDb().delete(fuelPriceLog);
  await ensureSeedTariffs();
});

afterAll(() => {
  resetDb();
});

describe('calculateFare (fuel-pricing) — live snapshot', () => {
  test('seed live + fuel 2100 → demo 10km/15min = 5570', async () => {
    await setFuelPrice(2100);

    const fare = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });

    expect(fare.distance_fare).toBe(3600);
    expect(fare.total).toBe(5570);
  });

  test('solo setFuelPrice(3000) sin apply → mismo total 5570', async () => {
    await setFuelPrice(2100);
    const base = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });

    await getDb().delete(fuelPriceLog);
    await setFuelPrice(3000);

    const afterFuel = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });

    expect(base.total).toBe(5570);
    expect(afterFuel.total).toBe(5570);
  });

  test('draft put no cambia calculateFare (live estable)', async () => {
    await setFuelPrice(2100);

    await saveDraftFareTariff(
      {
        tarifa_minima: 5000,
        tarifa_base: 2000,
        por_minuto: 100,
        por_km: [
          { min: 0, max: 6, tarifa: 500 },
          { min: 6, max: 11, tarifa: 600 },
          { min: 11, max: null, tarifa: 700 },
        ],
      },
      'admin-test',
    );

    const fare = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });

    expect(fare.total).toBe(5570);
  });

  test('apply sin force con Δ>25% → applied false; live intacto', async () => {
    await setFuelPrice(2100);

    await saveDraftFareTariff(
      {
        tarifa_minima: 5000,
        tarifa_base: 2000,
        por_minuto: 200,
        por_km: [
          { min: 0, max: 6, tarifa: 800 },
          { min: 6, max: 11, tarifa: 900 },
          { min: 11, max: null, tarifa: 1000 },
        ],
      },
      'admin-test',
    );

    const result = await applyDraftFareTariff('admin-test', { force: false });
    expect(result.applied).toBe(false);
    if (result.applied === false) {
      expect(result.delta_pct).toBeGreaterThan(0.25);
      expect(result.demo_total_before).toBe(5570);
    }

    const fare = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });
    expect(fare.total).toBe(5570);
  });

  test('put draft inflated + apply force → live nuevo; log row exists', async () => {
    await setFuelPrice(2100);

    await saveDraftFareTariff(
      {
        tarifa_minima: 5000,
        tarifa_base: 2000,
        por_minuto: 200,
        por_km: [
          { min: 0, max: 6, tarifa: 800 },
          { min: 6, max: 11, tarifa: 900 },
          { min: 11, max: null, tarifa: 1000 },
        ],
      },
      'admin-test',
    );

    const result = await applyDraftFareTariff('admin-test', {
      force: true,
      notes: 'test inflate',
    });
    expect(result.applied).toBe(true);
    if (result.applied === true) {
      expect(result.log_entry_id).toBeTruthy();
      expect(result.demo_total_after).toBeGreaterThan(result.demo_total_before);
    }

    const fare = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });
    expect(fare.total).toBeGreaterThan(5570);

    const logs = await getDb().select().from(fareTariffApplyLog);
    expect(logs.length).toBe(1);
    expect(logs[0].applied_by).toBe('admin-test');
    expect(logs[0].force).toBe(true);
  });

  test('apply Δ chica sin force → applied true', async () => {
    await setFuelPrice(2100);

    await saveDraftFareTariff(
      {
        tarifa_minima: 1890,
        tarifa_base: 960,
        por_minuto: 68,
        por_km: [
          { min: 0, max: 6, tarifa: 340 },
          { min: 6, max: 11, tarifa: 390 },
          { min: 11, max: null, tarifa: 440 },
        ],
      },
      'admin-test',
    );

    const result = await applyDraftFareTariff('admin-test', { force: false });
    expect(result.applied).toBe(true);
    if (result.applied === true) {
      expect(result.delta_pct).toBeLessThanOrEqual(0.25);
      expect(result.demo_total_after).toBe(5580);
    }
  });

  test('propose-from-fuel cambia draft; live no', async () => {
    await setFuelPrice(3000);

    const beforeLive = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });
    expect(beforeLive.total).toBe(5570);

    const proposed = await proposeDraftFromFuel('admin-test');
    expect(proposed.draft).toBeTruthy();
    expect(proposed.meta.fuel_price).toBe(3000);

    const afterPropose = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });
    expect(afterPropose.total).toBe(5570);

    const [draftRow] = await getDb()
      .select()
      .from(fareTariffs)
      .where(and(eq(fareTariffs.vehicle_type, 'auto'), eq(fareTariffs.slot, 'draft')))
      .limit(1);
    expect(draftRow.updated_by).toBe('admin-test');
  });

  test('minimum fare is enforced for very short trips', async () => {
    await setFuelPrice(2100);

    const fare = await calculateFare({
      vehicle_type: 'car',
      distance_km: 0.5,
      duration_minutes: 1,
      commission_rate: 0.1,
    });

    expect(fare.total).toBe(1890);
  });

  test('commission rate changes the split but never the passenger total', async () => {
    await setFuelPrice(2100);

    const free = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });
    const withCommission = await calculateFare({
      vehicle_type: 'car',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0.2,
    });

    expect(free.total).toBe(withCommission.total);
    expect(withCommission.platform_fee).toBeGreaterThan(free.platform_fee);
    expect(free.platform_fee + free.driver_earnings).toBe(free.total);
    expect(withCommission.platform_fee + withCommission.driver_earnings).toBe(
      withCommission.total,
    );
  });

  test('rejects non-positive distance or duration', async () => {
    await setFuelPrice(2100);

    await expect(
      calculateFare({ vehicle_type: 'car', distance_km: 0, duration_minutes: 10 }),
    ).rejects.toThrow('Distance must be positive');

    await expect(
      calculateFare({ vehicle_type: 'car', distance_km: -3, duration_minutes: 10 }),
    ).rejects.toThrow('Distance must be positive');

    await expect(
      calculateFare({ vehicle_type: 'car', distance_km: 5, duration_minutes: 0 }),
    ).rejects.toThrow('Duration must be positive');
  });

  test('moto path residual hardcode still works', async () => {
    await setFuelPrice(2100);

    const fare = await calculateFare({
      vehicle_type: 'motorcycle',
      distance_km: 10,
      duration_minutes: 15,
      commission_rate: 0,
    });

    // base 650 + (6*255 + 4*300) + 15*50 = 650 + 2730 + 750 = 4130
    expect(fare.total).toBe(4130);
  });
});
