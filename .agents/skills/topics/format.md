# Formato de los temas

Un **tema** es un trabajo corto, escrito en unas diez líneas, del que después
sale una issue. Un **grupo** es una carpeta de temas que juntos logran un
objetivo. Sirven para planear mucho de una vez y que varios agentes avancen
en paralelo.

```text
docs/topics/<id>.md                  un tema suelto
docs/topics/<grupo>/README.md        el grupo: objetivo, orden y «Ante la duda»
docs/topics/<grupo>/<id>.md          un tema del grupo
docs/topics/decisions/<id>.md        lo que se decidió al hacer ese tema
docs/topics/concessions/<slug>.md    algo entregado a medias a propósito
```

Los nombres de los campos y de las secciones van en español, tal cual, aunque
el repo use otro idioma. Los ids, las carpetas y los slugs van en inglés, en
minúsculas y con guiones. `issue-flow topics check` revisa la forma y dice
qué línea corregir.

Los ejemplos de abajo son un mismo grupo inventado: cópialos y cambia el
contenido.

## Grupo

`docs/topics/shared-lists/README.md`

```markdown
# Listas de compras compartidas

- Objetivo: dos personas usan la misma lista y ven los cambios de la otra
- Fuera: listas públicas y chat
- Orden: primero la API y la pantalla, a la vez; después, las invitaciones

La lista de una sola persona ya existe y no cambia.

## Ante la duda

- Priorizar: que nadie pierda un ítem, antes que la velocidad
- Fuentes: `docs/api.md`, después el código de las listas de una persona
- No se concede: que una lista la vea quien no fue invitado
- Parar y preguntar: si hay que cambiar cómo se inicia sesión
```

- **Todos los campos son obligatorios.** Solo `Fase` es opcional, junto a
  los tres primeros: vale para todos los temas del grupo, que no la repiten.
- **«Ante la duda» la decide la persona,** no el agente. Es lo que un agente
  mira cuando la issue no responde:
  - `Priorizar`: qué pesa más cuando dos opciones sirven.
  - `Fuentes`: dónde buscar la respuesta, en orden.
  - `No se concede`: lo que nunca queda a medias.
  - `Parar y preguntar`: los casos en que el agente no decide solo.
- **`Orden` es una guía** para elegir qué tomar. Lo que frena a un tema es su
  `Espera a`.

## Tema

`docs/topics/shared-lists/list-api.md`

```markdown
# API de listas compartidas

- En simple: el servidor guarda quién puede ver y cambiar cada lista
- Espera a: nada
- Inventa: nada
- Hecho cuando: quien fue invitado lee la lista, y otra persona recibe 404

Reutiliza la tabla de listas. No manda invitaciones.
```

`docs/topics/shared-lists/list-screen.md`

```markdown
# Pantalla de una lista compartida

- En simple: la pantalla donde dos personas marcan lo que ya compraron
- Espera a: nada
- Inventa: list-api
- Hecho cuando: se marca un ítem y sigue marcado al volver a abrir la lista

Parte de la pantalla de listas que ya existe.
```

`docs/topics/shared-lists/list-invite.md`

```markdown
# Invitar a una lista

- En simple: compartir una lista con otra persona
- Espera a: list-api
- Inventa: nada
- Hecho cuando: la otra persona abre el enlace y ve la lista

Queda fuera sacar a alguien de la lista.
```

- **El id es el nombre del archivo** y no se repite en ninguna carpeta.
- **`Espera a` e `Inventa`** llevan ids separados por comas, o `nada`.
  `Inventa` solo nombra temas del mismo repo.
- **`Hecho cuando`** es algo que se puede ver o correr. Pasa tal cual a la
  issue.
- **Después de los campos** va una descripción: qué se reutiliza, qué queda
  fuera, dónde mirar.
- **Dos campos opcionales,** en la misma lista: `Fase` (en un tema suelto o
  de un grupo sin fase) y `Repo`, como `owner/name`, si el tema se trabaja en
  otro repo. `issue-flow topics start` crea su issue y la empieza en la copia
  de ese repo que haya en este equipo, si ese repo no lo ve más gente que
  este.
- **Si depende de algo que no es un tema,** escribe ese tema también: una
  condición que solo está en el texto no frena a nadie.

## En qué está un tema

No se escribe en ningún archivo: `issue-flow topics list` lo saca de las
issues y los PR de GitHub. Los temas se leen de la rama base de `origin`.

