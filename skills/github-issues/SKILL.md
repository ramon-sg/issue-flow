---
name: github-issues
description: |
  Crea una issue corta y fácil de entender en el repo (o en otro): cabecera
  de tres líneas, plantilla según sea bug o feature, criterios de aceptación
  verificables, labels, slug de rama y assignee. Revisa duplicados, parte en
  sub-issues lo que pasa del tope de horas, muestra el borrador y crea solo
  con confirmación. Solo REST, así que funciona también en la nube de Claude.
  Usar cuando: (1) El usuario pide crear una issue, (2) Un hallazgo fuera de
  alcance debe quedar registrado en vez de arreglarse en el momento, (3) Hay
  que registrar un bug o una mejora, (4) Un plan deja trabajo para después o
  para otro repo, (5) Hay que adjuntar una captura a una issue, (6) Una
  issue es grande y hay que partirla en sub-issues.
---

Responde al usuario en el idioma en que te escribe.

## Cómo se corren las herramientas

Corre `@ramon-sg/github-rest` y `@ramon-sg/issue-flow` con el ejecutor y la versión de `.agents/runner.json`: con `"runner": "bun"` (o sin `runner`), `bun x --bun <paquete>@<versión> <args>`; con `"node"`, `npx --yes <paquete>@<versión> <args>`. Abajo, `github-rest …` e `issue-flow …` abrevian ese comando.

# Issues de GitHub

Una issue es un prompt para quien la resuelva, persona o agente. Las cortas,
que dicen dónde mirar y cómo se comprueba, se resuelven mejor.

> **Regla de oro:** nunca crear ni editar una issue sin el OK explícito del
> usuario. "Ajusta" o "corrige" no es un OK para crear.

Hay un caso en que el OK ya está dado: la skill `topics` con `--create` o
`--start` crea la issue de un tema sin mostrarla, con las condiciones que ella
dice.

**Al editar una issue de un tema** (label `topic`), conserva tal cual su
última línea, ``Tema: `<id>` ``: de ella sale el estado del tema. Si agregas
algo, va antes.

**Lo propio de este repo está en `project.md`**, en esta misma carpeta: el
assignee, la taxonomía de labels, si hay un label para que un agente la tome
solo y los topes. Léelo antes de clasificar. Si no existe o sigue igual que
la plantilla, vale lo de esta skill.

Todo va por REST: `github-rest` y
`gh api`. Nunca `gh issue create`, `gh issue edit` ni `gh search`: usan
GraphQL, que la nube de Claude bloquea. `github-rest` llama a `gh` por
dentro: sirve para no usar GraphQL, no para trabajar sin token. Si
`gh auth status` falla, detente y dilo. El repo sale del `origin` del
checkout; para otro, agrega `-R <owner>/<repo>`.

## 0. ¿Va en una issue?

Cuando la issue nace de un hallazgo en una rama (un comentario de review, un
check de CI, una auditoría), primero mira de dónde viene
(`git log origin/<base>..HEAD` y el diff de esos commits):

- **Lo causó un commit de esta rama:** no va en una issue. Se arregla en la
  rama, aunque esté lejos de lo que pide la issue de la rama.
- **Tiene que ver con lo que la rama intenta arreglar** (el mismo bug por
  otro camino, un caso que el arreglo no cubre): tampoco va. Se arregla en
  la rama.
- **Es parte de otra issue:** no se crea ni se arregla en la rama. Se dice
  así: "no se corrige aquí porque es parte de #N", con el criterio de #N
  que lo cubre.
- **Nada de lo anterior:** está fuera de alcance. Sigue al paso 1.

En los dos primeros casos, devuelve el hallazgo a quien te llamó para que
lo arregle. No hay borrador.

## 1. Buscar duplicados

```bash
gh api -X GET search/issues \
  -f q='repo:<owner>/<repo> is:issue is:open <palabras clave>' \
  --jq '.items[] | "#\(.number) \(.title)"'
```

Si una cubre lo mismo, muéstrala y pregunta si se comenta ahí. Si cubre una
parte, se enlaza.

## 2. Clasificar

Infiere todo y déjalo editable en el borrador.

- **Tipo**, siempre uno: una label de `branch.types.labels` en
  `.agents/flow.json`, el mismo mapa label → tipo de rama que usa
  `issue-flow`. Sin `flow.json` o sin esa clave, valen las de GitHub:
  `bug` (`fix`), `enhancement` (`feat`), `documentation` (`docs`) y `spike`
  (`spike`). Si el repo define las suyas (`{"feature": "feat", "chore":
  "chore"}`), se ofrecen solo esas y no se piden las de GitHub.
  El tipo de rama elige la plantilla: `fix` es un bug; cualquier otro
  (`feat`, `docs`, `spike`, `chore`…), una feature.
- **El resto**, con la taxonomía de `project.md`. Sin taxonomía, solo los
  labels que ya existen:

  ```bash
  github-rest label list
  ```

- **`topic`, `autopilot` y `needs-human`** son de los temas y del trabajo sin
  preguntar. El repo los usa si tiene `docs/topics/` o si su `project.md` lo
  pide. Si no, no los propongas ni ofrezcas crearlos.
