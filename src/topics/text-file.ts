/**
 * @file The text of a topic for the Claude that creates its issue in another repo, where
 * the files of the topics are not: a private file inside the `.git` of that repo, which is
 * there only while Claude runs.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { type Topic, TOPICS_DIR } from "./parse.js";

/** The permissions of the file: only the user's. */
const OWN_FILE = 0o600;

/** The permissions of its folder, when it is made: only the user's. */
const OWN_FOLDER = 0o700;

/** The signals that end the run and leave time to delete the file. */
const SIGNALS = ["SIGHUP", "SIGINT", "SIGTERM"] as const;

/**
 * The full text of a topic and of the README of its group, each after a comment that names
 * the repo and the file.
 * @param topic - The one to write.
 * @param files - The content of the files of the topics, by path.
 * @param main - The repo they are of, as `owner/repo`.
 * @returns What the file will hold.
 * @example topicText(topic, files, "acme/widgets").startsWith("<!-- acme/widgets: docs/")
 */
export function topicText(
  topic: Topic,
  files: ReadonlyMap<string, string>,
  main: string,
): string {
  const { path, group } = topic;
  const paths = [
    path,
    ...(group === null ? [] : [`${TOPICS_DIR}/${group}/README.md`]),
  ];

  return paths
    .map((one) => `<!-- ${main}: ${one} -->\n\n${files.get(one) ?? ""}`)
    .join("\n");
}

/**
 * Writes a file for as long as something runs. It is deleted at the end, also on an error
 * or a signal; a signal then ends this process as if it had not been caught.
 * @param file - Its path. What a killed run left there is replaced.
 * @param text - Its content.
 * @param use - What runs meanwhile; it gets whom to pass a signal to.
 * @returns What it gives.
 * @throws Error if the file cannot be written, or what `use` throws.
 * @example await withTextFile(file, text, (onSignal) => run(file, onSignal))
 */
export async function withTextFile<Result>(
  file: string,
  text: string,
  use: (
    onSignal: (stop: (signal: NodeJS.Signals) => void) => void,
  ) => Promise<Result>,
): Promise<Result> {
  let stop: ((signal: NodeJS.Signals) => void) | null = null;

  /**
   * Stops what runs, deletes the file and ends by the same signal.
   * @param signal - The one received.
   */
  const end = (signal: NodeJS.Signals): void => {
    stop?.(signal);
    rmSync(file, { force: true });
    for (const one of SIGNALS) process.off(one, end);
    process.kill(process.pid, signal);
  };

  for (const signal of SIGNALS) process.on(signal, end);
  try {
    mkdirSync(dirname(file), { recursive: true, mode: OWN_FOLDER });
    rmSync(file, { force: true });
    writeFileSync(file, text, { flag: "wx", mode: OWN_FILE });

    return await use((given) => {
      stop = given;
    });
  } finally {
    for (const signal of SIGNALS) process.off(signal, end);
    rmSync(file, { force: true });
  }
}
