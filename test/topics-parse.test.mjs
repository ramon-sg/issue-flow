// Tests of reading topics and groups: what is read from each file, and which badly
// written or badly chained ones are reported.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  frontmatter,
  readFields,
  sectionLines,
  titleOf,
} from "../dist/topics/fields.js";
import {
  CONCESSIONS_DIR,
  DECISIONS_DIR,
  SLUG,
  TOPICS_DIR,
  parseTopics,
} from "../dist/topics/parse.js";
import { messages } from "../dist/messages/index.js";

const GROUP = `# Agentes

- Objetivo: que corran solos
- Fuera: la nube
- Orden: primero el servidor

## Ante la duda

- Priorizar: lo más fácil de deshacer
- Fuentes: la issue, el plan, el código
- No se concede: permisos y datos personales
- Parar y preguntar: si cuesta dinero
`;
const TOPIC = `# Conectar el Mac

- En simple: sigue conectado al reiniciar
- Espera a: nada
- Inventa: nada
- Hecho cuando: se reinicia y aparece solo

Reutiliza el servidor.
`;

const README = "docs/topics/agents/README.md";
const MAC = "docs/topics/agents/connect-mac.md";
const BOARD = "docs/topics/agents/board.md";

const parse = (files, lang = "es") =>
  parseTopics(new Map(Object.entries(files)), messages(lang).topics);

const group = (files) => parse({ [README]: GROUP, ...files });

// The topic with lines added after "Hecho cuando".
const withFields = (...lines) =>
  TOPIC.replace("aparece solo", ["aparece solo", ...lines].join("\n"));

const only = (problems, place, ...parts) => {
  assert.equal(problems.length, 1, JSON.stringify(problems));
  assert.equal(problems[0].place, place);
  for (const part of parts)
    assert.ok(problems[0].text.includes(part), problems[0].text);
};

test("the folders and the slug", () => {
  assert.equal(TOPICS_DIR, "docs/topics");
  assert.equal(DECISIONS_DIR, "docs/topics/decisions");
  assert.equal(CONCESSIONS_DIR, "docs/topics/concessions");
  assert.ok(SLUG.test("connect-mac-2"));
  for (const bad of ["Mac", "a_b", "-a", "a-", "conexión", ""])
    assert.ok(!SLUG.test(bad), bad);
});

test("a group keeps its guidelines", () => {
  const { groups, topics, problems } = group({ [MAC]: TOPIC });

  assert.deepEqual(problems, []);
  assert.deepEqual(groups, [
    {
      id: "agents",
      path: "docs/topics/agents",
      title: "Agentes",
      goal: "que corran solos",
      outOfScope: "la nube",
      order: "primero el servidor",
      phase: null,
      guidelines: {
        prioritize: "lo más fácil de deshacer",
        sources: "la issue, el plan, el código",
        neverConcede: "permisos y datos personales",
        stopAndAsk: "si cuesta dinero",
      },
    },
  ]);
  assert.deepEqual(topics, [
    {
      id: "connect-mac",
      path: MAC,
      group: "agents",
      title: "Conectar el Mac",
      summary: "sigue conectado al reiniciar",
      phase: null,
      repo: null,
      waitsFor: [],
      invents: [],
      doneWhen: "se reinicia y aparece solo",
      description: "Reutiliza el servidor.",
    },
  ]);
});

test("a loose topic, indented values, lists of ids and a longer description", () => {
  const { topics, problems } = parse({
    "docs/topics/server.md": TOPIC,
    "docs/topics/board.md": TOPIC.replace("a: nada", "a: `server`.")
      .replace("Inventa: nada", "Inventa: server")
      .replace("al reiniciar", "al\n  reiniciar")
      .concat("\nQueda fuera la nube.\n"),
  });

  assert.deepEqual(problems, []);
  assert.equal(topics[1].group, null);
  assert.equal(topics[1].summary, "sigue conectado al reiniciar");
  assert.deepEqual(topics[1].waitsFor, ["server"]);
  assert.deepEqual(topics[1].invents, ["server"]);
  assert.equal(
    topics[1].description,
    "Reutiliza el servidor.\n\nQueda fuera la nube.",
  );
});

