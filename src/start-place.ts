/**
 * @file Where the work of an issue happens and what `issue start` changes: the worktree or
 * the main checkout on the branch, the start commit, the push, the draft PR, the
 * assignment, the files of `.worktreeinclude`, and the cleanup after a merged PR. Ported
 * from `choose_place`, `prepare_branch`, `publish` and `after_session` in Abastio's
 * `scripts/start-issue.sh`.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import {
  assign,
  createPr,
  findPr,
  getPr,
  updatePr,
} from "@ramon-sg/github-rest";
import { confirm } from "./ask.js";
import { show } from "./banner.js";
import { fromOrigin } from "./credentials.js";
import {
  checkedOutAt,
  currentBranch,
  failure,
  git,
  gitLines,
  hasLocal,
  isClean,
  onOrigin,
  safeToDelete,
  trackOrigin,
  untracked,
  updateBase,
} from "./git.js";
import {
  bodyToPartOf,
  dirName,
  fill,
  prBody,
  prTitle,
  type StartMode,
} from "./issue-text.js";
import { forgetSession } from "./launch.js";
import type { Messages } from "./messages/index.js";
import { type Output, warn } from "./output.js";
import type { Lock } from "./session-lock.js";
import { again, StartError, type StartState } from "./start-state.js";
import { openSiblings, readFamily } from "./family.js";
import { type FamilyPlace, sharedWorktree } from "./shared-worktree.js";
import { needsStartCommit, stepPlaceOf } from "./start-summary.js";
import { teardownWorktree } from "./worktree-steps.js";
import { openPrsElsewhere } from "./work-state.js";

/** The file listing what a new worktree copies from the main checkout. */
export const WORKTREE_INCLUDE = ".worktreeinclude";

