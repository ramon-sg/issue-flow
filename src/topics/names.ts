/**
 * @file How a topic is named from any repo: by its id where it is written, and as
 * `owner/name:id`, with its main repo, everywhere else.
 */
import { SLUG } from "./parse.js";

/** A topic named with its main repo. */
const NAMED = /^([\w.-]+\/[\w.-]+):([a-z0-9]+(?:-[a-z0-9]+)*)$/u;

/** Where a file is read from, and for which main repo. */
export interface Repos {
  /** The main repo, the one of the topics. */
  main: string;
  /** The one that holds the files. */
  here: string;
}

/**
 * Whether a text names a topic, by its id or with its main repo.
 * @param written - What is written.
 * @returns True if it does, whether that topic exists or not.
 * @example namesTopic("acme/widgets:list") // true
 */
export function namesTopic(written: string): boolean {
  return SLUG.test(written) || NAMED.test(written);
}

/**
 * Writes the name of a topic as the main repo does: its own by the id alone.
 * @param written - `id` or `owner/name:id`; a plain one is of the repo of the file.
 * @param repos - Where it is written; without them it stays as it is.
 * @returns The id if the topic is of the main repo; if not, `owner/name:id` with the repo
 * in lower case, as GitHub does not tell it from upper case.
 * @example nameTopic("Acme/api:x", { main: "acme/widgets", here: "acme/widgets" }) // "acme/api:x"
 */
export function nameTopic(written: string, repos: Repos | null): string {
  if (repos === null || !namesTopic(written)) return written;
  const [, named = repos.here, id = written] = NAMED.exec(written) ?? [];
  const repo = named.toLowerCase();

  return repo === repos.main.toLowerCase() ? id : `${repo}:${id}`;
}

/**
 * Whether a topic may exist: one of another main repo cannot be looked up from here.
 * @param name - As `nameTopic` gives it.
 * @param ids - The ids of the topics of the main repo.
 * @returns False only for one that is not there.
 * @example mayExist("nope", new Set(["list"])) // false
 */
export function mayExist(name: string, ids: ReadonlySet<string>): boolean {
  return ids.has(name) || NAMED.test(name);
}
