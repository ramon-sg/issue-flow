/**
 * @file `issue-flow topics check`: the shape of the topics and their records in the
 * checkout it runs in, and what the branch of a topic has to bring. One function per
 * rule. It writes nothing, besides the fetch of the base branch: that of the PR given, or
 * the configured one.
 *
 * A wrong "all fine" is the worst it can answer: whatever it cannot read is said, and
 * with `--strict` it fails.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fromOrigin } from "../credentials.js";
import { checkoutRoot, failure, git } from "../git.js";
import { warn } from "../output.js";
import {
  type Checkout,
  concessionsOwed,
  decisionsBrought,
  type Form,
  formOf,
  movedConcessions,
  ownProblems,
  stubsLeft,
} from "../topics/check-rules.js";
import {
  changedPaths,
  GitReadError,
  mergeBase,
  readTopicFiles,
} from "../topics/files.js";
import { type Problem, TOPICS_DIR } from "../topics/parse.js";
import {
  doneTopics,
  type Found,
  type PrOf,
  pullRequests,
  type Unread,
  presentBranches,
  workedTopics,
  worksOf,
} from "./topics-check-reads.js";
import { publishedRepos } from "./topics-check-visibility.js";
import { traceProblems } from "./topics-check-traces.js";
import { showProblems, today, type TopicsRun } from "./topics.js";
import { baseBranch } from "./worktree.js";

/** What is checked and how strictly. */
export interface CheckOptions {
  /** Read HEAD and not the disk: what is about to be pushed. */
  committed: boolean;
  /** Fail, instead of warning, when git or GitHub cannot be read. */
  strict: boolean;
  /** A PR whose body also names the issues worked on; the one of the branch if null. */
  pullRequest: number | null;
  /** The branches worked on; the current one if none. */
  branches: string[];
}

/**
 * Whether there are topics to check: in what is read or, so that deleting the folder does
 * not turn the check off, in the base branch as last fetched.
 * @param root - The checkout.
 * @param committed - Whether HEAD is read.
 * @param base - The base branch.
 * @returns False without the folder in both.
 */
function hasTopics(root: string, committed: boolean, base: string): boolean {
  /**
   * Whether a ref has the folder.
   * @param ref - Where to look: a commit or a branch.
   * @returns True if it does.
   */
  const inRef = (ref: string): boolean =>
    git(root, ["cat-file", "-e", `${ref}:${TOPICS_DIR}`]).ok;

  const read = committed ? inRef("HEAD") : existsSync(join(root, TOPICS_DIR));

  return read || inRef(`refs/remotes/origin/${base}`);
}

/**
 * The branch this one is compared with. With a PR it is the PR's, as the branch being
 * checked could name itself in its config and turn its check off.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @param root - The checkout.
 * @param read - What it reads with.
 * @param read.prOf - For the PR given.
 * @param read.unread - Where to say that the configured one is used instead.
 * @returns The branch.
 */
async function comparedBase(
  options: CheckOptions,
  run: TopicsRun,
  root: string,
  read: { prOf: PrOf; unread: Unread },
): Promise<string> {
  if (options.pullRequest === null) return baseBranch(run.config, root);
  const given = (await read.prOf(""))?.base;

  if (given !== undefined) return given;
  const base = baseBranch(run.config, root);

  read.unread.push(run.out.t.topics.check.baseUnread(base));

  return base;
}

/**
 * Brings the base branch.
 * @param run - Where the command runs.
 * @param root - The checkout.
 * @param base - The base branch.
 * @param unread - Where to say that origin did not give it.
 */
async function fetchBase(
  run: TopicsRun,
  root: string,
  base: string,
  unread: Unread,
): Promise<void> {
  const { out, config } = run;
  const { t } = out;
  const fetched = await fromOrigin(out, config, root, [
    "fetch",
    "-q",
    "origin",
    `+refs/heads/${base}:refs/remotes/origin/${base}`,
  ]);

  if (!fetched.ok) {
    unread.push(failure(t.topics.list.fetchFailed(base), fetched, t));
  }
}

/**
 * Reads the checkout against the base branch.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @param root - The top folder of the checkout it runs in.
 * @param read - What it compares with.
 * @param read.base - The base branch.
 * @param read.unread - Where to say what git did not give.
 * @returns The files and what the branch changes.
 * @throws GitReadError if the files of the checkout cannot be read.
 */
