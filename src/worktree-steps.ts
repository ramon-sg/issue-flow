/**
 * @file Runs the steps of `worktrees.setup` and `worktrees.teardown` in a worktree. The
 * setup steps come from `.agents/flow.json` in `origin/<base>`, not from the worktree, so a
 * branch cannot add commands to its own setup, and a main checkout nobody pulled does not
 * leave a new worktree without its install. The teardown steps come from the main
 * checkout's config. A `trusted` step (an install, which runs the lifecycle scripts
 * of `package.json`) runs only if the worktree's code is in `origin/<base>` and has no
 * changes; a `once` step leaves a mark when it works and is not repeated. Two setups of one
 * worktree at a time (the tool's and the session hook's) take turns with a lock. Each step
 * gets the worktree, the main checkout, its block of ports and its Docker suffix in the
 * environment.
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { CONFIG_PATH, isObject } from "./config-base.js";
import { DEFAULT_CONFIG, type FlowConfig } from "./config.js";
import { dockerCleanup, sanitizeLabel } from "./docker.js";
import { git, isClean } from "./git.js";
import { type Output, UsageError, warn } from "./output.js";
import { claimPortBase, portBase, releasePortClaims, sha256 } from "./ports.js";
import { stopApps } from "./stop-apps.js";
import { type Step, worktreesSection } from "./worktree-config.js";

/** Folder, in the worktree's git dir, with a mark per `once` step that worked. */
export const SETUP_MARKS_DIR = "issue-flow-setup";

/** The lock of the setup, in the worktree's git dir. */
const LOCK_NAME = "issue-flow-setup.lock";

/** How old a lock without a pid must be to count as left by a process that died at once. */
const LOCK_NO_PID_MS = 10_000;

/** Tries to take a lock: after removing a dead one, or after losing one to another run. */
const LOCK_ATTEMPTS = 4;

/** Seconds a setup waits for another one of the same worktree. */
const LOCK_WAIT_SECONDS = 600;

/** Hex digits of the hash in the Docker suffix, as in `dockerProject`. */
const SUFFIX_HASH = 6;

/** Where the steps run, and with what. */
export interface StepPlace {
  root: string;
  mainRoot: string;
  base: string;
  config: FlowConfig;
  out: Output;
  remote: boolean;
}

/**
 * The worktree's own git dir.
 * @param root - The worktree.
 * @returns The path.
 */
function gitDir(root: string): string {
  return git(root, ["rev-parse", "--path-format=absolute", "--git-dir"]).out;
}

/**
 * Whether the worktree's code can run an install: its HEAD is in `origin/<base>` and it has
 * no changes to tracked files. A branch of someone else could put anything in the scripts
 * an install runs.
 * @param root - The worktree.
 * @param base - The base branch.
 * @returns True if it is trusted.
 * @example trustedCode(wt, "main")
 */
export function trustedCode(root: string, base: string): boolean {
  return (
    git(root, ["merge-base", "--is-ancestor", "HEAD", `origin/${base}`]).ok &&
    isClean(root, false)
  );
}

/**
 * The environment of a step: the worktree, the main checkout, the first port of its block
 * (if the config has ports) and the suffix of its Docker projects (`<prefix>-<suffix>`).
 * @param place - Where.
 * @param port - The block's first port, or null.
 * @returns The variables.
 * @example stepEnv(place, 21430).ISSUE_FLOW_PORT_BASE // "21430"
 */
export function stepEnv(
  place: StepPlace,
  port: number | null,
): Record<string, string> {
  return {
    ISSUE_FLOW_WORKTREE: place.root,
    ISSUE_FLOW_MAIN_ROOT: place.mainRoot,
    ISSUE_FLOW_DOCKER_SUFFIX: `${sanitizeLabel(basename(place.root))}-${sha256(place.root).slice(0, SUFFIX_HASH)}`,
    ...(port === null ? {} : { ISSUE_FLOW_PORT_BASE: String(port) }),
  };
}

/**
 * Runs one step with `sh -c` in the worktree. Its output goes to stderr, so the stdout of
 * the session hook stays for what Claude must read.
 * @param place - Where.
 * @param step - The step.
 * @param env - The step's variables.
 * @returns True if it worked.
 */
function runStep(
  place: StepPlace,
  step: Step,
  env: Record<string, string>,
): boolean {
  const result = spawnSync("sh", ["-c", step.run], {
    cwd: place.root,
    env: { ...process.env, ...env },
    stdio: ["ignore", 2, 2],
  });

  if (result.status === 0) return true;
  warn(
    place.out,
    place.out.t.steps.stepFailed(
      step.name,
      result.status,
      step.run,
      place.root,
    ),
  );

  return false;
}

