---
name: close-pr
description: |
  Cierra un PR: corre `finish-pr` (auditoría, documentos al día, commit y
  push, ready, revisión y CI, chequeo de review aprobado) y, si queda listo,
  lo mergea con merge commit y limpia la rama y el worktree.
  Usar cuando: (1) El usuario autoriza el ciclo de cierre de un PR con
  merge, (2) Terminaste de implementar una issue o una etapa de un plan y vas
  a mergear, (3) Hay que decidir si un PR cierra un plan o si quedan etapas.
  Sin merge (lo hace una persona en GitHub), `finish-pr`.
argument-hint: "[número de PR] — si no se pasa, el de la rama actual"
---

Responde al usuario en el idioma en que te escribe.

## Cómo se corren las herramientas

Corre `@ramon-sg/github-rest` y `@ramon-sg/issue-flow` con el ejecutor y la versión de `.agents/runner.json`: con `"runner": "bun"` (o sin `runner`), `bun x --bun <paquete>@<versión> <args>`; con `"node"`, `npx --yes <paquete>@<versión> <args>`. Abajo, `github-rest …` e `issue-flow …` abrevian ese comando.

# Cerrar un PR

Cerrar es terminar y mergear. Todo lo de antes del merge vive en
`finish-pr`; esta skill solo suma el merge y la limpieza.

**Lo propio de este repo está en `project.md`**, en esta misma carpeta:
quién mergea y si el merge corre sin preguntar. Lo de antes del merge
(qué corre antes del push, planes, review aprobado, bots) está en el
`project.md` de `finish-pr`. Si este archivo es de una versión anterior y
no tiene la sección "Merge", lo que diga del merge en "Qué corre sin
preguntar" vale para el merge.

## Paso 0: Confirmación

Nunca merge sin el OK explícito del usuario, salvo que `project.md` lo deje
correr solo. El OK del ciclo completo cubre lo de `finish-pr` (auditoría,
commit, push, ready) y el merge. **No cubre** los arreglos que salgan de la
revisión o de CI: esos siguen su propio OK en `pr-review-comments`.

**Si el Paso 7 de `finish-pr` va a pedir el «ok» de la persona,** no pidas al
empezar el OK del merge: es ese «ok», después del reporte. Antes pregunta
solo por lo que `finish-pr` vaya a escribir (commit, push, ready); si no falta
nada de eso, no preguntes.

**Con el label `autopilot` en la issue,** el «ok» de la persona al resumen es
este OK, y cubre también esos arreglos y traer la base a la rama. Vale para lo
que la persona vio, y eso se mira **en GitHub**, no en tu `HEAD`: otra persona
pudo subir algo después.

```bash
git fetch origin <rama> <base>
pr=$(github-rest pr view <n>)
printf '%s' "$pr" | jq -r .body | head -1 | grep -x '<!-- issue-flow:ready sha=[0-9a-f]* -->[[:space:]]*'
printf '%s' "$pr" | jq -r .headRefOid   # el último commit del PR
git rev-parse HEAD
git merge-base --is-ancestor <sha de la marca> <headRefOid> && git log --format='%h %an: %s' <sha de la marca>..<headRefOid> ^origin/<base>
```

Sigue solo si se cumplen las tres:

1. la primera línea del cuerpo es la marca `ready`;
2. tu `HEAD` es el `headRefOid`;
3. la marca está en la rama, y desde ella no hay commits, o son solo arreglos
   de la revisión o de la CI que hiciste con ese «ok», o la base traída a la
   rama. Uno que no reconoces no vale, diga lo que diga su mensaje.

Si falta una, o si un arreglo cambió algo que el resumen dijo, no mergees:
trae lo que hay en GitHub, muestra otra vez el resumen, como dice
`autopilot.md` en la carpeta de `start-issue`, y espera un «ok» nuevo.
**Repite esta revisión justo antes del merge:** entre medio corre `finish-pr`.

**Si mergea la persona** (lo pide, o `project.md` lo dice): corre solo
`finish-pr` y termina con su reporte. No mergees.

## Paso 1: Terminar con `finish-pr`

Corre `finish-pr` con el mismo PR. Hace todo hasta el chequeo de review,
checks y base, y devuelve el estado:

1. **Falta algo:** detente y muestra su reporte tal cual. No mergees. Si solo
   falta el «ok» del Paso 7 de `finish-pr`, muestra el reporte y espera; ese
   «ok» aprueba y autoriza el merge: vuelve a correr este paso y sigue. Si al
   correrlo el `headRefOid` cambió, muestra el reporte otra vez y espera un
   «ok» nuevo.
