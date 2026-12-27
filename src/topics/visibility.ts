/**
 * @file Who sees each repo: the issue of a topic carries its text, so it is not created
 * where more people would read it than in the repo it was planned in.
 */
import type { Messages } from "../messages/index.js";
import { ghGet } from "./github.js";

/** The visibilities of GitHub, from the fewest people to the most. */
const LEVELS = ["private", "internal", "public"];

/**
 * Asks GitHub who sees a repo.
 * @param repo - `owner/repo`.
 * @returns Its visibility, or null if it could not be read or is not a known one.
 */
async function visibilityOf(repo: string): Promise<string | null> {
  let answer: { visibility?: unknown } | null;
  try {
    answer = (await ghGet(`repos/${repo}`)) as typeof answer;
  } catch {
    return null;
  }

  const visibility = answer?.visibility;

  return typeof visibility === "string" && LEVELS.includes(visibility)
    ? visibility
    : null;
}

/**
 * Why creating an issue would publish the text of a topic to more people.
 * @param work - The repo of the issue, as `owner/repo`.
 * @param main - The one the topic is planned in.
 * @param t - What to say it with.
 * @returns The reason, or nothing if nobody new would read it.
 * @example await visibilityObstacles("acme/api", "acme/widgets", messages("es").topics)
 */
export async function visibilityObstacles(
  work: string,
  main: string,
  t: Messages["topics"],
): Promise<string[]> {
  const { creatable } = t;
  const [there, here] = await Promise.all([
    visibilityOf(work),
    visibilityOf(main),
  ]);

  if (there === null) return [creatable.visibilityUnread(work, work)];
  if (here === null) return [creatable.visibilityUnread(main, work)];

  return LEVELS.indexOf(there) > LEVELS.indexOf(here)
    ? [
        creatable.moreVisible(
          { repo: work, visibility: there },
          { repo: main, visibility: here },
        ),
      ]
    : [];
}