/** The setup steps a worktree runs, and where they were read. */
export interface SetupSteps {
  steps: Step[];
  source: string;
  warning: string | null;
}

/**
 * The setup steps: those of `.agents/flow.json` in `origin/<base>`, which a worktree made
 * from it has; none if the file is not there. In a cloud session, without `origin/<base>`,
 * or with a file there that is not valid, those of the checkout's config. The warning says
 * when the main checkout's steps differ, or why they were used.
 * @param place - Where.
 * @returns The steps, where they come from and a warning, or null.
 * @example setupSteps(place).source // "origin/main:.agents/flow.json"
 */
export function setupSteps(place: StepPlace): SetupSteps {
  const local = place.config.worktrees.setup;
  const ref = `origin/${place.base}`;
  const { t } = place.out;
  const fallback = {
    steps: local,
    source: t.steps.mainCheckoutConfig(CONFIG_PATH),
  };

  // NOTE: a cloud session has no other checkout: its steps are those of the session's branch.
  if (
    place.remote ||
    !git(place.mainRoot, ["rev-parse", "-q", "--verify", `${ref}^{commit}`]).ok
  ) {
    return { ...fallback, warning: null };
  }

  const source = `${ref}:${CONFIG_PATH}`;
  const shown = git(place.mainRoot, ["show", source]);
  let steps: Step[];
  try {
    if (shown.ok) {
      const raw: unknown = JSON.parse(shown.out);
      steps = worktreesSection(
        isObject(raw) ? raw.worktrees : undefined,
        DEFAULT_CONFIG.worktrees,
        t,
      ).setup;
    } else {
      steps = DEFAULT_CONFIG.worktrees.setup;
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    return { ...fallback, warning: t.steps.sourceInvalid(source, reason) };
  }

  const differ = JSON.stringify(steps) !== JSON.stringify(local);

  return {
    steps,
    source,
    warning: differ ? t.steps.sourceDiffers(source) : null,
  };
}

/**
 * Checks that `--only` names one of the setup steps.
 * @param place - Where.
 * @param only - The step, or null.
 * @throws UsageError if it names no step.
 * @example checkOnly(place, "deps")
 */
export function checkOnly(place: StepPlace, only: string | null): void {
  if (only === null) return;
  const names = setupSteps(place).steps.map((step) => step.name);
  if (!names.includes(only)) {
    throw new UsageError(
      place.out.t.steps.onlyExpects(CONFIG_PATH, names.join(", "), only),
    );
  }
}

/**
 * Whether nobody holds a lock: its process is gone, or it has no pid and is some seconds old.
 * @param lock - The folder.
 * @returns True if so; false if it is held, or is not there or goes away while looked at.
 */
function isDead(lock: string): boolean {
  const pidFile = join(lock, "pid");

  try {
    if (!existsSync(pidFile)) {
      return Date.now() - statSync(lock).mtimeMs > LOCK_NO_PID_MS;
    }

    const owner = Number(readFileSync(pidFile, "utf8").trim());

    return Number.isInteger(owner) && owner > 0 && !alive(owner);
  } catch {
    return false;
  }
}

/**
 * Removes a dead lock. It is renamed to a name of its own first, which only one run manages,
 * and looked at again there: between seeing it dead and renaming it, another run may have
 * taken it over, and that lock is given back.
 * @param lock - The folder.
 * @returns False if it was held after all.
 */
function removeDead(lock: string): boolean {
  const aside = `${lock}.dead-${process.pid}-${randomUUID()}`;

  try {
    renameSync(lock, aside);
  } catch {
    // NOTE: another run renamed it first; the next attempt sees what is there now.
    return true;
  }

  if (!isDead(aside)) {
    try {
      renameSync(aside, lock);
    } catch {
      // NOTE: a third run took the name meanwhile; this one does not take it either way.
    }

    return false;
  }

  rmSync(aside, { recursive: true, force: true });

  return true;
}

/**
 * Takes a lock without waiting: a folder with the pid. A lock of a process that is gone is
 * taken over, and so is one without a pid that is some seconds old (its process died
 * before writing it).
 * @param lock - The folder; its parent must exist.
 * @returns True if it was taken, false if another process holds it.
 * @example tryLock("/repo/.git/issue-flow-topic-locks/connect-mac")
 */
export function tryLock(lock: string): boolean {
  const pidFile = join(lock, "pid");
  // NOTE: whether the folder this run made was taken from under it before it had its pid.
  let lost = false;

  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    try {
      mkdirSync(lock);
    } catch {
      // NOTE: a folder without a pid after losing one may be it, given back.
      if (!lost || existsSync(pidFile)) {
        if (!isDead(lock) || !removeDead(lock)) return false;
        continue;
      }
    }

    try {
      // NOTE: never over another pid, so only one run gets a folder.
      writeFileSync(pidFile, `${process.pid}\n`, { flag: "wx" });

      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false;
      lost = true;
    }
  }

  return false;
}

