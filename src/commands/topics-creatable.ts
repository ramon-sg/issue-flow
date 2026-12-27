/**
 * @file `issue-flow topics creatable <id>`: whether the issue of a topic can be created, in
 * the main repo or in the one it is worked in. `topics start` asks the same before creating.
 */
import { originOf } from "../board-config.js";
import { locateRepo } from "../git.js";
import { flowCommand } from "../start-state.js";
import type { Messages } from "../messages/index.js";
import { warn } from "../output.js";
import { TOPICS_DIR, type Topic } from "../topics/parse.js";
import { isForeign } from "../topics/repos.js";
import type { TopicStatus } from "../topics/status.js";
import { visibilityObstacles } from "../topics/visibility.js";
import {
  nameGuide,
  readState,
  type TopicsRun,
  type TopicsState,
} from "./topics.js";

/**
 * The repo a topic is worked in, if it is not the main one.
 * @param topic - Whose `Repo` is looked at.
 * @param main - The main one, as `owner/repo`.
 * @returns Its `owner/repo`, or null.
 * @example otherRepoOf({ repo: "acme/api" }, "acme/widgets") // "acme/api"
 */
export function otherRepoOf(
  topic: Pick<Topic, "repo">,
  main: string,
): string | null {
  return isForeign(topic, main) ? topic.repo : null;
}

/**
 * Names an issue as the person in the main repo has to read it.
 * @param number - Its number.
 * @param other - Its repo if it is not the main one, or null.
 * @returns `#12`, or `owner/repo#12`.
 * @example issueName(12, "acme/api") // "acme/api#12"
 */
export function issueName(number: number, other: string | null): string {
  return `${other ?? ""}#${number}`;
}

/**
 * Why a topic of another repo cannot be judged from this checkout. The topics are read from
 * its origin, so it has to be the main repo: with `-R` or `GH_REPO` it may be another one,
 * whose visibility and issues say nothing of these topics.
 * @param run - Where the command runs.
 * @returns The reason, or nothing.
 * @example mainObstacle(run) // []
 */
export function mainObstacle(run: TopicsRun): string[] {
  const { out, cwd, repo } = run;
  const root = locateRepo(cwd)?.mainRoot ?? cwd;
  const origin = originOf(root);

  return origin?.toLowerCase() === repo.toLowerCase()
    ? []
    : [
        out.t.topics.creatable.otherMain(
          origin ?? out.t.start.error.notOnGithub,
          repo,
        ),
      ];
}

/**
 * Why the state of a topic does not let its issue be created.
 * @param topic - The one to create it for.
 * @param status - Where it stands.
 * @param main - The main repo, as `owner/repo`.
 * @param t - What to say it with.
 * @returns The reason, or nothing if it is free.
 */
// oxlint-disable-next-line eslint/max-params -- the topic, where it stands, the main repo and the words
function stateObstacle(
  topic: Topic,
  status: TopicStatus,
  main: string,
  t: Messages["topics"],
): string[] {
  const other = otherRepoOf(topic, main);
  const issue = issueName(status.issue?.number ?? 0, other);
  const { creatable } = t;

  switch (status.state) {
    case "free":
      return [];
    case "blocked":
      return [creatable.waits(status.waitingFor.join(", "))];
    case "with-issue":
    case "in-progress":
      return [creatable.hasIssue(issue)];
    case "done":
      return [creatable.done(issue)];
    case "discarded":
      return [creatable.discarded(issue)];
    case "unread":
      return [creatable.unread(topic.id, other ?? main)];
  }
}

/**
 * What is badly written in a topic or in its group: the issue would lack its goal.
 * @param id - The id of the topic.
 * @param state - What was read.
 * @returns One line for each problem, with its place.
 */
function formatProblems(id: string, state: TopicsState): string[] {
  const { topics, problems } = state.parsed;
  const places = new Set(
    topics
      .filter((topic) => topic.id === id)
      .flatMap(({ path, group }) =>
        group === null ? [path] : [path, `${TOPICS_DIR}/${group}`],
      ),
  );

  return problems
    .filter(({ place }) => places.has(place))
    .map(({ place, text }) => `${place}: ${text}`);
}

/**
 * Finds why the issue of a topic cannot be created: the guard against creating it twice,
 * too early or where more people would read it. GitHub is asked who sees the repos only if
 * nothing else stops it, and only for a topic of another repo.
 * @param id - The id of the topic.
 * @param state - What was read.
 * @param run - Where the command runs.
 * @returns The reasons; none if it is free and well written.
 * @example await obstacles("connect-mac", state, run)
 */
export async function obstacles(
  id: string,
  state: TopicsState,
  run: TopicsRun,
): Promise<string[]> {
  const { repo: main } = run;
  const t = run.out.t.topics;
  const status = state.statuses.get(id);
  const topic = state.parsed.topics.find((one) => one.id === id);

  if (status === undefined || topic === undefined) {
    return state.parsed.groups.some((group) => group.id === id)
      ? [t.creatable.isGroup(id)]
      : [t.creatable.unknown(id)];
  }

  const other = otherRepoOf(topic, main);
  const wrong = other === null ? [] : mainObstacle(run);

  if (wrong.length > 0) return wrong;
  const reasons = [
    ...stateObstacle(topic, status, main, t),
    // NOTE: the issue of a topic of another repo is not in this list; if that repo's came
    // incomplete, the topic is unread.
    ...(state.issuesCut && other === null ? [t.creatable.issuesCut] : []),
    ...formatProblems(id, state),
  ];

  return reasons.length > 0 || other === null
    ? reasons
    : visibilityObstacles(other, main, t);
}

/**
 * `topics creatable <id>`: says whether the issue of a topic can be created and, for one of
 * another repo, with which command: from here it would go to the wrong one.
 * @param id - The id of the topic.
 * @param run - Where the command runs.
 * @returns 0 if it can; 1 with the reasons if not.
 * @throws GitReadError if git fails; GitHubError if GitHub does.
 * @example await topicsCreatable("connect-mac", run)
 */
export async function topicsCreatable(
  id: string,
  run: TopicsRun,
): Promise<number> {
  const { out, cwd, repo } = run;
  const state = await readState(run);
  const reasons = await obstacles(id, state, run);

  for (const warning of state.warnings) warn(out, warning);
  for (const reason of reasons) warn(out, reason);
  if (formatProblems(id, state).length > 0) nameGuide(run);
  if (reasons.length > 0) return 1;
  const { yes, yesThere } = out.t.topics.creatable;
  const other = state.parsed.topics
    .filter((topic) => topic.id === id)
    .map((topic) => otherRepoOf(topic, repo))
    .find((name) => name !== null);

  out.stdout(
    other === undefined
      ? `${yes(id)}\n`
      : `${yesThere(id, other, flowCommand(cwd, ["topics", "start", id]))}\n`,
  );

  return 0;
}
