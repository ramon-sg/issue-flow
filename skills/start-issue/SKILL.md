---
name: start-issue
description: |
  Empieza el trabajo en una issue del repo con `issue-flow`: detecta si ya hay
  trabajo (ramas, PRs, worktrees), crea o retoma la rama de la convención del
  repo en su worktree, publica un PR en draft que la cierra y deja la issue
  asignada. Funciona en local, en un worktree de `claude --worktree`, de Orca
  o de Paseo, y en la nube de Claude.
  Usar cuando: (1) El usuario pide empezar una issue, (2) Hay que dejar
  rastro visible de que una issue ya está tomada, (3) Hay que abrir el PR en
  draft antes de escribir código, (4) La sesión corre en un worktree o en la
  nube y hay que publicar su rama con la convención, (5) La sesión en la
  nube recibe `/start-issue <n>`.
argument-hint: "<número de issue> [--branch] [--resume <rama> | --new] [--yes]"
---

Responde al usuario en el idioma en que te escribe.

## Cómo se corren las herramientas

Corre `@ramon-sg/github-rest` y `@ramon-sg/issue-flow` con el ejecutor y la versión de `.agents/runner.json`: con `"runner": "bun"` (o sin `runner`), `bun x --bun <paquete>@<versión> <args>`; con `"node"`, `npx --yes <paquete>@<versión> <args>`. Abajo, `github-rest …` e `issue-flow …` abrevian ese comando.

# Empezar una issue

El flujo vive en `issue-flow issue start` (se corre con el ejecutor de `.agents/runner.json`). Lee el estado, no lo adivina: ramas,
PRs y worktrees de la issue en una sola pasada por REST. Correrlo dos veces
no duplica nada: la segunda vez retoma.

Desde una terminal, lo normal es `issue-flow issue start <n>`: crea el
worktree, publica el PR en draft y abre Claude ahí, con el nombre de la rama
y el pedido de resumir y planificar. Esta skill es para cuando el pedido
llega dentro de una sesión: corre lo mismo, pero sin abrir Claude, porque
una sesión no puede abrir otra en su pestaña.

El PR en draft es la señal pública de "esto ya lo tomó alguien"; no
significa que haya algo listo para revisar.

**El PR va en español** (título, cuerpo y commits), salvo que `project.md`
diga otro idioma en "Idioma". `issue-flow` usa el título de la issue (o
`start.prTitle`) y, para el cuerpo y el commit de inicio, `start.prBody` y
`start.commitMessage` de `.agents/flow.json`, que por defecto están en
español. Con `start.prLanguage`, el PR se abre como `Issue #<n>` y el
título lo pones tú en el Paso 5. Si `project.md` pide
otro idioma y esos textos no lo siguen, dilo en el resumen del Paso 2.

**Lo propio de este repo está en `project.md`**, en esta misma carpeta: qué
flujo sigue cada tipo de issue, cómo se busca la causa de un bug y cómo se
termina. Léelo en el Paso 5. Si no existe o sigue igual que la plantilla,
vale lo de esta skill.

## Paso 0: Confirmación

Nada se escribe (commit, push, PR, asignación) sin el OK explícito del
usuario. El resumen del Paso 2 enumera **todas** las acciones; el OK cubre
solo esas. "Continúa" u "ok" a otra cosa no cuenta.

Excepción: si los argumentos traen `--yes` (lo manda
`issue-flow issue start <n> --cloud`, donde el usuario ya confirmó en la
terminal, junto con `--resume <rama>` o `--new` si eligió), el Paso 0 se da
por confirmado y se salta el `--dry-run`.

**Con el label `autopilot`:** que la persona haya empezado la issue ya es el
OK de este paso. No esperes otro: sigue [`autopilot.md`](autopilot.md) desde
aquí hasta el final. Lo único que se pregunta es qué rama retomar, si hay
varias. Si el PR ya tiene trabajo, pasa por su «Al retomar» antes del Paso 5:
si la marca del PR dice que espera a la persona, muéstrale lo que espera y no
sigas hasta que responda. Si la issue lleva `needs-human`, no la empieces: la
trabaja una persona, y se dice.

**Sin usuario** (un turno sin supervisión): solo si `project.md` dice qué
label es el OK y la issue lo tiene. Sin eso, se detiene y lo dice.

## Paso 1: Dónde corre la sesión

```bash
echo "${CLAUDE_CODE_REMOTE:-}"
git rev-parse --abbrev-ref HEAD
[ "$(git rev-parse --path-format=absolute --git-dir)" = "$(git rev-parse --path-format=absolute --git-common-dir)" ] \
  && echo "checkout principal" || echo "worktree"
```

