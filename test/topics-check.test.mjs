// Tests of `issue-flow topics check`: a checkout on a topic's branch, with a bare origin that
// holds the topics in main and the issues and PRs of the fake GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { startSandbox } from "./start-helpers.mjs";

const MARK = "CONCES" + "SION";
const STUB = "ST" + "UB";
const BRANCH = "feat/214-connect-mac";
const DECISIONS = "docs/topics/decisions/connect-mac.md";

const topic = (id) => `# Topic ${id}

- En simple: it does ${id}
- Espera a: nada
- Inventa: nada
- Hecho cuando: it can be seen

Description.
`;

const decisions = ({ id = "connect-mac", prs = "[900]", entry } = {}) => `---
topic: ${id}
issue: 214
prs: ${prs}
---

## Decisiones

${entry ?? "Ninguna."}

## Cambios

Ninguno.
`;

const concession = (revisit, { status = "open", code = "code: none\n" } = {}) =>
  `---
topic: server
issue: 5
pr: 6
status: ${status}
${code}---

# Little

- Hoy: little
- Completo: all
- Mientras tanto: it costs the user a click
- Se retoma: ${revisit}
`;

const CONCESSION = "docs/topics/concessions/little.md";
const STUB_FILE = "src/server.stub.js";
const STUB_TEXT = `// ${STUB}(connect-mac, server)\n`;

const at = (id) => `docs/topics/${id}.md`;

function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

// Writes (or removes, with null) and commits in the checkout.
function commit(s, files, root = s.main) {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) rmSync(join(root, path));
    else write(root, path, text);
  }
  s.git(root, "add", "--all", ...Object.keys(files));
  s.git(root, "commit", "-q", "--allow-empty", "-m", "change");
}

// The topics `connect-mac` and `server` (and `base` files) in main, issue 214 for
// `connect-mac`, and the checkout on its branch.
function sandbox(base = {}) {
  const s = startSandbox();
  commit(s, {
    [at("connect-mac")]: topic("connect-mac"),
    [at("server")]: topic("server"),
    ...base,
  });
  s.git(s.main, "push", "-q", "origin", "main");
  s.git(s.main, "checkout", "-q", "-b", BRANCH);
  s.world.issues = {};
  topicIssue(s, 214, "connect-mac");
  return s;
}

function topicIssue(s, number, id, extra = {}) {
  s.issue(number, {
    labels: [{ name: "topic" }],
    body: `Text.\n\nTema: \`${id}\``,
    ...extra,
  });
}

const done = { state: "closed", state_reason: "completed" };

const openPr = (s, body, extra = {}) =>
  s.pull({ number: 900, branch: BRANCH, body, ...extra });

const check = (s, args = [], options) =>
  s.cli(["topics", "check", ...args], options);

const fine = (r) => assert.equal(r.status, 0, r.all);

const fails = (r, ...patterns) => {
  assert.equal(r.status, 1, r.all);
  for (const pattern of patterns) assert.match(r.err, pattern);
};

const down = { env: { FAKE_GH_WORLD: "/nowhere/world.json" } };

