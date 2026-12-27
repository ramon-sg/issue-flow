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
import {
  findPr,
  getPr,
  GitHubError,
  type IssueView,
  viewIssue,
} from "@ramon-sg/github-rest";
import { fromOrigin } from "../credentials.js";
import { checkoutRoot, currentBranch, failure, git } from "../git.js";
import type { Messages } from "../messages/index.js";
import { type Output, warn } from "../output.js";
import {
  type Checkout,
  concessionsOwed,
  decisionsBrought,
  type Form,
  formOf,
  issueNumbers,
  ownProblems,
  stubsLeft,
  type Work,
  type Worked,
} from "../topics/check-rules.js";
import {
  changedPaths,
  GitReadError,
  mergeBase,
  readTopicFiles,
} from "../topics/files.js";
import { readTopicIssues } from "../topics/github.js";
import { type Problem, TOPICS_DIR } from "../topics/parse.js";
import { TOPIC_LABEL, topicOfIssue, topicStatuses } from "../topics/status.js";
import type { TopicsRun } from "./topics.js";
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

/** The line of an issue that comes from a topic of another main repo. */
const FOREIGN_LINE = /^Tema:[ \t]*`([\w.-]+\/[\w.-]+:[a-z0-9-]+)`[ \t]*\r?$/mu;

/** What could not be read, and why. */
type Unread = string[];

/** What the run has to say. */
interface Found {
  /** One line each, with its place. */
  problems: string[];
  unread: Unread;
}

/**
 * Whether the checkout has topics, in what is read.
 * @param root - The checkout.
 * @param committed - Whether HEAD is read.
 * @returns False without the folder.
 */
function hasTopics(root: string, committed: boolean): boolean {
  return committed
    ? git(root, ["cat-file", "-e", `HEAD:${TOPICS_DIR}`]).ok
    : existsSync(join(root, TOPICS_DIR));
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
 * Asks GitHub, and keeps why it did not answer.
 * @param unread - Where to say it.
 * @param t - The messages of the topics.
 * @param ask - The call.
 * @returns What it gave, or null without an answer.
 */
async function answered<Result>(
  unread: Unread,
  t: Messages["topics"],
  ask: () => Promise<Result>,
): Promise<Result | null> {
  try {
    return await ask();
  } catch (error) {
    if (!(error instanceof GitHubError)) throw error;
    unread.push(t.check.githubUnread(error.message));

    return null;
  }
}

/**
 * The branches worked on, each with its PR: the one given, or its open one.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @param root - The checkout.
 * @param found - Takes the lines of what is wrong, and why something was not read.
 * @returns The work; without a branch, the one of the given PR.
 */
async function worksOf(
  options: CheckOptions,
  run: TopicsRun,
  root: string,
  found: Found,
): Promise<Work[]> {
  const { repo, out } = run;
  const t = out.t.topics;
  const { pullRequest } = options;
  const current = currentBranch(root);
  const named =
    options.branches.length > 0
      ? options.branches
      : [current].filter((branch) => branch !== null);

  if (pullRequest !== null) {
    const unread = found.unread.length;
    const pr = await answered(found.unread, t, () => getPr(repo, pullRequest));

    // NOTE: nothing new unread means GitHub answered that there is no such PR.
    if (pr === null && found.unread.length === unread) {
      found.problems.push(t.check.noPr(pullRequest));
    }

    const branches = named.length > 0 ? named : [pr?.branch ?? ""];

    return branches.map((branch) => ({ branch, pr }));
  }

  if (named.length === 0) found.unread.push(t.check.noBranch);

  return Promise.all(
    named.map(async (branch) => {
      const pr = await answered(found.unread, t, () => findPr(repo, branch));

      // NOTE: a closed or merged PR of a branch of the same name is history.
      return { branch, pr: pr?.state === "OPEN" ? pr : null };
    }),
  );
}

/**
 * Keeps the issues that came from a topic of this repo, which are the ones that demand
 * something.
 * @param issue - As GitHub gives it.
 * @param run - Where the command runs.
 * @param problems - Where to say that an issue of a topic does not name it.
 * @returns The id of its topic, or null.
 */
function topicIdOf(
  issue: IssueView | null,
  run: TopicsRun,
  problems: string[],
): string | null {
  const { out } = run;
  const { check } = out.t.topics;

  if (!issue?.labels.some(({ name }) => name === TOPIC_LABEL)) return null;

  const id = topicOfIssue(issue.body);

  if (id !== null) return id;

  const foreign = FOREIGN_LINE.exec(issue.body)?.[1];

  if (foreign === undefined) {
    problems.push(`#${issue.number}: ${check.noTopicLine(TOPIC_LABEL)}`);
  } else {
    warn(out, check.foreignTopic(issue.number, foreign));
  }

  return null;
}

/**
 * Reads the issues of topics that the branches work on.
 * @param works - The branches and their PRs.
 * @param run - Where the command runs.
 * @param found - Takes the lines of what is wrong, and why something was not read.
 * @returns Those issues.
 */
async function workedTopics(
  works: Work[],
  run: TopicsRun,
  found: Found,
): Promise<Worked[]> {
  const { repo, out } = run;
  const worked = await Promise.all(
    [...issueNumbers(works, repo)].map(async ([number, work]) => {
      const issue = await answered(found.unread, out.t.topics, () =>
        viewIssue(repo, number),
      );

      const id = topicIdOf(issue, run, found.problems);

      return id === null ? [] : [{ issue: number, id, ...work }];
    }),
  );

  return worked.flat();
}

/**
 * The topics that are done, asked only if a stub could be left to connect.
 * @param closing - The ids of the topics the PR closes.
 * @param form - What the files say.
 * @param run - Where the command runs.
 * @param unread - Where to say that GitHub did not give the issues.
 * @returns Their ids; none without an answer.
 */
async function doneTopics(
  closing: ReadonlySet<string>,
  form: Form,
  run: TopicsRun,
  unread: Unread,
): Promise<Set<string>> {
  const { repo, out } = run;
  const t = out.t.topics;
  const concerned = form.stubs.some(
    ({ consumer, provider }) => closing.has(consumer) || closing.has(provider),
  );

  if (!concerned) return new Set();

  const read = await answered(unread, t, () => readTopicIssues(repo));

  if (read?.truncated) unread.push(t.check.issuesCut);

  const statuses = topicStatuses(form.topics, read?.issues ?? [], [], repo);

  return new Set(
    [...statuses].filter(([, { state }]) => state === "done").map(([id]) => id),
  );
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

  // NOTE: the empty branch that opens the PR brings nothing yet.
  if (checkout.changed.size === 0) return [];

  const works = await worksOf(options, run, checkout.root, found);
  const worked = await workedTopics(works, run, found);
  const closing = new Set(
    worked.filter(({ closes }) => closes).map(({ id }) => id),
  );

  const done = await doneTopics(closing, form, run, unread);

  return [
    ...decisionsBrought(worked, checkout, t),
    ...stubsLeft(form.stubs, closing, done, t),
    ...concessionsOwed(closing, form, checkout, t),
  ];
}

/**
 * Says what was found.
 * @param out - Where to write.
 * @param options - What was checked.
 * @param found - What is wrong, one line each with its place, and what was not read.
 * @returns The exit code.
 */
function report(out: Output, options: CheckOptions, found: Found): number {
  const { problems } = found;
  const unread = [...new Set(found.unread)];

  for (const reason of unread) warn(out, reason);
  for (const problem of problems) out.stderr(`${problem}\n`);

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

  if (!hasTopics(root, options.committed)) return 0;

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

  return report(out, options, found);
}
