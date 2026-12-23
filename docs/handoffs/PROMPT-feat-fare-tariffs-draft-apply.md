# feat(backend): fare tariffs draft → Aplicar (live snapshot) — PR1

Repo: `/home/marti/Documentos/LIfty/software-lifty`  
Scope: **`apps/backend` only** (schema + motor + admin API + tests).  
**OUT de este PR:** UI admin (`~/Documentos/LIfty/apps/admin` = PR2), mobile, comisión, YPF, ciudad, moto envíos.  
Base: `origin/main` tip al arrancar — re-fetch:

```bash
cd /home/marti/Documentos/LIfty/software-lifty
export PATH="$HOME/.bun/bin:$PATH"
git fetch origin main
git rev-parse --short origin/main   # claim tip era 68887965 (#591 CI staging); re-check
git checkout -b feat/fare-tariffs-draft-apply origin/main
```

Author/gh: `martiyaquinta` (`gh auth switch --user martiyaquinta` antes de push/PR).

## Product SoT (NO reabrir)

- `docs/brainstorms/2026-12-16-pricing-tariffs-draft-apply-locked.md`
- skill `lifty-dev-pitfalls` → `references/admin-platform-config-ops.md` (LOCKED 2026-12-16)

### Modelo locked (resumen)

```
Ops carga nafta (fuel_price_log)     → NO cambia cotización pax sola
        ↓
Propuesta / draft: mínima · base · tramos $/km · $/min  (auto)
        ↓
Admin edita draft (PUT)              → no live
        ↓
Aplicar (+ force si salto grande)    → live + audit who/when/before-after
        ↓
calculateFare lee SOLO live snapshot
```

| Tema | Decisión |
|------|----------|
| Vehículo v1 | **solo `auto`** en API tarifas nuevas |
| $/min | **obligatorio** (TyC distancia + tiempo) |
| Ciudad / YPF | out |
| Moto | out tarifas pax v1; path legacy code OK residual, no editor |
| Comisión | **no tocar** en este PR (0% mes1 / 10% mes2 = otro track; target **no** 5%) |
| Fare freeze | viajes ya creados no se reescriben |

## Problema AS-IS

| Pieza | Hoy |
|-------|-----|
| Nafta | `POST /admin/fuel-price` → `fuel_price_log` Save≈live input |
| Tarifas | hardcode `RATE_CONFIG` en `apps/backend/src/shared/lib/fuel-pricing.ts` |
| Cotización | `getEffectiveRates` **reindexa en cada** `calculateFare` si nafta Δ≥~5% vs `FUEL_REFERENCE_PRICE` |
| Admin UI | copy verdadero: *no hay editor de tramos* |

Producto quiere: humano controla **absolutos** vigentes; nafta alimenta **propuesta**, no live silencioso.

## Goal PR1

1. Persistir **live** + **draft** de tarifas **auto** (mínima, base, tramos km, $/min).
2. `calculateFare` para auto lee **solo live**; **dejar de** reindexar por nafta en el path de cotización.
3. Admin API: leer live/draft, guardar draft, **proponer desde nafta** (escribe draft), **aplicar** draft→live con confirm/`force` si salto grande, **historial** de applies.
4. Seed live (+ draft inicial) desde `RATE_CONFIG.auto` bases actuales (valores absolutos de hoy a ref).
5. Tests verdes; nafta sola no mueve total pax hasta Aplicar.

## Design locked para implementer (KISS)

### A. Shape de tarifas (absolutos ARS)

```ts
type KmTramoLive = {
  min: number;           // inclusive km
  max: number | null;    // null = Infinity (último tramo)
  tarifa: number;        // ARS / km
};

type FareTariffSnapshot = {
  vehicle_type: 'auto';
  tarifa_minima: number;
  tarifa_base: number;
  por_minuto: number;
  por_km: KmTramoLive[];  // ordenados, contiguos, último max null
};
```

Seed inicial (= `RATE_CONFIG.auto` tip hoy):