test("rule 1: the branch of a topic brings its decisions file", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  fails(check(s), new RegExp(`^${DECISIONS}: .*#214`, "m"));

  write(s.main, DECISIONS, decisions({ prs: "[1]" }));
  fine(check(s));
  fails(check(s, ["--committed"]), new RegExp(DECISIONS));
  commit(s, { [DECISIONS]: decisions({ prs: "[1]" }) });
  fine(check(s, ["--committed", "--strict"]));

  // With the PR of the branch, or the one given, it has to be in `prs`.
  openPr(s, "Part of #214");
  fails(check(s), /#900/);
  commit(s, { [DECISIONS]: decisions() });
  fine(check(s));
  s.pull({ number: 901, branch: "other", body: "" });
  fails(check(s, ["--pull-request", "901"]), /#901/);
});

test("rule 1: the wrong issue, a source missing and a file only in main", () => {
  const s = sandbox({ [DECISIONS]: decisions() });
  commit(s, { "code.js": "1\n" });
  fails(check(s), new RegExp(`${DECISIONS}: `));

  commit(s, { [DECISIONS]: decisions().replace("214", "7") });
  fails(check(s), /issue: 214/);

  commit(s, {
    [DECISIONS]: decisions({ entry: "### 1. A\n\n- Decidió: ana" }),
  });
  fails(check(s), /Fuente/);

  commit(s, { [DECISIONS]: null });
  fails(check(s), new RegExp(DECISIONS));
});

test("a topic issue that names no topic, and one of another repo", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  topicIssue(s, 214, "x", { body: "No line." });
  fails(check(s), /^#214: /m);

  // Its decisions are asked for, named with its main repo; that it exists is not checked.
  topicIssue(s, 214, "x", { body: "Tema: `Acme/Other:x`" });
  const path = "docs/topics/decisions/x.md";
  const foreign = (head) =>
    decisions({ id: "x", prs: "[1]" }).replace("topic: x", `topic: ${head}`);
  fails(check(s, ["--strict"]), new RegExp(`^${path}: .*#214`, "m"));
  commit(s, { [path]: foreign("x") });
  fails(check(s), new RegExp(`^${path}: `, "m"));
  commit(s, { [path]: foreign("acme/other:y") });
  fails(check(s), new RegExp(`^${path}: `, "m"));
  commit(s, { [path]: foreign("acme/other:x") });
  fine(check(s, ["--strict"]));

  commit(s, { "code.js": "// TO" + "DO later\n" });
  fails(check(s), /^code\.js:1: /m);
});

test("a topic of another repo: what a concession waited for and its stubs", () => {
  const s = sandbox({
    [CONCESSION]: concession("tema acme/other:x").replace(
      "topic: server",
      "topic: acme/other:y",
    ),
  });
  topicIssue(s, 214, "x", { body: "Tema: `acme/other:x`" });
  const path = "docs/topics/decisions/x.md";
  const text = decisions({ id: "x" }).replace(
    "topic: x",
    "topic: acme/other:x",
  );
  commit(s, { [path]: text });
  openPr(s, "Closes #214");
  fails(check(s), new RegExp(`^${CONCESSION}: .*acme/other:x`, "m"));

  // The topic of this repo with the same id is another one.
  commit(s, { [CONCESSION]: concession("tema connect-mac — it moved") });
  fine(check(s, ["--strict"]));

  commit(s, { [STUB_FILE]: `// ${STUB}(acme/other:x, Acme/Other:y)\n` });
  topicIssue(s, 7, "y", { body: "Tema: `acme/other:y`" });
  fine(check(s, ["--strict"]));
  topicIssue(s, 7, "y", { body: "Tema: `acme/other:y`", ...done });
  fails(check(s), /^src\/server\.stub\.js: /m);
  // One closed and opened again is not done.
  topicIssue(s, 8, "y", { body: "Tema: `acme/other:y`" });
  fine(check(s, ["--strict"]));
});

test("a topic named with this very repo is one of its own", () => {
  const s = sandbox();
  topicIssue(s, 214, "x", { body: "Tema: `acme/widgets:connect-mac`" });
  const named = (id) =>
    concession(`tema acme/widgets:${id}`).replace(
      "topic: server",
      "topic: acme/widgets:server",
    );
  commit(s, {
    [DECISIONS]: decisions({ prs: "[1]" }),
    [CONCESSION]: named("server"),
  });
  fine(check(s, ["--strict"]));
  commit(s, { [CONCESSION]: named("nope") });
  fails(check(s), new RegExp(`^${CONCESSION}: .*nope`, "m"));
});

test("rule 2: a decision of its own says why", () => {
  const s = sandbox();
  const entry = (source) => `### 1. A\n\n- Fuente: ${source}\n- Decidió: ana`;
  commit(s, { [DECISIONS]: decisions({ entry: entry("propia") }) });
  fails(check(s), /propia/);

  commit(s, {
    [DECISIONS]: decisions({ entry: entry("propia — it is easy to undo") }),
  });
  fine(check(s));
});

test("rule 3: a concession says when it is taken up again", () => {
  const s = sandbox();
  commit(s, { [DECISIONS]: decisions(), [CONCESSION]: concession("después") });
  fails(check(s), /después/);

  commit(s, { [CONCESSION]: concession("señal: someone complains") });
  fine(check(s));
});

test("rule 4: a mark without its concession, and the other way around", () => {
  const s = sandbox();
  const code = `// ${MARK}(little): the rest\n`;
  commit(s, { [DECISIONS]: decisions(), "src/a.js": code });
  fails(check(s), /^src\/a\.js: .*little/m);

  commit(s, { [CONCESSION]: concession("fecha 2999-01-01", { code: "" }) });
  fine(check(s));

  commit(s, { "src/a.js": "1\n" });
  fails(check(s), new RegExp(`^${CONCESSION}: `, "m"));
});

test("removing the last mark of a concession in main is the branch's doing", () => {
  const s = sandbox({
    [CONCESSION]: concession("señal: slow", { code: "" }),
    "src/a.js": `// ${MARK}(little): the rest\n`,
  });
  commit(s, { [DECISIONS]: decisions(), "src/a.js": null });

  fails(check(s, ["--committed"]), new RegExp(`^${CONCESSION}: `, "m"));
});

test("removing what another file points to is the branch's doing", () => {
  const s = sandbox({
    [at("detail")]: topic("detail").replace("a: nada", "a: server"),
  });
  commit(s, { [DECISIONS]: decisions(), [at("server")]: null });

  fails(check(s, ["--committed"]), /^docs\/topics\/detail\.md: .*server/m);
});

test("rule 5: a stub file has its mark", () => {
  const s = sandbox();
  commit(s, { [DECISIONS]: decisions(), "src/x.stub.ts": "export {};\n" });
  fails(check(s), /^src\/x\.stub\.ts: /m);

  commit(s, { "src/x.stub.ts": STUB_TEXT });
  fine(check(s));
});

test("rule 6: closing the second of two topics takes the stub away", () => {
  const s = sandbox({ [STUB_FILE]: STUB_TEXT });
  topicIssue(s, 7, "server", done);
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Closes #214");
  fails(check(s, ["--committed"]), /^src\/server\.stub\.js: /m);

  s.world.pulls[0].body = "Part of #214";
  fine(check(s, ["--committed"]));

  s.world.pulls[0].body = "Closes acme/widgets#214";
  fails(check(s), /server\.stub\.js/);

  commit(s, { [STUB_FILE]: null });
  fine(check(s, ["--committed", "--strict"]));
});

test("rule 6: not while the other topic is still to do", () => {
  const s = sandbox({ [STUB_FILE]: STUB_TEXT });
  topicIssue(s, 7, "server");
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Closes #214");

  fine(check(s, ["--strict"]));
});

test("rule 7: closing what a concession waited for pays it or moves it", () => {
  const s = sandbox({ [CONCESSION]: concession("tema connect-mac") });
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Closes #214");
  fails(check(s), new RegExp(`^${CONCESSION}: .*connect-mac`, "m"));

  commit(s, { [CONCESSION]: null });
  fails(check(s), new RegExp(`^${CONCESSION}: `, "m"));

  commit(s, {
    [CONCESSION]: concession("tema connect-mac", { status: "paid" }),
  });
  fine(check(s, ["--strict"]));

  commit(s, { [CONCESSION]: concession("fecha 2999-01-01 — the provider") });
  fine(check(s, ["--strict"]));
});

test("an issue without the label, or a date in the branch, demands nothing", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  s.issue(214, { labels: [] });
  fine(check(s, ["--strict"]));
  s.git(s.main, "branch", "docs/2026-12-24-notes");
  fine(check(s, ["--strict", "docs/2026-12-24-notes"]));
});

