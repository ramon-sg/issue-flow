// Tests of the state of each topic: what comes out of each mix of issue, PR and awaited
// topics, and of the marks a PR body carries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { attentionOf, withMark } from "../dist/pr-marks.js";
import {
  AUTOPILOT_LABEL,
  HUMAN_LABEL,
  TOPIC_LABEL,
  openIssuesOf,
  shortReferences,
  topicOfIssue,
  topicStatuses,
} from "../dist/topics/status.js";

const REPO = "acme/widgets";
const ISSUE = 12;

const topic = (id, waitsFor = []) => ({
  id,
  path: `docs/topics/${id}.md`,
  group: null,
  title: id,
  summary: "",
  phase: null,
  repo: null,
  waitsFor,
  invents: [],
  doneWhen: "",
  description: "",
});

const issue = (changes = {}) => ({
  number: ISSUE,
  url: `https://github.com/${REPO}/issues/${changes.number ?? ISSUE}`,
  state: "OPEN",
  stateReason: null,
  body: "Something\n\nTema: `list`\n",
  labels: [TOPIC_LABEL],
  ...changes,
});

const closed = (stateReason, changes = {}) =>
  issue({ state: "CLOSED", stateReason, ...changes });

const pr = (changes = {}) => ({
  number: 20,
  state: "OPEN",
  draft: false,
  branch: `feat/${ISSUE}-list`,
  head: "abc",
  fork: false,
  title: "List",
  body: "",
  baseRepo: REPO,
  url: `https://github.com/${REPO}/pull/20`,
  ...changes,
});

const statusOfList = (issues, prs = []) =>
  topicStatuses([topic("list")], issues, prs, REPO).get("list");

const stateOfList = (issues, prs) => statusOfList(issues, prs).state;

test("the labels of the topics", () => {
  assert.deepEqual(
    [TOPIC_LABEL, AUTOPILOT_LABEL, HUMAN_LABEL],
    ["topic", "autopilot", "needs-human"],
  );
});

test("a topic without issue is free", () => {
  assert.deepEqual(statusOfList([]), {
    state: "free",
    issue: null,
    prs: [],
    waitingFor: [],
  });
});

test("an open issue without PRs only has an issue", () => {
  const open = issue();

  assert.deepEqual(statusOfList([open]), {
    state: "with-issue",
    issue: open,
    prs: [],
    waitingFor: [],
  });
});

for (const [name, changes] of [
  ["open", {}],
  ["merged, with stages left", { state: "MERGED" }],
  ["found by its body", { branch: "claude/x", body: `Part of #${ISSUE}` }],
  [
    "found by the URL of the issue",
    {
      branch: "claude/x",
      body: `Closes https://github.com/${REPO}/issues/${ISSUE}`,
    },
  ],
]) {
  test(`a PR ${name} puts the topic in progress`, () => {
    assert.equal(stateOfList([issue()], [pr(changes)]), "in-progress");
  });
}

for (const [name, changes] of [
  ["closed without merging", { state: "CLOSED" }],
  ["from a fork", { fork: true }],
  ["of another issue", { branch: "feat/13-other" }],
  [
    "that closes one of another repo",
    { branch: "claude/x", body: `Closes acme/other#${ISSUE}` },
  ],
]) {
  test(`a PR ${name} does not count`, () => {
    const status = statusOfList([issue()], [pr(changes)]);

    assert.equal(status.state, "with-issue");
    assert.deepEqual(status.prs, []);
  });
}

test("each PR says its state and its mark, if it is of the last commit", () => {
  const prs = [
    pr({ draft: true, body: withMark("", "blocked", "abc") }),
    pr({ number: 21, body: withMark("", "ready", "old") }),
  ];

  assert.deepEqual(statusOfList([issue()], prs).prs, [
    {
      number: 20,
      url: prs[0].url,
      state: "OPEN",
      draft: true,
      attention: "blocked",
    },
    {
      number: 21,
      url: prs[1].url,
      state: "OPEN",
      draft: false,
      attention: null,
    },
  ]);
});

test("a merged PR no longer waits for the person", () => {
  const merged = pr({ state: "MERGED", body: withMark("", "ready", "abc") });

  assert.equal(statusOfList([issue()], [merged]).prs[0].attention, null);
});

test("a completed issue is done, also without a reason, and another is discarded", () => {
  assert.equal(stateOfList([closed("completed")]), "done");
  assert.equal(stateOfList([closed("COMPLETED")]), "done");
  assert.equal(stateOfList([closed(null)]), "done");
  assert.equal(stateOfList([closed("not_planned")]), "discarded");
  assert.equal(stateOfList([closed("duplicate")]), "discarded");
});

