/**
 * @file Reads what rules 8 to 11 of `topics check` need, for the topics the branch works
 * on, and applies them.
 */
import { basename } from "node:path";
import { CONFIG_PATH, ConfigError } from "../config-base.js";
import type { Messages } from "../messages/index.js";
import {
  checkedTopics,
  DEFAULT_TOPICS,
  type TopicsConfig,
} from "../topics-config.js";
import type { Checkout, Worked } from "../topics/check-rules.js";
import { decisionsPath } from "../topics/decisions.js";
import {
  changedFiles,
  contentOf,
  diffLines,
  filesOf,
  pathsOf,
  type Range,
} from "../topics/diff.js";
import {
  missingSources,
  newDependencies,
  packageName,
  shortcutProblems,
  unnamedChanges,
} from "../topics/diff-rules.js";
import { GitReadError, mergeBase } from "../topics/files.js";
import type { Problem } from "../topics/parse.js";
import type { Unread } from "./topics-check-reads.js";
import type { TopicsRun } from "./topics.js";

/** Every `package.json` of the repo, workspaces included. */
const PACKAGES = ":(top,glob)**/package.json";

/**
 * What each `package.json` of a ref or of the disk says.
 * @param root - The checkout.
 * @param ref - The ref, or null for the disk.
 * @param t - The messages.
 * @returns The name of each and what it depends on; one that is not JSON gives none, as
 * it is the branch's doing only if it changes it, and then that is already said.
 * @throws GitReadError if git fails.
 */
function manifests(
  root: string,
  ref: string | null,
  t: Messages,
): Array<{ name: string | null; uses: string[] }> {
  return filesOf(root, ref, t)
    .filter((path) => basename(path) === "package.json")
    .flatMap((path) => {
      const content = contentOf(root, ref, path, t) ?? "{}";

      try {
        return [
          {
            name: packageName(content),
            uses: newDependencies(null, content),
          },
        ];
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;

        return [];
      }
    });
}

/**
 * What the repo already has, so that asking for it is no news: the packages it holds, and
 * what any of them depended on when the branch started.
 * @param range - What is compared.
 * @param t - The messages.
 * @returns Their names.
 * @throws GitReadError if git fails.
 */
function knownPackages(range: Range, t: Messages): Set<string> {
  const { root, from, committed } = range;
  const before = manifests(root, from, t);
  const all = [...before, ...manifests(root, committed ? "HEAD" : null, t)];

  return new Set([
    ...all.flatMap(({ name }) => name ?? []),
    ...before.flatMap(({ uses }) => uses),
  ]);
}

/**
 * Tells whether a `package.json` cannot be read.
 * @param content - As it was, or null if it was not there.
 * @returns True if it was there and is not JSON.
 * @throws What is not a JSON error.
 */
function isBroken(content: string | null): boolean {
  try {
    if (content !== null) newDependencies(null, content);

    return false;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;

    return true;
  }
}

/**
 * What a `package.json` the branch adds or changes gains. Of one that was broken nothing
 * is new, not to stop who repairs it.
 * @param before - As it was, or null if it was not there.
 * @param now - As it is.
 * @returns The names.
 * @throws SyntaxError if it is not JSON now.
 */
function gained(before: string | null, now: string): string[] {
  // NOTE: compared with itself, it is read even so: broken still, it is said.
  return newDependencies(isBroken(before) ? now : before, now);
}

/**
 * The dependencies the branch adds that are new to the whole repo.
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

  for (const { path, before } of changedFiles(range, [PACKAGES], t)) {
    const old = before === null ? null : contentOf(root, from, before, t);
    const now = contentOf(root, committed ? "HEAD" : null, path, t);

    // NOTE: a deleted one adds nothing.
    if (now === null) continue;

    try {
      for (const name of gained(old, now)) added.add(name);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      unread.push(t.topics.diff.badPackageJson(path, error.message));
    }
  }

  if (added.size === 0) return [];
  const known = knownPackages(range, t);

  // oxlint-disable-next-line unicorn/no-array-sort -- a new array; toSorted needs ES2023
  return [...added].filter((name) => !known.has(name)).sort();
}

/**
 * The `topics` config when the branch started.
 * @param range - What is compared.
 * @param t - The messages.
 * @returns It; the default one if it was invalid, not to stop who fixes it.
 * @throws GitReadError if git fails.
 */
function startingTopics(range: Range, t: Messages): TopicsConfig {
  const content = contentOf(range.root, range.from, CONFIG_PATH, t);

  try {
    return checkedTopics(content, t);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;

    return DEFAULT_TOPICS;
  }
}

/**
 * The paths the branch changes that its decisions have to name: those of the
 * `topics.decisionPaths` it started with and of its own, so it cannot turn off its check.
 * @param range - What is compared.
 * @param run - Where the command runs.
 * @returns Them.
 * @throws ConfigError if the one of what is checked is invalid.
 */
