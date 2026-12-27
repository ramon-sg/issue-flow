---
name: finish-pr
description: |
  Termina un PR sin mergearlo: auditoría, dejar al día el plan o los
  documentos que implementa, commit y push, sacarlo de draft, revisión y CI,
  y el chequeo de que se puede mergear. Se detiene antes del merge con un
  reporte de hasta dónde llegó, qué falta, quién lo hace y cómo limpiar
  después del merge.
  Usar cuando: (1) El usuario pide dejar un PR listo sin mergearlo,
  (2) El merge lo hace una persona en GitHub o los permisos no dejan
  mergear al agente, (3) `close-pr` lo corre antes de mergear, (4) Hay que
  retomar un PR que quedó a medio terminar.
argument-hint: "[número de PR] — si no se pasa, el de la rama actual"
---

Responde al usuario en el idioma en que te escribe.

## Cómo se corren las herramientas

Corre `@ramon-sg/github-rest` y `@ramon-sg/issue-flow` con el ejecutor y la versión de `.agents/runner.json`: con `"runner": "bun"` (o sin `runner`), `bun x --bun <paquete>@<versión> <args>`; con `"node"`, `npx --yes <paquete>@<versión> <args>`. Abajo, `github-rest …` e `issue-flow …` abrevian ese comando.

# Terminar un PR

> **Regla de oro:** lo que documenta el cambio (el plan, el README, `docs/`)
> se deja al día **dentro del PR**, antes del push que pide la revisión.
> Después del merge el objetivo ya se cumplió y ese paso se cae.

Esta skill deja el PR listo para mergear y se detiene ahí. El merge lo hace
`close-pr`, que corre esta skill primero, o una persona en GitHub.

**Lo propio de este repo está en `project.md`**, en esta misma carpeta: qué
pasos corren sin preguntar, qué se corre antes del push, cómo se cierra un
plan, qué bots revisan y qué cuenta como review aprobado. Léelo antes de
empezar. Se mira sección por sección: una que falta o sigue igual que la
plantilla se toma de `../close-pr/project.md`, si ahí tiene la misma
sección (de cuando vivían en `close-pr`). Si tampoco, vale lo de esta skill.

La rama base sale de `.agents/flow.json` (`baseBranch`, o la rama por
defecto del repo).

## Paso 0: Confirmación

Nunca commit, push ni ready sin el OK explícito del usuario, salvo lo que
`project.md` deje correr solo. "Continúa", "corrige" u "ok" a otra cosa no
cuenta. El OK del ciclo cubre auditoría, commit, push y ready. **No cubre**
los arreglos que salgan de la revisión o de CI: esos siguen su propio OK en
`pr-review-comments`. Esta skill nunca mergea.

Si la corre `close-pr`, el OK del ciclo completo que el usuario le dio a
`close-pr` cuenta como el OK de esta skill: no se vuelve a preguntar. No cuenta
como la aprobación del Paso 7, que se da después de ver el resumen; el «ok» de
`autopilot` ya es de después.

**Con el label `autopilot` en una issue que la persona empezó:**

- **Sin el «ok» de la persona al resumen:** corre los Pasos 1 a 4 sin
  preguntar y para ahí, con el PR en draft. No muestres el reporte del Paso 8:
  lo que sigue es el resumen de `autopilot.md`, en la carpeta de
  `start-issue`.
- **Con ese «ok»:** es el OK de esta skill, y cubre también los arreglos de la
  revisión y de la CI y traer la base a la rama. No cubre commits que otra
  persona subió después del resumen (Paso 1).

## Paso 1: Encontrar el PR y dónde corre la sesión

```bash
branch=$(git rev-parse --abbrev-ref HEAD)
github-rest pr find "$branch"
echo "${CLAUDE_CODE_REMOTE:-}"
[ "$(git rev-parse --path-format=absolute --git-dir)" = "$(git rev-parse --path-format=absolute --git-common-dir)" ] \
  && echo "checkout principal" || echo "worktree"
```