/**
 * Takes the setup's lock, waiting while another process holds it.
 * @param lock - The folder.
 * @param out - Where the wait is said.
 * @returns True if it was taken, false if it waited too long.
 */
async function takeLock(lock: string, out: Output): Promise<boolean> {
  for (let waited = 0; waited < LOCK_WAIT_SECONDS; waited += 1) {
    if (tryLock(lock)) return true;
    if (waited === 0) warn(out, out.t.steps.waiting);
    await sleep(1000);
  }

  return false;
}

/**
 * Whether a process is alive.
 * @param pid - The pid.
 * @returns True if it is (or it is another user's).
 */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Prepares a worktree with the setup steps: one (`only`) or all, in order. In the main
 * checkout it does nothing, except in a cloud session, whose checkout is not a worktree. It
 * fixes the block of ports first, so the steps (and the apps after them) agree on it.
 * Never stops on a failed step: it says what to run and goes on. Without steps it says so,
 * unless `quiet` (the session hooks, which run at every start).
 * @param place - Where.
 * @param only - The step to run, or null for all.
 * @param quiet - True to say nothing when there are no steps.
 * @returns True if every step that ran worked.
 * @example await runSetup(place, null)
 */
export async function runSetup(
  place: StepPlace,
  only: string | null,
  quiet = false,
): Promise<boolean> {
  const { root, mainRoot, config, out } = place;
  if (root === mainRoot && !place.remote) return true;
  const found = setupSteps(place);
  if (found.warning !== null) warn(out, found.warning);
  if (found.steps.length === 0 && !quiet) {
    warn(out, out.t.steps.noSteps(found.source));
  }

  const chosen = found.steps.filter(
    (step) => only === null || step.name === only,
  );

  const ports = config.worktrees.ports;
  const port = ports === null ? null : await claimPortBase(ports, root, null);
  if (ports !== null && port === null) warn(out, out.t.steps.noFreeBlock);
  if (chosen.length === 0) return true;
  const lock = join(gitDir(root), LOCK_NAME);
  if (!(await takeLock(lock, out))) {
    warn(out, out.t.steps.lockTimeout(LOCK_WAIT_SECONDS, root));

    return false;
  }

  try {
    return chosen
      .map((step) => setupStep(place, step, stepEnv(place, port)))
      .every(Boolean);
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/**
 * One setup step: skipped if it is `once` and already worked, or `trusted` and the code is
 * not; run otherwise, leaving its mark if it is `once`.
 * @param place - Where.
 * @param step - The step.
 * @param env - Its variables.
 * @returns True unless it ran and failed.
 */
function setupStep(
  place: StepPlace,
  step: Step,
  env: Record<string, string>,
): boolean {
  const mark = join(gitDir(place.root), SETUP_MARKS_DIR, step.name);
  if (step.once && existsSync(mark)) return true;
  if (step.trusted && !place.remote && !trustedCode(place.root, place.base)) {
    warn(
      place.out,
      place.out.t.steps.skipped(step.name, place.base, step.run, place.root),
    );

    return true;
  }

  if (!runStep(place, step, env)) return false;
  if (step.once) {
    mkdirSync(join(gitDir(place.root), SETUP_MARKS_DIR), { recursive: true });
    writeFileSync(mark, "");
  }

  return true;
}

/**
 * Cleans a worktree before it is deleted: its apps and then its teardown steps (if the
 * folder still exists), so a step that drops a database finds nobody connected; then its
 * block of ports and its Docker. Never stops: a step or a Docker that
 * fails gets a warning, because a cleanup cannot block the deletion.
 * @param place - Where; the folder may be gone already.
 * @returns True if nothing failed.
 * @example await teardownWorktree(place)
 */
export async function teardownWorktree(place: StepPlace): Promise<boolean> {
  const { root, config, out } = place;
  const ports = config.worktrees.ports;
  let ok = true;
  if (existsSync(root)) {
    const base = ports === null ? null : portBase(ports, root);
    if (ports !== null && base !== null) await stopApps(ports, base, root, out);
    const env = stepEnv(place, base);
    for (const step of config.worktrees.teardown) {
      ok = runStep(place, step, env) && ok;
    }
  }

  releasePortClaims(root, null);
  const docker = dockerCleanup(config.worktrees.dockerProjects, root);
  if (!docker.dockerRunning) warn(out, out.t.steps.dockerOff);
  if (docker.failed.length > 0) {
    warn(out, out.t.steps.dockerFailed(docker.failed.join(", ")));
  }

  return ok && docker.dockerRunning && docker.failed.length === 0;
}
