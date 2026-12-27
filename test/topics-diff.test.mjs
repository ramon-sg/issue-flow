// Tests of rules 8 to 11 of `topics check`: the shortcuts, dependencies and paths a branch
// adds, and the files its decisions cite. Literal shortcuts are built in parts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  missingSources,
  newDependencies,
  shortcutProblems,
  unnamedChanges,
} from "../dist/topics/diff-rules.js";
import { parseConfig } from "../dist/config.js";
import { messages } from "../dist/messages/index.js";
import { startSandbox } from "./start-helpers.mjs";

const t = messages("es").topics;

const TODO = "TO" + "DO";
const FIXME = "FIX" + "ME";
const OFF = "oxlint-dis" + "able-next-line";
const IGNORE = "@ts-ig" + "nore";
const SKIP = "test.sk" + "ip";

const at = (text, line = 1, path = "src/a.ts") => ({ path, line, text });
const block = (...texts) => texts.map((text, index) => at(text, index + 1));

const bad = [
  `// ${TODO}: later`,
  `# ${FIXME} fix`,
  `// ${OFF} no-shadow`,
  `// ${IGNORE}`,
  `${SKIP}('x', f)`,
];

const good = [
  `// ${TODO}(#42): later`,
  `// ${OFF} no-shadow -- the name is the API's`,
  "// @ts-expect-" + "error: untyped library",
  `${SKIP}('x', f) // #42`,
  "const todos = list.skip(2)",
];

test("rules 8 and 9: one problem per shortcut, with its file and line", () => {
  for (const text of bad) {
    const problems = shortcutProblems([at(text, 7)], t);
    assert.equal(problems.length, 1, text);
    assert.equal(problems[0].place, "src/a.ts:7");
  }
  for (const text of good)
    assert.deepEqual(shortcutProblems([at(text)], t), [], text);
});

test("a skip split over lines is read whole", () => {
  const conditional = block(
    `${SKIP}(`,
    "  !process.env.DB, // needs (a database",
    '  "needs a database",',
    ");",
  );
  assert.deepEqual(shortcutProblems(conditional, t), []);

  const reason = block(`${SKIP}(`, '  "title", // #42', "  () => {},", ");");
  assert.deepEqual(shortcutProblems(reason, t), []);

  const bare = block(`${SKIP}(`, '  "title (x)",', "  () => {},", ");");
  assert.equal(shortcutProblems(bare, t).length, 1);

  // Lines that are not next to it are not of the same call.
  const apart = [at(`${SKIP}(`, 1), at('!x, "why");', 9)];
  assert.equal(shortcutProblems(apart, t).length, 1);
});

test("rule 10: the dependencies a package.json gains", () => {
  const json = JSON.stringify;
  const after = json({
    dependencies: { a: "1" },
    devDependencies: { b: "1" },
    peerDependencies: { c: "1" },
    optionalDependencies: { d: "1" },
  });
  assert.deepEqual(newDependencies(null, after), ["a", "b", "c", "d"]);
  assert.deepEqual(newDependencies(after, after), []);
  assert.deepEqual(
    newDependencies(
      json({ devDependencies: { a: "0", b: "0", c: "0", d: "0" } }),
      after,
    ),
    [],
  );
  assert.deepEqual(newDependencies("{}", "[]"), []);
  assert.throws(() => newDependencies(null, "{ nope"), SyntaxError);
});

