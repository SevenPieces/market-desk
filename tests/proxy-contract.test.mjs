/**
 * inc5 / T-23 (R-018, R-020, R-035, R-048) — durable static contract for the
 * monthly prose/config surface: `reference/proxy-set.md`, the sanitized
 * `examples/sample-monthly.md` and its self-contained HTML, and the monthly
 * sections of `SKILL.md`. It also pins the machine module's proposed set to
 * the documented set.
 *
 * CONTRACT
 *   `reference/proxy-set.md` is the Market Desk proxy-set reference with these
 *   section headings (case-insensitive): The proxy set | Monthly review |
 *   Transmission map | Monthly proxy table | Practice exposure. It names FR-26
 *   and states, as normative rules:
 *   - the first run proposes five to seven public indices spanning global and
 *     China markets; the set is a proxy for exposure, never the reader's
 *     holdings (FR-26);
 *   - the reader confirms or adjusts the proposal and the set is reviewed
 *     monthly;
 *   - an explanation of how each of the twelve 9.8 spine mechanisms transmits
 *     into each proxy index, naming every mechanism and every index;
 *   - the monthly proxy table's fields: what moved, the driver and how it
 *     transmitted into each index;
 *   - practice exposure is explained items read plus explanations attempted
 *     and is never money.
 *
 *   `examples/sample-monthly.md` is a conforming monthly artifact — the shared
 *   gate `scripts/check-artifact.mjs` accepts it — carrying the nine monthly
 *   required sections of `output-contract.md` in order: Regime check; Trend
 *   and expectation view; Month-over-month comparison; Learning progress;
 *   Claims due next month; Proxy table; Transmission map; Practice exposure;
 *   Model revision. Its proxy table carries the what-moved, driver and
 *   transmission fields for every index; its transmission map is a mechanism
 *   by index table covering every 9.8 mechanism and every index; its practice
 *   exposure states the two counts and that they are never money; its model
 *   revision is the reader's and points at the stored model_revision record.
 *
 *   `examples/sample-monthly.html` is its self-contained HTML counterpart:
 *   inline styling, no external stylesheet, script or asset, and the nine
 *   headings.
 *
 *   `SKILL.md` carries a Monthly run procedure and a Monthly artifact content
 *   contract naming the nine elements, `reference/proxy-set.md`, the five-to-
 *   seven global-and-China proxy set and the explained-items-and-attempts
 *   practice exposure.
 *
 * RED: `reference/proxy-set.md`, `examples/sample-monthly.md`,
 * `examples/sample-monthly.html` and the SKILL monthly sections do not exist,
 * `scripts/lib/proxy.mjs` does not exist, and the shared gate accepts no
 * monthly artifact.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { REQUIRED_SECTIONS } from '../scripts/lib/contract.mjs';
import { SPINE } from '../scripts/lib/parameters.mjs';

const CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));

const EXPECTED_INDICES = [
  'S&P 500',
  'Nasdaq 100',
  'STOXX 600',
  'Nikkei 225',
  'CSI 300',
  'Hang Seng',
];

const PROXY_HEADINGS = [
  'The proxy set',
  'Monthly review',
  'Transmission map',
  'Monthly proxy table',
  'Practice exposure',
];

function read(relativePath) {
  return fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

function normalize(value) {
  return value.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
}

function sentences(text) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => normalize(sentence).trim())
    .filter(Boolean);
}

function has(document, pattern, label) {
  assert.match(normalize(document), pattern, `the document must state ${label}`);
}

function hasSentence(document, patterns, label) {
  const found = sentences(document).find((sentence) =>
    patterns.every((pattern) => pattern.test(sentence)),
  );
  assert.ok(
    found,
    `the document must state ${label}; no sentence matched all of ${patterns.map(String).join(', ')}`,
  );
  return found;
}

function headings(markdown) {
  return [...markdown.matchAll(/^#{1,4}\s+(.+?)\s*$/gm)].map((match) => normalize(match[1]));
}

/** The body of a `## <heading>` section, up to the next `## ` heading. */
function sectionBody(markdown, heading) {
  const start = markdown.indexOf(`## ${heading}`);
  assert.ok(start >= 0, `the document carries the "${heading}" section`);
  const bodyStart = start + `## ${heading}`.length;
  const rest = markdown.slice(bodyStart);
  const next = rest.search(/^##\s+/m);
  return next < 0 ? rest : rest.slice(0, next);
}

function tableBlocks(text) {
  const blocks = [];
  let current = null;
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('|')) {
      if (current === null) {
        current = [];
        blocks.push(current);
      }
      current.push(line);
    } else {
      current = null;
    }
  }
  return blocks;
}

function cellsOf(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|')) text = text.slice(0, -1);
  return text.split('|').map((cell) => cell.trim());
}