test("a branch without changes demands nothing", () => {
  const s = sandbox();
  commit(s, {});

  fine(check(s, ["--strict", "--committed"]));
});

test("what was already broken in main does not stop who does not touch it", () => {
  const s = sandbox({
    "docs/topics/broken.md": "# Broken\n",
    "docs/topics/machines/agent.md": topic("agent"),
  });
  commit(s, { [DECISIONS]: decisions() });

  fine(check(s, ["--committed", "--strict"]));
  fails(check(s), /docs\/topics\/broken\.md/, /docs\/topics\/machines: /);

  commit(s, { "docs/topics/machines/other.md": topic("other") });
  fails(check(s, ["--committed"]), /docs\/topics\/machines: /);
  assert.doesNotMatch(check(s, ["--committed"]).err, /broken\.md/);
});

test("renames and paths with accents count as changes", () => {
  const s = sandbox({ "docs/topics/broken.md": "# Broken\n" });
  s.git(s.main, "mv", "docs/topics/broken.md", "docs/topics/roto-más.md");
  commit(s, {});
  write(s.main, DECISIONS, decisions());

  fails(check(s), /roto-más\.md/);
  commit(s, { [DECISIONS]: decisions() });
  fails(check(s, ["--committed"]), /roto-más\.md/);
});

test("without --committed it reads the disk, with it HEAD", () => {
  const s = sandbox();
  commit(s, { [DECISIONS]: decisions() });
  write(s.main, "docs/topics/broken.md", "# Broken\n");

  fine(check(s, ["--committed"]));
  fails(check(s), /broken\.md/);
});

