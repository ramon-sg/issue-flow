/**
 * @file `issue-flow topics decisions <id> --json`: what was decided in a topic, read over
 * REST where it is worked: in the branch of its open PR or, without one, where its last PR
 * was merged or in the base branch.
 */
import { checkoutOf } from "../board-config.js";
import { ConfigError } from "../config-base.js";
import { loadConfig } from "../config.js";
import type { Messages } from "../messages/index.js";
import { emitJson, warn } from "../output.js";
import { decisionsPath, readDecisions } from "../topics/decisions.js";
import {
  defaultBranchOf,
  hasBranch,
  issuesOfMain,
  readFileAt,
  readPrs,
  readTopicIssues,
} from "../topics/github.js";
import type { Topic } from "../topics/parse.js";
import { printable } from "../topics/render.js";
import { isForeign } from "../topics/repos.js";
import {
  type DatedPr,
  type TopicIssue,
  topicStatuses,
} from "../topics/status.js";
import {
  DATA_VERSION,
  inEnglish,
  readTopics,
  type TopicsRun,
} from "./topics.js";

/**
 * The base branch of another repo, as its checkout in this computer configures it.
 * @param repo - `owner/repo`.
 * @param t - The messages.
 * @returns It, null without a checkout or a config that names it; or why that config
 * cannot be used.
 * @throws whatever reading the config throws that is not its content's fault.
 */
function baseThere(
  repo: string,
  t: Messages,
): { base: string | null } | { refused: string } {
  const found = checkoutOf(repo, t);

  if ("missing" in found) return { base: null };

  try {
    return { base: loadConfig(found.path, t).baseBranch };
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;

    return {
      refused: t.topics.start.other.badFlow(found.path, error.message),
    };
  }
}

/**
 * The PRs that work on a topic, as GitHub gives them.
 * @param topic - As the base branch writes it.
 * @param prs - Those of its repo.
 * @param read - The issues of its repo, as the main one writes their line.
 * @param repo - Its repo.
 * @returns Them; the ones of the status have their branch for printing only.
 */
function prsOf(
  topic: Topic,
  prs: DatedPr[],
  read: TopicIssue[],
  repo: string,
): DatedPr[] {
  // NOTE: without `others`, the topic is looked for in what is given: that of its repo.
  const status = topicStatuses([topic], read, prs, repo).get(topic.id);
  const numbers = new Set((status?.prs ?? []).map(({ number }) => number));

  return prs.filter(({ number }) => numbers.has(number));
}

/**
 * The one with the latest date.
 * @param prs - Some PRs.
 * @param date - Which date of each.
 * @returns It; undefined without any.
 */
function latest(
  prs: DatedPr[],
  date: (pr: DatedPr) => string,
): DatedPr | undefined {
  // oxlint-disable-next-line unicorn/no-array-sort -- a copy; toSorted needs ES2023
  return [...prs].sort((first, second) =>
    date(second).localeCompare(date(first)),
  )[0];
}

/** Where the work of a topic is. */
interface Work {
  repo: string;
  /** The branch of its open PR, or null without one. */
  branch: string | null;
  /** Without an open PR, where its last one was merged; null if none is known. */
  mergedInto: string | null;
}

/**
 * Finds the open PR of a topic, the one updated last if it has several, and without one the
 * branch its last PR was merged into.
 * @param topic - As the base branch writes it, with its `Repo`.
 * @param run - Where the command runs.
 * @returns It; or why it cannot be told, as something may be missing from what GitHub
 * gave.
 * @throws GitHubError if GitHub fails.
 */
