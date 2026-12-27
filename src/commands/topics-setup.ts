/**
 * @file `issue-flow topics setup [--dry-run] [--json]`: leaves a checkout ready for topics
 * with their README, the CI workflow and a line in the repo's `pre-push`, with the runner
 * and version of `.agents/runner.json`. It overwrites nothing and says what it left.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { effectiveRunner, type Runner } from "@ramon-sg/runner";
import { checkoutRoot } from "../git.js";
import { type Messages, messages } from "../messages/index.js";
import { emitJson, type Output, warn } from "../output.js";
import { applyCommand, readRunnerFile } from "../runner-file.js";
import { ownVersions, PACKAGE, SetupError } from "../setup-files.js";
import {
  adviceLine,
  hookCommand,
  hookLine,
  hookObstacle,
  isIgnored,
  linkIn,
  OUR_LINE,
  readOptional,
  README_PATH,
  repoHook,
  topicsReadme,
  WORKFLOW_PATH,
  workflowText,
} from "../topics/setup-files.js";

/** What `topics setup` would do. */
interface Plan {
  changes: string[];
  kept: string[];
  writes: Array<() => void>;
}

/**
 * The runner and version the repo pins.
 * @param root - The checkout.
 * @param t - The messages.
 * @returns Both.
 * @throws SetupError without `runner.json` or its issue-flow, naming `apply`.
 */
function pinned(
  root: string,
  t: Messages,
): { runner: Runner; version: string } {
  const config = readRunnerFile(root);
  const version = config?.tools[PACKAGE];

  if (config === null || version === undefined) {
    throw new SetupError(
      t.topics.setup.noRunner(applyCommand(null, ownVersions().issueFlow)),
    );
  }

  return { runner: effectiveRunner(config), version };
}

/**
 * Adds a file that is missing.
 * @param plan - Where it is noted.
 * @param root - The checkout.
 * @param file - What to add.
 * @param file.path - From the root.
 * @param file.text - Its content.
 * @param t - The messages.
 */
function create(
  plan: Plan,
  root: string,
  file: { path: string; text: string },
  t: Messages,
): void {
  const { path, text } = file;
  plan.changes.push(t.topics.setup.created(path));
  plan.writes.push(() => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, { flag: "wx" });
  });
}

/**
 * Plans the line of the `pre-push`; no hook is ever created.
 * @param plan - Where it is noted.
 * @param root - The checkout.
 * @param hook - The hook and what goes in it.
 * @param hook.path - From the root.
 * @param hook.command - What it has to run.
 * @param t - The messages.
 */
function planHook(
  plan: Plan,
  root: string,
  hook: { path: string; command: string },
  t: Messages,
): void {
  const { path, command } = hook;
  const { setup } = t.topics;
  const text = readOptional(root, path);

  if (text === null) {
    plan.kept.push(setup.noHook(path));

    return;
  }

  if (OUR_LINE.test(text)) return;
  const obstacle = hookObstacle(text);
  if (obstacle === "shell") {
    plan.kept.push(setup.keptShell(path, command));
  } else if (obstacle === "crlf") {
    plan.kept.push(setup.keptCrlf(path));
  } else if (obstacle === "leaves") {
    plan.kept.push(setup.keptLeaves(path, adviceLine(command)));
  } else if (obstacle === "unfinished") {
    plan.kept.push(setup.keptUnfinished(path, adviceLine(command)));
  } else {
    const start = text === "" || text.endsWith("\n") ? "" : "\n";
    plan.changes.push(setup.appended(path));
    plan.writes.push(() =>
      appendFileSync(join(root, path), `${start}${hookLine(command)}\n`),
    );
  }
}

/**
 * Plans the three files.
 * @param root - The checkout.
 * @param t - The messages.
 * @returns What to write and what stays.
 * @throws SetupError without the runner, or with a symbolic link in the way.
 */
function planSetup(root: string, t: Messages): Plan {
  const { runner, version } = pinned(root, t);
  const hook = repoHook(root);
  const { setup } = t.topics;

  for (const path of [README_PATH, WORKFLOW_PATH, hook.path]) {
    const link = linkIn(root, path);
    if (link !== null) throw new SetupError(setup.link(link));
  }

  const plan: Plan = { changes: [], kept: [], writes: [] };
  const readme = topicsReadme();
  const found = readOptional(root, README_PATH);
  if (found === null) {
    create(plan, root, { path: README_PATH, text: readme }, t);
  } else if (found !== readme) {
    plan.kept.push(setup.keptReadme(README_PATH));
  }

  const workflow = readOptional(root, WORKFLOW_PATH);
  if (workflow === null) {
    const text = workflowText(runner, version);
    create(plan, root, { path: WORKFLOW_PATH, text }, t);
  } else if (!OUR_LINE.test(workflow)) {
    plan.kept.push(setup.keptWorkflow(WORKFLOW_PATH));
  }

  planHook(
    plan,
    root,
    { path: hook.path, command: hookCommand(runner, version) },
    t,
  );

  if (isIgnored(root, hook)) plan.kept.push(setup.notExecutable(hook.path));

  return plan;
}

/**
 * Runs `issue-flow topics setup`.
 * @param options - The flags.
 * @param options.dryRun - Whether to write nothing.
 * @param options.json - Whether to answer in JSON, then in English.
 * @param run - Where it writes and runs.
 * @param run.out - Where to write.
 * @param run.cwd - Where it runs.
 * @returns 0 when written or already there.
 * @throws SetupError when it cannot: see `planSetup`.
 * @example topicsSetup({ dryRun: true, json: false }, { out, cwd })
 */
export function topicsSetup(
  options: { dryRun: boolean; json: boolean },
  run: { out: Output; cwd: string },
): number {
  const { out } = run;
  const t = options.json ? messages("en") : out.t;
  const root = checkoutRoot(run.cwd);
  if (root === null) throw new SetupError(t.topics.setup.noCheckout);
  const { changes, kept, writes } = planSetup(root, t);
  for (const line of kept) warn(out, line);
  const written = !options.dryRun && writes.length > 0;
  if (written) {
    for (const write of writes) write();
  }

  if (options.json) {
    emitJson(out, { changes, kept, written });
  } else if (changes.length === 0) {
    out.stdout(`${t.topics.setup.nothing}\n`);
  } else {
    const title = options.dryRun
      ? t.topics.setup.wouldWrite
      : t.topics.setup.writes;

    out.stdout(`${title}\n${changes.map((line) => `  ${line}\n`).join("")}`);
  }

  return 0;
}