test("it reads the worktree it runs in, also from a subfolder", () => {
  const s = sandbox();
  s.git(s.main, "checkout", "-q", "main");
  const tree = join(s.tmp, "tree");
  s.git(s.main, "worktree", "add", "-q", tree, BRANCH);
  commit(s, { "src/code.js": "1\n" }, tree);

  fails(check(s, [], { cwd: join(tree, "src") }), new RegExp(DECISIONS));
  commit(s, { [DECISIONS]: decisions() }, tree);
  fine(check(s, ["--committed", "--strict"], { cwd: join(tree, "src") }));
});

test("in CI: detached on a merge commit, with the branch as argument", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  s.git(s.main, "checkout", "-q", "main");
  commit(s, { "main.txt": "1\n" });
  s.git(s.main, "push", "-q", "origin", "main");
  s.git(s.main, "checkout", "-q", "--detach");
  s.git(s.main, "merge", "-q", "--no-ff", "-m", "merge", BRANCH);

  fails(check(s, ["--committed", "--strict", BRANCH]), new RegExp(DECISIONS));
  fails(check(s, ["--committed", "--strict"]), /branch/);
  openPr(s, "Part of #214");
  fails(
    check(s, ["--committed", "--strict", "--pull-request", "900"]),
    new RegExp(DECISIONS),
  );
});

test("GitHub down: a warning, the rest is checked; --strict fails", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });

  const loose = check(s, [], down);
  fine(loose);
  assert.match(loose.err, /GitHub/);
  fails(check(s, ["--strict"], down), /GitHub/);

  commit(s, { "docs/topics/broken.md": "# Broken\n" });
  fails(check(s, [], down), /broken\.md/);
});

test("an incomplete list of issues is GitHub not answering", () => {
  const s = sandbox({ [STUB_FILE]: STUB_TEXT });
  for (let n = 1000; n < 1101; n += 1) topicIssue(s, n, `t${n}`);
  s.world.issuesPageFails = true;
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Closes #214");

  const loose = check(s);
  fine(loose);
  assert.match(loose.err, /incomplete/);
  fails(check(s, ["--strict"]), /incomplete/);
});

test("a shallow clone without merge-base says fetch-depth: 0", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  s.git(s.main, "push", "-q", "origin", BRANCH);
  s.git(s.main, "checkout", "-q", "main");
  commit(s, { "main.txt": "1\n" });
  s.git(s.main, "push", "-q", "origin", "main");
  const clone = join(s.tmp, "shallow");
  s.git(
    s.tmp,
    "clone",
    "-q",
    "--depth",
    "1",
    "--branch",
    BRANCH,
    `file://${s.origin}`,
    clone,
  );

  fails(
    check(s, ["--strict", "--committed", "-R", "acme/widgets"], { cwd: clone }),
    /fetch-depth: 0/,
  );
  const loose = check(s, ["--committed", "-R", "acme/widgets"], { cwd: clone });
  fine(loose);
  assert.match(loose.err, /fetch-depth: 0/);
});

test("without docs/topics: 0, no GitHub and no fetch", () => {
  const s = startSandbox();
  s.git(
    s.main,
    "remote",
    "set-url",
    "origin",
    "https://github.com/acme/widgets.git",
  );
  s.git(s.main, "config", "--unset-all", `url.${s.origin}.insteadOf`);
  s.git(
    s.main,
    "config",
    `url.${s.tmp}/nowhere.git.insteadOf`,
    "https://github.com/acme/widgets.git",
  );

  const r = check(s, ["--strict"]);

  assert.equal(r.status, 0, r.all);
  assert.equal(r.all, "");
  assert.deepEqual(s.ghCalls(), []);
  fine(check(s, ["--strict", "--committed"]));
});

test("--pull-request takes a number", () => {
  const s = sandbox();

  for (const value of ["0", "x", "1.5"]) {
    assert.equal(check(s, ["--pull-request", value]).status, 2, value);
  }
  assert.equal(check(s, ["--due"]).status, 2);
});

const noOrigin = (s) => {
  s.git(s.main, "config", "--unset-all", `url.${s.origin}.insteadOf`);
  s.git(
    s.main,
    "config",
    `url.${s.tmp}/nowhere.git.insteadOf`,
    "https://github.com/acme/widgets.git",
  );
};

