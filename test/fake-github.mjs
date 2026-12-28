// A GitHub with state, for the tests of `issue start`: fake-gh.mjs hands the call here when
// FAKE_GH_WORLD names a JSON file. It answers the REST calls github-rest makes for one repo,
// reads the branches from a real bare origin, and saves PRs it creates or edits back to the
// file. GraphQL always fails, as in Claude's cloud. `issuesFail` makes listing issues fail, `pullsFail` makes listing PRs fail and `retitleFails` changing a PR's title.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const PAGE_REST = /[?&]page=(\d+)/;

// It exits once the write is done: before, a large answer is cut (Node 20 on macOS).
function answer(status, body) {
  if (status >= 300)
    process.stderr.write(`gh: ${body?.message ?? "error"} (HTTP ${status})\n`);
  process.stdout.write(JSON.stringify(body ?? {}), () =>
    process.exit(status >= 300 ? 1 : 0),
  );
}

function originHeads(world) {
  const out = execFileSync(
    "git",
    [
      "--git-dir",
      world.origin,
      "for-each-ref",
      "--format=%(refname:short) %(objectname)",
      "refs/heads",
    ],
    {
      encoding: "utf8",
    },
  );
  return Object.fromEntries(
    out
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split(" ")),
  );
}

function rawPull(world, pull) {
  const full = world.repo;
  return {
    number: pull.number,
    state: pull.state === "open" ? "open" : "closed",
    merged_at:
      pull.state === "merged"
        ? (pull.mergedAt ?? "2026-10-01T00:00:00Z")
        : null,
    updated_at: pull.updatedAt ?? "2026-10-01T00:00:00Z",
    draft: pull.draft ?? false,
    title: pull.title ?? "",
    body: pull.body ?? "",
    html_url: `https://github.com/${full}/pull/${pull.number}`,
    head: {
      ref: pull.branch,
      sha: pull.sha ?? "",
      repo: pull.fork ? { full_name: "someone/widgets" } : { full_name: full },
    },
    base: { ref: pull.base ?? world.defaultBranch, repo: { full_name: full } },
  };
}

function refs(body, number) {
  return new RegExp(
    `\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|part of):?\\s*#${number}(?![0-9])`,
    "i",
  ).test(body ?? "");
}

// The other repos of `world.repos`, by name: { issues, pulls, files, refs, fails, filesFail,
// issuesPageFails, visibility, noLabel, noContents }. `files` holds the text of each file by its path, in
// the default branch, and `refs`, if given, those of each other branch by its name. One with `origin` is a whole world of its own, where work can start:
// here it only answers its files.
function other(world, route, params, page) {
  const match =
    /^repos\/([^/]+\/[^/]+)(?:\/(issues|pulls|contents|labels|branches)(?:\/(.+))?)?$/.exec(
      route,
    );
  const name = Object.keys(world.repos ?? {}).find(
    (key) => key.toLowerCase() === match?.[1].toLowerCase(),
  );
  if (name === undefined) return false;
  const [, , kind, rest] = match;
  const repo = world.repos[name];
  if (repo.origin !== undefined && kind !== "contents") return false;
  if (repo.fails) answer(503, { message: "Service Unavailable" });
  else if (kind === undefined) answer(200, repoOf({ ...repo, repo: name }));
  else if (kind === "labels") label(repo, rest);
  else if (kind === "branches") branch(repo, decodeURIComponent(rest));
  else if (kind === "issues") {
    if (repo.issuesPageFails && page > 1)
      answer(503, { message: "Service Unavailable" });
    else {
      const found = Object.values(repo.issues ?? {})
        .sort((a, b) => b.number - a.number)
        .map((issue) => ({ state_reason: null, ...issue }));
      answer(200, pageOf(found, params, page));
    }
  } else if (kind === "pulls") {
    const listed = (repo.pulls ?? [])
      .map((pull) => ({ state: "open", ...pull }))
      .filter((pull) =>
        inState(pull.state === "open" ? "open" : "closed", params.get("state")),
      )
      .map((pull) => rawPull({ ...world, repo: name }, pull));
    answer(200, pageOf(listed, params, page));
  } else contents(repo, decodeURIComponent(rest), params.get("ref"));
  return true;
}

// What GitHub says of a repo; `visibility: null` leaves it out.
function repoOf(world) {
  return {
    full_name: world.repo,
    default_branch: world.defaultBranch ?? "main",
    visibility: world.visibility === undefined ? "private" : world.visibility,
  };
}

function label(world, name) {
  if (world.noLabel) answer(404, { message: "Not Found" });
  else answer(200, { name, color: "5319E7", description: "" });
}

