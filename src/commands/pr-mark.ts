/**
 * @file `issue-flow pr mark ready|blocked|clear`: puts in the body of the open PR of the
 * branch the mark that says it waits for the person, or removes it. The agent does not write
 * it by hand: a commit copied wrong would leave the topic as being worked on for good.
 */
import { getPr, type Pr, updatePr } from "@ramon-sg/github-rest";
import { loadConfig } from "../config.js";
import { checkoutRoot, currentBranch, git, isClean } from "../git.js";
import { type Output, warn } from "../output.js";
import { type Attention, hasMark, withMark } from "../pr-marks.js";
import { GitReadError } from "../topics/files.js";
import { openPrLookup } from "../topics/github.js";
import { topicsCheck } from "./topics-check.js";

/** Where `pr mark` runs. */
export interface PrMarkRun {
  out: Output;
  cwd: string;
  repo: string;
}

/** The checkout, its commit and the open PR of its branch. */
interface Target {
  root: string;
  head: string;
  pr: Pr;
}

/**
 * Finds what is marked.
 * @param run - Where the command runs.
 * @returns The checkout and its PR, or null if there is none to mark, already said.
 * @throws GitReadError outside git; GitHubError if GitHub fails.
 */
async function targetOf(run: PrMarkRun): Promise<Target | null> {
  const { out, cwd, repo } = run;
  const root = checkoutRoot(cwd);

  if (root === null) {
    throw new GitReadError(out.t.worktree.insideCheckout);
  }

  const branch = currentBranch(root);

  if (branch === null) {
    warn(out, out.t.pr.mark.detached);

    return null;
  }

  const { pr, others, cut } = await openPrLookup(repo)(branch);

  if (pr === null) {
    if (cut) warn(out, out.t.topics.check.prsCut);
    warn(out, out.t.pr.mark.noPr(branch));

    return null;
  }

  if (others.length > 0) {
    const named = others.map((number) => `#${number}`).join(", ");
    warn(out, out.t.pr.mark.several(pr.number, named));
  }

  return { root, head: git(root, ["rev-parse", "HEAD"]).out, pr };
}

/**
 * Runs the check of the topics on what is about to be marked as finished.
 * @param run - Where the command runs.
 * @param target - What is marked.
 * @returns True if it passed.
 */
async function passes(run: PrMarkRun, target: Target): Promise<boolean> {
  const { out, cwd, repo } = run;
  const { root, pr } = target;

  if (!isClean(root, false)) warn(out, out.t.pr.mark.dirty);

  const code = await topicsCheck(
    { committed: true, strict: true, pullRequest: pr.number, branches: [] },
    { out, cwd, repo, config: loadConfig(cwd, out.t) },
  );

  if (code !== 0) warn(out, out.t.pr.mark.checkFailed);

  return code === 0;
}

/**
 * Writes the mark on the body as it is now. The PR is read again, so what others did to it
 * meanwhile is kept. `ready` goes only on the commit that was checked; `blocked` goes on
 * the one GitHub has, pushed or not by this checkout: a rejected push may be why.
 * @param mark - What the PR asks, or null to ask nothing.
 * @param run - Where the command runs.
 * @param target - What is marked.
 * @returns The exit code.
 * @throws GitHubError if GitHub fails.
 */
async function write(
  mark: Attention | null,
  run: PrMarkRun,
  target: Target,
): Promise<number> {
  const { out, repo } = run;
  const t = out.t.pr.mark;
  const { number } = target.pr;
  const pr = await getPr(repo, number);

  if (pr?.state !== "OPEN") {
    warn(out, t.closed(number));

    return 1;
  }

  const local = git(target.root, ["rev-parse", "HEAD"]).out;

  if (mark === "ready" && (pr.head !== target.head || local !== target.head)) {
    warn(out, t.notPushed(number));

    return 1;
  }

  if (mark === "blocked" && local !== pr.head) warn(out, t.unpushed(number));

  if (hasMark(pr.body, mark, pr.head)) {
    out.stdout(`${t.unchanged(number, mark)}\n`);

    return 0;
  }

  await updatePr(repo, number, {
    body: withMark(pr.body, mark, pr.head),
  });
  out.stdout(`${t.done(number, mark)}\n`);

  return 0;
}

/**
 * `pr mark ready|blocked|clear`. `ready` first runs `topics check`, committed and strict, so
 * the ok cannot be asked for with the check failing.
 * @param mark - What the PR asks, or null to ask nothing.
 * @param run - Where the command runs.
 * @returns 0 if the body says it; 1 without an open PR of the branch or, for `ready`, if
 * HEAD is not its commit or the check fails.
 * @throws GitReadError outside git; GitHubError if GitHub fails; ConfigError.
 * @example await prMark("ready", { out, cwd, repo: "acme/widgets" })
 */
export async function prMark(
  mark: Attention | null,
  run: PrMarkRun,
): Promise<number> {
  const target = await targetOf(run);

  if (target === null) return 1;

  if (mark === "ready" && target.pr.head !== target.head) {
    warn(run.out, run.out.t.pr.mark.notPushed(target.pr.number));

    return 1;
  }

  if (mark === "ready" && !(await passes(run, target))) return 1;

  return write(mark, run, target);
}
