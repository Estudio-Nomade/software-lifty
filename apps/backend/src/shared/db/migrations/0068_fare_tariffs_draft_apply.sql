-- Fare tariffs live/draft snapshots (auto only v1) + apply audit log.
-- Keep in sync with supabase/migrations/20261222120000_fare_tariffs_draft_apply.sql

CREATE TABLE IF NOT EXISTS "fare_tariffs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "vehicle_type" text NOT NULL,
  "slot" text NOT NULL,
  "tarifa_minima" double precision NOT NULL,
  "tarifa_base" double precision NOT NULL,
  "por_minuto" double precision NOT NULL,
  "por_km" jsonb NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "updated_by" varchar(255),
  CONSTRAINT "fare_tariffs_vehicle_type_check" CHECK ("vehicle_type" = 'auto'),
  CONSTRAINT "fare_tariffs_slot_check" CHECK ("slot" IN ('live', 'draft'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "fare_tariffs_vehicle_slot_uidx"
  ON "fare_tariffs" ("vehicle_type", "slot");

CREATE TABLE IF NOT EXISTS "fare_tariff_apply_log" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "vehicle_type" text NOT NULL,
  "applied_at" timestamptz DEFAULT now() NOT NULL,
  "applied_by" varchar(255) NOT NULL,
  "before_snapshot" jsonb NOT NULL,
  "after_snapshot" jsonb NOT NULL,
  "fuel_price_at_apply" double precision,
  "force" boolean NOT NULL DEFAULT false,
  "demo_total_before" double precision,
  "demo_total_after" double precision,
  "delta_pct" double precision,
  "notes" text
);

-- Seed live + draft from RATE_CONFIG.auto bases (idempotent if empty).
INSERT INTO "fare_tariffs" (
  "vehicle_type",
  "slot",
  "tarifa_minima",
  "tarifa_base",
  "por_minuto",
  "por_km",
  "updated_by"
)
SELECT
  'auto',
  'live',
  1890,
  950,
  68,
  '[{"min":0,"max":6,"tarifa":340},{"min":6,"max":11,"tarifa":390},{"min":11,"max":null,"tarifa":440}]'::jsonb,
  'system-seed'
WHERE NOT EXISTS (
  SELECT 1 FROM "fare_tariffs" WHERE "vehicle_type" = 'auto' AND "slot" = 'live'
);

INSERT INTO "fare_tariffs" (
  "vehicle_type",
  "slot",
  "tarifa_minima",
  "tarifa_base",
  "por_minuto",
  "por_km",
  "updated_by"
)
SELECT
  'auto',
  'draft',
  1890,
  950,
  68,
  '[{"min":0,"max":6,"tarifa":340},{"min":6,"max":11,"tarifa":390},{"min":11,"max":null,"tarifa":440}]'::jsonb,
  'system-seed'
WHERE NOT EXISTS (
  SELECT 1 FROM "fare_tariffs" WHERE "vehicle_type" = 'auto' AND "slot" = 'draft'
);
