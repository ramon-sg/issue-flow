/**
 * @file The Spanish messages. Its shape is the shape of every catalog: `en.ts` must match.
 * Messages are strings or functions that build one.
 */
/** A PR state of GitHub in Spanish. */
function stateWord(state: string): string {
  return state === "MERGED"
    ? "INTEGRADO"
    : state === "CLOSED"
      ? "CERRADO"
      : state;
}

/** The word of the mark, apart so that no check reads these texts as marks. */
const CONCESSION = "CONCESSION";

export const es = {
  usage: {
    main: `Uso:
  issue-flow issue branch <n>... [--namer claude|title] [--json] [-R owner/repo]
  issue-flow issue branch --missing [--limit <n>] [--namer claude|title] [--dry-run | --yes] [--json] [-R owner/repo]
  issue-flow issue start <n> [--branch] [--dry-run | --yes] [--resume <rama> | --new] [--no-launch]
                             [--ask-permissions | --free [--no-repo-deny]] [--namer claude|title] [-R owner/repo]
  issue-flow issue start <n> --plan [--ask-permissions | --free] [--namer claude|title] [-R owner/repo]
  issue-flow issue start <n> --cloud | --here | --teleport | --adopt [...]
  issue-flow worktree setup [--only <paso>]
  issue-flow worktree teardown [--path <dir>]
  issue-flow worktree ports [--next]
  issue-flow worktree cleanup [--path <dir>]
  issue-flow worktree prune [--only <dir>] [--yes] [-R owner/repo]
  issue-flow pr worktree <n> [--no-setup] [-R owner/repo] [-- [<comando>...]]
  issue-flow pr mark ready|blocked|clear [-R owner/repo]
  issue-flow adapter setup [--only <paso>] | issue [<url>] | archive [-R owner/repo]
  issue-flow session
  issue-flow hook worktree-create | worktree-remove
  issue-flow apply [--yes] [--dry-run] [--json] [--recipe <nombre>,...]
  issue-flow doctor [--json]
  issue-flow labels sync [--update] [--dry-run] [--json] [-R owner/repo]
  issue-flow topics list [<grupo>] [--json] [-R owner/repo]
  issue-flow topics creatable <id> [-R owner/repo]
  issue-flow topics start <id> [--free] [-R owner/repo]
  issue-flow topics concessions [--due] [--json] [-R owner/repo]
  issue-flow topics decisions <id> --json [-R owner/repo]
  issue-flow topics check [--committed] [--strict] [--pull-request <n>] [<rama>...]
  issue-flow topics setup [--dry-run] [--json]
  issue-flow topics register [--dry-run] [--json]
  issue-flow --version [--json]

En cualquier comando: [--lang es|en] elige el idioma de los mensajes (español por defecto;
ISSUE_FLOW_LANG=es|en lo fija para siempre).

El slug sale del bloque "Slug de rama" de la issue, luego de Claude y luego del título,
y la rama de la plantilla del repo (si encaja, se usa un bloque "Rama sugerida" antiguo).
--missing agrega el bloque del slug a cada issue abierta que no lo tenga, después de confirmar.

issue start crea la rama en un worktree (o, con --branch, en este checkout), el commit
inicial, el push, el PR en borrador y la asignación, después de confirmar, y abre
Claude: en modo auto si el repo tiene claude-repo-guard, con tus ajustes con
--ask-permissions, sin sandbox ni preguntas con --free, y además sin las reglas deny
del repo con --free --no-repo-deny. --plan imprime la rama y el prompt como JSON y
no cambia nada. issue start --help explica cada flag.

--cloud confirma aquí y abre una sesión cloud de Claude que empieza la issue allá.
--here, dentro de una sesión cloud, la empieza en este checkout y no abre nada. --teleport
trae al worktree la sesión cloud anotada en el PR. --adopt la empieza en el worktree
que otra herramienta (Orca, Paseo) acaba de crear, sin preguntar ni abrir Claude.

worktree ejecuta los pasos de "worktrees" en .agents/flow.json: setup prepara este worktree,
teardown lo limpia antes de que se vaya (pasos, puertos, Docker), ports imprime o mueve su
bloque de puertos, cleanup borra el Docker de los worktrees borrados, y prune borra los
worktrees cuyo PR se fusionó o se cerró (no mientras la madre de la issue tenga otras
sub-issues abiertas, que lo comparten), y luego adelanta la base local a la de origin (solo
si no se pierde nada: ni con cambios donde está checked out, ni con commits que origin no
tenga). session es el hook SessionStart de Claude Code.

pr mark pone en el PR abierto de la rama la marca de que te espera (ready, terminado, o
blocked, detenido) o la quita (clear). La marca es la primera línea del cuerpo y vale solo
para el commit del PR en GitHub. ready pide que HEAD sea ese commit, corre antes topics
check --committed --strict y no marca si falla; blocked no necesita push.

pr worktree crea (o reutiliza) un worktree en la rama de un PR, para revisarlo y corregirlo;
con --, ejecuta el comando ahí (Claude si no das ninguno). adapter es lo que ejecutan Orca y
Paseo: setup cuando crean un worktree (sus pasos y, si vino de una issue, issue start
--adopt), issue para empezar uno a mano, y archive antes de borrarlo. hook implementa
WorktreeCreate y WorktreeRemove de Claude Code para claude --worktree.

apply deja el repo como esta versión lo necesita: .agents/flow.json (la primera vez, con
las recetas que sugieren sus archivos), .agents/runner.json (el ejecutor, Bun o Node, y los
issue-flow y github-rest exactos que corre), los atajos de package.json y los hooks, sin
devDependencies (quita las antiguas); nunca baja una versión, y rechaza un issue-flow más
nuevo o un rango en package.json. doctor los revisa. agent-kitchen apply ejecuta
apply en la versión que elige, junto con las skills, agent-cloud-kit y claude-repo-guard.
init y upgrade todavía ejecutan apply, con una advertencia, hasta la 0.4.0.

topics setup deja un checkout listo para los temas con el ejecutor y la versión de
.agents/runner.json: docs/topics/README.md, .github/workflows/topics.yml y una línea al final
del pre-push del repo (el de core.hooksPath si está dentro, o .husky/pre-push; no crea ningún
hook). No sobrescribe nada y dice lo que deja; --dry-run no escribe.

topics register anota dónde está en este equipo el checkout principal del repo, en
~/.config/agent-kitchen/board.json (o bajo XDG_CONFIG_HOME), con el repo de su origin.
No cambia nada más del archivo; --dry-run no escribe, y en la nube tampoco.

topics list muestra los temas de docs/topics/ en la rama base de origin (la trae antes) y en
qué está cada uno según sus issues y PRs; con un grupo, solo los suyos. creatable dice si se
puede crear la issue de un tema y, si no, por qué. start la crea si falta (con /topics en
el checkout principal; pide claude-repo-guard o --free) y la empieza como issue start, con
Remote Control: desde el teléfono la sesión se llama como el tema. Si la issue ya estaba
abierta, pregunta antes, como issue start. concessions muestra las concesiones abiertas, y
con --due las que ya toca retomar. decisions entrega, como datos, las decisiones de un tema:
las de la rama de su PR abierto o, sin uno, las de la rama donde se mergeó su último PR o
las de la rama base. check revisa en este checkout la forma de temas,
decisiones, concesiones y stubs, y que la rama de un tema traiga sus decisiones y pague lo
que su PR cierra; con --committed lee HEAD y no el disco, y con --strict (la CI) falla si no
puede leer git o GitHub. Sin rama usa la actual.

labels sync crea en GitHub las etiquetas que el flujo quiere ("labels" en .agents/flow.json:
los tipos de issue, P1 a P4, topic, autopilot y needs-human por defecto) que le faltan al
repo. Los nombres no distinguen mayúsculas y nunca se renombran ni se borran; --update
también corrige el color y la descripción de las que difieren.`,
    start: `Uso: issue-flow issue start <n> [flags]

Empieza la issue <n>: la rama (en un worktree, o en este checkout con --branch), el commit
inicial vacío, el push, el PR en borrador y la asignación, después de confirmar; luego abre
Claude ahí.

Las sub-issues de una misma issue madre comparten un worktree, con el nombre de la madre,
y también las tandas de una issue (-2, -3…). Si ese worktree existe, el inicio lo cambia a
la rama de la issue (una nueva sale de origin/<base>) en vez de crear otro; no puede tener
cambios sin commitear, y la rama que deja se borra solo si su PR se fusionó. Ejecutado
dentro de él, cambia de rama aunque haya una sesión abierta, así la siguiente sub-issue
empieza después de /clear. Desde otro lugar, un worktree que otra sesión está usando no
se toca y la issue recibe el suyo.

Flags:
  --dry-run            muestra lo que haría y no cambia nada
  -y, --yes            lo hace sin preguntar
  --branch             en este checkout en vez de un worktree
  --resume <rama>      toma esa rama de la issue
  --new                crea otra rama, aunque la issue ya tenga una
  --no-launch          deja todo listo y no abre Claude
  --namer claude|title quién nombra la rama cuando la issue no tiene bloque de slug
  -R owner/repo        otro repo distinto al del checkout
  --plan               imprime la rama y el prompt como JSON, y no cambia nada
  --cloud              abre una sesión cloud de Claude que empieza la issue allá
  --here               dentro de una sesión cloud, la empieza en este checkout
  --teleport           trae al worktree la sesión cloud anotada en el PR
  --adopt              la empieza en el worktree que Orca o Paseo acaba de crear
  --lang es|en         idioma de los mensajes (es por defecto, o ISSUE_FLOW_LANG)
  -h, --help           esta ayuda

Permisos del Claude que abre (uno como máximo):
  (ninguno)            modo auto si el repo tiene claude-repo-guard, si no tus ajustes
  --ask-permissions    tus ajustes: Claude pregunta antes de lo que no permiten
  --free               sin sandbox y sin preguntas, como claude:free
  --no-repo-deny       con --free: también sin las reglas deny de los ajustes del repo

Qué quita cada uno, y qué se queda:
  (ninguno), --ask-permissions
                       no quitan nada: el sandbox, las preguntas que hacen tus ajustes
                       y todas las reglas deny se quedan.
  --free               quita el sandbox y las preguntas. Todas las reglas deny se quedan:
                       las tuyas (~/.claude), las del repo (.claude/settings.json) y las
                       locales (.claude/settings.local.json).
  --free --no-repo-deny
                       además saca las reglas deny del .claude/settings.json del worktree
                       mientras Claude se ejecuta, y las vuelve a poner cuando termina; git
                       no ve el cambio mientras tanto. Tus reglas deny y las locales se
                       quedan, y también los hooks del repo, la atribución, CLAUDE.md, las
                       skills, los agentes y los servidores MCP. Si Claude cambia ese
                       archivo, las reglas vuelven a ponerse encima de su cambio, con una
                       advertencia para que lo revises. Si la terminal se cierra antes, el
                       siguiente issue start de la issue las vuelve a poner.

Desde los scripts del repo (issue:start, e issue:start:free, que agrega --free):
  npm run issue:start:free 42           npm pasa un número tal cual
  npm run issue:start -- 42 --free      pero se queda con los flags, salvo después de --
  pnpm issue:start 42 --free            pnpm, bun y yarn pasan todo
  bun run issue:start 42 --free
  yarn issue:start 42 --free
Un -- no estorba con ninguno: issue-flow lo quita.

issue:start:free no va con --ask-permissions, --cloud, --here ni --adopt: usa
issue:start para esos. --no-repo-deny va después, como cualquier flag:
  npm run issue:start:free -- 42 --no-repo-deny
  pnpm issue:start:free 42 --no-repo-deny`,
  },
  cli: {
    repoFlag: (flag: string): string => `-R espera owner/repo: ${flag}`,
    namer: (value: string): string => `--namer espera claude o title: ${value}`,
    flagNotWith: (flag: string, name: string): string =>
      `--${flag} no va con ${name}.`,
    askOrFree: "usa --ask-permissions o --free, no los dos.",
    noRepoDenyNeedsFree: "--no-repo-deny va con --free.",
    startNeedsNumber: "issue start necesita un número de issue.",
    resumeWithNew: "--resume no va con --new.",
    planConflicts:
      "--plan no va con --branch, --dry-run, --yes, --resume, --new ni --no-repo-deny.",
    oneWay: (ways: string[]): string =>
      `usa uno de --${ways.join(", --")}, no varios.`,
    wayNotWith: (way: string, other: string): string =>
      `--${way} no va con --${other}.`,
    groupExpects: (group: string, commands: string[]): string =>
      `${group} espera ${commands.join(", ")}.`,
    takesNoArguments: (command: string): string =>
      `${command} no lleva argumentos.`,
    adapterArguments: (command: string): string =>
      command === "issue"
        ? `adapter ${command} lleva como mucho una URL.`
        : `adapter ${command} no lleva argumentos.`,
    prExpects: "pr espera worktree o mark.",
    prMarkExpects: "pr mark espera ready, blocked o clear.",
    prNeedsNumber: "pr worktree necesita un número de PR.",
    topicsListArguments: "topics list lleva como mucho un grupo.",
    topicsDecisionsJson: "topics decisions solo entrega datos: agrega --json.",
    topicsNeedsId: (command: string): string =>
      `topics ${command} necesita el id de un tema.`,
    topicsBadId: (id: string): string =>
      `«${id}» no es el id de un tema: minúsculas sin acentos, números y guiones.`,
    pullRequestNumber: (value: string): string =>
      `--pull-request espera el número de un PR: ${value}`,
    labelsExpects: "labels espera sync.",
    missingCommand: "falta el comando.",
    unknownCommand: (words: string[]): string =>
      `comando desconocido: ${words.join(" ")}`,
    yesOrDryRun: "usa --yes o --dry-run, no los dos.",
    limit: (value: string): string =>
      `--limit espera un número positivo: ${value}`,
    missingNoNumbers: "--missing no lleva números de issue.",
    branchNeeds: "issue branch necesita números de issue, o --missing.",
    missingFlags: "--yes, --dry-run y --limit van con --missing.",
  },
  ask: {
    yesNo: "[s/N]",
  },
  start: {
    label: {
      issue: "Issue:",
      summary: "Resumen:",
      labels: "Etiquetas:",
      color: "Color:",
      mode: "Modo:",
      permissions: "Permisos:",
      actions: "Acciones:",
      note: "Nota:",
      found: "Encontrado:",
      planned: "Planeado:",
      branches: "Ramas:",
      newBranch: "Rama nueva:",
      branch: "Rama:",
      round: "Ronda:",
      session: "Sesión:",
      cloud: "Nube:",
    },
    none: "ninguno",
    no: "no",
    where: {
      both: "local y en origin",
      local: "solo local",
      origin: "solo en origin",
      deleted: "borrada",
    },
    branchText: (branch: string, where: string, own: number) =>
      `${branch} (${where}, ${own} commits propios)`,
    branchPr: (text: string, number: number, state: string) =>
      `${text}, PR #${number}, ${state}`,
    action: {
      cloud:
        "abrir la sesión cloud, que crea la rama, el commit, el PR y la asignación",
      rename: (current: string, branch: string) =>
        `renombrar la rama ${current} a ${branch}`,
      create: (base: string) => `crear la rama desde origin/${base}`,
      createWorktree: "crear el worktree en la rama",
      checkout: "cambiar a la rama",
      leave: (from: string) => `el worktree deja ${from}`,
      dropBranch: (from: string) => `borrar la rama local ya fusionada ${from}`,
      emptyCommit: "commit vacío",
      push: "push",
      draftPr: (first: string) => `PR en borrador (${first})`,
      partOf: (number: number, prs: string) =>
        `Part of #${number} en los PR abiertos (${prs})`,
      reopen: (number: number) => `reabrir el PR #${number}`,
      retitle: (number: number) => `actualizar el título del PR #${number}`,
      assign: (number: number) => `asignarte la #${number}`,
      noteSession: "anotar la sesión en el PR",
      onlySession: "ninguna: solo abrir la sesión",
      allDone: "ninguna: todo estaba hecho",
    },
    leftover: (merged: string, count: string, base: string) =>
      `${merged} tiene ${count} commits que no están en ${base}`,
    found: {
      branch: (text: string) => `rama ${text}`,
      pr: (number: number, state: string) => `PR #${number}, ${state}`,
      prTitle: (current: string, expected: string) =>
        `título del PR "${current}"; esperado "${expected}"`,
      worktree: (where: string) => `worktree en ${where}`,
    },
    round: (next: number, prs: string) => `${next} (ya integrado: ${prs})`,
    mode: {
      adopted: (dir: string) => `worktree adoptado en ${dir}`,
      here: "esta sesión (--here)",
      cloud: "cloud (la sesión crea la rama y el PR)",
      worktree: (where: string) => `worktree en ${where}`,
      shared: (where: string, head: number) =>
        `worktree en ${where}, compartido por el trabajo de #${head}`,
      branch: "rama en el checkout principal",
    },
    session: {
      teleportList: "cloud (la eliges de la lista de teleport)",
      teleported: (id: string) => `cloud ${id} (traída con teleport)`,
      resumed: " (ya existe, se retoma)",
      cloudNote: (url: string, command: string) =>
        `la issue tiene una sesión cloud (${url}). Para traerla: ${command}`,
    },
    permissions: {
      free: "ninguno: sin sandbox ni preguntas; las reglas de denegación siguen (--free)",
      freeNoRepoDeny:
        "ninguno: sin sandbox, sin preguntas y sin las reglas de denegación del repo; las tuyas siguen (--free --no-repo-deny)",
      ask: "tu configuración (--ask-permissions)",
      noGuard: "tu configuración (claude-repo-guard no está instalado)",
      auto: "modo auto, con el contexto de claude-repo-guard",
    },
    question: {
      continue: "¿Seguir con este trabajo?",
      another: "¿Crear otra rama para la issue?",
      round: (prs: string) =>
        `La issue ya tiene integrado: ${prs}. ¿Empezar una ronda nueva?`,
      start: "¿Empezar la issue?",
    },
    declined: "no se hizo nada.",
    declinedRound: "no se hizo nada. Si la issue ya está lista, ciérrala.",
    pick: {
      header: (number: number, count: number) =>
        `La issue #${number} ya tiene ${count} ramas:\n`,
      other: (proposed: string) => `  n) otra rama nueva: ${proposed}\n`,
      which: (count: number) => `¿Cuál? [1-${count}/n] `,
    },
    error: {
      outsideCheckout: "ejecútalo dentro de un checkout del repo.",
      wrongOrigin: (origin: string, repo: string) =>
        `el origin de este checkout es ${origin}, no ${repo}: la rama se subiría a otro repo. Ejecútalo en un checkout de ${repo}.`,
      notOnGithub: "no está en GitHub",
      noIssue: (number: number, repo: string) =>
        `la issue #${number} no existe en ${repo}.`,
      issueNotOpen: (number: number, state: string) =>
        `la issue #${number} está ${state}; no se empieza.`,
      fetchFailed: "no se pudo hacer fetch de origin",
      claudeBranch: (branches: string) =>
        `la issue tiene una rama de 'claude --worktree' (${branches}): abre esa sesión.`,
      noPropose: "no se pudo proponer una rama.",
      notHers: (branch: string, number: number, list: string) =>
        `la rama ${branch} no es de la issue #${number}. Sus ramas: ${list}`,
      listNone: "ninguna",
      manyYes: (count: number, list: string) =>
        `la issue tiene ${count} ramas (${list}): elige con --resume <rama> o --new.`,
      openPrGone: (number: number, branch: string) =>
        `el PR #${number} sigue abierto y apunta a la rama ${branch}, que ya no está ni en local ni en origin. Recréala con 'git fetch origin pull/${number}/head:${branch}' o cierra ese PR y empieza de nuevo.`,
      staleRefs: (branch: string) =>
        `la rama ${branch} está en GitHub pero no en las refs locales de origin, que parecen viejas: ejecuta 'git fetch origin' e inténtalo de nuevo.`,
      checkedOut: (branch: string, at: string, command: string) =>
        `la issue ya tiene la rama ${branch} (en ${at}): sigue ahí con '${command}'.`,
      teleportNoBranch: (number: number, command: string) =>
        `la issue #${number} no tiene rama: empiézala con '${command}' (o sin flags).`,
      branchInWorktree: (branch: string, at: string) =>
        `la rama ${branch} ya está en el worktree ${at}; ejecútalo sin --branch.`,
      dirtyMain:
        "el checkout principal tiene cambios sin commitear; haz commit o stash antes. No se hace stash.",
      dirExists: (dir: string, branch: string) =>
        `${dir} ya existe y no es un worktree de ${branch}; revísalo a mano.`,
      sharedDirty: (dir: string, from: string) =>
        `la issue comparte el worktree ${dir}, que está en ${from} con cambios sin commitear; haz commit o stash primero. No se hace stash.`,
      worktreeFailed: (err: string, command: string) =>
        `no se pudo crear el worktree: ${err}. Si un sandbox lo detuvo, ejecuta en una terminal: ${command}`,
      mainNotOnBase: (base: string) =>
        `el checkout principal no está en ${base}.`,
      baseAhead: (base: string) =>
        `${base} local tiene commits que no están en origin/${base}; resuélvelo a mano.`,
      baseDiverged: (base: string) =>
        `${base} local se separó de origin/${base}`,
      checkoutFailed: (branch: string) => `no se pudo cambiar a ${branch}`,
      createFailed: (branch: string) => `no se pudo crear ${branch}`,
      commitFailed: "no se pudo hacer el commit inicial",
      pushFailed: (branch: string) => `no se pudo hacer push de ${branch}`,
      deleteWorktreeFailed: (where: string) =>
        `no se pudo borrar ${where} (su teardown ya corrió)`,
      baseCheckoutFailed: (base: string) => `no se pudo cambiar a ${base}`,
      deleteBranchFailed: (branch: string) => `no se pudo borrar ${branch}`,
      adoptInMain:
        "--adopt se ejecuta dentro de un worktree, no en el checkout principal.",
      adoptDetached: (root: string) =>
        `el worktree ${root} no está en una rama; no se adopta.`,
      adoptMany: (count: number, list: string, command: string) =>
        `la issue ya tiene ${count} ramas (${list}): sigue ahí con '${command}' y borra este worktree.`,
      adoptOne: (branch: string, where: string, command: string) =>
        `la issue ya tiene la rama ${branch} (${where}): sigue ahí con '${command}' y borra este worktree.`,
      adoptAt: (at: string) => `en ${at}`,
      adoptLocal: "local, sin worktree",
      adoptOrigin: "solo en origin",
      adoptNotFresh: (current: string) =>
        `la rama ${current} está en origin o tiene commits propios: solo se adopta un worktree recién creado.`,
      adoptDirty: (root: string) =>
        `el worktree ${root} tiene cambios sin commitear: solo se adopta un worktree recién creado.`,
      renameFailed: (current: string, branch: string) =>
        `no se pudo renombrar ${current} a ${branch}.`,
      hereTaken: (branch: string, at: string, command: string) =>
        `la rama ${branch} ya está en ${at}: sigue ahí con '${command}'.`,
      hereDirty:
        "este checkout tiene cambios sin commitear; haz commit o stash antes. No se hace stash.",
      cloudTaken: (branch: string, at: string, command: string) =>
        `la rama ${branch} ya está en ${at}: sigue ahí con '${command}', sin --cloud.`,
      cloudLocal: (branch: string) =>
        `la rama ${branch} es solo local: haz push o sigue sin --cloud.`,
      hereCheckout: (branch: string) =>
        `no se pudo dejar ${branch} en este checkout.`,
      hereLocalOnly: (branch: string) =>
        `la rama ${branch} es solo local (en otra máquina o checkout): haz push desde allá y ejecuta esto de nuevo.`,
      hereAhead: (branch: string) =>
        `la rama local ${branch} tiene commits que no están en origin; haz push o resuélvelo a mano.`,
      cloudBranchChars: (branch: string) =>
        `la rama ${branch} tiene caracteres que el prompt de la sesión cloud no puede llevar; renómbrala.`,
      cloudOpenFailed: "no se pudo abrir la sesión cloud.",
    },
    warn: {
      noTypeLabel: (number: number) =>
        `la issue #${number} no tiene etiqueta de tipo.`,
      forks: (prs: string) =>
        `la issue tiene PR desde un fork (${prs}): no se retoman desde aquí.`,
      manyDry: (count: number, list: string, command: string) =>
        `la issue ya tiene ${count} ramas (${list}): se propone una nueva. Para retomar una: ${command}.`,
      othersPartOf: (other: number, number: number) =>
        `no se pudo cambiar el PR #${other} a Part of #${number}; edítalo a mano.`,
      assignFailed: (number: number) =>
        `no se pudo asignarte la issue #${number}.`,
      retitleFailed: (number: number) =>
        `no se pudo actualizar el título del PR #${number}; edítalo a mano.`,
      badPattern: (pattern: string, file: string) =>
        `se omite "${pattern}" de ${file}: no es un patrón válido.`,
      copyFailed: (file: string) => `no se pudo copiar ${file} al worktree.`,
      denyShared:
        "otra sesión usa este worktree: las reglas de denegación del repo se quedan.",
      noteSession: (pr: number) =>
        `no se pudo anotar la sesión en el PR #${pr}.`,
      cloudBase: (base: string) =>
        `el checkout principal no está en ${base}: la sesión clona su rama actual.`,
      noColor: "no se pudo colorear la sesión; se abre sin color.",
      lockTakeover: (reason: string) =>
        `Se toma el lock de una sesión que ya no existe (${reason}).`,
      lockShared:
        "el worktree ya está bloqueado (¿hay otra sesión abierta?); se sigue sin bloquearlo.",
      familyUnread: (number: number) =>
        `no se pudo leer de GitHub si #${number} tiene issue madre o sub-issues; se empieza como una issue sin ellas.`,
      dropFailed: (branch: string) =>
        `no se pudo borrar la rama local ya fusionada ${branch}.`,
    },
    say: {
      ready: (number: number) => `Listo - issue #${number}`,
      openClaude: "Para abrir la sesión de Claude:",
      openCloud: "Para abrir la sesión cloud:",
      cloudOpen: (number: number) =>
        `La sesión cloud está abierta - issue #${number}`,
      bringHere: "Para traerla aquí:",
      branchLabel: "Rama",
      prLabel: "PR",
      prDraft: "en borrador",
      prDraftOf: (number: number) => `#${number} (en borrador)`,
      planLabel: "Plan abierto",
      worktreeLabel: "Worktree",
      baseLabel: "Base",
      teleporting: (number: number) =>
        `Trayendo la sesión cloud - issue #${number}`,
      sessionLabel: "Sesión",
      resumeLater: "Para retomarla después:",
      saved: (number: number) => `Sesión guardada - issue #${number}`,
      resume: "Para retomarla:",
      merged: (number: number) => `El PR se integró - issue #${number}`,
      branchGone: (branch: string) =>
        `La rama local ${branch} ya no existe: no hay nada que borrar.`,
      keepShared: "Otra sesión usa el worktree: no se ofrece borrarlo.",
      keepDirty: (dir: string) =>
        `${dir} tiene cambios sin commitear: no se borra nada.`,
      keepUnpushed: (branch: string) =>
        `${branch} tiene commits que no están en origin: no se borra nada.`,
      keepFamily: (head: number, open: string, command: string) =>
        `#${head} todavía tiene sub-issues abiertas (${open}), que comparten este worktree: no se borra nada. La siguiente empieza en él con '${command}'.`,
      ignoredToo: (files: string) =>
        `Sus archivos ignorados también se van: ${files}.`,
      deleteWorktree: "¿Borrar el worktree y la rama local?",
      backToBase: (base: string) => `¿Volver a ${base} y borrar la rama local?`,
      readyPr: (number: number) => `Listo - PR #${number}`,
      goIn: "Para entrar:",
    },
  },
  credentials: {
    title: "git no tiene credenciales de GitHub",
    why: [
      "Las necesita para hablar con origin (fetch y push).",
      "issue-flow no deja que git pida usuario y contraseña: GitHub ya no acepta contraseñas.",
    ],
    fixLabel: "Para que git use tu sesión de gh (una sola vez):",
    runNow: "¿Ejecutarlo ahora?",
    noGh: "gh no está instalado",
    installGh: "Instálalo desde https://cli.github.com y vuelve a intentarlo.",
    failed: "gh auth setup-git no funcionó",
    loginLabel: "Si gh no tiene sesión, inicia una y vuelve a intentarlo:",
    done: "Listo: git usa tu sesión de gh. Se intenta de nuevo.",
  },
  git: {
    untracked: (branch: string): string =>
      `no se pudo hacer que ${branch} siga a origin/${branch} (¿.git/config es de solo lectura, como en un sandbox?); haz push con 'git push origin HEAD'.`,
    updateFetch: (base: string): string =>
      `no se pudo traer ${base} de origin; ${base} local no se actualizó.`,
    updateAhead: (base: string): string =>
      `${base} local tiene commits que no están en origin/${base}; no se actualizó.`,
    updateMove: (base: string): string =>
      `no se pudo mover ${base} local a origin/${base}.`,
    updateDirty: (base: string, at: string): string =>
      `${base} está checked out en ${at} con cambios; no se actualizó. Ejecuta 'git pull --ff-only' ahí.`,
    updateMerge: (base: string, at: string): string =>
      `no se pudo actualizar ${base} en ${at}; ejecuta 'git pull --ff-only' ahí.`,
    noCredentials:
      "git no tiene credenciales de GitHub: ejecuta 'gh auth setup-git' y vuelve a intentarlo.",
  },
  denyRepo: {
    noFile: (file: string): string =>
      `el repo no tiene ${file}: no hay reglas de denegación que quitar.`,
    invalidJson: (file: string): string =>
      `${file} no es un JSON válido: sus reglas de denegación se quedan.`,
    noRules: (file: string): string =>
      `${file} no tiene reglas de denegación: no hay nada que quitar.`,
    lifted: (file: string): string =>
      `se quitaron las reglas de denegación de ${file} para esta sesión; vuelven cuando Claude termine.`,
    unreadable: (note: string, file: string): string =>
      `no se pudo leer ${note}; revisa las reglas de denegación de ${file} con git diff.`,
    brokenByClaude: (file: string): string =>
      `Claude dejó ${file} como JSON inválido, así que no se pudieron devolver sus reglas de denegación: arréglalo y agrégalas antes de hacer commit (git diff ${file}).`,
    changedByClaude: (file: string): string =>
      `Claude cambió ${file} durante la sesión: sus reglas de denegación volvieron encima de ese cambio; revísalo con git diff ${file}.`,
  },
  propose: {
    badSlug: (number: number, slug: string): string =>
      `#${number}: "${slug}" en "Slug de rama" no es un slug válido; se propone otro.`,
    problem: (number: number, problem: string): string =>
      `#${number}: ${problem}; se propone otro.`,
    prefixDiffers: (number: number, branch: string, type: string): string =>
      `#${number}: la rama sugerida ${branch} no empieza con ${type}/, el tipo de la issue; se usa igual.`,
    noValidName: (number: number): string =>
      `#${number}: Claude no dio un nombre válido; se usa el título.`,
    fromTitle: (error: string, count: number): string =>
      `${error}; se nombran ${count} issue(s) desde el título.`,
  },
  setup: {
    invalidJson: (path: string, detail: string): string =>
      `${path} no es un JSON válido (${detail}); arréglalo y ejecuta de nuevo.`,
    notObject: (path: string): string =>
      `${path} no es un objeto JSON; arréglalo y ejecuta de nuevo.`,
    hooksNotObject: (file: string): string =>
      `${file}: "hooks" no es un objeto; arréglalo y ejecuta de nuevo.`,
    hooksNotList: (file: string, event: string): string =>
      `${file}: hooks.${event} no es una lista de entradas; arréglalo y ejecuta de nuevo.`,
    movedHook: (event: string, from: string, to: string): string =>
      `se movió el hook ${event} de ${from} a ${to}`,
    rewroteHook: (event: string, runner: string): string =>
      `se reescribió el hook ${event} para usar ${runner}`,
    droppedCloud: (marker: string): string =>
      `se quitó el hook SessionStart de ${marker}: lo ejecuta issue-flow session`,
    addedHook: (event: string): string => `se agregó el hook ${event}`,
    keptRest: (name: string, version: string, needed: string): string =>
      `se mantiene ${name} ${version} (las skills necesitan ${needed} o más reciente: súbelo)`,
    keptFree: (free: string, start: string): string =>
      `se mantiene scripts: ${free}, que se salta el ${start} del repo: haz que ejecute ese con --free, o bórralo`,
    toolPinned: (name: string, from: string | null, to: string): string =>
      `tools: ${name} ${from === null ? "" : `${from} → `}${to}`,
    scriptSet: (name: string): string => `scripts: ${name}`,
    droppedDependency: (field: string, name: string): string =>
      `${field}: sin ${name}`,
    droppedScript: (name: string): string =>
      `scripts: sin ${name} (versión anterior)`,
    keptScript: (name: string): string =>
      `se mantiene scripts: ${name}, que el repo tiene con otro comando`,
  },
  steps: {
    onlyExpects: (config: string, names: string, only: string): string =>
      `--only espera un paso de setup de ${config} (${names === "" ? "no tiene ninguno" : names}): ${only}`,
    stepFailed: (
      name: string,
      code: number | null,
      run: string,
      root: string,
    ): string =>
      `el paso "${name}" falló${code === null ? "" : ` (salida ${code})`}; ejecuta '${run}' en ${root}.`,
    mainCheckoutConfig: (config: string): string =>
      `el ${config} del checkout principal`,
    sourceInvalid: (source: string, reason: string): string =>
      `${source} no es válido: ${reason}; se usan los pasos del checkout principal.`,
    sourceDiffers: (source: string): string =>
      `los pasos de setup salen de ${source}; los del checkout principal difieren (¿está atrasado? haz pull).`,
    waiting: "otro setup está preparando este worktree; se espera…",
    noSteps: (source: string): string =>
      `no hay pasos de setup en ${source}; no se ejecutó nada.`,
    noFreeBlock:
      "no queda ningún bloque de puertos libre en esta máquina; borra worktrees que ya no uses.",
    lockTimeout: (seconds: number, root: string): string =>
      `otro setup lleva más de ${seconds} s en marcha; no se ejecutó nada. Ejecuta 'issue-flow worktree setup' en ${root} cuando termine.`,
    skipped: (name: string, base: string, run: string, root: string): string =>
      `se omite "${name}": este worktree tiene código que no está en origin/${base}. Revísalo y ejecuta '${run}' en ${root} si confías en él.`,
    dockerOff:
      "Docker no está en marcha; los contenedores del worktree se quedan. Inicia Docker y ejecuta 'issue-flow worktree cleanup'.",
    dockerFailed: (projects: string): string =>
      `no se pudieron borrar los proyectos de Docker ${projects}; mira qué los retiene con 'docker ps -a --filter label=com.docker.compose.project=<proyecto>'.`,
    stopping: (root: string): string =>
      `se detienen las apps que corren en ${root}.`,
  },
  worktree: {
    insideCheckout: "ejecuta esto dentro de un checkout del repo.",
    teardownMain: "teardown es para worktrees, no para el checkout principal.",
    notOfRepo: (root: string): string =>
      `${root} no es un worktree de este repo.`,
    noPorts:
      'este repo no tiene puertos para worktrees: agrega "worktrees.ports" a .agents/flow.json.',
    portsMain: "los puertos son para worktrees, no para el checkout principal.",
    movedBlock: (base: number): string =>
      `el worktree pasa al bloque ${base}: reinicia lo que corre en él.`,
    dockerOff:
      "Docker no está en marcha; no se limpió nada. Inícialo y ejecuta 'issue-flow worktree cleanup'.",
    deleted: (what: string): string => `borrado: ${what}`,
    dockerStuck: (project: string): string =>
      `no se pudo borrar ${project}; mira qué lo retiene con 'docker ps -a --filter label=com.docker.compose.project=${project}'.`,
    lockedGone: (path: string): string =>
      `bloqueado por una sesión de issue-flow que ya no existe, no se toca: ${path} (libéralo con: git worktree unlock ${path})`,
    inUse: (path: string): string =>
      `en uso por una sesión de Claude, no se toca: ${path}`,
    locked: (lock: string, path: string): string =>
      `bloqueado${lock === "" ? "" : ` (${lock})`}, no se toca: ${path}`,
    notWorktree: (path: string): string => `${path} no es un worktree.`,
    dirty: (state: string, path: string): string =>
      `PR ${stateWord(state)}, pero con cambios sin commitear, no se borra: ${path}`,
    unpushed: (state: string, path: string): string =>
      `PR ${stateWord(state)}, pero con commits que no están en origin, no se borra: ${path}`,
    family: (state: string, path: string, head: number, open: string): string =>
      `PR ${stateWord(state)}, pero #${head} todavía tiene sub-issues abiertas (${open}) que lo comparten, no se borra: ${path}`,
    familyUnread: (state: string, path: string): string =>
      `PR ${stateWord(state)}, pero GitHub no dijo si su issue tiene sub-issues abiertas con las que compartirlo, no se borra: ${path}`,
    candidate: (state: string, path: string, branch: string): string =>
      `PR ${stateWord(state)}: ${path} (${branch})`,
    unread: (branches: string): string =>
      `no se pudieron leer de GitHub los PR de ${branches}; se dejaron como estaban.`,
    none: "No hay worktrees que borrar.",
    confirm: "¿Borrar los worktrees de arriba con su rama local y su Docker?",
    deletedNothing: "No se borró nada.",
    changed: (path: string): string =>
      `cambió desde la revisión, no se borra: ${path}`,
    removeFailed: (path: string): string =>
      `no se pudo borrar ${path} (su teardown ya corrió: su Docker y sus puertos ya no están); mira 'git -C ${path} status'.`,
    branchFailed: (branch: string): string =>
      `no se pudo borrar la rama local ${branch}.`,
  },
  adapter: {
    orcaFailed: (root: string): string =>
      `no se pudo preguntar a Orca de qué issue viene este workspace. Si viene de una, ejecuta 'issue-flow adapter issue <url-de-la-issue>' en ${root}.`,
    startFailed: (message: string): string =>
      `no se pudo empezar la issue del workspace: ${message}`,
    retry: (repo: string, number: number, root: string): string =>
      `para reintentar, ejecuta 'issue-flow adapter issue https://github.com/${repo}/issues/${number}' en ${root}`,
    notStarted: (number: number, message: string, retry: string): string =>
      `la issue #${number} no se empezó (${message}); ${retry}.`,
    notIssue: (url: string, repo: string): string =>
      `${url} no es una issue de ${repo}; no se hizo nada.`,
    mainCheckout:
      "una issue se empieza en un worktree, no en el checkout principal.",
    badConfig:
      "el .agents/flow.json del checkout principal no es válido; se limpia el Docker sin sus prefijos.",
    dockerFailed: (path: string): string =>
      `no se pudo borrar el Docker de ${path}; ejecuta 'issue-flow worktree cleanup' más tarde.`,
  },
  hook: {
    noName: "el hook no recibió un nombre de worktree.",
    prName: (number: string, name: string): string =>
      `para revisar un PR, ejecuta 'issue-flow pr worktree ${number}', no 'claude --worktree ${name}'.`,
    badName: (name: string): string =>
      `el worktree no puede llamarse '${name}'.`,
    notCheckout: (dir: string): string => `${dir} no es un checkout de git.`,
    fetchFailed: (base: string): string =>
      `no se pudo traer ${base}; se usa el origin/${base} local.`,
    noOrigin: (base: string): string =>
      `no existe origin/${base}, y el worktree no se hace sobre otra base.`,
    makeFailed: (path: string, detail: string): string =>
      `no se pudo hacer el worktree ${path}: ${detail}`,
    noPath: "el hook no recibió worktree_path; no se borra nada.",
    mainNever: "el checkout principal nunca se borra.",
    notOfRepo: (path: string): string =>
      `${path} no es un worktree de este repo; no se borra nada.`,
    uncommitted: (path: string): string =>
      `${path} tiene cambios sin commitear; se conserva. Míralos con 'git -C ${path} status'.`,
    deleteFailed: (path: string, detail: string): string =>
      `no se pudo borrar ${path} (su teardown ya corrió): ${detail}`,
    keptBranch: (branch: string): string =>
      `se conserva la rama ${branch}: tiene commits que no están en origin.`,
  },
  session: {
    noCloudKit: (bin: string, pkg: string): string =>
      `no corrió el setup del entorno (no existe ${bin}). En claude.ai, pon como script de setup del entorno: npx -y ${pkg}@1 setup. Vale para las sesiones nuevas.`,
    cloudFailed: (bin: string, root: string): string =>
      `agent-cloud-kit session falló; ejecuta '${bin} session' en ${root} para ver por qué.`,
    direnvFailed:
      "no se pudo cargar el .envrc con direnv; la sesión se queda con el entorno que heredó.",
    unstarted: (number: number): string =>
      `la issue #${number} no se empezó: su rama no está publicada y no tiene PR en borrador. Antes de trabajar, ejecuta la skill start-issue (${number}).`,
    dockerFailed: (projects: string): string =>
      `no se pudo borrar el Docker de los worktrees borrados (${projects}); ejecuta 'issue-flow worktree cleanup' para ver por qué.`,
  },
  pr: {
    fetchFailed: (branch: string): string =>
      `no se pudo traer ${branch} de origin`,
    elsewhere: (branch: string, where: string): string =>
      `${branch} está checked out en ${where}; revísala ahí, o cambia ese checkout a otra rama.`,
    makeFailed: (branch: string): string =>
      `no se pudo hacer el worktree de ${branch}`,
    noFastForward: (branch: string): string =>
      `la ${branch} local no avanza hasta origin/${branch}: ves otros commits que los del PR.`,
    noPr: (repo: string, number: number): string =>
      `${repo} no tiene el PR #${number}.`,
    fork: (number: number): string =>
      `el PR #${number} viene de un fork y su rama no está en origin; haz checkout a mano en un worktree con 'gh pr checkout ${number}'.`,
    title: (number: number, url: string): string => `PR #${number}: ${url}`,
    notOpen: (state: string): string =>
      `el PR está ${state === "closed" ? "cerrado" : state === "merged" ? "integrado" : state}.`,
    detached: "un HEAD suelto",
    wrongBranch: (path: string, current: string, branch: string): string =>
      `${path} está en ${current}, no en la rama del PR ${branch}; bórralo con 'git worktree remove ${path}'.`,
    notWorktree: (path: string): string =>
      `${path} existe y no es un worktree de este repo.`,
    created: (branch: string): string =>
      `Worktree en ${branch}: lo que hagas commit y push actualiza el PR.`,
    reusing: "El worktree ya existe; se reutiliza.",
    runFailed: (command: string, message: string): string =>
      `no se pudo ejecutar ${command}: ${message}`,
    mark: {
      detached: "HEAD no está en una rama: cámbiate a la rama del PR y repite.",
      noPr: (branch: string): string =>
        `no hay un PR abierto de ${branch}: ábrelo y repite.`,
      closed: (number: number): string =>
        `el PR #${number} ya no está abierto: no se marcó.`,
      notPushed: (number: number): string =>
        `HEAD no es el commit del PR #${number} en GitHub: falta el push (o traer lo que hay allá). No se marcó.`,
      unpushed: (number: number): string =>
        `HEAD no es el commit del PR #${number}: la marca queda en el commit que está en GitHub.`,
      several: (number: number, others: string): string =>
        `la rama tiene más PR abiertos (${others}): se marca el más nuevo, #${number}.`,
      dirty:
        "hay cambios sin commit: el «ok» se pide por lo que está en GitHub, no por lo que está en el disco.",
      checkFailed: "topics check falló: el PR no se marcó.",
      done: (number: number, mark: "ready" | "blocked" | null): string =>
        mark === null
          ? `PR #${number}: marca quitada.`
          : `PR #${number}: marcado ${mark}.`,
      unchanged: (number: number, mark: "ready" | "blocked" | null): string =>
        mark === null
          ? `PR #${number}: no tenía marca.`
          : `PR #${number}: ya estaba marcado ${mark}.`,
    },
  },
  apply: {
    unknownRecipe: (name: string, names: string): string =>
      `receta desconocida ${name}; las que hay son ${names}.`,
    askRecipe: (name: string, description: string): string =>
      `Receta ${name}: ${description} ¿Agregarla?`,
    notExact: (pinned: string, example: string, command: string): string =>
      `package.json tiene issue-flow ${pinned}, no una versión exacta: los hooks necesitan una. Fija una (como ${example}) y ejecuta '${command}' con el ejecutor de .agents/runner.json.`,
    hookOf: (file: string): string => `un hook de ${file}`,
    newer: (
      where: string,
      found: string,
      ours: string,
      command: string,
    ): string =>
      `${where} tiene issue-flow ${found}, más reciente que este ${ours}; ejecuta '${command}', o instala primero si se subió package.json a mano.`,
    topicsAt: (version: string, runner: string): string =>
      `topics check en v${version} con ${runner}`,
    topicsSetupStep: (runner: string): string =>
      `cambiaste este workflow: revisa su paso de instalación, nuestra línea ahora corre con ${runner}`,
    topicsCommand: (runner: string): string =>
      `la línea de topics check no es el comando de ${runner}, el ejecutor de .agents/runner.json: solo cambia su versión, revisa el comando`,
    topicsLinked: (version: string, runner: string): string =>
      `se llega por un enlace simbólico y no se escribe: pon a mano issue-flow ${version} con ${runner} en su línea de topics check`,
    topicsUnpinned: (found: string): string =>
      `la línea de topics check corre issue-flow ${found}, que no es una versión: se deja`,
    schemaAt: (version: string): string => `$schema en v${version}`,
    freshNew: "nuevo",
    freshPaseo: "nuevo, con las reglas de rama de paseo.json",
    keptKey: (key: string, now: string, says: string): string =>
      `se mantiene ${key} ${now} (la receta dice ${says})`,
    keptStep: (name: string, key: string): string =>
      `se mantiene el paso "${name}" de worktrees.${key}`,
    addedStep: (key: string, name: string): string =>
      `worktrees.${key}: se agregó "${name}"`,
    writeFailed: (path: string, code: string, already: string): string =>
      `no se pudo escribir ${path} (${code}): dentro de una sesión de Claude el sandbox lo bloquea; ejecuta apply desde tu terminal.${already}`,
    alreadyWrote: (done: string[]): string =>
      ` Ya escribió ${done.join(" y ")}; ejecutarlo de nuevo termina el resto.`,
    insideCheckout: "ejecuta apply dentro de un checkout del repo.",
    mainCheckout: (root: string): string =>
      `ejecuta apply en el checkout principal, ${root}, no en un worktree.`,
    nothingWritten:
      "no se escribió nada: los archivos del repo sugieren recetas; pasa --yes para tomarlas, o --recipe para elegir.",
    passYes: "pasa --yes o --recipe",
    reviewCommit: "revisa el diff y haz commit",
    askNode: "Bun no está instalado: ¿usar Node?",
    nothingWrittenRunner:
      "no se escribió nada: Bun no está instalado y no se aceptó Node; pasa --yes para usar Node.",
    already: (version: string): string => `Ya está en issue-flow ${version}.`,
    writes: (version: string): string => `issue-flow ${version}:`,
    wouldWrite: (version: string): string =>
      `issue-flow ${version} escribiría:`,
    next: (command: string | null): string =>
      `Siguiente: ${command === null ? "" : `ejecuta '${command}', `}revisa el diff y haz commit.`,
  },
  doctor: {
    insideCheckout: "ejecuta doctor dentro de un checkout del repo.",
    filesName: "archivos",
    runAgentKitchen: "ejecuta agent-kitchen apply",
    runApply: (command: string): string => `ejecuta ${command}`,
    valid: "válido",
    staleSchema: (version: string, hint: string): string =>
      `válido, pero su $schema no está en v${version}: ${hint}`,
    restMissing: (hint: string): string =>
      `sin entrada en "tools" de .agents/runner.json, y las skills lo llaman: ${hint}`,
    restOld: (found: string, needed: string): string =>
      `${found}, y las skills necesitan ${needed} o más reciente (es la que lleva adentro esta versión): súbela en .agents/runner.json`,
    flowMissing: (hint: string): string =>
      `sin entrada en "tools" de .agents/runner.json: ${hint}`,
    flowOther: (found: string, ours: string, hint: string): string =>
      `.agents/runner.json tiene ${found}, esta es ${ours}: ${hint}`,
    hookName: (event: string): string => `hook ${event}`,
    hookMissing: (file: string, hint: string): string =>
      `no está en ${file}: ${hint}`,
    hookAt: (found: string, ours: string, hint: string): string =>
      `en ${found}, esta es ${ours}: ${hint}`,
    pinsName: "pins de herramientas",
    scriptRunner: (name: string, runner: string, hint: string): string =>
      `la versión coincide, pero el atajo "${name}" no está escrito para ${runner}, el ejecutor de runner.json: ${hint}`,
    hookRunner: (runner: string, hint: string): string =>
      `la versión coincide, pero el hook no está escrito para ${runner}, el ejecutor de runner.json: ${hint}`,
    topicsUnpinned: (path: string, found: string): string =>
      `${path}: su línea de topics check corre issue-flow ${found}, que no es una versión: no se revisa`,
    noLegacy: "sin issue-flow ni github-rest",
    legacyLeft: (names: string, hint: string): string =>
      `${names} siguen en package.json; ahora van en .agents/runner.json: quítalas con apply (${hint})`,
  },
  labels: {
    status: {
      created: "creada",
      updated: "actualizada",
      ok: "ok",
      differs: "difiere",
      toCreate: "por crear",
      toUpdate: "por actualizar",
      failed: "falló",
    },
    differs: (found: string, wanted: string): string =>
      `tiene ${found}, el flow quiere ${wanted} (--update lo arregla)`,
    appeared: "apareció en GitHub mientras tanto: ejecuta labels sync de nuevo",
    truncated: (repo: string): string =>
      `no se pudieron leer todas las etiquetas de ${repo}; no se escribió nada, así no se crea ninguna dos veces.`,
  },
  branch: {
    noIssue: (number: number, repo: string): string =>
      `la issue #${number} no existe en ${repo}.`,
    addBlock: (count: number): string =>
      `¿Agregar el bloque "Slug de rama" a ${count} issue(s)?`,
    nothingWritten: "no se escribió nada: pasa --yes para agregar los bloques.",
    moreIssues:
      "GitHub tiene más issues de las que se leyeron; ejecútalo de nuevo después de esto.",
    jsonNeeds:
      "--missing --json necesita --dry-run o --yes: no hay terminal donde confirmar.",
    noType: (number: number): string =>
      `#${number}: no tiene etiqueta de tipo, así que su rama no tiene tipo hasta que la tenga.`,
    leftAlone: (number: number): string =>
      `#${number}: recibió un bloque de rama o se borró mientras tanto; se deja como está.`,
    added: (number: number): string => `#${number}: bloque agregado.`,
  },
  cantTellRepo:
    'no se sabe de qué repo se trata: ejecuta dentro de un checkout cuyo origin esté en GitHub, pasa -R owner/repo, o define GH_REPO o "repo" en .agents/flow.json.',
  initNowApply: (command: string): string =>
    `${command} ahora es apply: ejecuta 'issue-flow apply'. ${command} desaparece en la 0.4.0.`,
  goingOn: (message: string): string =>
    `${message}; se sigue con los valores por defecto.`,
  config: {
    decisionPathsSpelling:
      '"topics.decisionPaths": un patrón no lleva espacios alrededor ni «\\», que no calzan con nada: quítalos y separa las carpetas con «/».',
    decisionPaths:
      '"topics.decisionPaths" debe ser una lista de patrones de rutas del repo, sin «/» al principio ni «..».',
    notJson: (path: string, detail: string): string =>
      `${path} no es un JSON válido: ${detail}`,
    notJsonObject: (path: string): string => `${path} debe ser un objeto JSON.`,
    unknownKey: (key: string, known: string): string =>
      `clave desconocida "${key}". Conocidas: ${known}.`,
    nonEmptyString: (where: string): string =>
      `"${where}" debe ser un texto no vacío.`,
    mustBeObject: (where: string): string => `"${where}" debe ser un objeto.`,
    mustBeBoolean: (where: string): string =>
      `"${where}" debe ser true o false.`,
    branchType: (where: string): string =>
      `"${where}" debe ser un tipo de rama en minúsculas, como "feat".`,
    templateNeeds: (missing: string[]): string =>
      `"branch.template" necesita ${missing.join(" y ")}.`,
    namerChoice: '"branch.namer" debe ser "claude" o "title".',
    plansDirs:
      '"plans.dirs" debe ser una lista no vacía de carpetas relativas al repo.',
    colorOne: (where: string, colors: string): string =>
      `"${where}" debe ser uno de ${colors}.`,
    labelName: (where: string, max: number): string =>
      `"${where}" necesita un nombre de 1 a ${max} caracteres, sin espacios en los extremos.`,
    labelTwice: (name: string): string =>
      `"labels" tiene "${name}" dos veces (los nombres ignoran mayúsculas).`,
    labelObjectOrNull: (where: string): string =>
      `"${where}" debe ser un objeto o null.`,
    labelColor: (where: string): string =>
      `"${where}.color" debe ser seis dígitos hexadecimales, sin #, como "1d76db".`,
    labelDescription: (where: string, max: number): string =>
      `"${where}.description" debe ser un texto de hasta ${max} caracteres.`,
    repoFormat: '"repo" debe ser owner/repo.',
    stepsList: (where: string): string =>
      `"${where}" debe ser una lista de pasos.`,
    stepObject: (at: string): string =>
      `"${at}" debe ser un objeto con "name" y "run".`,
    stepName: (at: string): string =>
      `"${at}.name" debe tener letras minúsculas, dígitos y guiones.`,
    stepTwice: (where: string, name: string): string =>
      `"${where}" tiene dos pasos llamados "${name}".`,
    portCount: (key: string): string =>
      `"worktrees.ports.${key}" debe ser un número entero positivo.`,
    portsShape: '"worktrees.ports" debe ser true, false o un objeto.',
    portsEven: '"worktrees.ports.blocks" debe ser par.',
    portsRange: (min: number, max: number): string =>
      `"worktrees.ports" debe quedar entre ${min} y ${max}.`,
    dockerProjects:
      '"worktrees.dockerProjects" debe ser una lista de prefijos de proyectos de Compose (minúsculas, dígitos, - y _).',
  },
  namer: {
    notInPath: "claude no está en el PATH",
    failed: (message: string): string => `claude falló: ${message}`,
    exited: (status: string, detail: string): string =>
      `claude terminó con ${status}: ${detail}`,
    aSignal: "una señal",
    noDetail: "sin detalle",
  },
  recipeDescription: (name: string, fallback: string): string =>
    ({
      bun: "Instala las dependencias con bun en cada worktree, solo cuando su código está en la rama base.",
      direnv:
        "Permite el .envrc de cada worktree cuyo código está en la rama base, para que direnv (y los secretos que carga, Infisical por ejemplo) funcione ahí.",
      "docker-compose":
        "Le da a cada worktree su propio proyecto de Docker Compose y su bloque de puertos: lo levanta en el setup (solo cuando su código está en la rama base) y lo baja con sus volúmenes en el teardown. El archivo compose toma sus puertos de ISSUE_FLOW_PORT_BASE.",
      npm: "Instala las dependencias con npm ci en cada worktree, solo cuando su código está en la rama base.",
      pnpm: "Instala las dependencias con pnpm en cada worktree, solo cuando su código está en la rama base.",
      "staging-main":
        "El trabajo empieza desde staging y los PR van allá; main solo recibe los releases.",
    })[name] ?? fallback,
  topics: {
    setup: {
      created: (path: string): string => `${path}: se crea`,
      appended: (path: string): string => `${path}: el chequeo va al final`,
      writes: "topics setup escribió:",
      wouldWrite: "topics setup escribiría:",
      nothing: "No hay nada que escribir.",
      keptReadme: (path: string): string => `${path}: ya existe y se deja.`,
      keptWorkflow: (path: string): string =>
        `${path}: ya existe sin el chequeo y se deja: agrégale el paso de «En la CI» del README de issue-flow.`,
      noHook: (path: string): string =>
        `no hay un hook pre-push (${path}) y no se crea ninguno: quedan \`pr mark ready\` y la CI.`,
      keptLeaves: (path: string, line: string): string =>
        `${path}: puede salir antes de su final (exit o exec) y no se toca: donde salga, agrega antes la línea «${line}».`,
      keptUnfinished: (path: string, line: string): string =>
        `${path}: termina a la mitad de un comando (una «\\» o un heredoc sin cerrar) y no se toca: agrega antes de ese comando la línea «${line}».`,
      keptCrlf: (path: string): string =>
        `${path}: tiene finales de línea de Windows (CRLF) y no se toca: pásalo a LF y corre topics setup otra vez.`,
      notExecutable: (path: string): string =>
        `${path}: no es ejecutable y git lo ignora: dale el permiso (chmod +x).`,
      keptShell: (path: string, line: string): string =>
        `${path}: no es un script de sh y no se toca: haz que corra «${line}» y falle si ella falla.`,
      noRunner: (apply: string): string =>
        `.agents/runner.json no existe o no fija issue-flow: ejecuta apply primero (agent-kitchen apply, o ${apply} con tu ejecutor).`,
      noCheckout: "ejecuta topics setup dentro de un checkout del repo.",
      link: (path: string): string =>
        `${path} es un enlace simbólico: no se escribe nada a través de él.`,
    },
    register: {
      cloud:
        "esta es una sesión en la nube: no hay equipo donde anotar un checkout, no se escribió nada.",
      registered: (repo: string, path: string, was: string | null): string =>
        `${repo}: anotado en ${path}${was === null ? "" : ` (estaba en ${was})`}.`,
      would: (
        repo: string,
        path: string,
        was: string | null,
        file: string,
      ): string =>
        `${repo}: se anotaría en ${path} en ${file}${was === null ? "" : ` (ahora está en ${was})`}.`,
      already: (repo: string, path: string): string =>
        `${repo}: ya estaba anotado en ${path}.`,
      noCheckout: "ejecuta topics register dentro de un checkout del repo.",
      noOrigin: (root: string): string =>
        `${root} no tiene un origin de GitHub: no hay repo que anotar.`,
      busy: (lock: string): string =>
        `otro topics register tiene el candado, no se escribió nada. Si no hay ninguno en marcha, borra la carpeta ${lock} y vuelve a intentarlo.`,
    },
    board: {
      unreadable: (file: string, reason: string): string =>
        `no se puede leer ${file} (${reason}).`,
      unwritable: (file: string, reason: string): string =>
        `no se puede escribir ${file}: ${reason}`,
      notJson: (file: string): string =>
        `${file} no es JSON válido, no se toca: corrígelo.`,
      notObject: (file: string): string =>
        `${file} no es un objeto JSON, no se toca: corrígelo.`,
      reposNotObject: (file: string): string =>
        `"repos" de ${file} no es un objeto, no se toca: corrígelo.`,
      entryNotObject: (file: string, repo: string): string =>
        `"repos"."${repo}" de ${file} no es un objeto, no se toca: corrígelo.`,
      missing: {
        broken: (repo: string, why: string): string =>
          `no se sabe dónde está el checkout de ${repo}: ${why} Después ejecuta "issue-flow topics register" en ese checkout.`,
        notRegistered: (repo: string, file: string): string =>
          `${repo} no está anotado en ${file}: ejecuta "issue-flow topics register" en su checkout.`,
        relative: (repo: string, path: string): string =>
          `la ruta de ${repo} es relativa (${path}): ejecuta "issue-flow topics register" en su checkout.`,
        gone: (repo: string, path: string): string =>
          `el checkout de ${repo} no está (${path}): ejecuta "issue-flow topics register" en él, donde esté ahora.`,
        notCheckout: (repo: string, path: string): string =>
          `${path} no es el checkout principal de ${repo}: ejecuta "issue-flow topics register" en el que sí lo es.`,
        otherOrigin: (
          repo: string,
          path: string,
          origin: string | null,
        ): string =>
          `el origin de ${path} ${origin === null ? "no es de GitHub" : `es ${origin}`}, no ${repo}: ejecuta "issue-flow topics register" en el checkout de ${repo}.`,
      },
    },
    list: {
      state: {
        free: "libre",
        blocked: "bloqueado",
        "with-issue": "con issue",
        "in-progress": "en curso",
        done: "hecho",
        discarded: "descartado",
        unread: "sin leer",
      },
      attention: { ready: "espera tu ok", blocked: "detenido" },
      empty: (folder: string): string =>
        `No hay temas en ${folder}/. Planea un grupo con /topics new.`,
      goal: (value: string): string => `Objetivo: ${value}`,
      outOfScope: (value: string): string => `Fuera: ${value}`,
      order: (value: string): string => `Orden: ${value}`,
      waitsFor: (ids: string): string => `Espera a: ${ids}`,
      total: (all: number, free: number, done: number): string =>
        `${all} en total: ${free} libres, ${done} hechos.`,
      dueTitle: "Concesiones que toca retomar:",
      stubsTitle: "Stubs por conectar:",
      origin: (topic: string, issue: number, pr: number): string =>
        `tema ${topic} · issue #${issue} · PR #${pr}`,
      due: "toca retomarla",
      noConcessions: "No hay concesiones abiertas.",
      noneDue: "Ninguna concesión toca retomar.",
      noGroup: (id: string): string =>
        `no hay un grupo «${id}» en la rama base.`,
      notAGroup: (id: string): string => `«${id}» es un tema, no un grupo.`,
      truncated:
        "GitHub devolvió una lista incompleta: algunos estados pueden estar mal.",
      orphanIssue: (issue: string): string =>
        `la issue ${issue} lleva el label «topic» y no nombra un tema de la rama base.`,
      severalIssues: (id: string, issues: string): string =>
        `el tema «${id}» tiene varias issues abiertas: ${issues}.`,
      unread: (repo: string, ids: string, why: string): string =>
        `no se pudo leer ${repo}, así que estos temas quedan sin leer: ${ids}. ${why}`,
      concessionsUnread: (repo: string, why: string): string =>
        `no se pudieron leer las concesiones de ${repo}, así que faltan aquí: ${why}`,
      truncatedIn: (repo: string): string =>
        `GitHub devolvió una lista incompleta de ${repo}: algunos estados pueden estar mal, y un tema cuya issue no llegó queda sin leer.`,
      misplacedIssue: (issue: number, id: string, repo: string): string =>
        `la issue #${issue} nombra el tema «${id}», que se trabaja en ${repo}: desde este repo no cuenta.`,
      fetchFailed: (base: string): string => `no se pudo traer origin/${base}`,
      gitFailed: (command: string, why: string): string =>
        `falló «git ${command}»: ${why}`,
    },
    check: {
      guide: (path: string): string =>
        `el formato y sus ejemplos están en ${path}`,
      shallow: (base: string): string =>
        `el clon es superficial y no tiene de dónde sale la rama respecto de origin/${base}: en actions/checkout usa «fetch-depth: 0» (o corre «git fetch --unshallow»).`,
      noMergeBase: (base: string, why: string): string =>
        `no hay un commit común con origin/${base}. ${why}`,
      gitUnread: (why: string): string =>
        `no se pudo revisar contra la rama base: ${why}`,
      githubUnread: (why: string): string =>
        `GitHub no respondió y no se revisó lo que depende de él: ${why}`,
      issuesCut:
        "GitHub devolvió una lista incompleta de issues: un stub por conectar podría no verse.",
      noBranch:
        "HEAD no está en una rama: pásala como argumento (topics check <rama>).",
      branchElsewhere: (branch: string): string =>
        `la rama «${branch}» no está en lo que se revisa (HEAD) y no se le exigió nada: haz checkout de ella y repite.`,
      branchUnknown: (branch: string): string =>
        `no se encuentra la rama «${branch}» y no se le exigió nada: tráela (git fetch origin ${branch}) y haz checkout de ella. En la CI, pasa --pull-request <n> en vez de la rama.`,
      noIssue: (issue: number): string =>
        `el PR nombra la issue #${issue} y GitHub no la encuentra.`,
      publishesRepo: (
        work: { repo: string; visibility: string },
        main: { repo: string; visibility: string },
      ): string =>
        `${work.repo} (${work.visibility}) lo ve menos gente que ${main.repo} (${main.visibility}), y este archivo publicaría su nombre y el tema. Planéalo en un grupo de ${work.repo}.`,
      visibilityUnread: (repo: string, path: string): string =>
        `no se pudo leer quién ve ${repo}, que nombra ${path}: si lo ve menos gente que este repo, el archivo publicaría su nombre y el tema.`,
      mainVisibilityUnread: (repo: string): string =>
        `no se pudo leer quién ve ${repo}, y no se revisó si los temas publican el nombre de otro repo.`,
      noReason: (topic: string): string =>
        `esperaba el tema «${topic}», que este PR cierra, y su condición cambió sin motivo: agrega « — <motivo>» a «Se retoma».`,
      alreadyMet: (topic: string): string =>
        `esperaba el tema «${topic}», que este PR cierra, y su nueva condición ya se cumplió: págala o ponle una que falte por cumplirse.`,
      prsCut:
        "GitHub devolvió una lista incompleta de PR: el de la rama podría no verse.",
      noPr: (pr: number): string =>
        `el PR #${pr} no existe, o el token no tiene acceso al repo.`,
      baseUnread: (base: string): string =>
        `sin la base del PR se compara con origin/${base}, la configurada.`,
      noTopicLine: (label: string): string =>
        `lleva el label «${label}» y no dice su tema: súmale al final la línea «Tema: \`<id>\`».`,
      noDecisions: (issue: number, id: string): string =>
        `falta: la issue #${issue} es el tema «${id}», y todo tema deja sus decisiones aunque no haya tomado ninguna («Ninguna.»).`,
      oldDecisions: (issue: number): string =>
        `la rama no lo cambia: actualízalo con lo de la issue #${issue} y el PR.`,
      connectStub: (consumer: string, provider: string): string =>
        `«${consumer}» y «${provider}» quedan hechos con este PR: conéctalos y borra este stub.`,
      payConcession: (topic: string): string =>
        `esperaba el tema «${topic}», que este PR cierra: págala («status: paid») o ponle otra condición en «Se retoma», con su motivo.`,
      removedConcession: (topic: string): string =>
        `se borró y esperaba el tema «${topic}», que este PR cierra: restáurala y márcala «status: paid», o ponle otra condición. Si le cambiaste el nombre, conserva el anterior o márcala pagada.`,
    },
    diff: {
      todo: "deja un pendiente sin su issue: escríbela al lado, como «(#12)», o su concesión.",
      disabledRule: "apaga una regla sin decir por qué: agrega « -- <motivo>».",
      skippedTest:
        "salta un test sin decir por qué: agrega su issue o su concesión.",
      unnamed: (name: string): string =>
        `no nombra «${name}», que la rama suma o cambia: escríbelo entre comillas invertidas (una ruta también vale por su carpeta, terminada en «/»).`,
      missingSource: (path: string): string =>
        `una decisión cita «${path}» como fuente y ese archivo no existe: corrige la ruta, o quita las comillas invertidas si no es un archivo (sin ellas no se lee como tal).`,
      badPackageJson: (path: string, why: string): string =>
        `${path} no es JSON válido y no se revisaron sus dependencias: ${why}`,
      tooLarge: (path: string): string =>
        `${path} es demasiado grande para leerlo.`,
    },
    start: {
      several: (issues: string): string =>
        `${issues} Cierra las que sobran y vuelve a intentarlo.`,
      cutWithIssue: (issue: string, command: string): string =>
        `GitHub no entregó todas las issues y, además de la ${issue}, el tema puede tener otra abierta: vuelve a intentarlo, o empiézala con «${command}».`,
      needsHuman: (issue: string): string =>
        `la issue ${issue} tiene «needs-human»: la trabaja una persona y no se empieza con un agente.`,
      noGuard: (id: string): string =>
        `para crear la issue, Claude corre sin nadie que responda sus preguntas de permisos, y este repo no tiene claude-repo-guard. Instálalo, o escribe «/topics ${id}» en una sesión de Claude. Si aceptas que corra sin preguntar nada, usa --free.`,
      noClaude: (id: string): string =>
        `no está claude en el PATH: instálalo, o crea la issue con «/topics ${id}» desde una sesión.`,
      creating: (id: string): string =>
        `El tema «${id}» no tiene issue: Claude la crea.`,
      nothingCreated: (id: string, ended: string | null): string =>
        `${ended === null ? "claude terminó" : `claude falló (${ended})`} y no hay ninguna issue abierta del tema «${id}» (etiqueta «topic» y línea «Tema:»). Antes de repetir, mira en GitHub que no haya quedado a medias; si no la hay, escribe «/topics ${id}» en una sesión de Claude para ver qué la frena.`,
      createdButFailed: (
        issue: string,
        ended: string,
        command: string,
      ): string =>
        `claude creó la issue ${issue} y después falló (${ended}). No crees otra: revísala y empiézala con «${command}».`,
      goOn: (command: string): string =>
        `Para empezarla, revísala y ejecuta «${command}».`,
      busy: (id: string, lock: string): string =>
        `otra ejecución está creando la issue del tema «${id}»: espera a que termine y vuelve a intentarlo. Si no hay ninguna otra activa, borra la carpeta del bloqueo: ${lock}`,
      other: {
        noFlow: (repo: string, path: string, command: string): string =>
          `${path} no tiene .agents/flow.json, así que no se empieza nada de ${repo} ahí: ejecuta en esa carpeta «${command}».`,
        badFlow: (path: string, why: string): string =>
          `la configuración de ${path} no se puede usar: ${why}`,
        otherFlow: (path: string, configured: string, repo: string): string =>
          `el .agents/flow.json de ${path} dice que su repo es ${configured}, no ${repo}: corrige «repo» ahí, o bórralo.`,
        noSkill: (repo: string, path: string): string =>
          `${path} no tiene la skill topics, con la que Claude crea la issue en ${repo}: instálala ahí con skills-manager.`,
        noGuard: (repo: string, path: string): string =>
          `para crear la issue en ${repo}, Claude corre sin nadie que responda sus preguntas de permisos, y ${path} no tiene claude-repo-guard: instálalo ahí. Si aceptas que corra sin preguntar nada, usa --free.`,
        // oxlint-disable-next-line eslint/max-params -- each one is a word of the sentence
        oldFlow: (
          repo: string,
          path: string,
          version: string,
          command: string,
        ): string =>
          `para crear en ${repo} la issue de un tema de otro repo hace falta issue-flow ${version} o posterior, con su skill topics, y ${path} tiene algo anterior: ejecuta «${command}» en esa carpeta y vuelve a intentarlo.`,
        noTopics: (repo: string, path: string, command: string): string =>
          `la rama base de ${repo} no tiene docs/topics/, y sin esa carpeta «topics check» no revisa nada ahí: ejecuta «${command}» en ${path} y mergea lo que deja.`,
        noLabel: (repo: string, path: string, command: string): string =>
          `a ${repo} le falta el label «topic», con el que se reconoce la issue: ejecuta «${command}» en ${path}.`,
        badTexts: (folder: string): string =>
          `${folder} no es una carpeta, y ahí va el texto del tema mientras Claude crea la issue: bórralo y vuelve a intentarlo.`,
        noClaude: "no está claude en el PATH: instálalo.",
        creating: (id: string, repo: string, path: string): string =>
          `El tema «${id}» no tiene issue: Claude la crea en ${repo}, desde ${path}.`,
        nothingCreated: (
          topic: string,
          repo: string,
          ended: string | null,
          command: string,
        ): string =>
          `${ended === null ? "claude terminó" : `claude falló (${ended})`} y no hay ninguna issue abierta con la etiqueta «topic» y la línea «Tema: \`${topic}\`» en ${repo}. Antes de repetir, mira ahí que no haya quedado a medias; si no la hay, ejecuta «${command}».`,
      },
    },
    creatable: {
      prsCut: (repo: string): string =>
        `GitHub no entregó todos los PR de ${repo}, y puede faltar el abierto de este tema: vuelve a intentarlo.`,
      issuesCut:
        "GitHub no entregó todas las issues y este tema podría tener ya la suya: vuelve a intentarlo.",
      yes: (id: string): string => `Se puede crear la issue del tema «${id}».`,
      yesThere: (id: string, repo: string, command: string): string =>
        `Se puede crear la issue del tema «${id}», pero en ${repo}, no en este repo: la crea y la empieza «${command}».`,
      isGroup: (id: string): string =>
        `«${id}» es un grupo y no un tema: sus temas salen con «issue-flow topics list ${id}».`,
      unknown: (id: string): string =>
        `el tema «${id}» no existe en la rama base: no está en docs/topics/.`,
      unread: (id: string, repo: string): string =>
        `no se pudo leer todo lo de ${repo}, y el tema «${id}» podría tener ya su issue ahí: vuelve a intentarlo.`,
      otherMain: (origin: string, repo: string): string =>
        `el origin de este checkout es ${origin}, no ${repo}, y de ahí se leen los temas: ejecútalo en un checkout de ${repo}, o quita -R y GH_REPO.`,
      moreVisible: (
        work: { repo: string; visibility: string },
        main: { repo: string; visibility: string },
      ): string =>
        `${work.repo} (${work.visibility}) lo ve más gente que ${main.repo} (${main.visibility}), y la issue publicaría ahí el texto del tema. Planéalo en un grupo de ${work.repo}.`,
      visibilityUnread: (unread: string, repo: string): string =>
        `no se pudo leer quién ve ${unread}, y la issue podría publicar el texto del tema: vuelve a intentarlo. Si ${repo} lo ve más gente que el repo principal, planéalo en un grupo de ${repo}.`,
      waits: (ids: string): string => `espera a: ${ids}.`,
      hasIssue: (issue: string): string => `ya tiene issue: ${issue}.`,
      done: (issue: string): string => `ya está hecho en la issue ${issue}.`,
      discarded: (issue: string): string =>
        `se descartó en la issue ${issue}; para retomarlo, reabre esa.`,
    },
    parse: {
      unclosedFence:
        "hay un bloque de código sin cerrar: nada de lo que sigue se lee.",
      unreadEntry: (line: string): string =>
        `la línea «${line}» del frontmatter no se lee: escríbela como «clave: valor», sin sangría.`,
      unknownKey: (key: string, known: string[]): string =>
        `«${key}» no se lee en este frontmatter. Usa una de: ${known.join(", ")}.`,
      noReadme:
        "falta su README.md: créalo con el título, «Objetivo», «Fuera», «Orden» y la sección «## Ante la duda».",
      noTitle: "falta el título: agrega una línea «# <título>».",
      folderSlug:
        "cambia el nombre de la carpeta a un slug: minúsculas sin acentos, números y guiones.",
      fileSlug:
        "cambia el nombre del archivo a un slug: minúsculas sin acentos, números y guiones.",
      missingField: (name: string): string =>
        `falta «${name}»: escríbelo como «- ${name}: …».`,
      noSection: (title: string, fields: string[]): string =>
        `falta la sección «## ${title}», con ${fields.map((name) => `«- ${name}: …»`).join(", ")}.`,
      noDescription: "falta la descripción: escríbela después de los campos.",
      extraPhase: "sobra «Fase»: ya la dice el README.md de su grupo; bórrala.",
      badRepo: (value: string): string =>
        `«Repo» debe ser owner/name, no «${value}»; bórralo si es el repo principal.`,
      unknownField: (name: string, known: string[]): string =>
        `«${name}» no es un campo que se lea aquí. Usa uno de: ${known.join(", ")}; o escribe la línea sin la forma «- Nombre: valor».`,
      repeatedField: (name: string): string =>
        `«${name}» está dos veces: deja una sola.`,
      strayField: (name: string): string =>
        `una línea con «${name}:» no se lee como campo: los campos van justo después del título, como «- ${name}: …» y sin sangría. Si es parte del texto, cambia la frase.`,
      repeatedSection: (title: string): string =>
        `la sección «## ${title}» está dos veces: deja una sola.`,
      extraFolder:
        "sobra esta carpeta: lo que tiene adentro no se lee. Sube sus archivos un nivel.",
      notMarkdown:
        "no se lee: cambia su nombre para que termine en .md, o sácalo de la carpeta.",
      repeatedId: (id: string, other: string): string =>
        `el id «${id}» se repite en ${other}: cambia el nombre de uno.`,
      sameAsGroup: (path: string): string =>
        `el tema se llama igual que el grupo ${path}/: cambia el nombre de uno.`,
      sameAsTopic: (path: string): string =>
        `el grupo se llama igual que el tema ${path}: cambia el nombre de uno.`,
      unknownTopic: (id: string): string =>
        `nombra el tema «${id}», que no existe: corrige el id o escribe «nada».`,
      inventsOtherRepo: (
        id: string,
        repo: string | null,
        own: string | null,
      ): string =>
        `«Inventa» solo nombra temas del mismo repo, y «${id}» es ${repo === null ? "del repo principal" : `de ${repo}`}: ponlo en «Espera a» o agrega un tema que conecte los dos.${repo === null || own === null ? " Si en realidad es el mismo repo, quita «Repo» del que lo tiene." : ""}`,
      waitingCycle: (cycle: string): string =>
        `se espera en círculo: ${cycle}. Quita una de esas esperas.`,
    },
    decisions: {
      noTopic: (id: string): string =>
        `no existe el tema «${id}»: el archivo se llama como su tema.`,
      headTopic: (id: string): string =>
        `falta «topic: ${id}» en el frontmatter.`,
      headIssue: "falta «issue: <número>» en el frontmatter.",
      headPrs: "falta «prs: [<número>]» en el frontmatter.",
      wrongIssue: (issue: number): string =>
        `el frontmatter tiene que decir «issue: ${issue}».`,
      missingPr: (pr: number): string => `falta sumar el PR #${pr} a «prs».`,
      noSection: (title: string): string => `falta la sección «## ${title}».`,
      noEntries: (title: string): string =>
        `«${title}» no tiene entradas: si no hubo, escribe solo «Ninguna.» o «Ninguno.».`,
      badHeading: (line: string): string =>
        `cada entrada empieza con «### <número>. <qué>», no con «${line}».`,
      inEntry: (title: string, entry: number, problem: string): string =>
        `«${title}» ${entry}: ${problem}`,
      wrongNumber: (expected: number): string =>
        `le toca el número ${expected}.`,
      unknownSource: (sources: string[]): string =>
        `la fuente empieza con una de estas: ${sources.join(", ")}.`,
      noDetail: (source: string): string =>
        `después de «${source}» va « — » y de dónde salió o por qué.`,
      noCitation: (source: string): string =>
        `la fuente «${source}» tiene que citar un archivo, un enlace o una issue.`,
      strayField: (name: string): string =>
        `una línea con «${name}:» no se lee como campo: los campos van justo después del «### …» de su entrada, como «- ${name}: …» y sin sangría. Si es parte del texto, cambia la frase.`,
    },
    concessions: {
      headTopic: "falta «topic: <id>» en el frontmatter.",
      headIssue: "falta «issue: <número>» en el frontmatter.",
      headPr: "falta «pr: <número>» en el frontmatter.",
      badStatus:
        "el frontmatter tiene que decir «status: open» o «status: paid».",
      badCode:
        "«code» solo se escribe como «code: none», si no hay nada que marcar en el código.",
      noTopic: (id: string): string =>
        `nombra el tema «${id}», que no existe: corrige el id.`,
      badRevisit: (value: string): string =>
        `«Se retoma» no puede ser «${value}»: escribe «tema <id>», «fecha AAAA-MM-DD» o «señal: <algo que se note>», y si quieres, « — » y el motivo.`,
      strayField: (name: string): string =>
        `una línea con «${name}:» no se lee como campo: los campos van justo después del título, como «- ${name}: …» y sin sangría. Si es parte del texto, cambia la frase.`,
    },
    marks: {
      noStub:
        "es un stub sin su marca: escribe «STUB(<quien lo usa>, <quien lo entrega>)» en un comentario de sus primeras 10 líneas.",
      badStub: (written: string): string =>
        `«${written}» está mal escrita: va «STUB(<quien lo usa>, <quien lo entrega>)», con los ids de dos temas.`,
      sameStub: (id: string): string =>
        `la marca nombra dos veces el tema «${id}»: va quien lo usa y quien lo entrega.`,
      unknownTopic: (id: string): string =>
        `la marca nombra el tema «${id}», que no existe: corrige el id.`,
      noFile: (line: number, slug: string): string =>
        `línea ${line}: «${CONCESSION}(${slug})» no tiene su archivo en docs/topics/concessions/: créalo o quita la marca.`,
      badMark: (line: number, written: string): string =>
        `línea ${line}: «${CONCESSION}(${written})» está mal escrita: entre los paréntesis va solo el slug de la concesión.`,
      paidMark: (line: number, slug: string): string =>
        `línea ${line}: la concesión «${slug}» ya está pagada: quita la marca.`,
      unmarked: (slug: string): string =>
        `falta «${CONCESSION}(${slug}): <qué falta>» donde quedó a medias; si no hay nada que marcar, agrega «code: none» al frontmatter.`,
    },
  },
  lang: {
    invalid: (source: string, value: string): string =>
      `${source} espera es o en: ${value}`,
  },
};

/** The shape of a catalog. */
export type Messages = typeof es;
