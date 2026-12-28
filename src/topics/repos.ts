/**
 * @file The repos of a group of topics: besides the main one, each topic with `Repo` is
 * worked in that repo, so its issues, PRs and concessions are read there. It does not call
 * GitHub: it gets how to read a repo.
 */
import { GitHubError } from "@ramon-sg/github-rest";
import type { Topic } from "./parse.js";
import type { DatedPr, TopicIssue } from "./status.js";

/** What was read of a repo that is not the main one. */
export interface RepoRead {
  /** The issues of topics of the main repo, with their line as the main repo writes it. */
  issues: TopicIssue[];
  prs: DatedPr[];
  /** The content of each file of its concessions, by its path. */
  concessions: Map<string, string>;
  /** Why the concessions could not be read; null if they could. */
  concessionsUnread: string | null;
  /** Whether the list of issues came back incomplete: one of a topic may be missing. */
  issuesCut: boolean;
  /** Whether the list of PRs came back incomplete. */
  prsCut: boolean;
}

/** A repo of the group: what was read, or why it could not be. */
export type RepoState = RepoRead | { unread: string };

/**
 * Whether a topic is worked in another repo.
 * @param topic - Whose `Repo` is compared; without one it is of the main repo.
 * @param main - The main one, as `owner/repo`.
 * @returns True if so.
 * @example isForeign({ repo: "acme/api" }, "acme/widgets") // true
 */
export function isForeign(topic: Pick<Topic, "repo">, main: string): boolean {
  return topic.repo !== null && topic.repo.toLowerCase() !== main.toLowerCase();
}

/**
 * Reads each repo of the topics that is not the main one, once and all at once. A repo
 * GitHub does not give is kept with the reason.
 * @param topics - Those of the base branch.
 * @param main - The main repo, as `owner/repo`.
 * @param read - How to read one.
 * @returns What each one gave, by its name as a topic first writes it.
 * @throws whatever `read` throws that does not come from GitHub.
 * @example await readGroupRepos(topics, "acme/widgets", (repo) => readOtherRepo(repo, "acme/widgets"))
 */
export async function readGroupRepos(
  topics: ReadonlyArray<Pick<Topic, "repo">>,
  main: string,
  read: (repo: string) => Promise<RepoRead>,
): Promise<Map<string, RepoState>> {
  const names = new Map<string, string>();

  for (const topic of topics.filter((one) => isForeign(one, main))) {
    const repo = topic.repo ?? "";
    const key = repo.toLowerCase();

    if (!names.has(key)) names.set(key, repo);
  }

  const entries = await Promise.all(
    [...names.values()].map(async (repo): Promise<[string, RepoState]> => {
      try {
        return [repo, await read(repo)];
      } catch (error) {
        if (!(error instanceof GitHubError)) throw error;

        return [repo, { unread: error.message }];
      }
    }),
  );

  return new Map(entries);
}