test("CRLF and a byte order mark give the same as LF", () => {
  const lf = group({ [MAC]: TOPIC });
  const crlf = (text) => `\uFEFF${text.replaceAll("\n", "\r\n")}`;

  assert.deepEqual(parse({ [README]: crlf(GROUP), [MAC]: crlf(TOPIC) }), lf);
});

test("a group without its section, or without one of its fields", () => {
  const head = GROUP.slice(0, GROUP.indexOf("## Ante la duda"));

  only(
    parse({ [README]: head }).problems,
    "docs/topics/agents",
    "## Ante la duda",
  );

  for (const name of [
    "Objetivo",
    "Fuera",
    "Orden",
    "Priorizar",
    "Fuentes",
    "No se concede",
    "Parar y preguntar",
  ]) {
    const text = GROUP.replace(new RegExp(`- ${name}:.*\n`), "");

    only(parse({ [README]: text }).problems, "docs/topics/agents", `«${name}»`);
  }

  only(
    parse({ [README]: GROUP.replace("# Agentes", "") }).problems,
    "docs/topics/agents",
    "título",
  );
  only(parse({ [MAC]: TOPIC }).problems, "docs/topics/agents", "README.md");
});

test("a topic without its title, a field or the description", () => {
  for (const [line, part] of [
    ["# Conectar el Mac", "título"],
    ["- En simple: sigue conectado al reiniciar", "«En simple»"],
    ["- Espera a: nada", "«Espera a»"],
    ["- Inventa: nada", "«Inventa»"],
    ["- Hecho cuando: se reinicia y aparece solo", "«Hecho cuando»"],
    ["Reutiliza el servidor.", "descripción"],
  ])
    only(group({ [MAC]: TOPIC.replace(line, "") }).problems, MAC, part);
});

test("Repo is owner/name", () => {
  const good = group({ [MAC]: withFields("- Repo: ramon-sg/github-rest") });

  assert.deepEqual(good.problems, []);
  assert.equal(good.topics[0].repo, "ramon-sg/github-rest");

  for (const value of ["github-rest", "a/b/c", "acme/..", ""]) {
    const bad = group({ [MAC]: withFields(`- Repo: ${value}`) });

    only(bad.problems, MAC, "Repo", "owner/name");
    assert.equal(bad.topics[0].repo, null);
  }
});

test("Inventa only names topics of the same repo; Espera a, of any", () => {
  const server = withFields("- Repo: acme/widgets");

  only(
    group({
      [MAC]: server,
      [BOARD]: TOPIC.replace("Inventa: nada", "Inventa: connect-mac"),
    }).problems,
    BOARD,
    "connect-mac",
    "acme/widgets",
  );
  assert.deepEqual(
    group({
      [MAC]: server,
      [BOARD]: TOPIC.replace("a: nada", "a: connect-mac"),
    }).problems,
    [],
  );
  assert.deepEqual(
    group({
      [MAC]: server,
      [BOARD]: withFields("- Repo: Acme/Widgets").replace(
        "Inventa: nada",
        "Inventa: connect-mac",
      ),
    }).problems,
    [],
  );
});

test("Fase is optional; the group's is inherited and not repeated", () => {
  const phased = GROUP.replace("- Fuera", "- Fase: uno\n- Fuera");
  const inherited = parse({ [README]: phased, [MAC]: TOPIC });

  assert.deepEqual(inherited.problems, []);
  assert.equal(inherited.groups[0].phase, "uno");
  assert.equal(inherited.topics[0].phase, "uno");

  const own = group({ [MAC]: withFields("- Fase: dos") });

  assert.deepEqual(own.problems, []);
  assert.equal(own.topics[0].phase, "dos");

  const both = parse({ [README]: phased, [MAC]: withFields("- Fase: dos") });

  only(both.problems, MAC, "sobra «Fase»");
  only(group({ [MAC]: withFields("- Fase:") }).problems, MAC, "«Fase»");
});