async function workOf(
  topic: Topic,
  run: TopicsRun,
): Promise<Work | { refused: string }> {
  const { t } = run.out;
  const foreign = isForeign(topic, run.repo);
  const repo = foreign ? (topic.repo ?? run.repo) : run.repo;
  const [read, open] = await Promise.all([
    readTopicIssues(repo),
    readPrs(repo, "open"),
  ]);

  // NOTE: the open PR may be among those that did not come.
  if (open.truncated) return { refused: t.topics.creatable.prsCut(repo) };

  const issues = foreign ? issuesOfMain(read.issues, run.repo) : read.issues;

  if (topicStatuses([topic], issues, [], repo).get(topic.id)?.issue === null) {
    return read.truncated
      ? { refused: t.topics.creatable.issuesCut }
      : { repo, branch: null, mergedInto: null };
  }

  const current = latest(
    prsOf(topic, open.prs, issues, repo),
    (pr) => pr.updatedAt,
  );

  if (current !== undefined) {
    return { repo, branch: current.branch, mergedInto: null };
  }

  const closed = await readPrs(repo, "closed");
  // NOTE: a later merge may be among those that did not come: the base does then.
  const merged = closed.truncated
    ? undefined
    : latest(prsOf(topic, closed.prs, issues, repo), (pr) => pr.mergedAt ?? "");

  return { repo, branch: null, mergedInto: merged?.base ?? null };
}

/**
 * The base branch of the repo of a topic, as configured, or its default one.
 * @param repo - Where the topic is worked.
 * @param own - The base of this repo.
 * @param run - Where the command runs.
 * @returns It; or why the config of that repo cannot be used.
 * @throws GitHubError if GitHub does not say the default branch.
 */
async function baseOf(
  repo: string,
  own: string,
  run: TopicsRun,
): Promise<{ base: string } | { refused: string }> {
  if (repo === run.repo) return { base: own };
  const there = baseThere(repo, run.out.t);

  return "refused" in there
    ? there
    : { base: there.base ?? (await defaultBranchOf(repo)) };
}

/**
 * The branch to read the decisions of a topic from.
 * @param work - Where its work is.
 * @param own - The base of this repo.
 * @param run - Where the command runs.
 * @returns That of its open PR; without one, where its last one was merged, if it is still
 * there, or the base. Or why the config of its repo cannot be used.
 * @throws GitHubError if GitHub fails.
 */
async function refOf(
  work: Work,
  own: string,
  run: TopicsRun,
): Promise<{ base: string } | { refused: string }> {
  const { repo, branch, mergedInto } = work;

  if (branch !== null) return { base: branch };

  if (mergedInto !== null && (await hasBranch(repo, mergedInto))) {
    return { base: mergedInto };
  }

  return baseOf(repo, own, run);
}

/**
 * Takes the control characters out of a text of GitHub.
 * @param text - Of one or more lines.
 * @returns It, with its line breaks.
 */
function clean(text: string): string {
  return text.split("\n").map(printable).join("\n");
}

/**
 * Prints the decisions of a topic as data.
 * @param id - The id of the topic.
 * @param run - Where the command runs.
 * @returns 0, also without a decisions file; 1 if there is no such topic, GitHub did not
 * give everything or the config of its repo cannot be used.
 * @throws GitReadError if git fails; GitHubError if GitHub does.
 * @example await topicsDecisions("connect-mac", run)
 */
export async function topicsDecisions(
  id: string,
  run: TopicsRun,
): Promise<number> {
  const here = inEnglish(run);
  const { out } = here;
  const { t } = out;
  const { base, parsed } = await readTopics(here);
  const topic = parsed.topics.find((one) => one.id === id);

  if (topic === undefined) {
    warn(out, t.topics.creatable.unknown(id));

    return 1;
  }

  const work = await workOf(topic, here);

  if ("refused" in work) {
    warn(out, work.refused);

    return 1;
  }

  const { repo, branch } = work;
  const ref = await refOf(work, base, here);

  if ("refused" in ref) {
    warn(out, ref.refused);

    return 1;
  }

  const text = await readFileAt(repo, decisionsPath(id), ref.base);
  const decisions = readDecisions(text ?? "").map((one) => ({
    title: clean(one.title),
    risk: one.risk === null ? null : clean(one.risk),
    decidedBy: clean(one.decidedBy),
    source: clean(one.source),
    discarded: one.discarded === null ? null : clean(one.discarded),
    text: clean(one.text),
  }));

  emitJson(out, {
    dataVersion: DATA_VERSION,
    topic: id,
    source: branch === null ? "base" : "branch",
    decisions,
  });

  return 0;
}