test("a fetch that fails: a warning; --strict fails", () => {
  const s = sandbox();
  commit(s, { [DECISIONS]: decisions() });
  noOrigin(s);

  const loose = check(s);
  fine(loose);
  assert.match(loose.err, /fetch origin\/main/);
  fails(check(s, ["--strict"]), /fetch origin\/main/);
  // A PR that does not exist is reported even so.
  fails(check(s, ["--pull-request", "999"]), /#999 does not exist/);
});

test("rule 7 names the topic each concession waited for", () => {
  const s = sandbox({ [CONCESSION]: concession("tema connect-mac") });
  topicIssue(s, 7, "server");
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Closes #214\nCloses #7");

  const r = check(s);

  assert.match(r.err, /waited for the topic "connect-mac"/);
});

test("a branch given as argument has to be in what is read", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  s.git(s.main, "checkout", "-q", "main");

  // Without changes, on main: it must not stay silent.
  const args = ["--committed", "--strict", BRANCH];
  fails(check(s, args), /feat\/214-connect-mac.*check it out/);
  const loose = check(s, ["--committed", BRANCH]);
  fine(loose);
  assert.match(loose.err, /check it out/);
  fails(
    check(s, ["--committed", "--strict", "feat/999-nope"]),
    /fetch.*--pull-request <n>/,
  );

  // From another branch with changes: nothing is demanded for the absent one.
  s.git(s.main, "checkout", "-q", "-b", "other");
  commit(s, { "z.js": "1\n" });
  const r = check(s, args);
  fails(r, /check it out/);
  assert.doesNotMatch(r.err, /decisions/);

  // Only in origin, not contained: the same.
  s.git(s.main, "push", "-q", "origin", BRANCH);
  s.git(s.main, "branch", "-q", "-D", BRANCH);
  fails(check(s, args), /check it out/);
});

test("a branch after -- is the branch, whatever its number", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  s.git(s.main, "checkout", "-q", "--detach");

  const named = check(s, ["--committed", "--strict", "--", BRANCH]);
  fails(named, new RegExp(`^${DECISIONS}: .*#214`, "m"));

  s.git(s.main, "branch", "-q", "feat/214-x");
  topicIssue(s, 215, "server");
  s.git(s.main, "branch", "-q", "feat/215-x");
  fails(
    check(s, ["--strict", "--committed", "--", "feat/214-x"]),
    new RegExp(`^${DECISIONS}: .*#214`, "m"),
  );
  fails(
    check(s, ["--committed", "--", "feat/215-x"]),
    /^docs\/topics\/decisions\/server\.md: .*#215/m,
  );
  fails(
    check(s, ["--strict", "--", "feat/999-nope"]),
    /cannot find branch "feat\/999-nope"/,
  );
});

test("with the skill installed, a problem ends by naming its format guide", () => {
  const s = sandbox();
  const guide = ".agents/skills/topics/format.md";
  commit(s, { "code.js": "1\n" });
  const without = check(s);
  fails(without);
  assert.doesNotMatch(without.err, /format\.md/);

  commit(s, { [guide]: "# Format\n" });
  fails(check(s), /\.agents\/skills\/topics\/format\.md\.?\n$/);

  commit(s, { [DECISIONS]: decisions() });
  const passed = check(s);
  fine(passed);
  assert.doesNotMatch(passed.err, /format\.md/);
});

test("in CI, the branch of a fork is found by the head of its PR", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  const sha = s.git(s.main, "rev-parse", "HEAD");
  s.git(s.main, "checkout", "-q", "--detach", "main");
  s.git(s.main, "merge", "-q", "--no-ff", "-m", "merge", BRANCH);
  s.git(s.main, "branch", "-q", "-D", BRANCH);
  openPr(s, "Part of #214", { fork: true, sha });

  const r = check(s, [
    "--committed",
    "--strict",
    "--pull-request",
    "900",
    BRANCH,
  ]);

  fails(r, new RegExp(DECISIONS));
  assert.doesNotMatch(r.err, /check it out|fetch it/);
});

test("the label of the topics ignores case", () => {
  const s = sandbox({ [STUB_FILE]: STUB_TEXT });
  const labels = [{ name: "Topic" }];
  topicIssue(s, 214, "connect-mac", { labels });
  topicIssue(s, 7, "server", { ...done, labels });
  commit(s, { "code.js": "1\n" });
  openPr(s, "Closes #214");

  fails(check(s), new RegExp(DECISIONS), /server\.stub\.js/);
});