function watchedPaths(range: Range, run: TopicsRun): string[] {
  const { root, committed } = range;
  const { t } = run.out;
  const config = contentOf(root, committed ? "HEAD" : null, CONFIG_PATH, t);
  const patterns = new Set([
    ...checkedTopics(config, t).decisionPaths,
    ...startingTopics(range, t).decisionPaths,
  ]);

  if (patterns.size === 0) return [];

  // NOTE: a pattern of folders, such as `**/migrations`, means what they hold.
  const specs = [...patterns]
    .flatMap((pattern) =>
      /[*?[]/u.test(pattern) && !pattern.endsWith("**")
        ? [pattern, `${pattern}/**`]
        : [pattern],
    )
    .map((pattern) => `:(top,glob)${pattern}`);

  return changedFiles(range, specs, t).map(({ path }) => path);
}

/**
 * What no decisions file of the topics worked on names; naming it in one is enough.
 * @param ids - The topics, the first of which takes the problems.
 * @param decisions - The decisions files, by path.
 * @param changes - The dependencies added and the paths changed.
 * @param t - The messages of the topics.
 * @returns One problem per name.
 */
// oxlint-disable-next-line eslint/max-params -- what is named and where, with the messages last as everywhere here
function unnamedByAll(
  ids: string[],
  decisions: ReadonlyMap<string, string>,
  changes: string[],
  t: Messages["topics"],
): Problem[] {
  const [first = ""] = ids;
  // NOTE: each file apart, so an open code block of one does not hide the next.
  const missing = changes.filter((change) =>
    ids.every(
      (id) =>
        unnamedChanges(id, decisions.get(decisionsPath(id)) ?? "", [change], t)
          .length > 0,
    ),
  );

  // NOTE: with no text to look in, every one of them is reported.
  return unnamedChanges(first, "", missing, t);
}

/**
 * Rules 8 and 9, reading whole the files of the lines: a split skip says why in lines the
 * diff may not show.
 * @param range - What is compared, with the base branch.
 * @param run - Where the command runs.
 * @returns What is wrong.
 * @throws GitReadError if git fails.
 */
function shortcuts(range: Range & { base: string }, run: TopicsRun): Problem[] {
  const { root, from, committed, base } = range;
  const { t } = run.out;
  const { added, removed, renamed } = diffLines(root, base, committed, t);

  /**
   * The lines of a file in a ref or on the disk.
   * @param ref - The ref, or null.
   * @param path - From the root.
   * @returns Them; none without the file.
   */
  const linesOf = (ref: string | null, path: string): string[] =>
    contentOf(root, ref, path, t)?.split(/\r?\n/u) ?? [];

  return shortcutProblems(added, t.topics, removed, {
    now: (path) => linesOf(committed ? "HEAD" : null, path),
    before: (path) => linesOf(from, renamed.get(path) ?? path),
  });
}

/**
 * Rules 8 to 10: what the branch adds.
 * @param ids - The topics worked on.
 * @param checkout - What was read.
 * @param run - Where the command runs.
 * @param read - What is compared, and where to say what was not read.
 * @param read.range - From where the branch started.
 * @param read.unread - Takes it.
 * @returns What is wrong.
 */
// oxlint-disable-next-line eslint/max-params -- what is checked and where the run reads and says things
function addedProblems(
  ids: string[],
  checkout: Checkout,
  run: TopicsRun,
  read: { range: Range & { base: string }; unread: Unread },
): Problem[] {
  const { t } = run.out;
  const { files } = checkout;
  const { range, unread } = read;
  const changes = [
    ...addedDependencies(range, t, unread),
    ...watchedPaths(range, run),
  ];

  return [
    ...shortcuts(range, run),
    ...unnamedByAll(ids, files.decisions, changes, t.topics),
  ];
}

/**
 * Rule 11 for each topic: a cited file may be one the branch deletes or renames.
 * @param ids - The topics worked on.
 * @param checkout - What was read.
 * @param run - Where the command runs.
 * @param range - What is compared.
 * @returns What is wrong.
 */
// oxlint-disable-next-line eslint/max-params -- what is checked and where the run reads and says things
function citedProblems(
  ids: string[],
  checkout: Checkout,
  run: TopicsRun,
  range: Range,
): Problem[] {
  const { t } = run.out;
  const { root, files } = checkout;
  const now = pathsOf(root, range.committed ? "HEAD" : null, t);
  const before = pathsOf(root, range.from, t);

  return ids.flatMap((id) =>
    missingSources(
      id,
      files.decisions.get(decisionsPath(id)) ?? "",
      (path) => now(path) || before(path),
      t.topics,
    ),
  );
}

/**
 * Rules 8 to 11 for the topics the branch works on. A branch without one is not stopped.
 * @param worked - The issues of topics.
 * @param checkout - What was read.
 * @param run - Where the command runs.
 * @param read - Whether only HEAD is read, against what, and where to say what was not.
 * @param read.committed - Without what is on the disk.
 * @param read.base - The base branch.
 * @param read.unread - Takes it.
 * @returns What is wrong.
 * @throws ConfigError if `topics` is invalid in what is checked.
 * @example traceProblems(worked, checkout, run, { committed: true, base: "main", unread: [] })
 */
// oxlint-disable-next-line eslint/max-params -- what is checked and where the run reads and says things
export function traceProblems(
  worked: Worked[],
  checkout: Checkout,
  run: TopicsRun,
  read: { committed: boolean; base: string; unread: Unread },
): Problem[] {
  const { t } = run.out;
  const { root, before } = checkout;
  const { committed, base, unread } = read;
  const ids = [...new Set(worked.map(({ id }) => id))];

  // NOTE: without where the branch started, that git did not give it is already said.
  if (ids.length === 0 || before === null) return [];

  try {
    const from = mergeBase(root, base, t);
    const range = { root, committed, from, base };

    return [
      ...addedProblems(ids, checkout, run, { range, unread }),
      ...citedProblems(ids, checkout, run, range),
    ];
  } catch (error) {
    if (!(error instanceof GitReadError)) throw error;
    unread.push(t.topics.check.gitUnread(error.message));

    return [];
  }
}
