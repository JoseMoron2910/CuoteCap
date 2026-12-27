# prompt-00 · Cómo usar esta serie de prompts

> Instrucciones para el usuario humano y para el agente de código (Cline, Claude, Cursor…).

## Para el humano

1. **Un prompt = una fase = una conversación nueva.** Copia el contenido del prompt de la fase (`docs/prompts/prompt-0X-….md`) al chat del agente y trabájalo hasta cerrar sus criterios de aceptación.
2. Ejecuta las fases **en orden**: 01 fundación → 02 BD → 03 lógica del día → 04 Google auth → 05 API → 06 frontend → 07 despliegue.
3. Antes de empezar cada fase, elige el modo de ejecución que permita escribir archivos y correr comandos (en Cline: modo *Act*).
4. Verifica los criterios de aceptación del prompt **antes** de pasar a la siguiente fase. Si algo falla, pide al agente que lo corrija en la misma conversación.
5. Cada fase cierra con un commit: `feat(F0X): descripción`.

## Para el agente

- Los documentos de `docs/` son **la fuente de verdad**. Si un prompt los contradice, ganan los documentos; si el prompt calla, consulta el documento citado; si ambos callan, **pregunta antes de asumir**.
- Stack, estructura y convenciones están fijados en `docs/02-arquitectura-tecnologica.md` §2–§3: **no** añadas librerías, frameworks, TypeScript ni herramientas no listadas sin pedirlo.
- Idioma: código y comentarios en inglés estándar; UI y mensajes de usuario en español (doc 01 §6); commits en el formato de `docs/08-plan-de-fases.md` §2.
- No adelantes features de fases posteriores ni de la hoja de ruta (`docs/01-vision-y-alcance.md` §7). Scope creep = retraso.
- Ejecuta `npm test` y `npm run lint` después de cada cambio; se espera verde.
- Cuando termines una fase, repasa en voz alta el checklist de aceptación y marca qué está verificado y cómo.

## Plantilla de arranque de una conversación

```text
Lee y aplica docs/prompts/prompt-0X-<fase>.md en este repositorio.
 Trabaja hasta cumplir todos sus criterios de aceptación. Antes de
 escribir código, confirma qué documento(s) de docs/ aplican y haz un
 plan breve.
```
