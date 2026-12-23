# Pricing / tarifas — modelo locked (2026-12-16)

Producto cerrado con Martina. SoT operativo también en skill  
`lifty-dev-pitfalls` → `references/admin-platform-config-ops.md`.

## Flujo v1 (plata)

```
Ops carga nafta (ARS/L)
        ↓
Sistema (o admin) propone: mínima · base · tramos $/km · $/min
        ↓
Admin edita a mano (draft, no live)
        ↓
[si salto grande vs vigente] → confirmación explícita
        ↓
Aplicar → queda vigente + audit (quién / cuándo / before-after)
        ↓
calculateFare lee SOLO snapshot live
```

## Decisiones locked — NO reabrir en v1

| Tema | Decisión |
|------|----------|
| Nafta | Ops la **carga** (input). No scraper YPF/redes. |
| Propuesta | Admin ve propuesta de **mínima, base, tramos km** (y **$/min**). |
| Edición | Todo editable a mano antes de aplicar. |
| Save vs live | **Draft → Aplicar**. Guardar draft ≠ cotización live. |
| Confirmación | Si el salto vs tarifas vigentes es grande → confirm (mismo espíritu que nafta `force` >25%). |
| Historial | Quién aplicó, cuándo, before/after (audit). |
| Vehículo v1 | **Solo auto**. Moto **out** de tarifas pax v1 (motos = envíos, post-lanzamiento). |
| $/min | **Se mantiene**. TyC: tarifa por **distancia y tiempo**. |
| Ciudad | **Out** — sin precio por ciudad/mercado en v1 (global). |
| YPF / scrapers | **Out**. |
| Índice silencioso | Cotización **no** reindexa sola en cada request sin Aplicar. Nafta alimenta **propuesta**; live = snapshot aplicado. |
| Viajes ya creados | Fare freeze: no reescribir totales al aplicar nuevas tarifas. |
| Comisión | **Separado** del motor de tarifas pax. Ver tabla abajo. |

## Comisión (no confundir con tarifa pax)

| Fase ops | `commission_rate` | Notas |
|----------|-------------------|--------|
| Mes 1 / lanzamiento | **0%** (`0`) | Default launch-safe |
| Desde mes 2 | **10%** (`0.10`) | **Manual** cuando ops diga — **no** 5%, **no** cron automático día 30 |

- Efecto: solo split `platform_fee` / `driver_earnings`. **No** cambia total al pasajero.
- Cambio: admin/script + notify conductores (ya existe flat-rate path).
- **No** reabrir target 5% de brainstorms viejos.

## AS-IS hoy (para no mentir en UI)

| Pieza | Hoy |
|-------|-----|
| Nafta | Admin `/fuel-price` → `fuel_price_log` **Save = live** (+ force si Δ>25%) |
| Tarifas | Hardcode `RATE_CONFIG` + índice en `fuel-pricing.ts` al cotizar |
| UI | Copy: *“No hay editor manual de cada tramo”* — true hasta este feat |
| Moto | Existe en `RATE_CONFIG` pero producto v1 tarifas pax = auto only |
| Comisión | Flat `platform_config.commission_rate`; docs viejos decían target 5% → **10%** |

## Fuera de alcance v1

- Precio por ciudad / `service_market`
- Integración YPF u otro surtidor automático
- Tarifas moto / envíos
- Auto-switch comisión mes 1→2 sin humano
- Mega-PR: 1 issue = 1 handoff/PR (BE contract → admin UI)

## PR split sugerido (cuando implementen)

1. **BE (PR1 handoff listo)** — `docs/handoffs/PROMPT-feat-fare-tariffs-draft-apply.md`  
   store draft + live snapshot tarifas auto, apply + audit + `calculateFare` lee live; seed desde `RATE_CONFIG.auto`.
2. **Admin (PR2)** — editor draft + preview + Aplicar + confirm salto + historial; nafta → propose-from-fuel.
3. **Cleanup** — ocultar/ignorar moto en UI pricing pax; no borrar motor moto hasta envíos.
4. Comisión copy/runbook 0→10% (docs + ejemplos admin) si aún dice 5%.

## Acceptance (producto)

- [ ] Cambiar nafta **no** cambia cotización pax hasta que alguien **Aplique** tarifas (o se defina explícitamente “propuesta only”).
- [ ] Draft editable: mínima, base, tramos km, $/min (auto).
- [ ] Aplicar exige confirm si Δ grande vs vigente.
- [ ] Historial muestra actor + timestamp + before/after.
- [ ] Solo auto en UI/API v1 de tarifas pax.
- [ ] `/min` presente en live y en TyC-aligned fare.
- [ ] Comisión documentada y operable 0% luego 10%; nunca hardcode 5% como target.
