/** @file What the topics read from GitHub, over REST: their issues and the PRs. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  GitHubError,
  listIssues,
  listPrs,
  type Pr,
} from "@ramon-sg/github-rest";
import { ownTopicLine, TOPIC_LABEL, type TopicIssue } from "./status.js";

const run = promisify(execFile);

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

/**
 * What the check uses of a PR; `base`, the branch it goes into, comes only with the one
 * asked for by number.
 */
export type CheckedPr = Pick<Pr, "number" | "branch" | "head" | "body"> & {
  base?: string;
};

/** What is read of the answer of GitHub. */
interface RawPr {
  body?: string | null;
  head?: { ref?: string; sha?: string };
  base?: { ref?: string };
}

/**
 * The error of the read of a PR.
 * @param number - As in its URL.
 * @param why - What happened.
 * @returns It.
 */
const unreadPr = (number: number, why: string): GitHubError =>
  new GitHubError(`could not read PR #${number}: ${why}`, 0);

/**
 * Asks GitHub for a PR as REST gives it.
 * @param repo - `owner/repo`.
 * @param number - As in its URL.
 * @returns The answer, empty if it was `null`; null if there is no such PR.
 * @throws GitHubError if GitHub fails or `gh` is not there.
 */
async function askPull(repo: string, number: number): Promise<RawPr | null> {
  const path = `repos/${repo}/pulls/${number}`;

  try {
    const { stdout } = await run("gh", ["api", "--method", "GET", path]);

    return (JSON.parse(stdout) as RawPr | null) ?? {};
  } catch (error) {
    const { stderr, message, code } = error as Error & {
      stderr?: string;
      code?: unknown;
    };

    // NOTE: the words of github-rest, which the other calls to GitHub say.
    if (code === "ENOENT") throw unreadPr(number, "gh not found in PATH");
    const why = (stderr?.trim() || message).split("\n")[0] ?? "";

    if (why.includes("HTTP 404")) return null;
    throw unreadPr(number, why);
  }
}

/**
 * Reads one PR with its base branch, which `getPr` of github-rest does not give.
 * @param repo - `owner/repo`.
 * @param number - As in its URL.
 * @returns It, or null if there is none.
 * @throws GitHubError if GitHub fails or does not say its base.
 * @example (await readPr("acme/widgets", 7))?.base // "main"
 */
export async function readPr(
  repo: string,
  number: number,
): Promise<(CheckedPr & { base: string }) | null> {
  const raw = await askPull(repo, number);

  if (raw === null) return null;
  const base = raw.base?.ref ?? "";

  if (base === "") throw unreadPr(number, "no base branch");

  return {
    number,
    base,
    branch: raw.head?.ref ?? "",
    head: raw.head?.sha ?? "",
    body: raw.body ?? "",
  };
}
