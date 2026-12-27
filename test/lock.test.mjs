// Tests of `tryLock`, with other runs acting in the middle of it: the calls to the file
// system are replaced to do what the other run would do at that moment.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tryLock } from "../dist/worktree-steps.js";

// NOTE: Bun does not honour `syncBuiltinESMExports`, so there nothing would be replaced
// and the tests would check nothing.
const onlyNode = {
  skip: process.versions.bun ? "Bun keeps the real node:fs" : false,
};

const lockPath = () =>
  join(fs.mkdtempSync(join(tmpdir(), "issue-flow-lock-")), "lock");

const pidOf = (lock) => Number(fs.readFileSync(join(lock, "pid"), "utf8"));

// Runs `first` before the next call to `fs[name]`, once, while `body` runs.
function before(name, first, body) {
  const real = fs[name];
  let done = false;
  fs[name] = (...args) => {
    if (!done) {
      done = true;
      first(real, args);
    }
    return real(...args);
  };
  syncBuiltinESMExports();
  try {
    return body();
  } finally {
    fs[name] = real;
    syncBuiltinESMExports();
  }
}

const gone = (lock) => () => fs.rmSync(lock, { recursive: true, force: true });

test(
  "a lock that disappears while its pid is read counts as held",
  onlyNode,
  () => {
    const lock = lockPath();
    fs.mkdirSync(lock);
    fs.writeFileSync(join(lock, "pid"), "99999999\n");

    const taken = before("readFileSync", gone(lock), () => tryLock(lock));

    assert.equal(taken, false);
  },
);

test(
  "a lock without a pid that disappears while its age is read counts as held",
  onlyNode,
  () => {
    const lock = lockPath();
    fs.mkdirSync(lock);

    const taken = before("statSync", gone(lock), () => tryLock(lock));

    assert.equal(taken, false);
  },
);

test(
  "a fresh lock taken away while its pid is written is tried again",
  onlyNode,
  () => {
    const lock = lockPath();

    const taken = before("writeFileSync", gone(lock), () => tryLock(lock));

    assert.equal(taken, true);
    assert.equal(pidOf(lock), process.pid);
  },
);

test(
  "a fresh lock taken away and given back is still this run's",
  onlyNode,
  () => {
    const lock = lockPath();
    // The write lands while the folder is aside; it is back right after.
    const away = () => {
      throw Object.assign(new Error("away"), { code: "ENOENT" });
    };

    const taken = before("writeFileSync", away, () => tryLock(lock));

    assert.equal(taken, true);
    assert.equal(pidOf(lock), process.pid);
  },
);