// The repo of `world.repos` with `origin` that a route is of, as a world; null if none.
function wholeOf(world, route) {
  const name = Object.keys(world.repos ?? {}).find(
    (key) =>
      world.repos[key].origin !== undefined &&
      (route === `repos/${key}` || route.startsWith(`repos/${key}/`)),
  );
  return name === undefined
    ? null
    : Object.assign(world.repos[name], { repo: name, login: world.login });
}

function branch(repo, name) {
  const known =
    !repo.noContents &&
    (name === (repo.defaultBranch ?? "main") ||
      repo.refs?.[name] !== undefined);
  if (known) answer(200, { name });
  else answer(404, { message: "Branch not found" });
}

// The files of a branch of the main repo, read from its bare origin.
function originFiles(world, ref) {
  const git = (...args) =>
    execFileSync("git", ["--git-dir", world.origin, ...args], {
      encoding: "utf8",
    });
  try {
    git("rev-parse", "--verify", "-q", `${ref}^{commit}`);
  } catch {
    return null;
  }
  const paths = git("ls-tree", "-r", "-z", "--name-only", ref);
  return Object.fromEntries(
    paths
      .split("\0")
      .filter((path) => path.startsWith("docs/"))
      .map((path) => [path, git("show", `${ref}:${path}`)]),
  );
}

function contents(repo, path, ref = null) {
  const own = ref === null || repo.refs === undefined;
  const name = ref?.replace("refs/heads/", "");
  const main = name === (repo.defaultBranch ?? "main");
  if (repo.noContents) return answer(404, { message: "Not Found" });
  const files = own || main ? (repo.files ?? {}) : repo.refs[name];
  if (files === undefined)
    return answer(404, { message: `No commit found for the ref ${ref}` });
  if (repo.filesFail) return answer(503, { message: "Service Unavailable" });
  if (files[path] !== undefined)
    return answer(200, {
      type: "file",
      path,
      encoding: "base64",
      content: Buffer.from(files[path]).toString("base64"),
    });
  const inside = Object.keys(files).filter((file) =>
    file.startsWith(`${path}/`),
  );
  if (inside.length === 0) return answer(404, { message: "Not Found" });
  return answer(
    200,
    inside.map((file) => ({
      type: "file",
      name: file.slice(path.length + 1),
      path: file,
    })),
  );
}

// The `state` filter of a list: open by default.
function inState(state, wanted) {
  return wanted === "all" || state === (wanted ?? "open");
}

function pageOf(items, params, page) {
  const size = Number(params.get("per_page") ?? 30);
  return items.slice((page - 1) * size, page * size);
}

