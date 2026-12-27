/** @file Which GitHub repo a command is about. */
import {
  GitHubError,
  InvalidRepoEnvError,
  resolveRepo,
} from "@ramon-sg/github-rest";
import type { FlowConfig } from "./config.js";
import type { Messages } from "./messages/index.js";
import { UsageError } from "./output.js";

/** `owner/repo`. */
const REPO = /^[^/\s]+\/[^/\s]+$/u;

/**
 * The repo of the command: `-R`, then the config's `repo`, then `GH_REPO`, then origin.
 * @param flag - The `-R` value.
 * @param config - Whose `repo` comes before the environment.
 * @param cwd - The checkout, for `origin`.
 * @param t - What errors are said with.
 * @returns `owner/repo`.
 * @throws UsageError if `-R` or `GH_REPO` is malformed; GitHubError if there is no repo.
 */
export function repoOf(
  flag: string | undefined,
  config: FlowConfig,
  cwd: string,
  t: Messages,
): string {
  if (flag !== undefined && !REPO.test(flag)) {
    throw new UsageError(t.cli.repoFlag(flag));
  }

  let repo: string | null;
  try {
    repo = resolveRepo(flag ?? config.repo ?? undefined, cwd);
  } catch (error) {
    if (error instanceof InvalidRepoEnvError) {
      throw new UsageError(error.message);
    }

    throw error;
  }

  if (repo === null) throw new GitHubError(t.cantTellRepo, 0);

  return repo;
}