test("a moved concession gives its reason and a condition not yet met", () => {
  const s = sandbox({ [CONCESSION]: concession("tema connect-mac") });
  topicIssue(s, 7, "server", done);
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Closes #214");
  const moved = (revisit) => {
    commit(s, { [CONCESSION]: concession(revisit) });
    return check(s, ["--strict"]);
  };
  const file = `^${CONCESSION}: `;

  fails(moved("fecha 2999-01-01"), new RegExp(`${file}.*reason`, "m"));
  fails(moved("señal: it hurts"), new RegExp(`${file}.*reason`, "m"));
  fails(moved("fecha 2001-01-01 — why"), new RegExp(`${file}.*already`, "m"));
  fails(moved("tema server — why"), new RegExp(`${file}.*already`, "m"));
  fine(moved("fecha 2999-01-01 — waits for the provider"));
  fine(moved("señal: it hurts — nobody uses it yet"));
  fine(
    (commit(s, {
      [CONCESSION]: concession("tema connect-mac", { status: "paid" }),
    }),
    check(s, ["--strict"])),
  );
});

test("--json gives the reason of a condition, or null", () => {
  const s = sandbox({
    [CONCESSION]: concession("fecha 2999-01-01 — a — b"),
    "docs/topics/concessions/other.md": concession("tema server"),
  });

  const r = s.cli(["topics", "concessions", "--json"]);

  assert.deepEqual(
    JSON.parse(r.out).concessions.map(({ revisit }) => revisit.reason),
    ["a — b", null],
    r.all,
  );
});

test("deleting all of docs/topics does not turn the check off", () => {
  const s = sandbox({ [STUB_FILE]: STUB_TEXT });
  s.git(s.main, "rm", "-rq", "docs/topics");
  commit(s, {});

  fails(check(s, ["--committed"]), /^src\/server\.stub\.js: /m);
  fails(check(s), /^src\/server\.stub\.js: /m);
});

test("an open PR hidden by a newer closed one still counts", () => {
  const s = sandbox({ [CONCESSION]: concession("tema connect-mac") });
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Closes #214");
  s.pull({ number: 905, branch: BRANCH, state: "closed" });

  fails(check(s), new RegExp(`^${CONCESSION}: `, "m"));
});

test("an issue the PR names and GitHub does not find is said", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  delete s.world.issues[214];
  // Only from the name of the branch: it may be any number.
  fine(check(s, ["--strict"]));
  // A PR number in the body is no missing issue.
  openPr(s, "Part of #900");
  fine(check(s, ["--strict"]));

  s.world.pulls[0].body = "Closes #214";
  fails(check(s, ["--strict"]), /#214/);
  const loose = check(s);
  fine(loose);
  assert.match(loose.err, /#214/);
});

test("a topic line with this repo is a topic of this repo", () => {
  const s = sandbox({ [STUB_FILE]: STUB_TEXT });
  topicIssue(s, 214, "Acme/Widgets:connect-mac");
  topicIssue(s, 7, "acme/widgets:server", done);
  commit(s, { "code.js": "1\n" });
  openPr(s, "Closes #214");

  fails(check(s), new RegExp(DECISIONS), /server\.stub\.js/);
});

test("a renamed concession is told how to be renamed", () => {
  const s = sandbox({ [CONCESSION]: concession("tema connect-mac") });
  commit(s, {
    [DECISIONS]: decisions(),
    [CONCESSION]: null,
    "docs/topics/concessions/tiny.md": concession("fecha 2999-01-01 — why"),
  });
  openPr(s, "Closes #214");

  fails(check(s), /renam.*old name.*paid/);
});

test("an incomplete list of PRs is GitHub not answering", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  for (let n = 1000; n < 2001; n += 1) {
    s.pull({ number: n, branch: `other-${n}`, sha: "x" });
  }

  fails(check(s, ["--strict"]), /incomplete list of PRs/);
});

const inCi = ["--committed", "--strict", "--pull-request", "900"];

const baseIsItself = {
  ".agents/flow.json": JSON.stringify({ baseBranch: BRANCH }),
};

// Puts HEAD in origin as the branch `name`, without a ref of it in the checkout.
function pushAs(s, name) {
  s.git(s.main, "push", "-q", "origin", `HEAD:refs/heads/${name}`);
  s.git(s.main, "update-ref", "-d", `refs/remotes/origin/${name}`);
}

test("with a PR, a branch that is its own base does not turn its check off", () => {
  const s = sandbox();
  commit(s, { ...baseIsItself, "code.js": "1\n" });
  pushAs(s, BRANCH);
  openPr(s, "Part of #214");

  fails(check(s, inCi), new RegExp(DECISIONS));
  fails(check(s, ["--pull-request", "900"]), new RegExp(DECISIONS));
  assert.equal(
    s.ghCalls().filter((call) => call.path.endsWith("/pulls/900")).length,
    1,
    "one read of the PR per run",
  );
});