export function handle(method, path, body) {
  const file = process.env.FAKE_GH_WORLD;
  const root = JSON.parse(readFileSync(file, "utf8"));
  const save = () => writeFileSync(file, JSON.stringify(root, null, 2));
  const page = Number(PAGE_REST.exec(path)?.[1] ?? 1);
  const [route, query = ""] = path.split("?");
  const world = wholeOf(root, route) ?? root;
  const base = `repos/${world.repo}`;
  const params = new URLSearchParams(query);
  // `elsewhere` answers routes of other repos, by route.
  if (root.elsewhere?.[route] !== undefined)
    return answer(200, root.elsewhere[route]);
  if (other(root, route, params, page)) return;
  if (route === "user") return answer(200, { login: world.login });
  if (route === base) {
    if (world.offline) return answer(503, { message: "offline" });
    return answer(200, repoOf(world));
  }
  if (route.startsWith(`${base}/contents/`)) {
    const ref = params.get("ref") ?? world.defaultBranch;
    const files = originFiles(world, ref);
    return contents(
      { files: files ?? {}, filesFail: world.filesFail },
      decodeURIComponent(route.slice(`${base}/contents/`.length)),
    );
  }
  if (route.startsWith(`${base}/branches/`)) {
    const name = decodeURIComponent(route.slice(`${base}/branches/`.length));
    if (originHeads(world)[name] === undefined)
      return answer(404, { message: "Branch not found" });
    return answer(200, { name });
  }
  if (route.startsWith(`${base}/labels/`))
    return label(world, route.slice(`${base}/labels/`.length));
  if (route === `${base}/branches`) {
    const heads = originHeads(world);
    return answer(
      200,
      page > 1 ? [] : Object.keys(heads).map((name) => ({ name })),
    );
  }
  if (route === `${base}/issues` && method === "GET") {
    // `issuesFail` fails every page; `issuesPageFails` the ones after the first.
    if (world.issuesFail || (world.issuesPageFails && page > 1))
      return answer(503, { message: "Service Unavailable" });
    const wanted = (params.get("labels") ?? "").split(",").filter(Boolean);
    // An issue with `hiddenLists` is left out of that many lists, as one GitHub is slow to show.
    const late = Object.values(world.issues).filter(
      (issue) => issue.hiddenLists > 0,
    );
    for (const issue of late) issue.hiddenLists -= 1;
    if (late.length > 0) save();
    const found = Object.values(world.issues)
      .filter((issue) => !late.includes(issue))
      .filter((issue) => inState(issue.state, params.get("state")))
      .filter((issue) =>
        wanted.every((name) =>
          issue.labels.some(
            (label) => label.name.toLowerCase() === name.toLowerCase(),
          ),
        ),
      )
      .sort((a, b) => b.number - a.number)
      .map((issue) => ({ state_reason: null, ...issue }));
    return answer(200, pageOf(found, params, page));
  }
  let match = new RegExp(
    `^${base}/issues/(\\d+)(/timeline|/assignees|/parent|/sub_issues)?$`,
  ).exec(route);
  if (match !== null) {
    const issue = world.issues[match[1]];
    if (
      world.familyFails &&
      (match[2] === "/parent" || match[2] === "/sub_issues")
    )
      return answer(503, { message: "Service Unavailable" });
    if (issue === undefined) return answer(404, { message: "Not Found" });
    // A sub-issue names its mother in `parent`; the mother's sub-issues are those that name it.
    if (match[2] === "/parent")
      return issue.parent === undefined
        ? answer(404, { message: "Not Found" })
        : answer(200, world.issues[issue.parent]);
    if (match[2] === "/sub_issues")
      return answer(
        200,
        Object.values(world.issues).filter(
          (sub) => sub.parent === issue.number,
        ),
      );
    if (match[2] === "/timeline") {
      const events = world.pulls
        .filter((pull) => refs(pull.body, Number(match[1])))
        .map((pull) => ({
          event: "cross-referenced",
          source: {
            issue: {
              number: pull.number,
              pull_request: {},
              repository_url: `https://api.github.com/${base}`,
            },
          },
        }));
      return answer(200, page > 1 ? [] : events);
    }
    if (match[2] === "/assignees") {
      if (world.assignFails) return answer(403, { message: "Forbidden" });
      issue.assignees = body.assignees.map((login) => ({ login }));
      save();
      return answer(201, issue);
    }
    return answer(200, issue);
  }
  if (route === `${base}/pulls` && method === "GET") {
    if (world.pullsFail) return answer(503, { message: "Service Unavailable" });
    // `pullsGone` answers 404; `pullsPageFails` fails the pages after the first.
    if (world.pullsGone) return answer(404, { message: "Not Found" });
    if (world.pullsPageFails && page > 1)
      return answer(403, { message: "Forbidden" });
    if (!params.has("head")) {
      const listed = world.pulls
        .filter((pull) =>
          inState(
            pull.state === "open" ? "open" : "closed",
            params.get("state"),
          ),
        )
        .sort((a, b) => b.number - a.number)
        .map((pull) => rawPull(world, pull));
      // `afterList` is what someone else does to a PR right after it was listed.
      for (const pull of world.pulls.filter((item) => item.afterList)) {
        Object.assign(pull, pull.afterList);
        delete pull.afterList;
        save();
      }
      return answer(200, pageOf(listed, params, page));
    }
    const head = decodeURIComponent(params.get("head") ?? "")
      .split(":")
      .slice(1)
      .join(":");
    const found = world.pulls
      .filter((pull) => pull.branch === head && !pull.fork)
      .sort((a, b) => b.number - a.number);
    return answer(
      200,
      found.map((pull) => rawPull(world, pull)),
    );
  }
  if (route === `${base}/pulls` && method === "POST") {
    const sha = originHeads(world)[body.head];
    if (sha === undefined)
      return answer(422, { message: `head ${body.head} is not on GitHub` });
    const pull = {
      number: world.nextPr,
      branch: body.head,
      base: body.base,
      state: "open",
      draft: body.draft,
      title: body.title,
      body: body.body,
      sha,
    };
    world.nextPr += 1;
    world.pulls.push(pull);
    save();
    return answer(201, rawPull(world, pull));
  }
  match = new RegExp(`^${base}/pulls/(\\d+)$`).exec(route);
  if (match !== null) {
    const pull = world.pulls.find((item) => item.number === Number(match[1]));
    if (pull === undefined) return answer(404, { message: "Not Found" });
    if (method === "PATCH") {
      if (world.patchFails) return answer(403, { message: "Forbidden" });
      if (world.retitleFails && body.title !== undefined)
        return answer(403, { message: "Forbidden" });
      if (body.body !== undefined) pull.body = body.body;
      if (body.title !== undefined) pull.title = body.title;
      if (body.state !== undefined) pull.state = body.state;
      save();
    }
    return answer(200, rawPull(world, pull));
  }
  return answer(404, {
    message: `fake-github does not know ${method} ${path}`,
  });
}
