// Tests of the worktree a family of issues shares: the sub-issues of one mother, and the
// rounds of one issue, work in one worktree, each on its own branch. With the sandbox of
// start-helpers.mjs, whose fake GitHub knows `parent` and `sub_issues`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BRANCH, startSandbox, WT } from "./start-helpers.mjs";

const slug = (text, name) => `${text}\n\n**Slug de rama**\n\`${name}\``;
const MOTHER_WT = ".claude/worktrees/feat+70-refunds";
const ONE = "feat/71-sub-one";
const TWO = "feat/72-sub-two";

// A sandbox with mother #70 and its sub-issues #71 and #72.
function family() {
  const s = startSandbox();
  s.issue(70, { title: "Reembolsos", body: slug("Madre.", "refunds") });
  s.issue(71, { parent: 70, body: slug("Uno.", "sub-one") });
  s.issue(72, { parent: 70, body: slug("Dos.", "sub-two") });
  return s;
}

// Marks the PR of a branch merged and its issue closed, as a merge on GitHub does.
function merge(s, branch, issue) {
  s.world.pulls.find((pull) => pull.branch === branch).state = "merged";
  s.world.issues[issue].state = "closed";
}

const worktreeCount = (s) =>
  s
    .git(s.main, "worktree", "list", "--porcelain")
    .split("\n")
    .filter((line) => line.startsWith("worktree ")).length;

test("a sub-issue starts in a worktree named after its mother", () => {
  const s = family();

  const dry = s.run(["71", "--dry-run"]);
  const r = s.run(["71", "--yes", "--no-launch"]);

  assert.equal(dry.status, 0, dry.err);
  assert.match(
    dry.out,
    /Mode: {9}worktree at \.claude\/worktrees\/feat\+70-refunds, shared by the work of #70/,
  );
  assert.equal(r.status, 0, r.err);
  assert.equal(
    s.git(join(s.main, MOTHER_WT), "rev-parse", "--abbrev-ref", "HEAD"),
    ONE,
  );
  assert.equal(
    existsSync(join(s.main, ".claude", "worktrees", "feat+71-sub-one")),
    false,
  );
});

