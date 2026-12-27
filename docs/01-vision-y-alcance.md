# 01 · Visión y alcance

> **CuoteCap** — *cápsula del tiempo de frases*: una frase al día, sellada hasta el año siguiente.

## 1. Qué es

CuoteCap es una aplicación web minimalista donde cada usuario escribe **una frase al día**. La pantalla principal muestra siempre la frase de **hoy**; mientras el día no acabe, puede reescribirse cuantas veces se quiera. A las **00:00** (hora España peninsular) el día se cierra: la frase queda **sellada** y aparece un nuevo día vacío. En el calendario, justo debajo del cuadro de texto, se marcan los días completados.

El 1 de enero siguiente, la cápsula del año se **abre**: todas las frases selladas se revelan y se vuelven consultables (solo lectura) para siempre. Ese es el momento estrella del producto.

## 2. Público

Cualquier persona con **cuenta de Google** (registro abierto mediante OAuth). No hay perfiles locales ni contraseñas. La interfaz está en **español**.

## 3. Reglas de oro (innegociables)

| # | Regla |
|---|-------|
| R1 | Solo existe **una frase por día y usuario**. |
| R2 | La frase de **hoy** es editable (y borrable) sin límite hasta las 00:00. |
| R3 | A las 00:00 el día anterior queda **sellado**: nadie puede leerla ni editarla, solo se ve «completado» en el calendario. |
| R4 | Los **huecos no se rellenan**: un día sin frase queda vacío para siempre. |
| R5 | El **1 de enero** se revela toda la cápsula del año anterior (apertura). |
| R6 | El día cambia a la **00:00 de Europe/Madrid**, global para todos los usuarios (con horario de verano/invierno automático). |
| R7 | La frase es **texto plano** (multilínea, emojis permitidos), 1–500 caracteres tras recortar espacios. Sin imágenes ni formato en v1. |
| R8 | Cada usuario **solo ve su propia cápsula**. Sin perfiles públicos ni compartir en v1. |

## 4. Ciclo de vida de un usuario

1. **Entrada**: pulsa «Entrar con Google» → OAuth → cuenta creada automáticamente en el primer acceso (o actualizada si ya existía).
2. **Día a día**: entra (o deja la pestaña abierta), escribe su frase, guarda. Puede editarla hasta medianoche.
3. **Rollover**: a las 00:00 la UI cambia sola al nuevo día; la frase de ayer desaparece (sellada) y el calendario marca su día completado.
4. **Apertura**: el 1 de enero se muestra la vista «Cápsula AAAA abierta» con todas las frases del año anterior, ordenadas por fecha, solo lectura.
5. **Repetición**: el ciclo empieza de nuevo cada año natural (diseño multi-año desde el principio).

## 5. Alcance de la v1

**Incluido:**
- Login/registro con Google (OAuth 2.0) y logout.
- Pantalla única: frase del día + calendario del año en curso con días completados.
- Escritura/edición/borrado de la frase de hoy, con contador de caracteres.
- Cuenta atrás visible hasta el sellado de hoy.
- Estadísticas: racha actual 🔥, racha máxima y % de días completados del año.
- Vista de cápsula abierta (años anteriores ya revelados).
- Despliegue en la MV de Contabo con Nginx existente + HTTPS + backups.

**Fuera de alcance en v1 (hoja de ruta, §7):** exportación PDF/JSON, PWA instalación/notificaciones, recordatorios por email, historial de versiones de la frase, modo claro/oscuro persistente ampliando el `prefers-color-scheme`, borrado de cuenta, perfiles públicos, frases con autor/fuente.

## 6. Supuestos y convenciones

- **Idioma de UI y documentación**: español. Mensajes de error de API en inglés técnico (códigos) con mensaje humano en español.
- **Zona horaria de la app**: `Europe/Madrid` (constante `APP_TIMEZONE` en configuración).
- **Primera cápsula relevante**: el año natural en curso (el diseño es multi-año; no hay nada codificado a 2027).
- **Quien se registra a mitad de año**: su cápsula empieza ese día. Los días anteriores del año se muestran «neutros» (pre-registro) y **no cuentan** en las estadísticas.
- **Nombre del producto**: CuoteCap. Dominio/subdominio a decidir (en docs se usa `cuotecap.example.com` como marcador de posición).

## 7. Hoja de ruta (ordenada, post-v1)

1. Exportación de la cápsula abierta (JSON y PDF).
2. PWA (instalable, shell offline).
3. Recordatorio diario por email si no has escrito (SMTP/proveedor).
4. Historial de ediciones de la frase del día.
5. Borrado de cuenta (GDPR).
6. Raciones sociales: enlace de solo lectura de la cápsula abierta.

## 8. Métricas de éxito

- Usuarios activos diarios y % de días completados por usuario (retención del hábito).
- % de usuarios que completan ≥ 300 días del año.
- Nº de cápsulas abiertas consultadas el 1 de enero (el «wow» del producto).