/** Characters that make a path segment a pattern. */
const GLOB = /[*?[]/;

/**
 * Where the work goes. If the branch is checked out somewhere, there; with `--branch`, in
 * the main checkout, which must be clean. Otherwise in the worktree the issue's family
 * already has (a sub-issue of the same mother, or an earlier round of the issue), which
 * changes branch and must have no uncommitted changes; and with none, in a new worktree,
 * named after the mother if the issue has one.
 * @param mainRoot - The main checkout.
 * @param branch - The branch.
 * @param branchMode - Whether `--branch` was given.
 * @param worktreesDir - The config's folder for worktrees.
 * @param t - The messages.
 * @param place - The issue's family and where the start runs; null to share nothing.
 * @returns The mode, the folder and, in a worktree that changes branch, the one it leaves.
 * @throws StartError if the place is taken.
 * @example choosePlace(root, "feat/42-x", false, ".claude/worktrees", messages("en"))
 */
export function choosePlace(
  mainRoot: string,
  branch: string,
  branchMode: boolean,
  worktreesDir: string,
  t: Messages,
  place: FamilyPlace | null = null,
): { mode: StartMode; workDir: string; from?: string } {
  const at = checkedOutAt(mainRoot, branch);
  if (at !== null) {
    const mode = at === mainRoot ? "branch" : "worktree";
    if (branchMode && mode === "worktree") {
      throw new StartError(t.start.error.branchInWorktree(branch, at));
    }

    return { mode, workDir: at };
  }

  if (branchMode) {
    if (!isClean(mainRoot)) throw new StartError(t.start.error.dirtyMain);

    return { mode: "branch", workDir: mainRoot };
  }

  const shared = place === null ? null : sharedWorktree(mainRoot, place);
  if (shared !== null) {
    if (!isClean(shared.path, false)) {
      throw new StartError(t.start.error.sharedDirty(shared.path, shared.from));
    }

    return { mode: "worktree", workDir: shared.path, from: shared.from };
  }

  const own = join(mainRoot, worktreesDir, dirName(branch));
  const named =
    place?.dir == null ? own : join(mainRoot, worktreesDir, place.dir);

  // NOTE: the mother's folder may be taken (another session works there, or it is not a
  // worktree): then the issue gets a folder of its own, as an issue without a mother does.
  const workDir = existsSync(named) ? own : named;
  if (existsSync(workDir)) {
    throw new StartError(t.start.error.dirExists(workDir, branch));
  }

  return { mode: "worktree", workDir };
}

/**
 * Runs git and stops with the message if it fails.
 * @param cwd - Where.
 * @param args - The arguments.
 * @param what - What failed, for the message.
 * @throws StartError if git fails.
 */
function mustGit(cwd: string, args: string[], what: string): void {
  const result = git(cwd, args);
  if (!result.ok) {
    throw new StartError(
      `${what}${result.err === "" ? "" : `: ${result.err}`}`,
    );
  }
}

/**
 * Leaves the branch in its place: a new worktree (from the base, or on the existing
 * branch), the family's worktree changed to it (a new branch from `origin/<base>`, never
 * from the branch it leaves), or the main checkout on it. A new branch in the main checkout
 * needs it on the base and in step with origin.
 * @param state - The start.
 * @throws StartError if git cannot, with what to run in a terminal if a sandbox stops it.
 * @example prepareBranch(state)
 */
export function prepareBranch(state: StartState): void {
  const { mainRoot, branch, base, found } = state;
  const t = state.out.t.start.error;
  if (state.mode === "worktree") {
    if (existsSync(state.workDir)) {
      if (currentBranch(state.workDir) === branch) return;
      if (!isClean(state.workDir, false)) {
        throw new StartError(
          t.sharedDirty(state.workDir, state.shared?.from ?? ""),
        );
      }

      const to =
        found === null
          ? ["--no-track", "-b", branch, `origin/${base}`]
          : hasLocal(mainRoot, branch)
            ? [branch]
            : ["--no-track", "-b", branch, `origin/${branch}`];

      mustGit(
        state.workDir,
        ["checkout", "-q", ...to],
        t.checkoutFailed(branch),
      );

      return;
    }

    // NOTE: --no-track, since tracking writes .git/config, which Claude Code's sandbox
    // forbids; publish sets the branch's upstream when it can (see trackOrigin).
    const args =
      found === null
        ? ["--no-track", "-b", branch, `origin/${base}`]
        : hasLocal(mainRoot, branch)
          ? [branch]
          : ["--no-track", "-b", branch, `origin/${branch}`];

    const result = git(mainRoot, [
      "worktree",
      "add",
      "-q",
      state.workDir,
      ...args,
    ]);

    if (!result.ok) {
      throw new StartError(
        t.worktreeFailed(result.err, again(state.options, "--yes")),
      );
    }

    return;
  }

  if (currentBranch(mainRoot) === branch) return;
  if (!isClean(mainRoot)) throw new StartError(t.dirtyMain);
  if (found !== null) {
    const args = hasLocal(mainRoot, branch)
      ? [branch]
      : ["--no-track", "-b", branch, `origin/${branch}`];

    mustGit(mainRoot, ["checkout", "-q", ...args], t.checkoutFailed(branch));

    return;
  }

  if (currentBranch(mainRoot) !== base) {
    throw new StartError(t.mainNotOnBase(base));
  }

  if (
    git(mainRoot, ["rev-list", "--count", `origin/${base}..${base}`]).out !==
    "0"
  ) {
    throw new StartError(t.baseAhead(base));
  }

  mustGit(
    mainRoot,
    ["merge", "-q", "--ff-only", `origin/${base}`],
    t.baseDiverged(base),
  );
  mustGit(mainRoot, ["checkout", "-q", "-b", branch], t.createFailed(branch));
}

/**
 * Turns into `Part of` the open PRs of other branches that closed the issue, because it
 * now has more than one branch. Never stops: a PR it cannot edit gets a warning.
 * @param state - The start.
 */
async function markOthersPartOf(state: StartState): Promise<void> {
  const { repo, number } = state.options;
  for (const other of openPrsElsewhere(state.work.prs, state.branch)) {
    try {
      const pr = await getPr(repo, other);
      if (pr === null) continue;
      const body = bodyToPartOf(pr.body, number);
      if (body !== pr.body) await updatePr(repo, other, { body });
    } catch {
      warn(state.out, state.out.t.start.warn.othersPartOf(other, number));
    }
  }
}

/**
 * The start commit, the push, the draft PR, the reopening of a closed one and the
 * assignment, as far as they are missing. The commit takes nothing staged (`--only`). It
 * runs before copying the included files and opening Claude, so the public trace is there
 * even if what follows fails.
 * @param state - The start.
 * @returns The PR's number.
 * @throws StartError if the commit, the push or the PR fail.
 * @example await publish(state)
 */
export async function publish(state: StartState): Promise<number> {
  const { workDir, branch, options } = state;
  const t = state.out.t.start;
  const commit = needsStartCommit(state);
  if (commit) {
    const message = fill(options.config.start.commitMessage, {
      number: String(options.number),
    });

    mustGit(
      workDir,
      ["commit", "-q", "--allow-empty", "--only", "-m", message],
      t.error.commitFailed,
    );
  }

  if (commit || !onOrigin(workDir, branch)) {
    const push = await fromOrigin(state.out, options.config, workDir, [
      "push",
      "-q",
      "origin",
      branch,
    ]);

    if (!push.ok) {
      throw new StartError(
        failure(t.error.pushFailed(branch), push, state.out.t),
      );
    }
  }

  if (!trackOrigin(workDir, branch)) {
    warn(state.out, untracked(branch, state.out.t));
  }

  let number = state.pr?.number ?? null;
  if (number === null) {
    const created = await createPr(options.repo, {
      head: branch,
      base: state.base,
      title: prTitle(options.config.start, options.number, state.issue.title),
      body: prBody(
        options.config.start.prBody,
        options.number,
        state.kind,
        state.issue.url,
      ),
      draft: true,
    });

    state.out.stdout(`${created.url}\n`);
    number = created.number;
    if (state.kind === "part") await markOthersPartOf(state);
  }

  if (state.pr?.state === "CLOSED") {
    await updatePr(options.repo, number, { state: "open" });
  }

  if (state.pr !== null && state.titleDrift !== null) {
    try {
      await updatePr(options.repo, number, {
        title: state.titleDrift.expected,
      });
    } catch {
      warn(state.out, t.warn.retitleFailed(number));
    }
  }

  if (state.issue.assignees.length === 0) {
    try {
      await assign(options.repo, options.number, ["@me"]);
    } catch {
      warn(state.out, t.warn.assignFailed(options.number));
    }
  }

  return number;
}

/**
 * The paths that match a pattern of `.worktreeinclude`, relative to the folder. Each
 * segment may have `*`, `?` or `[…]`, like the shell; names starting with `.` match only
 * a pattern that starts with `.`.
 * @param root - The folder.
 * @param pattern - The pattern.
 * @returns The paths that exist.
 */
function expand(root: string, pattern: string): string[] {
  let paths = [""];
  for (const segment of pattern.split("/").filter((part) => part !== "")) {
    if (!GLOB.test(segment)) {
      paths = paths
        .map((path) => join(path, segment))
        .filter((path) => existsSync(join(root, path)));
      continue;
    }

    const source = segment
      .replaceAll(/[.+^${}()|\\]/g, "\\$&")
      .replaceAll("*", ".*")
      .replaceAll("?", ".");

    const matcher = new RegExp(`^${source}$`);
    paths = paths.flatMap((path) => {
      const dir = join(root, path);
      if (!existsSync(dir)) return [];

      return readdirSync(dir)
        .filter(
          (name) =>
            matcher.test(name) &&
            (!name.startsWith(".") || segment.startsWith(".")),
        )
        .map((name) => join(path, name));
    });
  }

  return paths.filter((path) => path !== "");
}

/**
 * Copies to a new worktree the files of `.worktreeinclude` it lacks, like `claude
 * --worktree` does and `git worktree add` does not: only files git ignores (the ones a
 * checkout cannot bring, like credentials), keeping their permissions and never
 * overwriting.
 * @param from - The main checkout.
 * @param to - The worktree.
 * @param out - Where a failed copy is reported.
 * @example copyWorktreeIncludes(root, wt, out)
 */
export function copyWorktreeIncludes(
  from: string,
  to: string,
  out: Output,
): void {
  const list = join(from, WORKTREE_INCLUDE);
  if (!existsSync(list)) return;
  for (const raw of readFileSync(list, "utf8").split("\n")) {
    const pattern = raw.replace(/\r$/, "").trim();
    if (pattern === "" || pattern.startsWith("#")) continue;
    let files: string[];
    try {
      files = expand(from, pattern);
    } catch {
      warn(out, out.t.start.warn.badPattern(pattern, WORKTREE_INCLUDE));
      continue;
    }

    for (const file of files) {
      if (
        existsSync(join(to, file)) ||
        !git(from, ["check-ignore", "-q", file]).ok
      ) {
        continue;
      }

      try {
        mkdirSync(dirname(join(to, file)), { recursive: true });
        cpSync(join(from, file), join(to, file), { recursive: true });
      } catch {
        warn(out, out.t.start.warn.copyFailed(file));
      }
    }
  }
}

/** Ignored files named at most in the question before deleting a worktree. */
const MAX_LISTED = 5;

/**
 * The ignored files of a worktree, which `git worktree remove` deletes and a clean status
 * does not show: local notes, a local database, `settings.local.json`.
 * @param workDir - The worktree.
 * @returns Their paths (a folder counts once).
 */
function ignoredFiles(workDir: string): string[] {
  return gitLines(workDir, [
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--directory",
  ]);
}

/**
 * The reason not to clean up after a merged PR, or null if it can be. A worktree stays
 * while the issue's mother has other sub-issues open: the next one starts in it.
 * @param state - The start.
 * @param lock - The worktree lock.
 * @param head - The merged PR's head.
 * @returns The message, or null.
 */
function keepReason(
  state: StartState,
  lock: Lock,
  head: string,
): string | null {
  const t = state.out.t.start.say;
  if (lock.shared) return t.keepShared;
  if (!isClean(state.workDir)) return t.keepDirty(state.workDir);
  if (!safeToDelete(state.mainRoot, state.branch, head)) {
    return t.keepUnpushed(state.branch);
  }

  if (state.mode !== "worktree") return null;
  const { number, repo } = state.options;
  // NOTE: read again: the merge closed this issue, and others may have closed meanwhile.
  const family = readFamily(repo, number, state.mainRoot);
  const open = family === null ? [] : openSiblings(family, number);
  const [next] = open;
  if (family === null || next === undefined) return null;

  return t.keepFamily(
    family.head,
    open.map((sub) => `#${sub}`).join(", "),
    again({ ...state.options, number: next }),
  );
}

/**
 * After Claude: if the PR was merged and nothing would be lost, offers to delete the
 * worktree and the branch (or, in the main checkout, to go back to the base), and then
 * moves the local base forward to origin's; if not, says how to resume.
 * @param state - The start.
 * @param lock - The worktree lock (shared: another session uses it).
 * @example await afterSession(state, lock)
 */
export async function afterSession(
  state: StartState,
  lock: Lock,
): Promise<void> {
  const { out, mainRoot, branch, commonDir, base } = state;
  const t = out.t.start;
  const { config, number } = state.options;
  const pr = await findPr(state.options.repo, branch).catch(() => null);
  if (pr?.state !== "MERGED") {
    const rows: Array<[string, string]> = [[t.say.branchLabel, branch]];
    if (pr !== null) {
      rows.push([
        t.say.prLabel,
        pr.draft ? t.say.prDraftOf(pr.number) : `#${pr.number}`,
      ]);
    }

    show(
      out,
      {
        mood: "ok",
        title: t.say.saved(number),
        rows,
        next: { label: t.say.resume, command: again(state.options) },
      },
      config,
    );

    return;
  }

  if (!hasLocal(mainRoot, branch)) {
    forgetSession(commonDir, branch);
    show(
      out,
      {
        mood: "ok",
        title: t.say.merged(number),
        lines: [t.say.branchGone(branch)],
      },
      config,
    );

    return;
  }

  const reason = keepReason(state, lock, pr.head);
  if (reason !== null) {
    show(
      out,
      { mood: "ok", title: t.say.merged(number), lines: [reason] },
      config,
    );

    return;
  }

  if (state.mode === "worktree") {
    const where = relative(mainRoot, state.workDir);
    const lost = ignoredFiles(state.workDir);
    const also =
      lost.length === 0
        ? []
        : [
            t.say.ignoredToo(
              `${lost.slice(0, MAX_LISTED).join(", ")}${lost.length > MAX_LISTED ? ", …" : ""}`,
            ),
          ];

    show(
      out,
      {
        mood: "question",
        title: t.say.merged(number),
        rows: [
          [t.say.worktreeLabel, where],
          [t.say.branchLabel, branch],
        ],
        lines: also,
      },
      config,
    );
    if (!(await confirm(out, t.say.deleteWorktree))) return;
    await teardownWorktree(stepPlaceOf(state));
    mustGit(
      mainRoot,
      ["worktree", "remove", state.workDir],
      t.error.deleteWorktreeFailed(where),
    );
  } else {
    show(
      out,
      {
        mood: "question",
        title: t.say.merged(number),
        rows: [
          [t.say.baseLabel, base],
          [t.say.branchLabel, branch],
        ],
      },
      config,
    );
    if (!(await confirm(out, t.say.backToBase(base)))) return;
    mustGit(
      mainRoot,
      ["checkout", "-q", base],
      t.error.baseCheckoutFailed(base),
    );
  }

  mustGit(
    mainRoot,
    ["branch", "-q", "-D", branch],
    t.error.deleteBranchFailed(branch),
  );
  forgetSession(commonDir, branch);
  const stale = await updateBase(mainRoot, base, out.t, (args) =>
    fromOrigin(out, config, mainRoot, args),
  );

  if (stale !== null) warn(out, stale);
}