| Campo | Valor seed |
|-------|------------|
| tarifa_minima | 1890 |
| tarifa_base | 950 |
| por_minuto | 68 |
| por_km | 0–6 → 340; 6–11 → 390; 11+ → 440 |

`fuelShare` / `FUEL_REFERENCE_PRICE` / fórmula de índice **solo** para endpoint **propose-from-fuel** (genera draft). **No** en `calculateFare`.

### B. Persistencia (recomendado)

Dos tablas (nombres orientativos; alinear estilo Drizzle tip):

**1. `fare_tariffs`** — una fila por `(vehicle_type, slot)` con `slot ∈ ('live','draft')`  
o dos filas fijas auto/live + auto/draft.

Columnas mínimas:

- `id` uuid PK  
- `vehicle_type` text not null check `auto` (v1)  
- `slot` text not null check in (`live`,`draft`)  
- `tarifa_minima` numeric/double not null  
- `tarifa_base` numeric not null  
- `por_minuto` numeric not null  
- `por_km` jsonb not null  -- array tramos  
- `updated_at` timestamptz not null default now()  
- `updated_by` varchar nullable (draft saves)  
- UNIQUE `(vehicle_type, slot)`

**2. `fare_tariff_apply_log`** — append-only audit

- `id` uuid PK  
- `vehicle_type` text not null  
- `applied_at` timestamptz default now()  
- `applied_by` varchar not null  
- `before_snapshot` jsonb not null  
- `after_snapshot` jsonb not null  
- `fuel_price_at_apply` double precision null  -- last nafta al aplicar  
- `force` boolean not null default false  
- `demo_total_before` numeric null  -- cotización canónica pre  
- `demo_total_after` numeric null  
- `delta_pct` double precision null  
- `notes` text null  

Migraciones: **ambos** paths tip:

- `apps/backend/src/shared/db/migrations/0068_fare_tariffs_draft_apply.sql` (siguiente nº libre post-0067)  
- mirror `apps/backend/supabase/migrations/2026MMDDHHMMSS_fare_tariffs_draft_apply.sql`  
- schema Drizzle + export `schema/index.ts`  
- seed en la misma migration: INSERT live + draft desde valores seed; si ya existen, no pisar live en re-run (idempotent upsert solo si empty).

### C. Motor `fuel-pricing.ts` / pricing

**IN**

1. `getLiveFareTariff('auto')` → snapshot DB; si falta fila → fallback seed constants (launch-safe, log once).
2. `calculateFare`:
   - `auto`/`car`: armar `porKm` / base / min / min-fare **desde live** (no `getEffectiveRates` index).
   - Fórmula tramos **igual** a hoy (loop remaining km).
   - `moto`/`motorcycle`: **dejar** path hardcode `RATE_CONFIG.moto` (residual; no DB). No expandir.
3. **Eliminar** uso de `getEffectiveRates` dentro de `calculateFare` para auto.
4. `getEffectiveRates`: deprecar o redirigir a “preview index from basis” solo usado por propose; no lo llamen trips.
5. Al **setFuelPrice** success: **no** mutar live tariffs. Broadcast `fuel_price` puede quedarse (apps que escuchen nafta). Opcional: no tocar.

**Demo quote canónica** (apply gate + tests):

```ts
const DEMO = { vehicle_type: 'car', distance_km: 10, duration_minutes: 15, commission_rate: 0 };
// total con seed actual = 5570 (tests tip)
```

**Apply jump gate:**  
`delta_pct = abs(demo_after/demo_before - 1)`. Si `delta_pct > 0.25` y `force !== true` → `{ applied: false, warning, demo_before, demo_after, delta_pct }` (mismo espíritu nafta).  
También válido (y preferible complementar): si **cualquier** campo escalar o tramo tarifa salta >25% vs live, mismo gate. Implementar **al menos** demo total; campos individuales = nice.

### D. Propose-from-fuel (draft only)

Basis interno (code constants, no admin v1):

