/**
 * @file How `apply` moves the lines `topics setup` left to another runner and version: only
 * the command of our lines changes, and every other byte stays.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Runner } from "@ramon-sg/runner";
import type { Messages } from "../messages/index.js";
import { PACKAGE, SetupError } from "../setup-files.js";
import {
  linkIn,
  OUR_LINE,
  ourLines,
  readOptional,
  topicsPaths,
  WORKFLOW_PATH,
  workflowText,
} from "./setup-files.js";

/** The command of a runner, with its flags, right before the package. */
const RUNNER_COMMAND =
  /(?<![\w./-])(?:bunx|bun x|npx)(?:[ \t]+-[\w-]+)*(?=[ \t]+["']?$)/u;

/** A runner's command that can be changed for the other runner's: no flags but its own. */
const PLAIN_COMMAND = /^(?:(?:bunx|bun x)(?: --bun)?|npx(?: --yes| -y)?)$/u;

/** A file moved to another runner and version. */
interface Repinned {
  text: string;
  /**
   * What the person has to look at: the setup step of an edited workflow, or a command of
   * the other runner that was left as it was.
   */
  review: "setup" | "command" | null;
  /** What a line has in place of a version, such as a variable: that line stays. */
  unpinned: string[];
}

/** One line of ours in a text. */
type Line = ReturnType<typeof ourLines>[number];

/**
 * Moves the command of one line.
 * @param text - The content.
 * @param line - Where its version is.
 * @param to - What the line has to run.
 * @param to.runner - The repo's runner.
 * @param to.version - Which issue-flow.
 * @param to.bun - How this file calls Bun.
 * @returns The new content and what to look at.
 */
function moveLine(
  text: string,
  line: Line,
  to: { runner: Runner; version: string; bun: string },
): { text: string; review: Repinned["review"]; switched: boolean } {
  const before = text.slice(0, line.start - PACKAGE.length - 1);
  const lineStart = before.lastIndexOf("\n") + 1;
  const found = RUNNER_COMMAND.exec(before.slice(lineStart));
  const old = found?.[0] ?? "";
  const start = lineStart + (found?.index ?? before.length - lineStart);
  let command = old;
  let review: Repinned["review"] = null;

  if (old !== "" && (old.startsWith("npx") ? "node" : "bun") !== to.runner) {
    if (PLAIN_COMMAND.test(old)) {
      command = to.runner === "bun" ? to.bun : "npx --yes";
    } else review = "command";
  }

  return {
    text: [
      text.slice(0, start),
      command,
      text.slice(start + old.length, line.start),
      to.version,
      text.slice(line.end),
    ].join(""),
    review,
    switched: command !== old,
  };
}

/**
 * Moves the lines of ours to a runner and version. A workflow that nobody touched since
 * `topics setup` is rewritten whole, so its setup step moves too.
 * @param file - What to move.
 * @param file.path - From the root.
 * @param file.text - Its content, read as latin1 so that it is written back as it was.
 * @param runner - The repo's runner.
 * @param version - Which issue-flow the lines must run.
 * @returns The new content and what to look at.
 */
function repin(
  file: { path: string; text: string },
  runner: Runner,
  version: string,
): Repinned {
  const { path, text } = file;
  const lines = ourLines(text);
  const workflow = path === WORKFLOW_PATH;
  const written = lines.flatMap((line) =>
    (["bun", "node"] as const).map((old) => ({
      old,
      text: workflowText(old, line.version),
    })),
  );

  if (workflow && written.some((item) => item.text === text)) {
    return {
      text: workflowText(runner, version),
      review: null,
      unpinned: [],
    };
  }

  const to = { runner, version, bun: workflow ? "bunx --bun" : "bun x --bun" };
  const moved: Repinned = { text, review: null, unpinned: [] };

  // NOTE: from the last line to the first, so the positions of the others stay.
  for (const line of [...lines].reverse()) {
    if (line.version.includes("$")) {
      moved.unpinned.unshift(line.version);
      continue;
    }

    const next = moveLine(moved.text, line, to);
    // NOTE: an edited workflow keeps its setup step, which is for the old runner.
    const setup = workflow && next.switched ? "setup" : moved.review;
    moved.review = next.review ?? setup;
    moved.text = next.text;
  }

  return moved;
}

/**
 * The files of `topics setup` with their lines at this runner and version; a repo without
 * those lines gets nothing.
 * @param root - The repo.
 * @param runner - The repo's runner.
 * @param version - This package's version.
 * @param t - The messages.
 * @returns One write per file.
 * @throws SetupError if a file with a line of ours is behind a symbolic link.
 * @example planTopics(root, "bun", "0.8.0", t).map(({ path }) => path)
 */
export function planTopics(
  root: string,
  runner: Runner,
  version: string,
  t: Messages,
): Array<{
  path: string;
  changes: string[];
  kept: string[];
  write: (dir: string) => void;
}> {
  return topicsPaths(root).flatMap((path) => {
    const link = linkIn(root, path);
    if (!OUR_LINE.test(readOptional(root, path) ?? "")) return [];
    if (link !== null) throw new SetupError(t.topics.setup.link(link));
    const text = readFileSync(join(root, path), "latin1");
    const moved = repin({ path, text }, runner, version);
    const kept = moved.unpinned.map((found) => t.apply.topicsUnpinned(found));
    if (moved.review === "setup") kept.push(t.apply.topicsSetupStep(runner));
    if (moved.review === "command") kept.push(t.apply.topicsCommand(runner));

    return [
      {
        path,
        changes: moved.text === text ? [] : [t.apply.topicsAt(version, runner)],
        kept,
        write: (dir: string) =>
          writeFileSync(join(dir, path), moved.text, "latin1"),
      },
    ];
  });
}
