/**
 * @file The mark a PR body carries to say it waits for a person: `ready`, finished and
 * waiting for the ok, or `blocked`, it cannot go on. It is the first line of the body and
 * only counts there: anywhere else it is text that talks about marks, so no Markdown has
 * to be read. It names a commit, so a later push leaves it without effect.
 */

/** What a PR asks of the person. */
export type Attention = "ready" | "blocked";

/** A mark as the first line of a body, with the end of its line and one blank line. */
const FIRST_LINE =
  /^<!-- issue-flow:(ready|blocked) sha=([0-9a-z]+) -->[ \t\r]*(?:\n(?:\r?\n)?|$)/u;

/**
 * Reads the mark of a PR that is about its last commit.
 * @param body - The body of the PR.
 * @param head - The last commit of the PR.
 * @returns What it asks, or null without a mark of that commit.
 * @example attentionOf("<!-- issue-flow:ready sha=abc -->", "abc") // "ready"
 */
export function attentionOf(body: string, head: string): Attention | null {
  const [, kind, sha] = FIRST_LINE.exec(body) ?? [];

  return sha === head ? (kind as Attention) : null;
}

/**
 * Puts a mark as the first line of a PR body, in place of the one there, or only removes
 * it. The rest of the body is kept byte for byte, so removing gives back what there was.
 * @param body - The body of the PR.
 * @param mark - What the PR asks, or null to ask nothing.
 * @param head - The last commit of the PR.
 * @returns The new body.
 * @example withMark("Closes #7", "ready", "abc") // "<!-- … sha=abc -->\n\nCloses #7"
 */
export function withMark(
  body: string,
  mark: Attention | null,
  head: string,
): string {
  const rest = body.replace(FIRST_LINE, "");

  if (mark === null) return rest;

  const written = `<!-- issue-flow:${mark} sha=${head} -->`;
  if (rest === "") return written;

  const eol = body.includes("\r\n") ? "\r\n" : "\n";

  return `${written}${eol}${eol}${rest}`;
}

/**
 * Whether a body already says what is asked in its first line, so it need not be written.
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
  const [, kind = null, sha] = FIRST_LINE.exec(body) ?? [];

  return kind === mark && (mark === null || sha === head);
}
