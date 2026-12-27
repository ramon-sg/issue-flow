/**
 * @file Small git queries over `spawnSync`, for starting an issue: refs, commits that are
 * not in the base, where a branch is checked out and worktree locks.
 */
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Messages } from "./messages/index.js";

/** What a git command gave. */
export interface GitResult {
  ok: boolean;
  out: string;
  err: string;
}

/** What git says when origin asked for credentials it does not have. */
const NO_CREDENTIALS =
  /terminal prompts disabled|could not read (username|password)|authentication failed|invalid username or (password|token)/i;

/** What git says when another process is writing the same ref. */
const REF_LOCKED = "cannot lock ref";

/** How many times a command that met a locked ref is repeated. */
const LOCKED_REPEATS = 5;

/**
 * Runs a git command that writes refs, such as a fetch, again while another process holds
 * the lock of one: several commands at once fetch the same `origin/<base>`. It waits a
 * little before each repeat, longer every time and partly at random, so they do not meet
 * again.
 * @param run - Runs the command once.
 * @returns The last result.
 * @example await whileRefLocked(() => git(root, ["fetch", "-q", "origin"]))
 */
export async function whileRefLocked(run: () => GitResult): Promise<GitResult> {
  let result = run();
  for (let repeat = 1; repeat <= LOCKED_REPEATS; repeat += 1) {
    if (result.ok || !result.err.includes(REF_LOCKED)) break;
    // oxlint-disable-next-line eslint/no-await-in-loop -- each repeat waits for the one before
    await sleep(100 * repeat + Math.random() * 200);
    result = run();
  }

  return result;
}

/**
 * Runs git and returns whether it worked, with its output trimmed at the end. It never asks
 * for a username and password: without credentials, a fetch or push fails instead (see
 * `failure`).
 * @param cwd - Where to run it.
 * @param args - The arguments. A fetch runs in the C locale, so its errors can be told apart.
 * @returns The result.
 * @example git("/repo", ["rev-parse", "HEAD"]).out
 */
export function git(cwd: string, args: string[]): GitResult {
  const env = {
    ...process.env,
    ...(args[0] === "fetch" ? { LC_ALL: "C" } : {}),
    GIT_TERMINAL_PROMPT: "0",
    GCM_INTERACTIVE: "never",
  };

  const run = spawnSync("git", args, { cwd, encoding: "utf8", env });

  return {
    ok: run.status === 0,
    out: (run.stdout ?? "").trimEnd(),
    err: (run.stderr ?? "").trim(),
  };
}

/**
 * Whether a git command failed because origin asked for credentials git does not have.
 * @param result - The failed command.
 * @returns True if so.
 * @example lacksCredentials(git(root, ["fetch", "origin"]))
 */
export function lacksCredentials(result: GitResult): boolean {
  return NO_CREDENTIALS.test(result.err);
}

/**
 * What failed and why: what to run if origin asked for credentials git does not have, else
 * git's own message, if it has one.
 * @param what - What failed.
 * @param result - The failed command.
 * @param t - The messages.
 * @returns The message.
 * @example failure("could not fetch origin", git(root, ["fetch", "origin"]), t)
 */
export function failure(what: string, result: GitResult, t: Messages): string {
  const why = lacksCredentials(result)
    ? t.git.noCredentials
    : result.err || result.out;

  return why === "" ? what : `${what}: ${why}`;
}

/**
 * The non-empty lines of a git command's output (none if it failed).
 * @param cwd - Where to run it.
 * @param args - The arguments.
 * @returns The lines.
 * @example gitLines("/repo", ["branch", "--format=%(refname:short)"])
 */
export function gitLines(cwd: string, args: string[]): string[] {
  const result = git(cwd, args);

  return result.ok ? result.out.split("\n").filter((line) => line !== "") : [];
}

/**
 * Whether a ref exists.
 * @param cwd - The checkout.
 * @param ref - The full ref (`refs/heads/x`).
 * @returns True if it does.
 * @example hasRef("/repo", "refs/heads/main")
 */
export function hasRef(cwd: string, ref: string): boolean {
  return git(cwd, ["rev-parse", "-q", "--verify", ref]).ok;
}

/**
 * Makes a branch track origin's of the same name, unless it already does. The upstream lives
 * in `.git/config`, which Claude Code's sandbox forbids writing, so this is the only step that
 * writes it: branches are made with `--no-track` and pushed without `-u`.
 * @param cwd - The checkout.
 * @param branch - The branch.
 * @returns True if it tracks `origin/<branch>` now; false if git could not write it.
 * @example trackOrigin("/repo", "feat/42-x")
 */
