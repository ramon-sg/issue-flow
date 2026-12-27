/**
 * @file What `topics check` reads to know which topics the branches work on: the branches
 * themselves, their PRs and the issues.
 */
import {
  getPr,
  GitHubError,
  type IssueView,
  viewIssue,
} from "@ramon-sg/github-rest";
import { currentBranch, git, hasRef } from "../git.js";
import type { Messages } from "../messages/index.js";
import {
  type Form,
  issueNumbers,
  type Named,
  type Work,
  type Worked,
} from "../topics/check-rules.js";
import type { Concession } from "../topics/concessions.js";
import {
  type CheckedPr,
  openPrLookup,
  readPr,
  readTopicIssues,
} from "../topics/github.js";
import {
  doneNames,
  hasTopicLabel,
  namedTopicOf,
  TOPIC_LABEL,
  topicStatuses,
} from "../topics/status.js";
import type { CheckOptions } from "./topics-check.js";
import type { TopicsRun } from "./topics.js";

/** What could not be read, and why. */
export type Unread = string[];

/** What the run has to say. */
export interface Found {
  /** One line each, with its place. */
  problems: string[];
  unread: Unread;
}

/** The PR of a branch: the one given, or its open one. */
export type PrOf = (branch: string) => Promise<CheckedPr | null>;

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
 * Looks up the PRs, each one once.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @param found - Takes the lines of what is wrong, and why something was not read.
 * @returns The lookup.
 * @example await pullRequests(options, run, found)("feat/12-x")
 */
export function pullRequests(
  options: CheckOptions,
  run: TopicsRun,
  found: Found,
): PrOf {
  const { repo, out } = run;
  const t = out.t.topics;
  const { pullRequest } = options;
  const asked = new Map<string, Promise<CheckedPr | null>>();

  /**
   * Reads the PR given.
   * @param number - The one of `--pull-request`.
   * @returns It; null if there is none or GitHub did not say.
   */
  const given = async (number: number): Promise<CheckedPr | null> => {
    const read = await answered(found.unread, t, async () => ({
      pr: await readPr(repo, number),
    }));

    if (read?.pr === null) found.problems.push(t.check.noPr(number));

    return read?.pr ?? null;
  };

  const lookup = openPrLookup(repo);

  /**
   * Finds the open PR of a branch of this repo.
   * @param branch - Its name, without refs/heads.
   * @returns It, or null.
   */
  const open = async (branch: string): Promise<CheckedPr | null> => {
    const read = await answered(found.unread, t, () => lookup(branch));

    if (read?.cut) found.unread.push(t.check.prsCut);

    return read?.pr ?? null;
  };

  return (branch) => {
    const key = pullRequest === null ? branch : "";
    const known =
      asked.get(key) ??
      (pullRequest === null ? open(branch) : given(pullRequest));

    asked.set(key, known);

    return known;
  };
}

/**
 * The branches given that are in what is read. What a branch has to bring is compared
 * with HEAD or the disk: of one that is not there, nothing can be said.
 * @param options - What is checked.
 * @param run - Where the command runs.
 * @param root - The checkout.
 * @param read - What it reads with.
 * @param read.prOf - For the head of the branch of a fork, which is nowhere else.
 * @param read.unread - Where to say which branch is not there.
 * @returns Those whose tip is HEAD or contained in it.
 * @example await presentBranches(options, run, root, { prOf, unread })
 */
export async function presentBranches(
  options: CheckOptions,
  run: TopicsRun,
  root: string,
  read: { prOf: PrOf; unread: Unread },
): Promise<string[]> {
  const t = run.out.t.topics;

  /**
   * Finds the tip of a branch: the local one, else origin's, else the head of its PR.
   * @param branch - Its name, without refs/heads.
   * @returns What names its commit, or null.
   */
  const tipOf = async (branch: string): Promise<string | null> => {
    const refs = [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`];
    const ref = refs.find((name) => hasRef(root, name));

    if (ref !== undefined) return ref;

    const pr = await read.prOf(branch);

    return pr?.branch === branch && pr.head !== "" ? pr.head : null;
  };

  const present = await Promise.all(
    options.branches.map(async (branch) => {
      const tip = await tipOf(branch);

      if (
        tip === null ||
        !git(root, ["cat-file", "-e", `${tip}^{commit}`]).ok
      ) {
        read.unread.push(t.check.branchUnknown(branch));

        return [];
      }

      if (!git(root, ["merge-base", "--is-ancestor", tip, "HEAD"]).ok) {
        read.unread.push(t.check.branchElsewhere(branch));

        return [];
      }

      return [branch];
    }),
  );

  return present.flat();
}

/**
 * The branches worked on, each with its PR.
 * @param options - What is checked.
 * @param root - The checkout.
 * @param read - What was read so far.
 * @param read.branches - The given ones that are in what is read.
 * @param read.prOf - The lookup of PRs.
 * @param read.found - Takes why something was not read.
 * @param read.t - The messages of the topics.
 * @returns The work: the given branches or, without any given, the current one or the one
 * of the given PR.
 * @example await worksOf(options, root, { branches, prOf, found, t })
 */
export async function worksOf(
  options: CheckOptions,
  root: string,
  read: {
    branches: string[];
    prOf: PrOf;
    found: Found;
    t: Messages["topics"];
  },
): Promise<Work[]> {
  const { prOf, found, t } = read;
  let { branches } = read;

  if (options.branches.length === 0) {
    const current = currentBranch(root);

    if (current !== null) {
      branches = [current];
    } else if (options.pullRequest === null) {
      found.unread.push(t.check.noBranch);
    } else {
      branches = [(await prOf(""))?.branch ?? ""];
    }
  }

  return Promise.all(
    branches.map(async (branch) => ({ branch, pr: await prOf(branch) })),
  );
}

/**
 * Reads the topic an issue came from, of this repo or of another main one: both demand the
 * same of the branch.
 * @param issue - As GitHub gives it.
 * @param run - Where the command runs.
 * @param problems - Where to say that an issue of a topic does not name it.
 * @returns The name of its topic, or null.
 */
function topicNameOf(
  issue: IssueView,
  run: TopicsRun,
  problems: string[],
): string | null {
  if (!hasTopicLabel(issue.labels.map(({ name }) => name))) return null;

  const topic = namedTopicOf(issue.body, run.repo);

  if (topic === null) {
    problems.push(
      `#${issue.number}: ${run.out.t.topics.check.noTopicLine(TOPIC_LABEL)}`,
    );
  }

  return topic;
}