| Situación | Modo | Flags |
|---|---|---|
| `CLAUDE_CODE_REMOTE` es `true` | **Nube:** este mismo checkout | `--here` |
| Worktree recién hecho por `claude --worktree`, Orca o Paseo (rama `worktree-…` u otra sin commits ni push) | **Adoptar:** renombra la rama de este worktree | `--adopt` |
| Worktree de otra sub-issue de la misma issue madre, o de una tanda anterior de esta issue | **Worktree compartido:** este worktree cambia a la rama de la issue; exige que no haya cambios sin commitear | (ninguno) |
| Checkout principal, por defecto | **Worktree nuevo** en la carpeta de worktrees del repo, o el compartido si la familia de la issue ya tiene uno | (ninguno) |
| Checkout principal y el usuario pidió quedarse ahí | **Esta carpeta** cambia a la rama; exige árbol limpio | `--branch` |

**Worktree compartido.** Las sub-issues de una misma issue madre trabajan
en un solo worktree, con el nombre de la madre, cada una en su rama y con
su PR; también las tandas (`-2`, `-3`…) de una issue. `issue-flow` lo
decide solo: si ese worktree existe, lo cambia a la rama de la issue (una
rama nueva sale de `origin/<base>`, nunca de la rama anterior) en vez de
crear otro. Por eso, tras mergear una sub-issue, la siguiente empieza en
esta misma carpeta después de `/clear`. Si otra sesión lo está usando y se
corre desde otro lugar, la issue recibe un worktree propio.

En la nube **no se usa `gh pr` ni `gh issue`** (el proxy bloquea GraphQL):
`issue-flow` ya va por REST, y cualquier otra consulta también
(`github-rest` o `gh api`).

## Paso 2: Resumen

```bash
issue-flow issue start <n> --dry-run [--here | --adopt | --branch] [--resume <rama> | --new]
```

No crea ni cambia nada: solo actualiza las referencias a origin. `--here` y
`--adopt` no van con `--branch`, y `--adopt` no retoma otra rama: no va con
`--resume` ni `--new`. Muestra la
salida tal cual como el borrador a confirmar: issue, labels, rama (o lo que
encontró, si la issue ya se empezó), modo y acciones. Si se crea el PR,
suma a las acciones el resumen de la issue en su cuerpo (Paso 5).

- **Sale con error:** muestra el mensaje y detente. Las guardas son: issue
  cerrada o inexistente, árbol sucio con `--branch`, un worktree compartido
  con cambios sin commitear, un worktree que no se
  puede adoptar (ya tiene commits o está en origin) y un repo que no es el
  `origin` del checkout.
- **Avisos** (sin label de tipo, un bloque de rama que no valida, varias
  ramas): se muestran y se sigue.
- **Varias ramas:** el resumen las lista y propone una nueva. Pregunta cuál
  retomar y suma `--resume <rama>` o `--new` en el Paso 3.
- **Ya se empezó:** el resumen dice `Found:` y `Planned:` (en español, `Encontrado:` y
  `Planeado:`). La pregunta es
  si se continúa.
- **La issue sigue abierta y su PR ya se mergeó:** propone una tanda nueva
  en otra rama (`-2`, `-3`…); la rama exacta es la del resumen.
- **Worktree compartido:** `Mode:` (`Modo:`) dice `shared by the work of
  #<madre>` y las acciones nombran la rama que el worktree deja; si su PR ya
  se mergeó, también que se borra esa rama local. Va en el borrador a
  confirmar como las demás acciones.

## Paso 3: Ejecutar (solo tras el OK)

Con las mismas opciones del Paso 2:

```bash
issue-flow issue start <n> --yes --no-launch [--here | --adopt | --branch] [--resume <rama> | --new]
```

Con `timeout: 600000` en el Bash: en un worktree nuevo corre los pasos de
`worktrees.setup` de `.agents/flow.json`, que pueden instalar dependencias.
El PR se publica antes, así que si se corta igual queda el rastro público.

**Si el sandbox bloquea algo** (crear el worktree, instalar, Docker), no lo
reintentes de otra forma ni lo saltes: `issue-flow` deja escrito qué correr.
Muéstraselo al usuario para que lo corra en una terminal, y sigue cuando
diga que terminó.

En la nube, la última línea de la salida empieza con `Prompt:`: es el
pedido de la sesión (resumir la issue y planificar). Síguelo como si fuera
el pedido del usuario, sin esperar otra orden.

## Paso 4: Devolver el resultado

```text
PR draft:  <url>
Rama:      <rama>
Carpeta:   <ruta del worktree> | esta misma
Siguiente: <el primer paso del flujo del Paso 5>
```

- **Worktree nuevo:** la sesión de la issue se abre desde una terminal con
  `issue-flow issue start <n>`, que encuentra lo que se acaba de crear y
  abre Claude en el worktree con el nombre de la rama.
