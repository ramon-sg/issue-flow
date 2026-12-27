// Tests of `issue-flow topics list`, `creatable` and `concessions`, with a bare origin that
// holds the topics in main and the issues and PRs of the fake GitHub.
import { execFileSync, spawn } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rawIssue, startSandbox } from "./start-helpers.mjs";

const SLOW = { timeout: 60_000 };
const MARK = "CONCES" + "SION";
const STUB = "ST" + "UB";

const GROUP = `# Agents

- Objetivo: they run alone
- Fuera: the cloud
- Orden: the server first

## Ante la duda

- Priorizar: the easiest to undo
- Fuentes: the issue, the code
- No se concede: permissions
- Parar y preguntar: if it costs money
`;

const topic = (id, { waitsFor = "nada", repo = null } = {}) => `# Topic ${id}

- En simple: it does ${id}
- Fase: Server
- Espera a: ${waitsFor}
- Inventa: nada
- Hecho cuando: it can be seen
${repo === null ? "" : `- Repo: ${repo}\n`}
Description.
`;

const concession = (title, revisit, { topicId = "list" } = {}) => `---
topic: ${topicId}
issue: 5
pr: 6
status: open
code: none
---

# ${title}

- Hoy: little
- Completo: all
- Mientras tanto: it costs the user a click
- Se retoma: ${revisit}
`;

function write(s, path, text) {
  mkdirSync(dirname(join(s.main, path)), { recursive: true });
  writeFileSync(join(s.main, path), text);
}

function publish(s, files) {
  for (const [path, text] of Object.entries(files)) write(s, path, text);
  s.git(s.main, "add", "--all", ...Object.keys(files));
  s.git(s.main, "commit", "-q", "-m", "topics");
  s.git(s.main, "push", "-q", "origin", "main");
}

const at = (name) => `docs/topics/${name}.md`;

// Loose topics `detail` (waits for `list`) and `list`, and a group with `agent`.
function sandbox(extra = {}) {
  const s = startSandbox();
  s.world.issues = {};
  publish(s, {
    [at("list")]: topic("list"),
    [at("detail")]: topic("detail", { waitsFor: "list" }),
    [at("agents/README")]: GROUP,
    [at("agents/agent")]: topic("agent").replace("- Fase: Server\n", ""),
    ...extra,
  });
  return s;
}

function topicIssue(s, number, id, extra = {}) {
  s.issue(number, {
    labels: [{ name: "topic" }],
    body: id === null ? "No line." : `Text.\n\nTema: \`${id}\``,
    ...extra,
  });
}

const done = { state: "closed", state_reason: "completed" };

const topics = (s, args, options) => s.cli(["topics", ...args], options);

const data = (s, args = [], options) =>
  JSON.parse(topics(s, ["list", ...args, "--json"], options).out);

const block = (text, id) =>
  text.split("\n\n").find((part) => part.startsWith(`${id} · `)) ?? "";

test("the list comes from origin/main, not from the disk", () => {
  const s = sandbox();
  write(s, at("draft"), topic("draft"));

  const r = topics(s, ["list"]);

  assert.equal(r.status, 0, r.all);
  assert.match(r.out, /^list · Topic list$/m);
  assert.doesNotMatch(r.out, /draft/);
});

test("it fetches, so a topic pushed from elsewhere is there", () => {
  const s = sandbox();
  s.pushBranch("other");
  publish(s, { [at("new-one")]: topic("new-one") });
  s.git(s.main, "update-ref", "refs/remotes/origin/main", "HEAD~1");

  assert.match(topics(s, ["list"]).out, /new-one/);
});