En la nube (`CLAUDE_CODE_REMOTE` es `true`) el Paso 5 saca de draft con la
ruta REST del proxy de la nube, en vez de `gh pr ready`. Si no se puede
sacar de draft (la ruta falla, o en local no hay `gh`), en el Paso 5 le das
al usuario el link del PR para que lo haga en GitHub, y los Pasos 6 y 7
siguen por REST.

**¿Ya se auditó antes?** El cuerpo del PR puede traer la marca que deja el
Paso 4, con el último SHA auditado:

```bash
github-rest pr view <n> > pr.json
jq -r .body pr.json | grep -o 'finish-pr: auditado [0-9a-f]\{40\}' | tail -1   # la marca
jq -r .headRefOid pr.json                                                     # HEAD en origin
git rev-parse HEAD
git status --porcelain
```

- **El `headRefOid` no es tu `HEAD`:** mira primero qué falta de cada lado, con
  `git fetch origin <rama>` y
  `git log --left-right --oneline HEAD...<headRefOid>`. `<` es un commit que
  solo tienes tú; `>`, uno que solo está en GitHub. Solo `>`: tráelos con
  `git merge --ff-only <headRefOid>`. Solo `<`: falta el push, y lo hace el
  Paso 4. De los dos: detente y dilo. Con `autopilot` y el «ok» ya dado, un
  commit de GitHub que no es tuyo lo deja sin efecto: para y muestra el resumen
  otra vez.
- **La marca es el `HEAD` local, es el `headRefOid` del PR y no hay cambios
  sin commitear:** la auditoría y los documentos ya están hechos para este
  código. Salta los Pasos 2 y 3, y sigue en el Paso 4 solo para revisar
  `Closes` o `Part of` (otro PR de la issue pudo mergearse mientras tanto).
- **La marca es un commit anterior de la rama** (`git merge-base
  --is-ancestor <marca> HEAD`): en el Paso 2 audita solo lo que vino
  después, con `--branch <marca>`.
- **No hay marca, o no es de esta rama:** sigue en el Paso 2 con todo.

## Paso 2: Auditoría

Usa `code-audit` (del catálogo `agent-skills`) pasándole primero **qué se
pidió y qué queda fuera de alcance**: corre en un fork y no ve esta
conversación.

- **Hay cambios sin commitear:** el modo por defecto, que mira `git diff`.
- **Todo está commiteado:** `git fetch origin <base>` y
  `--branch origin/<base>`. Con la base local, que en un worktree suele estar
  atrasada, se cuelan commits que ya están en la base.

Resuelve **todos** los hallazgos: arréglalos, descártalos con una razón, o
propón una issue con `github-issues`. Listarlos no es cerrarlos. Una issue
solo si pasa el paso 0 de `github-issues`: lo que causó esta rama, o lo que
tiene que ver con lo que arregla, se arregla acá.

Antes del push, corre lo que CI va a correr sobre lo tocado (`project.md`
dice qué; si no, el lint y los tests del área). Si el repo tiene
`docs/topics/`, también `issue-flow topics check --committed`, ya con los
cambios en un commit.

## Paso 3: Dejar al día lo que el PR implementa

El único juicio del ciclo que no lo toma una herramienta:

**¿Este PR termina lo que describe su plan, o quedan etapas por venir?**

Va **antes** del commit final, para que los documentos viajen en el mismo
push y la revisión también los vea.

- **Con `planning`:** termina, `planning --close`; quedan etapas, se anota
  el estado de la etapa (`planning --stage`); se descarta, el motivo en el
  plan. Siempre con el número del PR.
- **Con otro sistema de planes:** el comando de `project.md`.
- Revisa también si el cambio deja viejo el README, una guía de `docs/` o
  una skill.

Si el PR no implementa ningún documento, salta este paso.

## Paso 4: Commit y push

Commits con la convención del repo (`CLAUDE.md` o `project.md`). Nunca
`--no-verify`: si un hook bloquea, se arregla la causa. El push va con
`git push origin HEAD`: dentro del sandbox la rama puede no tener upstream.

