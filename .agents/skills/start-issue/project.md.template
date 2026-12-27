# start-issue en este repo

Lo propio de este repo para la skill `start-issue`. Este archivo es del repo:
edítalo; las actualizaciones de la skill no lo tocan. Lo que dejes como está
usa lo que dice la skill.

La rama, la base, la carpeta de worktrees y los pasos de setup no van acá:
son de `.agents/flow.json`.

## Idioma

El PR (título, cuerpo y commits) va en español.

<!-- Si va en otro idioma, cámbialo acá (por ejemplo "en inglés") y también
`start.prBody` y `start.commitMessage` en `.agents/flow.json`, que son los
textos que usa `issue-flow` al publicar el PR, y pon `start.prLanguage` (por
ejemplo "English") para que el PR no copie el título de la issue. Si el agente
tiene bloqueado `flow.json`, propone el texto exacto y lo edita la persona. -->

## Sin usuario

Ningún label es el OK: toda issue la empieza una persona.

<!-- Si un turno sin supervisión puede tomar issues, el label que hace de OK
(por ejemplo `auto`) y qué pasa con el resumen (va al cuerpo del PR). -->

## Qué flujo sigue cada issue

El de la skill.

<!-- Cuándo va directo y cuándo con plan, por ejemplo:
Va directo solo si se cumplen las tres: puedes señalar la línea que falla
(o el lugar del cambio), el arreglo cabe en un archivo más su test, y la
issue tiene uno o dos criterios. Si falta una, va a plan.

| Tipo de rama | Flujo | Primer paso |
|---|---|---|
| `fix` con causa clara | Directo | Un test que reproduce el bug |
| `feat` con más de un paso | `planning` con `type: feature` | Conversar y escribir el plan |
-->

## Autopilot

Las fuentes para decidir son las que nombra `autopilot.md`: `CLAUDE.md`,
`README.md` y `docs/`. Las pruebas son las de «Antes del push» en el
`project.md` de `finish-pr`.

Para ver un cambio: lo que diga el `README.md` del repo.

<!-- Dónde están las decisiones, el plan y las reglas de diseño de este repo,
y cómo mirar un cambio con los ojos: el comando que levanta la app, la
dirección y con qué usuario de prueba se entra. -->

## Encontrar la causa de un bug

El de la skill: reproducirlo antes de arreglarlo.

<!-- Los pasos de este repo, por ejemplo: reproducir, seguir hacia atrás
hasta donde nace el valor malo, una hipótesis a la vez, buscar el mismo
error en otro lugar, y tres arreglos fallidos pasan a plan. -->

## Terminar

`close-pr`, que termina el PR con `finish-pr` y lo mergea. Si el merge lo
hace una persona en GitHub, `finish-pr`.

<!-- Lo que se hace antes de pedir revisión, por ejemplo: la suite del
paquete con su salida en el cuerpo del PR, un `code-audit`, cada hallazgo
CRITICO o MAYOR arreglado con un test que falla primero. -->
