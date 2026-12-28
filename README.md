**Español** · [English](README.en.md)

# issue-flow

Flujo de trabajo de issue a PR para cualquier repo, en local y en las sesiones de Claude en la nube: nombra la rama de cada issue, crea su worktree con puertos y Docker propios, abre el PR en draft y limpia cuando se mergea. Trae las skills que usan ese flujo.

> **Instalar en un repo:** `agent-kitchen apply`, que instala este flujo con sus skills, las skills generales, `agent-cloud-kit` y `claude-repo-guard`, y los actualiza ([agent-kitchen](https://github.com/ramon-sg/agent-kitchen)). El paquete es `@ramon-sg/issue-flow` y el comando, `issue-flow`; sin el scope, `issue-flow` en npm es otro paquete.

## Qué va a tener

- **`issue-flow apply|doctor`:** deja como lo pide su versión, y revisa, lo que el flujo deja en el repo: `.agents/flow.json` con sus recetas, las dependencias y los hooks. Los corre `agent-kitchen`.
- **`issue-flow issue branch <n>`:** propone la rama de una issue (con Claude por defecto, o desde el título). Con `--missing`, agrega el slug de rama a todas las issues abiertas que no lo tienen.
- **`issue-flow labels sync`:** crea en GitHub los labels que el flujo espera y le faltan al repo: los de tipo, `P1` a `P4` y los de los temas, con los mismos colores en todos los repos.
- **`issue-flow issue start <n>`:** crea la rama y el worktree, hace el commit inicial, abre el PR en draft, asigna la issue y abre Claude. Con `--cloud`, lo hace en una sesión en la nube.
- **`issue-flow worktree setup|teardown|ports|cleanup|prune`:** prepara y limpia cada worktree con los pasos del repo, le da un bloque de puertos y borra los worktrees con el PR cerrado.
- **`issue-flow pr worktree <n>`:** abre un PR en su propio worktree, en la rama del PR, para revisarlo sin soltar lo que estás haciendo.
- **`issue-flow pr mark ready|blocked|clear`:** pone o quita en un PR la marca de que te espera.
- **`issue-flow topics list|creatable|start|concessions|decisions|check`:** planea en temas cortos que varios agentes trabajan en paralelo, y revisa que cada uno deje escritas sus decisiones.
- **`issue-flow adapter setup|issue|archive`:** lo que corren Orca y Paseo al crear o borrar un worktree.
- **`issue-flow session`:** el hook `SessionStart`; en la nube llama a [`agent-cloud-kit`](https://github.com/ramon-sg/agent-cloud-kit).
- **`issue-flow hook worktree-create|worktree-remove`:** los hooks `WorktreeCreate` y `WorktreeRemove` de Claude Code, para `claude --worktree`.
- **Skills:** `github-issues`, `start-issue`, `topics`, `finish-pr`, `close-pr`, `pr-review-comments` y `pr-worktree`.

## Nombre de la rama

```sh
issue-flow issue branch 42 57           # propone la rama de cada issue, sin escribir nada
issue-flow issue branch --missing       # la de cada issue abierta sin bloque, y lo agrega tras confirmar
issue-flow issue branch --missing --dry-run --json
```

La issue guarda solo el slug, en un bloque así:

```markdown
**Slug de rama**
`cart-total-with-credit`
```

El número es el de la issue y el tipo sale de las labels (o, si no hay, del prefijo del título: `bug:` da `fix`). Así el cuerpo se escribe antes de que la issue tenga número, de una sola vez, y no queda viejo si cambia el label o la plantilla. Es lo mismo que hacen GitHub, GitLab y Linear: la rama se calcula al crearla.

La rama se arma con la plantilla del repo y el slug sale, en este orden:

1. **Del bloque "Slug de rama"** de la issue.
2. **Del bloque antiguo "Rama sugerida"**, con la rama completa (`fix/42-cart`), si es `<prefijo>/<n>-<slug>` de esa issue. Se usa tal cual, así las issues de antes siguen funcionando; nunca se escribe.
3. **De Claude** (`claude -p`, una sola llamada para todas las issues): Claude propone el slug en inglés y, si la issue no tiene tipo, lo elige de la lista del repo. Su respuesta se valida.
4. **Del título**, si Claude no está, falla o responde algo que no sirve.

`--missing` agrega el bloque "Slug de rama" después del primer párrafo de cada issue abierta sin bloque (ni nuevo ni antiguo), solo con `--yes` o si respondes que sí en la terminal; `--dry-run` nunca escribe. Como solo guarda el slug, no usa el tipo que elegiría Claude: muestra la rama que dará la issue y avisa de las que no tienen label de tipo.

## Empezar una issue

Las cuatro formas de empezar una issue (terminal, la skill en una sesión, la nube de Claude, Orca y Paseo), paso a paso: [docs/flujos.md](docs/flujos.md).

```sh
issue-flow issue start 42              # worktree en .claude/worktrees/, PR en draft y Claude
issue-flow issue start 42 --dry-run    # el resumen, sin cambiar nada (solo hace git fetch)
issue-flow issue start 42 --yes --no-launch   # lo que corre la skill después de tu OK
issue-flow issue start 42 --plan       # una línea JSON con la rama y el pedido, sin efectos
```

Qué hace, en orden:

1. **Lee la issue y su trabajo:** se detiene si la issue está cerrada; hace `git fetch` y lee con [`github-rest`](https://github.com/ramon-sg/github-rest) sus PRs y ramas, en GitHub y en esta máquina.
2. **Elige la rama:**
   - **Sin ramas vivas:** crea una nueva, con el nombre de `issue branch`. Si ese nombre ya se usó en una tanda mergeada, le suma `-2`, `-3`…
   - **Con una:** la retoma.
   - **Con varias:** en la terminal te pregunta cuál seguir. Con `--yes` hay que elegir con `--resume <rama>` o `--new`.
3. **Muestra un resumen y pregunta `[s/N]`.** Una respuesta vacía es no. Con `--lang en` la pregunta es `[y/N]`; en los dos idiomas se acepta `s`, `si`, `sí`, `y` y `yes`.
4. **Crea lo que falta:**
   - el worktree, o con `--branch` la rama en este checkout;
   - el commit vacío con `[skip ci]`, el push y el PR en draft;
   - reabre el PR cerrado de una rama que se retoma, y te asigna la issue;
   - si el PR retomado tiene otro título que el que le pondría hoy (la issue se renombró, o cambió `start.prTitle`), el resumen muestra los dos y lo actualiza.

   Las sub-issues de una misma issue madre comparten un worktree, con el nombre de la madre, cada una en su rama y con su PR; también las tandas (`-2`, `-3`…) de una issue. Si ese worktree existe, `issue start` lo cambia a la rama de la issue (una nueva sale de `origin/<base>`) en vez de crear otro: no puede tener cambios sin commitear, y la rama que deja se borra solo si su PR se mergeó. Corrido dentro de él, cambia de rama aunque haya una sesión abierta, así la siguiente sub-issue empieza ahí mismo después de `/clear`. Desde otro lugar, un worktree que otra sesión está usando no se toca y la issue recibe el suyo.

   El PR dice `Closes #n`, o `Part of #n` si la issue tiene otra rama viva; en ese caso los otros PRs abiertos que la cerraban también pasan a `Part of`. El worktree recibe los archivos ignorados que lista `.worktreeinclude` (credenciales, por ejemplo), como `claude --worktree`.

5. **Abre Claude en la misma terminal** con un pedido y el color de la prioridad.
   - Cada rama guarda su sesión, así que empezar otra vez la retoma.
   - Mientras Claude corre, el worktree queda bloqueado (`git worktree lock`). Si el bloqueo es de un `issue-flow` que ya no corre, lo toma.
6. **Al salir de Claude:**
   - Si el PR se mergeó y no queda trabajo sin pushear, ofrece borrar el worktree y la rama. Si la issue madre tiene otras sub-issues abiertas, deja el worktree y dice con qué comando empieza la siguiente en él.
   - Si no, dice cómo retomar. El comando repite cómo lanzaste `issue-flow`: si fue con `bun run issue:start:free 42`, ese mismo es el que te sugiere, y no `issue-flow issue start 42` (ver [Idioma y mensajes finales](#idioma-y-mensajes-finales)).

**Permisos:** si el repo tiene [`claude-repo-guard`](https://github.com/ramon-sg/claude-repo-guard), Claude se abre en modo auto con su contexto (lo mismo que `claude:auto`). Con `--ask-permissions` se abre con tus settings, con `--free` sin sandbox ni preguntas (como `claude:free`), y con `--free --no-repo-deny` también sin los `deny` del `.claude/settings.json` del repo, que vuelven al salir ([qué quita cada modo](docs/flujos/terminal.md#opciones)). Sin `claude-repo-guard`, se abre con tus settings. `--plan` devuelve esos mismos argumentos en `claudeArgs`. El atajo es `npm run issue:start:free 42`. Con npm, las opciones van después de `--` (`npm run issue:start -- 42 --free`); con pnpm, bun o yarn no hace falta. La tabla de cada administrador está en [Flujos](docs/flujos.md#administradores). `issue-flow issue start --help` explica cada opción.

**Credenciales de git:** el fetch y el push nunca piden usuario y contraseña en la terminal. Si git no tiene credenciales de GitHub, `issue-flow` lo dice y, en una terminal, ofrece ejecutar `gh auth setup-git` (git pasa a usar tu sesión de `gh`) y lo intenta de nuevo. En la nube no hace falta: el proxy autentica a git.

### Con la nube y con otras herramientas

```sh
issue-flow issue start 42 --cloud      # confirma acá y abre una sesión de Claude en la nube
issue-flow issue start 42 --here       # dentro de esa sesión: empieza la issue en este checkout
issue-flow issue start 42 --teleport   # trae al worktree la sesión de la nube anotada en el PR
issue-flow issue start 42 --adopt      # dentro de un worktree que creó Orca o Paseo
```

- **`--cloud`** lee la issue, muestra el resumen y pregunta, igual que en local. Después corre `claude --cloud "/start-issue 42 --yes"` desde el checkout principal, sin crear rama ni PR acá: los crea la sesión con `--here`. Si la issue tiene varias ramas, le pasa la elegida con `--resume <rama>` o `--new`. Se detiene si la rama ya está abierta en un checkout o existe solo en local, porque la nube no la vería.
- **`--here`** es para la skill dentro de una sesión en la nube. Deja este checkout en la rama (desde `origin/<base>`, o desde `origin/<rama>` si ya existe), hace el commit vacío, el push, el PR en draft y la asignación, y no abre Claude. Si corre en una sesión (`CLAUDE_CODE_REMOTE_SESSION_ID`), anota su link en el cuerpo del PR (`Cloud session: …`); queda una sola línea, la de la última sesión. Termina con una línea `Prompt: …` que la skill sigue. Se detiene si hay cambios sin commitear: no hace stash.
- **`--teleport`** retoma como siempre (worktree, PR) y abre `claude --teleport` con la sesión anotada en el PR, o con la lista de sesiones si no hay ninguna. Sin `--teleport`, retomar abre la sesión local y el resumen avisa si hay una en la nube.
- **`--adopt`** usa el worktree donde se corre, que creó otra herramienta. No pregunta ni abre Claude. Renombra su rama a la de la issue y publica; si la rama ya lleva el número de la issue (`fix/42-mi-nombre`), la deja como está. Si el worktree ya está en una rama viva de la issue, la retoma. Si no, solo adopta un worktree recién creado: se detiene si su rama está en origin, tiene commits propios o hay cambios sin commitear, o si la issue ya tiene su rama en otro lado.

## Idioma y mensajes finales

Lo que `issue-flow` imprime en la terminal, `--help` incluido, sale **en español por defecto**. El idioma se elige con lo primero que exista:

1. La opción `--lang es|en`, válida en cualquier subcomando.
2. La variable `ISSUE_FLOW_LANG=es|en` (vacía cuenta como si no existiera).
3. `es`.

`LANG` y `LC_ALL` **no** se leen: en macOS suelen ser `en_US.UTF-8` aunque hables español. Un valor desconocido es un error de uso (sale con 2 y muestra los valores válidos).

```sh
issue-flow --lang en issue start 42    # una sola vez, en inglés
export ISSUE_FLOW_LANG=en              # siempre, en este shell
```

Solo cambia la terminal. Lo que se escribe en GitHub (el commit inicial, el cuerpo del PR, los comentarios, los labels) y lo que se lee de ahí no cambia, y `--json` tampoco: sus claves y sus textos son siempre los mismos.

**Mensajes finales.** Lo que cierra `issue start` y `pr worktree` (sesión guardada, PR mergeado, listo para entrar, o el error que lo cortó) sale como un bloque corto: una marca de estado (`[ok]`, `[!]` o `[?]`), los datos (rama, PR) y, solo en su línea, el comando para copiar. Junto al bloque aparece Kuro, la mascota del proyecto, pero solo si la salida es una terminal. En un pipe, en CI o con `art: false` en `.agents/flow.json`, sale el mismo bloque sin el dibujo. Hay color solo en una terminal, y `NO_COLOR` lo apaga.

**Comando para retomar.** Repite la forma en que lanzaste `issue-flow`, para que lo copies tal cual:

| Lo lanzaste con                                                | Te sugiere                                                                                          |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `bun run issue:start:free 34`                                  | `bun run issue:start:free 34`                                                                       |
| `npm run issue:start:free 34`                                  | `npm run issue:start:free 34` (con otras opciones, `npm run issue:start:free -- 34 --no-repo-deny`) |
| `pnpm issue:start:free 34`                                     | `pnpm issue:start:free 34`                                                                          |
| `yarn issue:start:free 34`                                     | `yarn issue:start:free 34`                                                                          |
| `bun x --bun @ramon-sg/issue-flow@<v>` (con Node, `npx --yes`) | `bun x --bun @ramon-sg/issue-flow@<v> issue start 34` (con Node, `npx --yes`; el de `runner.json`)  |

La forma de script solo se usa con los scripts que instala `apply` (`issue:start` y `issue:start:free`); un script ajeno que llame a `issue-flow` cae a esa misma forma con el ejecutor (sin `runner.json`, a `issue-flow issue start <n>`). Se repiten las opciones que definen cómo corre la sesión (`--free`, `--ask-permissions`, `--no-repo-deny`, `--namer`, `-R`, y `--lang` si lo pasaste como opción) y no las de una sola vez (`--new`, `--branch`, `--yes`, `--dry-run`, `--resume`, `--no-launch`, `--plan`).

## Worktrees: preparar, limpiar y borrar

```sh
issue-flow worktree setup              # corre los pasos de preparación en este worktree
issue-flow worktree setup --only deps  # uno solo
issue-flow worktree teardown           # sus pasos de limpieza, sus puertos y su Docker
issue-flow worktree ports [--next]     # el primer puerto de su bloque, o lo pasa al siguiente
issue-flow worktree cleanup            # el Docker de los worktrees que ya no existen
issue-flow worktree prune              # borra los worktrees cuyo PR se mergeó o se cerró, y pone al día la base local
```

Lo propio de cada repo (instalar, armar la base, levantar Docker) son **pasos** en `worktrees` de `.agents/flow.json`; `issue-flow` solo los corre:

```json
{
  "worktrees": {
    "setup": [
      { "name": "deps", "run": "npm ci", "trusted": true, "once": true },
      { "name": "env", "run": "cp -n .env.example .env" }
    ],
    "teardown": [
      {
        "name": "docker",
        "run": "docker compose -p acme-dev-$ISSUE_FLOW_DOCKER_SUFFIX down -v"
      }
    ],
    "ports": true,
    "dockerProjects": ["acme-dev"]
  }
}
```

- **Cuándo corren:** `issue start` corre el `setup` en cada worktree nuevo, después de copiar `.worktreeinclude`. El hook `session` lo corre al abrir Claude en un worktree. El `teardown` corre antes de borrar un worktree, con `prune` o al limpiar después del merge.
- **De dónde salen:** del `.agents/flow.json` de `origin/<base>`, nunca del worktree. Así una rama no puede sumar comandos a su propio setup, y un checkout principal que quedó atrás no deja al worktree sin su `install`. Si los pasos del checkout principal son otros, `issue-flow` lo avisa. Sin `origin/<base>`, o si ahí el archivo no es válido, usa los del checkout principal. Sin pasos, `worktree setup` e `issue start` dicen de qué archivo los leyeron. En la nube no hay otro checkout: ahí la config es la de la rama de la sesión. El teardown sigue usando la config del checkout principal.
- **Pueden correr más de una vez:** `issue start` y el hook `session` corren el `setup` del mismo worktree, así que un paso sin `once` tiene que poder repetirse.
- **`trusted`:** el paso corre solo si el código del worktree está en `origin/<base>` y no tiene cambios. Es para un install, que corre los scripts de `package.json` de esa rama. En la nube corre siempre, porque la máquina es descartable.
- **`once`:** el paso no se repite una vez que funcionó (deja una marca en el git dir del worktree).
- **Variables de cada paso:** `ISSUE_FLOW_WORKTREE`, `ISSUE_FLOW_MAIN_ROOT`, `ISSUE_FLOW_DOCKER_SUFFIX` y, con `ports`, `ISSUE_FLOW_PORT_BASE`.
- **Puertos:** cada worktree recibe un bloque fijo. Sale de un hash de la máquina y la carpeta, salta los bloques donde algo escucha o que otro worktree de la máquina registró, y queda guardado. macOS usa la primera mitad del rango y el resto la segunda, así un worktree de la laptop no choca con uno del servidor que Orca reenvía.
- **Docker:** el proyecto de Compose de cada worktree es `<prefijo>-$ISSUE_FLOW_DOCKER_SUFFIX`. `cleanup` borra contenedores, volúmenes y redes de los proyectos con un prefijo de `dockerProjects` cuya carpeta ya no es un checkout. Nunca toca uno sin sufijo, el del checkout principal.
- **Apps:** el `teardown` detiene los procesos que escuchan en un puerto del bloque y corren dentro del worktree (TERM a su grupo y, a los 5 segundos, KILL). Nunca toca uno de afuera. Necesita `lsof`.
- **`prune`** pregunta antes de borrar. Nunca toca un worktree con cambios, con commits sin pushear o bloqueado por una sesión de Claude, y revisa cada uno otra vez justo antes de borrarlo. Tampoco borra el de una sub-issue mientras su issue madre tenga otras abiertas, porque lo comparten, y dice por qué.

Los nombres de Docker y los bloques de puertos salen iguales que en los repos anteriores que ya usan estos nombres.

## Revisar un PR: `issue-flow pr worktree`

```sh
issue-flow pr worktree 42               # crea (o reusa) .claude/worktrees/pr-42 en la rama del PR
issue-flow pr worktree 42 -- claude     # y corre el comando ahí; con `--` solo, abre Claude
issue-flow pr worktree 42 --no-setup    # sin los pasos de setup
```

- La rama sigue a `origin`, así que lo que commiteas y pusheas actualiza el PR. Si ya tienes la rama en local, avanza a la de origin cuando puede y avisa si no.
- Copia `.worktreeinclude` y corre el `setup`, pero salta los pasos `trusted`: el código del PR todavía no está en la rama base. Dice qué correr cuando lo revisaste.
- Nunca toca el checkout principal: si la rama está abierta ahí o en otro worktree, se detiene. Un PR de un fork no se abre, porque su rama no está en origin.
- Se borra con `issue-flow worktree prune` cuando el PR se mergea o se cierra, como cualquier worktree.

## La marca de un PR: `issue-flow pr mark`

```sh
issue-flow pr mark ready     # terminó y espera tu «ok»
issue-flow pr mark blocked   # no puede seguir sin ti
issue-flow pr mark clear     # quita la marca
```

- La escribe en el cuerpo del PR abierto de la rama, con el commit del PR: un push posterior la deja sin efecto. El resto del cuerpo no cambia.
- `ready` corre antes `topics check --committed --strict`, y si falla no marca.
- `ready` pide que `HEAD` sea el commit del PR en GitHub: antes hay que hacer push. `blocked` no: marca el commit que está en GitHub y avisa si `HEAD` es otro commit.
- Si la rama tiene varios PR abiertos, marca el más nuevo y nombra los otros.
- La marca es la primera línea del cuerpo y solo ahí cuenta; en cualquier otra parte es texto. Si alguien escribe encima, deja de contar y el siguiente `pr mark` la pone de nuevo.

## Temas: `issue-flow topics`

Un tema es un trabajo corto, escrito en unas diez líneas en `docs/topics/`, del que después sale una issue. Un grupo es una carpeta de temas con un objetivo. Sirven para planear mucho de una vez, que varios agentes avancen en paralelo y que cada decisión quede escrita. La skill `topics` los arma contigo (`/topics new`) y su [`format.md`](skills/topics/format.md) trae el formato completo, con ejemplos.

```sh
issue-flow topics list [<grupo>] [--json]     # los temas y en qué está cada uno
issue-flow topics creatable <id>              # si se puede crear su issue y, si no, por qué
issue-flow topics start <id> [--free]         # crea la issue si falta y la empieza
issue-flow topics concessions [--due] [--json] # lo entregado a medias; con --due, lo que ya toca retomar
issue-flow topics decisions <id> --json       # lo que se decidió en un tema, como datos
issue-flow topics check [--committed] [--strict] [--pull-request <n>] [<rama>...]
issue-flow topics setup [--dry-run] [--json]  # deja el repo listo para los temas
issue-flow topics register [--dry-run] [--json] # anota dónde está el repo en este equipo
issue-flow pr mark ready|blocked|clear        # la marca del PR que espera a la persona
```

- **El estado no se escribe en ningún archivo:** sale de las issues (label `topic` y una última línea ``Tema: `<id>` ``) y de los PR. Los temas se leen de la rama base de `origin`.
- **`start`** crea la issue con `claude -p "/topics <id> --create"` en el checkout principal y la empieza como `issue start`, con Remote Control: en el teléfono la sesión se llama como el tema. Para crearla pide `claude-repo-guard` o `--free`. Solo se salta la pregunta con la issue que acaba de crear; si ya existía, pregunta antes. No empieza una con `needs-human`.
- **Un tema de otro repo** (`Repo: acme/api`) se crea y se empieza igual, desde el repo principal: `start` busca la copia de ese repo en este equipo (la que anotó [`topics register`](#dónde-está-cada-repo-topics-register)) y trabaja ahí, con su configuración, su rama base y sus permisos. En el checkout del repo principal no escribe nada.
  - Esa copia necesita `.agents/flow.json`. Para crear la issue pide además issue-flow 0.9.0 o posterior con su skill `topics`, `docs/topics/` en su rama base (`topics setup`), el label `topic` (`issue-flow labels sync`) y `claude-repo-guard` o `--free`; si falta algo, dice qué hacer.
  - Claude recibe ahí el texto del tema y de su grupo, y los temas que esperaba, en un archivo privado dentro de `.git`, que se borra al terminar.
  - No crea la issue, y `creatable` lo dice, si ese repo lo ve más gente que el principal (público, interno, privado) o si no se puede leer quién lo ve: publicaría el texto del tema. Planéalo en un grupo de ese repo. Una issue que ya existe sí se empieza.
- **`--json`** es lo que lee un panel. El de `list`, `concessions` y `decisions` lleva `dataVersion: 3`; el de `setup` y `register` no. En `list`, cada PR de un tema trae su rama (`branch`), `updatedAt` y `mergedAt` (`null` si no se ha mergeado).
- **`decisions <id> --json`** entrega `{ dataVersion, topic, source, decisions }`, con cada decisión como `{ title, risk, decidedBy, source, discarded, text }` (`risk` y `discarded` pueden ser `null`). Lee `docs/topics/decisions/<id>.md` en el repo donde se trabaja el tema: en la rama de su PR abierto, el actualizado más recientemente si hay varios (`source: "branch"`), o en la rama base (`source: "base"`): la rama donde se mergeó su último PR, si todavía existe; si no, o si GitHub no entrega todos los PR cerrados, la configurada (en otro repo, la que configure su copia en este equipo y, sin ella, la de por defecto). Sin archivo, `decisions` va vacío; sale con 1 si no puede leer la rama, si GitHub no entrega todos los PR abiertos o si el `flow.json` de esa copia no se puede usar.
- **`check`** revisa la forma de los temas y lo que la rama de un tema tiene que traer: sus decisiones, sus concesiones y los stubs conectados. Sin `--committed` lee el disco; con él, `HEAD`. Sin `--strict`, si no puede leer git o GitHub avisa y sigue. Las dependencias que revisa son las de `package.json`: en otros lenguajes, agrega su manifiesto (`**/go.mod`, `**/pyproject.toml`…) a `topics.decisionPaths`, sin quitar las rutas de por defecto.
  - También falla si la rama cambia un tema cuyo `Repo` lo ve menos gente que este: el archivo publicaría su nombre. Si no puede ver el otro repo, solo avisa, también con `--strict`.
- **Autopilot:** una issue con el label `autopilot` la trabaja el agente sin preguntar, y termina con un resumen que espera tu «ok». Nunca mergea sin él ([guía](skills/start-issue/autopilot.md)).

### Preparar un repo: `topics setup`

```sh
issue-flow topics setup [--dry-run] [--json]
```

Con el ejecutor y la versión de `.agents/runner.json` (sin él, corre antes `apply`), deja en el checkout:

| Archivo                        | Contenido                                                                            | Si ya existe                              |
| ------------------------------ | ------------------------------------------------------------------------------------ | ----------------------------------------- |
| `docs/topics/README.md`        | Qué es un tema, los comandos y las [reglas de sentido común](skills/topics/rules.md) | Se deja                                   |
| `.github/workflows/topics.yml` | El paso de «En la CI»; con Node usa `setup-node` y `npx --yes`                       | Se deja, y lo dice si no corre el chequeo |
| El `pre-push` del repo         | Una línea al final, que revisa la rama actual con `topics check --committed`         | Se agrega una sola vez                    |

El `pre-push` es el de `core.hooksPath` si está dentro del repo; si no, `.husky/pre-push` (también con husky 9, que apunta git a `.husky/_`). No crea ningún hook: sin él quedan `pr mark ready` y la CI. Un hook que puede salir antes de su final (un `exec` que corre un comando, o un `exit` cuyo estado no es un número de 1 a 255), que termina a la mitad de un comando, que no es de `sh` o que tiene finales de línea CRLF no se toca, y se dice qué hacer. También avisa si git va a ignorar el hook porque no es ejecutable. La línea empieza con `[ $? -eq 0 ] || exit 1;` para que el fallo del último comando siga frenando el push. No sobrescribe nada, rechaza enlaces simbólicos y sale con 1 si no puede. `--json` da `{ changes, kept, written }`, en inglés.

### Dónde está cada repo: `topics register`

```sh
issue-flow topics register [--dry-run] [--json]
```

Córrelo en el checkout de cada repo que tenga temas. Anota la ruta del checkout principal (aunque lo corras en un worktree) en `~/.config/agent-kitchen/board.json`, o bajo `XDG_CONFIG_HOME` si es una ruta absoluta. El repo sale de su `origin`, no de `-R` ni de `GH_REPO`. El archivo es de cada equipo:

```json
{ "repos": { "acme/widgets": { "path": "~/Projects/widgets" } } }
```

Solo escribe `repos.<dueño/nombre>.path` (con `~/` si está bajo tu carpeta personal); el resto del archivo queda igual, y si es un enlace simbólico se escribe en su destino. Si la ruta cambió, la reemplaza y dice cuál había. Un archivo que no es un objeto JSON no se toca, y sale con 1. `--dry-run` no escribe, y en una sesión en la nube tampoco. `--json` da `{ repo, path, status, was }`; `status` es `new`, `moved` (en `was`, la ruta anterior), `registered` o `cloud`.

### Un grupo de ejemplo

Los nombres de los campos van en español en cualquier idioma.

`docs/topics/team-calendar/README.md`

```markdown
# Calendario del equipo

- Objetivo: el equipo ve en un solo lugar quién está de vacaciones
- Fuera: pedir y aprobar vacaciones
- Orden: los dos a la vez

## Ante la duda

- Priorizar: que se entienda en el teléfono
- Fuentes: `docs/design.md`, después el código
- No se concede: que se vea el motivo de una ausencia
- Parar y preguntar: si hay que leer el calendario personal de alguien
```

`docs/topics/team-calendar/absence-api.md`

```markdown
# API de ausencias

- En simple: el servidor dice quién falta cada día
- Espera a: nada
- Inventa: nada
- Hecho cuando: pedir una semana devuelve los nombres de cada día

Reutiliza la tabla de personas.
```

`docs/topics/team-calendar/absence-week.md`

```markdown
# Semana del equipo

- En simple: una pantalla con quién falta cada día de la semana
- Espera a: nada
- Inventa: absence-api
- Hecho cuando: la semana actual muestra los nombres de quienes faltan

Mientras la API no está, usa datos inventados en un archivo `*.stub.*`.
```

### En la CI

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened, edited]
permissions: { contents: read, issues: read, pull-requests: read }
jobs:
  topics:
    runs-on: ubicloud-standard-2-ubuntu-2404
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: oven-sh/setup-bun@v2
      - run: bunx --bun @ramon-sg/issue-flow@0.11.0 topics check --committed --strict --pull-request "$PR_NUMBER" -R "$GITHUB_REPOSITORY"
        env:
          PR_NUMBER: "${{ github.event.pull_request.number }}"
          GH_TOKEN: "${{ github.token }}"
```

- **`runs-on`** es un servidor de [Ubicloud](https://www.ubicloud.com), que necesita su app de GitHub con acceso al repo: sin ella, el chequeo queda en cola. Si no lo usas, o el repo es público y GitHub Actions te sale gratis, pon `ubuntu-latest`: `apply` conserva lo que pongas.
- **`fetch-depth: 0`** hace falta para comparar con la rama base.
- **Usa `pull_request`, nunca `pull_request_target`:** este daría a un PR de un fork un token con permisos sobre el repo, mientras el chequeo lee sus archivos.
- **`-R "$GITHUB_REPOSITORY"`** fija el repo: sin él, el `repo` del `.agents/flow.json` de la rama gana sobre origin y el PR se leería de otro.
- **`types` con `edited`:** cambiar la base del PR vuelve a correr el chequeo; sin él quedaría el verde de la base anterior.
- **Con `--pull-request`, la base es la del PR** y no el `baseBranch` de la rama; si el PR no se puede leer, `--strict` falla.
- **El PR se pasa con `--pull-request`, sin la rama:** con ella fallarían los PR de forks y las corridas que otro push dejó atrás.
- Para que frene el merge, márcalo como check requerido en GitHub.
- Editar el título, el cuerpo o la base del PR lo corre de nuevo. Los labels de la issue no: vuelve a correrlo a mano, o con el commit siguiente.

### Antes de cada push

Un hook `pre-push` revisa las ramas que se suben. Usa el nombre de la rama local y se salta las que se borran. Solo puede revisar las que están contenidas en `HEAD`; de otra avisa y deja pasar el push, y la revisa la CI:

```sh
#!/bin/sh
# pre-push: revisa los temas de las ramas locales que se suben
set --
while read -r local_ref _; do
  case "$local_ref" in
    refs/heads/*) set -- "$@" "${local_ref#refs/heads/}" ;;
    HEAD) set -- "$@" "$(git rev-parse --abbrev-ref HEAD)" ;;
  esac
done
[ $# -eq 0 ] || bun x --bun @ramon-sg/issue-flow@0.11.0 topics check --committed -- "$@"
```

La versión y el ejecutor son los de `.agents/runner.json`.

## Orca y Paseo: `issue-flow adapter`

`orca.yaml` y `paseo.json` solo llaman al adaptador, que deja el worktree igual que uno de `issue start`. `doctor` revisa que esos comandos lleven la versión de `runner.json`; tras un `apply`, actualízalos:

```yaml
# orca.yaml
setupAgentStartupPolicy: wait-for-setup
scripts:
  setup: bun x --bun @ramon-sg/issue-flow@<versión> adapter setup
  archive: bun x --bun @ramon-sg/issue-flow@<versión> adapter archive
```

```json
{
  "worktree": {
    "setup": ["bun x --bun @ramon-sg/issue-flow@<versión> adapter setup"],
    "teardown": "bun x --bun @ramon-sg/issue-flow@<versión> adapter archive"
  }
}
```

- **`setup [--only <paso>]`:** copia `.worktreeinclude` (Paseo no lo copia), corre los pasos de `setup` y, sin `--only`, empieza la issue de la que salió el worktree como `issue start <n> --adopt`. Con Paseo la issue sale de la rama (`feat/42-x`, `42-x`); con Orca, de su CLI (`orca worktree current --json`). Siempre sale con 0: si algo falla, dice qué correr.
- **`issue [<url>]`:** solo empieza la issue. Con la URL a mano sale con el código de `issue start`.
- **`archive`:** el `teardown` del worktree: pasos, apps, puertos y Docker. Siempre sale con 0, porque un archive que falla no puede bloquear el borrado. Si el enlace de git se rompió, igual borra el Docker de la carpeta con la config del checkout que nombran `ORCA_ROOT_PATH` o `PASEO_SOURCE_CHECKOUT_PATH`.

## Hooks de Claude Code para `claude --worktree`

`issue-flow hook worktree-create` y `issue-flow hook worktree-remove` son los hooks `WorktreeCreate` y `WorktreeRemove`. Con ellos, un worktree de `claude --worktree <nombre>` recibe lo mismo que uno de `issue start`, y se limpia cuando Claude lo borra. Claude solo llama a `WorktreeRemove` para los worktrees que hizo un hook `WorktreeCreate`.

- **`worktree-create`:** crea `<worktrees.dir>/<nombre>` en la rama `worktree-<nombre>` desde `origin/<base>` (la `baseBranch` de la config), o lo reusa. Copia `.worktreeinclude`, corre el `setup` e imprime solo la ruta, que es lo que Claude lee. Rechaza `pr-<n>`: para eso está `pr worktree`.
- **`worktree-remove`:** corre el `teardown` y borra la carpeta, y la rama si todos sus commits están en origin. Conserva un worktree con cambios sin commitear.

## Hook de sesión: `issue-flow session`

Es el hook `SessionStart` de Claude Code. Lo que imprime le llega a Claude como contexto, así que ahí van los avisos. Nunca hace fallar la sesión.

1. En una sesión en la nube (`CLAUDE_CODE_REMOTE=true`), corre `agent-cloud-kit session`. Si no está, dice qué setup script poner en claude.ai.
2. En un worktree (o en el checkout de la nube), corre los pasos de `setup`. La carpeta sale del `cwd` que manda Claude, que con `claude --worktree` es la del worktree, y si no viene, de `CLAUDE_PROJECT_DIR`.
3. Si un worktree local está en la rama de una issue que no está en origin, avisa que la issue no quedó empezada.
4. Borra el Docker de los worktrees que ya no existen: Claude Code no llama al hook `WorktreeRemove` de los worktrees que no hizo un hook `WorktreeCreate`.
5. Si hay `.envrc` y `direnv`, agrega su entorno a `CLAUDE_ENV_FILE`, para que los comandos de la sesión lo tengan.

## Lo que el flujo deja en el repo: `issue-flow apply`

`agent-kitchen apply` corre `apply` en la versión que elige y después mueve las skills del flujo a la misma tag. Correrlo a mano sirve para probar el flujo en un repo sin lo demás.

```sh
bun x --bun @ramon-sg/issue-flow@<versión> apply          # deja el repo como lo pide esa versión
bun x --bun @ramon-sg/issue-flow@<versión> apply --yes    # sin preguntas, con las recetas que sugiere el repo
bun x --bun @ramon-sg/issue-flow@<versión> apply --recipe docker-compose   # suma una receta más tarde
bun x --bun @ramon-sg/issue-flow@<versión> apply --dry-run          # solo dice qué cambiaría (--json para agent-kitchen)
bun x --bun @ramon-sg/issue-flow@<versión> doctor                   # revisa que el repo esté como lo deja apply (--json)
```

Con Node, es el mismo comando con `npx --yes` en lugar de `bun x --bun`. Después de `apply`, el ejecutor y la versión son los de `.agents/runner.json`.

`apply` deja el repo como lo pide la versión que corre, y correrlo otra vez no cambia nada. La versión la elige quien actualiza, al elegir cuál correr: `apply` no cambia la versión de ningún otro paquete.

En las líneas que deja `topics setup`, `apply` mueve solo el ejecutor y la versión, y `doctor` revisa la versión; un workflow sin cambios, o que solo cambió su `runs-on`, se reescribe entero para el ejecutor nuevo y conserva su `runs-on`, y nunca escribe a través de un enlace: dice qué poner a mano.

1. **`.agents/flow.json`:** si no existe, lo crea con el `$schema` de esta versión y, si el repo tiene `paseo.json`, con su plantilla de rama y sus tipos. Esa primera vez propone las recetas que sugieren los archivos del repo (con `--yes`, todas; sin terminal y sin `--yes`, no escribe nada y lo dice). Si ya existe, no pregunta: corre las migraciones de esta versión, mueve el `$schema` y suma las recetas de `--recipe`.
2. **`.agents/runner.json` y `package.json`:** `runner.json` guarda el ejecutor del repo (`bun` por defecto, o `node`) y las versiones exactas de `@ramon-sg/issue-flow` (la que corre) y `@ramon-sg/github-rest`; nunca baja una versión, y un `github-rest` más nuevo se queda, con un aviso si no llega a la que necesitan las skills. En `package.json` deja los atajos `issue:start`, `issue:start:free`, `worktree:prune` y `pr:worktree`, que llaman a esas herramientas con el ejecutor y la versión de `runner.json` (el repo no tiene dependencias de desarrollo del flujo: quita las antiguas). `issue:start:free` no se agrega si el repo tiene su propio `issue:start`, que se saltaría.
3. **`.claude/settings.json`:** los hooks `SessionStart`, `WorktreeCreate` y `WorktreeRemove`, que corren esta versión con el ejecutor de `runner.json` y tienen 600 segundos. El de `SessionStart` corre `agent-cloud-kit session` en la nube, así que un hook propio de `agent-cloud-kit` se quita para que no corra dos veces.

No consulta npm, y nunca baja de versión: si el repo ya tiene una issue-flow más nueva (por ejemplo, `package.json` subido a mano antes del `install`), o un rango como `^0.2.6`, se detiene y dice qué correr. `--json` da `{ version, changes, kept, written, next }`. Sale con 0 si aplicó o no había nada que hacer, y con 1 si se negó o tenía que preguntar y no pudo.

**`doctor`** no cambia nada. Revisa la config y su `$schema`, que `.agents/runner.json` sea válido, tenga su ejecutor instalado y fije `issue-flow` y `github-rest`, que los hooks y los atajos de `package.json` digan esa versión y usen ese ejecutor, y que no queden las dependencias de desarrollo antiguas. Cada problema dice qué lo arregla: `agent-kitchen apply` si el repo fija otra issue-flow (también mueve las skills), y `apply` con el ejecutor de `runner.json` si la versión es esta pero sus archivos quedaron atrás.

**`init` y `upgrade`** siguen funcionando hasta la 0.4.0, con un aviso: `init` es `apply`, y `upgrade` es `apply --yes` sin recetas, porque nunca preguntaba.

### Recetas

Piezas de `flow.json` para lo que muchos repos comparten. `apply` ofrece, la primera vez, las que sugieren los archivos del repo; `--recipe a,b` elige otras. Una receta solo agrega lo que falta: un paso con el mismo nombre o una clave que el repo ya tiene no se tocan.

| Receta               | La sugiere                            | Qué agrega                                                                                                                                                    |
| -------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm`, `pnpm`, `bun` | Su lockfile                           | El paso `deps`, `trusted`, que instala sin cambiar el lockfile                                                                                                |
| `docker-compose`     | `compose.yaml` o `docker-compose.yml` | Un proyecto de Compose y un bloque de puertos por worktree: `up -d` al preparar y `down -v` al limpiar. El compose toma sus puertos de `ISSUE_FLOW_PORT_BASE` |
| `direnv`             | `.envrc`                              | `direnv allow` en cada worktree, para que carguen su entorno y sus secretos (Infisical, por ejemplo)                                                          |
| `staging-main`       | Nada: se pide                         | `baseBranch: "staging"`; `agent-kitchen` deja a `claude-repo-guard` mergear a `staging`                                                                       |

Los pasos de preparación de las recetas son `trusted`: corren el código del worktree (el lockfile, el compose, el `.envrc`), así que en un worktree con código que no está en la rama base, como el de `pr worktree`, se saltan y el comando dice qué correr cuando lo revisaste.

## Skills del flujo

Viven en `skills/` y `skills-catalog.json` las lista. Se instalan con [`skills-manager`](https://github.com/ramon-sg/skills-manager), que las copia a `.agents/skills/` del repo para que lleguen también a la nube. Están en español, responden en el idioma en que les escribes y corren `@ramon-sg/issue-flow` y `@ramon-sg/github-rest` con el ejecutor y la versión de `.agents/runner.json` (`bun x --bun <paquete>@<versión>` o `npx --yes <paquete>@<versión>`). Van siempre con el scope: `issue-flow`, `github-rest` y `skills-manager` sin scope son paquetes de otras personas en npm.

| Skill                | Categoría | Para qué sirve                                                                                                                                                                                                    | Trae también                   |
| -------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `github-issues`      | Issues    | Una issue corta con cabecera de tres líneas, criterios comprobables y el slug de su rama; comprueba duplicados y el tope de palabras, y parte en sub-issues la que pasa del tope de horas (8 h)                   | —                              |
| `start-issue`        | Issues    | Empieza una issue desde una sesión con `issue-flow issue start`, en local, en un worktree o en la nube                                                                                                            | —                              |
| `topics`             | Issues    | Planea contigo un grupo de temas y lo deja en un PR, muestra en qué está cada uno y convierte uno en issue                                                                                                        | `github-issues`, `start-issue` |
| `finish-pr`          | PRs       | Auditoría, documentos al día, ready, revisión y CI, y el chequeo de que se puede mergear; se detiene antes del merge con un reporte de qué falta, cómo limpiar y qué sigue (otra etapa del plan u otra sub-issue) | `pr-review-comments`           |
| `close-pr`           | PRs       | Corre `finish-pr` y, si quedó listo, mergea con merge commit y limpia la rama y el worktree                                                                                                                       | `finish-pr`                    |
| `pr-review-comments` | PRs       | Verifica cada comentario y check contra el código, propone un plan, aplica lo aprobado y responde los hilos                                                                                                       | `github-issues`                |
| `pr-worktree`        | PRs       | Revisa un PR en su worktree con `issue-flow pr worktree`, sin tocar el checkout principal                                                                                                                         | `close-pr`                     |

`agent-kitchen` las instala con el catálogo en la tag de la versión del flujo y las mueve con él. `finish-pr` (y con ella `close-pr`) y `pr-worktree` usan `code-audit`, del catálogo [`agent-skills`](https://github.com/ramon-sg/agent-skills): `agent-kitchen` ofrece los dos.

**Lo propio de cada repo va en `project.md`**, que cada skill (salvo `pr-worktree`) crea desde su plantilla al instalarse: los labels y el assignee, qué flujo sigue cada issue, qué corre sin preguntar al cerrar, qué bots revisan y qué cuenta como review aprobado. Ese archivo es del repo: `check` no lo marca y las actualizaciones lo conservan.

**En la nube** las skills no usan `gh pr` ni `gh issue`: van por GraphQL, y el proxy de la nube lo bloquea. En local, sacar un PR de draft, resolver un hilo y mergear van con `gh`. En la nube van por REST: `finish-pr` saca de draft y `pr-review-comments` lista y resuelve hilos con las rutas `ccr/` del proxy de la nube de Claude (`pulls/{n}/ccr/ready_for_review`, `ccr/review_threads` y `ccr/comments/{id}/resolve`, que no son de GitHub), y `close-pr` mergea con merge commit (`PUT pulls/{n}/merge`). La rama en origin no se puede borrar desde la nube (el proxy responde 403 al `DELETE` de la ref y a `git push --delete`): la borra GitHub si el repo tiene "Automatically delete head branches", y si no, `close-pr` lo deja dicho. El merge lo revisa el modo auto de Claude Code. Si una ruta falla, o el sandbox bloquea algo, no lo reintentan de otra forma: se detienen y dicen qué hacer a mano.

## Config: `.agents/flow.json`

Todo es opcional; sin el archivo valen los valores por defecto. Una clave desconocida es un error, así un error de tipeo no pasa en silencio. Se lee siempre del checkout principal, también desde un worktree. `schema.json` da autocompletado en el editor:

```json
{
  "$schema": "https://raw.githubusercontent.com/ramon-sg/issue-flow/main/schema.json",
  "branch": {
    "template": "{type}/{number}-{slug}",
    "namer": "claude",
    "types": {
      "labels": {
        "bug": "fix",
        "enhancement": "feat",
        "documentation": "docs",
        "spike": "spike"
      },
      "titlePrefixes": {
        "bug:": "fix",
        "mejora:": "feat",
        "docs:": "docs",
        "spike:": "spike"
      }
    }
  }
}
```

| Clave                                            | Por defecto                                                                  | Para qué                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repo`                                           | `-R`, `GH_REPO` u `origin`                                                   | El repo en GitHub                                                                                                                                                                                                                                                                                                                                                                                         |
| `baseBranch`                                     | La rama por defecto del repo                                                 | De dónde parte el trabajo                                                                                                                                                                                                                                                                                                                                                                                 |
| `branch.template`                                | `{type}/{number}-{slug}`                                                     | Nombre de la rama; necesita `{number}` y `{slug}`                                                                                                                                                                                                                                                                                                                                                         |
| `branch.namer`                                   | `claude`                                                                     | `claude` o `title`                                                                                                                                                                                                                                                                                                                                                                                        |
| `branch.claudeModel`                             | `haiku`                                                                      | Modelo de `claude -p`                                                                                                                                                                                                                                                                                                                                                                                     |
| `branch.types`                                   | Los de arriba                                                                | Tipo por label y por prefijo; cada mapa reemplaza al de por defecto. `github-issues` y `start-issue` toman de `branch.types.labels` las labels de tipo                                                                                                                                                                                                                                                    |
| `worktrees.dir`                                  | `.claude/worktrees`                                                          | Dónde van los worktrees                                                                                                                                                                                                                                                                                                                                                                                   |
| `worktrees.setup`, `worktrees.teardown`          | Ninguno                                                                      | Pasos para preparar y limpiar un worktree (ver arriba)                                                                                                                                                                                                                                                                                                                                                    |
| `worktrees.ports`                                | Apagado                                                                      | `true` para bloques de 10 desde 20000, o `{ start, blockSize, blocks }`                                                                                                                                                                                                                                                                                                                                   |
| `worktrees.dockerProjects`                       | Ninguno                                                                      | Prefijos de los proyectos de Compose de los worktrees                                                                                                                                                                                                                                                                                                                                                     |
| `start.commitMessage`                            | `chore: empieza el trabajo en la issue #{number} [skip ci]`                  | Commit vacío inicial                                                                                                                                                                                                                                                                                                                                                                                      |
| `start.prBody`                                   | `{keyword} #{number}`, la URL de la issue (`{url}`) y "En progreso."         | Cuerpo del PR en draft                                                                                                                                                                                                                                                                                                                                                                                    |
| `start.prTitle`                                  | El título de la issue                                                        | Título del PR en draft; `{number}` y `{title}` son los de la issue                                                                                                                                                                                                                                                                                                                                        |
| `start.prLanguage`                               | Apagado                                                                      | Idioma de los PR si no es el de las issues (`"English"`): el PR se abre como `Issue #{number}` y el prompt pide un título en ese idioma                                                                                                                                                                                                                                                                   |
| `start.prompt`, `start.resumePrompt`             | Resumir la issue y seguir `start-issue`, o retomarla con ella desde `{plan}` | Pedido con que se abre Claude; `{githubRest}` es el comando de `github-rest` con el ejecutor y la versión de `.agents/runner.json` (o, sin ellos, el nombre del paquete, y el pedido termina con una frase que apunta a ese archivo)                                                                                                                                                                      |
| `start.summaryPrompt`, `start.summaryPlanPrompt` | Resumir y esperar para seguir `start-issue`                                  | Pedido de `--plan`; también admiten `{githubRest}`                                                                                                                                                                                                                                                                                                                                                        |
| `start.cloudPrompt`                              | `/start-issue {number} --yes{flags}`                                         | Lo que `--cloud` le pide a la sesión; `{flags}` es `--new` o `--resume <rama>`                                                                                                                                                                                                                                                                                                                            |
| `plans.dirs`                                     | `docs/plans`, `docs/specs`                                                   | Dónde buscar el plan de la issue: lo que tocó la rama, o el documento cuyo `prs:` nombra su PR                                                                                                                                                                                                                                                                                                            |
| `art`                                            | `true`                                                                       | `false` apaga a Kuro en los mensajes finales. Solo sale en una terminal; `NO_COLOR` apaga el color                                                                                                                                                                                                                                                                                                        |
| `colors`                                         | `critical-path` y `P1:` rojo, `P2:` naranjo, `P3:` amarillo, `P4:` cian      | Color de la sesión por prefijo de label; gana el primero que calce                                                                                                                                                                                                                                                                                                                                        |
| `labels`                                         | Los 11 de abajo                                                              | Labels que crea `labels sync`; lo del repo se suma al default (ver abajo)                                                                                                                                                                                                                                                                                                                                 |
| `topics.decisionPaths`                           | `**/migrations/**`, `.github/workflows/**`                                   | Rutas que, si la rama de un tema las cambia, su archivo de decisiones tiene que nombrar (`topics check`). A diferencia del resto, no se lee del checkout principal: vale la suma de la lista con que partió la rama y la suya (con `--committed`, la de `HEAD`), así que `[]` lo apaga recién cuando está en la rama base. `topics check` también exige nombrar las dependencias nuevas para todo el repo |

## Labels: `issue-flow labels sync`

```sh
issue-flow labels sync --dry-run   # qué haría
issue-flow labels sync             # crea los que faltan
issue-flow labels sync --update    # también corrige color y descripción
```

Crea en GitHub los labels de `labels` que el repo no tiene. Los nombres se comparan sin mayúsculas, como en GitHub: un `Bug` cuenta como `bug` y nunca se renombra. Uno que existe con otro color o descripción solo se avisa, salvo con `--update`. Nunca borra. `--json` da la lista con el estado de cada uno: `created`, `updated`, `ok`, `differs`, o `to-create` y `to-update` con `--dry-run`. Si GitHub rechaza uno, sigue con los demás, lo marca `failed` y sale con 1.

| Label           | Color    | Descripción                                   |
| --------------- | -------- | --------------------------------------------- |
| `bug`           | `d73a4a` | Something isn't working                       |
| `enhancement`   | `a2eeef` | New feature or request                        |
| `documentation` | `0075ca` | Improvements or additions to documentation    |
| `spike`         | `fbca04` | Time-boxed research before building           |
| `P1: urgent`    | `B60205` | Breaks production or blocks work              |
| `P2: important` | `F9D0C4` | Real impact, with some slack                  |
| `P3: minor`     | `FEF2C0` | Default when in doubt                         |
| `P4: low`       | `BFDADC` | Nice-to-have                                  |
| `topic`         | `5319E7` | Comes from a topic in docs/topics             |
| `autopilot`     | `0E8A16` | The agent works alone and ends with a summary |
| `needs-human`   | `D93F0B` | Only a person can do it                       |

Los tres primeros son los de GitHub, con sus colores y textos. `topic` marca la issue que sale de un tema: de él y de su última línea salen el estado y lo que exige `topics check`. `autopilot` lo lee la skill `start-issue`: el agente trabaja sin preguntar hasta el resumen. Con `needs-human`, `topics start` no la empieza. A diferencia de `branch.types` y `colors`, lo que pone el repo **se suma** al default: un nombre reemplaza al de por defecto con ese nombre, y `null` lo quita. La taxonomía del repo va acá y no en el `project.md` de `github-issues`, porque con `claude-repo-guard` el agente no puede escribir en `.agents/skills/`:

```json
{
  "labels": {
    "area:api": { "color": "1d76db", "description": "packages/api" },
    "size:S": { "color": "c5def5", "description": "Menos de 1 día" },
    "spike": null
  }
}
```

## Desarrollo

```sh
npm install && npm test
```

`npm run lint` corre Oxlint (con tipos) y `npm run format:check` comprueba el formato de Prettier; `npm run format` lo aplica. El CI corre los dos primeros. Los incumplimientos que ya había están en los `overrides` de `.oxlintrc.json`, una lista que solo se achica: un archivo nuevo cumple todas las reglas.

Usa [`github-rest`](https://github.com/ramon-sg/github-rest) para hablar con GitHub solo por REST (en la nube GraphQL está bloqueado) y [`skills-manager`](https://github.com/ramon-sg/skills-manager) para instalar las skills. Los tests de las skills comprueban que el catálogo y las carpetas coincidan, que ninguna nombre el proyecto del que salió, que cada comando de `issue-flow` que nombran exista, el script de `github-issues` y una instalación completa con `skills-manager`. Las skills generales (`planning`, `code-audit`, …) están en [`agent-skills`](https://github.com/ramon-sg/agent-skills).

## Publicar una versión

Una versión es una release `vX.Y.Z` en GitHub, con el mismo número que `package.json`. Al publicarla, GitHub Actions corre los tests y publica en npm con procedencia (`.github/workflows/publish.yml`). La tag es también la versión de las skills del flujo: `agent-kitchen` instala el catálogo en la tag de la versión del flujo, así que la CLI y sus skills van siempre juntas.

1. Un PR que sube `version` en `package.json`.
2. Después del merge, una release `v<versión>` sobre ese commit de `main`.

El workflow se detiene si la tag no coincide con `package.json`.

**La primera versión (0.1.0) va a mano**, porque npm solo deja configurar la publicación desde GitHub en un paquete que ya existe:

1. Desde `main`, con sesión en npm (`npm login`): `npm publish --provenance=false`. La procedencia solo se genera dentro de un CI.
2. En npmjs.com, configurar la publicación desde GitHub (trusted publishing) para `publish.yml`.
3. Pushear la tag `v0.1.0` sin crear una release: la necesitan las skills y el `$schema`, y una release volvería a publicar la misma versión y fallaría.

Desde 0.2.0, cada versión es una release y la publica el workflow.

## Licencia

MIT