test("rule 10: the decisions name what changes", () => {
  const named = (text, change = "zod") =>
    unnamedChanges("connect-mac", text, [change], t).length === 0;

  for (const text of [
    "Sumamos `zod`.",
    "Sumamos zod.",
    "zod, y nada más",
    "`zod@3`",
  ])
    assert.ok(named(text), text);
  for (const text of [
    "zodiac",
    "zod-form",
    "@acme/zod",
    "zod.config",
    "nada",
    "<!-- zod -->",
  ])
    assert.ok(!named(text), text);

  assert.ok(!named("react-dom", "react"));
  assert.ok(!named("@types/react", "react"));
  assert.ok(named("`@acme/ui`", "@acme/ui"));
  assert.ok(!named("`@acme/`", "@acme/ui"));

  const path = "db/migrations/0001_a.sql";
  assert.ok(named(`\`${path}\``, path));
  assert.ok(named(`[x](../../../${path}:3)`, path));
  assert.ok(named("Las de `db/migrations/`.", path));
  assert.ok(!named("db/migrations/0002_b.sql", path));
  assert.ok(!named("db/", path));
  assert.ok(!named(`old-${path}`, path));
});

test("rule 11: a file cited as source exists", () => {
  const files = new Set(["src/cart.ts", "packages/a/src/x.ts", "docs/plan.md"]);
  const exists = (path) =>
    [...files].some(
      (file) =>
        file === path ||
        file.endsWith(`/${path}`) ||
        file.startsWith(`${path}/`),
    );
  const missing = (source) =>
    missingSources(
      "connect-mac",
      `## Decisiones\n\n### 1. A\n\n- Fuente: ${source}\n- Decidió: ana\n`,
      exists,
      t,
    ).length;

  assert.equal(missing("código — `src/nope.ts`"), 1);
  assert.equal(missing("plan — `nope.md`"), 1);
  for (const source of [
    "código — `src/cart.ts:24`",
    "código — `src/cart.ts:24-30` y `./docs/plan.md#top`",
    "código — `../../../src/cart.ts`",
    "código — `src/x.ts` y `cart.ts`",
    "código — [el carro](src/nope.ts), #7 y `useCart`",
    "código — `cart.add` en `https://acme.test/a.js`",
    "código — `@acme/widgets`, `npm run build` y `src/**/*.ts`",
    "propia — es como `src/nope.ts` pero más simple",
  ])
    assert.equal(missing(source), 0, source);
});

// The CLI: a checkout on a topic's branch with a bare origin and the fake GitHub.

const BRANCH = "feat/214-connect-mac";
const DECISIONS = "docs/topics/decisions/connect-mac.md";
const WORKFLOW = ".github/workflows/ci.yml";
const LINE = `// ${TODO}: later\n`;

const topic = `# Topic

- En simple: it does it
- Espera a: nada
- Inventa: nada
- Hecho cuando: it can be seen

Description.
`;

const decisions = (note = "") => `---
topic: connect-mac
issue: 214
prs: [900]
---

## Decisiones

Ninguna.

## Cambios

Ninguno.

## Notas

${note}
`;

