# 03 · Reglas de negocio

> Fuente de verdad de las reglas de negocio. Ante cualquier duda, manda este documento.

## 1. Definiciones

| Término | Definición |
|---------|------------|
| **Día activo** («hoy») | Fecha (`YYYY-MM-DD`) del instante actual en `APP_TIMEZONE`. La calcula el **servidor** en cada request; jamás se confía en el reloj del cliente. |
| **Ventana de escritura** | Intervalo en el que `hoy == entry_date`. Abre con el cambio de día y cierra con el siguiente. |
| **Sellado** | Estado de toda entrada con `entry_date < hoy`: la API nunca devuelve su contenido. Solo se sabe que «está completada». |
| **Apertura** | Instante en el que la cápsula del año `Y` se vuelve legible: el primer día activo del año `Y+1` (1 de enero, 00:00 Madrid). |
| **Completado** | Un día `d` está completado si existe `entries(user_id, d)` con cuerpo válido (≥1 carácter tras trim). |
| **Hueco** | Día < hoy sin entrada. Por R4, **permanece vacío para siempre**. |
| **Pre-registro** | Días del año en curso anteriores a la fecha de alta del usuario. Neutros: no cuentan para stats. |
| **registeredOn** | Fecha Madrid (del `created_at` UTC) del usuario. |

## 2. Día activo — implementación de referencia

```js
// src/lib/tz.js — Node 22 (full-ICU), cero dependencias
export function appToday(now = new Date(), timeZone = process.env.APP_TIMEZONE) {
  // 'en-CA' produce exactamente YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA',
    { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }
  ).format(now);
}
```

- Maneja **DST** (cambios marzo/octubre) sin código extra: días de 23 h y 25 h se resuelven solos.
- Cuenta atrás al siguiente cambio de día: `msUntilNextDay(now)` — búsqueda binaria de la frontera donde `appToday(t) != appToday(now)` en `[now, now+50 h]`, 24 iteraciones. Determinista y testeado.

## 3. Ventana de escritura (R2)

| Acción | Sobre | Permitida | Notas |
|--------|-------|-----------|-------|
| Crear / editar frase | hoy | ✅ ilimitada | upsert: `edit_count += 1`, `updated_at` UTC |
| Borrar frase | hoy | ✅ | hoy puede quedarse vacío hasta medianoche (hueco solo al pasar el día) |
| Crear / editar / borrar | día ≠ hoy | ❌ | imposible por diseño: la API **no acepta fechas** en escritura → regla R4 garantizada en la propia API |
| Leer | hoy | ✅ | es tu frase recién escrita |
| Leer | día sellado (año activo o posterior) | ❌ `403 CAPSULE_SEALED` | ni el propietario |
| Leer | cápsula de año ya abierto | ✅ solo lectura | para siempre |

**Carrera 23:59:59 → 00:00:00:** la escritura re-verifica «hoy» *dentro* de la transacción (`BEGIN IMMEDIATE`). Si el día rodó entre la validación y el commit → `409 DAY_ROLLED` y el cliente refresca al nuevo día. Última escritura válida manda (last-write-wins) dentro del mismo día.

## 4. Sellado y apertura (R3, R5)

- `capsuleState(year)`: `year >= año(activo)` → **sealed**; si no → **open**.
- El calendario (`GET /api/calendar/:year`, doc 05) **nunca** incluye cuerpos, solo la lista de días completados. El sellado se cumple incluso frente a bugs de UI: la API no expone el dato.
- Apertura = 1 de enero 00:00 Madrid. Ese día la vista «Cápsula YYYY» lista todas las entradas del año anterior, orden asc por fecha.
- Las cápsulas abiertas son **inmutables**: sin edición, sin borrado, lectura perpetua.

## 5. Pre-registro y stats (R4, alcance v1)

Rango de computación del año activo: `ini = max(YYYY-01-01, registeredOn)`, `fin = hoy`.

- **Días transcurridos** = `fin − ini + 1`.
- **Completados** = entradas existentes en `[ini, fin]`.
- **% año** = completados ÷ transcurridos × 100, redondeado a 1 decimal.
- **Racha actual**: días completados consecutivos terminando hoy (si hoy está completado) o terminando ayer (si hoy aún no); se corta al primer hueco y no puede cruzar `ini`.
- **Racha máxima**: mayor run consecutivo de completados dentro de `[ini, hoy]` del año activo.
- Las stats se calculan **bajo demanda** (queries SQL sobre índice `user_id, entry_date`); sin tablas de agregación en v1.
- Ejemplo: alta el 2027-03-01, hoy 2027-03-17 → transcurridos 17, completados 12 → 70,6 %. Racha máxima jamás incluye el 1–28 de febrero.

## 6. Casos borde y su resolución

| Caso | Resolución |
|------|------------|
| Cambio DST (día de 23 h / 25 h) | `Intl` lo resuelve; tests con fechas reales: 2027-03-28 y 2027-10-31 (fronteras UE) |
| 31 dic 23:59 → 1 ene | Sellado del 31 + **apertura** de la cápsula del año anterior + nuevo día 1-ene vacío: todo con la misma lógica de «hoy» |
| 29 de febrero | Un día activo normal (fechas son texto ISO) |
| Pestaña abierta a medianoche | Cliente programa `setTimeout` hasta la frontera + refetch; el servidor es siempre autoridad |
| Dos pestañas / sesión doble | Last-write-wins en hoy; `edit_count` refleja el total de guardados |
| Reloj del servidor desviado | **NTP obligatorio** en la VM (§7 doc 07). El sellado es una función del reloj |
| Escritura exactamente a las 00:00:00.000 | Pertenece al nuevo día; el día anterior ya está sellado |
| Cambiar `APP_TIMEZONE` en producción | Operación delicada: fuera de alcance v1; documentar en runbook que sella días por la frontera anterior |

## 7. Invariantes que deben quedar testeados (resumen para QA)

1. Escribir en una fecha ≠ hoy es **imposible vía API** (no existe el parámetro).
2. Ninguna respuesta de API revela el cuerpo de una entrada sellada.
3. La cápsula de un año se abre exactamente el primer día activo del año siguiente.
4. Un hueco jamás se completa después.
5. Los días pre-registro no aparecen como «hueco» en stats ni calendario (estado neutro distinto).
