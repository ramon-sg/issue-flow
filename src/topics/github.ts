/**
 * @file What the topics read from GitHub, over REST: their issues, the PRs and, in the
 * other repos of a group, the concessions.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  GitHubError,
  listIssues,
  listPrs,
  type Pr,
  type PrState,
} from "@ramon-sg/github-rest";
import { CONCESSIONS_DIR, TOPICS_DIR } from "./parse.js";
import { printable } from "./render.js";
import type { RepoRead } from "./repos.js";
import {
  ownTopicLine,
  topicOfForeignIssue,
  TOPIC_LABEL,
  type DatedPr,
  type TopicIssue,
} from "./status.js";

const run = promisify(execFile);

/** The largest answer read: a folder of many files passes the default of execFile. */
const MAX_ANSWER = 16_777_216;

/** The page of a list of GitHub, and how many are read at most, as github-rest does. */
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

/** How many files of a repo are asked for at once. */
const AT_ONCE = 8;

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

/** What is read of a PR of the list of GitHub. */
interface ListedPr {
  number: number;
  state: string;
  merged_at: string | null;
  updated_at: string;
  draft?: boolean;
  title: string;
  body: string | null;
  html_url: string;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string; repo: { full_name: string } };
}

/**
 * A PR of the list as `listPrs` of github-rest gives it, with its dates.
 * @param raw - As REST gives it.
 * @returns It.
 */
function datedPr(raw: ListedPr): DatedPr {
  const { head, base, merged_at: mergedAt } = raw;
  const closed: PrState = raw.state === "open" ? "OPEN" : "CLOSED";

  return {
    number: raw.number,
    state: mergedAt === null ? closed : "MERGED",
    draft: raw.draft ?? false,
    branch: head.ref,
    head: head.sha,
    fork:
      head.repo?.full_name.toLowerCase() !== base.repo.full_name.toLowerCase(),
    title: raw.title,
    body: raw.body ?? "",
    baseRepo: base.repo.full_name,
    url: raw.html_url,
    base: base.ref,
    updatedAt: raw.updated_at,
    mergedAt,
  };
}

/**
 * Reads the PRs of the repo, newest first. It reads them itself because
 * `listPrs` of github-rest does not give their dates.
 * @param repo - `owner/repo`.
 * @param state - Which ones; all of them by default.
 * @returns The PRs and whether the page ceiling or a failed later page cut the list short.
 * @throws GitHubError if the first page fails.
 * @example await readPrs("acme/widgets")
 */
export async function readPrs(
  repo: string,
  state: "open" | "closed" | "all" = "all",
): Promise<{ prs: DatedPr[]; truncated: boolean }> {
  const prs: DatedPr[] = [];

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const path = `repos/${repo}/pulls?state=${state}&per_page=${PAGE_SIZE}&page=${page}`;
    let listed: unknown;

    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- whether there is a next page depends on this one
      listed = await ghGet(path);
      if (listed === null) throw new Error("not found (HTTP 404)");
      if (!Array.isArray(listed)) throw new Error("no list");
    } catch (error) {
      if (page > 1) return { prs, truncated: true };
      throw new GitHubError(
        `could not list the PRs of ${repo}: ${(error as Error).message}`,
        0,
      );
    }

    prs.push(...(listed as ListedPr[]).map(datedPr));
    if (listed.length < PAGE_SIZE) return { prs, truncated: false };
  }

  return { prs, truncated: true };
}

/**
 * Keeps the issues of a repo that come from topics of another main repo, with their line as
 * that one writes it. A line without repo is of the repo's own topics.
 * @param issues - Those of the repo with the label of the topics.
 * @param main - The main one, as `owner/repo`.
 * @returns Those whose line names main.
 * @example issuesOfMain(issues, "acme/widgets")
 */
export function issuesOfMain(issues: TopicIssue[], main: string): TopicIssue[] {
  return issues.flatMap((issue) => {
    const id = topicOfForeignIssue(issue.body, main);

    return id === null ? [] : [{ ...issue, body: `Tema: \`${id}\`` }];
  });
}

/**
 * Reads what a repo that is not the main one has of the topics of the main one.
 * @param repo - The one to read, as `owner/repo`.
 * @param main - The main one, as `owner/repo`.
 * @returns Its issues of those topics, its PRs and its concessions.
 * @throws GitHubError if its issues or PRs cannot be read.
 * @example await readOtherRepo("acme/api", "acme/widgets")
 */