// oxlint-disable-next-line eslint/max-params -- what is checked and where the run reads and says things
function readCheckout(
  options: CheckOptions,
  run: TopicsRun,
  root: string,
  read: { base: string; unread: Unread },
): Checkout {
  const { t } = run.out;
  const { base, unread } = read;
  const ref = options.committed ? "HEAD" : null;
  const files = readTopicFiles(root, ref, t);
  const repos = { main: run.repo, here: run.repo };

  try {
    return {
      root,
      repos,
      files,
      before: readTopicFiles(root, mergeBase(root, base, t), t),
      changed: changedPaths(root, base, options.committed, t),
    };
  } catch (error) {
    if (!(error instanceof GitReadError)) throw error;
    unread.push(t.topics.check.gitUnread(error.message));

    return { root, repos, files, before: null, changed: new Set() };
  }
}

/**
 * What the branch has to bring for the topics it works on.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @param checkout - What was read.
 * @param found - The form, the base, the PRs, and what takes what is wrong or was not read.
 * @returns The problems of the rules of the branch.
 */
async function branchProblems(
  options: CheckOptions,
  run: TopicsRun,
  checkout: Checkout,
  found: Found & { form: Form; base: string; prOf: PrOf },
): Promise<Problem[]> {
  const { form, unread, base, prOf } = found;
  const t = run.out.t.topics;
  const { root } = checkout;
  // NOTE: before looking at the changes: a branch that is not read must not pass in silence.
  const branches = await presentBranches(options, run, root, { prOf, unread });

  // NOTE: the empty branch that opens the PR brings nothing yet.
  if (checkout.changed.size === 0) return [];

  const works = await worksOf(options, root, { branches, prOf, found, t });
  const worked = await workedTopics(works, run, found);
  const closing = new Set(
    worked.filter(({ closes }) => closes).map(({ name }) => name),
  );

  const moved = movedConcessions(closing, form, checkout, t);
  const done = await doneTopics(
    { closing, moved: moved.map(({ now }) => now) },
    form,
    run,
    unread,
  );

  const closed = { closing, done, today: today() };

  return [
    ...decisionsBrought(worked, checkout, t),
    ...stubsLeft(form.stubs, closing, done, t),
    ...concessionsOwed(closed, form, checkout, t),
    ...traceProblems(worked, checkout, run, {
      committed: options.committed,
      base,
      unread,
    }),
  ];
}

/**
 * Says what was found.
 * @param run - Where the command runs.
 * @param options - What was checked.
 * @param found - What is wrong, one line each with its place, and what was not read.
 * @returns The exit code.
 */
function report(run: TopicsRun, options: CheckOptions, found: Found): number {
  const { out } = run;
  const { problems } = found;
  const unread = [...new Set(found.unread)];

  for (const reason of unread) warn(out, reason);
  showProblems(problems, run);

  return problems.length > 0 || (options.strict && unread.length > 0) ? 1 : 0;
}

/**
 * `topics check [--committed] [--strict] [--pull-request <n>] [<branch>...]`: the shape of
 * the topics of this checkout and what the branch of a topic has to bring.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @returns 0 if fine, also without topics; 1 with problems or, with `--strict`, if git or
 * GitHub could not be read.
 * @throws GitReadError outside git, or if the files cannot be read.
 * @example await topicsCheck({ committed: true, strict: false, pullRequest: null, branches: [] }, run)
 */
export async function topicsCheck(
  options: CheckOptions,
  run: TopicsRun,
): Promise<number> {
  const { out } = run;
  const t = out.t.topics;
  const root = checkoutRoot(run.cwd);

  if (root === null) {
    throw new GitReadError(out.t.worktree.insideCheckout);
  }

  const found: Found = { problems: [], unread: [] };
  const { unread } = found;
  const prOf = pullRequests(options, run, found);
  const base = await comparedBase(options, run, root, { prOf, unread });
  // NOTE: the base of a PR may not be in the clone yet, and it says if there are topics.
  const early = options.pullRequest !== null;

  if (early) await fetchBase(run, root, base, unread);

  // NOTE: what was not read is said even with nothing to check.
  if (!hasTopics(root, options.committed, base)) {
    return report(run, options, found);
  }

  if (!early) await fetchBase(run, root, base, unread);
  const checkout = readCheckout(options, run, root, { base, unread });
  const form = formOf(
    checkout.files,
    checkout.changed,
    checkout.before?.marks ?? [],
    t,
    checkout.repos,
  );

  const shape = options.committed
    ? ownProblems(form.problems, checkout, t)
    : form.problems;

  const branch = await branchProblems(options, run, checkout, {
    ...found,
    form,
    base,
    prOf,
  });

  const published = await publishedRepos(form, checkout, run, unread);

  for (const warning of published.warnings) warn(out, warning);
  found.problems.push(
    ...[...shape, ...published.problems, ...branch].map(
      ({ place, text }) => `${place}: ${text}`,
    ),
  );

  return report(run, options, found);
}