test("shows the state of each topic and counts the free and done ones", () => {
  const s = sandbox({
    [at("closed")]: topic("closed"),
    [at("taken")]: topic("taken"),
  });
  topicIssue(s, 12, "taken");
  topicIssue(s, 11, "closed", done);
  s.pull({
    number: 20,
    branch: "feat/12-taken",
    sha: "abc",
    body: "<!-- issue-flow:ready sha=abc -->\n\nCloses #12",
  });

  const r = topics(s, ["list"]);

  assert.equal(r.status, 0, r.all);
  assert.match(block(r.out, "list"), /free · Server\n {2}it does list/);
  assert.match(block(r.out, "detail"), /blocked[\s\S]*Waits for: list/);
  assert.match(
    block(r.out, "taken"),
    /in progress[\s\S]*Issue #12 · PR #20 \(/,
  );
  assert.match(block(r.out, "closed"), /done[\s\S]*Issue #11/);
  assert.match(r.out, /== agents · Agents ==/);
  assert.match(r.out.trimEnd(), /5 in all: 2 free, 1 done\.$/);
});

test("a group alone; an unknown one or a topic exit 1", () => {
  const s = sandbox();

  const r = topics(s, ["list", "agents"]);
  assert.equal(r.status, 0, r.all);
  assert.match(r.out, /agent · Topic agent/);
  assert.doesNotMatch(r.out, /list · /);
  assert.match(r.out, /1 in all/);

  const nope = topics(s, ["list", "nope"]);
  assert.equal(nope.status, 1);
  assert.match(nope.err, /nope/);
  assert.match(topics(s, ["list", "list"]).err, /is a topic/);
  assert.equal(topics(s, ["list", "nope", "--json"]).status, 1);
  assert.deepEqual(
    data(s, ["agents"]).topics.map(({ id }) => id),
    ["agent"],
  );
});

test("--json has every key, is the same in es and en and exits 0 with problems", () => {
  const s = sandbox({ [at("broken")]: "# Broken\n" });
  topicIssue(s, 12, "list", {
    labels: [{ name: "topic" }, { name: "autopilot" }],
  });
  topicIssue(s, 13, null);

  const en = topics(s, ["list", "--json"]);
  const es = topics(s, ["list", "--json"], { env: { ISSUE_FLOW_LANG: "es" } });

  assert.equal(en.status, 0, en.all);
  assert.equal(es.out, en.out);
  const json = JSON.parse(en.out);
  assert.deepEqual(Object.keys(json), [
    "dataVersion",
    "repo",
    "base",
    "groups",
    "topics",
    "concessions",
    "pendingStubs",
    "problems",
    "warnings",
  ]);
  assert.equal(json.dataVersion, 1);
  assert.equal(json.repo, "acme/widgets");
  assert.equal(json.base, "main");
  assert.deepEqual(
    json.groups.map(({ id }) => id),
    ["agents"],
  );
  const list = json.topics.find(({ id }) => id === "list");
  assert.equal(list.state, "with-issue");
  assert.deepEqual(list.issue, {
    number: 12,
    url: "https://github.com/acme/widgets/issues/12",
    labels: ["topic", "autopilot"],
  });
  assert.deepEqual(list.prs, []);
  assert.deepEqual(list.waitingFor, []);
  assert.deepEqual(list.unblocks, ["detail"]);
  const detail = json.topics.find(({ id }) => id === "detail");
  assert.equal(detail.issue, null);
  assert.deepEqual(detail.waitingFor, ["list"]);
  assert.equal(json.problems[0].place, at("broken"));
  assert.equal(json.warnings.length, 1);
  assert.match(json.warnings[0], /#13/);
});

test("problems go to stderr and the text list exits 1", () => {
  const s = sandbox({ [at("broken")]: "# Broken\n" });

  const r = topics(s, ["list"]);

  assert.equal(r.status, 1);
  assert.match(r.err, /docs\/topics\/broken\.md: /);
});

test("a path with accents is read and reported", () => {
  const s = sandbox({ [at("agents/Conexión")]: topic("x") });

  const found = data(s).problems.filter(
    ({ place }) => place === at("agents/Conexión"),
  );

  assert.match(found[0].text, /slug/);
});

test("warns about an issue without topic and a topic with two open issues", () => {
  const s = sandbox();
  topicIssue(s, 12, "list");
  topicIssue(s, 13, "list");
  topicIssue(s, 14, null);
  topicIssue(s, 15, "ghost");
  topicIssue(s, 16, "acme/other:thing");
  topicIssue(s, 17, "removed", done);

  const r = topics(s, ["list"]);

  assert.equal(r.status, 0, r.all);
  assert.match(r.err, /list.*#13, #12/);
  assert.match(r.err, /#14/);
  assert.match(r.err, /#15/);
  assert.doesNotMatch(r.err, /#1[67]/);
});

test("warns that a topic of another repo cannot be seen from here", () => {
  const s = sandbox({
    [at("far")]: topic("far", { repo: "acme/other" }),
    [at("near")]: topic("near", { repo: "ACME/widgets" }),
  });

  const r = topics(s, ["list"]);

  assert.match(r.err, /far/);
  assert.doesNotMatch(r.err, /near/);
  assert.match(block(r.out, "far"), /\n {2}of acme\/other · Server\n/);
  assert.match(block(r.out, "near"), /free · Server · ACME\/widgets/);
  // `list`, `agent` and `near`; `far` cannot be seen from here.
  assert.match(r.out, /5 in all: 3 free, 0 done\./);
  const far = data(s).topics.find(({ id }) => id === "far");
  assert.equal(far.state, "free");
  assert.equal(far.repo, "acme/other");
});

test("says so when GitHub or the fetch fails, without showing states", () => {
  const s = sandbox();
  s.world.issuesFail = true;
  const github = topics(s, ["list"]);
  assert.equal(github.status, 1);
  assert.equal(github.out, "");
  assert.match(github.err, /could not list the issues/);

  s.world.issuesFail = false;
  s.world.pullsFail = true;
  assert.equal(topics(s, ["list", "--json"]).out, "");

  s.world.pullsFail = false;
  s.git(s.main, "config", "--unset-all", `url.${s.origin}.insteadOf`);
  s.git(s.main, "remote", "set-url", "origin", join(s.tmp, "gone.git"));
  const fetch = topics(s, ["list", "-R", "acme/widgets"]);
  assert.equal(fetch.status, 1);
  assert.equal(fetch.out, "");
  assert.match(fetch.err, /origin/);
});

test("a list cut short by GitHub is a warning", () => {
  const s = sandbox();
  for (let number = 100; number <= 200; number += 1) {
    s.world.issues[number] = rawIssue(number, {
      labels: [{ name: "topic" }],
      body: "Tema: `list`",
      ...done,
    });
  }
  s.world.issuesPageFails = true;

  const list = topics(s, ["list"]);
  assert.equal(list.status, 0, list.all);
  assert.match(list.err, /incomplete/);
  assert.match(data(s).warnings.join(), /incomplete/);

  // `agent` is free in what was read, but its issue could be on the failed page.
  const r = topics(s, ["creatable", "agent"]);
  assert.equal(r.status, 1, r.all);
  assert.equal(r.out, "");
  assert.match(r.err, /did not give every issue.*try again/);
});

test("without docs/topics it exits 0 and names /topics new", () => {
  const s = startSandbox();
  s.world.issues = {};

  const r = topics(s, ["list"]);

  assert.equal(r.status, 0, r.all);
  assert.match(r.out, /\/topics new/);
  assert.deepEqual(data(s).topics, []);
  const concessions = topics(s, ["concessions"]);
  assert.equal(concessions.status, 0, concessions.all);
});

test("creatable accepts a free topic, even with another one badly written", () => {
  const s = sandbox({ [at("broken")]: "# Broken\n" });

  const r = topics(s, ["creatable", "list"]);

  assert.equal(r.status, 0, r.all);
  assert.match(r.out, /«list»/);
});

test("creatable says why not", () => {
  const s = sandbox({
    [at("broken")]: "# Broken\n",
    [at("far")]: topic("far", { repo: "acme/other" }),
    [at("bad-group/inside")]: topic("inside").replace("- Fase: Server\n", ""),
    [at("open-one")]: topic("open-one"),
    [at("finished")]: topic("finished"),
    [at("dropped")]: topic("dropped"),
  });
  topicIssue(s, 12, "open-one");
  topicIssue(s, 13, "finished", done);
  topicIssue(s, 14, "dropped", {
    state: "closed",
    state_reason: "not_planned",
  });

  for (const [id, reason] of [
    ["detail", /waits for: list/],
    ["open-one", /already has an issue: #12/],
    ["finished", /already done in issue #13/],
    ["dropped", /discarded in issue #14/],
    ["agents", /is a group.*topics list agents/],
    ["ghost", /does not exist/],
    ["broken", /docs\/topics\/broken\.md: /],
    ["inside", /docs\/topics\/bad-group: /],
    ["far", /acme\/other.*groups of several repos/],
  ]) {
    const r = topics(s, ["creatable", id]);
    assert.equal(r.status, 1, `${id}: ${r.all}`);
    assert.equal(r.out, "", id);
    assert.match(r.err, reason, id);
  }
});

test("concessions --due shows only the due ones", () => {
  const s = sandbox({
    [at("concessions/late")]: concession("Late", "fecha 2020-01-01"),
    [at("concessions/early")]: concession("Early", "fecha 2999-01-01"),
    [at("concessions/after")]: concession("After", "tema detail"),
  });

  const all = topics(s, ["concessions"]);
  assert.equal(all.status, 0, all.all);
  assert.match(all.out, /late · Late[\s\S]*early · Early/);

  const due = topics(s, ["concessions", "--due"]);
  assert.match(due.out, /late · Late/);
  assert.doesNotMatch(due.out, /early|after/);
  assert.match(topics(s, ["list"]).out, /late · Late/);

  const json = JSON.parse(topics(s, ["concessions", "--json"]).out);
  assert.equal(json.dataVersion, 1);
  assert.deepEqual(
    json.concessions.map(({ slug, due: isDue }) => [slug, isDue]),
    [
      ["late", true],
      ["after", false],
      ["early", false],
    ],
  );

  topicIssue(s, 12, "detail", done);
  assert.match(topics(s, ["concessions", "--due"]).out, /after · After/);
});

test("a concession badly written exits 1, and 0 with --json", () => {
  const s = sandbox({
    [at("concessions/bad")]: concession("Bad", "later"),
  });

  const r = topics(s, ["concessions"]);

  assert.equal(r.status, 1);
  assert.match(r.err, /concessions\/bad\.md: /);
  assert.equal(topics(s, ["concessions", "--json"]).status, 0);
});

test("stubs of two done topics are pending", () => {
  const s = sandbox({
    "src/api.stub.js": `// ${STUB}(list, detail)\n`,
  });
  assert.deepEqual(data(s).pendingStubs, []);
  topicIssue(s, 11, "list", done);
  topicIssue(s, 12, "detail", done);

  assert.deepEqual(data(s).pendingStubs, [
    { path: "src/api.stub.js", consumer: "list", provider: "detail" },
  ]);
  assert.match(topics(s, ["list"]).out, /src\/api\.stub\.js/);
});

test("a group shows and counts the problems of stubs that name its topics", () => {
  const s = sandbox({
    "src/a.stub.js": `// ${STUB}(agent, ghost)\n`,
    "src/b.stub.js": `// ${STUB}(agent)\n`,
    "src/c.stub.js": `// ${STUB}(list, ghost)\n`,
  });

  const r = topics(s, ["list", "agents"]);

  assert.equal(r.status, 1, r.all);
  assert.match(r.err, /src\/a\.stub\.js: /);
  assert.match(r.err, /src\/b\.stub\.js: /);
  assert.doesNotMatch(r.err, /c\.stub/);
});

test("reads the files of a ref or of the disk, and finds the marks", async () => {
  const { readTopicFiles, GitReadError } =
    await import("../dist/topics/files.js");
  const { messages } = await import("../dist/messages/index.js");
  const t = messages("en");
  const s = sandbox({
    [at("decisions/list")]: "text\n",
    [at("concessions/late")]: concession("Late", "tema list"),
    "src/año.js": `a\n// ${MARK}(late): x, ${MARK}(other)\n// My${MARK}(no)\n`,
    "notes.md": `${MARK}(in-docs)\n`,
    "notes.MD": `${MARK}(in-docs)\n`,
    "web/deep/api.stub.ts": "x\n",
  });
  write(s, "src/new.js", `// ${MARK}(unclosed\n`);
  write(s, at("draft"), topic("draft"));
  rmSync(join(s.main, at("list")));

  s.git(s.main, "config", "submodule.recurse", "true");

  const ref = readTopicFiles(s.main, "origin/main", t);
  const disk = readTopicFiles(s.main, null, t);

  assert.equal(ref.topics.get(at("list")), topic("list"));
  assert.ok(!ref.topics.has(at("draft")));
  assert.deepEqual([...ref.decisions.keys()], [at("decisions/list")]);
  assert.deepEqual([...ref.concessions.keys()], [at("concessions/late")]);
  assert.deepEqual([...ref.stubs.keys()], ["web/deep/api.stub.ts"]);
  assert.deepEqual(ref.marks, [
    { path: "src/año.js", line: 2, slug: "late" },
    { path: "src/año.js", line: 2, slug: "other" },
  ]);
  assert.ok(disk.topics.has(at("draft")));
  assert.ok(!disk.topics.has(at("list")));
  assert.equal(disk.marks.length, 3);
  assert.notEqual(
    disk.marks.find((m) => m.path === "src/new.js").slug,
    "unclosed",
  );
  assert.throws(() => readTopicFiles(s.main, "origin/nope", t), GitReadError);
});

test("bad usage exits 2", () => {
  const s = sandbox();

  for (const args of [
    [],
    ["nope"],
    ["list", "a", "b"],
    ["creatable"],
    ["creatable", "a", "b"],
    ["concessions", "a"],
    ["list", "--due"],
    ["creatable", "list", "--json"],
    ["start"],
    ["start", "a", "b"],
  ]) {
    assert.equal(topics(s, args).status, 2, args.join(" "));
  }
  assert.match(topics(s, ["nope", "--json"]).err, /topics expects/);
});

test("a topic line that names this repo, in any case, is a topic of this repo", () => {
  const s = sandbox();
  topicIssue(s, 12, "Acme/Widgets:list");

  const r = topics(s, ["list"]);
  const can = topics(s, ["creatable", "list"]);
  const list = data(s).topics.find(({ id }) => id === "list");

  assert.equal(r.status, 0, r.all);
  assert.match(block(r.out, "list"), /with issue[\s\S]*Issue #12/);
  assert.doesNotMatch(r.err, /#12/);
  assert.equal(list.issue.number, 12);
  assert.equal(can.status, 1, can.all);
  assert.match(can.err, /#12/);
});

test("a topic line of this repo with an unknown id is warned as orphan", () => {
  const s = sandbox();
  topicIssue(s, 14, "acme/widgets:ghost");

  assert.match(topics(s, ["list"]).err, /#14/);
});

test("with the skill installed, badly written files end by naming its format guide", () => {
  const s = sandbox({
    [at("broken")]: "# Broken\n",
    "docs/topics/concessions/bad.md": concession("Bad", "después"),
  });
  const guide = /\.agents\/skills\/topics\/format\.md\n$/;
  const commands = [["list"], ["creatable", "broken"], ["concessions"]];

  for (const args of commands) {
    const r = topics(s, args);
    assert.equal(r.status, 1, r.all);
    assert.doesNotMatch(r.err, /format\.md/);
  }

  write(s, ".agents/skills/topics/format.md", "# Format\n");
  for (const args of commands) assert.match(topics(s, args).err, guide);

  // A refusal that is not about the format does not name it.
  const unknown = topics(s, ["creatable", "nope"]);
  assert.equal(unknown.status, 1);
  assert.doesNotMatch(unknown.err, /format\.md/);
  assert.doesNotMatch(topics(s, ["list", "--json"]).err, /format\.md/);
});

const HERE = dirname(fileURLToPath(import.meta.url));

// Holds the lock of every ref git writes in the main checkout for a while, so the fetches
// of processes started together meet it.
function slowRefs(s) {
  const hook = join(s.main, ".git", "hooks", "reference-transaction");
  writeFileSync(
    hook,
    '#!/bin/sh\n[ "$1" = prepared ] && /bin/sleep 0.5\nexit 0\n',
    { mode: 0o755 },
  );
}

// Moves main in origin, leaving this checkout's origin/main where it was.
function moveOrigin(s) {
  const before = s.git(s.main, "rev-parse", "origin/main");
  s.git(s.main, "commit", "-q", "--allow-empty", "-m", "moved");
  s.git(s.main, "push", "-q", "origin", "main");
  s.git(s.main, "update-ref", "refs/remotes/origin/main", before);
}

function together(s, runs) {
  // Once: each call writes the world file, which a process already running may be reading.
  const env = s.environment();
  return Promise.all(
    runs.map(
      ({ args, input = "" }) =>
        new Promise((resolve, reject) => {
          const child = spawn(
            process.execPath,
            [join(HERE, "..", "dist", "cli.js"), ...args],
            { cwd: s.main, env },
          );
          let err = "";
          child.stdout.resume();
          child.stderr.setEncoding("utf8").on("data", (chunk) => {
            err += chunk;
          });
          child.on("error", reject);
          child.on("close", (status) => resolve({ status, err }));
          child.stdin.end(input);
        }),
    ),
  );
}

test(
  "several topic commands at once all fetch a base that moved",
  SLOW,
  async () => {
    const s = sandbox();
    moveOrigin(s);
    slowRefs(s);

    const results = await together(
      s,
      Array.from({ length: 6 }, () => ({ args: ["topics", "list"] })),
    );

    for (const r of results) assert.equal(r.status, 0, r.err);
  },
);

test(
  "several worktree hooks at once all fetch a base that moved",
  SLOW,
  async () => {
    const s = sandbox();
    moveOrigin(s);
    slowRefs(s);

    const results = await together(
      s,
      ["one", "two", "three"].map((name) => ({
        args: ["hook", "worktree-create"],
        input: JSON.stringify({ name, cwd: s.main }),
      })),
    );

    for (const r of results) {
      assert.equal(r.status, 0, r.err);
      assert.doesNotMatch(r.err, /could not fetch|no se pudo traer/i);
    }
  },
);

test("the fake GitHub does not cut a large answer", () => {
  const s = sandbox();
  s.world.issues[1] = rawIssue(1, { body: "x".repeat(2_000_000) });

  const out = execFileSync(
    process.execPath,
    [
      join(HERE, "fake-gh.mjs"),
      "api",
      "--method",
      "GET",
      "repos/acme/widgets/issues/1",
    ],
    { encoding: "utf8", env: s.environment(), maxBuffer: 8_000_000 },
  );

  assert.equal(JSON.parse(out).body.length, 2_000_000);
});
