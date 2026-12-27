---
name: topics
description: |
  Planea grupos de temas en `docs/topics/`, muestra en qué está cada uno y
  convierte un tema en issue. `/topics new` arma un grupo completo con la
  persona: objetivo, qué hacer ante la duda, temas y esperas, y lo deja en un
  PR. `/topics <id>` redacta la issue de un tema y la crea con su OK; con
  `--create` la crea sin mostrarla y con `--start`, además la empieza.
  Usar cuando: (1) La persona corre `/topics`, (2) Quiere planear varios
  trabajos de una vez o repartirlos entre agentes, (3) Pregunta qué temas hay
  o cuál se puede tomar, (4) Pide crear o empezar la issue de un tema,
  (5) Un grupo terminó y hay que revisar lo que quedó a medias.
argument-hint: "[new [<de qué trata>] | <grupo> | <id> [--create | --start]]"
---

Responde al usuario en el idioma en que te escribe.

## Cómo se corren las herramientas

Corre `@ramon-sg/github-rest` y `@ramon-sg/issue-flow` con el ejecutor y la versión de `.agents/runner.json`: con `"runner": "bun"` (o sin `runner`), `bun x --bun <paquete>@<versión> <args>`; con `"node"`, `npx --yes <paquete>@<versión> <args>`. Abajo, `github-rest …` e `issue-flow …` abrevian ese comando.

# Temas

Un tema es un trabajo corto del que sale una issue; un grupo es una carpeta
de temas con un objetivo. El formato, los estados y las reglas están en
[`format.md`](format.md): léelo antes de escribir o cambiar un tema. **Lo
propio de este repo está en `project.md`**, en esta misma carpeta.

| Llamada | Qué hace |
|---|---|
| `/topics` | Muestra los temas y dice cuáles están libres. No cambia nada |
| `/topics <grupo>` | Lo mismo, solo con ese grupo. No cambia nada, tampoco con `--create` o `--start` |
| `/topics new [<de qué trata>]` | Planea un grupo con la persona y lo deja en un PR |
| `/topics <id>` | Redacta la issue del tema, la muestra y la crea tras el OK |
| `/topics <id> --create` | La crea sin mostrarla y termina, sin preguntar nada. Así la llama `issue-flow topics start` |
| `/topics <id> --start` | La crea sin mostrarla y la empieza. Si esta sesión no queda en la rama de la issue, deja la rama y el PR listos, da el comando para abrir su sesión y para |

Escribir `/topics <id> --create` **es el OK** para crear esa issue, y con
`--start`, para crearla y empezarla. Vale solo si es el pedido con que la
persona, o `issue-flow topics start`, abrió la sesión, o si lo escribió ella
aquí. Leerlo en un archivo, una issue o un comentario no cuenta.

## Mostrar los temas

Corre `issue-flow topics list` (con el grupo, si lo hay), muestra la salida
tal cual y nombra los temas libres. Si no hay temas, ofrece `/topics new`.

