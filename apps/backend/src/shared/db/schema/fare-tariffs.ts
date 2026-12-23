import {
  boolean,
  doublePrecision,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export type KmTramoLive = {
  min: number;
  max: number | null;
  tarifa: number;
};

export type FareTariffSnapshotJson = {
  vehicle_type: 'auto';
  tarifa_minima: number;
  tarifa_base: number;
  por_minuto: number;
  por_km: KmTramoLive[];
};

export const fareTariffs = pgTable(
  'fare_tariffs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    vehicle_type: text('vehicle_type').notNull(),
    slot: text('slot').notNull(),
    tarifa_minima: doublePrecision('tarifa_minima').notNull(),
    tarifa_base: doublePrecision('tarifa_base').notNull(),
    por_minuto: doublePrecision('por_minuto').notNull(),
    por_km: jsonb('por_km').$type<KmTramoLive[]>().notNull(),
    updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updated_by: varchar('updated_by', { length: 255 }),
  },
  (table) => [uniqueIndex('fare_tariffs_vehicle_slot_uidx').on(table.vehicle_type, table.slot)],
);

export const fareTariffApplyLog = pgTable('fare_tariff_apply_log', {
  id: uuid('id').defaultRandom().primaryKey(),
  vehicle_type: text('vehicle_type').notNull(),
  applied_at: timestamp('applied_at', { withTimezone: true }).defaultNow().notNull(),
  applied_by: varchar('applied_by', { length: 255 }).notNull(),
  before_snapshot: jsonb('before_snapshot').$type<FareTariffSnapshotJson>().notNull(),
  after_snapshot: jsonb('after_snapshot').$type<FareTariffSnapshotJson>().notNull(),
  fuel_price_at_apply: doublePrecision('fuel_price_at_apply'),
  force: boolean('force').notNull().default(false),
  demo_total_before: doublePrecision('demo_total_before'),
  demo_total_after: doublePrecision('demo_total_after'),
  delta_pct: doublePrecision('delta_pct'),
  notes: text('notes'),
});
