# feat(mobile-passengers): Home headline dinámico post-primer viaje

Repo: `/home/marti/Documentos/LIfty/software-lifty`  
App: **`apps/mobile-passengers` only** (sin BE salvo que `getRideHistory` esté roto en tip — no inventar endpoint)  
Base de trabajo: rama **`staging`** (ahí vive el rediseño Home WIP).  
Al arrancar:

```bash
cd /home/marti/Documentos/LIfty/software-lifty
git fetch origin
git checkout staging
git status -sb
# Si hay WIP del rediseño (HomeHeader editorial “Tu próximo viaje”), TRABAJÁ ENCIMA.
# NO revertir el rediseño. NO tocar apps/mobile (conductor). NO EAS.
```

Branch sugerida (desde staging limpia del feature, o commit del rediseño primero si el usuario lo pide en el kickoff):

`feat/passenger-home-headline-after-first-trip`

Author/gh: `martiyaquinta` (`gh auth switch --user martiyaquinta` antes de push/PR)  
PR target: **`staging`** (nunca `main` salvo orden explícita).  
ClickUp: *(pegar task si existe; si no, omitir)*

## Pack lock (1 issue = 1 PR)

Este pack = **solo copy del H1 del Home** según “¿ya completó ≥1 viaje?”.  
**NO** mezclar:

| Fuera de scope | Por qué |
|----------------|---------|
| Destinos frecuentes / chips | Otro CU (Pencil empty state) |
| TripComplete polish / tab bar | Rediseño pendiente aparte |
| BottomSheet 2-snap | Otro pack |
| Cambiar saludo horario | Ya está; no tocar salvo bug |
| BE nuevo endpoint “has_completed_trip” | Overkill — usar history existente |
| Conductor app | Out |

## Problema / producto

Hoy `HomeHeader` hardcodea:

```tsx
<Text style={styles.headline}>Tu próximo viaje</Text>
```

Sirve para **primera vez** (0 viajes reales). Después del primer viaje completado se siente estático / onboarding eterno.

### Copy LOCK (no preguntar — cablear así)

| Estado | Headline (H1 editorial) |
|--------|-------------------------|
| **Sin** viaje completado (0 `completed`/`rated` en history) | `Tu próximo viaje` |
| **Con** ≥1 viaje completado | `Listo para el próximo` |

**NO** poner dirección/destino en el H1 (strings largos rompen editorial).  
**NO** usar “¿A dónde vamos?” en el H1 (ya está en el pill CTA).  
Saludo (`Buenos días, {nombre}`) y accent bar **sin cambios**.

Criterio “viaje real completado”:

- Contar solo trips con `status === 'completed' || status === 'rated'`.
- **Ignorar** `cancelled*`, `expired`, `rejected`, `pending`, etc. (cancelar búsqueda ≠ primer viaje).

## Arquitectura (tip)

```
HomeScreen monta / focus
  → HomeHeader (presentational)
       needs: hasCompletedTrip: boolean | null (null = loading → fallback primer-viaje copy)

Detección (KISS):
  getRideHistory(1, 5)  // ya existe en api/passenger.ts
    → some(t => t.status === 'completed' || t.status === 'rated')
```

API ya cableada:

- `apps/mobile-passengers/src/api/passenger.ts` → `getRideHistory(page, limit)` → `GET /passenger/trips/history`
- `Trip.status` en `api/types.ts`

## Implementación esperada

### 1. `HomeHeader.tsx`

- Props: `hasCompletedTrip?: boolean | null` (default `false` o `null` → mostrar copy primer viaje).
- Headline:

```tsx
const headline =
  hasCompletedTrip === true ? 'Listo para el próximo' : 'Tu próximo viaje';
```

- Mantener estilos `theme.fontStyles.editorial` + accent.
- Accesibilidad: el Text del headline puede llevar `accessibilityRole="header"`.

### 2. `HomeScreen.tsx` (o hook chico si queda limpio)

- Estado: `hasCompletedTrip: boolean | null` (`null` mientras carga).
- Fetch en mount + `useFocusEffect` (al volver de TripComplete el H1 debe actualizarse sin matar la app):

