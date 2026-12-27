/**
 * @file Rules 8 to 11 of `topics check`: what a branch adds that has to leave a trace.
 * They do not touch the disk: they get what was read.
 */
import { posix } from "node:path";
import { type Shortcut, shortcutOf } from "@ramon-sg/eslint-plugin/shortcuts";
import type { Messages } from "../messages/index.js";
import { decisionsPath } from "./decisions.js";
import type { AddedLine } from "./diff.js";
import { splitFrontmatter, withoutFences } from "./fields.js";
import { DECISIONS_DIR, type Problem } from "./parse.js";

/** The sections of a `package.json` that name dependencies. */
const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];

/** How many lines a split skip may take: the body of a test is longer. */
const MAX_JOINED = 8;

/** A string of one line. */
const QUOTED = /(["'`])(?:\\.|(?!\1)[^\\])*\1/gu;

/** Where a comment of JavaScript starts. */
const COMMENT = /\/\/|\/\*/u;

/** What the `Fuente` of a decision may start with to cite a file. */
const CITING = /^(?:decidido|plan|diseño|código)\s+—/u;

const SOURCE_LINE = /^- Fuente:\s*(.*)$/u;

const CONTINUATION = /^\s+\S/u;

const BACKTICKED = /`([^`]+)`/gu;

/** The line, or the lines, or the heading a citation points at. */
const ANCHOR = /(?::\d+(?:[-:]\d+)?|#[^/]*)$/u;

/** What is no path of this repo: a pattern, a package, a URL, a command. */
const NOT_PATH = /[\s*?{}<>[\]|$:…=(),]|^[@~/-]/u;

/** A name alone is a file only with one of these extensions. */
const FILE_NAME =
  /\.(?:c|cc|cfg|cjs|conf|cpp|cs|css|csv|dart|env|ex|exs|go|graphql|h|hpp|html|ini|java|js|json|jsonc|jsx|kt|lock|md|mdx|mjs|php|prisma|proto|py|rb|rs|scss|sh|sql|svelte|svg|swift|tf|toml|ts|tsx|txt|vue|xml|yaml|yml)$/u;

/** A path with a folder is a file or a folder of the repo. */
const WITH_SLASH = /\//u;

/**
 * Splits a line of JavaScript into its code and its comment.
 * @param line - One line of JavaScript or TypeScript.
 * @returns Both; strings are kept in the code.
 */
function split(line: string): { code: string; comment: string } {
  const masked = line.replaceAll(QUOTED, (text) => "_".repeat(text.length));
  const start = COMMENT.exec(masked)?.index ?? line.length;

  return { code: line.slice(0, start), comment: line.slice(start) };
}

/**
 * Counts how many parentheses a piece of code leaves open.
 * @param code - Without comments.
 * @returns Those opened minus those closed.
 */
function unclosed(code: string): number {
  const bare = code.replaceAll(QUOTED, "");

  return bare.split("(").length - bare.split(")").length;
}

/**
 * Tells whether a skip split over several lines says why, by reading the whole call.
 * @param lines - All the added lines.
 * @param start - The one that opens the skip.
 * @returns True if, joined, it is no unexplained skip.
 */
function explainedBelow(lines: AddedLine[], start: number): boolean {
  const first = lines[start];

  if (
    first === undefined ||
    !split(first.text).code.trimEnd().endsWith(".skip(")
  ) {
    return false;
  }

  const code: string[] = [];
  const comments: string[] = [];
  let depth = 0;

  for (const [offset, next] of lines
    .slice(start, start + MAX_JOINED)
    .entries()) {
    if (next.path !== first.path || next.line !== first.line + offset) break;
    const parts = split(next.text);

    code.push(parts.code.trim());
    comments.push(parts.comment);
    depth += unclosed(parts.code);

    if (depth <= 0) {
      // NOTE: the comments go back as a string, so their issue or concession still counts.
      const said = comments.join(" ").replaceAll(/["\\]/gu, "");

      return shortcutOf(`${code.join(" ")} "${said}"`) !== "skipped-test";
    }
  }

  return false;
}

/**
 * Rules 8 and 9: a TODO-like mark without its issue, a rule turned off and a test
 * skipped without saying why.
 * @param lines - What the branch adds.
 * @param t - The messages of the topics.
 * @returns One problem per line, with its file and number.
 * @example shortcutProblems([{ path: "a.py", line: 1, text: "x  # noqa" }], t)
 */
export function shortcutProblems(
  lines: AddedLine[],
  t: Messages["topics"],
): Problem[] {
  const says: Record<Shortcut, string> = {
    todo: t.diff.todo,
    "disabled-rule": t.diff.disabledRule,
    "skipped-test": t.diff.skippedTest,
  };

  return lines.flatMap((added, index) => {
    const found = shortcutOf(added.text);

    return found === null ||
      (found === "skipped-test" && explainedBelow(lines, index))
      ? []
      : [{ place: `${added.path}:${added.line}`, text: says[found] }];
  });
}

/**
 * Parses a `package.json`, with or without a byte order mark.
 * @param content - The file.
 * @returns Its keys; none if it is no object.
 * @throws SyntaxError if it is not JSON.
 */
function manifest(content: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(content.replace(/^\uFEFF/u, ""));

  return Object(parsed) as Record<string, unknown>;
}

/**
 * The names a `package.json` depends on.
 * @param content - The file.
 * @returns The names, from every section.
 * @throws SyntaxError if it is not JSON.
 */
function dependencies(content: string): string[] {
  const root = manifest(content);

  return DEPENDENCY_SECTIONS.flatMap((section) => {
    const value = root[section];

    return typeof value === "object" && value !== null
      ? Object.keys(value)
      : [];
  });
}

/**
 * The name of the package a `package.json` describes.
 * @param content - The file.
 * @returns It, or null without one.
 * @throws SyntaxError if it is not JSON.
 * @example packageName('{"name":"@acme/kernel"}') // "@acme/kernel"
 */
export function packageName(content: string): string | null {
  const { name } = manifest(content);

  return typeof name === "string" ? name : null;
}

/**
 * Rule 10: the dependencies a `package.json` gains. A new version, or one moved between
 * its sections, is not one.
 * @param before - The file when the branch started, or null if it is new.
 * @param after - The file now.
 * @returns Their names, each once.
 * @throws SyntaxError if one of them is not JSON.
 * @example newDependencies(null, '{"dependencies":{"zod":"1"}}') // ["zod"]
 */
export function newDependencies(
  before: string | null,
  after: string,
): string[] {
  const old = new Set(before === null ? [] : dependencies(before));

  return [...new Set(dependencies(after))].filter((name) => !old.has(name));
}

/**
 * Tells whether a text names something, in backticks or as a whole word: a longer name
 * that holds it is another one. A path may lead with `./` or `../`.
 * @param text - Where to look.
 * @param name - What to find.
 * @returns True if it is there.
 */
function names(text: string, name: string): boolean {
  const escaped = name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

  return new RegExp(
    String.raw`(?<![\p{L}\p{N}_@/.\-])(?:\.{1,2}/)*${escaped}(?![\p{L}\p{N}_/\-]|\.[\p{L}\p{N}_])`,
    "u",
  ).test(text);
}

/**
 * The folders of a path that are enough to name it, written with their last `/`.
 * @param change - A path, or a dependency.
 * @returns Those of at least two parts; none for a scoped dependency.
 */
function folders(change: string): string[] {
  if (change.startsWith("@")) return [];
  const parts = change.split("/").slice(0, -1);

  return parts
    .slice(1)
    .map((_, index) => `${parts.slice(0, index + 2).join("/")}/`);
}

/**
 * Rule 10: what the decisions file must name and does not.
 * @param id - The id of the topic whose file it is.
 * @param decisions - The content of the file, or of those of every topic worked on.
 * @param changes - The dependencies added and the paths changed.
 * @param t - The messages of the topics.
 * @returns One problem per name that is missing.
 * @example unnamedChanges("server", text, ["zod"], messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- the signature the check calls, with the messages last as everywhere here
export function unnamedChanges(
  id: string,
  decisions: string,
  changes: string[],
  t: Messages["topics"],
): Problem[] {
  // NOTE: what a comment says is not read by anyone, and the head is not the decisions.
  const text = splitFrontmatter(decisions)
    .body.join("\n")
    .replaceAll(/<!--[\s\S]*?-->/gu, "");

  return changes
    .filter(
      (change) =>
        !names(text, change) &&
        !folders(change).some((folder) => names(text, folder)),
    )
    .map((change) => ({
      place: decisionsPath(id),
      text: t.diff.unnamed(change),
    }));
}

/**
 * The value of each `Fuente`, with the lines that go on with it.
 * @param decisions - The content of a decisions file.
 * @returns The values that cite a file.
 */
function citingSources(decisions: string): string[] {
  const values: string[] = [];
  let open = false;

  for (const line of withoutFences(splitFrontmatter(decisions).body)) {
    const value = SOURCE_LINE.exec(line)?.[1];

    if (value !== undefined) {
      values.push(value);
      open = true;
    } else if (open && CONTINUATION.test(line)) {
      values.push(`${values.pop() ?? ""} ${line.trim()}`);
    } else {
      open = false;
    }
  }

  return values.filter((source) => CITING.test(source));
}

/**
 * The path a backticked piece cites.
 * @param cited - What is between the backticks.
 * @returns The path from the repo's root, or nothing if it is no path.
 */
function citedPath(cited: string): string | null {
  const bare = cited.trim().replace(ANCHOR, "");
  const path = posix.normalize(
    bare.startsWith("../") ? `${DECISIONS_DIR}/${bare}` : bare,
  );

  const clean = path.replace(/\/$/u, "");

  if (NOT_PATH.test(bare) || bare.includes("://") || clean.startsWith("..")) {
    return null;
  }

  return WITH_SLASH.test(bare) || FILE_NAME.test(clean) ? clean : null;
}

/**
 * Rule 11: the files a decision gives as its source are there. Only backticked paths, with
 * a slash or the extension of a file, are looked up.
 * @param id - The id of the topic.
 * @param decisions - The content of its decisions file.
 * @param exists - Answers for a path of the checked ref.
 * @param t - The messages of the topics.
 * @returns One problem per missing file.
 * @example missingSources("server", text, (path) => path === "src/a.ts", messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- the signature the check calls, with the messages last as everywhere here
export function missingSources(
  id: string,
  decisions: string,
  exists: (path: string) => boolean,
  t: Messages["topics"],
): Problem[] {
  const paths = citingSources(decisions).flatMap((source) =>
    [...source.matchAll(BACKTICKED)].flatMap(
      ([, cited = ""]) => citedPath(cited) ?? [],
    ),
  );

  return [...new Set(paths)]
    .filter((path) => !exists(path))
    .map((path) => ({
      place: decisionsPath(id),
      text: t.diff.missingSource(path),
    }));
}
