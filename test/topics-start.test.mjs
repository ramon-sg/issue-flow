// Tests of `issue-flow topics start`, with a bare origin that holds the topics in main, the
// fake GitHub and the fake claude, which "creates" the issue of `/topics <id> --create`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rawIssue, startSandbox } from "./start-helpers.mjs";

const topic = (id, { waitsFor = "nada", repo = null } = {}) => `# Topic ${id}

- En simple: it does ${id}
- Fase: Server
- Espera a: ${waitsFor}
- Inventa: nada
- Hecho cuando: it can be seen
${repo === null ? "" : `- Repo: ${repo}\n`}
Description.
`;

const GROUP = `# Agents

- Objetivo: they run alone
- Fuera: the cloud
- Orden: the server first

## Ante la duda

- Priorizar: the easiest to undo
- Fuentes: the issue
- No se concede: permissions
- Parar y preguntar: if it costs money
`;

// The five looks for the issue take four seconds, and Bun gives a test five.
const SLOW = { timeout: 30_000 };
const GUARD = ".claude/repo-guard.auto-mode.json";
const NEW_BRANCH = "feat/300-connect-mac";
const NEW_WT = ".claude/worktrees/feat+300-connect-mac";
const FREE = [
  "--settings",
  '{"sandbox":{"enabled":false}}',
  "--dangerously-skip-permissions",
];

function write(s, path, text) {
  mkdirSync(dirname(join(s.main, path)), { recursive: true });
  writeFileSync(join(s.main, path), text);
}

function sandbox({ guard = true } = {}) {
  const s = startSandbox();
  s.world.issues = {};
  const files = {
    "docs/topics/connect-mac.md": topic("connect-mac"),
    "docs/topics/detail.md": topic("detail", { waitsFor: "connect-mac" }),
    "docs/topics/elsewhere.md": topic("elsewhere", { repo: "acme/server" }),
    "docs/topics/agents/README.md": GROUP,
    "docs/topics/agents/agent.md": topic("agent").replace(
      "- Fase: Server\n",
      "",
    ),
  };
  for (const [path, text] of Object.entries(files)) write(s, path, text);
  s.git(s.main, "add", "--all", "docs");
  s.git(s.main, "commit", "-q", "-m", "topics");
  s.git(s.main, "push", "-q", "origin", "main");
  if (guard) write(s, GUARD, "{}");
  return s;
}

const body = (id) =>
  `Text.\n\n**Slug de rama**\n\`connect-mac\`\n\nTema: \`${id}\``;

const issueOf = (number, id = "connect-mac", extra = {}) =>
  rawIssue(number, {
    body: body(id),
    labels: [
      { name: "Topic" },
      { name: "enhancement" },
      { name: "P1: urgent" },
    ],
    ...extra,
  });

const creating = (issue, env = {}) => ({
  env: { FAKE_CLAUDE_CREATE_ISSUE: JSON.stringify(issue), ...env },
});

const start = (s, args, options) =>
  s.cli(["topics", "start", ...args], options);

const prompts = (s) =>
  s
    .claudeCalls()
    .filter((call) => call.args.includes("/topics connect-mac --create"));

const sessions = (s) =>
  s.claudeCalls().filter((call) => !call.args.includes("-p"));

test("an id that is not a slug is bad usage, before calling anything", () => {
  const s = sandbox();

  for (const id of ["Connect", "a b", "x;rm", "../x", "a--b"]) {
    const r = start(s, [id]);

    assert.equal(r.status, 2, id);
    assert.deepEqual(s.ghCalls(), [], id);
    assert.deepEqual(s.claudeCalls(), [], id);
  }
  assert.equal(start(s, ["connect-mac", "--yes"]).status, 2);
});