function runGate(file) {
  const result = spawnSync(process.execPath, [CLI_PATH, '--check', file], { encoding: 'utf8' });
  assert.equal(
    result.status,
    0,
    `the shared gate must accept ${file}\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
}

test('reference/proxy-set.md is the Market Desk proxy-set reference with the required headings', () => {
  const document = read('../reference/proxy-set.md');
  const found = headings(document);

  assert.ok(found.length > 0, 'the document has Markdown headings');
  assert.match(found[0], /market\s+desk.*proxy\s+set/i, 'the title names the proxy set');
  for (const required of PROXY_HEADINGS) {
    assert.ok(
      found.some((heading) => heading.toLowerCase() === required.toLowerCase()),
      `proxy-set.md is missing the "${required}" heading (headings: ${JSON.stringify(found)})`,
    );
  }
});

test('proxy-set.md names FR-26 and the five-to-seven global-and-China set', () => {
  const document = read('../reference/proxy-set.md');

  has(document, /FR-26/, 'FR-26');
  has(document, /five to seven|5 to 7|5-7/, 'the five-to-seven index bound');
  has(document, /public ind(ices|ex)/i, 'public indices');
  has(document, /global/i, 'the global market span');
  has(document, /China/i, 'the China market span');
  has(document, /proxy for exposure|stand(s)? in for exposure/i, 'the proxy-for-exposure purpose');
  for (const index of EXPECTED_INDICES) {
    has(document, new RegExp(index.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `the index ${index}`);
  }
});

test('the proxy set is a proxy for exposure and never the reader\'s holdings', () => {
  const document = read('../reference/proxy-set.md');

  hasSentence(
    document,
    [/exposure/i, /never|not (the )?reader|not (a )?holding|not represent holdings/i],
    'that exposure is not the reader\'s holdings',
  );
  has(document, /explained items read/i, 'explained items read');
  has(document, /explanations attempted/i, 'explanations attempted');
  has(document, /never by money|never money|not by money/i, 'that practice exposure is never money');
});

test('the reader confirms or adjusts the proposal, and the set is reviewed monthly', () => {
  const document = read('../reference/proxy-set.md');

  hasSentence(document, [/confirm/i, /adjust/i], 'the reader confirming or adjusting');
  hasSentence(document, [/review/i, /monthly|each month|every month/i], 'the monthly review');
  has(document, /readers? (confirm|choose|adjust)/i, 'the reader confirming or adjusting the set');
});

test('the transmission map names every 9.8 mechanism and every proxy index', () => {
  const document = read('../reference/proxy-set.md');
  const body = sectionBody(document, 'Transmission map');

  has(body, /transmission/i, 'transmission into each index');
  for (const entry of SPINE) {
    has(body, new RegExp(entry.mechanism.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `the mechanism ${entry.mechanism}`);
  }
  for (const index of EXPECTED_INDICES) {
    has(body, new RegExp(index.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `the index ${index}`);
  }
  has(body, /every (spine )?mechanism|each (spine )?mechanism/i, 'every spine mechanism');
  has(body, /every (proxy )?index|each (proxy )?index/i, 'every proxy index');
});

test('the monthly proxy table states what moved, the driver and the transmission', () => {
  const document = read('../reference/proxy-set.md');
  const body = sectionBody(document, 'Monthly proxy table');

  has(body, /what moved/i, 'what moved');
  has(body, /driver/i, 'the driver');
  has(body, /transmission/i, 'the transmission into each index');
  has(body, /each index|every index/i, 'the transmission into each index');
});

test('the shared gate accepts examples/sample-monthly.md', () => {
  const file = fileURLToPath(new URL('../examples/sample-monthly.md', import.meta.url));
  assert.ok(fs.existsSync(file), 'examples/sample-monthly.md must exist');
  runGate(file);
});

test('the sample monthly artifact carries the nine required sections in order', () => {
  const sample = read('../examples/sample-monthly.md');
  const positions = REQUIRED_SECTIONS.monthly.map((heading) => sample.indexOf(`## ${heading}`));

  for (const [index, position] of positions.entries()) {
    assert.ok(position >= 0, `sample-monthly.md is missing "## ${REQUIRED_SECTIONS.monthly[index]}"`);
  }
  assert.deepEqual(
    [...positions].sort((a, b) => a - b),
    positions,
    'the nine monthly sections appear in the contract order',
  );
});

test('the sample proxy table carries what moved, the driver and the transmission into each index', () => {
  const sample = read('../examples/sample-monthly.md');
  const body = sectionBody(sample, 'Proxy table');
  const table = tableBlocks(body).find((block) => {
    const header = cellsOf(block[0]).map((cell) => cell.toLowerCase());
    return ['what moved', 'driver', 'transmission'].every((field) =>
      header.some((cell) => cell.includes(field)),
    );
  });

  assert.ok(table, 'the proxy table carries the what moved, driver and transmission fields');
  const dataRows = table.slice(2).filter((line) => !/^\|\s*:?-{2,}/.test(line.trim()));
  const firstCells = dataRows.map((row) => cellsOf(row)[0]);
  for (const index of EXPECTED_INDICES) {
    assert.ok(firstCells.includes(index), `the proxy table has a row for ${index}`);
  }
});