/**
 * Reads one issue the branches work on. One the body of a PR names has to exist; the
 * number of a branch may be anything.
 * @param number - Of the issue.
 * @param named - How it is named.
 * @param run - Where the command runs.
 * @param found - Takes the lines of what is wrong, and why something was not read.
 * @returns It, if it is of a topic.
 */
// oxlint-disable-next-line eslint/max-params -- what names the issue, and where the run says things
async function workedTopic(
  number: number,
  named: Named,
  run: TopicsRun,
  found: Found,
): Promise<Worked[]> {
  const { repo, out } = run;
  const t = out.t.topics;
  const read = await answered(found.unread, t, async () => ({
    issue: await viewIssue(repo, number),
  }));

  if (read === null) return [];

  if (read.issue === null) {
    // NOTE: the number of a PR gives no issue either, and is nothing missing.
    const isPr =
      !named.inBody ||
      (await answered(
        found.unread,
        t,
        async () => (await getPr(repo, number)) !== null,
      ));

    if (isPr === false) found.unread.push(t.check.noIssue(number));

    return [];
  }

  const name = topicNameOf(read.issue, run, found.problems);

  if (name === null) return [];

  const { prs, closes } = named;
  const id = name.slice(name.indexOf(":") + 1);

  return [{ issue: number, id, name, prs, closes }];
}

/**
 * Reads the issues of topics that the branches work on.
 * @param works - The branches and their PRs.
 * @param run - Where the command runs.
 * @param found - Takes the lines of what is wrong, and why something was not read.
 * @returns Those issues.
 * @example await workedTopics(works, run, found)
 */
export async function workedTopics(
  works: Work[],
  run: TopicsRun,
  found: Found,
): Promise<Worked[]> {
  const worked = await Promise.all(
    [...issueNumbers(works, run.repo)].map(([number, named]) =>
      workedTopic(number, named, run, found),
    ),
  );

  return worked.flat();
}

/**
 * The topics that are done, asked only if a stub could be left to connect or a moved
 * concession waits for a topic.
 * @param closed - What the PR closes.
 * @param closed.closing - The ids of the topics it closes.
 * @param closed.moved - The concessions given another condition.
 * @param form - What the files say.
 * @param run - Where the command runs.
 * @param unread - Where to say that GitHub did not give the issues.
 * @returns Their ids; none without an answer.
 * @example await doneTopics({ closing, moved: [] }, form, run, unread)
 */
// oxlint-disable-next-line eslint/max-params -- what is closed, and where the run reads and says things
export async function doneTopics(
  closed: { closing: ReadonlySet<string>; moved: Concession[] },
  form: Form,
  run: TopicsRun,
  unread: Unread,
): Promise<Set<string>> {
  const { closing, moved } = closed;
  const { repo, out } = run;
  const t = out.t.topics;
  const concerned =
    moved.some(({ revisit }) => revisit.kind === "topic") ||
    form.stubs.some(
      ({ consumer, provider }) =>
        closing.has(consumer) || closing.has(provider),
    );

  if (!concerned) return new Set();

  const read = await answered(unread, t, () => readTopicIssues(repo));

  if (read?.truncated) unread.push(t.check.issuesCut);

  const statuses = topicStatuses(form.topics, read?.issues ?? [], [], repo);

  // NOTE: those of other main repos have no state here, only the issues of this repo.
  const elsewhere = [...doneNames(read?.issues ?? [], repo)].filter((name) =>
    name.includes(":"),
  );

  return new Set([
    ...[...statuses]
      .filter(([, { state }]) => state === "done")
      .map(([id]) => id),
    ...elsewhere,
  ]);
}