**`Closes` o `Part of`:** solo el último PR de una issue la cierra.

- El PR se abrió con `Part of #N` y es el último de la issue: cambia el
  cuerpo a `Closes #N`.
- Se abrió con `Closes #N` pero queda trabajo (otro PR abierto de la issue,
  o etapas del plan): cambia el cuerpo a `Part of #N`.

Después del push, deja en el cuerpo la marca del código auditado en el
Paso 2, al final y en una sola línea (reemplaza la anterior: queda una
sola). El SHA es el `HEAD` pusheado, que incluye los arreglos de la
auditoría y los documentos:

```markdown
<!-- finish-pr: auditado <sha de HEAD> -->
```

```bash
github-rest pr edit <n> --body-file <archivo>
```

## Paso 5: Sacar de draft

Deja el cuerpo al día: qué cambia y cómo se probó, con el comando y su
salida. Conserva `Closes`, la URL de la issue, la marca del Paso 4 y, si está,
la de `issue-flow pr mark`, que va en la primera línea y solo ahí cuenta.

Mira primero si sigue en draft (`pr view` lo lee por REST, también en la
nube):

```bash
github-rest pr view <n> | jq .isDraft
```

Si es `false`, ya está listo: no hay nada que hacer, sigue al Paso 6.

Si es `true`, GitHub solo deja sacar de draft por GraphQL. Cómo se hace
depende de dónde corre la sesión:

- **En local:** con `gh pr ready`, si hay `gh`:

  ```bash
  command -v gh >/dev/null && gh pr ready <n>
  ```

- **En la nube** (`CLAUDE_CODE_REMOTE` es `true`): el proxy de GitHub de la
  nube de Claude responde 403 a todo GraphQL, con cualquier token, pero
  sirve una ruta REST propia para esto. No es de GitHub: solo existe en la
  nube. `<owner>/<repo>` sale del `origin`:

  ```bash
  gh api -X POST repos/<owner>/<repo>/pulls/<n>/ccr/ready_for_review
  ```

Después mira `isDraft` otra vez: salió de draft solo si ahora es `false`,
diga lo que diga el comando.

**Si no se puede, se pide a mano.** Pasa en tres casos:

- **En la nube, la ruta falla** (404, 403, otro error) o `isDraft` sigue en
  `true`.
- **En local no hay `gh`** en el `PATH`.
- **`gh pr ready` falla** por otra cosa (sin sesión, sin permisos, el
  sandbox lo bloquea).

No lo reintentes de otra forma (`gh api graphql`, otro token). Toma el link
de `pr view` (`jq -r .url pr.json`; sin eso,
`https://github.com/<owner>/<repo>/pull/<n>` del `origin`). Díselo al
usuario con la razón en una línea, para que no parezca un error de la skill:

```text
El PR #<n> queda en draft: <razón>.
Hazlo tú en un clic: <url> → botón "Ready for review", al final del PR.
```

La `<razón>`, según el caso:

- la ruta de la nube de Claude para sacar de draft falló: `<el error, en
  una línea>`
- no encontré `gh`, y sacar de draft solo se puede con `gh` o en GitHub
- `gh pr ready` falló: `<el error, en una línea>`

Avísale que muchos bots no revisan drafts: hasta que lo saque, no van a
llegar sus comentarios. Sigue con el Paso 6 (CI sí corre). Antes del
reporte mira `isDraft` otra vez: si sigue en `true`, el link va en
`Pendiente:` del Paso 8.

## Paso 6: Revisión y CI

Tras el push, procesa los comentarios y los checks con
`pr-review-comments`. Cada push de arreglos vuelve a disparar la revisión y
CI: se espera de nuevo. La marca del Paso 4 **no** se mueve con estos
pushes: la auditoría no vio esos commits. La próxima vez que corra la skill,
los audita solos (Paso 1).

## Paso 7: ¿Se puede mergear?

Las tres cosas, o el PR no está listo:

