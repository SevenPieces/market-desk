/**
 * inc1 / T-02 (R-082) — durable contract for the repo-ready skeleton:
 * `README.md`, `LICENSE`, `.gitignore` and `.gitattributes`.
 *
 * CONTRACT
 *   README.md carries the family section shape, as headings:
 *     What it is | What a run produces | Requirements | Install | Usage |
 *     Repository layout | Tests | Sourcing rules | Limitations | Licence
 *   and states that reader records live in a local records directory outside
 *   the skill tree. Its licence section names MIT and points at LICENSE.
 *   LICENSE is the family MIT text with exactly one copyright line:
 *     Copyright (c) 2026 The market-desk authors
 *   .gitignore ignores node_modules/, OS junk (.DS_Store) and local
 *   environment/log files (.env, *.log), and does not ignore the shipped
 *   directories (tests/, scripts/, reference/, examples/).
 *   .gitattributes normalizes text to LF (`* text=auto eol=lf`), pins the
 *   Markdown source to LF, and never declares CRLF.
 *
 * The intake stubs are incomplete, so this file is RED until T-02 completes
 * the README and the RL-1 holder line.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function read(relativePath) {
  return fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

function headings(markdown) {
  return [...markdown.matchAll(/^#{1,4}\s+(.+?)\s*$/gm)].map((match) => match[1]);
}

test('README.md carries the family section shape', () => {
  const readme = read('../README.md');
  const foundHeadings = headings(readme);

  assert.ok(foundHeadings.length > 0, 'README has Markdown headings');
  assert.match(foundHeadings[0], /market desk/i, 'README opens with the artifact title');

  const requiredSections = [
    ['what it is', /what it is|overview|about/i],
    ['what a run produces', /what a run produces|what it produces|outputs?/i],
    ['requirements', /requirements?/i],
    ['install/use', /install|setup|getting started/i],
    ['usage', /usage|how to use/i],
    ['repository layout', /repository layout|repo(sitory)? layout|layout/i],
    ['tests', /tests?|testing/i],
    ['sourcing rules', /sourcing|sources?/i],
    ['limitations', /limitations?/i],
    ['licence', /licen[cs]e/i],
  ];

  for (const [name, pattern] of requiredSections) {
    assert.ok(
      foundHeadings.some((heading) => pattern.test(heading)),
      `README is missing the "${name}" section heading (headings: ${JSON.stringify(foundHeadings)})`,
    );
  }
});

test('README.md states the local records directory outside the skill tree', () => {
  const readme = read('../README.md');
  assert.match(readme, /(local\s+)?records?\s+director(y|ies)/i, 'states a records directory');
  assert.match(readme, /outside\s+(the\s+)?skill(\s+tree|\s+directory|\s+root)?/i, 'places it outside the skill tree');
});

test('README.md licence section names MIT and points at LICENSE', () => {
  const readme = read('../README.md');
  const foundHeadings = [...readme.matchAll(/^#{1,4}\s+(.+?)\s*$/gm)];
  const licenceIndex = foundHeadings.findIndex((match) => /licen[cs]e/i.test(match[1]));
  assert.ok(licenceIndex >= 0, 'README has a licence section');
  const start = foundHeadings[licenceIndex].index + foundHeadings[licenceIndex][0].length;
  const next = foundHeadings[licenceIndex + 1];
  const body = readme.slice(start, next ? next.index : readme.length);
  assert.match(body, /\bMIT\b/i, 'licence section names MIT');
  assert.match(body, /\bLICENSE\b/, 'licence section points at LICENSE');
});

test('LICENSE is the family MIT text with the RL-1 market-desk holder line', () => {
  const license = read('../LICENSE');
  assert.match(license, /^MIT License$/m);
  assert.match(license, /Permission is hereby granted, free of charge/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/);

  const copyrightLines = license
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^Copyright \(c\)/i.test(line));
  assert.deepEqual(
    copyrightLines,
    ['Copyright (c) 2026 The market-desk authors'],
    'exactly one copyright line, with the market-desk authors holder',
  );
});

test('.gitignore ignores dependencies, OS junk and local env/log files coherently', () => {
  const gitignore = read('../.gitignore');
  assert.match(gitignore, /^node_modules\/?$/m, 'ignores node_modules/');
  assert.match(gitignore, /^\.DS_Store$/m, 'ignores macOS junk');
  assert.match(gitignore, /^\.env$/m, 'ignores local env files');
  assert.match(gitignore, /^\*\.log$/m, 'ignores local logs');
  for (const shipped of ['tests', 'scripts', 'reference', 'examples']) {
    assert.doesNotMatch(gitignore, new RegExp(`^${shipped}\\/?$`, 'm'), `does not ignore ${shipped}/`);
  }
});

test('.gitattributes normalizes text to LF and never declares CRLF', () => {
  const gitattributes = read('../.gitattributes');
  assert.match(gitattributes, /^\*\s+text=auto(\s+eol=lf)?$/m, 'normalizes every text file');
  assert.match(gitattributes, /eol=lf/, 'checks text out with LF');
  assert.match(gitattributes, /^\*\.md\s+text\s+eol=lf$/m, 'pins Markdown to LF');
  assert.doesNotMatch(gitattributes, /eol=crlf/i, 'never declares CRLF');
  assert.ok(fs.existsSync(new URL('../.gitignore', import.meta.url)));
  assert.ok(fs.existsSync(new URL('../.gitattributes', import.meta.url)));
});


test('the reader-asked cadence rule is stated in SKILL, README and the reference contracts (D4)', () => {
  const files = [
    ['SKILL.md', read('../SKILL.md')],
    ['README.md', read('../README.md')],
    ['reference/operations.md', read('../reference/operations.md')],
    ['reference/output-contract.md', read('../reference/output-contract.md')],
  ];
  const cadenceOrder = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

  for (const [label, text] of files) {
    assert.match(
      text,
      /when the reader[^.]{0,60}asks/i,
      `${label}: states that a cadence runs only when the reader asks for it`,
    );
    assert.match(
      text,
      /(unasked|did not ask|not ask|didn't ask)[^.]{0,120}remain[s]? due/i,
      `${label}: states that unasked cadences remain due`,
    );

    // The asked-cadence order and the one-session rule appear in a paragraph
    // that names the five cadences in daily-to-yearly order (a preceding
    // sentence may carry the list, as in output-contract).
    const paragraph = text
      .split(/\n\s*\n/)
      .map((block) => block.replace(/\s+/g, ' '))
      .find(
        (block) =>
          /when the reader[^.]{0,60}asks/i.test(block) &&
          /session/i.test(block) &&
          cadenceOrder.every((cadence) => new RegExp(`\\b${cadence}\\b`, 'i').test(block)),
      );
    assert.ok(
      paragraph,
      `${label}: states that asked cadences run in one session in the daily-to-yearly order`,
    );

    let cursor = -1;
    for (const cadence of cadenceOrder) {
      const at = paragraph.toLowerCase().indexOf(cadence, cursor + 1);
      assert.ok(
        at > cursor,
        `${label}: names the asked cadences in daily, weekly, monthly, quarterly, yearly order`,
      );
      cursor = at;
    }

    assert.doesNotMatch(
      text,
      /when\s+several(?:\s+cadences)?\s+are\s+due/i,
      `${label}: the old "when several are due" wording is absent`,
    );
  }
});

test('the reference contracts document the single-unavailable-marker allowance in comparison tables (ADV14-2d)', () => {
  const texts = [
    ['SKILL.md', read('../SKILL.md')],
    ['reference/operations.md', read('../reference/operations.md')],
    ['reference/output-contract.md', read('../reference/output-contract.md')],
  ];
  for (const [name, text] of texts) {
    assert.match(
      text,
      /(?:single|one|at most one|only one)[^\n]{0,120}`?unavailable`?(?:\s+marker|\s+cell)|`?unavailable`?\s+marker[^\n]{0,120}(?:single|one|two|more than one)|two[^\n]{0,80}unavailable[^\n]{0,80}marker/i,
      `${name} mentions the single unavailable marker allowance`,
    );
  }
});

test('the output contract states the clarified mechanism-bounds rule: fixed table/label names bounded, deep-treatment and explanation prose full (M5)', () => {
  const contract = read('../reference/output-contract.md');
  assert.match(
    contract,
    /(?:fixed[^\n]{0,80}(?:table|label)[^\n]{0,120}mechanism|mechanism[^\n]{0,120}fixed[^\n]{0,80}(?:table|label))[^\n]{0,200}(?:bounded|120 characters)|(?:mechanism[^\n]{0,160}(?:bounded|120 characters)[^\n]{0,160}(?:fixed|table|label))/i,
    'the contract states fixed table/label mechanism names are bounded',
  );
  assert.match(
    contract,
    /(?:deep[- ]treatment|explanations?)[^\n]{0,200}(?:prose|content)[^\n]{0,200}(?:shown in full|in full|never truncated|full content)|(?:shown in full|never truncated|full content)[^\n]{0,300}(?:deep[- ]treatment|explanations?)/i,
    'the contract states deep-treatment and explanation prose are full content',
  );
});

test('the docs state the quarterly Claim-record gate rule (ADV21-3)', () => {
  for (const [name, text] of [
    ['SKILL.md', read('../SKILL.md')],
    ['reference/output-contract.md', read('../reference/output-contract.md')],
  ]) {
    assert.match(
      text,
      /(?:Claim record[^\n]{0,300}(?:Recorded|recorded)|(?:Recorded|recorded)[^\n]{0,300}Claim record)/i,
      `${name} mentions the Claim record counts`,
    );
    assert.match(
      text,
      /(?:quarterly-claim-record|exactly one[^\n]{0,100}[Rr]ecorded[^\n]{0,100}line|one canonical[^\n]{0,100}[Rr]ecorded|Recorded: 4; accepted: 3; self-selected)/i,
      `${name} states the Claim-record gate rule`,
    );
  }
});

test('the docs state the monthly model revision asOf and recordedAt requirement (ADV22-4)', () => {
  for (const [name, text] of [
    ['SKILL.md', read('../SKILL.md')],
    ['reference/output-contract.md', read('../reference/output-contract.md')],
    ['reference/records-schema.md', read('../reference/records-schema.md')],
  ]) {
    assert.match(
      text,
      /model[_ ]revision[\s\S]{0,500}asOf[\s\S]{0,300}recordedAt|model[_ ]revision[\s\S]{0,500}recordedAt[\s\S]{0,300}asOf|asOf[\s\S]{0,300}recordedAt[\s\S]{0,300}model[_ ]revision/i,
      `${name} states the model revision asOf and recordedAt requirement`,
    );
  }
});

test('records-schema states null/undefined recorded or recordedAt are treated as absent and present values must be valid (ADV25-2)', () => {
  const schema = read('../reference/records-schema.md');
  assert.match(
    schema,
    /(?:recorded|recordedAt)[^\n]{0,240}(?:null|undefined)[^\n]{0,240}(?:absent|treated as absent|as if absent|ignored|omitted)|(?:null|undefined)[^\n]{0,160}(?:recorded|recordedAt)[^\n]{0,240}(?:absent|treated as absent|as if absent|ignored|omitted)|(?:recorded|recordedAt)[^\n]{0,240}(?:null\/undefined|null or undefined|null or missing)[^\n]{0,240}(?:absent|omitted|valid)/i,
    'records-schema explains null/undefined recorded/recordedAt handling',
  );
});