export async function readOtherRepo(
  repo: string,
  main: string,
): Promise<RepoRead> {
  const [listed, pulls, concessions] = await Promise.all([
    readTopicIssues(repo),
    readPrs(repo),
    readConcessionFiles(repo).then(
      (files) => ({ files, unread: null }),
      (error: unknown) => {
        if (!(error instanceof GitHubError)) throw error;

        return { files: new Map<string, string>(), unread: error.message };
      },
    ),
  ]);

  return {
    issues: issuesOfMain(listed.issues, main),
    prs: pulls.prs,
    concessions: concessions.files,
    concessionsUnread: concessions.unread,
    issuesCut: listed.truncated,
    prsCut: pulls.truncated,
  };
}

/**
 * Asks GitHub whether a repo has a label, in any case.
 * @param repo - `owner/repo`.
 * @param name - As in GitHub.
 * @returns True if it does.
 * @throws GitHubError if GitHub fails.
 * @example await hasLabel("acme/widgets", "topic")
 */
export async function hasLabel(repo: string, name: string): Promise<boolean> {
  const path = `repos/${repo}/labels/${encodeURIComponent(name)}`;

  try {
    return (await ghGet(path)) !== null;
  } catch (error) {
    throw new GitHubError(
      `could not read the labels of ${repo}: ${(error as Error).message}`,
      0,
    );
  }
}

/** What the contents API says of a file or of an entry of a folder. */
interface RawContent {
  type?: string;
  name?: string;
  encoding?: string;
  content?: string;
}

/**
 * Asks GitHub for a path of the default branch of a repo.
 * @param repo - `owner/repo`.
 * @param path - From the root, already encoded.
 * @returns The answer; null if there is nothing there.
 * @throws GitHubError if GitHub fails.
 */
async function askContents(repo: string, path: string): Promise<unknown> {
  try {
    return await ghGet(`repos/${repo}/contents/${path}`);
  } catch (error) {
    throw new GitHubError(
      `could not read ${path}: ${(error as Error).message}`,
      0,
    );
  }
}

/**
 * Asks GitHub whether a repo has topics in a branch.
 * @param repo - `owner/repo`.
 * @param base - The branch, or null for the default one.
 * @returns True if the folder of the topics is there.
 * @throws GitHubError if GitHub fails.
 * @example await hasTopicsFolder("acme/api", null)
 */
export async function hasTopicsFolder(
  repo: string,
  base: string | null,
): Promise<boolean> {
  const ref = base === null ? "" : `?ref=${encodeURIComponent(base)}`;

  return (await askContents(repo, `${TOPICS_DIR}${ref}`)) !== null;
}

/**
 * Reads the Markdown files of the concessions of a repo: one call for the folder and one
 * for each file.
 * @param repo - `owner/repo`.
 * @returns The content of each, by its path; none if there is no folder.
 * @throws GitHubError if GitHub fails or does not give the content.
 */
async function readConcessionFiles(repo: string): Promise<Map<string, string>> {
  const listed = await askContents(repo, CONCESSIONS_DIR);

  if (listed === null) return new Map();

  const names = (Array.isArray(listed) ? (listed as RawContent[]) : [])
    .filter(({ type }) => type === "file")
    .map(({ name }) => name ?? "")
    .filter((name) => name.endsWith(".md") && name !== "README.md");

  const files = new Map<string, string>();

  // NOTE: paid concessions are never deleted: a few at a time, not a `gh` for each at once.
  for (let next = 0; next < names.length; next += AT_ONCE) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one batch after another is the point
    const batch = await Promise.all(
      names.slice(next, next + AT_ONCE).map((name) => readFile(repo, name)),
    );

    for (const [path, text] of batch) files.set(path, text);
  }

  return files;
}

/**
 * Reads a concession of a repo.
 * @param repo - `owner/repo`.
 * @param name - The name of its file.
 * @returns Its path and its content.
 * @throws GitHubError if GitHub fails or does not give the content.
 */
async function readFile(repo: string, name: string): Promise<[string, string]> {
  const path = `${CONCESSIONS_DIR}/${name}`;
  const file = await askContents(
    repo,
    `${CONCESSIONS_DIR}/${encodeURIComponent(name)}`,
  );

  return [path, textOf(file, path)];
}

/**
 * The text of a file as the contents API gives it.
 * @param answer - What GitHub said of its path.
 * @param path - To name it.
 * @returns Its content.
 * @throws GitHubError if it did not come.
 */