export function trackOrigin(cwd: string, branch: string): boolean {
  const upstream = git(cwd, [
    "rev-parse",
    "-q",
    "--symbolic-full-name",
    `${branch}@{u}`,
  ]);

  if (upstream.ok && upstream.out === `refs/remotes/origin/${branch}`) {
    return true;
  }

  return git(cwd, [
    "branch",
    "-q",
    `--set-upstream-to=origin/${branch}`,
    branch,
  ]).ok;
}

/**
 * The warning when a branch cannot track origin's.
 * @param branch - The branch.
 * @param t - The messages.
 * @returns The warning.
 */
export function untracked(branch: string, t: Messages): string {
  return t.git.untracked(branch);
}

/**
 * Whether the branch exists locally.
 * @param cwd - The checkout.
 * @param branch - The branch.
 * @returns True if it does.
 * @example hasLocal("/repo", "feat/42-x")
 */
export const hasLocal = (cwd: string, branch: string): boolean =>
  hasRef(cwd, `refs/heads/${branch}`);

/**
 * Whether the branch exists in origin, as of the last fetch.
 * @param cwd - The checkout.
 * @param branch - The branch.
 * @returns True if it does.
 * @example onOrigin("/repo", "feat/42-x")
 */
export const onOrigin = (cwd: string, branch: string): boolean =>
  hasRef(cwd, `refs/remotes/origin/${branch}`);

/**
 * Commits of the branch (local, or else in origin) that are not in `origin/<base>`.
 * @param cwd - The checkout.
 * @param branch - The branch.
 * @param base - The base branch.
 * @returns How many, 0 if the branch does not exist.
 * @example ownCommits("/repo", "feat/42-x", "main") // 0
 */
export function ownCommits(cwd: string, branch: string, base: string): number {
  const ref = hasLocal(cwd, branch) ? branch : `origin/${branch}`;
  const result = git(cwd, ["rev-list", "--count", `origin/${base}..${ref}`]);

  return result.ok ? Number(result.out) : 0;
}

/**
 * A path with its symlinks resolved, so paths from git and from the system compare
 * equal (on macOS `/var` is `/private/var`).
 * @param path - The path.
 * @returns The real path, or the path itself if it does not exist.
 */
function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** A worktree as `git worktree list --porcelain` gives it. */
export interface WorktreeEntry {
  path: string;
  branch: string | null;
  lock: string | null;
}

/**
 * The worktrees of the repo, the main checkout first.
 * @param cwd - Any checkout of the repo.
 * @returns Path, branch and lock reason of each.
 * @example worktrees("/repo")[0].path // "/repo"
 */
export function worktrees(cwd: string): WorktreeEntry[] {
  const found: WorktreeEntry[] = [];
  for (const line of git(cwd, ["worktree", "list", "--porcelain"]).out.split(
    "\n",
  )) {
    if (line.startsWith("worktree ")) {
      found.push({ path: real(line.slice(9)), branch: null, lock: null });
    }

    const current = found.at(-1);
    if (current === undefined) continue;
    if (line.startsWith("branch refs/heads/")) current.branch = line.slice(18);
    if (line === "locked") current.lock = "";
    if (line.startsWith("locked ")) current.lock = line.slice(7);
  }

  return found;
}

/**
 * Where the branch is checked out: the main checkout or a worktree.
 * @param cwd - Any checkout of the repo.
 * @param branch - The branch.
 * @returns The path, or null if it is not checked out.
 * @example checkedOutAt("/repo", "feat/42-x")
 */
export function checkedOutAt(cwd: string, branch: string): string | null {
  return worktrees(cwd).find((entry) => entry.branch === branch)?.path ?? null;
}

/**
 * Why the worktree is locked.
 * @param cwd - Any checkout of the repo.
 * @param path - The worktree.
 * @returns The reason (empty if it has none), or null if it is not locked.
 * @example worktreeLock("/repo", "/repo/.claude/worktrees/feat+42-x")
 */
export function worktreeLock(cwd: string, path: string): string | null {
  return (
    worktrees(cwd).find((entry) => entry.path === real(path))?.lock ?? null
  );
}

/**
 * Whether the checkout has no changes. Untracked files count unless told otherwise.
 * @param cwd - The checkout.
 * @param untracked - Whether untracked files count.
 * @returns True if it is clean.
 * @example isClean("/repo")
 */
