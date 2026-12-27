/**
 * @file Reads a skip split over several lines: where the call ends and what in it says
 * why. `shortcutOf` reads one line, so it is asked again with what may excuse the skip.
 */
import { shortcutOf } from "@ramon-sg/eslint-plugin/shortcuts";
import type { AddedLine } from "./diff.js";

/** A bound for a call that never closes. */
const MAX_JOINED = 400;

/** `shortcutOf` does not read a longer line. */
const MAX_LINE = 10_000;

/** What starts the body of a callback. */
const BODY = /=>|\bfunction\b/u;

/** A line that closes what another one opened. */
const CLOSER = /^[)\]}]/u;

const QUOTES = new Set([`"`, "'", "`"]);

/** A line of JavaScript, told apart. */
interface Read {
  /** What runs, strings included. */
  code: string;
  /** The same, as long, with the content of the strings blanked. */
  masked: string;
  comment: string;
  /** What is still open when it ends: a block comment, a template or nothing. */
  open: string;
}

/**
 * Reads a character inside a string, or the two of an escape.
 * @param line - One line of JavaScript or TypeScript.
 * @param at - Where.
 * @param read - What has been read; it is added to.
 * @returns Where the next one starts.
 */
function stringStep(line: string, at: number, read: Read): number {
  const char = line.charAt(at);
  const taken = char === "\\" ? line.slice(at, at + "\\x".length) : char;
  const closes = char === read.open;

  if (closes) read.open = "";
  read.code += taken;
  read.masked += closes ? char : "_".repeat(taken.length);

  return at + taken.length;
}

/**
 * Reads what starts at a position: a character, a string or a comment.
 * @param line - One line of JavaScript or TypeScript.
 * @param at - Where.
 * @param read - What has been read; it is added to.
 * @returns Where the next one starts.
 */
function step(line: string, at: number, read: Read): number {
  const char = line.charAt(at);
  const pair = line.slice(at, at + "//".length);

  if (read.open === "/*") {
    const end = line.indexOf("*/", at);
    const next = end === -1 ? line.length : end + "*/".length;

    read.comment += line.slice(at, next);
    if (end !== -1) read.open = "";

    return next;
  }

  if (read.open !== "") return stringStep(line, at, read);

  if (pair === "//") {
    read.comment += line.slice(at);

    return line.length;
  }

  if (pair === "/*") {
    read.open = pair;
    read.comment += pair;
    read.code += " ";
    read.masked += " ";

    return at + pair.length;
  }

  if (QUOTES.has(char)) read.open = char;
  read.code += char;
  read.masked += char;

  return at + 1;
}

/**
 * Tells the code of a line from its strings and comments.
 * @param line - One line of JavaScript or TypeScript.
 * @param open - What the line before left open.
 * @returns The code, the strings blanked or not, and the comment.
 */
function readLine(line: string, open = ""): Read {
  const read = { code: "", masked: "", comment: "", open };
  let at = 0;

  while (at < line.length) at = step(line, at, read);
  // NOTE: only a template and a block comment go on in the next line.
  if (read.open === `"` || read.open === "'") read.open = "";

  return read;
}

/**
 * Tells whether a line opens a skip that goes on below.
 * @param line - One line of JavaScript or TypeScript.
 * @returns True if its code ends in `.skip(`.
 * @example opensSkip("test.skip( // why") // true
 */
export function opensSkip(line: string): boolean {
  // NOTE: most lines of a diff are far from it, and need no reading.
  return (
    line.includes(".skip(") && readLine(line).code.trimEnd().endsWith(".skip(")
  );
}

/**
 * Tells how far a line is indented.
 * @param line - One line of JavaScript or TypeScript.
 * @returns The blanks before its first character.
 */
function indentation(line: string): number {
  return line.length - line.trimStart().length;
}

/** The lines of a call. */
interface Call {
  /** Those after the first that are still of it, the first included. */
  lines: Array<Read & { text: string }>;
  closed: boolean;
}

/**
 * The lines that follow one without a gap, until its parentheses close. One that does not
 * close ends before the next statement indented as the first, or less.
 * @param lines - The lines of the diff.
 * @param start - The one that opens the call.
 * @returns They.
 * @example callAt(added, 0).closed
 */
export function callAt(lines: AddedLine[], start: number): Call {
  const first = lines[start] ?? { path: "", line: 0, text: "" };
  const call: Call = { lines: [], closed: false };
  let depth = 0;
  let open = "";

  for (const [offset, next] of lines
    .slice(start, start + MAX_JOINED)
    .entries()) {
    const text = next.text.trim();
    const outdented =
      offset > 0 &&
      open === "" &&
      text !== "" &&
      !CLOSER.test(text) &&
      indentation(next.text) <= indentation(first.text);

    if (next.path !== first.path || next.line !== first.line + offset) break;
    if (outdented) break;

    const read = readLine(next.text, open);

    ({ open } = read);
    call.lines.push({ ...read, text });
    depth += read.masked.split("(").length - read.masked.split(")").length;
    if (depth <= 0) return { ...call, closed: true };
  }

  return call;
}

/**
 * What of each line of a call may excuse it: its comments, and the code before the body
 * of the callback, the title included. What a body says is of the test.
 * @param call - The lines.
 * @returns One text per line.
 */
function excuses(call: Call): string[] {
  let body = false;

  return call.lines.map(({ code, masked, comment }) => {
    const starts = body ? 0 : (BODY.exec(masked)?.index ?? null);

    body ||= starts !== null;

    return `${starts === null ? code : code.slice(0, starts)} ${comment}`;
  });
}

/**
 * Tells whether a skip split over several lines says why: it is a skip on a condition
 * with its reason, or an issue or concession is named where it counts.
 * @param lines - All the added lines.
 * @param start - The one that opens the skip.
 * @returns True if it is no unexplained skip; in doubt, false.
 * @example explainedBelow(added, 0)
 */
export function explainedBelow(lines: AddedLine[], start: number): boolean {
  if (!opensSkip(lines[start]?.text ?? "")) return false;

  const call = callAt(lines, start);
  const code = call.lines.map(({ masked }) => masked.trim()).join(" ");

  // NOTE: with the strings blanked, so only the shape of the call can excuse it here.
  if (call.closed && code.length < MAX_LINE && shortcutOf(code) === null) {
    return true;
  }

  const opening = call.lines[0]?.code.trimEnd() ?? "";

  // NOTE: each goes back as a string of the skip, so what it names still counts.
  return excuses(call).some((said) => {
    const bare = said.replaceAll(/["\\]/gu, "");
    const asked = `${opening} "${bare.slice(0, MAX_LINE - opening.length - ".. ".length)}"`;

    return shortcutOf(asked) !== "skipped-test";
  });
}
