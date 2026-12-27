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

test("a mention with a space is prose next to a valid mark", () => {
  for (const mention of [`${STUB} (temporary)`, `${STUB} (a, b)`]) {
    const text = `// ${STUB}(a, b)\n// This ${mention} goes away.\n`;

    assert.deepEqual(read(text), { stubs: [found], problems: [] }, mention);
  }

  assert.deepEqual(read(`// This ${STUB} (temporary) goes away.\n`), {
    stubs: [],
    problems: [problem(t.marks.badStub(`${STUB} (temporary)`))],
  });
});

test("the same mark written twice gives one stub", () => {
  assert.deepEqual(read(`// ${STUB}(a, b)\n// ${STUB}( a , b )\n`), {
    stubs: [found],
    problems: [],
  });
  assert.deepEqual(read(`// ${STUB}(a, nope)\n// ${STUB}(a, nope)\n`), {
    stubs: [{ ...found, provider: "nope" }],
    problems: [problem(t.marks.unknownTopic("nope"))],
  });
});

test("a bad mark over several lines is shown without the comment signs", () => {
  for (const [sign, eol] of [
    [" *", "\n"],
    ["//", "\r\n"],
    ["#", "\n"],
  ]) {
    const text = [`${sign} ${STUB}(a,`, `${sign}  B c,`, `${sign} d)`].join(
      eol,
    );

    assert.deepEqual(
      read(text).problems,
      [problem(t.marks.badStub(`${STUB}(a, B c, d)`))],
      sign,
    );
  }
});

test("a BOM does not hide the mark, and line 11 with CRLF is too far", () => {
  assert.deepEqual(read(`\uFEFF${STUB}(a, b)\r\n`), {
    stubs: [found],
    problems: [],
  });
  assert.deepEqual(read(`${"\r\n".repeat(9)}// ${STUB}(a, b)`).stubs, [found]);
  assert.deepEqual(read(`${"\r\n".repeat(10)}// ${STUB}(a, b)`), {
    stubs: [],
    problems: [problem(t.marks.noStub)],
  });
});

test("closing one side connects its stubs, not those already pending", () => {
  const pending = { path: "src/old.stub.ts", consumer: "c", provider: "d" };
  const done = new Set(["b", "c", "d"]);

  assert.deepEqual(stubsToConnect([found, pending], new Set(["a"]), done), [
    found,
  ]);
  assert.deepEqual(pendingStubs([found, pending], done), [pending]);
});

test("every message of the marks says what to write in both languages", () => {
  const form = new RegExp(`${STUB}\\(<[^>]+>, <[^>]+>\\)`, "u");

  for (const lang of ["es", "en"]) {
    const { marks } = messages(lang).topics;
    const texts = {
      noStub: [marks.noStub, form, /10/u],
      badStub: [marks.badStub("written"), form, /written/u],
      sameStub: [marks.sameStub("twice-id"), /twice-id/u],
      unknownTopic: [marks.unknownTopic("nope-id"), /nope-id/u],
      noFile: [marks.noFile(3, "x"), /3/u, `${MARK}(x)`, /concessions\//u],
      badMark: [marks.badMark(4, "X y"), /4/u, `${MARK}(X y)`],
      paidMark: [marks.paidMark(5, "old"), /5/u, /old/u],
      unmarked: [marks.unmarked("bare"), `${MARK}(bare)`, /code: none/u],
    };

    assert.deepEqual(Object.keys(marks).sort(), Object.keys(texts).sort());

    for (const [name, [text, ...parts]] of Object.entries(texts)) {
      for (const part of parts) {
        assert.ok(
          typeof part === "string" ? text.includes(part) : part.test(text),
          `${lang} ${name}: ${text}`,
        );
      }
    }
  }
});

test("a mark wrapped over comment lines is valid", () => {
  for (const [sign, eol] of [
    [" *", "\n"],
    ["//", "\r\n"],
    ["#", "\n"],
    ["--", "\n"],
  ]) {
    const text = [`${sign} ${STUB}(a,`, `${sign}  b)`].join(eol);

    assert.deepEqual(read(text), { stubs: [found], problems: [] }, sign);
  }
});

test("a spaced mention of another pair is not dropped next to a valid mark", () => {
  for (const mention of [`${STUB} (b, a)`, `${STUB} (c, d)`]) {
    assert.deepEqual(read(`// ${STUB}(a, b)\n// ${mention}\n`), {
      stubs: [found],
      problems: [problem(t.marks.badStub(mention))],
    });
  }
});

test("closing one side of a pending stub asks to connect it", () => {
  const pending = { path: "src/old.stub.ts", consumer: "c", provider: "d" };
  const done = new Set(["c", "d"]);

  assert.deepEqual(stubsToConnect([pending], new Set(["c"]), done), [pending]);
});