test("a field that would be ignored is reported", () => {
  only(
    group({ [MAC]: withFields("- repo: acme/widgets") }).problems,
    MAC,
    "«repo»",
    "Repo",
  );
  only(
    group({ [MAC]: `${TOPIC}Repo: acme/widgets\n` }).problems,
    MAC,
    "- Repo:",
  );
  only(
    group({ [MAC]: withFields("- Espera a: nada") }).problems,
    MAC,
    "«Espera a»",
  );
  only(
    parse({ [README]: GROUP.replace("- Fuera", "- Faze: uno\n- Fuera") })
      .problems,
    "docs/topics/agents",
    "«Faze»",
  );
  only(
    parse({ [README]: `${GROUP}- Fase: uno\n` }).problems,
    "docs/topics/agents",
    "«Fase»",
  );
});

test("the README of the folder, decisions and concessions are not topics", () => {
  const { topics, groups, problems } = parse({
    "docs/topics/README.md": "# Temas\n",
    "docs/topics/decisions/connect-mac.md": "---\ntopic: connect-mac\n---\n",
    "docs/topics/concessions/no-retry.md": "",
  });

  assert.deepEqual([topics, groups, problems], [[], [], []]);
});

test("repeated ids, a group named like a topic and names that are not slugs", () => {
  const repeated = group({
    [MAC]: TOPIC,
    "docs/topics/connect-mac.md": TOPIC,
  }).problems;

  assert.deepEqual(
    repeated.map(({ place }) => place).sort(),
    [MAC, "docs/topics/connect-mac.md"].sort(),
  );

  assert.deepEqual(
    group({ "docs/topics/agents.md": TOPIC }).problems.map(
      ({ place }) => place,
    ),
    ["docs/topics/agents.md", "docs/topics/agents"],
  );

  only(
    group({ "docs/topics/agents/conexión.md": TOPIC }).problems,
    "docs/topics/agents/conexión.md",
    "slug",
  );
  only(
    parse({ "docs/topics/Diseño/README.md": GROUP }).problems,
    "docs/topics/Diseño",
    "slug",
  );
});

test("a reference to nothing and a circle of waits", () => {
  only(
    group({ [MAC]: TOPIC.replace("a: nada", "a: ghost") }).problems,
    MAC,
    "«ghost»",
  );
  only(
    group({
      [MAC]: TOPIC.replace("a: nada", "a: board"),
      [BOARD]: TOPIC.replace("a: nada", "a: connect-mac"),
    }).problems,
    MAC,
    "connect-mac → board → connect-mac",
  );
});

test("what is not read is reported", () => {
  const { topics, problems } = group({
    "docs/topics/agents/mac/a.md": TOPIC,
    "docs/topics/agents/mac/deep/b.md": TOPIC,
    "docs/topics/decisions/sub/c.md": "",
    "docs/topics/loose.MD": TOPIC,
    "docs/topics/agents/notes.txt": TOPIC,
  });

  assert.deepEqual(topics, []);
  assert.deepEqual(
    problems.map(({ place }) => place),
    [
      "docs/topics/agents/mac",
      "docs/topics/decisions/sub",
      "docs/topics/loose.MD",
      "docs/topics/agents/notes.txt",
    ],
  );
});

test("the problems speak the language asked for", () => {
  const { problems } = parse({ [README]: GROUP, [MAC]: "" }, "en");

  assert.ok(problems.some(({ text }) => text.startsWith("missing")));
});

test("readFields, titleOf, sectionLines and frontmatter accept CRLF", () => {
  const { fields, rest } = readFields(["- A: 1\r", "  more\r", "text\r"]);

  assert.deepEqual([...fields], [["A", "1 more"]]);
  assert.deepEqual(rest, ["text"]);
  assert.equal(titleOf("x\r\n# Título \r\n"), "Título");
  assert.equal(titleOf("## no"), "");
  assert.deepEqual(sectionLines("## A\r\nuno\r\n## B\r\ndos", "A"), ["uno"]);
  assert.equal(sectionLines("## A", "B"), null);
  assert.deepEqual(
    [...frontmatter("---\r\ntopic: a\r\nprs: [1, 2]\r\n---\r\nx: y")],
    [
      ["topic", "a"],
      ["prs", "[1, 2]"],
    ],
  );
  assert.equal(frontmatter("# T\ntopic: a").size, 0);
  assert.equal(frontmatter("---\ntopic: a").size, 0);
});