test("of several issues wins the open one, then the done one, then the newest", () => {
  const discarded = closed("not_planned", { number: 15 });
  const done = closed("completed", { number: 14 });
  const newerDone = closed("completed", { number: 16 });

  assert.equal(statusOfList([discarded, issue()]).issue.number, ISSUE);
  assert.equal(statusOfList([newerDone, issue()]).issue.number, ISSUE);
  assert.equal(statusOfList([discarded, done]).issue.number, 14);
  assert.equal(statusOfList([done, newerDone]).issue.number, 16);
});

for (const [stateReason, state, waitingFor] of [
  ["completed", "free", []],
  [null, "free", []],
  ["not_planned", "blocked", ["list"]],
]) {
  test(`a topic that waits for one closed as ${stateReason} is ${state}`, () => {
    const topics = [topic("list"), topic("detail", ["list"])];
    const status = topicStatuses(topics, [closed(stateReason)], [], REPO).get(
      "detail",
    );

    assert.equal(status.state, state);
    assert.deepEqual(status.waitingFor, waitingFor);
  });
}

test("a topic waits for one without issue, and its own issue wins over the wait", () => {
  const topics = [topic("list"), topic("detail", ["list"])];
  const own = issue({ number: 13, body: "Tema: `detail`" });

  assert.equal(
    topicStatuses(topics, [], [], REPO).get("detail").state,
    "blocked",
  );

  const status = topicStatuses(topics, [own], [], REPO).get("detail");

  assert.equal(status.state, "with-issue");
  assert.deepEqual(status.waitingFor, ["list"]);
});

test("the open issues of a topic, newest first", () => {
  const issues = [
    issue(),
    closed("completed", { number: 30 }),
    issue({ number: 25 }),
    issue({ number: 26, body: "Tema: `detail`" }),
  ];

  assert.deepEqual(
    openIssuesOf("list", issues).map(({ number }) => number),
    [25, ISSUE],
  );
});

test("the topic of an issue is its last topic line, also with CRLF", () => {
  assert.equal(
    topicOfIssue("Something\r\n\r\nTema: `list-one`\r\n"),
    "list-one",
  );
  assert.equal(topicOfIssue("Tema: `example`\n\nTema: `list`"), "list");
});

test("prose, an empty body and a topic of another repo name no topic", () => {
  assert.equal(topicOfIssue("The Tema: `list` comes later"), null);
  assert.equal(topicOfIssue(""), null);
  assert.equal(topicOfIssue("Tema: `acme/widgets:x`"), null);
});

for (const [body, expected] of [
  ["Closes https://github.com/acme/widgets/issues/7", "Closes #7"],
  ["Closes Acme/Widgets#7", "Closes #7"],
  ["Closes #7", "Closes #7"],
  ["Closes acme/other#7", "Closes acme/other#7"],
  ["Closes other-acme/widgets#7", "Closes other-acme/widgets#7"],
  [
    "Closes https://github.com/acme/other/issues/7",
    "Closes https://github.com/acme/other/issues/7",
  ],
]) {
  test(`shortReferences reads ${body}`, () => {
    assert.equal(shortReferences(body, REPO), expected);
  });
}

test("a mark counts only for the last commit", () => {
  const body = withMark("Closes #7", "ready", "abc");
  assert.equal(body, "Closes #7\n\n<!-- issue-flow:ready sha=abc -->");
  assert.equal(attentionOf(body, "abc"), "ready");
  assert.equal(attentionOf(body, "def"), null);
  assert.equal(
    withMark(body, "blocked", "abc").match(/issue-flow:/g).length,
    1,
  );
  assert.equal(withMark(body, null, "abc"), "Closes #7");
});

test("an empty body gets only the mark, and a quoted example is not one", () => {
  const example = "Writes `<!-- issue-flow:ready sha=<commit> -->`.";

  assert.equal(
    withMark("", "blocked", "abc"),
    "<!-- issue-flow:blocked sha=abc -->",
  );
  assert.equal(attentionOf(example, "<commit>"), null);
  assert.equal(withMark(example, null, "abc"), example);
});

test("every old mark goes, wherever it is, and the one of the head is read", () => {
  const body =
    "<!-- issue-flow:ready sha=old -->\r\n\r\nText\r\n\r\n<!-- issue-flow:blocked sha=abc -->\r\n";

  assert.equal(attentionOf(body, "abc"), "blocked");
  assert.equal(
    withMark(body, "ready", "def"),
    "\r\n\r\nText\r\n\r\n\r\n<!-- issue-flow:ready sha=def -->",
  );
});
