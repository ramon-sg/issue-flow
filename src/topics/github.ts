/** @file What the topics read from GitHub, over REST: their issues and the PRs. */
import { listIssues, listPrs, type Pr } from "@ramon-sg/github-rest";
import { ownTopicLine, TOPIC_LABEL, type TopicIssue } from "./status.js";

/**
 * Reads the issues that came from a topic, open and closed. A topic line that names this
 * repo too is given as one of this repo, so every command reads it alike.
 * @param repo - `owner/repo`.
 * @returns Those with the label of the topics, and whether the list was cut short.
 * @throws GitHubError if GitHub fails.
 * @example await readTopicIssues("acme/widgets")
 */
export async function readTopicIssues(
  repo: string,
): Promise<{ issues: TopicIssue[]; truncated: boolean }> {
  const { issues, truncated } = await listIssues(repo, {
    state: "all",
    labels: [TOPIC_LABEL],
    limit: Number.POSITIVE_INFINITY,
  });

  return {
    truncated,
    issues: issues.map(({ number, url, state, stateReason, body, labels }) => ({
      number,
      url,
      state,
      stateReason,
      body: ownTopicLine(body, repo),
      labels: labels.map(({ name }) => name),
    })),
  };
}

/**
 * Reads the PRs of the repo, open and closed.
 * @param repo - `owner/repo`.
 * @returns The PRs and whether the list was cut short.
 * @throws GitHubError if GitHub fails.
 * @example await readPrs("acme/widgets")
 */
export function readPrs(
  repo: string,
): Promise<{ prs: Pr[]; truncated: boolean }> {
  return listPrs(repo, { state: "all", limit: Number.POSITIVE_INFINITY });
}

/** The newest open PR of a branch, the numbers of its other open ones and whether it may be missing because the list was cut. */
export interface OpenPr {
  pr: Pr | null;
  others: number[];
  cut: boolean;
}

/**
 * Finds the open PRs of branches of this repo, listing them once. Only the open ones are
 * asked for: a closed one of the same name is history, even if it is newer.
 * @param repo - `owner/repo`.
 * @returns The lookup by branch name, without refs/heads; it throws GitHubError if GitHub
 * fails.
 * @example await openPrLookup("acme/widgets")("feat/12-x")
 */
export function openPrLookup(
  repo: string,
): (branch: string) => Promise<OpenPr> {
  let listed: ReturnType<typeof listPrs> | null = null;

  return async (branch) => {
    listed ??= listPrs(repo, {
      state: "open",
      limit: Number.POSITIVE_INFINITY,
    });
    const { prs, truncated } = await listed;
    const [pr = null, ...others] = prs.filter(
      (one) => one.branch === branch && !one.fork,
    );

    return {
      pr,
      others: others.map(({ number }) => number),
      cut: pr === null && truncated,
    };
  };
}