test('the sample transmission map is a mechanism-by-index table covering every mechanism and index', () => {
  const sample = read('../examples/sample-monthly.md');
  const body = sectionBody(sample, 'Transmission map');
  const table = tableBlocks(body).find((block) =>
    EXPECTED_INDICES.every((index) => cellsOf(block[0]).includes(index)),
  );

  assert.ok(table, 'the transmission map has a column per proxy index');
  const dataRows = table.slice(2).filter((line) => !/^\|\s*:?-{2,}/.test(line.trim()));
  assert.equal(dataRows.length, SPINE.length, 'one row per spine mechanism');
  const mechanismNames = SPINE.map((entry) => entry.mechanism);
  for (const row of dataRows) {
    const cells = cellsOf(row);
    assert.ok(mechanismNames.includes(cells[0]), `the row names a spine mechanism: ${cells[0]}`);
    for (const index of EXPECTED_INDICES) {
      const column = cellsOf(table[0]).indexOf(index);
      assert.ok(
        (cells[column] ?? '').trim().length > 0,
        `${cells[0]} transmits into ${index}`,
      );
    }
  }
});

test('the sample practice exposure and model revision sections carry their required content', () => {
  const sample = read('../examples/sample-monthly.md');
  const exposure = sectionBody(sample, 'Practice exposure');
  const revision = sectionBody(sample, 'Model revision');

  assert.match(exposure, /explained items read/i);
  assert.match(exposure, /explanations attempted/i);
  assert.match(exposure, /never[^.]*money|money[^.]*never/i);
  assert.match(revision, /reader/i);
  assert.match(revision, /model_revision|model revision record/i);
  assert.match(revision, /written/i);
});

test('examples/sample-monthly.html is the self-contained HTML counterpart', () => {
  const file = fileURLToPath(new URL('../examples/sample-monthly.html', import.meta.url));
  assert.ok(fs.existsSync(file), 'examples/sample-monthly.html must exist');
  const html = fs.readFileSync(file, 'utf8');

  assert.match(html, /<!doctype html>/i);
  assert.match(html, /<style>/i);
  for (const heading of REQUIRED_SECTIONS.monthly) {
    assert.match(
      html,
      new RegExp(`<h2>${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</h2>`),
      `the HTML carries the ${heading} section`,
    );
  }
  assert.doesNotMatch(html, /<link\b/i, 'no external stylesheet link');
  assert.doesNotMatch(html, /<script\b/i, 'no script asset');
});

test('SKILL.md carries the monthly run procedure and monthly artifact content contract', () => {
  const skill = read('../SKILL.md');
  const found = headings(skill);

  for (const required of ['Monthly run procedure', 'Monthly artifact content contract']) {
    assert.ok(
      found.some((heading) => heading.toLowerCase() === required.toLowerCase()),
      `SKILL.md is missing the "${required}" heading (headings: ${JSON.stringify(found)})`,
    );
  }
  const procedure = sectionBody(skill, 'Monthly run procedure');
  const contract = sectionBody(skill, 'Monthly artifact content contract');

  has(procedure, /regime check/i, 'the regime check');
  has(procedure, /trend/i, 'the trend view');
  has(procedure, /base rate/i, 'the base rate');
  has(procedure, /proxy/i, 'the proxy set');
  has(procedure, /practice exposure/i, 'practice exposure');
  has(procedure, /model revision/i, 'the model revision');
  has(procedure, /reference\/proxy-set\.md/, 'the proxy-set reference');
  for (const heading of REQUIRED_SECTIONS.monthly) {
    has(contract, new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), `the ${heading} element`);
  }
  has(skill, /reference\/proxy-set\.md/i, 'reference/proxy-set.md as a mandatory contract');
  has(skill, /five to seven|5 to 7/i, 'the five-to-seven proxy set');
  has(skill, /global/i, 'the global market span');
  has(skill, /China/i, 'the China market span');
  has(skill, /explained items read/i, 'explained items read');
  has(skill, /explanations attempted/i, 'explanations attempted');
  has(skill, /never[^.]*money|money[^.]*never/i, 'that practice exposure is never money');
});

test('the module proposes exactly the documented proxy set', async () => {
  const module = await import('../scripts/lib/proxy.mjs');
  const names = module.PROPOSED_INDICES.map((index) => index.name);

  assert.deepEqual(names, EXPECTED_INDICES);
});


test('proxy-set.md states the five-to-seven public-index span and does not require tape membership (A-18)', () => {
  const document = read('../reference/proxy-set.md');
  const text = normalize(document);

  assert.match(text, /(five to seven|five-seven|5 to 7|5-7)/i, 'the five-to-seven bound');
  assert.match(text, /public index/i, 'the indices are public indices');
  assert.match(text, /global/i, 'the set spans global markets');
  assert.match(text, /china/i, 'the set spans China markets');
  assert.doesNotMatch(
    text,
    /(every|each)\s+index[^.]{0,120}(named\s+in\s+the\s+9\.8\s+tape|9\.8\s+tape\s+instrument)/i,
    'the document no longer claims every index is a 9.8 tape instrument',
  );
});
