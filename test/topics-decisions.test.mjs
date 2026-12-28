// Tests of `issue-flow topics decisions`: where the decisions of a topic are read, over REST,
// and how its file becomes data. Also what `topics list --json` says of each PR for it.
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rawIssue, startSandbox } from "./start-helpers.mjs";

const at = (name) => `docs/topics/${name}.md`;
const FILE = at("decisions/list");

const topic = (id, repo = null) => `# Topic ${id}

- En simple: it does ${id}
- Fase: Server
- Espera a: nada
- Inventa: nada
- Hecho cuando: it can be seen
${repo === null ? "" : `- Repo: ${repo}\n`}
Description.
`;

const decisions = (first) => `---
topic: list
issue: 12
prs: [20]
---

# Topic list

## Decisiones

### 1. ${first}

- Fuente: grupo — «No se concede»: nobody sees a list
  without an invitation
- Decidió: agente
- Riesgo: permisos
- Se descartó: a fixed link

The link is checked on the server.

A second paragraph.

### 2. It expires in 7 days

- Fuente: propia — nothing said it
- Decidió: agente

## Cambios

Ninguno.
`;

const parsed = (first) => [
  {
    title: first,
    risk: "permisos",
    decidedBy: "agente",
    source: "grupo — «No se concede»: nobody sees a list without an invitation",
    discarded: "a fixed link",
    text: "The link is checked on the server.\n\nA second paragraph.",
  },
  {
    title: "It expires in 7 days",
    risk: null,
    decidedBy: "agente",
    source: "propia — nothing said it",
    discarded: null,
    text: "",
  },
];

