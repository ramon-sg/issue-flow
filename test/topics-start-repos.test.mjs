// Tests of `issue-flow topics start` with a topic worked in another repo: a second bare
// origin and its checkout, noted in the board.json of the fake home, whose GitHub is a whole
// world of `world.repos`. The person is always in the main repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { rawIssue, startSandbox } from "./start-helpers.mjs";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const OWN_SKILL = new URL("../skills/topics/SKILL.md", import.meta.url);
const MAIN = "acme/widgets";
const WORK = "acme/server";
const GUARD = ".claude/repo-guard.auto-mode.json";
const SKILL = ".agents/skills/topics/SKILL.md";
const BRANCH = "feat/300-push-api";
const WT = ".claude/worktrees/feat+300-push-api";
const LOCK = "acme+widgets+push-api";
const SLOW = { timeout: 30_000 };

const topic = (id, { waitsFor = "nada", repo = null } = {}) => `# Topic ${id}

- En simple: it does ${id}
- Espera a: ${waitsFor}
- Inventa: nada
- Hecho cuando: it can be seen
${repo === null ? "" : `- Repo: ${repo}\n`}
Description of ${id}, with «accents».
`;

const GROUP = `# Phones

- Objetivo: phones hear about it
- Fuera: the watch
- Orden: the server first
- Fase: Server

## Ante la duda

- Priorizar: the easiest to undo
- Fuentes: the issue
- No se concede: permissions
- Parar y preguntar: if it costs money
`;

const TOPICS = {
  "docs/topics/phones/README.md": GROUP,
  "docs/topics/phones/push-api.md": topic("push-api", { repo: WORK }),
  "docs/topics/phones/push-screen.md": topic("push-screen", {
    waitsFor: "push-api",
  }),
  "docs/topics/phones/push-late.md": topic("push-late", {
    repo: WORK,
    waitsFor: "push-lib",
  }),
  "docs/topics/phones/push-lib.md": topic("push-lib", { repo: "acme/lib" }),
};

function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function board(s, repos) {
  write(
    s.tmp,
    ".config/agent-kitchen/board.json",
    JSON.stringify({
      repos: Object.fromEntries(
        Object.entries(repos).map(([repo, path]) => [repo, { path }]),
      ),
    }),
  );
}

function sandbox({ flow = {}, base = "main", folder = "server" } = {}) {
  const s = startSandbox();
  s.world.issues = {};
  for (const [path, text] of Object.entries(TOPICS)) write(s.main, path, text);
  s.git(s.main, "add", "--all", "docs");
  s.git(s.main, "commit", "-q", "-m", "topics");
  s.git(s.main, "push", "-q", "origin", "main");

  const url = `https://github.com/${WORK}.git`;
  s.workOrigin = join(s.tmp, "server.git");
  s.work = join(s.tmp, folder);
  s.git(s.tmp, "init", "-q", "--bare", "-b", base, s.workOrigin);
  s.git(s.tmp, "init", "-q", "-b", base, s.work);
  s.git(s.work, "remote", "add", "origin", url);
  s.git(s.work, "config", `url.${s.workOrigin}.insteadOf`, url);
  write(s.work, ".gitignore", ".claude/\n");
  write(s.work, ".agents/flow.json", JSON.stringify(flow));
  write(s.work, SKILL, readFileSync(OWN_SKILL, "utf8"));
  s.git(s.work, "add", "--all");
  s.git(s.work, "commit", "-q", "-m", "init");
  s.git(s.work, "push", "-q", "-u", "origin", base);
  write(s.work, GUARD, "{}");
  s.world.repos = {
    [WORK]: {
      origin: s.workOrigin,
      defaultBranch: base,
      issues: {},
      pulls: [],
      nextPr: 900,
      files: { "docs/topics/README.md": "# Topics\n" },
    },
    "acme/lib": {},
  };
  s.far = s.world.repos[WORK];
  board(s, { [WORK]: s.work });
  return s;
}

// The world is read back after each run, so `far` is looked up again.
const far = (s) => s.world.repos[WORK];

