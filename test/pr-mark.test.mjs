// Tests of `issue-flow pr mark`: a checkout on a topic's branch, its open PR in the fake
// GitHub and the mark that goes at the end of its body.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { startSandbox } from "./start-helpers.mjs";

const BRANCH = "feat/214-connect-mac";
const DECISIONS = "docs/topics/decisions/connect-mac.md";
const BODY = "Connects the Mac.\r\n\r\nCloses #214\r\n\r\n\r\n";

const TOPIC = `# Connect the Mac

- En simple: it connects
- Espera a: nada
- Inventa: nada
- Hecho cuando: it can be seen

Description.
`;

const RECORD = `---
topic: connect-mac
issue: 214
prs: [900]
---

## Decisiones

Ninguna.

## Cambios

Ninguno.
`;

function commit(s, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(s.main, path)), { recursive: true });
    writeFileSync(join(s.main, path), content);
  }
  s.git(s.main, "add", "-A", "--", ...Object.keys(files));
  s.git(s.main, "commit", "-q", "-m", "work");
}

const push = (s) => s.git(s.main, "push", "-q", "origin", "HEAD");
const head = (s) => s.git(s.main, "rev-parse", "HEAD");
const mark = (kind, sha) => `<!-- issue-flow:${kind} sha=${sha} -->`;

// A topic's branch, pushed, with PR #900 open. `record: false` leaves it without its
// decisions file, so `topics check` fails.
function sandbox({ record = true, topics = true, body = BODY } = {}) {
  const s = startSandbox();
  if (topics) {
    commit(s, { "docs/topics/connect-mac.md": TOPIC });
    s.git(s.main, "push", "-q", "origin", "main");
  }
  s.git(s.main, "checkout", "-q", "-b", BRANCH);
  commit(s, {
    "src/a.js": "1\n",
    ...(record && topics ? { [DECISIONS]: RECORD } : {}),
  });
  push(s);
  s.world.issues = {};
  s.issue(214, {
    labels: [{ name: "topic" }],
    body: "Text.\n\nTema: `connect-mac`",
  });
  s.pull({ number: 900, branch: BRANCH, body, sha: head(s) });
  return s;
}

const run = (s, args, options) => s.cli(["pr", "mark", ...args], options);
const bodyOf = (s, number = 900) =>
  s.load().pulls.find((pull) => pull.number === number).body;

const fine = (r) => assert.equal(r.status, 0, r.all);
const fails = (r, pattern) => {
  assert.equal(r.status, 1, r.all);
  assert.match(r.err, pattern);
};