test("creates the issue in the main checkout and starts it with Remote Control", () => {
  const s = sandbox();

  const r = start(s, ["connect-mac"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  const [create] = prompts(s);
  assert.deepEqual(create.args, [
    "--settings",
    GUARD,
    "--permission-mode",
    "auto",
    "-p",
    "/topics connect-mac --create",
  ]);
  assert.equal(create.cwd, s.main);
  const [session, ...others] = sessions(s);
  assert.deepEqual(others, []);
  assert.deepEqual(session.args.slice(0, 2), [
    "--remote-control",
    "connect-mac",
  ]);
  assert.equal(session.cwd, join(s.main, NEW_WT));
  const color = s
    .claudeCalls()
    .find((call) => call.args.includes("/color red"));
  assert.ok(color);
  for (const call of [create, color]) {
    assert.ok(!call.args.includes("--remote-control"), call.args.join(" "));
  }
  assert.ok(s.git(s.main, "branch", "--list", NEW_BRANCH));
});

test("--free needs no claude-repo-guard and reaches both calls", () => {
  const s = sandbox({ guard: false });

  const r = start(s, ["connect-mac", "--free"], creating(issueOf(300)));

  assert.equal(r.status, 0, r.all);
  assert.deepEqual(prompts(s)[0].args, [
    ...FREE,
    "-p",
    "/topics connect-mac --create",
  ]);
  assert.deepEqual(sessions(s)[0].args.slice(0, 5), [
    "--remote-control",
    "connect-mac",
    ...FREE,
  ]);
});

test("without --free nor claude-repo-guard it does not create, and says both ways out", () => {
  const s = sandbox({ guard: false });

  const r = start(s, ["connect-mac"], creating(issueOf(300)));

  assert.equal(r.status, 1, r.all);
  assert.match(r.all, /claude-repo-guard/);
  assert.match(r.all, /\/topics connect-mac/);
  assert.deepEqual(s.claudeCalls(), []);
});

test("an open issue is started without creating, even in another state of case", () => {
  const s = sandbox({ guard: false });
  s.world.issues[300] = issueOf(300, "Acme/Widgets:connect-mac");

  const r = start(s, ["connect-mac"]);

  assert.equal(r.status, 0, r.all);
  assert.deepEqual(prompts(s), []);
  assert.deepEqual(sessions(s)[0].args.slice(0, 2), [
    "--remote-control",
    "connect-mac",
  ]);
});

test("an open issue of a topic that still waits is started too", () => {
  const s = sandbox();
  s.world.issues[300] = issueOf(300, "detail");

  const r = start(s, ["detail"]);

  assert.equal(r.status, 0, r.all);
  assert.equal(sessions(s)[0].args[1], "detail");
});

test("two open issues of the topic: names them and starts nothing", () => {
  const s = sandbox();
  s.world.issues[300] = issueOf(300);
  s.world.issues[301] = issueOf(301);

  const r = start(s, ["connect-mac"]);

  assert.equal(r.status, 1, r.all);
  assert.match(r.all, /#301, #300/);
  assert.deepEqual(s.claudeCalls(), []);
  assert.deepEqual(s.writes(), []);
});

test("an issue with needs-human is not started", () => {
  const s = sandbox();
  s.world.issues[300] = issueOf(300, "connect-mac", {
    labels: [{ name: "topic" }, { name: "Needs-Human" }],
  });

  const r = start(s, ["connect-mac"]);

  assert.equal(r.status, 1, r.all);
  assert.match(r.all, /#300.*needs-human/);
  assert.deepEqual(s.claudeCalls(), []);
  assert.deepEqual(s.writes(), []);
});

test("refuses what creatable refuses: unknown, group, other repo, done, blocked", () => {
  const s = sandbox();
  s.world.issues[290] = issueOf(290, "connect-mac", {
    state: "closed",
    state_reason: "completed",
  });
  s.world.issues[291] = issueOf(291, "elsewhere");

  for (const [id, why] of [
    ["nope", /does not exist/],
    ["agents", /is a group/],
    ["elsewhere", /acme\/server/],
    ["connect-mac", /already done in issue #290/],
  ]) {
    const r = start(s, [id]);

    assert.equal(r.status, 1, id);
    assert.match(r.all, why, id);
    assert.deepEqual(s.claudeCalls(), [], id);
    assert.deepEqual(s.writes(), [], id);
  }
  delete s.world.issues[290];
  const blocked = start(s, ["detail"]);
  assert.equal(blocked.status, 1);
  assert.match(blocked.all, /waits for: connect-mac/);
  assert.deepEqual(s.claudeCalls(), []);
});

test("a claude that creates nothing: exit 1 and what to do", SLOW, () => {
  const s = sandbox();

  const r = start(s, ["connect-mac"]);

  assert.equal(r.status, 1, r.all);
  assert.match(r.all, /no issue/i);
  assert.match(r.all, /\/topics connect-mac/);
  assert.equal(prompts(s).length, 1);
  assert.deepEqual(sessions(s), []);
});

test("a claude that fails and creates nothing says how it ended", SLOW, () => {
  const s = sandbox();

  const r = start(s, ["connect-mac"], { env: { FAKE_CLAUDE_EXIT: "7" } });

  assert.equal(r.status, 1, r.all);
  assert.match(r.all, /exit 7/);
  assert.deepEqual(sessions(s), []);
});

test("a claude that creates the issue and fails: says it, and creates no other", () => {
  const s = sandbox();

  const r = start(
    s,
    ["connect-mac"],
    creating(issueOf(300), { FAKE_CLAUDE_EXIT: "7" }),
  );

  assert.equal(r.status, 1, r.all);
  assert.match(r.all, /#300/);
  assert.match(r.all, /exit 7/);
  assert.equal(prompts(s).length, 1);
  assert.deepEqual(sessions(s), []);
  assert.ok(!existsSync(join(s.main, NEW_WT)));
});

test("it does not create when the checkout is of another repo", () => {
  const s = sandbox();

  const r = start(
    s,
    ["connect-mac", "-R", "acme/other"],
    creating(issueOf(300)),
  );

  assert.equal(r.status, 1, r.all);
  assert.deepEqual(s.claudeCalls(), []);
});

test("without claude in the PATH it says so instead of creating", () => {
  const s = sandbox();

  const r = start(s, ["connect-mac"], { withoutClaude: true });

  assert.equal(r.status, 1, r.all);
  assert.match(r.all, /claude.*PATH/);
});
