/** @file The `topics` section of `.agents/flow.json`. */
import {
  CONFIG_PATH,
  ConfigError,
  configError,
  isObject,
  onlyKeys,
} from "./config-base.js";
import type { Messages } from "./messages/index.js";

/** How the topics are checked. */
export interface TopicsConfig {
  /** Glob patterns of the paths whose changes the decisions of a topic have to name. */
  decisionPaths: string[];
}

/** Migrations and the workflows of CI. */
export const DEFAULT_TOPICS: TopicsConfig = {
  decisionPaths: ["**/migrations/**", ".github/workflows/**"],
};

/**
 * Writes a pattern as git matches it: `./` at the start is dropped, and a last `/` asks
 * for all that the folder holds. As written, both would match nothing without a word.
 * @param pattern - As written.
 * @returns It; null for what is no text, is empty or goes out of the repo.
 */
function normalized(pattern: unknown): string | null {
  if (typeof pattern !== "string") return null;
  const written = pattern.replace(/^(?:\.\/)+/u, "").replace(/\/$/u, "/**");

  return written === "" ||
    written.startsWith("/") ||
    written.split("/").includes("..")
    ? null
    : written;
}

/**
 * The `topics` section, with its defaults.
 * @param value - The section, or undefined.
 * @param t - The messages.
 * @returns It, with what it leaves out filled in.
 * @throws ConfigError if something is invalid.
 * @example topicsSection({ decisionPaths: [] }, t).decisionPaths // []
 */
export function topicsSection(value: unknown, t: Messages): TopicsConfig {
  if (value === undefined) return DEFAULT_TOPICS;
  if (!isObject(value)) throw configError(t.config.mustBeObject("topics"));
  onlyKeys(value, ["decisionPaths"], "topics", t);
  const paths = value.decisionPaths ?? DEFAULT_TOPICS.decisionPaths;

  const misspelled =
    Array.isArray(paths) &&
    paths.some(
      (path) =>
        typeof path === "string" &&
        (path !== path.trim() || path.includes("\\")),
    );

  if (misspelled) throw configError(t.config.decisionPathsSpelling);

  const written = Array.isArray(paths) ? paths.map(normalized) : [null];
  const valid = written.filter((path) => path !== null);

  if (valid.length < written.length) {
    throw configError(t.config.decisionPaths);
  }

  return { decisionPaths: valid };
}

/**
 * The `topics` section of the config of what is checked, which may not be the main
 * checkout's: a branch says which of its paths its decisions name. The rest of the file
 * is not read.
 * @param content - Its `.agents/flow.json`, or null without one.
 * @param t - The messages.
 * @returns The section.
 * @throws ConfigError if the file is not a JSON object or the section is invalid.
 * @example checkedTopics(null, t).decisionPaths.length // 2
 */
export function checkedTopics(
  content: string | null,
  t: Messages,
): TopicsConfig {
  if (content === null) return DEFAULT_TOPICS;
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch (error) {
    throw new ConfigError(
      t.config.notJson(
        CONFIG_PATH,
        error instanceof Error ? error.message : String(error),
      ),
    );
  }

  if (!isObject(raw)) {
    throw new ConfigError(t.config.notJsonObject(CONFIG_PATH));
  }

  return topicsSection(raw.topics, t);
}
