/**
 * @file Reads the marks the code carries: the header of a stub file, which says who uses
 * something invented and who delivers it, and the concession marks, checked against
 * their files. It does not touch the disk: it gets what was read.
 */
import type { Messages } from "../messages/index.js";
import type { Concession } from "./concessions.js";
import { toLines } from "./fields.js";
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

/**
 * Reads the header of every stub file.
 * @param files - The content of each `*.stub.*` file, by its path from the repo's root.
 * @param topicIds - The ids of the topics that exist.
 * @param t - The messages of the topics.
 * @returns The well written marks, also those that name an unknown topic, and what is
 * wrong.
 * @example readStubs(new Map([["a.stub.ts", text]]), ids, messages("es").topics).stubs
 */
export function readStubs(
  files: ReadonlyMap<string, string>,
  topicIds: ReadonlySet<string>,
  t: Messages["topics"],
): { stubs: Stub[]; problems: Problem[] } {
  const read = [...files].map(([path, text]) =>
    readHeader(path, text, topicIds, t),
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

/**
 * Reads the marks in the first lines of a stub file.
 * @param path - The file.
 * @param text - Its content.
 * @param topicIds - The ids of the topics that exist.
 * @param t - The messages.
 * @returns Its stubs and what is wrong.
 */
function readHeader(
  path: string,
  text: string,
  topicIds: ReadonlySet<string>,
  t: Messages["topics"],
): { stubs: Stub[]; problems: Problem[] } {
  const header = toLines(text).slice(0, HEADER_LINES).join("\n");
  const marks = [...header.matchAll(STUB_MARK)];
  const stubs: Stub[] = [];
  const problems = marks.length === 0 ? [t.marks.noStub] : [];

  for (const [written, space, inside = "", closed] of marks) {
    const names = inside.split(",").map((name) => name.trim());
    const [consumer = "", provider = ""] = names;
    const shaped =
      space === "" &&
      closed === ")" &&
      names.length === 2 &&
      names.every((name) => SLUG.test(name));

    if (!shaped) {
      const shown = closed === ")" ? written : (written.split("\n")[0] ?? "");

      problems.push(t.marks.badStub(shown.replaceAll(/\s+/gu, " ").trim()));
    } else if (consumer === provider) {
      problems.push(t.marks.sameStub(consumer));
    } else {
      stubs.push({ path, consumer, provider });
      problems.push(
        ...names.filter((id) => !topicIds.has(id)).map(t.marks.unknownTopic),
      );
    }
  }

  return {
    stubs,
    problems: problems.map((problem) => ({ place: path, text: problem })),
  };
}