const issueOf = (number, line = `${MAIN}:push-api`, extra = {}) =>
  rawIssue(number, {
    title: "Push API",
    body: `Text.\n\n**Slug de rama**\n\`push-api\`\n\nTema: \`${line}\``,
    html_url: `https://github.com/${WORK}/issues/${number}`,
    labels: [{ name: "topic" }, { name: "enhancement" }],
    ...extra,
  });

const creating = (issue, env = {}) => ({
  env: {
    FAKE_CLAUDE_CREATE_ISSUE: JSON.stringify(issue),
    FAKE_CLAUDE_CREATE_IN: WORK,
    ...env,
  },
});

const start = (s, args = ["push-api"], options = {}) =>
  s.cli(["topics", "start", ...args], options);
const creatable = (s, id = "push-api") => s.cli(["topics", "creatable", id]);

const creations = (s) => s.claudeCalls().filter(({ file }) => file !== null);
const sessions = (s) =>
  s.claudeCalls().filter(({ args }) => !args.includes("-p"));

const inside = (path) => (existsSync(path) ? readdirSync(path) : []);
const texts = (s) => inside(join(s.work, ".git/issue-flow-topic-texts"));
const locks = (s) => inside(join(s.work, ".git/issue-flow-topic-locks"));

// Everything of the main repo's checkout that a start could change.
const snapshot = (s) => ({
  status: s.git(s.main, "status", "--porcelain", "--ignored"),
  branches: s.git(s.main, "for-each-ref", "refs/heads"),
  worktrees: s.git(s.main, "worktree", "list"),
  config: readFileSync(join(s.main, ".git/config"), "utf8"),
  git: readdirSync(join(s.main, ".git")).filter((name) =>
    name.startsWith("issue-flow"),
  ),
});

function refused(s, r, why) {
  assert.equal(r.status, 1, r.all);
  assert.match(r.all, why);
  assert.deepEqual(s.claudeCalls(), []);
  assert.deepEqual(s.writes(), []);
  assert.deepEqual(texts(s), []);
  assert.deepEqual(locks(s), []);
}