```ts
const trips = await getRideHistory(1, 5).catch(() => null);
const done = !!trips?.some((t) => t.status === 'completed' || t.status === 'rated');
setHasCompletedTrip(done);
```

- Si falla red: **fallback** a `false` → se queda “Tu próximo viaje” (no bloquear Home, no toast).
- **No** spamear history en cada re-render: una vez por focus + mount.
- Opcional OK: cache en memoria de sesión (`useRef` / store liviano) con TTL corto (ej. 60s) para no pegarle al API en cada blur de teclado — no AsyncStorage salvo que ya exista patrón idéntico.

### 3. Tests

- Unit/component:
  - `HomeHeader` con `hasCompletedTrip={false}` → “Tu próximo viaje”
  - `hasCompletedTrip={true}` → “Listo para el próximo”
- `HomeScreen` (si el test harness ya mockea `../api/passenger`):
  - mock `getRideHistory` → `[{ status: 'completed', ... }]` → headline post-primer
  - mock `[]` o solo `cancelled` → headline primer viaje
  - mock reject → no crash, primer viaje copy

Archivos de test a tocar/crear según convención existente:

- `src/__tests__/screens/HomeScreen.test.tsx` y/o
- `src/__tests__/components/HomeHeader.test.tsx` (crear si no existe)

### 4. Fuera / no hacer

- No cambiar pill “¿A dónde vamos?”.
- No mostrar `dest_address` del último trip en el header.
- No BE.
- No EAS (`eas build|submit|update` / `bun run eas:*` forbidden).
- No commit de iconos/`app.json` ajenos ni handoffs no relacionados.
- Diff mínimo: no reformat masivo.

## Verificación

```bash
cd /home/marti/Documentos/LIfty/software-lifty
export PATH="$HOME/.bun/bin:$PATH"

# typecheck app
bun --filter @lifty/mobile-passengers exec tsc --noEmit

# tests foco
cd apps/mobile-passengers
bun run test -- --testPathPattern='(HomeHeader|HomeScreen)' --runInBand
```

Smoke Expo Go (si el usuario lo pide en kickoff):

1. Cuenta **sin** viajes completed → Home H1 = **Tu próximo viaje**.
2. Completar un viaje de lab (o seed history con completed) → volver a Home → H1 = **Listo para el próximo**.
3. Pull-to-focus / navegar Historial→Home → sigue el copy correcto.
4. Offline / history 500 → Home usable, H1 primer-viaje, sin modal de error.

## Entrega

1. Branch + commits conventional, ej.:
   - `feat(mobile-passengers): dynamic home headline after first completed trip`
2. PR → **`staging`** (no main).
3. Body PR: copy table + cómo se detecta completed + screenshots si hay.
4. **No push/PR** si el kickoff dice solo local/smoke primero — respetar orden del usuario.

## Kickoff (pegarle al agente)

```
Leé y ejecutá docs/handoffs/PROMPT-feat-passenger-home-headline-after-first-trip.md

Repo software-lifty, app mobile-passengers only.
Base: staging (rediseño HomeHeader ya con “Tu próximo viaje”).
Copy LOCK:
  - 0 completed/rated → “Tu próximo viaje”
  - ≥1 completed/rated → “Listo para el próximo”
Detección: getRideHistory(1,5), ignore cancelled/expired.
Diff mínimo, tests, tsc. Sin BE, sin EAS, sin main.
Al final: status + archivos tocados + resultado tests.
[Si el usuario dijo solo local: NO push/PR hasta smoke OK.]
```

## Notas para el agente ejecutor

- El rediseño passenger (HomeHeader editorial, VehicleSelect sheet, etc.) puede estar **dirty sin commit** en `staging`. Si `HomeHeader.tsx` ya tiene el H1 estático, extendelo; no vuelvas al header viejo (`¡Hola!` / `¿A dónde vamos hoy?`).
- Si staging no tiene el rediseño y tip tiene el header viejo: **igual** aplicá la lógica de copy sobre el headline que exista, o coordiná que el rediseño entre antes — no pelear dos PRs en el mismo archivo sin base común.
- Pencil `App-pasajeros.pen` aún muestra saludo viejo; este pack es producto post-rediseño, no reabrir Pencil.
