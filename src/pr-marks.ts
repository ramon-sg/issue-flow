/**
 * @file The mark a PR body carries to say it waits for a person: `ready`, finished and
 * waiting for the ok, or `blocked`, it cannot go on. It names a commit, so a later
 * push leaves it without effect.
 */

/** What a PR asks of the person. */
export type Attention = "ready" | "blocked";

/**
 * A mark alone on its line, with its end of line or without. Anywhere else (inline, in a
 * quote) it is text that talks about marks, as is a placeholder instead of a commit.
 */
const MARK_LINE =
  /^[ \t]*<!-- issue-flow:(ready|blocked) sha=([0-9a-z]+) -->[ \t]*(?=\r?\n?$)/u;

/** The line that opens or closes a fenced code block, and what follows the fence. */
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/su;

/** What one mark says and where it is. */
interface Mark {
  kind: Attention;
  sha: string;
  /** The line it is on. */
  line: number;
}

/**
 * Splits a body into its lines, each with its end of line.
 * @param body - The body of the PR.
 * @returns The lines; joined, they give the body back.
 */
const linesOf = (body: string): string[] => body.split(/(?<=\n)/u);

/**
 * The fence a line leaves open.
 * @param line - Read as the next one of the body.
 * @param open - The fence open before it, or null.
 * @returns The fence open after it, or null.
 */
function fenceAfter(line: string, open: string | null): string | null {
  const found = FENCE.exec(line.trimEnd());

  if (found === null) return open;

  const [, fence = "", info = ""] = found;

  if (open === null) {
    // NOTE: three backticks with a backtick after them are inline code, not a block.
    return fence.startsWith("`") && info.includes("`") ? null : fence;
  }

  return fence.startsWith(open) && info.trim() === "" ? null : open;
}

/**
 * The marks of a body, the one place that decides what counts as one: alone on its line
 * and outside a fenced code block.
 * @param body - The body of the PR.
 * @returns The marks, in order, and the fence left open at the end, or null.
 */
function marksOf(body: string): { marks: Mark[]; open: string | null } {
  const marks: Mark[] = [];
  let open: string | null = null;

  for (const [line, text] of linesOf(body).entries()) {
    const found = open === null ? MARK_LINE.exec(text) : null;

    if (found !== null) {
      const [, kind, sha = ""] = found;
      marks.push({ kind: kind as Attention, sha, line });
    }

    open = fenceAfter(text, open);
  }

  return { marks, open };
}

/**
 * Reads the mark of a PR that is about its last commit.
 * @param body - The body of the PR.
 * @param head - The last commit of the PR.
 * @returns What it asks, or null without a mark of that commit.
 * @example attentionOf("<!-- issue-flow:ready sha=abc -->", "abc") // "ready"
 */
export function attentionOf(body: string, head: string): Attention | null {
  const current = marksOf(body)
    .marks.filter(({ sha }) => sha === head)
    .at(-1);

  return current?.kind ?? null;
}

/**
 * Takes a mark out of a body. It eats the blank line before it, which `withMark` puts,
 * only if what follows is the end or another blank line: else two blocks would join.
 * @param body - The body of the PR.
 * @param line - The line of the mark.
 * @returns The body without it.
 */
function without(body: string, line: number): string {
  const lines = linesOf(body);
  // NOTE: slices, which give nothing past either end.
  const before = lines.slice(Math.max(line - 1, 0), line).join("");
  const after = lines.slice(line + 1, line + 2).join("");
  const written = lines[line] ?? "";
  const eol = /\r?\n$/u.exec(written)?.[0] ?? "";
  const blankBefore = line > 0 && before.trim() === "";
  const head = lines.slice(0, line).join("");
  const tail = lines.slice(line + 1).join("");

  if (blankBefore && after.trim() === "") {
    const kept = lines.slice(0, line - 1).join("");

    return `${kept.replace(/\r?\n$/u, "")}${eol}${tail}`;
  }

  // NOTE: at the very start there is no line before to join with the next one.
  return line === 0 ? `${eol}${tail}` : `${head}${tail}`;
}

/**
 * Puts a mark at the end of a PR body, in place of any other, or only removes them. The
 * rest of the body is kept byte for byte, so removing gives back what there was.
 * @param body - The body of the PR.
 * @param mark - What the PR asks, or null to ask nothing.
 * @param head - The last commit of the PR.
 * @returns The new body.
 * @example withMark("Closes #7", "ready", "abc") // "Closes #7\n\n<!-- … sha=abc -->"
 */
export function withMark(
  body: string,
  mark: Attention | null,
  head: string,
): string {
  let rest = body;
  for (
    let found = marksOf(rest).marks.at(-1);
    found !== undefined;
    found = marksOf(rest).marks.at(-1)
  ) {
    rest = without(rest, found.line);
  }

  if (mark === null) return rest;

  const written = `<!-- issue-flow:${mark} sha=${head} -->`;
  if (rest === "") return written;

  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const { open } = marksOf(rest);
  // NOTE: inside a code block that is never closed it would not count, so it is closed.
  const closed =
    open === null ? rest : `${rest}${rest.endsWith("\n") ? "" : eol}${open}`;

  return `${closed}${eol}${eol}${written}`;
}

/**
 * Whether a body already says what is asked, so it need not be written: that one mark and
 * no other, wherever it is, or none at all.
 * @param body - The body of the PR.
 * @param mark - What the PR asks, or null to ask nothing.
 * @param head - The last commit of the PR.
 * @returns True if there is nothing to change.
 * @example hasMark("Closes #7", null, "abc") // true
 */
export function hasMark(
  body: string,
  mark: Attention | null,
  head: string,
): boolean {
  const { marks } = marksOf(body);

  if (mark === null) return marks.length === 0;

  return (
    marks.length === 1 && marks[0]?.kind === mark && marks[0]?.sha === head
  );
}