function textOf(answer: unknown, path: string): string {
  const file = answer as RawContent | null;

  if (file?.encoding !== "base64") {
    throw new GitHubError(`could not read ${path}: no content`, 0);
  }

  return Buffer.from(file.content ?? "", "base64").toString("utf8");
}

/**
 * Asks GitHub for the default branch of a repo.
 * @param repo - `owner/repo`.
 * @returns Its name.
 * @throws GitHubError if GitHub does not say it.
 * @example await defaultBranchOf("acme/api") // "main"
 */
export async function defaultBranchOf(repo: string): Promise<string> {
  let answer: unknown;
  try {
    answer = await ghGet(`repos/${repo}`);
  } catch (error) {
    throw new GitHubError(
      `could not read ${repo}: ${(error as Error).message}`,
      0,
    );
  }

  const branch = (answer as { default_branch?: string } | null)?.default_branch;

  if (!branch) throw new GitHubError(`could not read ${repo}: not found`, 0);

  return branch;
}

/**
 * The start of the error of a branch that cannot be read.
 * @param repo - `owner/repo`.
 * @param branch - Its name, as GitHub gives it.
 * @returns It, safe to print.
 */
function unreadBranch(repo: string, branch: string): string {
  return `could not read the branch ${printable(branch)} of ${repo}`;
}

/**
 * Asks GitHub whether a repo has a branch.
 * @param repo - `owner/repo`.
 * @param branch - Its name, as GitHub gives it.
 * @returns False if GitHub does not give it.
 * @throws GitHubError if GitHub fails.
 * @example await hasBranch("acme/api", "release")
 */
export async function hasBranch(
  repo: string,
  branch: string,
): Promise<boolean> {
  try {
    const path = `repos/${repo}/branches/${encodeURIComponent(branch)}`;

    return (await ghGet(path)) !== null;
  } catch (error) {
    throw new GitHubError(
      `${unreadBranch(repo, branch)}: ${printable((error as Error).message)}`,
      0,
    );
  }
}

/**
 * Reads a file of a branch of a repo.
 * @param repo - `owner/repo`.
 * @param path - From the root, without characters a URL has to encode.
 * @param branch - The branch; a tag of the same name is not read.
 * @returns Its content; null if the branch does not have it.
 * @throws GitHubError if the file or the branch cannot be read.
 * @example await readFileAt("acme/api", "docs/a.md", "feat/12-x")
 */
export async function readFileAt(
  repo: string,
  path: string,
  branch: string,
): Promise<string | null> {
  const ref = encodeURIComponent(`refs/heads/${branch}`);
  const file = await askContents(repo, `${path}?ref=${ref}`);

  if (file !== null) return textOf(file, path);

  // NOTE: GitHub answers 404 for a missing file and for a branch it cannot give.
  if (!(await hasBranch(repo, branch))) {
    throw new GitHubError(`${unreadBranch(repo, branch)}: not found`, 0);
  }

  return null;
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
 * A REST read with `gh api`.
 * @param path - Without a leading `/`.
 * @returns The answer; null on a 404.
 * @throws Error with why, in one line, if it could not be read.
 * @example await ghGet("repos/acme/widgets")
 */
export async function ghGet(path: string): Promise<unknown> {
  try {
    const { stdout } = await run("gh", ["api", "--method", "GET", path], {
      maxBuffer: MAX_ANSWER,
    });

    return (JSON.parse(stdout) as unknown) ?? {};
  } catch (error) {
    const { stderr, message, code } = error as Error & {
      stderr?: string;
      code?: unknown;
    };

    // NOTE: the words of github-rest, which the other calls to GitHub say.
    if (code === "ENOENT") throw new Error("gh not found in PATH");
    const why = (stderr?.trim() || message).split("\n")[0] ?? "";

    if (why.includes("HTTP 404")) return null;
    throw new Error(why);
  }
}

/**
 * Asks GitHub for a PR as REST gives it.
 * @param repo - `owner/repo`.
 * @param number - As in its URL.
 * @returns The answer, empty if it was `null`; null if there is no such PR.
 * @throws GitHubError if GitHub fails or `gh` is not there.
 */
async function askPull(repo: string, number: number): Promise<RawPr | null> {
  try {
    return (await ghGet(`repos/${repo}/pulls/${number}`)) as RawPr | null;
  } catch (error) {
    throw unreadPr(number, (error as Error).message);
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
