/**
 * @file The rule of `topics check` about who sees each repo: the file of a topic worked in
 * another repo names it, so in a more visible one it would publish that name.
 */
import type { Checkout, Form } from "../topics/check-rules.js";
import type { Problem, Topic } from "../topics/parse.js";
import { isForeign } from "../topics/repos.js";
import { fewerSee, seenByFewest, visibilityOf } from "../topics/visibility.js";
import type { Unread } from "./topics-check-reads.js";
import type { TopicsRun } from "./topics.js";

/** What the rule found. */
export interface Published {
  problems: Problem[];
  /** What is said and never fails: the token of CI does not see another private repo. */
  warnings: string[];
}

/**
 * Finds the topics the branch writes whose repo fewer people see than this one. GitHub is
 * asked only if one of them is of another repo.
 * @param form - What the files say.
 * @param checkout - What was read.
 * @param run - Where the command runs.
 * @param unread - Where to say that the visibility of this repo was not read.
 * @returns The problems and the warnings.
 * @example (await publishedRepos(form, checkout, run, unread)).problems
 */
// oxlint-disable-next-line eslint/max-params -- what was read, and where the run reads and says things
export async function publishedRepos(
  form: Form,
  checkout: Checkout,
  run: TopicsRun,
  unread: Unread,
): Promise<Published> {
  const { repo: main, out } = run;
  const { check } = out.t.topics;
  const written = form.topics.filter(
    (topic) => checkout.changed.has(topic.path) && isForeign(topic, main),
  );

  if (written.length === 0) return { problems: [], warnings: [] };
  const here = await visibilityOf(main);

  if (here === null) {
    unread.push(check.mainVisibilityUnread(main));

    return { problems: [], warnings: [] };
  }

  // NOTE: nobody new would read a name here, whatever the other repo is.
  if (seenByFewest(here)) return { problems: [], warnings: [] };

  /**
   * The name of the repo of a topic, to compare it.
   * @param topic - One of another repo.
   * @returns Its `owner/repo`, in lower case.
   */
  const keyOf = (topic: Topic): string => (topic.repo ?? "").toLowerCase();
  const names = [...new Set(written.map(keyOf))];
  const seen = new Map(
    await Promise.all(
      names.map(async (name) => [name, await visibilityOf(name)] as const),
    ),
  );

  const found: Published = { problems: [], warnings: [] };

  for (const topic of written) {
    const { path } = topic;
    const repo = topic.repo ?? "";
    const there = seen.get(keyOf(topic)) ?? null;

    if (there === null) {
      found.warnings.push(check.visibilityUnread(repo, path));
    } else if (fewerSee(there, here)) {
      const text = check.publishesRepo(
        { repo, visibility: there },
        { repo: main, visibility: here },
      );

      found.problems.push({ place: path, text });
    }
  }

  return found;
}