| Estado | Cuándo |
|---|---|
| libre | No tiene issue y todo lo que espera está hecho |
| bloqueado | No tiene issue y espera a un tema que no está hecho |
| con issue | Su issue está abierta y ningún PR la trabaja |
| en curso | Un PR trabaja su issue, o ya se mergeó uno y la issue sigue abierta |
| hecho | Su issue se cerró como completada |
| descartado | Su issue se cerró por otro motivo; no libera a los que lo esperan |
| sin leer | Es de otro repo y ese repo no se pudo leer, o su lista de issues llegó incompleta y la del tema no vino; no libera a los que lo esperan |

Junto al PR puede decir «espera tu ok» o «detenido»: son las marcas de
`issue-flow pr mark`.

La issue de un tema lleva el label `topic` y termina en una línea con su id,
como ``Tema: `list-api` ``. Sin las dos cosas, el tema se ve libre. En otro
repo (`Repo`), la línea nombra también el repo principal:
``Tema: `acme/shop:list-api` ``.

## Reglas de sentido común

Están en [`rules.md`](rules.md), un texto aparte: es el mismo que
`issue-flow topics setup` copia al `README.md` de los temas. Léelas antes de
planear o partir temas.

## Lo inventado: stubs

Un tema puede usar un dato o una acción que otro todavía no entrega. Lo
inventado va en un archivo `*.stub.*`, nunca mezclado con el resto, con esta
marca en un comentario de sus primeras 10 líneas: primero quien lo usa y
después quien lo entrega.

`src/lists/shared-list.stub.ts`

```ts
/** @file STUB(list-screen, list-api): una lista compartida de ejemplo. */
export const sharedList = { id: "l1", items: [{ name: "Pan", done: false }] };
```

## Decisiones

Cada tema deja `docs/topics/decisions/<id>.md`, aunque no haya decidido nada:
ahí cada sección dice solo `Ninguna.` o `Ninguno.`.

`docs/topics/decisions/list-invite.md`

```markdown
---
topic: list-invite
issue: 31
prs: [32]
---

# Invitar a una lista

## Decisiones

### 1. El enlace de invitación sirve una sola vez

- Fuente: grupo — «No se concede»: que nadie vea una lista sin invitación
- Decidió: agente
- Riesgo: permisos
- Se descartó: un enlace fijo por lista

### 2. El enlace vence a los 7 días

- Fuente: propia — nada lo decía, y es una constante fácil de cambiar
- Decidió: agente

## Cambios

### 1. El botón dice «Compartir»

- Pidió: Ana, en la revisión
- Antes: decía «Invitar»
- Ahora: dice «Compartir», como en el resto de la app
- Por qué: usar una sola palabra
```

`docs/topics/decisions/list-screen.md`

```markdown
---
topic: list-screen
issue: 33
prs: [34, 35]
---

# Pantalla de una lista compartida

## Decisiones

Ninguna.

## Cambios

Ninguno.
```

- **Se escribe mientras se trabaja,** apenas se decide algo, no al final.
- **Entra** toda elección que otra persona podría haber hecho distinta. No
  entra cómo se llama una variable.
- **El archivo dice siempre lo vigente.** Si una decisión cambia, se corrige
  arriba y en `Cambios` queda qué decía antes.
- **Una decisión ya tomada no se rodea:** se cambia, con su motivo, y se
  muestra en el resumen.
- **`Riesgo`, `Se descartó` y `Por qué`** son opcionales.

`Fuente` empieza con una de estas palabras, y después de « — » va el detalle:

| Fuente | De dónde salió | Detalle |
|---|---|---|
| `pedido` | Lo pidió o lo eligió una persona | Quién |
| `issue` | Lo dice la issue | Qué parte |
| `grupo` | «Ante la duda» del grupo | Qué directriz |
| `decidido` | Una regla del repo o la decisión de otro tema | El archivo |
| `plan` | El plan de la issue o del repo | El archivo |
| `diseño` | Las reglas o las piezas de diseño | El archivo |
| `código` | Lo que ya hace el código o una biblioteca | El archivo |
| `propia` | Nada lo resolvía | Por qué esa |

Donde el detalle es «El archivo», va entre comillas invertidas; también valen
un enlace o una issue (`#12`).

## Un tema que se trabaja en otro repo

Las decisiones, las concesiones y los stubs quedan en el repo donde está el
código. Ahí el tema se nombra con su repo principal, `<owner>/<repo>:<id>`,
porque su id solo sería el de un tema de ese repo:

| Dónde | Cómo |
|---|---|
| La última línea de la issue | ``Tema: `acme/lists:list-invite` `` |
| `docs/topics/decisions/list-invite.md` | `topic: acme/lists:list-invite` |
| Una concesión | `topic: acme/lists:list-invite` y `Se retoma: tema acme/lists:list-api` |
| Un stub | `STUB(acme/lists:list-invite, acme/lists:list-api)` |