test("I1: an indented line written as a known field is reported", () => {
  for (const [line, name] of [
    ["  - Repo: acme/x", "Repo"],
    ["  Fase: dos", "Fase"],
    ["  - espera a: board", "Espera a"],
    ["  - Fuentes: el plan", "Fuentes"],
  ])
    only(group({ [MAC]: withFields(line) }).problems, MAC, `«- ${name}:`);

  only(
    parse({ [README]: GROUP.replace("servidor", "servidor\n  Fase: uno") })
      .problems,
    "docs/topics/agents",
    "«- Fase:",
  );
  only(
    parse({
      [README]: GROUP.replace("deshacer", "deshacer\n  - Fuentes: el plan"),
    }).problems,
    "docs/topics/agents",
    "«- Fuentes:",
  );
});

test("I2: fields are only the block after the title; the rest is the description", () => {
  const description = [
    "Reutiliza el servidor.",
    "- See https://example.com/x",
    "- Nota: con cuidado",
    "",
    "```md",
    "# not a title",
    "- Repo: acme/other",
    "- Espera a: ghost",
    "```",
  ].join("\n");
  const { topics, problems } = group({
    [MAC]: TOPIC.replace("Reutiliza el servidor.", description),
  });

  assert.deepEqual(problems, []);
  assert.equal(topics[0].description, description);
  assert.equal(topics[0].repo, null);
  assert.deepEqual(topics[0].waitsFor, []);

  const late = group({ [MAC]: `${TOPIC}\n- Repo: acme/widgets\n` });

  only(late.problems, MAC, "«- Repo:", "título");
  assert.equal(late.topics[0].repo, null);
  assert.ok(late.topics[0].description.endsWith("- Repo: acme/widgets"));

  const spaced = group({
    [MAC]: TOPIC.replace("- Inventa", "\n- Inventa"),
  });

  assert.deepEqual(spaced.problems, []);
});

test("M1: a field written in bold is reported", () => {
  for (const line of ["**Repo:** acme/x", "* **Repo**: acme/x"]) {
    only(group({ [MAC]: `${TOPIC}${line}\n` }).problems, MAC, "«- Repo:");
    only(group({ [MAC]: withFields(line) }).problems, MAC, "«- Repo:");
  }
});

test("M2: a group's field in another section, or its section twice", () => {
  const place = "docs/topics/agents";
  const free = "\n## Notas\n\n- Ver: https://example.com\n- Otra cosa\n";

  assert.deepEqual(parse({ [README]: GROUP + free }).problems, []);
  only(
    parse({ [README]: `${GROUP}${free}- Fase: uno\n` }).problems,
    place,
    "«- Fase:",
  );
  only(
    parse({
      [README]: `${GROUP}${free}\n## Ante la duda\n\n- Priorizar: otra\n`,
    }).problems,
    place,
    "## Ante la duda",
  );
});

test("M3: a comment in a code fence is not the title nor a heading", () => {
  const fenced = "```sh\n# install\n## Ante la duda\n```\n";

  assert.equal(titleOf(`${fenced}# Real\n`), "Real");
  assert.equal(titleOf(fenced), "");
  assert.equal(sectionLines(fenced, "Ante la duda"), null);
});

test("M4: inventing across repos says what to do if one has no Repo", () => {
  const board = TOPIC.replace("Inventa: nada", "Inventa: connect-mac");
  const files = { [MAC]: withFields("- Repo: acme/widgets"), [BOARD]: board };

  only(group(files).problems, BOARD, "quita «Repo»");
  only(
    parse({ [README]: GROUP, ...files }, "en").problems,
    BOARD,
    'remove "Repo"',
  );
});

