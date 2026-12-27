# 06 · UI/UX — Pantalla única

## 1. Principios

- **Una sola pantalla** (móvil primero: el uso real será desde el teléfono).
- Cero ruido: el foco es la frase de hoy.
- **El servidor manda**: todas las fechas, cuenta atrás y rollovers se calculan de `/api/me` (reloj del servidor), nunca del reloj del cliente.
- Sin framework: HTML + CSS + JS vanilla con módulos ES.

## 2. Mapa de páginas

| Ruta | Estado | Contenido |
|------|--------|-----------|
| `/` | sin sesión | Landing: logo, tagline, **「Entrar con Google」** (botón estándar), 3 bullets del ritual |
| `/` | con sesión | Pantalla principal (§3) |
| `/capsule/:year` | con sesión | Cápsula de un año **ya abierto** (§5); enlaces solo si existen años abiertos |

## 3. Pantalla principal

```
┌──────────────────────────────────┐
│ ⏳ CuoteCap            (avatar)⌄ │  header: izq logo+nombre; avatar+cierre sesión
│                                  │
│ Miércoles, 17 de marzo de 2027   │  fecha larga es-ES (Intl)
│ ┌──────────────────────────────┐ │
│ │ (textarea frase de hoy)      │ │  autosize; placeholder motivador
│ │                              │ │
│ └──────────────────────────────┘ │
│ 123/500                          │  contador de caracteres
│ [Guardar]  [🗑]   ✓ 14:02 · 3✎  │  botón + borrar discreto + estado guardado
│ Se sella en 5 h 12 min           │  cuenta atrás al cambio de día
│                                  │
│ ◀      Marzo 2027       ▶        │  navegación por mes (solo año en curso)
│  L  M  X  J  V  S  D             │  semana inicia en lunes (es-ES)
│  ●  ●  ○  ▪  ·  ·  ·             │  estados de día: §4
│                                  │
│ 🔥 4   🏆 27   ▓ 76,7 % del año  │  chips de estadísticas
└──────────────────────────────────┘
```

- Ancho de contenido máx. 640 px, centrado; vertical en móvil.
- Textarea con autosize (máx ~10 líneas visibles); sin ningún editor enriquecido.
- **Guardado explícito** (botón), deshabilitado si vacío o excede límite; feedback inmediato (spinner → «✓ Guardada hh:mm»); aviso `beforeunload` si hay cambios sin guardar.
- Borrado de hoy: icono papelera + confirmación inline (sin modal), solo visible si hay frase.
- Cuenta atrás calculada con `serverNowUtc` + `today` (el desfase cliente-servidor se corrige al vuelo). Al llegar a cero: `setTimeout` → refetch de `me` + `today` + `calendar` + `stats` (rollover visible 24/7 en una pestaña abierta).

## 4. Calendario — estados de día

| Estado | Estilo | Interacción |
|--------|--------|-------------|
| Hoy completado | círculo relleno (acento) | focus al textarea |
| Hoy vacío | borde de acento, pulso sutil | nada (te espera arriba) |
| Pasado completado (sellado) | relleno suave | tooltip 「Sellado: se abre el 1 de enero」 |
| Pasado vacío (hueco) | punto neutro | tooltip 「Sin frase」 |
| Futuro | deshabilitado, tenue | nada |
| Pre-registro | tachado tenue/discreto | tooltip 「Antes de tu alta」 |

- Navegación ◀ ▶ de mes **limitada a ene–dic del año activo**; el mes inicial es el actual.
- Los años anteriores solo se ven desde `/capsule/:year` (cuando estén abiertos).

## 5. Vista de cápsula abierta `/capsule/:year`

- Cabecera: 「Cápsula 2027 · abierta 🎉」 + resumen (N frases, % del año, racha máxima).
- Lista cronológica en scroll: fecha legible (es-ES) + frase en serif grande.
- Selector de año si hay varias cápsulas abiertas.
- Si es el **día de apertura** (1 de enero): micro-celebración CSS sutil al entrar (partículas simples o banner). No bloquea nada, es opcional.

## 6. Estética

- **Tipografía**: serif elegante para la frase y fechas (`Georgia`, `Iowan Old Style`, fallback del sistema); `system-ui` para UI y botones. Sin webfonts en v1 (velocidad + privacidad).
- **Temas**: claro/oscuro automático con `prefers-color-scheme` + variables CSS (`--bg --fg --muted --accent --danger --surface`). Toggle manual: hoja de ruta.
- **Color**: acento cálido sugerido `#D97706` (ámbar); superficies neutras; contraste mínimo AA.
- Radios medianos, sombras suaves, transiciones ≤ 200 ms.
- `favicon` + `lang="es"` + `theme-color` (claro/oscuro) + meta description.

## 7. Estados y feedback

| Situación | Comportamiento de UI |
|-----------|----------------------|
| Día aún sin escribir | placeholder con micro-copy rotativo (3 variantes) |
| Guardado | toast 「Guardada ✓」 + hora |
| Error de red | toast error + botón reintentar (la frase queda en el textarea) |
| `409 DAY_ROLLED` | aviso no-modal: 「El día cambió — tu frase de ayer quedó sellada」 + re-render con el día nuevo |
| `401` en cualquier fetch | redirección a landing (sesión expirada) |
| Carga inicial | skeleton de la tarjeta (150–300 ms típicos) |

## 8. Accesibilidad y responsive

- Sin scroll horizontal desde 360 px; targets táctiles ≥ 44 px.
- `label` real para el textarea; `aria-label` en botones de icono; foco visible; contraste AA.
- Solo navegadores evergreen (módulos ES, fetch, Intl): sin polyfills.
