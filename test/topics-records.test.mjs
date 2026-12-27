// Tests of the shape of the decisions of a topic and of the concessions: what is read,
// which badly written files are reported and which concessions are due.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decisionProblems,
  decisionsPath,
  referenceProblems,
} from "../dist/topics/decisions.js";
import {
  dueConcessions,
  parseConcessions,
} from "../dist/topics/concessions.js";
import { messages } from "../dist/messages/index.js";

const t = messages("es").topics;

const FULL = `---
topic: connect-mac
issue: 12
prs: [20, 21]
---

# Conectar el Mac

## Decisiones

### 1. La clave va al llavero

- Fuente: diseño — \`docs/design.md\`
- Decidió: agente
- Riesgo: secretos

## Cambios

### 1. El aviso

- Pidió: la persona
- Antes: arriba
- Ahora:
  en una hoja
`;

const EMPTY = `---
topic: connect-mac
issue: 12
prs: [20]
---

## Decisiones

Ninguna.

## Cambios

Ninguno.
`;

const TOPICS = new Set(["connect-mac", "keychain"]);
const FILE = "docs/topics/decisions/connect-mac.md";
const SOURCE = "diseño — `docs/design.md`";

const check = (text, topics = TOPICS) =>
  decisionProblems("connect-mac", text, topics, t);

const change = (text, from, to) => {
  assert.ok(text.includes(from), `the sample does not include "${from}"`);

  return text.replace(from, to);
};

const oneProblem = (problems, place, part) => {
  assert.equal(problems.length, 1, JSON.stringify(problems));
  assert.equal(problems[0].place, place);
  assert.ok(problems[0].text.includes(part), problems[0].text);
};

test("decisions: the path of the file of a topic", () => {
  assert.equal(decisionsPath("connect-mac"), FILE);
});

test("decisions: a full file and one that says there were none are fine", () => {
  assert.deepEqual(check(FULL), []);
  assert.deepEqual(check(EMPTY), []);
  assert.deepEqual(check(`\uFEFF${FULL.replaceAll("\n", "\r\n")}`), []);
});

for (const [from, to, problem] of [
  ["topic: connect-mac", "topic: other", "«topic: connect-mac»"],
  ["issue: 12", "issue:", "«issue: <número>»"],
  ["prs: [20, 21]", "prs: []", "«prs: [<número>]»"],
  ["issue: 12", "issue: 12\nissue: 12", "«issue» está dos veces"],
  ["issue: 12", "issue: 12\nissues: 13", "«issues»"],
  ["issue: 12", "issue: 12\n  owner: ana", "owner: ana"],
  ["### 1. La clave", "#### 1. La clave", "empieza con"],
  ["- Decidió: agente", "", "falta «Decidió»"],
  ["- Pidió: la persona", "", "falta «Pidió»"],
  [`- Fuente: ${SOURCE}`, "", "falta «Fuente»"],
  [SOURCE, "intuición — sí", "una de estas"],
  [SOURCE, "propia", "por qué"],
  [SOURCE, "grupo", "por qué"],
  [SOURCE, "diseño — el kit", "tiene que citar"],
  ["### 1. La clave", "### La clave", "empieza con"],
  ["### 1. El aviso", "###1. El aviso", "empieza con"],
  ["### 1. La clave", "### 3. La clave", "le toca el número 1"],
  ["- Riesgo: secretos", "- Riesgos: secretos", "«Riesgos»"],
  ["- Riesgo: secretos", "- Riesgo: a\n- Riesgo: b", "dos veces"],
  ["- Riesgo: secretos", "  - Riesgo: secretos", "«Riesgo:»"],
  ["- Riesgo: secretos", "\nRiesgo: secretos", "«Riesgo:»"],
  ["- Riesgo: secretos", "\nTexto.\n\n- **Riesgo**: secretos", "«Riesgo:»"],
  ["## Cambios", "## Cambios\n\nNinguno.\n\n## Cambios", "dos veces"],
  ["en una hoja", "en una hoja\n\n```\nsin cerrar", "sin cerrar"],
]) {
  test(`decisions: ${JSON.stringify(to)} instead of ${JSON.stringify(from)} is a problem`, () => {
    oneProblem(check(change(FULL, from, to)), FILE, problem);
  });
}

