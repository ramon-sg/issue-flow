/**
 * @file Reads the marks the code carries: the header of a stub file, which says who uses
 * something invented and who delivers it, and the concession marks, checked against
 * their files. It does not touch the disk: it gets what was read.
 */
import type { Messages } from "../messages/index.js";
import type { Concession } from "./concessions.js";
import { toLines } from "./fields.js";
import { mayExist, namesTopic, nameTopic, type Repos } from "./names.js";
import { SLUG } from "./parse.js";
import type { Problem } from "./parse.js";

/** Something a stub file invents: `provider` delivers it, `consumer` uses it meanwhile. */
export interface Stub {
  path: string;
  consumer: string;
  provider: string;
}

/** A concession mark found in the code; `slug` is what it says, well written or not. */
export interface ConcessionMark {
  path: string;
  line: number;
  slug: string;
}

const HEADER_LINES = 10;

/** A stub mark, also one with a space before its parenthesis or never closed. */
const STUB_MARK = /STUB(\s*)\(([^()]*)(\)?)/gu;

/** A line break inside a mark, with the sign that continues the comment. */
const COMMENT_SIGNS = /\n\s*(?:\*|\/\/|#|--)*/gu;

/**
 * Reads the header of every stub file.
 * @param files - The content of each `*.stub.*` file, by its path from the repo's root.
 * @param topicIds - The ids of the topics that exist.
 * @param t - The messages of the topics.
 * @param repos - As in `nameTopic`.
 * @returns The well written marks, also those that name an unknown topic, and what is
 * wrong.
 * @example readStubs(new Map([["a.stub.ts", text]]), ids, messages("es").topics).stubs
 */
// oxlint-disable-next-line eslint/max-params -- what is read, what it may name, the words and from where
export function readStubs(
  files: ReadonlyMap<string, string>,
  topicIds: ReadonlySet<string>,
  t: Messages["topics"],
  repos: Repos | null = null,
): { stubs: Stub[]; problems: Problem[] } {
  const read = [...files].map(([path, text]) =>
    readHeader(path, text, { topicIds, repos }, t),
  );

  return {
    stubs: read.flatMap(({ stubs }) => stubs),
    problems: read.flatMap(({ problems }) => problems),
  };
}

/**
 * Finds the stubs whose two topics are done: nobody connected them.
 * @param stubs - The stubs in the code.
 * @param done - The ids of the topics with nothing left to do.
 * @returns Those still to connect.
 * @example pendingStubs(stubs, new Set(["connect-mac", "server"]))
 */
export function pendingStubs(stubs: Stub[], done: ReadonlySet<string>): Stub[] {
  return stubs.filter(
    ({ consumer, provider }) => done.has(consumer) && done.has(provider),
  );
}

/**
 * Finds the stubs that the topics being closed must connect, because after them both
 * sides are done.
 * @param stubs - The stubs in the code.
 * @param closing - The ids of the topics being closed.
 * @param done - The ids of the topics with nothing left to do.
 * @returns Those with a side in `closing` and the other in `closing` or `done`.
 * @example stubsToConnect(stubs, new Set(["server"]), new Set(["connect-mac"]))
 */
export function stubsToConnect(
  stubs: Stub[],
  closing: ReadonlySet<string>,
  done: ReadonlySet<string>,
): Stub[] {
  return stubs.filter(
    ({ consumer, provider }) =>
      (closing.has(consumer) || closing.has(provider)) &&
      [consumer, provider].every((id) => closing.has(id) || done.has(id)),
  );
}

/**
 * Checks the concession marks against the concessions, and the other way around.
 * @param marks - The marks found in the code.
 * @param concessions - Open and paid, of any topic.
 * @param changed - The paths the branch changes.
 * @param t - The messages of the topics.
 * @returns The marks without an open concession, and the open concessions the branch
 * changes that need a mark and have none.
 * @example markProblems(marks, concessions, changed, messages("es").topics)
 */
export function markProblems(
  marks: ConcessionMark[],
  concessions: Concession[],
  changed: ReadonlySet<string>,
  t: Messages["topics"],
): Problem[] {
  const statuses = new Map(concessions.map((one) => [one.slug, one.status]));
  const marked = new Set(marks.map(({ slug }) => slug));

  const orphans = marks.flatMap(({ path, line, slug }) => {
    const status = statuses.get(slug);

    if (status === "open") return [];

    const missing = SLUG.test(slug) ? t.marks.noFile : t.marks.badMark;
    const text = (status === "paid" ? t.marks.paidMark : missing)(line, slug);

    return [{ place: path, text }];
  });

  const unmarked = concessions
    .filter(
      ({ status, code, path, slug }) =>
        status === "open" && code && changed.has(path) && !marked.has(slug),
    )
    .map(({ path, slug }) => ({ place: path, text: t.marks.unmarked(slug) }));

  return [...orphans, ...unmarked];
}

/**
 * Finds the open concessions that wait for a topic being closed.
 * @param all - Open and paid, of any topic.
 * @param closing - The ids of the topics being closed.
 * @returns Those that have to be paid or given another condition.
 * @example concessionsToPay(concessions, new Set(["keychain"]))
 */
export function concessionsToPay(
  all: Concession[],
  closing: ReadonlySet<string>,
): Concession[] {
  return all.filter(
    ({ status, revisit }) =>
      status === "open" && revisit.kind === "topic" && closing.has(revisit.id),
  );
}

/** A mention of a stub mark in a header: a stub, or what is wrong with it. */
interface Mention {
  spaced: boolean;
  names: string[];
  /** Whether it names two ids written as such. */
  paired: boolean;
  wrong: string | null;
}

/**
 * Reads the marks in the first lines of a stub file. Next to a well written one, a
 * mention with a space before its parenthesis is prose, unless it names another pair of
 * ids: that one would be lost.
 * @param path - The file.
 * @param text - Its content.
 * @param known - The topics that exist and how they are named.
 * @param known.topicIds - Their ids.
 * @param known.repos - As in `nameTopic`.
 * @param t - The messages.
 * @returns Its stubs, each one once, and what is wrong.
 */
function readHeader(
  path: string,
  text: string,
  known: { topicIds: ReadonlySet<string>; repos: Repos | null },
  t: Messages["topics"],
): { stubs: Stub[]; problems: Problem[] } {
  const { topicIds, repos } = known;
  const header = toLines(text).slice(0, HEADER_LINES).join("\n");
  const mentions = [...header.matchAll(STUB_MARK)].map((match) =>
    readMention(match, repos, t),
  );

  const declared = new Set(
    mentions.flatMap(({ wrong, names }) =>
      wrong === null ? [names.join()] : [],
    ),
  );

  const marks = mentions.filter(
    ({ spaced, paired, names }) =>
      declared.size === 0 || !spaced || (paired && !declared.has(names.join())),
  );

  const stubs = new Map<string, Stub>();
  const problems = new Set(marks.length === 0 ? [t.marks.noStub] : []);

  for (const { names, wrong } of marks) {
    if (wrong !== null) {
      problems.add(wrong);
      continue;
    }

    const [consumer = "", provider = ""] = names;

    stubs.set(names.join(), { path, consumer, provider });

    for (const id of names.filter((name) => !mayExist(name, topicIds))) {
      problems.add(t.marks.unknownTopic(id));
    }
  }

  return {
    stubs: [...stubs.values()],
    problems: [...problems].map((problem) => ({ place: path, text: problem })),
  };
}

/**
 * Reads one mention of a stub mark.
 * @param match - What {@link STUB_MARK} found.
 * @param repos - As in `nameTopic`.
 * @param t - The messages.
 * @returns Its two ids and, unless it is well written, what is wrong.
 */
function readMention(
  match: RegExpExecArray,
  repos: Repos | null,
  t: Messages["topics"],
): Mention {
  const [written, space, inside = "", closed] = match;
  const names = inside
    .replaceAll(COMMENT_SIGNS, " ")
    .split(",")
    .map((name) => nameTopic(name.trim(), repos));

  const [consumer = "", provider] = names;
  const spaced = space !== "";
  const paired = names.length === 2 && names.every(namesTopic);
  const shaped = !spaced && closed === ")" && paired;

  if (!shaped) {
    const shown = closed === ")" ? written : (written.split("\n")[0] ?? "");
    const joined = shown.replaceAll(COMMENT_SIGNS, " ");

    return {
      spaced,
      names,
      paired,
      wrong: t.marks.badStub(joined.replaceAll(/\s+/gu, " ").trim()),
    };
  }

  const same = consumer === provider ? t.marks.sameStub(consumer) : null;

  return { spaced, names, paired, wrong: same };
}