test("inside that worktree, the next sub-issue changes it to its own branch from origin's base, and the merged branch goes", () => {
  const s = family();
  s.run(["71", "--yes", "--no-launch"]);
  const wt = join(s.main, MOTHER_WT);
  merge(s, ONE, 71);
  const base = s.advanceMain();

  const dry = s.run(["72", "--dry-run"], { cwd: wt });
  const afterDry = s.git(wt, "rev-parse", "--abbrev-ref", "HEAD");
  const r = s.run(["72", "--yes", "--no-launch"], { cwd: wt });

  assert.equal(dry.status, 0, dry.err);
  assert.match(
    dry.out,
    /Mode: {9}worktree at \.claude\/worktrees\/feat\+70-refunds, shared by the work of #70/,
  );
  assert.match(
    dry.out,
    /Actions: {6}create the branch from origin\/main \+ the worktree leaves feat\/71-sub-one \+ delete the merged local branch feat\/71-sub-one \+ empty commit/,
  );
  assert.equal(afterDry, ONE, "--dry-run changes nothing");
  assert.equal(r.status, 0, r.err);
  assert.equal(s.git(wt, "rev-parse", "--abbrev-ref", "HEAD"), TWO);
  assert.equal(s.git(wt, "rev-parse", "HEAD~1"), base);
  assert.equal(worktreeCount(s), 2);
  assert.equal(s.git(s.main, "branch", "--list", ONE), "");
  assert.equal(s.world.pulls.at(-1).branch, TWO);
  assert.match(s.world.pulls.at(-1).body, /^Closes #72/);
});

test("from the main checkout it reuses the family's worktree too, and keeps a branch whose PR is not merged", () => {
  const s = family();
  s.run(["71", "--yes", "--no-launch"]);
  const wt = join(s.main, MOTHER_WT);

  const r = s.run(["72", "--yes", "--no-launch"]);
  const back = s.run(["71", "--yes", "--no-launch"]);

  assert.equal(r.status, 0, r.err);
  assert.doesNotMatch(r.out, /delete the merged local branch/);
  assert.equal(worktreeCount(s), 2);
  assert.notEqual(s.git(s.main, "branch", "--list", ONE), "");
  assert.equal(back.status, 0, back.err);
  assert.match(
    back.out,
    /Actions: {6}check out the branch \+ the worktree leaves feat\/72-sub-two/,
  );
  assert.equal(s.git(wt, "rev-parse", "--abbrev-ref", "HEAD"), ONE);
});

test("a shared worktree with uncommitted changes stops the start, even in --dry-run; untracked files do not", () => {
  const s = family();
  s.run(["71", "--yes", "--no-launch"]);
  const wt = join(s.main, MOTHER_WT);
  writeFileSync(join(wt, "notes.md"), "x\n");
  const untracked = s.run(["72", "--dry-run"]);
  writeFileSync(join(wt, ".worktreeinclude"), "changed\n");

  const dry = s.run(["72", "--dry-run"]);
  const r = s.run(["72", "--yes", "--no-launch"]);

  assert.equal(untracked.status, 0, untracked.err);
  for (const run of [dry, r]) {
    assert.equal(run.status, 1);
    assert.match(
      run.err,
      /The issue shares the worktree .*feat\+70-refunds, which is on feat\/71-sub-one with uncommitted changes/,
    );
  }
  assert.equal(s.git(wt, "rev-parse", "--abbrev-ref", "HEAD"), ONE);
});

test("a worktree another session is using is left alone from elsewhere, and changed from inside it", () => {
  const s = family();
  s.run(["71", "--yes", "--no-launch"]);
  const wt = join(s.main, MOTHER_WT);
  s.git(
    s.main,
    "worktree",
    "lock",
    "--reason",
    `claude session issue-flow ${process.pid}`,
    wt,
  );

  const outside = s.run(["72", "--dry-run"]);
  const inside = s.run(["72", "--yes", "--no-launch"], { cwd: wt });

  assert.equal(outside.status, 0, outside.err);
  assert.match(
    outside.out,
    /Mode: {9}worktree at \.claude\/worktrees\/feat\+72-sub-two, shared by the work of #70/,
  );
  assert.equal(inside.status, 0, inside.err);
  assert.equal(s.git(wt, "rev-parse", "--abbrev-ref", "HEAD"), TWO);
  assert.equal(worktreeCount(s), 2);
});

test("a new round of an issue starts in the worktree of the round before", () => {
  const s = startSandbox();
  s.run(["214", "--yes", "--no-launch"]);
  s.world.pulls.find((pull) => pull.branch === BRANCH).state = "merged";

  const r = s.run(["214", "--yes", "--no-launch"]);

  assert.equal(r.status, 0, r.err);
  assert.match(
    r.out,
    /Mode: {9}worktree at \.claude\/worktrees\/feat\+214-odoo-refund-notice, shared by the work of #214/,
  );
  assert.equal(
    s.git(join(s.main, WT), "rev-parse", "--abbrev-ref", "HEAD"),
    `${BRANCH}-2`,
  );
  assert.equal(worktreeCount(s), 2);
  assert.equal(s.git(s.main, "branch", "--list", BRANCH), "");
});

test("when GitHub does not say the family, it warns and the issue starts in a worktree of its own", () => {
  const s = family();
  s.world.familyFails = true;

  const r = s.run(["71", "--yes", "--no-launch"]);

  assert.equal(r.status, 0, r.err);
  assert.match(
    r.err,
    /could not read from GitHub whether #71 has a mother issue or sub-issues/,
  );
  assert.equal(
    s.git(
      join(s.main, ".claude", "worktrees", "feat+71-sub-one"),
      "rev-parse",
      "--abbrev-ref",
      "HEAD",
    ),
    ONE,
  );
});

test("after the session, a merged sub-issue keeps the worktree while its mother has others open, and says how to go on", () => {
  const s = family();

  const r = s.run(["71", "--yes"], {
    input: "y\n",
    env: { FAKE_CLAUDE_MERGE: "900" },
  });

  assert.equal(r.status, 0, r.err);
  assert.match(
    r.out,
    /#70 still has open sub-issues \(#72\), which share this worktree: deleting nothing\. The next one starts in it with 'issue-flow issue start 72'/,
  );
  assert.ok(existsSync(join(s.main, MOTHER_WT)));
});

test("prune keeps the worktree while the mother has other sub-issues open, says why, and deletes it after", () => {
  const s = family();
  s.run(["71", "--yes", "--no-launch"]);
  const wt = join(s.main, MOTHER_WT);
  merge(s, ONE, 71);

  const held = s.cli(["worktree", "prune", "--yes"]);
  s.world.familyFails = true;
  const unread = s.cli(["worktree", "prune", "--yes"]);
  s.world.familyFails = false;
  s.world.issues[72].state = "closed";
  const kept = existsSync(wt);
  const gone = s.cli(["worktree", "prune", "--yes"]);

  assert.equal(held.status, 0, held.err);
  assert.match(
    held.out,
    /PR MERGED, but #70 still has open sub-issues \(#72\) that share it, not deleted: .*feat\+70-refunds/,
  );
  assert.match(held.out, /No worktrees to delete\./);
  assert.match(
    unread.out,
    /PR MERGED, but GitHub did not say whether its issue has open sub-issues to share it with, not deleted: .*feat\+70-refunds/,
  );
  assert.ok(kept);
  assert.equal(gone.status, 0, gone.err);
  assert.match(gone.out, /deleted: .*feat\+70-refunds \(feat\/71-sub-one\)/);
  assert.equal(existsSync(wt), false);
});