- **Nunca crear labels de pasada.** GitHub crea el label que no existe al
  crear la issue, así que antes del borrador compara con la lista. Si falta
  uno de los que el flujo espera (los de tipo, `P1` a `P4`, los de `labels` en
  `.agents/flow.json` y, si el repo los usa, `topic`, `autopilot` y
  `needs-human`), el borrador lo dice y ofrece crearlos todos de una vez, con
  el color y la descripción del flujo:

  ```bash
  issue-flow labels sync --dry-run   # qué faltan
  issue-flow labels sync             # solo con OK
  ```

  `labels sync` crea también `topic`, `autopilot` y `needs-human`. Si el repo
  no los usa, no lo corras: crea solo los que faltan, con los datos que da
  `issue-flow labels sync --dry-run --json`:

  ```bash
  gh api -X POST repos/<owner>/<repo>/labels \
    -f name='<nombre>' -f color='<color>' -f description='<descripción>'
  ```

  Un label que no está en esa lista no se crea: se propone sumarlo a
  `labels` en `.agents/flow.json` (no al `project.md`, que con
  `claude-repo-guard` el agente no puede escribir). Muestra el texto exacto; si
  tienes bloqueado `.agents/flow.json`, lo edita la persona. Nada se crea sin OK.
- **Tamaño:** estima las horas del trabajo (código, tests y review). Si pasa
  del tope, se parte en el paso 4.
- **Label de agente:** solo si `project.md` define uno y la issue cumple
  todas sus condiciones. Si falta una, no va, y el borrador dice cuál.
  `autopilot` no es ese label: dice cómo se trabaja la issue, y la empieza una
  persona. Propónlo si el repo usa los labels de temas y la issue no cae en
  «Cuándo no va» de `autopilot.md`, en la carpeta de `start-issue`.

## 3. Redactar

Título y cuerpo en el idioma de las issues del repo (`project.md`; si no
dice nada, el de las issues abiertas). El slug de la rama va en inglés. El
estilo es el de `narrative-summary` si está instalada: oraciones cortas, voz
activa, sin relleno.

**Título:** la tarea o el síntoma, en 10 palabras o menos, sin la solución
ni punto final ("El detalle del pedido no se actualiza al volver").

**Bug**, tipo de rama `fix` (150 palabras como máximo, sin contar los
pasos, el error ni los logs: en un bug son lo que más ayuda a resolverlo):

```markdown
**Qué falla:** <quién hace qué y qué ve, frente a lo esperado>.
**Por qué importa:** <una frase, con un número o un caso>.
**Hecho cuando:** <lo que se ve cuando funciona, por ejemplo "responde 401">.

**Cómo reproducirlo**
1. <paso>
2. <paso>

Error: `<texto exacto, copiado>`   (si hay un error; si no, se omite)

```
<log o stack trace, si hay; recortado a lo pertinente>
```

**Dónde mirar** (hipótesis, no hechos)
- `ruta/archivo.ts` — <por qué>

**Criterios de aceptación**
- [ ] <resultado observable>

**Slug de rama**
`<slug>`
```

**Feature**, cualquier otro tipo de rama (250 palabras como máximo):

```markdown
**Qué se pide:** <el resultado, para quién>.
**Por qué importa:** <el caso concreto que hoy no funciona>.
**Hecho cuando:** <el resultado observable principal>.

**Fuera de alcance**
- <lo que no se hace>

**Dónde mirar**
- `ruta/` — <patrón a imitar o pieza que cambia>

**Criterios de aceptación**
- [ ] <de 1 a 5, cada uno comprobable>

**Slug de rama**
`<slug>`
```

Reglas:

- En un bug, el test de regresión no se escribe como criterio: se da por
  hecho. Los criterios dicen lo observable.
