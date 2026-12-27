# Temas

Un tema es un trabajo corto, escrito en unas diez líneas, del que después sale una issue. Un grupo es una carpeta de temas que juntos logran un objetivo. Sirven para planear mucho de una vez, que varios agentes avancen en paralelo y que cada decisión quede escrita.

```text
docs/topics/<id>.md                  un tema suelto
docs/topics/<grupo>/README.md        el grupo: objetivo, orden y «Ante la duda»
docs/topics/<grupo>/<id>.md          un tema del grupo
docs/topics/decisions/<id>.md        lo que se decidió al hacer ese tema
docs/topics/concessions/<slug>.md    algo entregado a medias a propósito
```

El formato completo está en la skill `topics`, que también arma un grupo contigo (`/topics new`).

## Comandos

`issue-flow` se corre con el ejecutor y la versión de `.agents/runner.json`.

```sh
issue-flow topics list [<grupo>]              # los temas y en qué está cada uno
issue-flow topics creatable <id>              # si se puede crear su issue y, si no, por qué
issue-flow topics start <id>                  # crea la issue si falta y la empieza
issue-flow topics concessions [--due]         # lo entregado a medias
issue-flow topics check [--committed]         # revisa los temas y lo que trae la rama
```

## Reglas de sentido común

1. **Primero se planea el grupo completo;** después se elige el repo de cada
   tema.
2. **Un tema espera a otro solo en tres casos:** lo que necesita no existe y
   no se puede inventar; los dos cambian la misma pieza con otra intención; o
   es un estado, un permiso o una migración. Tocar el mismo archivo no es
   motivo.
3. **Lo inventado vive en archivos `*.stub.*`** que dicen quién lo entrega.
   El que termina último lo conecta.
4. **Lo que se decide se escribe en el momento,** con su fuente. Lo que se
   entrega a medias, también, con cuándo se retoma.
5. **Si el tema ya no calza con el código, se corrige el tema.** No se
   inventa otro alcance.
6. **Un tema es chico:** un PR que se revisa de una vez. Si no cabe, se
   parte.
7. **Si varios agentes chocan con el mismo problema,** se arregla una vez, en
   un tema propio, y los demás lo esperan.
8. **Lo que una máquina puede comprobar** va al linter o al chequeo, no a un
   documento ni al criterio de un agente.
9. **Al terminar un grupo se leen sus concesiones:** cada una se paga, se
   corre con motivo o se acepta.
