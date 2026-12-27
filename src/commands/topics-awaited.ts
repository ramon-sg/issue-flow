/**
 * @file The topics that one of another repo waited for, for the Claude that creates its
 * issue there, which cannot ask where they were done.
 */
import type { Topic } from "../topics/parse.js";
import { fewerSee, visibilityOf } from "../topics/visibility.js";
import type { Place } from "./topics-place.js";
import { otherRepoOf } from "./topics-creatable.js";
import type { TopicsState } from "./topics.js";

/**
 * Lists the awaited topics with their repo, their state and their issue. The issue is read
 * by whoever sees the repo of the topic, so one of a repo fewer people see, or whose
 * visibility cannot be read, is left out.
 * @param topic - Whose awaited topics are listed.
 * @param place - Where it is worked, another repo.
 * @param state - What was read.
 * @param main - The main repo, as `owner/repo`; more visible than the place, or the same.
 * @returns The block, after a comment that names it, or nothing.
 * @example await awaitedText(topic, place, state, "acme/widgets")
 */
// oxlint-disable-next-line eslint/max-params -- the topic, its place, what was read and the main repo
export async function awaitedText(
  topic: Topic,
  place: Place,
  state: TopicsState,
  main: string,
): Promise<string> {
  const awaited = state.parsed.topics.filter(({ id }) =>
    topic.waitsFor.includes(id),
  );

  const asked = new Map<string, Promise<string | null>>();

  /**
   * Asks who sees a repo, once.
   * @param repo - `owner/repo`.
   * @returns Its visibility, or null if it was not read.
   */
  const ask = (repo: string): Promise<string | null> => {
    const key = repo.toLowerCase();
    const known = asked.get(key) ?? visibilityOf(repo);
    asked.set(key, known);

    return known;
  };

  /**
   * Whether the issue may name a topic of a repo.
   * @param other - The repo of the topic, or null if it is the main one.
   * @returns True if everyone who sees the issue sees that repo.
   */
  const mayName = async (other: string | null): Promise<boolean> => {
    if (other === null) return true;
    if (other.toLowerCase() === place.repo.toLowerCase()) return true;
    const [theirs, here] = await Promise.all([ask(other), ask(place.repo)]);

    return theirs !== null && here !== null && !fewerSee(theirs, here);
  };

  const lines = await Promise.all(
    awaited.map(async (one) => {
      const other = otherRepoOf(one, main);
      const status = state.statuses.get(one.id);

      if (status === undefined || !(await mayName(other))) return [];
      const url = status.issue === null ? "" : `, ${status.issue.url}`;

      return [`- \`${one.id}\`, in ${other ?? main}: ${status.state}${url}\n`];
    }),
  );

  const text = lines.flat().join("");

  return text === "" ? "" : `\n<!-- ${main}: awaited topics -->\n\n${text}`;
}
