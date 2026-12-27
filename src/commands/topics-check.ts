/**
 * @file `issue-flow topics check`: the shape of the topics and their records in the
 * checkout it runs in, and what the branch of a topic has to bring. One function per
 * rule. It writes nothing, besides the fetch of the base branch.
 *
 * A wrong "all fine" is the worst it can answer: whatever it cannot read is said, and
 * with `--strict` it fails.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fromOrigin } from "../credentials.js";
import { checkoutRoot, failure, git } from "../git.js";
import { type Output, warn } from "../output.js";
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
  pullRequests,
  type Unread,
  presentBranches,
  workedTopics,
  worksOf,
} from "./topics-check-reads.js";
import { traceProblems } from "./topics-check-traces.js";
import { today, type TopicsRun } from "./topics.js";
import { baseBranch } from "./worktree.js";

/** The format guide, where the skill of the topics is installed. */
const GUIDE = ".agents/skills/topics/format.md";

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
 * Brings the base branch and reads the checkout against it.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @param root - The top folder of the checkout it runs in.
 * @param unread - Where to say what git did not give.
 * @returns The files and what the branch changes.
 * @throws GitReadError if the files of the checkout cannot be read.
 */
async function readCheckout(
  options: CheckOptions,
  run: TopicsRun,
  root: string,
  unread: Unread,
): Promise<Checkout> {
  const { out, config } = run;
  const { t } = out;
  const base = baseBranch(config, root);
  const fetched = await fromOrigin(out, config, root, [
    "fetch",
    "-q",
    "origin",
    `+refs/heads/${base}:refs/remotes/origin/${base}`,
  ]);

  if (!fetched.ok) {
    unread.push(failure(t.topics.list.fetchFailed(base), fetched, t));
  }

  const ref = options.committed ? "HEAD" : null;
  const files = readTopicFiles(root, ref, t);

  try {
    return {
      root,
      files,
      before: readTopicFiles(root, mergeBase(root, base, t), t),
      changed: changedPaths(root, base, options.committed, t),
    };
  } catch (error) {
    if (!(error instanceof GitReadError)) throw error;
    unread.push(t.topics.check.gitUnread(error.message));

    return { root, files, before: null, changed: new Set() };
  }
}

/**
 * What the branch has to bring for the topics it works on.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @param checkout - What was read.
 * @param found - The form, and what takes what is wrong or was not read.
 * @returns The problems of the rules of the branch.
 */
async function branchProblems(
  options: CheckOptions,
  run: TopicsRun,
  checkout: Checkout,
  found: Found & { form: Form },
): Promise<Problem[]> {
  const { form, unread } = found;
  const t = run.out.t.topics;
  const { root } = checkout;
  const prOf = pullRequests(options, run, found);
  // NOTE: before looking at the changes: a branch that is not read must not pass in silence.
  const branches = await presentBranches(options, run, root, { prOf, unread });

  // NOTE: the empty branch that opens the PR brings nothing yet.
  if (checkout.changed.size === 0) return [];

  const works = await worksOf(options, root, { branches, prOf, found, t });
  const worked = await workedTopics(works, run, found);
  const closing = new Set(
    worked.filter(({ closes }) => closes).map(({ id }) => id),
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
      unread,
    }),
  ];
}

/**
 * Says what was found and, if something is wrong and the skill is there, where the format is
 * explained.
 * @param out - Where to write.
 * @param root - The checkout.
 * @param options - What was checked.
 * @param found - What is wrong, one line each with its place, and what was not read.
 * @returns The exit code.
 */
// oxlint-disable-next-line eslint/max-params -- where it writes and looks, what was asked and what was found
function report(
  out: Output,
  root: string,
  options: CheckOptions,
  found: Found,
): number {
  const { problems } = found;
  const unread = [...new Set(found.unread)];

  for (const reason of unread) warn(out, reason);
  for (const problem of problems) out.stderr(`${problem}\n`);
  if (problems.length > 0 && existsSync(join(root, GUIDE))) {
    warn(out, out.t.topics.check.guide(GUIDE));
  }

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

  const base = baseBranch(run.config, root);

  if (!hasTopics(root, options.committed, base)) return 0;

  const found: Found = { problems: [], unread: [] };
  const checkout = await readCheckout(options, run, root, found.unread);
  const form = formOf(
    checkout.files,
    checkout.changed,
    checkout.before?.marks ?? [],
    t,
  );

  const shape = options.committed
    ? ownProblems(form.problems, checkout, t)
    : form.problems;

  const branch = await branchProblems(options, run, checkout, {
    ...found,
    form,
  });

  found.problems.push(
    ...[...shape, ...branch].map(({ place, text }) => `${place}: ${text}`),
  );

  return report(out, root, options, found);
}