test("decisions: fields inside a code block are not read", () => {
  const problems = check(
    change(FULL, "- Decidió: agente", "```\n- Decidió: agente\n```"),
  );

  oneProblem(problems, FILE, "falta «Decidió»");
});

test("decisions: prose with a colon and examples in code are not fields", () => {
  const text = change(
    FULL,
    "- Riesgo: secretos",
    "- Riesgo: secretos\n\nOjo: queda una duda.\nAntes: nadie lo miraba.\n\n- Nota: nada más\n\n```\n### 9. ejemplo\n- Fuente: x\n```\n\n#### Detalle\n\n#12 lo explica.",
  );

  assert.deepEqual(check(text), []);
});

test("decisions: the group and an own reason are sources without a document", () => {
  for (const source of ["grupo — Priorizar", "propia — fácil de deshacer"])
    assert.deepEqual(check(change(FULL, SOURCE, source)), []);
});

for (const text of ["", "Ninguna fuente lo decía, así que elegí yo."]) {
  test(`decisions: a section without entries that says "${text}" is a problem`, () => {
    oneProblem(
      check(change(EMPTY, "Ninguna.", text)),
      FILE,
      "«Decisiones» no tiene entradas",
    );
  });
}

test("decisions: a missing section and an unknown topic are problems", () => {
  oneProblem(
    check(change(EMPTY, "## Cambios\n\nNinguno.\n", "")),
    FILE,
    "«## Cambios»",
  );
  oneProblem(check(FULL, new Set()), FILE, "no existe el tema «connect-mac»");
});

test("decisions: the file names the issue and the PR", () => {
  assert.deepEqual(referenceProblems("connect-mac", FULL, 12, 21, t), []);
  assert.deepEqual(referenceProblems("connect-mac", FULL, 12, null, t), []);

  const problems = referenceProblems("connect-mac", EMPTY, 120, 21, t);

  assert.equal(problems.length, 2, JSON.stringify(problems));
  assert.ok(problems.every(({ place }) => place === FILE));
  assert.ok(problems[0].text.includes("«issue: 120»"));
  assert.ok(problems[1].text.includes("#21"));
});

const LINKS =
  "- [guía](https://example.com/x)\n- https://example.com\n- See https://example.com/x";

test("decisions: a list of links after the fields of an entry is text", () => {
  const text = change(
    FULL,
    "- Riesgo: secretos",
    `- Riesgo: secretos\n${LINKS}`,
  );

  assert.deepEqual(check(text), []);
});

for (const [name, from, to] of [
  [
    "a numbered #### heading inside an entry",
    "- Riesgo: secretos",
    "- Riesgo: secretos\n\n#### 2. Paso",
  ],
  [
    "a heading in code indented by four spaces",
    "- Riesgo: secretos",
    "- Riesgo: secretos\n\nAsí:\n\n    ### 9. ejemplo",
  ],
  [
    "a ### heading in an extra section",
    "en una hoja",
    "en una hoja\n\n## Notas\n\n### 2. Otra\n\n### Enlaces",
  ],
  [
    "a ### heading in the intro",
    "## Decisiones",
    "### Contexto\n\n## Decisiones",
  ],
]) {
  test(`decisions: ${name} is content`, () => {
    assert.deepEqual(check(change(FULL, from, to)), []);
  });
}

const CONCESSION = `---
topic: connect-mac
issue: 100
pr: 101
status: open
---

# La clave se escribe a mano

- Hoy: la persona copia la clave una vez
- Completo: se guarda sola en el llavero
- Mientras tanto: cada Mac nuevo pide un paso a mano
- Se retoma: tema \`keychain\`
`;

const PATH = "docs/topics/concessions/typed-key.md";
const REVISIT = "tema `keychain`";