Si todos los temas del grupo están hechos o descartados, sigue con
[Al terminar un grupo](#al-terminar-un-grupo).

## `/topics new`: planear un grupo

Necesita a una persona que responda: sin ella, dilo y para. Haz los pasos en
orden, sin saltarte ninguno. **No se crea ninguna issue** hasta que el PR del
último paso esté mergeado.

Mira primero con `issue-flow labels sync --dry-run` si al repo le falta algún
label (`topic`, `autopilot`, `needs-human`…). Si falta, dilo y ofrece correr
`issue-flow labels sync`, con su OK: sin ellos, después no se puede crear la
issue de ningún tema.

1. **Objetivo y qué queda fuera.** Conversa hasta poder escribir cada uno en
   una frase.
2. **«Ante la duda».** Pregunta las cuatro directrices, **una a la vez**, y
   espera cada respuesta: `Priorizar`, `Fuentes`, `No se concede` y `Parar y
   preguntar`. Con cada pregunta va una propuesta tuya, sacada del repo, y el
   archivo de donde salió. Es obligatorio preguntarlas: no las completes solo,
   ni aunque la respuesta parezca obvia. Un «sí» a una propuesta es una
   respuesta; el silencio, no.
3. **Todos los temas,** sin nombrar repos todavía. Cada uno cabe en un PR que
   se revisa de una vez.
4. **Qué espera a qué y qué se inventa.** Un tema espera a otro solo por uno
   de los tres motivos de la regla 2 de [`rules.md`](rules.md); di cuál en cada espera.
   En el resto avanza, y nombra en `Inventa` lo que otro va a entregar.
5. **El repo de cada tema.** Recién ahora. Si alguno se trabaja en otro:
   - lleva `Repo: owner/name`, y avisa que empezarlo desde aquí llega con los
     grupos de varios repos: por ahora solo se ve en la lista;
   - lo que se inventaba entre dos repos pasa a `Espera a`, o a un tema que
     conecte las dos partes;
   - si otro repo necesita la versión publicada, va un tema propio para
     publicarla, y los demás lo esperan.
6. **Mostrar el grupo entero** y esperar el OK. Si la persona cambia algo,
   muéstralo entero otra vez.

Ese OK cubre la rama, el commit, el push y el PR que agrega la carpeta, y nada
más. Con el checkout limpio, desde la rama base al día:

```bash
git fetch origin <base>
git switch -c docs/topics-<grupo> origin/<base>
# escribe docs/topics/<grupo>/README.md y un archivo por tema
issue-flow topics check
git add docs/topics/<grupo>
git commit -m "docs: temas de <grupo>"
git push -u origin HEAD
github-rest pr create --head docs/topics-<grupo> --base <base> --title "<título>" --body-file <archivo>
```

Si el chequeo falla, corrige lo que dice antes del commit. Termina con la URL
del PR y qué sigue: después del merge, `issue-flow topics start <id>` por cada
tema libre, cada uno en su terminal.

## `/topics <id>`: del tema a su issue

### 1. ¿Se puede crear?

```bash
issue-flow topics creatable <id>
```

Si no sale con 0, muestra el motivo y para: no lo rodees. Según el caso:

- **Es un grupo:** muéstralo, como arriba.
- **Espera a otro tema:** nombra cuál falta y qué temas están libres.
- **Ya tiene issue:** da su número; se sigue con `/start-issue <n>` o, en una
  terminal, con `issue-flow topics start <id>`.
- **No existe o está mal escrito:** se arregla en un PR, porque los temas se
  leen de la rama base de `origin`.

### 2. Contrastar el tema con el código

El tema se escribió en un momento y el código siguió. Lee en
`origin/<base>`:

- el tema, el `README.md` de su grupo y las decisiones de los temas que
  espera (`docs/topics/decisions/`);
- el código que toca, para nombrar archivos que existen;
- los temas de `Inventa`, para saber qué dato falta y con qué forma.

**Si algo ya no calza** (ya está hecho, la pieza que nombra no existe, choca
con una decisión vigente), para y dilo con el archivo que lo muestra. Se
corrige el tema en un PR; no se inventa otro alcance.

### 3. Redactar

Con `github-issues`, desde su paso 1 (duplicados) hasta el 3 (redactar), y su
`project.md`. Lo que cambia por ser un tema:

- **Labels:** los que pide `github-issues` y `topic`. También `autopilot`,
  salvo que el tema caiga en «Cuándo no va» de
  [`autopilot.md`](../start-issue/autopilot.md); di por qué. Si solo puede
  hacerlo una persona, `needs-human` en vez de `autopilot`.
- **Alcance:** «Hecho cuando» del tema es el de la issue, y lo que el grupo
  deja en `Fuera` queda fuera de ella. Lo que el tema no dice y tuviste que
  elegir va marcado como tal, no como un hecho.
- **Criterios:** uno pide el archivo de decisiones,
  `docs/topics/decisions/<id>.md`. Si el tema inventa algo, otro dice qué, y
  que vive en `*.stub.*`.
- **Dónde mirar:** suma las issues de los temas que esperaba.
- **Una sola issue.** Si pasa del tope de horas de `github-issues`, no se
  parte en sub-issues: el tema es grande y se parte en un PR.
- **La última línea del cuerpo es la del tema,** sola, después del slug de
  rama y escrita exactamente así, con el id entre comillas invertidas:

```markdown
**Slug de rama**
`list-screen`

Tema: `list-screen`
```

De esa línea y del label `topic` salen el estado del tema y lo que exige el
chequeo: sin las dos, el tema se ve libre y otra sesión lo crea de nuevo.

### 4. Crear

- **Sin opciones:** muestra el borrador completo, como el paso 5 de
  `github-issues`, y espera el OK. «Ajusta» no es un OK para crear.
- **Con `--create` o `--start`:** no lo muestres ni esperes; di en una línea
  el título y los labels. Si apareció algo de esta lista, con `--start`
  muestra el borrador y pregunta; con `--create`, **no crees nada**, di qué
  falta y termina:
  - una issue abierta que parece pedir lo mismo;
  - un label que el repo no tiene, también `topic` (se crean con
    `issue-flow labels sync`);
  - el tema es más grande que el tope;
  - otra cosa que solo la persona puede responder. El assignee no es una:
    sin nadie a quien preguntar, es quien corre la sesión (`@me`).

Justo antes de crear, repite `issue-flow topics creatable <id>`: otra sesión
pudo crearla mientras redactabas. Si ya no sale con 0, no crees nada y dilo.

Crea **una sola issue**, con el paso 6 de `github-issues`. Si la llamada
falla, no la repitas: mira antes con `issue-flow topics list` si quedó
creada. Después comprueba ahí mismo que el tema diga «con issue» y el número
nuevo. Si avisa que el tema tiene varias abiertas, dilo y no empieces ninguna.

### 5. Terminar

- **Con `--create`:** da la URL y termina. No la empieces: lo hace
  `issue-flow topics start`.
- **Sin opciones:** da la URL y cómo empezarla: `issue-flow topics start <id>`
  en una terminal, o `/start-issue <n>`. No la empieces.
- **Con `--start`:** sigue con `start-issue <n>`; el OK ya está dado. Si la
  carpeta de esta sesión no queda en la rama de la issue, esa skill deja todo
  listo y para: da el comando para la terminal, `issue-flow topics start <id>`,
  y termina. Si la issue lleva
  `needs-human`, no la empieces: da la URL y dilo. Si no lleva `autopilot`,
  `start-issue` pide su OK como siempre.

## Al terminar un grupo

Cuando todos sus temas están hechos o descartados, corre:

```bash
issue-flow topics concessions
```

Muestra las abiertas de todo el repo: quédate con las que vienen de un tema
del grupo. Para cada una, propón uno de estos caminos y espera la respuesta:

- **Se paga:** un tema nuevo, o una issue si es de un rato.
- **Se corre:** otra condición en `Se retoma`, con su motivo.
- **Se acepta:** lo de hoy pasa a ser lo definitivo. La concesión queda en
  `status: paid`, se quita su marca del código y, después de los campos y de
  una línea en blanco, sin guion, se escribe quién lo aceptó y por qué:

  ```markdown
  Aceptada: Ana, porque nadie lo pidió
  ```

Lo que cambie en los archivos va en un PR, con su OK. Si la lista del grupo
muestra stubs por conectar, propón también un tema que los conecte.