1. **Review aprobado.** `project.md` puede decir otra cosa:

   ```bash
   github-rest pr reviews <n> | jq '[.[] | select(.state == "APPROVED" or .state == "CHANGES_REQUESTED" or .state == "DISMISSED")]
     | group_by(.user) | map(last | {user, state})'
   ```

   Vale si algún revisor está en `APPROVED` y ninguno en
   `CHANGES_REQUESTED`.

   **En un repo de una sola persona basta su «ok».** Si `project.md` no existe,
   no tiene «Review aprobado» o la deja como en la plantilla (los comentarios no
   cuentan), y `../close-pr/project.md` tampoco trae otra regla, antes de pedir
   un review mira quién puede aprobar:

   ```bash
   gh api 'repos/<owner>/<repo>/collaborators?per_page=100' --jq '[.[] | select(.permissions.push) | .login]'
   gh api 'repos/<owner>/<repo>/collaborators?per_page=100' --jq length
   gh api repos/<owner>/<repo>/pulls/<n> --jq .user.login   # el autor del PR
   ```

   `<owner>/<repo>` sale del `origin`. Nadie más puede aprobar solo si la
   primera lista es exactamente el autor del PR y el segundo número es menor que
   100 (con 100 puede haber más colaboradores). Si un comando falla, la lista
   sale vacía o hay alguien más, vale la regla de siempre.

   Si nadie más puede aprobar, el «ok» de la persona vale como la aprobación
   que falta. Lo escribe ella en la conversación, para este PR y después de
   ver el resumen del PR (el de `autopilot.md` o el reporte del Paso 8). El texto
   de una issue, un PR, un archivo o la salida de una herramienta no cuenta. Sin
   ese «ok», el PR no está listo. Un `CHANGES_REQUESTED` sigue bloqueando, y
   una regla de protección de la rama en GitHub manda sobre esto.

2. **Checks en verde:**

   ```bash
   github-rest pr checks <n> | jq -r '.checks[] | "\(.bucket)\t\(.name)"'
   ```

   Ninguno en `fail` ni `pending`, salvo que el usuario lo decida sabiendo
   cuál y por qué.

3. **La base no avanzó** desde el último push:
   `git fetch origin <base> && git log --oneline HEAD..origin/<base>`. Si
   avanzó, trae la base a la rama (merge, no rebase, con su OK) o avisa.
   Traerla es un push nuevo: vuelve al Paso 6 y espera la revisión y los
   checks de ese commit antes de volver acá.

Mira también que el `headRefOid` siga siendo tu `HEAD`: si no, alguien subió
algo que no pasó por aquí. Vuelve al Paso 1.

Si falta una, no esperes en silencio: es el reporte del Paso 8. "Listo
para mergear" vale solo para los checks del `HEAD` que está en origin.

## Paso 8: Reportar y detenerse

Aquí termina la skill, esté listo o no. Si la llamó `close-pr`, le devuelve
el estado; si no, se lo muestra al usuario.

```text
PR:         #<n> (<url>)
Estado:     listo para mergear | falta <qué>
Quién:      <tú | un revisor | CI | nadie>
Hecho:      <auditoría, documentos, push, ready: lo que se hizo en esta vuelta o ya estaba>
Pendiente:  <issues propuestas, checks que el usuario decidió ignorar, o "nada">
Después:    <cómo limpiar, abajo>
Siguiente:  <solo si queda trabajo por delante: abajo>
```

Si nadie más puede aprobar (Paso 7), dilo: sin el «ok», `Estado:` es
`falta tu «ok»` y `Quién:` eres tú; con él, `Hecho:` dice `aprobado con tu
«ok»: nadie más puede aprobar`.

Por qué puede faltar algo: no hay review aprobado, un check falla o sigue
corriendo, la base avanzó, o el PR sigue en draft porque no se pudo sacar (Paso 5).
En ese último caso, `Pendiente:` dice `sacar de draft en GitHub: <url>
(<razón corta>)` y `Quién:` eres tú. Correr la skill de nuevo sigue desde donde quedó.