test("creates the issue in the other checkout, with the text of the topic and its group", () => {
  const s = sandbox();
  const before = snapshot(s);

  const r = start(s, ["push-api"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  const [create, ...others] = creations(s);
  assert.deepEqual(others, []);
  assert.equal(create.cwd, s.work);
  assert.equal(create.ghRepo, WORK);
  assert.deepEqual(create.args, [
    "--settings",
    GUARD,
    "--permission-mode",
    "auto",
    "-p",
    `/topics ${MAIN}:push-api --create ${create.file.path}`,
  ]);
  assert.ok(create.file.path.startsWith(join(s.work, ".git/")));
  assert.equal(create.file.mode, 0o600);
  assert.ok(
    create.file.text.includes(TOPICS["docs/topics/phones/push-api.md"]),
  );
  assert.ok(create.file.text.includes(GROUP));
  assert.doesNotMatch(create.file.text, /Topic push-screen/);
  assert.deepEqual(texts(s), []);
  assert.deepEqual(locks(s), []);
  assert.deepEqual(snapshot(s), before);
});

test("starts it there, with Remote Control under the name of the topic", () => {
  const s = sandbox();

  const r = start(s, ["push-api"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  const [session, ...others] = sessions(s);
  assert.deepEqual(others, []);
  assert.equal(session.cwd, join(s.work, WT));
  assert.deepEqual(session.args.slice(0, 2), ["--remote-control", "push-api"]);
  assert.ok(session.args.includes(join(s.work, GUARD)), session.args.join(" "));
  assert.ok(s.git(s.work, "branch", "--list", BRANCH));
  assert.equal(far(s).pulls[0].branch, BRANCH);
  assert.deepEqual(s.world.pulls, []);
  assert.deepEqual(
    s.writes().filter(({ path }) => !path.startsWith(`repos/${WORK}/`)),
    [],
  );
});

test("the text is the one of origin, not the one of the disk", () => {
  const s = sandbox();
  write(s.main, "docs/topics/phones/push-api.md", "# Local draft\n");

  const r = start(s, ["push-api"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  assert.doesNotMatch(creations(s)[0].file.text, /Local draft/);
  assert.match(creations(s)[0].file.text, /Description of push-api/);
});

test("the config and the base branch are those of the other repo", () => {
  const s = sandbox({
    base: "trunk",
    flow: {
      repo: WORK,
      baseBranch: "trunk",
      branch: { template: "{type}/srv-{number}-{slug}" },
    },
  });
  write(s.main, ".agents/flow.json", JSON.stringify({ baseBranch: "main" }));

  const r = start(s, ["push-api"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  assert.equal(far(s).pulls[0].branch, "feat/srv-300-push-api");
  assert.equal(far(s).pulls[0].base, "trunk");
});

test("--free needs no guard there and reaches both calls", () => {
  const s = sandbox();
  rmSync(join(s.work, GUARD));

  const r = start(s, ["push-api", "--free"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  for (const call of [creations(s)[0], sessions(s)[0]]) {
    assert.ok(call.args.includes("--dangerously-skip-permissions"));
  }
});

test("a GH_REPO of the environment does not reach the session of the other repo", () => {
  const s = sandbox();

  const r = start(s, ["push-api"], creating(issueOf(300), { GH_REPO: MAIN }));

  assert.equal(r.status, 0, r.all);
  assert.equal(sessions(s)[0].ghRepo, WORK);
});

for (const [what, prepare, why] of [
  [
    "is not registered",
    (s) => board(s, {}),
    /acme\/server is not registered.*topics register/,
  ],
  [
    "is registered at the checkout of another repo",
    (s) => board(s, { [WORK]: s.main }),
    /origin of .* is acme\/widgets, not acme\/server/,
  ],
  [
    "has no flow.json",
    (s) => rmSync(join(s.work, ".agents/flow.json")),
    /has no \.agents\/flow\.json.*run "npx --yes @ramon-sg\/issue-flow@\d\S* apply"/,
  ],
  [
    "has a broken flow.json",
    (s) => write(s.work, ".agents/flow.json", "{"),
    /server.*\.agents\/flow\.json/,
  ],
  [
    "has the flow.json of another repo",
    (s) => write(s.work, ".agents/flow.json", '{"repo":"acme/other"}'),
    /acme\/other, not acme\/server/,
  ],
]) {
  test(`a checkout that ${what} is refused, with or without an issue`, () => {
    const s = sandbox();
    prepare(s);

    refused(s, start(s), why);
    far(s).issues[300] = issueOf(300);
    refused(s, start(s, ["push-api"], { input: "y\n" }), why);
  });
}

for (const [what, prepare, why] of [
  [
    "without the skill",
    (s) => rmSync(join(s.work, SKILL)),
    /server.*topics skill.*skills-manager/,
  ],
  [
    "without the guard",
    (s) => rmSync(join(s.work, GUARD)),
    /server.*claude-repo-guard.*--free/,
  ],
  [
    "without the label",
    (s) => (s.far.noLabel = true),
    /acme\/server.*"topic".*labels sync/,
  ],
]) {
  test(`${what} in the other repo nothing is created, but an issue starts`, () => {
    const s = sandbox();
    prepare(s);

    refused(s, start(s), why);
    far(s).issues[300] = issueOf(300);
    const r = start(s, ["push-api"], { input: "y\n" });
    assert.equal(r.status, 0, r.all);
    assert.equal(sessions(s).length, 1);
  });
}

test("everything missing in the other repo is said at once", () => {
  const s = sandbox();
  rmSync(join(s.work, SKILL));
  rmSync(join(s.work, GUARD));
  s.far.noLabel = true;

  const r = start(s);

  refused(s, r, /skills-manager/);
  assert.match(r.all, /claude-repo-guard/);
  assert.match(r.all, /labels sync/);
});

test("without claude in the PATH it says so", () => {
  const s = sandbox();

  refused(s, start(s, ["push-api"], { withoutClaude: true }), /claude.*PATH/);
});

test("from a checkout that is not the main repo's nothing starts", () => {
  const s = sandbox();
  s.world.repo = "acme/other";

  refused(
    s,
    start(s, ["push-api", "-R", "acme/other"]),
    /origin is acme\/widgets, not acme\/other/,
  );
});

test("a repo more visible than the main one gets no issue", () => {
  for (const [main, work, allowed] of [
    ["private", "public", false],
    ["private", "internal", false],
    ["internal", "public", false],
    ["public", null, false],
    [null, "private", false],
    ["public", "public", true],
    ["public", "private", true],
    ["internal", "private", true],
  ]) {
    const s = sandbox();
    s.world.visibility = main;
    s.far.visibility = work;
    const name = `${main} → ${work}`;

    const r = creatable(s);

    assert.equal(r.status, allowed ? 0 : 1, `${name}: ${r.all}`);
    if (allowed) continue;
    assert.match(r.all, /[Pp]lan.*group of acme\/server/, name);
    refused(s, start(s), /[Pp]lan.*group of acme\/server/);
  }
});

test("an issue that exists starts even in a more visible repo", () => {
  const s = sandbox();
  s.far.visibility = "public";
  s.far.issues[300] = issueOf(300);

  const r = start(s, ["push-api"], { input: "y\n" });

  assert.equal(r.status, 0, r.all);
  assert.deepEqual(creations(s), []);
});

test("creatable judges a topic of another repo without its checkout", () => {
  const s = sandbox();
  board(s, {});

  const free = creatable(s);
  assert.equal(free.status, 0, free.all);
  assert.match(free.out, /can be created/);

  far(s).issues[300] = issueOf(300);
  assert.match(creatable(s).err, /already has an issue: acme\/server#300/);

  far(s).issues[300] = issueOf(300, `${MAIN}:push-api`, {
    state: "closed",
    state_reason: "completed",
  });
  assert.match(creatable(s).err, /already done in issue acme\/server#300/);
});

test("a repo that cannot be read, or whose list is cut, creates nothing", () => {
  const s = sandbox();
  s.world.repos[WORK] = { fails: true };
  assert.match(creatable(s).err, /everything of acme\/server/);
  refused(s, start(s), /everything of acme\/server/);

  const cut = sandbox();
  for (let number = 1; number <= 101; number += 1) {
    cut.far.issues[number] = issueOf(number, "own");
  }
  cut.far.issuesPageFails = true;
  assert.equal(creatable(cut).status, 1);
  refused(cut, start(cut), /everything of acme\/server/);
});

test("an open issue in a cut list is not started, and the command says where", () => {
  const s = sandbox();
  for (let number = 1; number <= 101; number += 1) {
    s.far.issues[number] = issueOf(number, "own");
  }
  s.far.issues[300] = issueOf(300);
  s.far.issuesPageFails = true;

  refused(
    s,
    start(s),
    /besides acme\/server#300.*cd \S+\/server && issue-flow issue start 300 -R acme\/server/s,
  );
});

test("a topic that waits for one of a third repo that is not done is refused", () => {
  const s = sandbox();

  refused(s, start(s, ["push-late"]), /waits for: push-lib/);

  s.world.repos["acme/lib"] = { fails: true };
  refused(s, start(s, ["push-late"]), /waits for: push-lib/);

  s.world.repos["acme/lib"] = {
    issues: {
      5: issueOf(5, `${MAIN}:push-lib`, {
        state: "closed",
        state_reason: "completed",
      }),
    },
  };
  assert.equal(creatable(s, "push-late").status, 0);
});

test("only the line that names the main repo counts", () => {
  const s = sandbox();
  s.far.issues[10] = issueOf(10, "push-api");
  s.far.issues[11] = issueOf(11, "acme/gadgets:push-api");

  const r = start(s, ["push-api"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  assert.equal(creations(s).length, 1);
  assert.equal(sessions(s)[0].cwd, join(s.work, WT));
});

test(
  "an issue created with a plain line is not taken as the topic's",
  SLOW,
  () => {
    const s = sandbox();

    const r = start(s, ["push-api"], creating(issueOf(300, "push-api")));

    assert.equal(r.status, 1, r.all);
    assert.match(r.all, /no issue open.*acme\/widgets:push-api.*acme\/server/s);
    assert.deepEqual(sessions(s), []);
    assert.deepEqual(texts(s), []);
  },
);

test("an issue that was there is asked about, and the command works from here", () => {
  const s = sandbox({ folder: "my server" });
  s.far.issues[300] = issueOf(300);

  const r = start(s, ["push-api", "--free", "-R", MAIN, "--lang", "en"]);

  assert.equal(r.status, 1, r.all);
  assert.match(r.err, /Start the issue\?/);
  assert.ok(
    r.err.includes(
      `cd '${s.work}' && issue-flow issue start 300 --free -R ${WORK} --lang en`,
    ),
    r.err,
  );
  assert.deepEqual(s.claudeCalls(), []);
  assert.deepEqual(s.writes(), []);
});

test("an issue of someone else, or older, that shows up is asked about", () => {
  const stranger = sandbox();
  const theirs = issueOf(300, `${MAIN}:push-api`, {
    user: { login: "stranger" },
  });
  const older = sandbox();
  older.far.issues[300] = issueOf(300, "push-api");

  for (const [s, issue] of [
    [stranger, theirs],
    [older, issueOf(300)],
  ]) {
    const r = start(s, ["push-api"], creating(issue));

    assert.equal(r.status, 1, r.all);
    assert.match(r.err, /Start the issue\?/);
    assert.equal(creations(s).length, 1);
    assert.deepEqual(sessions(s), []);
  }
});

test("an issue created before the lock was taken is not created again", () => {
  const s = sandbox();
  s.far.issues[300] = issueOf(300, `${MAIN}:push-api`, { hiddenLists: 1 });

  const r = start(s, ["push-api"], creating(issueOf(301)));

  assert.equal(r.status, 1, r.all);
  assert.match(r.err, /Start the issue\?/);
  assert.deepEqual(creations(s), []);
});

test("two open issues, and one with needs-human, are named with their repo", () => {
  const s = sandbox();
  s.far.issues[300] = issueOf(300);
  s.far.issues[301] = issueOf(301);
  refused(s, start(s), /acme\/server#301, acme\/server#300\. Close/);

  s.world.repos[WORK].issues = {
    300: issueOf(300, `${MAIN}:push-api`, {
      labels: [{ name: "topic" }, { name: "needs-human" }],
    }),
  };
  refused(s, start(s), /acme\/server#300.*needs-human/);
});

test("a claude that fails removes the text, and says the issue it left", () => {
  const s = sandbox();

  const r = start(
    s,
    ["push-api"],
    creating(issueOf(300), { FAKE_CLAUDE_EXIT: "7" }),
  );

  assert.equal(r.status, 1, r.all);
  assert.match(r.all, /acme\/server#300.*exit 7.*topics start push-api/s);
  assert.equal(creations(s).length, 1);
  assert.deepEqual(sessions(s), []);
  assert.deepEqual(texts(s), []);
  assert.deepEqual(locks(s), []);
});

function holdLock(s, name) {
  const lock = join(s.work, ".git/issue-flow-topic-locks", name);
  mkdirSync(lock, { recursive: true });
  writeFileSync(join(lock, "pid"), `${process.pid}\n`);
}

test("a text that a killed run left is replaced, and private again", () => {
  const s = sandbox();
  write(s.work, `.git/issue-flow-topic-texts/${LOCK}.md`, "old");

  const r = start(s, ["push-api"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  assert.equal(creations(s)[0].file.mode, 0o600);
  assert.doesNotMatch(creations(s)[0].file.text, /^old/);
  assert.deepEqual(texts(s), []);
});

test("the lock is of the other repo and of this main repo", () => {
  const s = sandbox();
  holdLock(s, LOCK);
  const busy = start(s, ["push-api"], creating(issueOf(300)));
  assert.equal(busy.status, 1, busy.all);
  assert.match(busy.all, /another .* is creating/i);
  assert.deepEqual(s.claudeCalls(), []);

  const free = sandbox();
  holdLock(free, "push-api");
  holdLock(free, "acme+gadgets+push-api");
  const r = start(free, ["push-api"], creating(issueOf(300)));
  assert.equal(r.status, 0, r.all);
});

// A run of the CLI that is not waited for.
function launch(s, env) {
  const child = spawn(process.execPath, [CLI, "topics", "start", "push-api"], {
    cwd: s.main,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let all = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (text) => (all += text));
  }
  const exited = new Promise((resolve) =>
    child.on("exit", (status, signal) => resolve(signal)),
  );
  const ended = new Promise((resolve) =>
    child.on("close", (status, signal) => resolve({ status, signal, all })),
  );
  return { child, ended, exited };
}

test("two starts at once create one issue", SLOW, async () => {
  const s = sandbox();
  const env = s.environment(creating(issueOf(300)));

  const runs = await Promise.all([launch(s, env).ended, launch(s, env).ended]);

  const said = runs.map(({ all }) => all).join("\n---\n");
  assert.equal(creations(s).length, 1, said);
  assert.equal(sessions(s).length, 1, said);
  assert.deepEqual(runs.map(({ status }) => status).sort(), [0, 1], said);
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  test(
    `${signal} while Claude creates removes the text and ends`,
    SLOW,
    async () => {
      const s = sandbox();
      const env = s.environment({ env: { FAKE_CLAUDE_HANG: "1" } });
      const { child, ended } = launch(s, env);
      for (let wait = 0; wait < 200 && creations(s).length === 0; wait += 1)
        await sleep(50);
      assert.equal(creations(s).length, 1);
      const { path } = creations(s)[0].file;
      assert.equal(statSync(path).mode & 0o777, 0o600);

      child.kill(signal);
      const r = await ended;

      assert.equal(r.signal, signal, r.all);
      assert.ok(!existsSync(path));
      assert.deepEqual(sessions(s), []);
    },
  );
}

// Starts one that hangs while creating, and waits until Claude is there.
async function hanging(s, endsIn) {
  const env = s.environment({
    env: { FAKE_CLAUDE_HANG: "1", FAKE_CLAUDE_ENDS_IN: endsIn },
  });
  const run = launch(s, env);
  for (let wait = 0; wait < 200 && creations(s).length === 0; wait += 1)
    await sleep(50);
  assert.equal(creations(s).length, 1);
  // It is logged a moment before it listens to the signals.
  await sleep(300);
  return { ...run, file: creations(s)[0].file.path };
}

test("after a signal the lock stays until Claude ends", SLOW, async () => {
  const s = sandbox();
  const { child, ended, file } = await hanging(s, "2500");

  child.kill("SIGTERM");
  await sleep(700);

  assert.ok(!existsSync(file));
  assert.equal(child.exitCode ?? child.signalCode, null);
  assert.deepEqual(locks(s), [LOCK]);
  const pid = readFileSync(
    join(s.work, ".git/issue-flow-topic-locks", LOCK, "pid"),
    "utf8",
  );
  assert.equal(Number(pid), child.pid);
  assert.equal((await ended).signal, "SIGTERM");
});

test("a Claude that does not end is not waited for long", SLOW, async () => {
  const s = sandbox();
  const { child, ended, exited } = await hanging(s, "9000");
  const from = Date.now();

  child.kill("SIGTERM");

  assert.equal(await exited, "SIGTERM");
  const took = Date.now() - from;
  assert.ok(took > 4000 && took < 8500, `${took} ms`);
  await ended;
});

function pin(s, version) {
  write(
    s.work,
    ".agents/runner.json",
    JSON.stringify({
      runner: "node",
      tools: { "@ramon-sg/issue-flow": version },
    }),
  );
}

test("the fixes use the runner and version of the other repo", () => {
  const s = sandbox();
  pin(s, "0.7.0");
  s.far.noLabel = true;
  refused(
    s,
    start(s),
    /run "npx --yes @ramon-sg\/issue-flow@0\.7\.0 labels sync" in/,
  );

  rmSync(join(s.work, ".agents/flow.json"));
  refused(
    s,
    start(s),
    /run "npx --yes @ramon-sg\/issue-flow@0\.7\.0 apply" in/,
  );
});

test("a texts folder that is a link or a file is refused", () => {
  const s = sandbox();
  const folder = join(s.work, ".git/issue-flow-topic-texts");
  const target = join(s.tmp, "elsewhere");
  mkdirSync(target);

  for (const make of [
    () => symlinkSync(target, folder),
    () => symlinkSync(join(s.tmp, "gone"), folder),
    () => writeFileSync(folder, ""),
  ]) {
    make();
    const r = start(s, ["push-api"], creating(issueOf(300)));

    assert.equal(r.status, 1, r.all);
    assert.match(r.all, /issue-flow-topic-texts is not a folder/);
    assert.deepEqual(s.claudeCalls(), []);
    assert.deepEqual(readdirSync(target), []);
    rmSync(folder);
  }
});

test("creatable from a checkout of another main repo compares no visibility", () => {
  const s = sandbox();
  s.world.repo = "acme/other";

  for (const [args, env] of [
    [["-R", "acme/other"], {}],
    [[], { GH_REPO: "acme/other" }],
  ]) {
    const r = s.cli(["topics", "creatable", "push-api", ...args], { env });

    assert.equal(r.status, 1, r.all);
    assert.match(r.err, /origin is acme\/widgets, not acme\/other/);
    assert.ok(!s.ghCalls().some(({ path }) => path === "repos/acme/other"));
  }
});

test("creatable says where the issue of a topic of another repo is created", () => {
  const s = sandbox();

  assert.match(
    creatable(s).out,
    /acme\/server.*"issue-flow topics start push-api"/,
  );
});

test("a work repo without topics in its base creates nothing", () => {
  const s = sandbox({ flow: { baseBranch: "main" } });
  s.far.files = {};

  refused(s, start(s), /acme\/server.*docs\/topics.*topics setup/);
  const [asked] = s
    .ghCalls()
    .filter(({ path }) => path.includes("/contents/docs/topics?"));
  assert.equal(asked.path, `repos/${WORK}/contents/docs/topics?ref=main`);
});

test("a work repo with an older issue-flow or skill creates nothing", () => {
  const old = sandbox();
  pin(old, "0.8.0");
  refused(
    old,
    start(old),
    /0\.9\.0.*run "npx --yes @ramon-sg\/issue-flow@\S+ apply && npx --yes @ramon-sg\/skills-manager update topics" in/,
  );

  const skill = sandbox();
  write(skill.work, SKILL, "`/topics <id> --create`\n");
  refused(skill, start(skill), /0\.9\.0.*skills-manager update topics/);
  write(skill.work, ".agents/kitchen.json", "{}");
  refused(skill, start(skill), /0\.9\.0.*run "agent-kitchen apply" in/);

  const fresh = sandbox();
  pin(fresh, "0.9.0");
  const r = start(fresh, ["push-api"], creating(issueOf(300)));
  assert.equal(r.status, 0, r.all);
});

const closed = { state: "closed", state_reason: "completed" };

function awaiting(work, lib) {
  const s = sandbox();
  s.world.visibility = "public";
  s.far.visibility = work;
  s.world.repos["acme/lib"] = {
    visibility: lib,
    issues: {
      5: issueOf(5, `${MAIN}:push-lib`, {
        ...closed,
        html_url: "https://github.com/acme/lib/issues/5",
      }),
    },
  };
  return s;
}

test("the text names the awaited topics, with their issues", () => {
  const s = awaiting("private", "private");

  const r = start(
    s,
    ["push-late"],
    creating(issueOf(300, `${MAIN}:push-late`)),
  );

  assert.equal(r.status, 0, r.all);
  assert.match(
    creations(s)[0].file.text,
    /\n<!-- acme\/widgets: awaited topics -->\n\n- `push-lib`, in acme\/lib: done, https:\/\/github\.com\/acme\/lib\/issues\/5\n$/,
  );
});

test("an awaited topic of a repo fewer people see, or unknown, is not named", () => {
  for (const [work, lib] of [
    ["public", "private"],
    ["internal", "private"],
    ["private", null],
  ]) {
    const s = awaiting(work, lib);

    const r = start(
      s,
      ["push-late"],
      creating(issueOf(300, `${MAIN}:push-late`)),
    );

    assert.equal(r.status, 0, r.all);
    assert.doesNotMatch(creations(s)[0].file.text, /acme\/lib|awaited topics/);
  }
});

test("a topic that waits for nothing has no such block", () => {
  const s = sandbox();

  start(s, ["push-api"], creating(issueOf(300)));

  assert.doesNotMatch(creations(s)[0].file.text, /awaited topics/);
});
