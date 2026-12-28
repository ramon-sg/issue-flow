/**
 * @file `issue-flow topics decisions <id> --json`: what was decided in a topic, read over
 * REST where it is worked, in the branch of its open PR or, without one, in the base branch.
 */
import { checkoutOf } from "../board-config.js";
import { ConfigError } from "../config-base.js";
import { loadConfig } from "../config.js";
import type { Messages } from "../messages/index.js";
import { emitJson, warn } from "../output.js";
import { decisionsPath, readDecisions } from "../topics/decisions.js";
import {
  defaultBranchOf,
  issuesOfMain,
  readFileAt,
  readPrs,
  readTopicIssues,
} from "../topics/github.js";
import type { Topic } from "../topics/parse.js";
import { printable } from "../topics/render.js";
import { isForeign } from "../topics/repos.js";
import { topicStatuses } from "../topics/status.js";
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
 * The branch of the open PR of a topic, the one updated last if it has several.
 * @param topic - As the base branch writes it, with its `Repo`.
 * @param run - Where the command runs.
 * @returns The repo of the topic and the branch, null without an open PR; or why it cannot
 * be told, as something may be missing from what GitHub gave.
 * @throws GitHubError if GitHub fails.
 */
async function openBranch(
  topic: Topic,
  run: TopicsRun,
): Promise<{ repo: string; branch: string | null } | { refused: string }> {
  const { t } = run.out;
  const foreign = isForeign(topic, run.repo);
  const repo = foreign ? (topic.repo ?? run.repo) : run.repo;
  const [read, pulls] = await Promise.all([
    readTopicIssues(repo),
    readPrs(repo),
  ]);

  // NOTE: the open PR may be among those that did not come.
  if (pulls.truncated) return { refused: t.topics.creatable.prsCut(repo) };

  const issues = foreign ? issuesOfMain(read.issues, run.repo) : read.issues;
  // NOTE: without `others`, the topic is looked for in what is given: that of its repo.
  const status = topicStatuses([topic], issues, pulls.prs, repo).get(topic.id);

  if (status?.issue === null && read.truncated) {
    return { refused: t.topics.creatable.issuesCut };
  }

  const numbers = new Set(
    (status?.prs ?? [])
      .filter(({ state }) => state === "OPEN")
      .map(({ number }) => number),
  );

  // NOTE: the branch as GitHub gives it: the one of the status is for printing.
  const open = pulls.prs.filter(({ number }) => numbers.has(number));

  // oxlint-disable-next-line unicorn/no-array-sort -- a new array; toSorted needs ES2023
  const [last] = open.sort((first, second) =>
    second.updatedAt.localeCompare(first.updatedAt),
  );

  return { repo, branch: last?.branch ?? null };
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

  const found = await openBranch(topic, here);

  if ("refused" in found) {
    warn(out, found.refused);

    return 1;
  }

  const { repo, branch } = found;
  let ref = branch ?? (repo === here.repo ? base : null);

  if (ref === null) {
    const there = baseThere(repo, t);

    if ("refused" in there) {
      warn(out, there.refused);

      return 1;
    }

    ref = there.base ?? (await defaultBranchOf(repo));
  }

  const text = await readFileAt(repo, decisionsPath(id), ref);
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