function write(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

// A branch of origin, from main, with these files.
function push(s, branch, files) {
  s.git(s.main, "checkout", "-q", "-B", branch, "main");
  write(s.main, files);
  s.git(s.main, "add", "--all", ...Object.keys(files));
  s.git(s.main, "commit", "-q", "-m", "work");
  s.git(s.main, "push", "-q", "-f", "origin", branch);
  s.git(s.main, "checkout", "-q", "main");
}

// Topic `list` in main, with issue #12.
function sandbox({ repo = null, files = {} } = {}) {
  const s = startSandbox();
  s.world.issues = {};
  push(s, "main", { [at("list")]: topic("list", repo), ...files });
  s.issue(12, { labels: [{ name: "topic" }], body: "Tema: `list`" });
  return s;
}

const pr = (s, number, branch, extra = {}) =>
  s.pull({ number, branch, body: "Closes #12", ...extra });

const run = (s, args = ["list", "--json"], options) =>
  s.cli(["topics", "decisions", ...args], options);

// A checkout of acme/api in this computer, with this flow.json.
function register(s, flow) {
  const checkout = join(s.tmp, "api");
  execFileSync("git", ["init", "-q", checkout]);
  const url = "https://github.com/acme/api.git";
  execFileSync("git", ["-C", checkout, "remote", "add", "origin", url]);
  write(checkout, { ".agents/flow.json": flow });
  write(s.tmp, {
    ".config/agent-kitchen/board.json": JSON.stringify({
      repos: { "acme/api": { path: checkout } },
    }),
  });
}

function data(s) {
  const r = run(s);
  assert.equal(r.status, 0, r.all);
  return JSON.parse(r.out);
}

test("list --json says the branch and the dates of each PR", () => {
  const s = sandbox();
  pr(s, 20, "feat/12-list", { updatedAt: "2026-11-02T10:00:00Z" });
  pr(s, 19, "feat/12-first", {
    state: "merged",
    updatedAt: "2026-11-01T10:00:00Z",
    mergedAt: "2026-11-01T09:00:00Z",
  });

  const r = s.cli(["topics", "list", "--json"]);

  assert.equal(r.status, 0, r.all);
  const json = JSON.parse(r.out);
  assert.equal(json.dataVersion, 3);
  assert.deepEqual(
    json.topics[0].prs.map(({ number, branch, updatedAt, mergedAt }) => ({
      number,
      branch,
      updatedAt,
      mergedAt,
    })),
    [
      {
        number: 20,
        branch: "feat/12-list",
        updatedAt: "2026-11-02T10:00:00Z",
        mergedAt: null,
      },
      {
        number: 19,
        branch: "feat/12-first",
        updatedAt: "2026-11-01T10:00:00Z",
        mergedAt: "2026-11-01T09:00:00Z",
      },
    ],
  );
});

test("reads the decisions of the branch of the open PR", () => {
  const s = sandbox({ files: { [FILE]: decisions("Old one") } });
  push(s, "feat/12-list", { [FILE]: decisions("The link works once") });
  pr(s, 20, "feat/12-list");

  assert.deepEqual(data(s), {
    dataVersion: 3,
    topic: "list",
    source: "branch",
    decisions: parsed("The link works once"),
  });
  assert.deepEqual(s.writes(), []);
});

test("with several open PRs it takes the one updated last", () => {
  const s = sandbox();
  push(s, "feat/12-old", { [FILE]: decisions("Newer number") });
  push(s, "feat/12-new", { [FILE]: decisions("Updated last") });
  pr(s, 21, "feat/12-old", { updatedAt: "2026-11-01T00:00:00Z" });
  pr(s, 20, "feat/12-new", { updatedAt: "2026-11-05T00:00:00Z" });

  assert.equal(data(s).decisions[0].title, "Updated last");
});

test("without an open PR it reads the base branch", () => {
  const s = sandbox({ files: { [FILE]: decisions("Merged one") } });
  pr(s, 20, "feat/12-gone", { state: "merged" });

  const json = data(s);

  assert.equal(json.source, "base");
  assert.equal(json.decisions[0].title, "Merged one");
});

test("without the file there are no decisions", () => {
  const s = sandbox();

  assert.deepEqual(data(s), {
    dataVersion: 3,
    topic: "list",
    source: "base",
    decisions: [],
  });

  push(s, "feat/12-list", { "src/a.js": "a\n" });
  pr(s, 20, "feat/12-list");
  const json = data(s);
  assert.equal(json.source, "branch");
  assert.deepEqual(json.decisions, []);
});

test("a branch that cannot be read exits 1", () => {
  const s = sandbox();
  pr(s, 20, "feat/12-gone");

  const gone = run(s);
  assert.equal(gone.status, 1, gone.all);
  assert.equal(gone.out, "");
  assert.match(gone.err, /feat\/12-gone/);

  s.world.pulls = [];
  s.world.filesFail = true;
  const down = run(s);
  assert.equal(down.status, 1, down.all);
  assert.equal(down.out, "");
  assert.match(down.err, /could not read docs\/topics\/decisions\/list\.md/i);

  s.world.filesFail = false;
  s.world.pullsFail = true;
  const pulls = run(s);
  assert.equal(pulls.status, 1, pulls.all);
  assert.match(pulls.err, /could not list the PRs/i);
});

test("the text of the file comes without control characters", () => {
  const s = sandbox({
    files: {
      [FILE]: decisions("A\u001B[31mred\u009B title").replace(
        "server.",
        "server\u0007.\u007F",
      ),
    },
  });

  const [first] = data(s).decisions;

  assert.equal(first.title, "A[31mred title");
  assert.equal(
    first.text,
    "The link is checked on the server.\n\nA second paragraph.",
  );
});

test("a topic of another repo reads the branch of that repo", () => {
  const s = sandbox({
    repo: "acme/api",
    files: { [FILE]: decisions("Of the main repo") },
  });
  s.world.repos = {
    "acme/api": {
      issues: {
        7: rawIssue(7, {
          labels: [{ name: "topic" }],
          body: "Tema: `acme/widgets:list`",
        }),
      },
      pulls: [{ number: 8, branch: "feat/7-x", body: "Closes #7" }],
      files: { [FILE]: decisions("In its base") },
      refs: { "feat/7-x": { [FILE]: decisions("In its branch") } },
    },
  };

  const open = data(s);
  assert.equal(open.source, "branch");
  assert.equal(open.decisions[0].title, "In its branch");

  s.world.repos["acme/api"].pulls[0].state = "closed";
  const closed = data(s);
  assert.equal(closed.source, "base");
  assert.equal(closed.decisions[0].title, "In its base");
});

test("the base of another repo is the one its checkout here says", () => {
  const s = sandbox({ repo: "acme/api" });
  register(s, JSON.stringify({ baseBranch: "develop" }));
  s.world.repos = {
    "acme/api": {
      files: { [FILE]: decisions("In main") },
      refs: { develop: { [FILE]: decisions("In develop") } },
    },
  };

  assert.equal(data(s).decisions[0].title, "In develop");
});

test("an id badly written or without --json exits 2", () => {
  const s = sandbox();

  for (const args of [
    ["List", "--json"],
    ["../list", "--json"],
    ["--json"],
    ["list", "other", "--json"],
    ["list"],
  ]) {
    const r = run(s, args);
    assert.equal(r.status, 2, `${args.join(" ")}: ${r.all}`);
    assert.equal(r.out, "");
  }

  assert.deepEqual(s.ghCalls(), []);
});

test("a topic that does not exist exits 1", () => {
  const s = sandbox();

  const r = run(s, ["ghost", "--json"]);

  assert.equal(r.status, 1, r.all);
  assert.equal(r.out, "");
  assert.match(r.err, /ghost.*does not exist/);
});

test("a list of open PRs cut short exits 1: the one of the topic may be missing", () => {
  const s = sandbox({ files: { [FILE]: decisions("Merged one") } });
  for (let number = 100; number <= 200; number += 1)
    s.pull({ number, branch: `other/${number}` });
  s.world.pullsPageFails = true;

  const r = run(s);

  assert.equal(r.status, 1, r.all);
  assert.equal(r.out, "");
  assert.match(r.err, /did not give every PR of acme\/widgets/);
});

test("a PR list that is not there says so", () => {
  const s = sandbox();
  s.world.pullsGone = true;

  const r = run(s);

  assert.equal(r.status, 1, r.all);
  assert.match(r.err, /could not list the PRs of acme\/widgets: not found/i);
});

const withCode = (fields) => `## Decisiones

### 1. With code

${fields}
`;

test("a code block ends the fields and stays in the text", () => {
  const block = "```md\n- Riesgo: ninguno\n```";
  const s = sandbox({
    files: {
      [FILE]: withCode(`- Riesgo: permisos\n\n${block}\n\nAfter.`),
    },
  });

  const [first] = data(s).decisions;

  assert.equal(first.risk, "permisos");
  assert.equal(first.text, `${block}\n\nAfter.`);
});

test("code right after the fields is not lost", () => {
  const block = "~~~\nconst a = 1;\n~~~";
  const s = sandbox({
    files: { [FILE]: withCode(`- Decidió: agente\n${block}`) },
  });

  const [first] = data(s).decisions;

  assert.equal(first.decidedBy, "agente");
  assert.equal(first.text, block);
});

test("a fork PR with the name of a branch of the repo does not count", () => {
  const s = sandbox({ files: { [FILE]: decisions("In main") } });
  push(s, "feat/12-list", { [FILE]: decisions("In the branch") });
  pr(s, 21, "feat/12-list", { fork: true });

  const json = data(s);

  assert.equal(json.source, "base");
  assert.equal(json.decisions[0].title, "In main");
});

test("a tag named like the branch does not win", () => {
  const s = sandbox();
  push(s, "feat/12-list", { [FILE]: decisions("Of the tag") });
  s.git(s.main, "push", "-q", "origin", "feat/12-list:refs/tags/feat/12-list");
  push(s, "feat/12-list", { [FILE]: decisions("Of the branch") });
  pr(s, 20, "feat/12-list");

  assert.equal(data(s).decisions[0].title, "Of the branch");
});

test("control characters of a branch name are not printed", () => {
  const s = sandbox();
  const branch = "feat/12-a\u009Bb";
  push(s, branch, { [FILE]: decisions("Read with its raw name") });
  pr(s, 20, branch);

  assert.equal(data(s).decisions[0].title, "Read with its raw name");
  const list = JSON.parse(s.cli(["topics", "list", "--json"]).out);
  assert.equal(list.topics[0].prs[0].branch, "feat/12-ab");

  s.world.pulls[0].branch = "feat/12-no\u009B";
  const gone = run(s);
  assert.equal(gone.status, 1, gone.all);
  assert.match(gone.err, /feat\/12-no of/);
});

test("another repo whose default branch cannot be read exits 1", () => {
  const s = sandbox({ repo: "acme/api" });
  s.world.repos = { "acme/api": { noContents: true } };

  const r = run(s);

  assert.equal(r.status, 1, r.all);
  assert.equal(r.out, "");
  assert.match(r.err, /could not read the branch main of acme\/api/i);
});

test("an invalid flow.json in the other checkout exits 1 with why", () => {
  const s = sandbox({ repo: "acme/api" });
  register(s, "{ not json");
  s.world.repos = { "acme/api": { files: { [FILE]: decisions("In main") } } };

  const r = run(s);

  assert.equal(r.status, 1, r.all);
  assert.equal(r.out, "");
  assert.match(r.err, /flow\.json/);
});

test("a field after a code block is read, and the code stays in the text", () => {
  const block = "```md\n- Riesgo: ninguno\n\nmore\n```";
  const s = sandbox({
    files: {
      [FILE]: withCode(
        `- Fuente: propia — why\n- Decidió: agente\n${block}\n- Riesgo: permisos\n\nAfter.`,
      ),
    },
  });

  const [first] = data(s).decisions;

  assert.equal(first.risk, "permisos");
  assert.equal(first.decidedBy, "agente");
  assert.equal(first.text, `${block}\n\nAfter.`);
});

const pulls = (s) =>
  s
    .ghCalls()
    .map(({ path }) => path)
    .filter((path) => path.includes("/pulls?"));

test("with an open PR only the open ones are asked for", () => {
  const s = sandbox();
  push(s, "feat/12-list", { [FILE]: decisions("Open one") });
  for (let number = 100; number <= 200; number += 1)
    s.pull({ number, branch: `other/${number}`, state: "merged" });
  pr(s, 20, "feat/12-list");
  s.world.pullsPageFails = true;

  assert.equal(data(s).decisions[0].title, "Open one");
  assert.deepEqual(pulls(s), [
    "repos/acme/widgets/pulls?state=open&per_page=100&page=1",
  ]);
});

const merged = (s, number, base, mergedAt) =>
  pr(s, number, `feat/12-${number}`, { state: "merged", base, mergedAt });

test("without an open PR it reads where the last one was merged", () => {
  const s = sandbox({ files: { [FILE]: decisions("In main") } });
  push(s, "release", { [FILE]: decisions("In release") });
  push(s, "older", { [FILE]: decisions("In older") });
  merged(s, 21, "older", "2026-11-01T00:00:00Z");
  merged(s, 20, "release", "2026-11-09T00:00:00Z");

  const json = data(s);

  assert.equal(json.source, "base");
  assert.equal(json.decisions[0].title, "In release");
});

test("a merge branch that is gone leaves the base", () => {
  const s = sandbox({ files: { [FILE]: decisions("In main") } });
  merged(s, 20, "deleted", "2026-11-09T00:00:00Z");

  assert.equal(data(s).decisions[0].title, "In main");
});

test("a list of closed PRs cut short leaves the base and exits 0", () => {
  const s = sandbox({ files: { [FILE]: decisions("In main") } });
  push(s, "release", { [FILE]: decisions("In release") });
  for (let number = 100; number <= 200; number += 1)
    s.pull({ number, branch: `other/${number}`, state: "merged" });
  merged(s, 201, "release", "2026-11-09T00:00:00Z");
  s.world.pullsPageFails = true;

  assert.equal(data(s).decisions[0].title, "In main");
});

test("another repo: it reads where the last PR was merged", () => {
  const s = sandbox({ repo: "acme/api" });
  s.world.repos = {
    "acme/api": {
      issues: {
        7: rawIssue(7, {
          labels: [{ name: "topic" }],
          body: "Tema: `acme/widgets:list`",
        }),
      },
      pulls: [
        {
          number: 8,
          branch: "feat/7-x",
          body: "Closes #7",
          state: "merged",
          base: "release",
        },
      ],
      files: { [FILE]: decisions("In main") },
      refs: { release: { [FILE]: decisions("In release") } },
    },
  };

  assert.equal(data(s).decisions[0].title, "In release");
});
