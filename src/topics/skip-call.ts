/**
 * @file Reads a skip split over several lines of a file: where the call ends and what in
 * it says why. `shortcutOf` reads one line, so it is asked again with what may excuse the
 * skip. However many calls a file opens, each is read up to a fixed size.
 */
import { shortcutOf } from "@ramon-sg/eslint-plugin/shortcuts";

/** A bound for a call that never closes. */
const MAX_JOINED = 400;

/** The same, in characters. */
const MAX_CALL = 20_000;

/** `shortcutOf` does not read a longer line. */
const MAX_LINE = 10_000;

/** What starts the body of a callback. */
const BODY = /=>|\bfunction\b/u;

/** A line that closes what another one opened. */
const CLOSER = /^[)\]}]/u;

const QUOTES = new Set([`"`, "'", "`"]);

/** Any skip, to ask whether a text names an issue or a concession. */
const ANY_SKIP = "test.skip(";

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

  // NOTE: in a regular expression, what is escaped opens and closes nothing.
  if (char === "\\") {
    read.code += pair;
    read.masked += "_".repeat(pair.length);

    return at + pair.length;
  }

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
 * Tells whether a line opens a skip that goes on below. A line `shortcutOf` does not read
 * opens none.
 * @param line - One line of JavaScript or TypeScript.
 * @returns True if its code ends in `.skip(`.
 * @example opensSkip("test.skip( // why") // true
 */
export function opensSkip(line: string): boolean {
  // NOTE: most lines of a diff are far from it, and need no reading.
  return (
    line.length <= MAX_LINE &&
    line.includes(".skip(") &&
    readLine(line).code.trimEnd().endsWith(".skip(")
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

/** A line of a call, read. */
interface Line extends Read {
  /** Without its indentation. */
  text: string;
  /** How many parentheses it leaves open. */
  depth: number;
}

/** The lines of a call. */
interface Call {
  /** The one that opens it and those that follow it. */
  lines: Line[];
  closed: boolean;
}

/** The skips of a file, by the position of the line that opens each. */
export interface SkipFile {
  /** The whole call, without indentation: what tells one skip from another. */
  said: (start: number) => string;
  /** Whether it is a skip that says why; in doubt, no. */
  explained: (start: number) => boolean;
}

/**
 * The lines from one on, until its parentheses close. A call that does not close ends
 * before the next statement indented as its first line, or less.
 * @param file - The lines of the file.
 * @param start - The one that opens the call.
 * @param read - Reads a line of the file.
 * @returns They.
 */
function callAt(
  file: string[],
  start: number,
  read: (index: number, open: string) => Line,
): Call {
  const call: Call = { lines: [], closed: false };
  const indented = indentation(file[start] ?? "");
  let depth = 0;
  let size = 0;
  let open = "";

  for (
    let index = start;
    index < start + MAX_JOINED && size <= MAX_CALL;
    index += 1
  ) {
    const raw = file[index];

    if (raw === undefined) break;
    const line = read(index, open);
    const outdented =
      index > start &&
      open === "" &&
      line.text !== "" &&
      !CLOSER.test(line.text) &&
      indentation(raw) <= indented;

    if (outdented) break;
    ({ open } = line);
    call.lines.push(line);
    size += line.text.length;
    depth += line.depth;
    if (depth <= 0) return { ...call, closed: true };
  }

  return call;
}

/**
 * What of each line of a call may excuse it: its comments, and the code before the body
 * of the callback, the title included. What a body says is of the test.
 * @param call - The lines.
 * @returns All of it in texts `shortcutOf` can read.
 */
function excuses(call: Call): string[] {
  const texts: string[] = [];
  let body = false;
  let text = "";

  for (const { code, masked, comment } of call.lines) {
    const starts: number | null = body ? 0 : (BODY.exec(masked)?.index ?? null);
    const head = starts === null ? code : code.slice(0, starts);
    const said = `${head} ${comment}`.replaceAll(/["\\]/gu, "").trim();

    body ||= starts !== null;

    if (text.length + said.length > MAX_LINE / 2) {
      texts.push(text);
      text = "";
    }

    text += ` ${said.slice(0, MAX_LINE / 2)}`;
  }

  return [...texts, text];
}

/**
 * Tells whether a call says why it skips: it is a skip on a condition with its reason,
 * or an issue or concession is named where it counts.
 * @param call - The lines.
 * @returns True if it is no unexplained skip; in doubt, false.
 */
function explains(call: Call): boolean {
  const code = call.closed
    ? call.lines.map(({ masked }) => masked.trim()).join(" ")
    : "";

  // NOTE: with the strings blanked, so only the shape of the call can excuse it here.
  if (code !== "" && code.length < MAX_LINE && shortcutOf(code) === null) {
    return true;
  }

  // NOTE: each goes back as a string of a skip, so what it names still counts.
  return excuses(call).some(
    (said) => shortcutOf(`${ANY_SKIP} "${said}"`) !== "skipped-test",
  );
}

/**
 * Reads the skips of a file.
 * @param file - Its lines; one that is not there ends a call.
 * @returns What the call that starts at each line says.
 * @example skipFile(content.split("\n")).explained(3)
 */
export function skipFile(file: string[]): SkipFile {
  const read = new Map<string, Line[]>();

  /**
   * Reads a line of the file, once for each way the one before can leave it.
   * @param index - Its position.
   * @param open - What was left open.
   * @returns It.
   */
  const lineAt = (index: number, open: string): Line => {
    const known = read.get(open) ?? [];
    const raw = file[index] ?? "";

    if (known[index] === undefined) {
      const line = readLine(raw.length > MAX_LINE ? "" : raw, open);
      const depth =
        line.masked.split("(").length - line.masked.split(")").length;

      read.set(open, known);
      known[index] = { ...line, text: raw.trim(), depth };
    }

    return known[index];
  };

  return {
    said: (start) =>
      callAt(file, start, lineAt)
        .lines.map(({ text }) => text)
        .join("\n"),
    explained: (start) => explains(callAt(file, start, lineAt)),
  };
}