test("with a PR, nor deleting docs/topics with itself as the base", () => {
  const s = sandbox({ [STUB_FILE]: STUB_TEXT });
  s.git(s.main, "rm", "-rq", "docs/topics");
  commit(s, baseIsItself);
  pushAs(s, BRANCH);
  openPr(s, "");

  fails(check(s, inCi), /^src\/server\.stub\.js: /m);
});

test("a PR into another branch is compared with it", () => {
  const s = sandbox();
  // What `release` already has is not the branch's doing: a skipped test and a dependency.
  commit(s, {
    "a.test.js": `test.${"skip"}("x", () => {});\n`,
    "package.json": JSON.stringify({ dependencies: { "left-pad": "1" } }),
  });
  pushAs(s, "release");
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Part of #214", { base: "release" });

  fails(check(s, ["--committed", "--strict"]), /left-pad/, /a\.test\.js/);
  fine(check(s, inCi));

  commit(s, {
    "package.json": JSON.stringify({
      dependencies: { "left-pad": "1", "right-pad": "1" },
    }),
  });
  const r = check(s, inCi);
  fails(r, /right-pad/);
  assert.doesNotMatch(r.err, /left-pad|a\.test\.js/);
});

test("an unreadable PR: --strict fails; without it, the configured base", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  const args = ["--committed", "--pull-request", "900"];

  const loose = check(s, args, down);
  // The rest is still checked against `main`.
  fine(loose);
  assert.match(loose.err, /GitHub/);
  assert.match(loose.err, /compared with origin\/main/);
  fails(check(s, inCi, down), /compared with origin\/main/);

  // Not even with nothing to check against that base.
  s.git(s.main, "rm", "-rq", "docs/topics");
  commit(s, baseIsItself);
  pushAs(s, BRANCH);
  fails(check(s, inCi, down), /GitHub/);
});

test("a base of the PR that origin does not have is said", () => {
  const s = sandbox();
  s.git(s.main, "rm", "-rq", "docs/topics");
  commit(s, {});
  openPr(s, "", { base: "gone" });

  fails(check(s, inCi), /fetch origin\/gone/);
  const loose = check(s, ["--committed", "--pull-request", "900"]);
  fine(loose);
  assert.match(loose.err, /fetch origin\/gone/);
});

test("a base of the PR that is not in the clone is fetched", () => {
  const s = sandbox({ [STUB_FILE]: STUB_TEXT });
  s.git(s.main, "push", "-q", "origin", "main:refs/heads/release");
  s.git(s.main, "update-ref", "-d", "refs/remotes/origin/release");
  s.git(s.main, "rm", "-rq", "docs/topics");
  commit(s, baseIsItself);
  pushAs(s, BRANCH);
  openPr(s, "", { base: "release" });

  fails(check(s, inCi), /^src\/server\.stub\.js: /m);
});

test("a base with odd characters reaches git as one argument", () => {
  const s = sandbox();
  const base = "--upload-pack=$(touch${IFS}pwned);'&";
  commit(s, { "code.js": "1\n" });
  pushAs(s, base);
  openPr(s, "Part of #214", { base });

  // It is the base: nothing is new against it.
  fine(check(s, inCi));
  assert.equal(existsSync(join(s.main, "pwned")), false);
});

// A branch naming another repo, where PR 900 has that branch as its own base.
function foreignRepo() {
  const s = sandbox();
  const config = JSON.stringify({ repo: "acme/other" });
  commit(s, { ".agents/flow.json": config, "code.js": "1\n" });
  pushAs(s, BRANCH);
  openPr(s, "Part of #214");
  s.world.elsewhere = {
    "repos/acme/other/pulls/900": {
      head: { ref: BRANCH, sha: "" },
      base: { ref: BRANCH },
    },
  };
  return s;
}

test("without -R, the repo a branch names answers for the PR and it passes", () => {
  fine(check(foreignRepo(), inCi));
});

test("with -R, the PR of this repo answers, whatever repo the branch names", () => {
  const r = check(foreignRepo(), [...inCi, "-R", "acme/widgets"]);

  fails(r, new RegExp(DECISIONS));
});

// The options of a run where gh answers `body` for PR 900, and 404 for the rest.
function answering(s, body) {
  const routes = join(s.tmp, "pr.json");
  const route = { "GET repos/acme/widgets/pulls/900": { body } };
  writeFileSync(routes, JSON.stringify(route));
  return { env: { FAKE_GH_WORLD: "", FAKE_GH_ROUTES: routes } };
}

