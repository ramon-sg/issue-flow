/**
 * @file Reads what rules 8 to 11 of `topics check` need, for the topics the branch works
 * on, and applies them.
 */
import { CONFIG_PATH } from "../config-base.js";
import type { Messages } from "../messages/index.js";
import { checkedTopics } from "../topics-config.js";
import type { Checkout, Worked } from "../topics/check-rules.js";
import { decisionsPath } from "../topics/decisions.js";
import {
  addedLines,
  changedFiles,
  contentOf,
  pathsOf,
  type Range,
} from "../topics/diff.js";
import {
  missingSources,
  newDependencies,
  shortcutProblems,
  unnamedChanges,
} from "../topics/diff-rules.js";
import { GitReadError, mergeBase } from "../topics/files.js";
import type { Problem } from "../topics/parse.js";
import type { Unread } from "./topics-check-reads.js";
import type { TopicsRun } from "./topics.js";
import { baseBranch } from "./worktree.js";

/** Every `package.json` of the repo, workspaces included. */
const PACKAGES = ":(top,glob)**/package.json";

/**
 * The dependencies the branch adds to any package. One taken out of a package and put in
 * another is moved, not added.
 * @param range - What is compared.
 * @param t - The messages.
 * @param unread - Where to say which file is not JSON.
 * @returns Their names.
 * @throws GitReadError if git fails.
 */
function addedDependencies(
  range: Range,
  t: Messages,
  unread: Unread,
): string[] {
  const { root, from, committed } = range;
  const added = new Set<string>();
  const removed = new Set<string>();

  for (const { path, before } of changedFiles(range, [PACKAGES], t)) {
    const old = before === null ? null : contentOf(root, from, before, t);
    const now = contentOf(root, committed ? "HEAD" : null, path, t);

    try {
      for (const name of newDependencies(old, now ?? "{}")) added.add(name);
      for (const name of newDependencies(now, old ?? "{}")) removed.add(name);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      unread.push(t.topics.diff.badPackageJson(path, error.message));
    }
  }

  // oxlint-disable-next-line unicorn/no-array-sort -- a new array; toSorted needs ES2023
  return [...added].filter((name) => !removed.has(name)).sort();
}

/**
 * The paths the branch changes that its decisions have to name.
 * @param range - What is compared.
 * @param run - Where the command runs.
 * @returns Them, by the `topics.decisionPaths` of what is checked.
 * @throws ConfigError if that is invalid.
 */
function watchedPaths(range: Range, run: TopicsRun): string[] {
  const { root, committed } = range;
  const { t } = run.out;
  const config = contentOf(root, committed ? "HEAD" : null, CONFIG_PATH, t);
  const { decisionPaths } = checkedTopics(config, t);

  if (decisionPaths.length === 0) return [];

  const specs = decisionPaths.map((pattern) => `:(top,glob)${pattern}`);

  return changedFiles(range, specs, t).map(({ path }) => path);
}

/**
 * Rules 8 to 10, which compare with where the branch started.
 * @param ids - The topics worked on.
 * @param checkout - What was read.
 * @param run - Where the command runs.
 * @param read - Whether only HEAD is read, and where to say what was not.
 * @param read.committed - Without what is on the disk.
 * @param read.unread - Takes it.
 * @returns What is wrong.
 */
// oxlint-disable-next-line eslint/max-params -- what is checked and where the run reads and says things
function addedProblems(
  ids: string[],
  checkout: Checkout,
  run: TopicsRun,
  read: { committed: boolean; unread: Unread },
): Problem[] {
  const { t } = run.out;
  const { root, files } = checkout;
  const { committed, unread } = read;
  const base = baseBranch(run.config, root);
  const range = { root, committed, from: mergeBase(root, base, t) };
  const decisions = ids
    .map((id) => files.decisions.get(decisionsPath(id)) ?? "")
    .join("\n\n");

  const changes = [
    ...addedDependencies(range, t, unread),
    ...watchedPaths(range, run),
  ];

  return [
    ...shortcutProblems(addedLines(root, base, committed, t), t.topics),
    ...unnamedChanges(ids[0] ?? "", decisions, changes, t.topics),
  ];
}

/**
 * Rules 8 to 11 for the topics the branch works on. A branch without one is not stopped.
 * @param worked - The issues of topics.
 * @param checkout - What was read.
 * @param run - Where the command runs.
 * @param read - Whether only HEAD is read, and where to say what was not.
 * @param read.committed - Without what is on the disk.
 * @param read.unread - Takes it.
 * @returns What is wrong.
 * @throws ConfigError if `topics` is invalid in what is checked.
 * @example traceProblems(worked, checkout, run, { committed: true, unread: [] })
 */
// oxlint-disable-next-line eslint/max-params -- what is checked and where the run reads and says things
export function traceProblems(
  worked: Worked[],
  checkout: Checkout,
  run: TopicsRun,
  read: { committed: boolean; unread: Unread },
): Problem[] {
  const { t } = run.out;
  const { root, files, before } = checkout;
  const ids = [...new Set(worked.map(({ id }) => id))];

  // NOTE: without where the branch started, that git did not give it is already said.
  if (ids.length === 0 || before === null) return [];

  try {
    const exists = pathsOf(root, read.committed ? "HEAD" : null, t);

    return [
      ...addedProblems(ids, checkout, run, read),
      ...ids.flatMap((id) =>
        missingSources(
          id,
          files.decisions.get(decisionsPath(id)) ?? "",
          exists,
          t.topics,
        ),
      ),
    ];
  } catch (error) {
    if (!(error instanceof GitReadError)) throw error;
    read.unread.push(t.topics.check.gitUnread(error.message));

    return [];
  }
}