test("ready marks the open PR of the branch with its commit and keeps the body byte for byte", () => {
  const s = sandbox();

  const r = run(s, ["ready"]);

  fine(r);
  assert.match(r.out, /#900/);
  assert.equal(bodyOf(s), `${BODY}\r\n\r\n${mark("ready", head(s))}`);
  assert.equal(s.writes().length, 1);
});

test("running it twice writes once; blocked replaces it and clear gives the body back", () => {
  const s = sandbox();
  fine(run(s, ["ready"]));
  s.load();

  fine(run(s, ["ready"]));
  assert.deepEqual(s.writes(), []);

  fine(run(s, ["blocked"]));
  assert.equal(bodyOf(s), `${BODY}\r\n\r\n${mark("blocked", head(s))}`);

  fine(run(s, ["clear"]));
  assert.equal(bodyOf(s), BODY);
});

test("the right mark is left where it is, even with text after it", () => {
  const s = sandbox();
  const body = `${mark("ready", head(s))}\n\nAdded by hand.`;
  s.world.pulls[0].body = body;

  fine(run(s, ["ready"]));

  assert.deepEqual(s.writes(), []);
  assert.equal(bodyOf(s), body);
});

test("clear without a mark writes nothing", () => {
  const s = sandbox();

  const r = run(s, ["clear"]);

  fine(r);
  assert.deepEqual(s.writes(), []);
  assert.equal(bodyOf(s), BODY);
});

test("ready with the check failing shows the problems and leaves the body alone", () => {
  const s = sandbox({ record: false });

  const r = run(s, ["ready"]);

  fails(r, new RegExp(DECISIONS));
  assert.deepEqual(s.writes(), []);
  assert.equal(bodyOf(s), BODY);
});

test("ready is strict: what cannot be read is not marked", () => {
  const s = sandbox();
  s.world.issues = {};

  fails(run(s, ["ready"]), /214/);
  assert.deepEqual(s.writes(), []);
});

test("blocked and clear do not run the check", () => {
  const s = sandbox({ record: false });

  fine(run(s, ["blocked"]));
  assert.equal(bodyOf(s), `${BODY}\r\n\r\n${mark("blocked", head(s))}`);
  fine(run(s, ["clear"]));
  assert.equal(bodyOf(s), BODY);
});

test("in a repo without topics, ready marks", () => {
  const s = sandbox({ topics: false });

  fine(run(s, ["ready"]));
  assert.ok(bodyOf(s).endsWith(mark("ready", head(s))));
});

test("without an open PR it fails, and an open one hidden by a newer closed one is found", () => {
  const s = sandbox();
  s.world.pulls[0].state = "closed";

  fails(run(s, ["ready"]), /no open PR/i);
  assert.deepEqual(s.writes(), []);

  s.world.pulls[0].state = "open";
  s.pull({ number: 901, branch: BRANCH, state: "closed", sha: head(s) });
  fine(run(s, ["ready"]));
  assert.ok(bodyOf(s).endsWith(mark("ready", head(s))));
  assert.equal(bodyOf(s, 901), "");
});

test("a commit that is not on GitHub is not marked: the push is missing", () => {
  const s = sandbox();
  commit(s, { "src/b.js": "1\n" });

  for (const kind of ["ready", "blocked"]) {
    fails(run(s, [kind]), /push/i);
    assert.deepEqual(s.writes(), []);
  }

  // Removing a mark puts none on a commit, so it needs no push.
  s.world.pulls[0].body = `A\n\n${mark("blocked", "abc")}`;
  fine(run(s, ["clear"]));
  assert.equal(bodyOf(s), "A");
});

test("what others did to the PR meanwhile is kept, and a new commit is not marked", () => {
  const s = sandbox();
  s.world.pulls[0].afterList = { body: "Edited meanwhile." };

  fine(run(s, ["ready"]));
  assert.equal(bodyOf(s), `Edited meanwhile.\n\n${mark("ready", head(s))}`);

  s.world.pulls[0].body = BODY;
  s.world.pulls[0].afterList = { sha: "f".repeat(40) };
  fails(run(s, ["blocked"]), /push/i);
  assert.deepEqual(s.writes(), []);
  assert.equal(bodyOf(s), BODY);
});

test("it runs from a subfolder and from a linked worktree", () => {
  const s = sandbox();

  fine(run(s, ["ready"], { cwd: join(s.main, "src") }));
  assert.ok(bodyOf(s).endsWith(mark("ready", head(s))));

  const linked = join(s.tmp, "linked");
  s.git(s.main, "checkout", "-q", "main");
  s.git(s.main, "worktree", "add", "-q", linked, BRANCH);
  fine(run(s, ["blocked"], { cwd: linked }));
  assert.ok(bodyOf(s).includes("issue-flow:blocked"));
});

test("a detached HEAD says so", () => {
  const s = sandbox();
  s.git(s.main, "checkout", "-q", "--detach");

  fails(run(s, ["ready"]), /not on a branch/i);
  assert.deepEqual(s.writes(), []);
});

test("uncommitted changes in tracked files warn on ready, and it still marks", () => {
  const s = sandbox();
  writeFileSync(join(s.main, "untracked.txt"), "x\n");
  assert.doesNotMatch(run(s, ["ready"]).err, /uncommitted/i);
  writeFileSync(join(s.main, "src/a.js"), "2\n");

  const r = run(s, ["ready"]);

  fine(r);
  assert.match(r.err, /uncommitted/i);
});

test("GitHub not answering fails", () => {
  const s = sandbox();
  s.world.pullsFail = true;

  fails(run(s, ["ready"]), /Service Unavailable/);
  assert.deepEqual(s.writes(), []);
});

test("bad usage", () => {
  const s = sandbox();

  for (const args of [
    [],
    ["nope"],
    ["ready", "extra"],
    ["ready", "--no-setup"],
    ["clear", "--json"],
  ]) {
    assert.equal(run(s, args).status, 2, args.join(" "));
  }
  assert.equal(s.cli(["pr"]).status, 2);
  assert.deepEqual(s.writes(), []);
});