test("a PR that GitHub answers with null is GitHub not answering", () => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });

  const loose = check(s, ["--pull-request", "900"], answering(s, null));
  fine(loose);
  assert.match(loose.err, /GitHub did not answer.*#900/);
  assert.match(loose.err, /compared with origin\/main/);
  fails(check(s, inCi, answering(s, null)), /GitHub did not answer.*#900/);
});

test("a base of the PR that is no ref fails with --strict", () => {
  const s = sandbox();
  commit(s, { [DECISIONS]: decisions() });
  openPr(s, "Part of #214", { base: "x..y" });

  fails(check(s, inCi), /fetch origin\/x\.\.y/);
});

test("a PR that does not exist may be one the token cannot see", () => {
  const s = sandbox();

  fails(check(s, ["--pull-request", "999"]), /#999 does not exist.*token/);
});

test("without gh in PATH, the PR says so as the rest of the CLI", (context) => {
  const s = sandbox();
  commit(s, { "code.js": "1\n" });
  const bin = mkdtempSync(join(tmpdir(), "issue-flow-no-gh-"));
  context.after(() => rmSync(bin, { recursive: true, force: true }));
  const git = execFileSync("sh", ["-c", "command -v git"], {
    encoding: "utf8",
  });
  symlinkSync(git.trim(), join(bin, "git"));

  const r = check(s, inCi, { env: { PATH: bin } });

  fails(r, /#900: gh not found in PATH/);
  assert.doesNotMatch(r.err, /ENOENT|spawn/);
});

// A topic of another repo is written in a file of this one, which names that repo.
const foreign = (id, repo) =>
  topic(id).replace("- Hecho cuando", `- Repo: ${repo}\n- Hecho cuando`);
const reposAsked = (s) =>
  s
    .ghCalls()
    .map(({ path }) => path)
    .filter((path) => /^repos\/[^/]+\/[^/]+$/.test(path));

function crossing(main, work, base = {}) {
  const s = sandbox(base);
  s.git(s.main, "checkout", "-q", "-b", "docs/topics-x");
  s.world.visibility = main;
  s.world.repos =
    work === undefined ? {} : { "acme/api": { visibility: work } };
  return s;
}

test("a topic that would publish the name of a less visible repo fails", () => {
  for (const [main, work, bad] of [
    ["public", "private", true],
    ["public", "internal", true],
    ["internal", "private", true],
    ["public", "public", false],
    ["internal", "public", false],
    ["private", "public", false],
    ["private", "private", false],
  ]) {
    const s = crossing(main, work);
    write(s.main, at("push"), foreign("push", "acme/api"));
    const name = `${main} → ${work}`;

    const r = check(s, ["--strict"]);

    assert.equal(r.status, bad ? 1 : 0, `${name}: ${r.all}`);
    if (!bad) continue;
    assert.match(
      r.err,
      /^docs\/topics\/push\.md: .*acme\/api.*[Pp]lan.*group of acme\/api/m,
      name,
    );
    fine(check(s, ["--strict", "--committed"]));
    commit(s, { [at("push")]: foreign("push", "acme/api") });
    fails(check(s, ["--strict", "--committed"]), /docs\/topics\/push\.md: /);
    fails(check(s, ["--committed"]), /docs\/topics\/push\.md: /);
  }
});

test("a repo the token does not see is warned about and does not fail", () => {
  const s = crossing("public", undefined);
  commit(s, { [at("push")]: foreign("push", "acme/api") });

  const r = check(s, ["--strict", "--committed"]);

  fine(r);
  assert.match(r.err, /acme\/api.*docs\/topics\/push\.md/);
});

test("without the visibility of the main repo --strict fails", () => {
  const s = crossing(null, "private");
  commit(s, { [at("push")]: foreign("push", "acme/api") });

  fine(check(s));
  fails(check(s, ["--strict"]), /acme\/widgets/);
});

test("only the topics the branch changes ask who sees their repo", () => {
  const s = crossing("public", "private", {
    [at("push")]: foreign("push", "acme/api"),
    [at("near")]: foreign("near", "ACME/Widgets"),
  });
  commit(s, {
    [at("near")]: `${foreign("near", "ACME/Widgets")}\nMore.\n`,
    [at("server")]: `${topic("server")}\nMore.\n`,
  });

  fine(check(s, ["--strict"]));
  assert.deepEqual(reposAsked(s), []);

  commit(s, { [at("push")]: `${foreign("push", "acme/api")}\nMore.\n` });
  fails(check(s, ["--strict"]), /push\.md: .*acme\/api/);
  commit(s, { [at("push")]: null });
  fine(check(s, ["--strict"]));
  assert.deepEqual(reposAsked(s), []);
});
