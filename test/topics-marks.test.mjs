// Tests of the marks of what was invented and what was conceded in the code: the headers
// of the stub files, who has to connect them, and the concession marks against their files.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  concessionsToPay,
  markProblems,
  pendingStubs,
  readStubs,
  stubsToConnect,
} from "../dist/topics/marks.js";
import { messages } from "../dist/messages/index.js";

const t = messages("es").topics;
const STUB = "ST" + "UB";
const MARK = "CONCES" + "SION";
const PATH = "src/peers.stub.ts";
const IDS = new Set(["a", "b"]);

const read = (text) => readStubs(new Map([[PATH, text]]), IDS, t);
const problem = (text) => ({ place: PATH, text });
const found = { path: PATH, consumer: "a", provider: "b" };

test("a stub header is read, also with CRLF and inside a file comment", () => {
  for (const text of [
    `// ${STUB}(a, b)\nexport const peers = [];\n`,
    `/**\r\n * @file ${STUB}(a, b): the list of peers\r\n */\r\n`,
    `${"\n".repeat(9)}# ${STUB}( a ,b )\n`,
  ]) {
    assert.deepEqual(read(text), { stubs: [found], problems: [] });
  }
});

test("a stub without its mark in the first 10 lines is reported", () => {
  for (const text of [
    "export const peers = [];\n",
    `${"\n".repeat(10)}// ${STUB}(a, b)\n`,
  ]) {
    assert.deepEqual(read(text), {
      stubs: [],
      problems: [problem(t.marks.noStub)],
    });
  }
});

test("a mark badly written says what is wrong", () => {
  const cases = [
    [`${STUB}(a)`, t.marks.badStub(`${STUB}(a)`)],
    [`${STUB}()`, t.marks.badStub(`${STUB}()`)],
    [`${STUB}(a, b, c)`, t.marks.badStub(`${STUB}(a, b, c)`)],
    [`${STUB}(a, b,)`, t.marks.badStub(`${STUB}(a, b,)`)],
    [`${STUB}(a, B c)`, t.marks.badStub(`${STUB}(a, B c)`)],
    [`${STUB}(a, b`, t.marks.badStub(`${STUB}(a, b`)],
    [`${STUB}(a, b(1))`, t.marks.badStub(`${STUB}(a, b`)],
    [`${STUB} (a, b)`, t.marks.badStub(`${STUB} (a, b)`)],
    [`${STUB}(a, a)`, t.marks.sameStub("a")],
  ];

  for (const [mark, text] of cases) {
    assert.deepEqual(
      read(`// ${mark}\n`),
      { stubs: [], problems: [problem(text)] },
      mark,
    );
  }
});

test("a mark that names a topic that does not exist is reported", () => {
  assert.deepEqual(read(`// ${STUB}(a, nope)\n`), {
    stubs: [{ ...found, provider: "nope" }],
    problems: [problem(t.marks.unknownTopic("nope"))],
  });
});

test("a bad mark is reported even next to a good one", () => {
  assert.deepEqual(read(`// ${STUB}(a)\n// ${STUB}(a, b)\n`), {
    stubs: [found],
    problems: [problem(t.marks.badStub(`${STUB}(a)`))],
  });
});

test("a stub is pending when its two topics are done", () => {
  assert.deepEqual(pendingStubs([found], new Set(["a", "b"])), [found]);
  assert.deepEqual(pendingStubs([found], new Set(["a"])), []);
  assert.deepEqual(pendingStubs([found], new Set(["b"])), []);
});

test("the second topic to finish has to connect the stub", () => {
  const connect = (closing, done) =>
    stubsToConnect([found], new Set(closing), new Set(done));

  assert.deepEqual(connect(["a"], ["b"]), [found]);
  assert.deepEqual(connect(["b"], ["a"]), [found]);
  assert.deepEqual(connect(["a", "b"], []), [found]);
  assert.deepEqual(connect(["a"], []), []);
  assert.deepEqual(connect(["b"], []), []);
  assert.deepEqual(connect([], ["a", "b"]), []);
});

const concession = (slug, rest = {}) => ({
  slug,
  path: `docs/topics/concessions/${slug}.md`,
  status: "open",
  code: true,
  revisit: { kind: "topic", id: "a" },
  ...rest,
});
const mark = (slug, line = 3) => ({ path: "src/peers.ts", line, slug });

test("a concession mark needs its file, and an open one", () => {
  const all = [concession("open"), concession("old", { status: "paid" })];
  const marks = [
    mark("open"),
    mark("old", 4),
    mark("none"),
    mark("No file", 7),
  ];

  assert.deepEqual(markProblems(marks, all, new Set(), t), [
    { place: "src/peers.ts", text: t.marks.paidMark(4, "old") },
    { place: "src/peers.ts", text: t.marks.noFile(3, "none") },
    { place: "src/peers.ts", text: t.marks.badMark(7, "No file") },
  ]);
});

test("an open concession the branch changes has its mark in the code", () => {
  const bare = concession("bare");
  const changed = new Set([bare.path]);

  assert.deepEqual(markProblems([], [bare], changed, t), [
    { place: bare.path, text: t.marks.unmarked("bare") },
  ]);
  assert.deepEqual(markProblems([mark("bare")], [bare], changed, t), []);
  assert.deepEqual(markProblems([], [bare], new Set(["src/x.ts"]), t), []);

  for (const rest of [{ code: false }, { status: "paid" }]) {
    assert.deepEqual(
      markProblems([], [concession("bare", rest)], changed, t),
      [],
    );
  }
});

test("the open concessions that wait for a closing topic are to pay", () => {
  const due = concession("due");
  const all = [
    due,
    concession("paid", { status: "paid" }),
    concession("other", { revisit: { kind: "topic", id: "b" } }),
    concession("dated", { revisit: { kind: "date", date: "2020-01-01" } }),
    concession("signal", { revisit: { kind: "signal", text: "a" } }),
  ];

  assert.deepEqual(concessionsToPay(all, new Set(["a"])), [due]);
});

test("the messages of the marks say what to write in both languages", () => {
  for (const lang of ["es", "en"]) {
    const { marks } = messages(lang).topics;

    assert.match(marks.noStub, /10/u);
    assert.ok(marks.noFile(3, "x").includes(`${MARK}(x)`));
  }
});