function write(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function commit(s, files) {
  for (const [path, content] of Object.entries(files)) {
    if (content === null) rmSync(join(s.main, path));
    else write(s.main, path, content);
  }
  s.git(s.main, "add", "--all");
  s.git(s.main, "commit", "-q", "--allow-empty", "-m", "change");
}

function sandbox(base = {}, branch = BRANCH) {
  const s = startSandbox();
  commit(s, { "docs/topics/connect-mac.md": topic, ...base });
  s.git(s.main, "push", "-q", "origin", "main");
  s.git(s.main, "checkout", "-q", "-b", branch);
  s.world.issues = {};
  s.issue(214, {
    labels: [{ name: "topic" }],
    body: "Text.\n\nTema: `connect-mac`",
  });
  commit(s, { [DECISIONS]: decisions() });
  return s;
}

const check = (s, args = ["--committed", "--strict"]) =>
  s.cli(["topics", "check", ...args]);

const fine = (r) => assert.equal(r.status, 0, r.all);

const fails = (r, ...patterns) => {
  assert.equal(r.status, 1, r.all);
  for (const pattern of patterns) assert.match(r.err, pattern);
};

test("a shortcut already in main, or of a branch without a topic, stops nobody", () => {
  const s = sandbox({ "src/old.js": LINE });
  commit(s, { "src/new.js": "1\n" });
  fine(check(s));

  const other = sandbox({}, "chore/tidy");
  commit(other, { "src/new.js": LINE, "package.json": "{ nope" });
  fine(check(other));
});

test("rules 8 and 9 in the branch of a topic: only what it adds, never Markdown", () => {
  const s = sandbox({
    "src/old.js": `${LINE}const a = 1;\nconst b = 2;\nconst c = 3;\n`,
  });
  s.git(s.main, "mv", "src/old.js", "src/movido ñ.js");
  commit(s, {
    "notes.md": LINE,
    "bun.lock": LINE,
    "package-lock.json": LINE,
    "gen/api.js": LINE,
    ".gitattributes": "gen/** linguist-generated\n",
    "logo.bin": `\0${LINE}`,
  });
  fine(check(s));

  // NOTE: what the person has configured in git does not change the reading.
  for (const [key, value] of [
    ["diff.noprefix", "true"],
    ["diff.mnemonicPrefix", "true"],
    ["diff.external", "false"],
    ["diff.renames", "false"],
    ["diff.interHunkContext", "20"],
    ["color.ui", "always"],
  ])
    s.git(s.main, "config", key, value);
  fine(check(s));

  commit(s, {
    "src/año nuevo.js": `++x;\n-- y\n+++ z\n${LINE.trimEnd()}`,
    "src/movido ñ.js": `${LINE}const a = 1;\nconst b = 2;\nconst c = 3;\n// ${IGNORE}\r\n`,
  });
  const r = check(s);
  fails(r, /^src\/año nuevo\.js:4: /m, /^src\/movido ñ\.js:5: /m);
  assert.equal(r.err.trim().split("\n").length, 2, r.err);

  // NOTE: this one of the environment wins over `-U0` and brings context lines.
  const env = { GIT_DIFF_OPTS: "--unified=9" };
  const same = s.cli(["topics", "check", "--committed"], { env });
  assert.equal(same.err, r.err);
});

test("rule 8: the disk counts untracked files, --committed does not", () => {
  const s = sandbox();
  write(s.main, "src/loose.js", `1\n${LINE.trimEnd()}`);
  write(s.main, "loose.md", LINE);
  write(s.main, "loose.bin", `\0${LINE}`);
  fine(check(s));
  const r = check(s, []);
  fails(r, /^src\/loose\.js:2: /m);
  assert.equal(r.err.trim().split("\n").length, 1, r.err);
});

test("rule 10: a new dependency or a watched path the decisions do not name", () => {
  const pkg = (deps) => JSON.stringify({ dependencies: deps }, null, 2);
  const s = sandbox({ "package.json": pkg({ a: "1" }) });
  commit(s, {
    "package.json": pkg({ a: "2" }),
    "apps/web/package.json": pkg({ zod: "1" }),
    [WORKFLOW]: "on: push\n",
    "api/migrations/1.sql": "select 1;\n",
  });
  fails(check(s), /zod/, /\.github\/workflows\/ci\.yml/, /migrations\/1\.sql/);

  commit(s, {
    [DECISIONS]: decisions(
      `\`zod\`, \`${WORKFLOW}\` y \`api/migrations/1.sql\``,
    ),
  });
  fine(check(s));
});

const flow = (decisionPaths) => JSON.stringify({ topics: { decisionPaths } });
const FLOW = ".agents/flow.json";

test("rule 10: only what is new to the whole repo is demanded", () => {
  const pkg = (name, deps = {}, section = "dependencies") =>
    JSON.stringify({ name, [section]: deps }, null, 2);
  const s = sandbox({
    "package.json": pkg("acme", { a: "1" }),
    "tools/package.json": pkg("@acme/tools", { b: "1" }, "devDependencies"),
    "kernel/package.json": pkg("@acme/kernel"),
  });
  commit(s, {
    "ui/package.json": pkg("@acme/ui"),
    "web/package.json": pkg("@acme/web", {
      a: "1",
      b: "1",
      "@acme/kernel": "workspace:*",
      "@acme/ui": "workspace:*",
      zod: "1",
    }),
  });
  const r = check(s);
  fails(r, /zod/);
  assert.equal(r.err.trim().split("\n").length, 1, r.err);

  write(s.main, DECISIONS, decisions("`zod`"));
  fine(check(s, []));
});

test("rule 10: a branch cannot turn off its own paths", () => {
  const s = sandbox();
  commit(s, { [WORKFLOW]: "on: push\n", [FLOW]: flow([]) });
  fails(check(s), /ci\.yml/);
  fails(check(s, []), /ci\.yml/);

  // What it adds to the list is watched too.
  commit(s, { [FLOW]: flow(["infra/**"]), "infra/a.tf": "1\n" });
  fails(check(s), /ci\.yml/, /infra\/a\.tf/);

  commit(s, { [FLOW]: flow("no") });
  const r = check(s);
  assert.equal(r.status, 2, r.all);
  assert.match(r.err, /topics\.decisionPaths/);

  const off = sandbox({ [FLOW]: flow([]) });
  commit(off, { [WORKFLOW]: "on: push\n" });
  fine(check(off));
});

test("rule 10: an invalid list in main does not stop who fixes it", () => {
  for (const broken of [flow("no"), "{ nope"]) {
    const s = sandbox({ [FLOW]: broken });
    commit(s, { [FLOW]: flow([]) });
    // NOTE: the config of the main checkout, which every command reads, is left fine.
    fine(check(s));

    // Without a list to read in main, the default one is watched.
    commit(s, { [WORKFLOW]: "on: push\n" });
    fails(check(s), /ci\.yml/);
  }
});

test("rule 10: a workflow moved out is a change, a moved package adds nothing", () => {
  const pkg = JSON.stringify({ dependencies: { zod: "1" } }, null, 2);
  const s = sandbox({ [WORKFLOW]: "on: push\n", "a/package.json": pkg });
  mkdirSync(join(s.main, "b"), { recursive: true });
  s.git(s.main, "mv", "a/package.json", "b/package.json");
  commit(s, {});
  fine(check(s));

  s.git(s.main, "mv", WORKFLOW, "ci.off");
  commit(s, {});
  fails(check(s), /ci\.yml/);
});

test("rule 10: a package.json that is not JSON is said, not a crash", () => {
  const s = sandbox();
  commit(s, { "package.json": "{ nope" });
  fails(check(s), /package\.json/);
  const r = check(s, ["--committed"]);
  fine(r);
  assert.match(r.err, /package\.json/);
});

test("rule 11: the decisions of the topic cite files that exist", () => {
  const entry = (file) =>
    decisions().replace(
      "Ninguna.",
      `### 1. A\n\n- Fuente: código — \`${file}\`\n- Decidió: ana`,
    );
  const s = sandbox({ "src/cart.ts": "1\n", ".gitignore": "dist/\n" });
  // What git ignores is never in a ref, and a path out of the repo is not looked up.
  commit(s, {
    [DECISIONS]: entry(
      "app/dist/cli` y `node_modules/.bin` y `../../../../out.ts",
    ),
  });
  s.git(s.main, "config", "core.excludesFile", "/dev/null");
  write(s.main, ".git/info/exclude", "node_modules/\n");
  fine(check(s));
  commit(s, { [DECISIONS]: entry("src/nope.ts") });
  fails(check(s), new RegExp(`^${DECISIONS}: .*src/nope\\.ts`, "m"));

  commit(s, { [DECISIONS]: entry("src/cart.ts:24") });
  fine(check(s));
  write(s.main, DECISIONS, entry("src/new.ts"));
  write(s.main, "src/new.ts", "1\n");
  fine(check(s, []));
});

test("rule 11: a topic may cite what it deletes or renames", () => {
  const entry = (files) =>
    decisions().replace(
      "Ninguna.",
      `### 1. A\n\n- Fuente: código — ${files}\n- Decidió: ana`,
    );
  const s = sandbox({ "src/cart.ts": "1\n", "src/old.ts": "2\n" });
  s.git(s.main, "mv", "src/old.ts", "src/new.ts");
  commit(s, {
    "src/cart.ts": null,
    [DECISIONS]: entry("`src/cart.ts`, `src/old.ts` y `src/new.ts`"),
  });
  fine(check(s));
  fine(check(s, []));

  commit(s, { [DECISIONS]: entry("`src/nope.ts`") });
  fails(check(s), /src\/nope\.ts/);
});

// Fix round 1.

const sourced = (source) =>
  `## Decisiones\n\n### 1. A\n\n- Fuente: código — ${source}\n- Decidió: ana\n`;

test("decisionPaths: ./ and a last / are normalised, spaces and backslashes are invalid", () => {
  const read = (decisionPaths) =>
    parseConfig({ topics: { decisionPaths } }).topics.decisionPaths;
  assert.deepEqual(read(["./db/**", "**/migrations/", "./a/"]), [
    "db/**",
    "**/migrations/**",
    "a/**",
  ]);
  for (const bad of [" db/**", "db/** ", "db\\migrations\\**", "./", ".//a"])
    assert.throws(() => read([bad]), /topics\.decisionPaths/, bad);
});

test("rule 11: words of code in backticks are not files", () => {
  const repo = new Set(["src", "src/cart.ts", "app", "docs"]);
  const missing = (source) =>
    missingSources("x", sourced(source), (path) => repo.has(path), t).map(
      ({ text }) => text,
    );

  for (const source of [
    "`process.env` y `res.json`, con `Node.js`",
    "`application/json`, `text/html`, `origin/main` y `release/1.x`",
    "`github.com/acme/widgets` y `acme.io/docs/a.md`",
    "`src/cart.ts@abc1234`, `src/cart.ts:12`, `src/cart.ts:12-20`",
    "`src/cart.ts:1,4` y `src/cart.ts@abc1234:3`",
    "los `.ts`, `.test.ts` y `.env`; `user.id`, `el.css`, `mutex.lock`",
    "`res.json()` y `require('./x.js')`",
  ])
    assert.deepEqual(missing(source), [], source);
  for (const file of [
    "src/nope",
    "src/nope.ts",
    "nope/a.ts",
    "nope.ts",
    "nope.md",
    "package.json",
    "tsconfig.base.json",
    ".oxlintrc.json",
    "app/(shop)/nope.tsx",
    "app/[id]/nope.tsx",
  ])
    assert.equal(missing(`\`${file}\``).length, 1, file);
  assert.match(missing("`nope.ts`")[0], /comillas invertidas/);
});

test("a split skip is joined however long its body is", () => {
  const body = (lines) => [
    `${SKIP}(`,
    '  "a long title", // #42',
    "  async () => {",
    ...Array.from(
      { length: lines },
      (_, i) => `    step${i}("${"x".repeat(40)}");`,
    ),
    "  },",
    ");",
  ];
  for (const lines of [8, 300, 600])
    assert.deepEqual(shortcutProblems(block(...body(lines)), t), [], lines);

  for (const lines of [8, 300, 600]) {
    const bare = body(lines).map((text) => text.replace(" // #42", ""));
    assert.equal(shortcutProblems(block(...bare), t).length, 1, lines);
  }
});

test("rule 10: an alias is the package it brings", () => {
  const json = (a) => JSON.stringify({ dependencies: { a } });
  assert.deepEqual(newDependencies(json("1"), json("npm:other@1")), ["other"]);
  assert.deepEqual(newDependencies(json("1"), json("npm:@o/p@^2")), ["@o/p"]);
  assert.deepEqual(newDependencies(null, json("npm:other")), ["other"]);
});

test("rule 10: what only a code block says names nothing", () => {
  for (const fence of ["```", "~~~"])
    assert.equal(
      unnamedChanges("x", `${fence}json\n{"zod": "1"}\n${fence}\n`, ["zod"], t)
        .length,
      1,
    );
});

test("rule 10: a path led by / or ./ names it, a dependency is not led by /", () => {
  const named = (text, change) =>
    unnamedChanges("x", text, [change], t).length === 0;
  assert.ok(named(`[ci](/${WORKFLOW})`, WORKFLOW));
  assert.ok(named(`./${WORKFLOW}`, WORKFLOW));
  assert.ok(!named(`a/${WORKFLOW}`, WORKFLOW));
  assert.ok(!named("GET /zod", "zod"));
});

test("rule 10: a package.json broken in main counts as empty, a deleted one is skipped", () => {
  const broken = "fixtures/broken/package.json";
  const s = sandbox({ [broken]: "{ nope" });
  commit(s, { [broken]: '{"name":"f"}' });
  fine(check(s));
  commit(s, { [broken]: '{"name":"f","dependencies":{"zod":"1"}}' });
  fails(check(s), /zod/);
  commit(s, { [broken]: null });
  fine(check(s));
});

test("rule 11: what is past a link or inside a submodule is not reported", () => {
  const s = sandbox({ "real/x.ts": "1\n" });
  symlinkSync("real", join(s.main, "link"));
  commit(s, {});
  s.git(
    s.main,
    ...["-c", "protocol.file.allow=always", "submodule", "add", "-q"],
    s.origin,
    "vendor/lib",
  );
  const entry = (files) =>
    decisions().replace(
      "Ninguna.",
      `### 1. A\n\n- Fuente: código — ${files}\n- Decidió: ana`,
    );
  commit(s, {
    [DECISIONS]: entry("`link/x.ts`, `vendor/lib/docs/nope.md`"),
  });
  fine(check(s));
  fine(check(s, []));
});

test("rule 8: an old shortcut only reindented is not new", () => {
  const old = `function f() {\n  return 1; // ${TODO}: old\n}\n`;
  const s = sandbox({ "src/a.js": old });
  const wrapped = `if (x) {\n  function f() {\n    return 1; // ${TODO}: old\n  }\n}\n`;
  commit(s, { "src/a.js": wrapped });
  fine(check(s));

  // NOTE: each removed line pays for one added line, and only in its own file.
  commit(s, {
    "src/a.js": `${wrapped}// ${TODO}: two\nreturn 1; // ${TODO}: old\n`,
    "src/b.js": `return 1; // ${TODO}: old\n`,
  });
  const r = check(s);
  fails(r, /^src\/a\.js:6: /m, /^src\/a\.js:7: /m, /^src\/b\.js:1: /m);
  assert.equal(r.err.trim().split("\n").length, 3, r.err);
});

test("a line that only moved is not reported, and still closes a split skip", () => {
  const moved = (line) => ({ ...line, old: true });
  assert.deepEqual(shortcutProblems([moved(at(`// ${TODO}: old`))], t), []);

  const [open, condition, reason, close] = block(
    `${SKIP}(`,
    "  !x,",
    '  "needs x",',
    ");",
  );
  const lines = [open, condition, moved(reason), moved(close)];
  assert.deepEqual(shortcutProblems(lines, t), []);
});

test("the pathspec settings of the environment change nothing", () => {
  const s = sandbox();
  commit(s, {
    [WORKFLOW]: "on: push\n",
    "a/package.json": '{"dependencies":{"zod":"1"}}',
  });
  const plain = check(s);
  fails(plain, /ci\.yml/, /zod/);
  for (const name of ["LITERAL", "GLOB", "NOGLOB", "ICASE"]) {
    const env = { [`GIT_${name}_PATHSPECS`]: "1" };
    const r = s.cli(["topics", "check", "--committed", "--strict"], { env });
    assert.equal(r.err, plain.err, name);
  }
});