const read = (text, path = PATH, lang = "es") =>
  parseConcessions(new Map([[path, text]]), TOPICS, messages(lang).topics);

const problemsWith = (from, to) => read(change(CONCESSION, from, to)).problems;

const problemsOf = (revisit) => problemsWith(REVISIT, revisit);

test("concessions: reads every value", () => {
  const { concessions, problems } = read(CONCESSION.replaceAll("\n", "\r\n"));

  assert.deepEqual(problems, []);
  assert.deepEqual(concessions, [
    {
      slug: "typed-key",
      path: PATH,
      title: "La clave se escribe a mano",
      topic: "connect-mac",
      issue: 100,
      pr: 101,
      status: "open",
      code: true,
      today: "la persona copia la clave una vez",
      complete: "se guarda sola en el llavero",
      meanwhile: "cada Mac nuevo pide un paso a mano",
      revisit: { kind: "topic", id: "keychain", reason: null },
    },
  ]);
});

test("concessions: paid, without code, and the three ways to come back", () => {
  const { concessions, problems } = read(
    change(CONCESSION, "status: open", "status: paid\ncode: none"),
  );

  assert.deepEqual(problems, []);
  assert.equal(concessions[0].status, "paid");
  assert.equal(concessions[0].code, false);

  for (const [written, revisit] of [
    [
      "tema keychain — falta el llavero",
      { kind: "topic", id: "keychain", reason: "falta el llavero" },
    ],
    ["fecha 2028-02-29", { kind: "date", date: "2028-02-29", reason: null }],
    [
      "señal: alguien pide otro Mac — hoy hay uno",
      { kind: "signal", text: "alguien pide otro Mac", reason: "hoy hay uno" },
    ],
  ]) {
    const parsed = read(change(CONCESSION, REVISIT, written));

    assert.deepEqual(parsed.problems, []);
    assert.deepEqual(parsed.concessions[0].revisit, revisit);
  }
});

for (const bad of [
  "después",
  "tema",
  "tema `keychain",
  "tema unknown-one",
  "fecha 2027-02-31",
  "fecha 2027-13-01",
  "fecha pronto",
  "señal:",
  "tema keychain —",
]) {
  test(`"Se retoma: ${bad}" is a problem`, () =>
    assert.equal(problemsOf(bad).length, 1));
}

for (const [from, to, problem] of [
  ["topic: connect-mac\n", "", "«topic: <id>»"],
  ["topic: connect-mac", "topic: unknown-one", "«unknown-one»"],
  ["issue: 100\n", "", "«issue: <número>»"],
  ["pr: 101\n", "", "«pr: <número>»"],
  ["status: open\n", "", "«status:"],
  ["status: open", "status: later", "«status:"],
  ["status: open", "status: open\ncode: nada", "«code: none»"],
  ["status: open", "status: open\nCode: none", "«Code»"],
  ["status: open", "status: open\n  code: none", "code: none"],
  ["status: open", "status: open\nstatus: open", "dos veces"],
  ["# La clave se escribe a mano", "", "título"],
  ["- Hoy: la persona copia la clave una vez\n", "", "falta «Hoy»"],
  ["- Completo: se guarda sola en el llavero\n", "", "falta «Completo»"],
  [
    "- Mientras tanto: cada Mac nuevo pide un paso a mano\n",
    "",
    "falta «Mientras tanto»",
  ],
  [`- Se retoma: ${REVISIT}\n`, "", "falta «Se retoma»"],
  [REVISIT, `${REVISIT}\n- Se retoma: fecha 2027-01-01`, "dos veces"],
  [REVISIT, `${REVISIT}\n- Motivo: otro`, "«Motivo»"],
  [REVISIT, `${REVISIT}\n\nTexto.\n\n- Hoy: otra cosa`, "«Hoy:»"],
  ["una vez", "una vez\n  - Completo: otra cosa", "«Completo:»"],
]) {
  test(`concessions: ${JSON.stringify(to)} instead of ${JSON.stringify(from)} is a problem`, () => {
    oneProblem(problemsWith(from, to), PATH, problem);
  });
}

