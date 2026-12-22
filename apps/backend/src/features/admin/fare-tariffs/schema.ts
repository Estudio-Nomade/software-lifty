import { t } from 'elysia';

const kmTramo = t.Object({
  min: t.Number({ minimum: 0 }),
  max: t.Union([t.Number({ exclusiveMinimum: 0 }), t.Null()]),
  tarifa: t.Number({ exclusiveMinimum: 0 }),
});

export const putDraftBody = t.Object({
  vehicle_type: t.Optional(t.Literal('auto')),
  tarifa_minima: t.Number({ exclusiveMinimum: 0 }),
  tarifa_base: t.Number({ exclusiveMinimum: 0 }),
  por_minuto: t.Number({ exclusiveMinimum: 0 }),
  por_km: t.Array(kmTramo, { minItems: 1 }),
});

export const proposeFromFuelBody = t.Object({
  force_basis: t.Optional(t.Boolean()),
});

export const applyBody = t.Object({
  force: t.Optional(t.Boolean()),
  notes: t.Optional(t.String({ maxLength: 1000 })),
});

export const previewQuery = t.Object({
  distance_km: t.Numeric({ exclusiveMinimum: 0 }),
  duration_minutes: t.Numeric({ exclusiveMinimum: 0 }),
  source: t.Optional(t.Union([t.Literal('live'), t.Literal('draft')])),
});