El chequeo de ese repo exige lo mismo que en un tema propio, salvo que el tema
exista: no puede leer el otro repo. Si dos repos principales usan el mismo id
en un mismo repo, chocan en el archivo de decisiones: cambia uno.

## Concesiones

Una concesión es **entregar menos a propósito, sabiendo cuál es la forma
completa**. Va un archivo por concesión, y solo si hace falta.

`docs/topics/concessions/invite-by-email.md`

```markdown
---
topic: list-invite
issue: 31
pr: 32
status: open
---

# La invitación no llega por correo

- Hoy: la persona copia el enlace y lo manda por su cuenta
- Completo: la app manda el correo con el enlace
- Mientras tanto: quien invita da dos pasos más
- Se retoma: señal: alguien pide el correo — hoy bastan dos personas
```

Donde quedó a medias, el código lleva la marca con el slug de la concesión:

`src/lists/invite.ts`

```ts
// CONCESSION(invite-by-email): mandar el correo con el enlace
export const inviteLink = (token: string) => `/lists/join/${token}`;
```

- **`Se retoma`** es una de tres formas, y si quieres, « — » y el motivo:
  - `tema <id>`: toca cuando ese tema esté hecho.
  - `fecha AAAA-MM-DD`: toca ese día.
  - `señal: <algo que se pueda notar>`: la nota una persona; no vence sola.
- **Si no hay nada que marcar en el código,** el frontmatter suma
  `code: none`.
- **Al pagarla,** el mismo PR la pasa a `status: paid` y quita la marca. El
  archivo no se borra.
- **Si la persona la acepta así,** también pasa a `status: paid` y se quita la
  marca. Después de los campos y de una línea en blanco, sin guion, va quién la
  aceptó y por qué:

`docs/topics/concessions/no-remove.md`

```markdown
---
topic: list-invite
issue: 31
pr: 32
status: paid
---

# No se puede sacar a alguien de la lista

- Hoy: quien entró a la lista se queda
- Completo: el dueño saca a una persona
- Mientras tanto: hay que hacer una lista nueva
- Se retoma: señal: alguien pide sacar a una persona

Aceptada: Ana, porque nadie lo pidió en tres meses
```

**No es una concesión:**

- lo que se arregla en menos de una hora: se arregla;
- un error: va a su issue;
- lo que el grupo dejó en `Fuera`: no se debe nada.

**Nunca se concede** lo que dice «No se concede» del grupo ni, en ningún
caso: seguridad y permisos, datos personales, dinero, migraciones sin vuelta
atrás y las pruebas de lo que se entrega.

## El chequeo

`issue-flow topics check` corre antes de cada push y en la CI. Además de la
forma de estos archivos, esto es lo que le exige a la rama de un tema:

| Qué | Cómo se cumple |
|---|---|
| Sus decisiones | La rama cambia el archivo del tema, que nombra su issue y su PR |
| Las marcas | Cada marca de concesión del código tiene su archivo abierto, y al revés |
| Los stubs | Si el PR cierra el segundo de los dos temas, el stub ya no está |
| Lo que se debía | Si el PR cierra el tema que una concesión esperaba, la paga o le pone otra condición, con su motivo |
| Los pendientes en el código | Llevan su issue o su concesión al lado |
| Las reglas apagadas | Dicen por qué |
| Los tests saltados | Llevan su issue o su concesión |
| Las dependencias nuevas en el repo, según sus `package.json` | El archivo de decisiones las nombra |
| Las rutas de `topics.decisionPaths` | El archivo de decisiones las nombra; por defecto, migraciones y workflows de CI |
| Los archivos citados como fuente | Existen |

Las dependencias solo se miran en `package.json`. En otros lenguajes, agrega
su manifiesto (`**/go.mod`, `**/pyproject.toml`…) a `topics.decisionPaths`, en
`.agents/flow.json`. Esa lista reemplaza a la de por defecto: conserva en ella
las migraciones y los workflows. Si tienes bloqueado ese archivo, propón el
texto exacto y lo edita la persona.

**Lo que no puede saber:**

- si falta una decisión que no dejó ninguna de esas huellas, o una concesión
  que nadie anotó;
- si el cambio cumple de verdad «Hecho cuando»;
- si una issue se cierra solo desde el mensaje de un commit: mira lo que
  cierra el cuerpo del PR;
- si ya se notó una señal. Una fecha vencida tampoco lo hace fallar: la
  muestran `issue-flow topics list` y `issue-flow topics concessions --due`.

De eso se ocupan la revisión con ojos nuevos y el «ok» de la persona.