- Reusar `RATE_CONFIG.auto` **bases + fuelShare** + `FUEL_REFERENCE_PRICE` (2100 tip) + clamp/threshold/round **como hoy** en `getEffectiveRates`.
- Input fuel = `getCurrentFuelPrice()`.
- Output = absolutos redondeados → **escribe `slot=draft`** (no live).
- Si fuel Δ bajo umbral 5%: draft = bases seed (o copy live) + reason en response.
- `updated_by` = admin actor.

Esto permite: ops carga nafta → admin “Generar propuesta” → edita → Aplicar.

### E. Admin API (auth admin JWT, mismo `isAdmin` que fuel-price)

Montar junto a fuel (nuevo feature folder o `features/admin/fare-tariffs/`):

| Method | Path | Body / notes |
|--------|------|----------------|
| GET | `/admin/fare-tariffs/live` | `{ vehicle_type: 'auto', ...snapshot, updated_at }` |
| GET | `/admin/fare-tariffs/draft` | idem draft |
| PUT | `/admin/fare-tariffs/draft` | body snapshot fields; validate; save draft only |
| POST | `/admin/fare-tariffs/propose-from-fuel` | opcional `{ force_basis?: bool }`; → updates draft; returns draft + meta fuel |
| POST | `/admin/fare-tariffs/apply` | `{ force?: boolean, notes?: string }` → draft→live + log; gate 25% |
| GET | `/admin/fare-tariffs/apply-history` | last 50–100 rows audit |
| GET | `/admin/fare-tariffs/preview` | opcional: `{ distance_km, duration_minutes, source: 'live'\|'draft' }` → total breakdown (ayuda admin PR2) |

Validación PUT draft:

- números finitos > 0  
- `por_km` length ≥ 1; `min` creciente; sin solapes; último `max === null`  
- `tarifa_minima >= tarifa_base` no obligatorio (hoy min 1890 > base 950 OK)  
- vehicle_type only `auto` (400 si otro)

Wire routes en el router admin tip (ver cómo se monta `fuelPriceRoutes`).

Response apply no aplicado:

```json
{
  "applied": false,
  "warning": "La cotización demo (10 km / 15 min) cambia un 31.2% ($5570 → $7300). Reenviá con force: true si es correcto.",
  "demo_total_before": 5570,
  "demo_total_after": 7300,
  "delta_pct": 0.312
}
```

Apply OK: `{ applied: true, live, log_entry_id }` + `broadcastPlatformConfigUpdated({ reason: 'fare_tariffs' })`.

### F. Callers

Trips / passenger-trips ya llaman `calculateFare` — **no** deberían necesitar cambio de firma si el total sigue saliendo del mismo helper.  
Verificar con rg: `calculateFare` / `getEffectiveRates`.

## Tests (obligatorio)

Archivo principal: `apps/backend/src/shared/lib/fuel-pricing.test.ts` (+ tests API admin si el repo testea admin con patrón tip).

**Reescribir** expectativas viejas de “fuel +6% sube total solo”:

| Caso | Expect |
|------|--------|
| seed live + fuel 2100 | total demo 10km/15min = **5570** (mismos números tip) |
| solo `setFuelPrice(3000)` sin apply | **mismo** total 5570 |
| put draft inflated + apply force | live nuevo; total demo sube; log row exists |
| apply sin force con Δ>25% | `applied: false`; live intacto |
| apply Δ chica sin force | `applied: true` |
| draft put no cambia calculateFare | live estable |
| propose-from-fuel | draft cambia (o equals bases); live no |
| min fare short trip | total = tarifa_minima live |
| commission split | total pax estable; fee cambia |
| reject distance≤0 | igual hoy |
| moto path | no romper tests moto si existen; residual hardcode |

Helpers test: insert/update `fare_tariffs` live/draft; clean tables in beforeEach junto a fuel_price_log.

```bash
bun --filter @lifty/backend test src/shared/lib/fuel-pricing.test.ts
bun --filter @lifty/backend test   # full backend
bunx biome check --write <touched>
```

## OUT / anti-scope (hard)

