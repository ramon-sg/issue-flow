/**
 * @file The mark a PR body carries to say it waits for a person: `ready`, finished and
 * waiting for the ok, or `blocked`, it cannot go on. It names a commit, so a later
 * push leaves it without effect.
 */

/** What a PR asks of the person. */
export type Attention = "ready" | "blocked";

/** A mark; a quoted example with a placeholder instead of a commit is not one. */
const MARK = /<!-- issue-flow:(ready|blocked) sha=([0-9a-z]+) -->/gu;

/**
 * Reads the mark of a PR that is about its last commit.
 * @param body - The body of the PR.
 * @param head - The last commit of the PR.
 * @returns What it asks, or null without a mark of that commit.
 * @example attentionOf("<!-- issue-flow:ready sha=abc -->", "abc") // "ready"
 */
export function attentionOf(body: string, head: string): Attention | null {
  const current = [...body.matchAll(MARK)]
    .filter((match) => match[2] === head)
    .at(-1);

  return (current?.[1] as Attention | undefined) ?? null;
}

/**
 * Puts a mark at the end of a PR body, in place of any other, or only removes them.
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
  const rest = body.replaceAll(MARK, "").trimEnd();

  if (mark === null) return rest;

  const written = `<!-- issue-flow:${mark} sha=${head} -->`;

  return rest === "" ? written : `${rest}\n\n${written}`;
}