const PROSE = [
  "Fuera: la nube y el teléfono.",
  "Orden: primero el servidor, después el panel.",
  "Fuentes: ver `docs/api.md`.",
  "Objetivo: que no se corte.",
  "Priorizar: no hace falta.",
  "**Fuentes:** las de siempre.",
  "El panel lee todas las",
  "fuentes: el servidor y el panel.",
].join("\n");

test("prose with a colon is not a field", () => {
  const described = group({
    [MAC]: TOPIC.replace("Reutiliza el servidor.", PROSE),
  });

  assert.deepEqual(described.problems, []);
  assert.equal(described.topics[0].description, PROSE);
  assert.deepEqual(group({ [MAC]: withFields("  " + PROSE) }).problems, []);
  assert.deepEqual(
    parse({ [README]: `${GROUP}\n## Notas\n\n${PROSE}\n` }).problems,
    [],
  );
});

test("a list item with a known name, and Repo or Fase in any form, are reported", () => {
  for (const [line, name] of [
    ["- Fuera: la nube", "Fuera"],
    ["+ orden: a", "Orden"],
    ["  * **Fuentes**: a", "Fuentes"],
    ["Repo: acme/x", "Repo"],
    ["**Fase:** dos", "Fase"],
    ["  fase: dos", "Fase"],
    ["-Repo: acme/x", "Repo"],
    ["  -Repo:", "Repo"],
    ["-Fase: x", "Fase"],
    ["-**Repo:** acme/x", "Repo"],
    ["+Repo: a/b", "Repo"],
    ["1. Repo: a/b", "Repo"],
    ["1) Repo: a/b", "Repo"],
    ["> Repo: a/b", "Repo"],
  ])
    only(group({ [MAC]: `${TOPIC}${line}\n` }).problems, MAC, `«- ${name}:`);
});

test("inline triple backticks do not open a code block", () => {
  const text = "```npm test``` runs all\n# Real\n";

  assert.equal(titleOf(text), "Real");
  only(
    group({ [MAC]: `${TOPIC}\`\`\`npm test\`\`\` runs all\n- Repo: a/b\n` })
      .problems,
    MAC,
    "«- Repo:",
  );
});

test("the message about the main repo reads well", () => {
  const { problems } = group({
    [MAC]: TOPIC,
    [BOARD]: withFields("- Repo: acme/widgets").replace(
      "Inventa: nada",
      "Inventa: connect-mac",
    ),
  });

  only(problems, BOARD, "es del repo principal:");
});

test("a numbered item with another known name is prose", () => {
  assert.deepEqual(
    group({ [MAC]: `${TOPIC}1. Orden: el servidor\n` }).problems,
    [],
  );
});

const LINKS = [
  "- [guía](https://example.com/x)",
  "- https://example.com",
  "- See https://example.com/x",
];

for (const link of LINKS) {
  test(`"${link}" after the fields of a topic is part of its description`, () => {
    const { topics, problems } = group({ [MAC]: withFields(link) });

    assert.deepEqual(problems, []);
    assert.ok(topics[0].description.startsWith(link), topics[0].description);
  });

  test(`"${link}" after the fields of a group is text`, () => {
    const readme = GROUP.replace("el servidor", `el servidor\n${link}`);

    assert.deepEqual(parse({ [README]: readme, [MAC]: TOPIC }).problems, []);
  });
}

test("a list item with a name and a colon after the fields is an unknown field", () => {
  only(
    group({ [MAC]: withFields("- Primero: copiar") }).problems,
    MAC,
    "«Primero»",
  );
});

test("a field without a space after its colon is still read", () => {
  const text = withFields("- Repo:acme/x").replace("simple: ", "simple:");
  const { topics, problems } = group({ [MAC]: text });

  assert.deepEqual(problems, []);
  assert.equal(topics[0].repo, "acme/x");
  assert.equal(topics[0].summary, "sigue conectado al reiniciar");
});