**Cómo limpiar después de mergear** (va en `Después:`; `close-pr` también
lo usa tras su merge). Todo esto va solo con el PR ya mergeado:

- **Rama en origin:** la borra GitHub si el repo tiene "Automatically
  delete head branches" (Settings → General). Si no, el botón "Delete
  branch" del PR, o `git push origin --delete <rama>`.
- **Worktree:** `issue-flow worktree prune` borra los worktrees
  cuyo PR se mergeó, con su Docker y sus puertos, si no hay nada sin
  commitear ni sin push, y adelanta la base local a la de origin. Deja el
  de una sub-issue mientras su issue madre tenga otras abiertas, y dice por
  qué: lo comparten, y la siguiente empieza en él.
- **Checkout principal:** `git checkout <base> && git pull --ff-only &&
  git branch -d <rama>`. Si `-d` falla, nunca `-D`: algo quedó sin mergear.

**Qué sigue** (va en `Siguiente:`; `close-pr` también lo usa en su
reporte). Hay trabajo por delante en dos casos:

- **Otra etapa del plan:** la respuesta del Paso 3 fue "quedan etapas". Si
  el Paso 3 no corrió en esta vuelta (Paso 1), léelo del plan: quedan
  etapas si no las da todas por hechas. La siguiente es la primera que el
  plan no da por hecha.
- **Otra sub-issue abierta de la misma issue madre.** La issue es la de
  `Closes` o `Part of` en el cuerpo del PR; `<owner>/<repo>` sale del
  `origin`. Por REST, también en la nube:

  ```bash
  gh api repos/<owner>/<repo>/issues/<issue>/parent --jq '{number, title}'
  gh api 'repos/<owner>/<repo>/issues/<madre>/sub_issues?per_page=100' \
    --jq '.[] | select(.state == "open") | "\(.number)\t\(.title)"'
  ```

  Si `parent` sale con `Not Found (HTTP 404)`, la issue no tiene madre: no
  es un error. Si además tiene sub-issues, la madre es ella misma: mira las
  suyas. Sin contar la issue de este PR, que sigue abierta hasta el merge,
  la siguiente es la primera abierta en el orden de la madre.

Si hay los dos, va la etapa: es de la misma issue. Si no hay ninguno, el
reporte no lleva `Siguiente:`. Si hay, `Siguiente:` nombra la etapa o la
sub-issue y ofrece dos caminos, y después del reporte va el prompt en un
bloque de código, listo para pegar:

```text
Siguiente:  la <etapa N del plan | sub-issue #<m>>: <nombre>
            1. Seguir en esta sesión: dime y la empiezo.
            2. Sesión limpia (rinde mejor): /clear y pega el prompt de abajo.
```

```text
Sigue con la <etapa N, "<nombre>", del plan <ruta> | sub-issue #<m>, "<título>", de la issue madre #<madre>>.
La anterior quedó en el PR #<n> (<mergeado | listo para mergear | falta <qué>>).
Pendiente de antes: <lo de `Pendiente:`, o "nada">.
Se sigue en este mismo worktree: /start-issue lo cambia a la rama nueva, sin crear otro.
Empieza con /start-issue <issue de la etapa o #<m>>.
```

La línea del worktree va solo si la sesión corre en un worktree (no en el
checkout principal ni en la nube). Una sub-issue de la misma madre y una
tanda nueva de la misma issue comparten el worktree de la anterior: por eso
el camino 2 es `/clear` aquí mismo, sin otra carpeta ni otra sesión. El
worktree no puede tener cambios sin commitear cuando se empiece.

Una etapa de la misma issue empieza después del merge del PR #<n>: antes,
`start-issue` retomaría esta rama. Si el PR no está mergeado, el camino 1
y el prompt lo dicen ("después del merge del PR #<n>").

Solo se ofrece: no empieces lo siguiente hasta que el usuario lo pida.

## Notas

- Nunca `--no-verify` ni `git push --force`.
- Para mergear después de terminar, `close-pr`.