- **No** admin React UI (PR2 sibling).  
- **No** precio por ciudad / service_market.  
- **No** YPF scraper.  
- **No** editor moto / borrar RATE_CONFIG.moto.  
- **No** cambiar `commission_rate` ni target 10%.  
- **No** reescribir `trips.total` históricos.  
- **No** mobile / passenger UI.  
- **No** EAS.  
- **No** `git add -A`; stage paths explícitos.  
- **No** push `main`.  
- **No** mezclar con matching/stickers/debt.  
- **No** dejar `calculateFare` auto dependiendo de nafta post-merge.

## PR2 teaser (no implementar acá)

Admin `FuelPricePage` / nueva `FareTariffsPage`: draft editor, botones Proponer / Guardar draft / Aplicar, dialog force, tabla historial, preview demo. Consume este contract.

## Constraints repo

- Conventional commits: `feat(backend): fare tariffs draft apply live snapshot`  
- Commitlint subject-case.  
- Lefthook biome on staged.  
- Post create: `gh pr comment N --body '/review'`  
- Base PR: **`main`** (default). Si el equipo prefiere `staging` para app PRs, **este** es infra BE global → **`main`** salvo indicación contraria.  
- Documentar en PR body: hace falta `supabase db push` / migrate en wabdd — `git pull` ≠ migrate.

## Acceptance checklist

- [ ] Migration + seed live/draft auto  
- [ ] `calculateFare(auto)` solo live; nafta sola no mueve total  
- [ ] PUT draft / propose-from-fuel / apply+force / history  
- [ ] Audit `applied_by` + before/after  
- [ ] $/min en snapshot y en time_fare  
- [ ] Tests actualizados verdes  
- [ ] broadcast reason `fare_tariffs` on apply  
- [ ] PR body + `/review`  

## Entrega

1. Branch + PR a `main` con body corto: why (draft/Aplicar), what (tables+API+motor), test plan, migrate note.  
2. Report final: SHA, demo totals before/after sample, endpoints list, tip seed values.  
3. **No** merge admin UI en el mismo PR.

## Kickoff corto (humano → peer)

```
Leé y ejecutá SOLO PR1 backend:
/home/marti/Documentos/LIfty/software-lifty/docs/handoffs/PROMPT-feat-fare-tariffs-draft-apply.md

SoT producto:
docs/brainstorms/2026-12-16-pricing-tariffs-draft-apply-locked.md

Tip base: re-fetch origin/main (claim 68887965).
Branch: feat/fare-tariffs-draft-apply
Scope: apps/backend only — live+draft snapshot auto, calculateFare sin reindex nafta, admin API draft/propose/apply/history, tests.
OUT: admin UI, moto editor, ciudad, YPF, comisión, mobile.
Nafta load no cambia pax hasta Aplicar. $/min obligatorio. Comisión no tocar.
No git add -A, no EAS, no push main.
```

## PR body template

```bash
gh pr create --base main --title "feat(backend): fare tariffs draft → apply live snapshot" --body "$(cat <<'EOF'
## Why
Tarifas pax estaban hardcode + reindex por nafta en cada cotización. Ops quiere draft editable y **Aplicar** con audit; nafta solo propone.

SoT: `docs/brainstorms/2026-12-16-pricing-tariffs-draft-apply-locked.md`

## What
- Tablas `fare_tariffs` (live/draft auto) + `fare_tariff_apply_log`
- Seed desde RATE_CONFIG.auto actuales
- `calculateFare(auto)` lee solo live (sin índice silencioso)
- Admin API: live/draft/propose-from-fuel/apply/history (+ preview opcional)
- Apply gate ~25% demo 10km/15min + force
- Tests reescritos

## Out
Admin UI (PR2), moto, ciudad, YPF, comisión, mobile.

## Test plan
```bash
bun --filter @lifty/backend test src/shared/lib/fuel-pricing.test.ts
bun --filter @lifty/backend test
```

## Migrate
`supabase db push` (o SQL) en el PG que use el API — git pull ≠ migrate.

EOF
)"
gh pr comment <N> --body '/review'
```
