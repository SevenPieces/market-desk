/**
 * inc1 / T-01 (run-level) — durable contract for `tests/run-suite.sh`, the
 * minimal suite runner (design Phase 2 runner rule; reuse.md family form:
 * zero-dependency Node ESM, `node --test`, `tests/run-suite.sh`).
 *
 * CONTRACT
 *   - `tests/run-suite.sh` exists, is executable, and starts with a
 *     `#!/usr/bin/env bash` or `#!/bin/sh` shebang.
 *   - Its executable lines invoke `node --test` over this repository's `tests/`
 *     directory. Node 24 does not accept a bare directory argument to
 *     `--test`, so a conforming runner uses `node --test` from the repository
 *     root, a glob such as `node --test 'tests/**\/*.test.mjs'`, or an
 *     explicit file list; it must locate `tests/` relative to its own
 *     location and/or the current working directory so the runner works when
 *     copied with a fixture suite.
 *   - It contains no assertion and no test case of its own (it is execution
 *     infrastructure, not a durable test), and adds no reporter or flag that
 *     could read a run that executed nothing as green (`--test-only`,
 *     `--test-skip-pattern`, `--pass-with-no-tests`, `--test-reporter`,
 *     `--reporter`, `|| true`).
 *   - It reports success on a trivially passing fixture suite: this test copies
 *     the runner into a temp `tests/` holding one passing `*.test.mjs` and runs
 *     it; the fixture run must exit 0 and report a passing test. The test never
 *     depends on the repository's full suite passing.
 *
 * A missing `tests/run-suite.sh` fails here (RED) until T-01 adds it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUNNER = path.join(TESTS_DIR, 'run-suite.sh');

function executableLines(content) {
  return content
    .split('\n')
    .map((line) => {
      if (/^\s*#/.test(line)) return '';
      // Drop a trailing shell comment; the runner's own prose never gates.
      return line.replace(/\s+#.*$/, '');
    })
    .filter((line) => line.trim().length > 0);
}

test('tests/run-suite.sh exists and is executable', () => {
  assert.ok(fs.existsSync(RUNNER), 'tests/run-suite.sh must exist');
  assert.ok(fs.statSync(RUNNER).isFile());
  assert.doesNotThrow(() => fs.accessSync(RUNNER, fs.constants.X_OK), 'runner is executable');
});

test('the runner invokes node --test over tests/ and has a shell shebang', () => {
  const content = fs.readFileSync(RUNNER, 'utf8');
  assert.match(content.split('\n')[0], /^#!\/(usr\/bin\/env )?(bash|sh)\b/);

  const code = executableLines(content).join('\n');
  assert.match(code, /\bnode\s+--test\b/, 'the runner invokes node --test');

  // It must target this repository's tests directory, either by naming it or
  // by relying on Node's default discovery from the repository root.
  const namesTests = /\btests\b/.test(code);
  const usesDiscovery = code
    .split('\n')
    .some((line) => /^\s*node\s+--test\s*$/.test(line.trim()));
  assert.ok(namesTests || usesDiscovery, 'the runner targets the tests directory');
});

test('the runner has no assertion and no test case of its own', () => {
  const code = executableLines(fs.readFileSync(RUNNER, 'utf8')).join('\n');
  const assertionPatterns = [
    /node:assert/,
    /\bassert\w*\s*[.(]/i,
    /\bexpect\s*\(/,
    /\bt\.(ok|equal|deepEqual|assert)\s*\(/,
    /\btest\w*\s*\(/i,
    /\bdescribe\s*\(/,
    /\bit\s*\(/,
  ];
  for (const pattern of assertionPatterns) {
    assert.doesNotMatch(code, pattern, `runner contains an assertion/test construct: ${pattern}`);
  }
});

test('the runner adds no reporter or flag that could read an empty run as green', () => {
  const code = executableLines(fs.readFileSync(RUNNER, 'utf8')).join('\n');
  const forbidden = [
    /--test-only/,
    /--test-skip-pattern/,
    /--pass-with-no-tests/,
    /--test-reporter/,
    /--reporter/,
    /\|\|\s*true/,
    /\|\|\s*:/,
  ];
  for (const pattern of forbidden) {
    assert.doesNotMatch(code, pattern, `runner carries a forbidden flag: ${pattern}`);
  }
});

test('the runner reports success on a trivially passing fixture suite', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-runner-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const fixtureTests = path.join(root, 'tests');
  fs.mkdirSync(fixtureTests, { recursive: true });
  const fixtureRunner = path.join(fixtureTests, 'run-suite.sh');
  fs.copyFileSync(RUNNER, fixtureRunner);
  fs.chmodSync(fixtureRunner, 0o755);
  fs.writeFileSync(
    path.join(fixtureTests, 'fixture.test.mjs'),
    [
      "import test from 'node:test';",
      "import assert from 'node:assert/strict';",
      "test('fixture passes', () => { assert.equal(1, 1); });",
      '',
    ].join('\n'),
    'utf8',
  );

  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_OPTIONS;

  const result = spawnSync('bash', [fixtureRunner], {
    cwd: root,
    env,
    encoding: 'utf8',
    timeout: 60_000,
  });

  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  assert.equal(result.error, undefined, `runner could not start: ${result.error}`);
  assert.equal(result.status, 0, `fixture run exited ${result.status}:\n${output}`);
  assert.match(
    output,
    /(# pass 1|pass 1\b|✔|ok 1\b)/,
    `fixture run did not report a passing test:\n${output}`,
  );
});