- Cada criterio es observable ("`GET /api/orders/7` devuelve 404 para un
  pedido ajeno"), no una intención ("mejorar la seguridad").
- Nombra archivos, módulos o símbolos que se puedan buscar; evita mandar a
  leer documentos largos.
- **El cuerpo se basta solo:** nada de "como conversamos" ni rutas locales.
  En otro repo, los archivos de este van con su URL de GitHub.
- **Nunca** secretos, tokens, URLs firmadas ni datos personales.
- Si no cabe en el tope de palabras, son dos issues (paso 4), o es una
  feature que necesita plan (`planning`, si está instalada).

Comprueba el cuerpo antes de mostrarlo:

```bash
bash <carpeta de esta skill>/check-issue.sh <archivo-del-cuerpo> <tipo de rama>
```

El tipo de rama es el de la label (`fix`, `feat`, `chore`…): `fix` se
revisa como bug y cualquier otro como feature. Los topes salen de
`project.md`.

**Slug de rama:** solo el slug, en inglés, en minúsculas, con guiones y de
40 caracteres como máximo; describe el cambio (`order-detail-refresh`). La
rama completa la arma `issue-flow` con la plantilla del repo
(`branch.template` en `.agents/flow.json`, por defecto
`<tipo>/<número>-<slug>`), con el número de la issue y el tipo de rama
del label según `branch.types.labels` (por defecto `bug` → `fix`,
`enhancement` → `feat`, `documentation` → `docs`, `spike` → `spike`). Así
el cuerpo se escribe antes de que la issue tenga número y no queda viejo
si cambia el label. A las issues que ya existen sin el bloque se
les agrega con `issue-flow issue branch --missing`.

## 4. Partir lo que pasa del tope

Una issue grande se estima mal y deja un PR que nadie revisa bien. El tope,
en horas, sale de `project.md` (8 h si no dice nada):

```bash
bash <carpeta de esta skill>/check-issue.sh --split-cap
```

Si la estimación del paso 2 no pasa del tope, sigue al paso 5. Si pasa:

- **Bug (`fix`):** no se parte al crearlo, porque antes de conocer la causa
  no se sabe qué hay que hacer. Se crea entero y el primer criterio es
  buscar la causa con tiempo fijo ("en 2 h como máximo, la causa queda
  escrita en la issue o hay una hipótesis descartada"). Con la causa a la
  vista, si el arreglo pasa del tope, se parte entonces con este paso.
- **Trabajo que no se sabe cómo hacer:** tampoco se parte; va como `spike`
  con tiempo fijo, o a `planning` si está instalada.
- **Trabajo conocido:** se parte en una **issue madre** y sus **sub-issues**:
  - La madre es la issue completa, con la plantilla de su tipo: qué se
    pide, por qué y cuándo está hecho todo. Sus criterios son los del
    conjunto; no repite los de cada sub-issue.
  - Cada sub-issue es una issue completa (plantilla, criterios, slug de
    rama) que cabe en el tope de horas, con el mismo tipo, labels y
    assignee que la madre.
  - **La primera funciona de punta a punta y alguien la puede probar:** un
    camino angosto que cruza todas las capas (por ejemplo, un solo campo
    desde el formulario hasta la base), no "el modelo" o "la API". Las
    siguientes lo ensanchan, y cada una deja algo que se puede probar.
  - Van en el orden en que se hacen. Si una necesita otra, lo dice en
    "Dónde mirar" por su título; el número todavía no existe.
  - Cada cuerpo pasa `check-issue.sh` por separado.

## 5. Mostrar el borrador y esperar el OK

```
Repo:           <owner>/<repo>
Título:         <título>
Labels:         <tipo>, <los demás>
Faltan labels:  ninguno | <label> (con tu OK, `labels sync` los crea)
Rama:           <tipo>/<n>-<slug>   (slug de rama: <slug>)
Assignee:       <login>
Duplicados:     ninguno | #12 (parcial, enlazada)
Para un agente: sí | no (falta: <condición>) | el repo no usa ese label
Estimación:     <h> h (tope <tope> h)

<cuerpo>
```

Si se parte, es **un solo borrador**: la madre con el bloque de arriba y,
debajo, cada sub-issue numerada en orden con su título, su estimación, su
rama y su cuerpo. Las labels, el assignee y los duplicados se dicen una vez
en la madre. Un solo OK crea todas; si el usuario cambia una, se muestra el
borrador entero otra vez.

## 6. Crear (REST)

```bash
body_file=$(mktemp "${TMPDIR:-/tmp}/issue-body.XXXXXX")   # o en el scratchpad
cat > "$body_file" <<'EOF'
<cuerpo>
EOF
github-rest issue create --title "<título>" --body-file "$body_file" \
  --label "<tipo>,<otro>" --assignee <login>
```

Es una sola llamada: el cuerpo no lleva el número, así que no hay nada que
reemplazar después. Devuelve el número y la URL. Si avisa que GitHub ignoró
un label o un assignee, dilo. Devuelve la URL y la rama
(`<tipo>/<número>-<slug>`).

**Con sub-issues:** crea la madre, después cada sub-issue en orden y cuelga
cada una de la madre. El endpoint pide el `id` de la sub-issue, no su
número:

```bash
id=$(gh api repos/<owner>/<repo>/issues/<sub> --jq .id)
gh api -X POST repos/<owner>/<repo>/issues/<madre>/sub_issues -F sub_issue_id="$id"
```

`-F` manda el `id` como número, que es lo que pide el endpoint (`-f` lo
manda como texto). Si colgar una falla (el repo no tiene sub-issues, falta
permiso), la issue ya existe: no la borres ni la crees de nuevo. Dilo, y
con OK agrega a la madre la lista de las que faltan (`- [ ] #<sub>`).
Devuelve la URL de la madre y, por cada sub-issue, su URL y su rama.

## Adjuntar imágenes

La API de issues no acepta adjuntos. `attach-image.sh` sube la imagen y
devuelve el markdown (`--paste`, `--file <ruta>`, `--last-screenshot` o
`--clipboard`). Se sube **después** del OK, porque un adjunto de una issue
cancelada no se puede borrar. En el borrador se anuncia como
`[captura adjunta: <nombre>]`. Si no responde `201` (en la nube puede
estar bloqueado), crea la issue sin imagen y avisa.