- **Esta carpeta o adoptar:** esta misma sesión ya está en la rama. Sugiere
  `/rename <rama>` y sigue acá.
- **Worktree compartido:** si es la carpeta de esta sesión, ya quedó en la
  rama nueva: sugiere `/rename <rama>` y sigue acá. Si es otra carpeta, la
  sesión se abre desde una terminal, como con un worktree nuevo.

Si se asignó la issue, dilo también.

**Con el label `autopilot` o `topic`, el trabajo se hace solo si la carpeta de
esta sesión quedó en la rama de la issue** (`git rev-parse --abbrev-ref HEAD`
es la de `Rama:`). Vale también el checkout principal, si la persona eligió
`--branch`. Si no quedó ahí, termina aquí: no sigas con el Paso 5 ni escribas
archivos, tampoco el de decisiones. Da el comando para la terminal, completo,
con el ejecutor y la versión:

```bash
issue-flow issue start <n>
```

Si vino de `/topics <id> --start`, es `issue-flow topics start <id>`.

## Paso 5: Qué sigue

Primero, el resumen en el PR. El cuerpo que deja `issue-flow` trae la URL
de la issue y `En progreso.`: cambia esa línea por lo que pide la issue en
una o dos oraciones, para que una persona sepa de qué va el PR sin abrirla.
Lenguaje llano, sin detalles de implementación, en el idioma del PR.

```bash
github-rest pr view <pr>
github-rest pr edit <pr> --body-file <archivo>
```

Si `.agents/flow.json` tiene `start.prLanguage` y el título del PR no está
en ese idioma, ponle uno en ese idioma que diga qué hace el PR:

```bash
github-rest pr edit <pr> --title "<título>"
```

Lo demás del cuerpo (`Closes`, la URL, la sesión de la nube) queda igual.
Si el cuerpo ya no dice `En progreso.` (alguien lo escribió, o se retoma un
PR con resumen), no lo toques. Lo cubre el OK del inicio: es parte de
publicar el PR, y en el Paso 2 se nombra junto al PR en draft.

**Con el label `topic`,** la issue sale de un tema, el de su última línea
(``Tema: `<id>` ``). Antes de escribir código:

- crea `docs/topics/decisions/<id>.md`, con el número de la issue y el del PR,
  y `Ninguna.` y `Ninguno.` en sus dos secciones. Si ya existe, suma el PR a
  `prs`. Anota ahí cada decisión apenas la tomes. El formato, también el de
  las concesiones y los stubs, está en `format.md` de la skill `topics`;
- lee el tema, y el `README.md` de su grupo si está en uno: «Ante la duda»
  dice qué pesa más, dónde buscar, qué no queda a medias y cuándo preguntar.

Antes de cada push, con todo commiteado, corre:

```bash
issue-flow topics check --committed
```

Después, lo que diga `project.md`. Sin nada propio, el primer paso sale del
tipo de rama de la issue, no del nombre de su label: es el que `issue-flow`
le dio a la rama, según `branch.types.labels` de `.agents/flow.json` (por
defecto `bug` → `fix`, `enhancement` → `feat`, `documentation` → `docs`,
`spike` → `spike`). Así un repo con `{"feature": "feat", "chore": "chore"}`
sigue la misma tabla.

| Tipo de rama | Primer paso |
|---|---|
| `fix` | Un test que reproduce el bug y falla por esa causa |
| `feat` que se describe en una frase | El primer test del comportamiento nuevo |
| `feat` con más de un paso o con dudas | Un plan con `planning`, si está instalada, en esta misma rama |
| `spike` | Las preguntas que tiene que responder, y el informe en el PR |
| `docs` | Editar |
| Otro (`chore`, `refactor`…) | Como `feat`: el primer test si cambia lo que se ve, o editar si no |
| Sin tipo | Pregunta qué tipo es antes de seguir |

Para dejar el PR listo sin mergearlo, `finish-pr`; para cerrarlo con merge,
`close-pr`. Después del merge,
`issue-flow worktree prune` borra el worktree con su Docker y sus puertos; si la sesión se abrió
con `issue-flow issue start`, lo ofrece al salir de Claude. Ninguno de los
dos lo borra mientras la issue madre tenga otras sub-issues abiertas: la
siguiente empieza en él.

Con `autopilot`, ese primer paso se hace sin esperar (salvo lo que diga «Al
retomar»), y el cierre es el
resumen de [`autopilot.md`](autopilot.md).

## Notas

- No corras `code-audit` justo después: el commit vacío no tiene diff.
- Nunca `--no-verify` ni `git push --force` en esta skill.
- Para revisar el PR de otra persona, `pr-worktree`, no esta skill.