export function isClean(cwd: string, untracked = true): boolean {
  const args = [
    "status",
    "--porcelain",
    ...(untracked ? [] : ["--untracked-files=no"]),
  ];

  const result = git(cwd, args);

  return result.ok && result.out === "";
}

/**
 * The branch the checkout is on.
 * @param cwd - The checkout.
 * @returns The branch, or null on a detached HEAD.
 * @example currentBranch("/repo") // "main"
 */
export function currentBranch(cwd: string): string | null {
  const result = git(cwd, ["symbolic-ref", "-q", "--short", "HEAD"]);

  return result.ok ? result.out : null;
}

/**
 * Where a directory's repo lives: its shared `.git` and the main checkout, the same from
 * any worktree. The main checkout is the first one git lists, which also holds in a
 * submodule or with `--separate-git-dir`, where the shared `.git` is not inside it.
 * @param cwd - A directory inside the repo.
 * @returns The common git dir and the main checkout, or null outside git.
 * @example locateRepo(process.cwd())?.mainRoot
 */
export function locateRepo(
  cwd: string,
): { commonDir: string; mainRoot: string } | null {
  const result = git(cwd, [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);

  if (!result.ok) return null;
  const commonDir = real(result.out);

  return { commonDir, mainRoot: worktrees(cwd)[0]?.path ?? dirname(commonDir) };
}

/**
 * The root of the checkout a directory is in (the main one or a worktree), with its
 * symlinks resolved like the other paths here.
 * @param cwd - A directory inside the checkout.
 * @returns The root, or null outside git.
 * @example checkoutRoot("/repo/.claude/worktrees/feat+42-x/src") // "/repo/.claude/worktrees/feat+42-x"
 */
export function checkoutRoot(cwd: string): string | null {
  const result = git(cwd, ["rev-parse", "--show-toplevel"]);

  return result.ok ? real(result.out) : null;
}

/**
 * Whether deleting the branch loses no work: all its commits are in some branch of
 * origin, or it does not go past the PR's head (the branch already deleted on GitHub, or
 * a squash merge).
 * @param cwd - The checkout.
 * @param branch - The branch.
 * @param head - The merged PR's head.
 * @returns True if it is safe.
 * @example safeToDelete("/repo", "feat/42-x", "")
 */
export function safeToDelete(
  cwd: string,
  branch: string,
  head: string,
): boolean {
  if (
    git(cwd, ["rev-list", "--count", branch, "--not", "--remotes=origin"])
      .out === "0"
  ) {
    return true;
  }

  return (
    head !== "" && git(cwd, ["merge-base", "--is-ancestor", branch, head]).ok
  );
}

/**
 * Brings `origin/<base>` and moves the local base forward to it, if nothing is lost. A base
 * not checked out anywhere moves as a ref only; one checked out is merged there with
 * `--ff-only`, and only if that checkout has no changes. A base with commits that are not in
 * origin is left alone.
 * @param mainRoot - The main checkout.
 * @param base - The base branch.
 * @param t - The messages.
 * @param fetch - Runs the fetch (git by default; `fromOrigin` to offer credentials).
 * @returns Null if it is up to date now (or there is no local base); else why it was not
 *   moved.
 * @example await updateBase("/repo", "main", t) // null
 */
export async function updateBase(
  mainRoot: string,
  base: string,
  t: Messages,
  fetch: (args: string[]) => Promise<GitResult> = async (args) =>
    git(mainRoot, args),
): Promise<string | null> {
  const remote = `refs/remotes/origin/${base}`;
  const local = `refs/heads/${base}`;
  const fetched = await fetch([
    "fetch",
    "-q",
    "origin",
    `+refs/heads/${base}:${remote}`,
  ]);

  if (!fetched.ok) {
    return lacksCredentials(fetched)
      ? `${t.git.updateFetch(base)} ${t.git.noCredentials}`
      : t.git.updateFetch(base);
  }

  if (!hasRef(mainRoot, local)) return null;
  const from = git(mainRoot, ["rev-parse", local]).out;
  const to = git(mainRoot, ["rev-parse", remote]).out;
  if (from === to) return null;
  if (!git(mainRoot, ["merge-base", "--is-ancestor", local, remote]).ok) {
    return t.git.updateAhead(base);
  }

  const at = checkedOutAt(mainRoot, base);
  if (at === null) {
    return git(mainRoot, ["update-ref", local, to, from]).ok
      ? null
      : t.git.updateMove(base);
  }

  if (!isClean(at, false)) return t.git.updateDirty(base, at);

  return git(at, ["merge", "-q", "--ff-only", remote]).ok
    ? null
    : t.git.updateMerge(base, at);
}
