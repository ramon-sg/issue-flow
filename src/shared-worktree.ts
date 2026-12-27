/**
 * @file The worktree a family of issues shares: a mother issue and its sub-issues, or the
 * rounds (`-2`, `-3`…) of one issue, work in one worktree, each on its own branch. Here is
 * which worktree that is, how it is named when it is new, and what happens to the branch it
 * leaves.
 */
import { basename } from "node:path";
import { findPr } from "@ramon-sg/github-rest";
import type { FlowConfig } from "./config.js";
import type { Family } from "./family.js";
import { git, safeToDelete, type WorktreeEntry, worktrees } from "./git.js";
import { dirName, issueOfBranch } from "./issue-text.js";
import { forgetSession } from "./launch.js";
import { proposeBranches } from "./propose.js";
import { isStale } from "./session-lock.js";

/** The folder of a `pr worktree`, which reviews a PR and is never shared. */
const PR_WORKTREE = /^pr-\d+$/;

/** A worktree of the family that the start reuses, on another branch for now. */
export interface Shared {
  /** The branch the worktree is on, which it leaves. */
  from: string;
  /** Whether that branch is deleted after the switch: its PR was merged and nothing is lost. */
  drop: boolean;
}

/** What `choosePlace` needs to share a worktree. */
export interface FamilyPlace {
  family: Family;
  /** The checkout where `issue start` runs. */
  startRoot: string;
  /** The folder name of a new worktree, the mother's; null when the issue has no mother. */
  dir: string | null;
}

/**
 * The linked worktrees on a branch of the family, except those of `pr worktree`.
 * @param mainRoot - The main checkout.
 * @param family - The family.
 * @returns The worktrees.
 */
function familyWorktrees(
  mainRoot: string,
  family: Family,
): Array<WorktreeEntry & { branch: string }> {
  return worktrees(mainRoot)
    .slice(1)
    .filter((entry): entry is WorktreeEntry & { branch: string } => {
      const issue = entry.branch === null ? null : issueOfBranch(entry.branch);

      return (
        issue !== null &&
        family.numbers.includes(issue) &&
        !PR_WORKTREE.test(basename(entry.path))
      );
    });
}

/**
 * The worktree of the family to reuse, if it has one: the one `issue start` runs in, or
 * else one no live session holds (a lock left by a process that is gone does not count).
 * A worktree another session is using is left alone, and the issue gets its own.
 * @param mainRoot - The main checkout.
 * @param place - The family and where the start runs.
 * @returns The worktree and the branch it is on, or null.
 * @example sharedWorktree(root, { family, startRoot: wt, dir: null }) // { path: wt, from: "feat/71-x" }
 */
export function sharedWorktree(
  mainRoot: string,
  place: FamilyPlace,
): { path: string; from: string } | null {
  const found = familyWorktrees(mainRoot, place.family);
  const chosen =
    found.find((entry) => entry.path === place.startRoot) ??
    found.find((entry) => entry.lock === null || isStale(entry.lock));

  return chosen === undefined
    ? null
    : { path: chosen.path, from: chosen.branch };
}

/**
 * The folder name of a family's new worktree: the mother's branch as its slug block or its
 * title names it (never Claude, so every sub-issue gets the same name), with `/` as `+`.
 * @param family - The family.
 * @param config - The repo's config.
 * @param cwd - The main checkout.
 * @returns The name, or null when the issue has no mother.
 * @example motherDir(family, config, root) // "feat+70-refunds"
 */
export function motherDir(
  family: Family,
  config: FlowConfig,
  cwd: string,
): string | null {
  if (family.mother === null) return null;
  const [proposal] = proposeBranches([family.mother], config, {
    cwd,
    namer: "title",
  }).proposals;

  return proposal === undefined ? null : dirName(proposal.branch);
}

/**
 * Whether the branch a shared worktree leaves can go: its last PR was merged and deleting
 * it loses no commit. Unknown (GitHub does not answer) counts as no.
 * @param repo - `owner/repo`.
 * @param mainRoot - The main checkout.
 * @param from - The branch.
 * @returns True if it can be deleted.
 * @example await canDrop("acme/widgets", root, "feat/71-x")
 */
export async function canDrop(
  repo: string,
  mainRoot: string,
  from: string,
): Promise<boolean> {
  const pr = await findPr(repo, from).catch(() => null);

  return pr?.state === "MERGED" && safeToDelete(mainRoot, from, pr.head);
}

/**
 * Deletes the merged branch a shared worktree just left, with its session id.
 * @param mainRoot - The main checkout.
 * @param commonDir - The shared `.git`.
 * @param from - The branch.
 * @returns False if git could not delete it.
 * @example dropBranch(root, commonDir, "feat/71-x")
 */
export function dropBranch(
  mainRoot: string,
  commonDir: string,
  from: string,
): boolean {
  if (!git(mainRoot, ["branch", "-q", "-D", from]).ok) return false;
  forgetSession(commonDir, from);

  return true;
}