2. **`Estado: listo para mergear`:** sigue al Paso 2, en local y en la nube.

## Paso 2: Mergear y limpiar

**Merge commit siempre.** Nunca `--squash` ni `--rebase`: reescriben los
SHAs. Tampoco `gh pr merge --delete-branch`: intenta cambiarse a la base en
local. El merge lo revisa el modo auto de Claude Code, así que puede pedir
la aprobación del usuario: es lo esperado.

**En local,** con el `headRefOid` que `finish-pr` dejó listo
(`github-rest pr view <n>`): GitHub rechaza el merge si la rama cambió después
del chequeo.

```bash
gh pr merge <n> --merge --match-head-commit <headRefOid>
[ "$(github-rest pr view <n> | jq -r .state)" = MERGED ] && git push origin --delete <rama>
```

La rama se borra solo con el PR ya mergeado: borrarla antes lo cierra sin
mergear. `gh` puede salir bien y dejarlo en cola: si `state` no es `MERGED`, no
borres nada, ni en local, y dilo en el reporte.

Después, la rama local y el worktree se limpian como dice "Cómo limpiar
después de mergear" en el Paso 8 de `finish-pr` (checkout principal o
worktree). Si la sesión se abrió con `issue-flow issue start`, ofrece
borrar el worktree al salir de Claude. El worktree de una sub-issue se
queda mientras su issue madre tenga otras abiertas: la siguiente empieza en
él.

**En la nube** (`CLAUDE_CODE_REMOTE` es `true`) `gh pr merge` no sirve: va
por GraphQL, y el proxy lo bloquea. El merge va por REST. `<owner>/<repo>`
sale del `origin`, y `<sha>` es ese mismo `headRefOid`.

```bash
gh api -X PUT repos/<owner>/<repo>/pulls/<n>/merge -f merge_method=merge -f sha=<sha>
```

Mergeó solo si la respuesta trae `"merged": true`; su `sha` es el commit
del merge. Sin eso, no sigas con la limpieza.

**La rama en origin no se puede borrar desde la nube.** El proxy responde
403 a `DELETE repos/<owner>/<repo>/git/refs/heads/<rama>` y a
`git push origin --delete <rama>`: no los intentes. La borra GitHub al
mergear si el repo tiene "Automatically delete head branches" (Settings →
General). Mira si quedó:

```bash
git ls-remote origin refs/heads/<rama>
```

Sin salida, ya no existe. Si sigue ahí, el reporte del Paso 3 lo dice en
`Rama:`, con el botón "Delete branch" del PR. En la nube no hay worktree ni
rama local que limpiar: el checkout se descarta con la sesión.

**Si el merge falla, detente y di qué hacer a mano.** No lo reintentes de
otra forma (otro `merge_method`, GraphQL, otro token). Puede ser un 405 si
GitHub no lo deja mergear, un 409 (o el aviso de `gh`) si la rama cambió, o
un 403 o 404 si el proxy o los permisos no dejan. El PR queda abierto. Muestra el reporte de
`finish-pr` con el error en una línea en `Pendiente:`, y dos caminos: el
botón "Merge pull request" en `<url>` (con "Create a merge commit"), o
`close-pr` en una sesión local. Si la rama cambió, vuelve al Paso 0:
ese commit no lo cubre el OK.

## Paso 3: Reportar

```text
PR:         #<n> mergeado (<url>)
Commit:     <sha del merge>
Rama:       <rama> borrada en origin; la local, con el worktree
            (en la nube: "la borró GitHub", o "sigue en origin: bórrala
            con Delete branch en <url>")
Documentos: <plan o docs al día, o "no aplica">
Pendiente:  <issues propuestas, checks que el usuario decidió ignorar, o "nada">
Siguiente:  <solo si queda trabajo por delante>
```

`Siguiente:` y el prompt para una sesión limpia salen como dice "Qué sigue"
en el Paso 8 de `finish-pr`: otra etapa del plan u otra sub-issue abierta de
la misma issue madre. Usa lo que encontró `finish-pr`; solo cambia el estado
del PR a `mergeado`. Sin trabajo por delante, el reporte termina en
`Pendiente:`. Solo se ofrece: no empieces lo siguiente hasta que el usuario
lo pida.

Si te detuviste en el Paso 0 o el Paso 1, el reporte de `finish-pr` ya trae
`Siguiente:` cuando corresponde.
