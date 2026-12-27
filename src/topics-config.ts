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
 * Tells whether git takes a value as a pattern inside the repo.
 * @param pattern - As written.
 * @returns False for what is no text, is empty or goes out of the repo.
 */
function isRelative(pattern: unknown): boolean {
  return (
    typeof pattern === "string" &&
    pattern.trim() !== "" &&
    !pattern.startsWith("/") &&
    !pattern.split("/").includes("..")
  );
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

  if (!Array.isArray(paths) || !paths.every(isRelative)) {
    throw configError(t.config.decisionPaths);
  }

  return { decisionPaths: paths as string[] };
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