test("concessions: prose with a colon is fine", () => {
  const text = `${CONCESSION}\nOjo: el llavero pide permiso.\nHoy: nadie más lo usa.\n`;

  assert.deepEqual(read(text).problems, []);
});

test("concessions: a list of links after the fields is text", () => {
  const text = change(CONCESSION, REVISIT, `${REVISIT}\n${LINKS}`);

  assert.deepEqual(read(text).problems, []);
});

test("concessions: an issue or a PR that is no number is read as 0", () => {
  const { concessions, problems } = read(
    change(CONCESSION, "issue: 100\npr: 101", "issue: #100\npr: many"),
  );

  assert.equal(concessions[0].issue, 0);
  assert.equal(concessions[0].pr, 0);
  assert.equal(problems.length, 2, JSON.stringify(problems));
});

test("concessions: a badly written one is still listed, and never due", () => {
  const { concessions } = read(change(CONCESSION, REVISIT, "después"));

  assert.equal(concessions.length, 1);
  assert.deepEqual(
    dueConcessions(concessions, new Set(["keychain"]), "2099-01-01"),
    [],
  );
});

test("concessions: the name is a slug, and only its folder is read", () => {
  const bad = "docs/topics/concessions/Typed_Key.md";

  oneProblem(read(CONCESSION, bad).problems, bad, "slug");

  for (const path of [
    "docs/topics/concessions/README.md",
    "docs/topics/connect-mac.md",
    "docs/topics/concessions/old/typed-key.md",
    "docs/topics/concessions/notes.txt",
  ])
    assert.deepEqual(read("x", path), { concessions: [], problems: [] });
});

test("concessions: the problems are also in English, with Spanish names", () => {
  const { problems } = read(change(CONCESSION, REVISIT, "después"), PATH, "en");

  oneProblem(problems, PATH, '"Se retoma');
});

test("due: a done topic or a date that came, never a signal nor a paid one", () => {
  const one = (slug, revisit, status = "open") => ({ slug, revisit, status });
  const onTopic = one("on-topic", { kind: "topic", id: "keychain" });
  const onToday = one("on-today", { kind: "date", date: "2027-01-10" });
  const onTomorrow = one("on-tomorrow", { kind: "date", date: "2027-01-11" });
  const onSignal = one("on-signal", { kind: "signal", text: "keychain" });
  const paidOnTopic = one("paid", { kind: "topic", id: "keychain" }, "paid");

  assert.deepEqual(
    dueConcessions(
      [onTopic, onToday, onTomorrow, onSignal, paidOnTopic],
      new Set(["keychain"]),
      "2027-01-10",
    ).map((c) => c.slug),
    ["on-topic", "on-today"],
  );
});

for (const [name, text, from, to] of [
  ["after an entry", FULL, "en una hoja", "en una hoja\n\n## 2. Y\n\nProsa."],
  ["after «Ninguna.»", EMPTY, "Ninguna.", "Ninguna.\n\n## 1. Y\n\nProsa."],
  ["without a space", FULL, "en una hoja", "en una hoja\n\n##2. Y\n\nProsa."],
]) {
  test(`decisions: a numbered ## heading ${name} is a problem`, () => {
    oneProblem(check(change(text, from, to)), FILE, "empieza con");
  });
}

test("a long run of spaces in Se retoma is read quickly", () => {
  const spaces = " ".repeat(80_000);
  const text = `---
topic: connect-mac
issue: 5
pr: 6
status: open
code: none
---

# Long

- Hoy: little
- Completo: all
- Mientras tanto: a click
- Se retoma: señal: someone${spaces}asks — not yet
`;
  const started = performance.now();

  const { concessions } = parseConcessions(
    new Map([["docs/topics/concessions/long.md", text]]),
    TOPICS,
    t,
  );

  assert.ok(performance.now() - started < 1000);
  assert.equal(concessions[0].revisit.reason, "not yet");
});
