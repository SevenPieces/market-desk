/**
 * F-2 — durable contract for `scripts/check-artifact-html.mjs`, the static
 * presentation gate for a rendered HTML artifact (design NFR-8, NFR-10, C-4;
 * FR-28, reference/output-contract.md).
 *
 * CLI
 *   node scripts/check-artifact-html.mjs --check <file...>
 *   reads each HTML artifact, prints `OK <path>` or `FAIL <path>: <rule>[;...]`
 *   and exits 0 when every file conforms and 1 when any file fails. A usage
 *   error exits 2 and is never a pass.
 *
 * The presentation contract the gate enforces
 *   - one self-contained document: `<!doctype html>`, exactly one inline
 *     `<style>`, no `<link>`, no `<script>`, no `@import`, and no remote asset
 *     through `url(...)` or a remote `src`;
 *   - a paneled header/section structure (a `<header>` and one `<section>` per
 *     required block);
 *   - the only status classes are `status-ok`, `status-warn` and `status-dim`;
 *     any other `status-*` class is a failure.
 *
 * RED: the gate does not exist yet.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { tapeRow } from '../scripts/lib/market.mjs';
import { renderArtifact } from '../scripts/lib/render.mjs';
import { buildWeeklyArtifact } from '../scripts/lib/weekly.mjs';
import { buildMonthlyArtifact } from '../scripts/lib/monthly.mjs';
import { proposeProxySet } from '../scripts/lib/proxy.mjs';
import { buildQuarterlyArtifact } from '../scripts/lib/quarterly.mjs';
import { buildYearlyArtifact } from '../scripts/lib/yearly.mjs';
import { buildTrendView } from '../scripts/lib/trend.mjs';
import { DOMAINS } from '../scripts/lib/parameters.mjs';
import { tapeSummaryRows, TAPE_PRIOR_CLOSE } from './helpers/tape-fixture.mjs';
import { assertDailyTapeColumnFit } from './helpers/tape-layout.mjs';

const CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact-html.mjs', import.meta.url));
const MARKDOWN_CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));
const EXAMPLES = fileURLToPath(new URL('../examples/', import.meta.url));
const DATE = '2026-12-11';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-html-gate-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeHtml(t, name, content) {
  const dir = tempDir(t);
  const file = path.join(dir, name);
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

function runGate(files) {
  return spawnSync(process.execPath, [CLI_PATH, '--check', ...files], { encoding: 'utf8' });
}

function assertPass(result, label) {
  assert.equal(
    result.status,
    0,
    `${label}: expected exit 0, got ${result.status}\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /OK/);
}

function assertFail(result, label) {
  assert.equal(
    result.status,
    1,
    `${label}: expected exit 1, got ${result.status}\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /FAIL/);
}

/** The daily artifact fixture shared by the gate tests. */
function dailyArtifact() {
  return {
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE}T09:00:00+08:00`,
    marketSummary: tapeSummaryRows({
      'S&P 500': { status: 'open', value: 5123.45 },
      copper: { status: 'unavailable' },
    }),
    clearedBarCount: 1,
    items: [],
    carry: { count: 0, items: [] },
    retries: [],
    rehearsals: ['none due'],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
  };
}

function renderedHtmlByCadence() {
  const daily = dailyArtifact();

  const weekly = buildWeeklyArtifact({
    date: DATE,
    week: { start: '2026-12-04T00:00:00+08:00', end: '2026-12-10T23:59:00+08:00' },
    previousWeek: { start: '2026-11-27T00:00:00+08:00', end: '2026-12-03T23:59:00+08:00' },
    recordedAt: `${DATE}T09:00:00+08:00`,
    claims: [],
    deepTreatment: null,
    calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
    gaps: [],
    items: [],
    tape: { current: [], previous: [] },
    account: {
      writtenWithoutArtifacts: true,
      explanations: [],
      domainMechanisms: [],
      whatWouldChangeMyMind: 'A week that contradicts this account would change my mind.',
    },
  });

  const monthly = buildMonthlyArtifact({
    date: DATE,
    month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    proxy: { indices: proposeProxySet().indices },
    recordedAt: `${DATE}T09:00:00+08:00`,
    modelRevision: {
      text: 'I now think the policy rate stays higher for longer than I assumed last month.',
      asOf: '2026-12-09T09:00:00+08:00',
      recordedAt: '2026-12-09T09:05:00+08:00',
    },
  });

  const quarterly = buildQuarterlyArtifact({
    quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
  });

  const yearly = buildYearlyArtifact({
    date: DATE,
    year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    recordedAt: `${DATE}T09:00:00+08:00`,
    letter: {
      text: 'Dear self, this year taught me to write the channel before the conclusion.',
      nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
    },
  });

  return {
    daily: renderArtifact(daily).html,
    weekly: renderArtifact({ ...weekly, cadence: 'weekly' }).html,
    monthly: renderArtifact({ ...monthly, cadence: 'monthly' }).html,
    quarterly: renderArtifact({ ...quarterly, cadence: 'quarterly' }).html,
    yearly: renderArtifact({ ...yearly, cadence: 'yearly' }).html,
  };
}

test('the HTML presentation gate CLI exists and a usage error exits 2', () => {
  assert.ok(fs.existsSync(CLI_PATH), 'scripts/check-artifact-html.mjs must exist');
  const usage = spawnSync(process.execPath, [CLI_PATH], { encoding: 'utf8' });
  assert.equal(usage.status, 2, 'a usage error is a refusal, never a pass');
});

test('the six shipped example HTML files pass the presentation gate', () => {
  const files = [
    'sample-bilingual.html',
    'sample-daily.html',
    'sample-monthly.html',
    'sample-quarterly.html',
    'sample-weekly.html',
    'sample-yearly.html',
  ].map((name) => path.join(EXAMPLES, name));
  const result = runGate(files);
  assertPass(result, 'the shipped example HTML files');
  assert.equal((result.stdout.match(/^OK /gm) ?? []).length, 6);
});

test('rendered HTML from all five cadences passes the presentation gate', (t) => {
  const rendered = renderedHtmlByCadence();
  const files = Object.entries(rendered).map(([cadence, html]) =>
    writeHtml(t, `${cadence}.html`, html),
  );
  const result = runGate(files);
  assertPass(result, 'rendered daily/weekly/monthly/quarterly/yearly HTML');
  assert.equal((result.stdout.match(/^OK /gm) ?? []).length, 5);
});

test('a rendered daily with a retryNote renders the Retry filter line and passes the HTML gate (H2)', (t) => {
  const rendered = renderArtifact({
    ...dailyArtifact(),
    retryNote:
      '2 queued retry record(s) for unadmitted concepts are not due (FR-17: a retry exists only for an admitted concept; FR-20 prior-knowledge retries are exempt)',
  });
  assert.match(
    rendered.html,
    /<p>Retry filter: 2 queued retry record\(s\) for unadmitted concepts are not due/,
    'the rendered HTML carries the Retry filter line',
  );
  const file = writeHtml(t, 'daily-retry-note.html', rendered.html);
  assertPass(runGate([file]), 'daily HTML with a retryNote');
});

test('the gate rejects external assets, scripts, CSS imports, remote urls and unknown status classes', (t) => {
  const base = renderedHtmlByCadence().daily;
  assert.match(base, /class="status status-ok"/, 'the daily fixture carries a defined status class');

  const fixtures = [
    [
      'external stylesheet',
      base.replace('</head>', '<link rel="stylesheet" href="https://example.com/site.css"></head>'),
    ],
    ['script', base.replace('</head>', '<script>alert(1)</script></head>')],
    [
      'CSS import',
      base.replace('</style>', '@import url("https://example.com/site.css");</style>'),
    ],
    [
      'remote CSS url()',
      base.replace('</style>', 'body { background: url(https://example.com/pixel.png); }</style>'),
    ],
    [
      'unknown status class',
      base.replace(/class="status status-ok"/, 'class="status status-critical"'),
    ],
  ];

  for (const [label, html] of fixtures) {
    const file = writeHtml(t, `${label.replace(/[^a-z0-9]+/gi, '-')}.html`, html);
    assertFail(runGate([file]), label);
  }
});


test('the gate detects single-quoted and unquoted unknown status classes (NEW-28)', (t) => {
  const base = renderedHtmlByCadence().daily;
  assert.match(base, /class="status status-ok"/, 'the daily fixture carries a defined status class');

  const variants = [
    ['single-quoted', base.replace(/class="status status-ok"/, "class='status-danger'")],
    ['unquoted', base.replace(/class="status status-ok"/, 'class=status-danger')],
    ['double-quoted', base.replace(/class="status status-ok"/, 'class="status status-danger"')],
  ];
  for (const [label, html] of variants) {
    const file = writeHtml(t, `unknown-${label}.html`, html);
    assertFail(runGate([file]), `unknown status class, ${label}`);
  }
});

test('the gate rejects a document missing the presentation tokens or panel structure (NEW-30)', (t) => {
  const base = renderedHtmlByCadence().daily;

  // Remove the presentation token declarations from the inline CSS.
  const tokenNames = ['--bg', '--panel2', '--panel', '--fg', '--dim', '--line', '--acc', '--ok', '--warn'];
  let noTokens = base;
  for (const token of tokenNames) {
    noTokens = noTokens.replace(new RegExp(`${token.replace(/-/g, '\\-')}\\s*:[^;]*;`, 'g'), '');
  }
  assert.doesNotMatch(noTokens, /--bg\s*:/, 'the fixture no longer declares --bg');
  assertFail(runGate([writeHtml(t, 'no-tokens.html', noTokens)]), 'missing presentation tokens');

  // Keep the tokens but remove the header/section panels.
  const noPanels = base
    .replace(/<header>/g, '<div>')
    .replace(/<\/header>/g, '</div>')
    .replace(/<section>/g, '<div>')
    .replace(/<\/section>/g, '</div>');
  assert.doesNotMatch(noPanels, /<header\b|<section\b/, 'the fixture no longer has header/section panels');
  assertFail(runGate([writeHtml(t, 'no-panels.html', noPanels)]), 'missing header/section panels');
});

test('an unquoted status class on a void or self-closing tag passes the gate, while an unknown one fails (Batch 5b)', (t) => {
  const base = renderedHtmlByCadence().daily;

  // Void/self-closing tags place no space before the closing slash, so the
  // unquoted value must stop at the slash rather than absorb it.
  const valid = base.replace(
    '</main>',
    '<br class=status-warn/><img class=status-ok alt="status marker"></main>',
  );
  assert.match(valid, /<br class=status-warn\/>/, 'the fixture carries an unquoted status on a void tag');
  assertPass(
    runGate([writeHtml(t, 'void-status-ok.html', valid)]),
    'unquoted status classes on void/self-closing tags',
  );

  const unknown = base.replace('</main>', '<br class=status-danger/></main>');
  assertFail(
    runGate([writeHtml(t, 'void-status-danger.html', unknown)]),
    'an unquoted unknown status class on a void tag',
  );
});


test('the gate rejects external assets through other tags and entity-encoded attributes (A-9)', (t) => {
  const base = renderedHtmlByCadence().daily;
  const fixtures = [
    ['video-src', '<video src="https://example.com/movie.mp4"></video>'],
    ['audio-src', '<audio src="https://example.com/sound.mp3"></audio>'],
    ['source-srcset', '<source srcset="https://example.com/image.png 1x">'],
    ['object-data', '<object data="https://example.com/object"></object>'],
    ['embed-src', '<embed src="https://example.com/plugin">'],
    ['img-srcset', '<img srcset="https://example.com/image.png 1x">'],
    ['poster-attr', '<video poster="https://example.com/poster.png"></video>'],
    ['background-attr', '<div background="https://example.com/background.png"></div>'],
    ['entity-img-src', '<img src="&#104;ttps://example.com/image.png">'],
    ['entity-class', '<span class="&#115;tatus-danger">x</span>'],
  ];
  for (const [label, markup] of fixtures) {
    const html = base.replace('</main>', `${markup}</main>`);
    assertFail(runGate([writeHtml(t, `external-${label}.html`, html)]), `external asset via ${label}`);
  }
});

test('a due Corrections heading sits inside a section panel (A-10)', () => {
  const rendered = renderArtifact({
    ...dailyArtifact(),
    corrections: ['An earlier figure was wrong; corrected figure is 5123.45.'],
  });
  const html = rendered.html;
  const heading = html.indexOf('<h2>Corrections</h2>');
  assert.ok(heading >= 0, 'the rendered daily carries a Corrections heading');
  const lastSectionOpen = html.lastIndexOf('<section', heading);
  const lastSectionClose = html.lastIndexOf('</section>', heading);
  assert.ok(
    lastSectionOpen > lastSectionClose,
    'the Corrections heading is inside a <section> element, not appended after the last panel',
  );
});


test('the gate rejects entity-encoded and SVG-href network assets (NEW-34)', (t) => {
  const base = renderedHtmlByCadence().daily;
  const fixtures = [
    ['named-sol', '<img src="https&colon;&sol;&sol;evil.example/x.png">'],
    ['svg-image', '<svg><image href="https://evil.example/x.png"></image></svg>'],
    ['svg-use', '<svg><use href="https://evil.example/x.svg#a"></use></svg>'],
  ];

  assertPass(runGate([writeHtml(t, 'allowed-control.html', base)]), 'the allowed document still passes');
  for (const [label, markup] of fixtures) {
    const html = base.replace('</main>', `${markup}</main>`);
    const result = runGate([writeHtml(t, `bypass-${label}.html`, html)]);
    assertFail(result, `external asset via ${label}`);
    assert.match(result.stdout, /external-asset/, `${label} is reported as an external asset`);
  }
});

test('the updated sample weekly/monthly Markdown and HTML pairs pass both gates (fixture consistency)', () => {
  const markdownPairs = [
    path.join(EXAMPLES, 'sample-weekly.md'),
    path.join(EXAMPLES, 'sample-monthly.md'),
  ];
  const markdownResult = spawnSync(
    process.execPath,
    [MARKDOWN_CLI_PATH, '--check', ...markdownPairs],
    { encoding: 'utf8' },
  );
  assert.equal(
    markdownResult.status,
    0,
    `the updated sample Markdown pairs must pass: ${markdownResult.stdout}${markdownResult.stderr}`,
  );
  assert.equal((markdownResult.stdout.match(/^OK /gm) ?? []).length, 2);

  const htmlResult = runGate([
    path.join(EXAMPLES, 'sample-weekly.html'),
    path.join(EXAMPLES, 'sample-monthly.html'),
  ]);
  assert.equal(
    htmlResult.status,
    0,
    `the updated sample HTML pairs must pass: ${htmlResult.stdout}${htmlResult.stderr}`,
  );
  assert.equal((htmlResult.stdout.match(/^OK /gm) ?? []).length, 2);
});

test('the gate rejects unsafe URL schemes in asset attributes and SVG hrefs (Batch 6c)', (t) => {
  const base = renderedHtmlByCadence().daily;
  const fixtures = [
    ['img-javascript', '<img src="javascript:alert(1)">'],
    ['object-data', '<object data="data:text/html,x"></object>'],
    ['img-srcset-vbscript', '<img srcset="vbscript:msgbox(1) 1x">'],
    ['video-poster', '<video poster="javascript:alert(1)"></video>'],
    ['background-file', '<div background="file:///etc/passwd"></div>'],
    ['svg-image-javascript', '<svg><image href="javascript:alert(1)"></image></svg>'],
    ['svg-use-data', '<svg><use xlink:href="data:text/html,x"></use></svg>'],
  ];

  assertPass(runGate([writeHtml(t, 'allowed-schemes-control.html', base)]), 'the allowed document still passes');
  for (const [label, markup] of fixtures) {
    const html = base.replace('</main>', `${markup}</main>`);
    const result = runGate([writeHtml(t, `unsafe-scheme-${label}.html`, html)]);
    assertFail(result, `unsafe scheme via ${label}`);
    assert.match(result.stdout, /external-asset/, `${label} is reported as an external asset`);
  }

  const exampleFiles = [
    'sample-bilingual.html',
    'sample-daily.html',
    'sample-monthly.html',
    'sample-quarterly.html',
    'sample-weekly.html',
    'sample-yearly.html',
  ].map((name) => path.join(EXAMPLES, name));
  const examples = runGate(exampleFiles);
  assert.equal(examples.status, 0, `the six examples still pass: ${examples.stdout}${examples.stderr}`);
  assert.equal((examples.stdout.match(/^OK /gm) ?? []).length, 6);
});


test('the gate rejects entity/CSS/SVG/meta-refresh asset bypasses and fails closed on bad references (B-3)', (t) => {
  const base = renderedHtmlByCadence().daily;
  const fixtures = [
    ['numeric-entity-javascript', base.replace('</main>', '<img src="javascript&#58alert(1)"></main>')],
    ['numeric-entity-data', base.replace('</main>', '<img src="data&#58text/html,x"></main>')],
    [
      'css-escaped-slash',
      base.replace('</style>', 'body { background: url(\\2f\\2f evil.example/x); }</style>'),
    ],
    [
      'css-escaped-import',
      base.replace('</style>', '@\\69 mport "https://evil.example/x.css";</style>'),
    ],
    ['svg-feimage', base.replace('</main>', '<svg><feImage href="https://evil.example/x.png"></feImage></svg></main>')],
    [
      'meta-refresh',
      base.replace('</head>', '<meta http-equiv="refresh" content="0;url=https://evil.example/"></head>'),
    ],
    ['class-no-semicolon', base.replace('</main>', '<span class="&#115tatus-danger">x</span></main>')],
  ];

  for (const [label, html] of fixtures) {
    assertFail(runGate([writeHtml(t, `asset-bypass-${label}.html`, html)]), label);
  }

  // An out-of-range character reference must fail closed with a FAIL line, not
  // crash the CLI with a stack trace and empty stdout.
  const outOfRange = base.replace('</main>', '<div title="&#1114112;">x</div></main>');
  const crashed = runGate([writeHtml(t, 'out-of-range-entity.html', outOfRange)]);
  assert.equal(crashed.status, 1, 'an invalid character reference is a gate failure');
  assert.match(crashed.stdout, /FAIL/, 'the gate prints a FAIL line instead of crashing');
});

test('the monthly Markdown and HTML regime headers agree (B-16)', () => {
  const markdown = fs.readFileSync(path.join(EXAMPLES, 'sample-monthly.md'), 'utf8');
  const html = fs.readFileSync(path.join(EXAMPLES, 'sample-monthly.html'), 'utf8');

  const markdownHeaderLine = markdown
    .split('\n')
    .find((line) => line.trim().startsWith('| Dimension | Current |'));
  assert.ok(markdownHeaderLine, 'the monthly Markdown carries the regime table');
  const markdownHeader = markdownHeaderLine
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());

  const tableStart = html.indexOf('<th>Dimension</th>');
  assert.ok(tableStart >= 0, 'the monthly HTML carries the regime table');
  const tableEnd = html.indexOf('</thead>', tableStart);
  const htmlHeader = [...html.slice(tableStart, tableEnd).matchAll(/<th>(.*?)<\/th>/g)].map((match) =>
    match[1].trim(),
  );

  assert.deepEqual(htmlHeader, markdownHeader, 'the .md and .html regime table headers agree');
});


test('the gate rejects active-scheme links and external navigation (C-12)', (t) => {
  const base = renderedHtmlByCadence().daily;
  const fixtures = [
    ['anchor-javascript', '<a href="javascript:alert(1)">x</a>'],
    ['anchor-data', '<a href="data:text/html,x">x</a>'],
    ['base-href', '<base href="https://evil.example/">'],
    ['form-action', '<form action="https://evil.example/"><input></form>'],
    ['svg-anchor', '<svg><a xlink:href="javascript:alert(1)"><text>x</text></a></svg>'],
  ];

  assertPass(runGate([writeHtml(t, 'allowed-anchor-control.html', base)]), 'the allowed document still passes');
  for (const [label, markup] of fixtures) {
    const html = markup.startsWith('<base') ? base.replace('</head>', `${markup}</head>`) : base.replace('</main>', `${markup}</main>`);
    assertFail(runGate([writeHtml(t, `navigation-${label}.html`, html)]), label);
  }

  const allowedAnchor = base.replace(
    '</main>',
    '<a href="https://example.com/source">source</a></main>',
  );
  assertPass(runGate([writeHtml(t, 'allowed-source-anchor.html', allowedAnchor)]), 'a plain https anchor passes');
});

test('the updated sample monthly/yearly pairs pass both gates and carry no stale forms', () => {
  const markdownPairs = [
    path.join(EXAMPLES, 'sample-monthly.md'),
    path.join(EXAMPLES, 'sample-yearly.md'),
  ];
  const markdownResult = spawnSync(
    process.execPath,
    [MARKDOWN_CLI_PATH, '--check', ...markdownPairs],
    { encoding: 'utf8' },
  );
  assert.equal(
    markdownResult.status,
    0,
    `the updated sample Markdown pairs must pass: ${markdownResult.stdout}${markdownResult.stderr}`,
  );

  const htmlPairs = [
    path.join(EXAMPLES, 'sample-monthly.html'),
    path.join(EXAMPLES, 'sample-yearly.html'),
  ];
  const htmlResult = runGate(htmlPairs);
  assert.equal(
    htmlResult.status,
    0,
    `the updated sample HTML pairs must pass: ${htmlResult.stdout}${htmlResult.stderr}`,
  );

  const monthlyMarkdown = fs.readFileSync(path.join(EXAMPLES, 'sample-monthly.md'), 'utf8');
  const monthlyHtml = fs.readFileSync(path.join(EXAMPLES, 'sample-monthly.html'), 'utf8');
  for (const [label, text] of [
    ['monthly Markdown', monthlyMarkdown],
    ['monthly HTML', monthlyHtml],
  ]) {
    assert.doesNotMatch(
      text,
      /recorded monthly series and policy-rate decisions/,
      `${label} no longer carries the invented trend provenance`,
    );
  }

  for (const [label, text] of [
    ['yearly Markdown', fs.readFileSync(path.join(EXAMPLES, 'sample-yearly.md'), 'utf8')],
    ['yearly HTML', fs.readFileSync(path.join(EXAMPLES, 'sample-yearly.html'), 'utf8')],
  ]) {
    for (const line of text.split('\n')) {
      if (!/not compared/i.test(line)) continue;
      assert.doesNotMatch(line, /matched:\s*(?:yes|no)/i, `${label}: a not-compared line states no match result`);
    }
  }
});


test('the yearly example annual-review statement uses the not-compared form (NEW-37)', () => {
  const pairs = [
    ['yearly Markdown', fs.readFileSync(path.join(EXAMPLES, 'sample-yearly.md'), 'utf8')],
    ['yearly HTML', fs.readFileSync(path.join(EXAMPLES, 'sample-yearly.html'), 'utf8')],
  ];

  for (const [label, text] of pairs) {
    const statement = text
      .split('\n')
      .find((line) => /annual review/i.test(line));
    assert.ok(statement, `${label}: the annual-review statement is present`);
    assert.match(statement, /recorded outcomes?/i, `${label}: the statement names recorded outcomes`);
    assert.match(statement, /not compared/i, `${label}: the statement states the not-compared entries`);
    assert.doesNotMatch(
      statement,
      /2 reader claims with their outcomes/i,
      `${label}: it does not claim the two reader entries were compared`,
    );
    assert.doesNotMatch(
      statement,
      /(?:reader claim[^.]{0,80}matched|matched[^.]{0,80}reader claim)/i,
      `${label}: it claims no matched reader count when both reader entries are not compared`,
    );
  }
});


test('the monthly sample intro matches its views and its expectations carry expected values (D-7)', () => {
  const markdownPairs = [path.join(EXAMPLES, 'sample-monthly.md')];
  const markdownResult = spawnSync(
    process.execPath,
    [MARKDOWN_CLI_PATH, '--check', ...markdownPairs],
    { encoding: 'utf8' },
  );
  assert.equal(markdownResult.status, 0, `the monthly sample Markdown passes: ${markdownResult.stdout}${markdownResult.stderr}`);
  const htmlResult = runGate([path.join(EXAMPLES, 'sample-monthly.html')]);
  assert.equal(htmlResult.status, 0, `the monthly sample HTML passes: ${htmlResult.stdout}${htmlResult.stderr}`);

  const markdown = fs.readFileSync(path.join(EXAMPLES, 'sample-monthly.md'), 'utf8');
  const lines = markdown.split('\n');

  const intro = lines.find((line) => /Each view states/i.test(line));
  assert.ok(intro, 'the monthly sample carries the trend-view intro');
  const hasUnavailableView = lines.some((line) => /Trend figures unavailable/.test(line));
  if (hasUnavailableView) {
    assert.doesNotMatch(
      intro,
      /states the regime label, the base rate/i,
      'the intro does not claim regime/base-rate tables where the views are unavailable',
    );
  }

  const expectationLines = lines.filter(
    (line) => /expectation\s+—/i.test(line) || /holder:/i.test(line),
  );
  assert.ok(expectationLines.length > 0, 'the monthly sample carries expectation lines');
  for (const line of expectationLines) {
    assert.match(line, /expected:\s*\S+/i, `the expectation line carries an expected value: ${line}`);
    assert.doesNotMatch(line, /expected:\s*—/i, 'the expected value is not a placeholder');
  }

  // The pair stays consistent: the HTML states the same expected value as the Markdown.
  const html = fs.readFileSync(path.join(EXAMPLES, 'sample-monthly.html'), 'utf8');
  const mdExpected = expectationLines[0].match(/expected:\s*([^;]+)/i)[1].trim();
  assert.ok(html.includes(mdExpected), 'the HTML pair carries the same expected value as the Markdown');
});


test('the weekly example comparison header matches the renderer and both examples pass the gates (NEW-1)', () => {
  const probe = renderArtifact(
    buildWeeklyArtifact({
      date: '2026-12-13',
      week: { start: '2026-12-07T00:00:00+08:00', end: '2026-12-13T23:59:59+08:00' },
      previousWeek: { start: '2026-11-30T00:00:00+08:00', end: '2026-12-06T23:59:59+08:00' },
      recordedAt: '2026-12-13T20:00:00+08:00',
      claims: [],
      deepTreatment: null,
      calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
      gaps: [],
      items: [],
      tape: { current: [], previous: [] },
      account: {
        writtenWithoutArtifacts: true,
        explanations: [],
        domainMechanisms: [],
        whatWouldChangeMyMind: 'A week that contradicts this account would change my mind.',
      },
    }),
  );
  const rendererHeader = probe.markdown
    .split('\n')
    .find((line) => /^\| Instrument \| Previous \| Current \|/.test(line))
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());

  const markdown = fs.readFileSync(path.join(EXAMPLES, 'sample-weekly.md'), 'utf8');
  const lines = markdown.split('\n');
  const headerAt = lines.findIndex((line) => /^\| Instrument \| Previous \| Current \|/.test(line));
  assert.ok(headerAt >= 0, 'the weekly Markdown carries a comparison table header');
  const headerCells = lines[headerAt]
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  assert.deepEqual(headerCells, rendererHeader, 'the Markdown comparison header matches the renderer');
  assert.ok(headerCells.some((cell) => /^covered-day changes/i.test(cell)), 'the header carries Covered-day changes');
  assert.ok(headerCells.includes('Held out'), 'the header carries Held out');

  const barRow = lines
    .slice(headerAt + 2)
    .find((line) => line.startsWith('|') && /as of 2026-/.test(line));
  assert.ok(barRow, 'a Markdown comparison row carries the bar source and as-of');
  assert.match(barRow, / — .+ as of 2026-/, 'the bar cell states value — source, as of time');

  const html = fs.readFileSync(path.join(EXAMPLES, 'sample-weekly.html'), 'utf8');
  const theads = [...html.matchAll(/<thead><tr>(.*?)<\/tr><\/thead>/gs)].map((match) =>
    [...match[1].matchAll(/<th>(.*?)<\/th>/g)].map((cell) => cell[1]),
  );
  const comparisonThead = theads.find((cells) => cells.includes('Normal-range bar'));
  assert.ok(comparisonThead, 'the weekly HTML carries the comparison table header');
  assert.deepEqual(comparisonThead, rendererHeader, 'the HTML comparison header matches the renderer');
  assert.match(html, /as of 2026-/, 'the HTML carries the bar source and as-of');

  const markdownResult = spawnSync(
    process.execPath,
    [MARKDOWN_CLI_PATH, '--check', path.join(EXAMPLES, 'sample-weekly.md')],
    { encoding: 'utf8' },
  );
  assertPass(markdownResult, 'weekly example Markdown gate');
  assertPass(runGate([path.join(EXAMPLES, 'sample-weekly.html')]), 'weekly example HTML gate');
});


test('the daily example tape header and item context match the renderer and both gates pass (D7)', () => {
  const rendered = renderArtifact(dailyArtifact());
  const renderedHeader = rendered.markdown
    .split('\n')
    .find((line) => /^\| Instrument \|/.test(line) && /Change \(derived\)/.test(line));
  assert.ok(renderedHeader, 'the renderer emits the daily tape context header');
  const renderedCells = renderedHeader
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());

  const sample = fs.readFileSync(path.join(EXAMPLES, 'sample-daily.md'), 'utf8');
  const sampleHeader = sample
    .split('\n')
    .find((line) => /^\| Instrument \|/.test(line) && /Change \(derived\)/.test(line));
  assert.ok(sampleHeader, 'the shipped daily sample carries the tape context header');
  const sampleCells = sampleHeader
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  assert.deepEqual(sampleCells, renderedCells, 'the sample tape header matches the renderer');
  assert.ok(sampleCells.includes('Change (derived)'));
  assert.ok(
    sampleCells.some((cell) => cell.startsWith('Normal-range bar')),
    'the sample header carries the Normal-range bar column',
  );
  assert.match(sample, /^- Context \(derived\):/m, 'the sample selected items carry a Context (derived) line');

  const markdownResult = spawnSync(
    process.execPath,
    [MARKDOWN_CLI_PATH, '--check', path.join(EXAMPLES, 'sample-daily.md')],
    { encoding: 'utf8' },
  );
  assertPass(markdownResult, 'daily example Markdown gate');
  assertPass(runGate([path.join(EXAMPLES, 'sample-daily.html')]), 'daily example HTML gate');
});

test('every example daily row renders its provenance in structured HTML cells matching the Markdown full cells (ADV-4, H3, H4)', () => {
  const decode = (text) =>
    text
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  const textOf = (html) => decode(String(html).replace(/<[^>]+>/g, '')).trim();
  const splitPriorCell = (cell) => {
    const dash = cell.indexOf(' — ');
    const publishedAt = cell.lastIndexOf(', published ');
    const asOfAt = cell.lastIndexOf(', as of ');
    if (dash < 0 || publishedAt < 0 || asOfAt < 0 || asOfAt < publishedAt) return null;
    return {
      value: cell.slice(0, dash),
      source: cell.slice(dash + 3, publishedAt),
      publication: cell.slice(publishedAt + ', published '.length, asOfAt),
      asOf: cell.slice(asOfAt + ', as of '.length),
    };
  };
  const splitBarCell = (cell) => {
    const firstDash = cell.indexOf(' — ');
    const secondDash = cell.indexOf(' — ', firstDash + 3);
    const publishedAt = cell.lastIndexOf(', published ');
    const asOfAt = cell.lastIndexOf(', as of ');
    if (firstDash < 0 || secondDash < 0 || publishedAt < 0 || asOfAt < 0 || asOfAt < publishedAt) {
      return null;
    }
    return {
      value: cell.slice(0, firstDash),
      series: cell.slice(firstDash + 3, secondDash),
      source: cell.slice(secondDash + 3, publishedAt),
      publication: cell.slice(publishedAt + ', published '.length, asOfAt),
      asOf: cell.slice(asOfAt + ', as of '.length),
    };
  };
  const structuredCell = (cellHtml) => {
    const value = cellHtml.match(/<span class="cell-value">([\s\S]*?)<\/span>/);
    const provenance = cellHtml.match(/<span class="cell-prov">([\s\S]*?)<\/span>/);
    return {
      value: value ? textOf(value[1]) : null,
      provenance: provenance ? textOf(provenance[1]) : null,
    };
  };

  for (const base of ['sample-daily', 'sample-bilingual']) {
    const markdown = fs.readFileSync(path.join(EXAMPLES, `${base}.md`), 'utf8');
    const html = fs.readFileSync(path.join(EXAMPLES, `${base}.html`), 'utf8');
    const lines = markdown.split('\n');
    const headerAt = lines.findIndex(
      (line) => line.startsWith('| Instrument |') && line.includes('Change (derived)'),
    );
    assert.ok(headerAt >= 0, `${base}: the tape header renders`);
    const headers = lines[headerAt]
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const statusAt = headers.indexOf('Status');
    const priorAt = headers.findIndex((heading) => heading.startsWith('Prior close'));
    const barAt = headers.findIndex((heading) => heading.startsWith('Normal-range bar'));
    const sourceAt = headers.indexOf('Source');
    const publishedAt = headers.indexOf('Published (Asia/Shanghai)');
    const asOfAt = headers.indexOf('As of (Asia/Shanghai)');
    assert.ok(
      statusAt >= 0 && priorAt >= 0 && barAt >= 0 && sourceAt >= 0 && publishedAt >= 0 && asOfAt >= 0,
      `${base}: context columns present`,
    );

    const markdownRows = [];
    for (let index = headerAt + 2; index < lines.length && lines[index].startsWith('|'); index += 1) {
      const cells = lines[index]
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim());
      markdownRows.push(cells);
      if (cells[statusAt] === 'open' || cells[statusAt] === 'closed') {
        assert.match(cells[priorAt], /published/, `${base}: the prior cell states published`);
        assert.match(cells[priorAt], /as of/, `${base}: the prior cell states as of`);
        assert.match(cells[barAt], /published/, `${base}: the bar cell states published`);
        assert.match(cells[barAt], /as of/, `${base}: the bar cell states as of`);
      }
    }
    assert.ok(markdownRows.length > 0, `${base}: the tape rows render`);

    assert.match(
      html,
      /<div class="tape-wrap">\s*<table class="tape">/,
      `${base}: the HTML tape sits in the scroll wrapper as table.tape`,
    );
    assert.match(html, /\.tape-wrap\s*\{[^}]*overflow-x:\s*auto/, `${base}: the wrapper scrolls horizontally`);
    assert.match(html, /table\.tape\s*\{[^}]*table-layout:\s*fixed/, `${base}: the tape uses fixed layout`);
    assert.match(html, /table\.tape\s*\{[^}]*min-width:\s*\d+px/, `${base}: the tape has a minimum width`);
    const legendMatch = html.match(/<p class="tape-legend">([\s\S]*?)<\/p>/);
    assert.ok(legendMatch, `${base}: the daily HTML carries the tape legend above the table`);
    const legend = textOf(legendMatch[1]);
    assert.match(legend, /derived/i, `${base}: the legend defines the derived columns`);
    assert.match(legend, /pub equals as-of[^.]*both/i, `${base}: the legend explains the single equal time is both`);
    assert.match(legend, /Asia\/Shanghai/, `${base}: the legend keeps the time zone meaning`);
    assert.ok(
      html.indexOf('class="tape-legend"') < html.indexOf('class="tape-wrap"'),
      `${base}: the legend sits above the table`,
    );

    const tables = html.match(/<table\b[^>]*>[\s\S]*?<\/table>/g) ?? [];
    const comparison = tables.find((block) => /Normal-range bar/.test(block) && /Prior close/.test(block));
    assert.ok(comparison, `${base}: the HTML tape table renders`);
    const htmlHeaders = [
      ...comparison.match(/<thead><tr>([\s\S]*?)<\/tr><\/thead>/)[1].matchAll(/<th>([\s\S]*?)<\/th>/g),
    ].map((match) => decode(match[1].trim()));
    assert.deepEqual(
      htmlHeaders,
      [
        'Instrument',
        'Status',
        'Value',
        'Change',
        'Prior close',
        'Ratio / moved',
        'Normal-range bar',
        'Source',
        'Published',
        'As of',
      ],
      `${base}: the HTML tape uses the compact headers`,
    );
    const htmlStatusAt = htmlHeaders.indexOf('Status');
    const htmlPriorAt = htmlHeaders.indexOf('Prior close');
    const htmlBarAt = htmlHeaders.indexOf('Normal-range bar');
    const htmlSourceAt = htmlHeaders.indexOf('Source');
    const htmlPublishedAt = htmlHeaders.indexOf('Published');
    const htmlAsOfAt = htmlHeaders.indexOf('As of');
    const htmlRows = [
      ...comparison.match(/<tbody>([\s\S]*?)<\/tbody>/)[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g),
    ].map((rowMatch) =>
      [...rowMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cellMatch) => cellMatch[1]),
    );
    assert.equal(htmlRows.length, markdownRows.length, `${base}: Markdown and HTML row counts agree`);
    for (let index = 0; index < markdownRows.length; index += 1) {
      assert.equal(
        htmlRows[index].length,
        markdownRows[index].length,
        `${base}: row ${index} column counts agree`,
      );
      const htmlStatus = textOf(htmlRows[index][htmlStatusAt]);
      assert.equal(htmlStatus, markdownRows[index][statusAt], `${base}: row ${index} status agrees`);
      if (htmlStatus === 'open' || htmlStatus === 'closed') {
        const mdPrior = splitPriorCell(markdownRows[index][priorAt]);
        assert.ok(mdPrior, `${base}: row ${index} keeps the full machine-readable prior cell`);
        const htmlPrior = structuredCell(htmlRows[index][htmlPriorAt]);
        assert.equal(htmlPrior.value, mdPrior.value, `${base}: row ${index} prior value matches Markdown`);
        assert.ok(
          htmlPrior.provenance !== null && htmlPrior.provenance.includes(mdPrior.source),
          `${base}: row ${index} prior provenance keeps the source`,
        );
        assert.ok(
          htmlPrior.provenance.includes(`pub ${mdPrior.publication}`),
          `${base}: row ${index} prior provenance keeps the publication time`,
        );
        if (mdPrior.publication === mdPrior.asOf) {
          assert.doesNotMatch(
            htmlPrior.provenance,
            /as of/i,
            `${base}: row ${index} equal prior publication/as-of is shown once`,
          );
        } else {
          assert.ok(
            htmlPrior.provenance.includes(`as of ${mdPrior.asOf}`),
            `${base}: row ${index} prior provenance keeps the as-of time`,
          );
        }

        const mdBar = splitBarCell(markdownRows[index][barAt]);
        assert.ok(mdBar, `${base}: row ${index} keeps the full machine-readable bar cell`);
        const htmlBar = structuredCell(htmlRows[index][htmlBarAt]);
        assert.equal(htmlBar.value, mdBar.value, `${base}: row ${index} bar value matches Markdown`);
        for (const required of [
          mdBar.series,
          mdBar.source,
          `pub ${mdBar.publication}`,
        ]) {
          assert.ok(
            htmlBar.provenance !== null && htmlBar.provenance.includes(required),
            `${base}: row ${index} bar provenance keeps "${required}"`,
          );
        }
        if (mdBar.publication === mdBar.asOf) {
          assert.doesNotMatch(
            htmlBar.provenance,
            /as of/i,
            `${base}: row ${index} equal bar publication/as-of is shown once`,
          );
        } else {
          assert.ok(
            htmlBar.provenance.includes(`as of ${mdBar.asOf}`),
            `${base}: row ${index} bar provenance keeps the as-of time`,
          );
        }

        assert.equal(
          textOf(htmlRows[index][htmlSourceAt]),
          markdownRows[index][sourceAt],
          `${base}: row ${index} Source column agrees`,
        );
        assert.equal(
          textOf(htmlRows[index][htmlPublishedAt]),
          markdownRows[index][publishedAt],
          `${base}: row ${index} Published column agrees`,
        );
        assert.equal(
          textOf(htmlRows[index][htmlAsOfAt]),
          markdownRows[index][asOfAt],
          `${base}: row ${index} As of column agrees`,
        );
      } else {
        for (const column of [htmlPriorAt, htmlBarAt, htmlSourceAt, htmlPublishedAt, htmlAsOfAt]) {
          assert.equal(textOf(htmlRows[index][column]), '—', `${base}: unavailable row shows a dash`);
        }
      }
    }

    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', path.join(EXAMPLES, `${base}.md`)], {
        encoding: 'utf8',
      }),
      `${base} Markdown gate`,
    );
    assertPass(runGate([path.join(EXAMPLES, `${base}.html`)]), `${base} HTML gate`);
  }
});

test('the shipped daily and bilingual example HTML match the renderer tape CSS and fit their column width budgets (H3, verifier Minor 3)', () => {
  const rendered = renderArtifact(dailyArtifact()).html;
  const renderedStyle = rendered.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
  const renderedColgroup = rendered.match(/<colgroup>[\s\S]*?<\/colgroup>/)?.[0] ?? '';
  assert.ok(renderedStyle.length > 0, 'the rendered daily HTML carries an inline style block');
  assert.ok(renderedColgroup.length > 0, 'the rendered daily HTML carries a tape colgroup');

  for (const base of ['sample-daily', 'sample-bilingual']) {
    const html = fs.readFileSync(path.join(EXAMPLES, `${base}.html`), 'utf8');
    const style = html.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
    const colgroup = html.match(/<colgroup>[\s\S]*?<\/colgroup>/)?.[0] ?? '';
    assert.equal(style, renderedStyle, `${base}: the example CSS matches the renderer`);
    assert.equal(colgroup, renderedColgroup, `${base}: the example tape colgroup matches the renderer`);
    assertDailyTapeColumnFit(html, `${base}.html`);
  }
});

test('weekly and daily sources containing commas and parentheses render and pass both gates (comma sources)', () => {
  const weekly = buildWeeklyArtifact({
    date: '2026-12-13',
    week: { start: '2026-12-07T00:00:00+08:00', end: '2026-12-13T23:59:59+08:00' },
    previousWeek: { start: '2026-11-30T00:00:00+08:00', end: '2026-12-06T23:59:59+08:00' },
    recordedAt: '2026-12-13T20:00:00+08:00',
    claims: [],
    deepTreatment: null,
    calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
    gaps: [],
    items: [],
    account: { writtenWithoutArtifacts: true, explanations: [], domainMechanisms: [], whatWouldChangeMyMind: 'A different week would change my mind.' },
    tape: {
      current: [
        {
          instrument: 'S&P 500',
          value: 5123.45,
          driver: 'Asset prices',
          series: 'Example Market Data, Inc. S&P 500 daily closes (series)',
          dailyChanges: [30, 5],
          dailyChangeDates: ['2026-12-07', '2026-12-08'],
          normalRange: 20,
          normalRangeSource: 'Example Market Data, Inc. (bar)',
          normalRangeAsOf: '2026-12-11T14:00:00+08:00',
          normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
          source: 'Example Market Data, Inc.',
          publicationTime: '2026-12-11T15:00:00+08:00',
          asOf: '2026-12-11T15:00:00+08:00',
        },
      ],
      previous: [
        {
          instrument: 'S&P 500',
          value: 5090,
          source: 'Example Previous, Inc.',
          publicationTime: '2026-12-04T15:00:00+08:00',
          asOf: '2026-12-04T16:00:00+08:00',
          series: 'Example Market Data, Inc. S&P 500 daily closes (series)',
        },
      ],
    },
  });
  const rendered = renderArtifact(weekly);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-comma-'));
  try {
    const mdFile = path.join(dir, '2026-12-13-weekly.md');
    const htmlFile = path.join(dir, '2026-12-13-weekly.html');
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    const mdGate = spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' });
    assertPass(mdGate, 'the weekly with comma sources passes the Markdown gate');
    assertPass(runGate([htmlFile]), 'the weekly with comma sources passes the HTML gate');

    // A blank source still fails the weekly gate.
    const blank = rendered.markdown.replace(
      /^(\| S&P 500 \| [^|]*\|)/m,
      '$1',
    );
    const broken = rendered.markdown.replace(/Example Previous, Inc\./g, '');
    assert.notEqual(broken, rendered.markdown);
    fs.writeFileSync(mdFile, broken, 'utf8');
    const blankGate = spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' });
    assert.notEqual(blankGate.status, 0, 'a blank previous source still fails the weekly gate');
    void blank;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly conflict accepts parenthesised, plain, comma and em-dash sources and rejects malformed prior-close attribution (weekly-conflict)', () => {
  const series = 'Example Market Data S&P 500 daily closes';
  const buildWeekly = (priorSource, readingSource, { ambiguous = true, readingValue = 5150 } = {}) =>
    buildWeeklyArtifact({
      date: '2026-12-13',
      week: { start: '2026-12-07T00:00:00+08:00', end: '2026-12-13T23:59:59+08:00' },
      previousWeek: { start: '2026-11-30T00:00:00+08:00', end: '2026-12-06T23:59:59+08:00' },
      recordedAt: '2026-12-13T20:00:00+08:00',
      claims: [],
      deepTreatment: null,
      calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
      gaps: [],
      items: [],
      account: {
        writtenWithoutArtifacts: true,
        explanations: [{ instrument: 'S&P 500', mechanism: 'Asset prices' }],
        domainMechanisms: [],
        whatWouldChangeMyMind: 'A different week would change my mind.',
      },
      tape: {
        current: [
          {
            instrument: 'S&P 500',
            value: 5123.45,
            driver: 'Asset prices',
            series,
            dailyChanges: [30, 5],
            dailyChangeDates: ['2026-12-07', '2026-12-08'],
            normalRange: 20,
            normalRangeSource: 'Example Market Data',
            normalRangeAsOf: '2026-12-11T14:00:00+08:00',
            normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
            source: 'Example Market Data',
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
            priorClose: {
              value: 5120,
              source: priorSource,
              publicationTime: '2026-12-10T15:00:00+08:00',
              asOf: '2026-12-10T16:00:00+08:00',
              series,
            },
            conflict: {
              ambiguous,
              readings: [
                {
                  value: readingValue,
                  source: readingSource,
                  publicationTime: '2026-12-11T15:00:00+08:00',
                  asOf: '2026-12-11T16:00:00+08:00',
                },
              ],
            },
          },
        ],
        previous: [
          {
            instrument: 'S&P 500',
            value: 5090,
            source: 'Example Previous',
            publicationTime: '2026-12-04T15:00:00+08:00',
            asOf: '2026-12-04T16:00:00+08:00',
            series,
          },
        ],
      },
    });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-conflict-src-'));
  const runBoth = (markdown, html) => {
    const mdFile = path.join(dir, '2026-12-13-weekly.md');
    const htmlFile = path.join(dir, '2026-12-13-weekly.html');
    fs.writeFileSync(mdFile, markdown, 'utf8');
    fs.writeFileSync(htmlFile, html, 'utf8');
    return {
      md: spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      html: runGate([htmlFile]),
    };
  };
  try {
    for (const [label, priorSource, readingSource] of [
      ['parentheses', 'Yahoo Finance (COMEX copper HG=F)', 'Example (Inc.)'],
      ['plain', 'Example Market Data', 'Other Wire'],
      ['comma', 'Example Market Data, Inc.', 'Other Wire, Inc.'],
      ['em dash', 'Example Market Data — desk note', 'Other Wire — desk note'],
    ]) {
      const rendered = renderArtifact(buildWeekly(priorSource, readingSource));
      const gates = runBoth(rendered.markdown, rendered.html);
      assertPass(gates.md, `${label}: weekly conflict Markdown gate`);
      assertPass(gates.html, `${label}: weekly conflict HTML gate`);
    }

    // A valid non-ambiguous corroboration with em-dash sources passes both gates.
    const corroboration = renderArtifact(
      buildWeekly('Example Market Data — desk note', 'Other Wire — desk note', {
        ambiguous: false,
        readingValue: 5124,
      }),
    );
    assertPass(runBoth(corroboration.markdown, corroboration.html).md, 'corroboration with em-dash sources Markdown gate');
    assertPass(runBoth(corroboration.markdown, corroboration.html).html, 'corroboration with em-dash sources HTML gate');

    // A prior source containing a literal ') — primary ' stays intact (right-anchored boundary).
    const boundary = renderArtifact(buildWeekly('Desk ) — primary note', 'Example (Inc.)'));
    assertPass(runBoth(boundary.markdown, boundary.html).md, 'boundary prior source passes Markdown gate');
    assertPass(runBoth(boundary.markdown, boundary.html).html, 'boundary prior source passes HTML gate');
    const boundaryLines = boundary.markdown.split('\n');
    const boundaryAt = boundaryLines.findIndex((line) => /Conflict:/.test(line));
    assert.ok(boundaryAt >= 0, 'the boundary conflict line renders');
    const strippedBoundary = [...boundaryLines];
    strippedBoundary[boundaryAt] = boundaryLines[boundaryAt].replace('Desk ) — primary note', '');
    const badBoundary = runBoth(strippedBoundary.join('\n'), boundary.html);
    assert.equal(badBoundary.md.status, 1, 'a conflict line missing the boundary prior source fails');
    assert.match(badBoundary.md.stdout, /weekly-conflict/);

    // A reading source containing the boundary token ') — primary 9' stays intact.
    const readingBoundary = renderArtifact(buildWeekly('Example Market Data', 'Other ) — primary 9'));
    assertPass(
      runBoth(readingBoundary.markdown, readingBoundary.html).md,
      'conflict with ") — primary 9" reading source passes Markdown gate',
    );
    assertPass(
      runBoth(readingBoundary.markdown, readingBoundary.html).html,
      'conflict with ") — primary 9" reading source passes HTML gate',
    );
    const readingLines = readingBoundary.markdown.split('\n');
    const readingAt = readingLines.findIndex((line) => /Conflict:/.test(line));
    assert.ok(readingAt >= 0, 'the reading-boundary conflict line renders');
    const strippedReading = [...readingLines];
    strippedReading[readingAt] = readingLines[readingAt].replace('Other ) — primary 9', '');
    const badReading = runBoth(strippedReading.join('\n'), readingBoundary.html);
    assert.equal(badReading.md.status, 1, 'a conflict line missing the boundary reading source fails');
    assert.match(badReading.md.stdout, /weekly-conflict/);

    // Removing the reading or primary attribution from a valid Conflict line fails.
    const plainRendered = renderArtifact(buildWeekly('Example Market Data', 'Other Wire'));
    const plainLines = plainRendered.markdown.split('\n');
    const plainAt = plainLines.findIndex((line) => /Conflict:/.test(line));
    assert.ok(plainAt >= 0, 'the plain conflict line renders');
    const plainLine = plainLines[plainAt];
    const attributionCases = [
      ['reading attribution removed', plainLine.replace(/5150 \(Other Wire, as of [^)]*\)/, '5150')],
      ['primary attribution removed', plainLine.replace(/primary 5123\.45 \(Example Market Data, as of [^)]*\)/, 'primary 5123.45')],
    ];
    for (const [label, replacement] of attributionCases) {
      assert.notEqual(replacement, plainLine, `${label}: the line was mutated`);
      const next = [...plainLines];
      next[plainAt] = replacement;
      const mdResult = runBoth(next.join('\n'), plainRendered.html).md;
      assert.equal(mdResult.status, 1, `${label}: fails the Markdown gate`);
      assert.match(mdResult.stdout, /weekly-conflict/, `${label}: reports weekly-conflict`);
    }

    // A crafted very long conflict line is refused linearly.
    const longLine = [...readingLines];
    longLine[readingAt] = readingLines[readingAt].replace(
      'Other ) — primary 9',
      'Other ) — primary ' + 'a'.repeat(100000),
    );
    const started = Date.now();
    const longResult = runBoth(longLine.join('\n'), readingBoundary.html).md;
    const elapsed = Date.now() - started;
    assert.equal(longResult.status, 1, 'a crafted 100k conflict line is refused');
    assert.ok(elapsed < 1000, `the gate stays linear on a 100k conflict line (took ${elapsed}ms)`);

    // A valid non-ambiguous corroboration whose reading source contains the
    // boundary token ') — 7 note' stays intact.
    const corrBoundary = renderArtifact(
      buildWeekly('Example Market Data — desk note', 'Other ) — 7 note', {
        ambiguous: false,
        readingValue: 5124,
      }),
    );
    assertPass(
      runBoth(corrBoundary.markdown, corrBoundary.html).md,
      'corroboration with ") — 7 note" reading source passes Markdown gate',
    );
    assertPass(
      runBoth(corrBoundary.markdown, corrBoundary.html).html,
      'corroboration with ") — 7 note" reading source passes HTML gate',
    );

    const parens = renderArtifact(buildWeekly('Yahoo Finance (COMEX copper HG=F)', 'Example (Inc.)'));
    const lines = parens.markdown.split('\n');
    const conflictAt = lines.findIndex((line) => /Conflict:/.test(line));
    assert.ok(conflictAt >= 0, 'the conflict line renders');
    const conflictLine = lines[conflictAt];
    const priorSource = 'Yahoo Finance (COMEX copper HG=F)';
    const badLines = [
      ['missing prior source', conflictLine.replace(priorSource, '')],
      ['placeholder prior source', conflictLine.replace(priorSource, '—')],
      ['bad prior published', conflictLine.replace(/2026-12-10[T ]15:00(?::00)?(?:\+08:00)?/, 'banana')],
      ['bad prior as-of', conflictLine.replace(/2026-12-10[T ]16:00(?::00)?(?:\+08:00)?/, 'xyz')],
      ['missing prior value', conflictLine.replace(/\b5120\b/, '')],
    ];
    for (const [label, replacement] of badLines) {
      assert.notEqual(replacement, conflictLine, `${label}: the conflict line was mutated`);
      const next = [...lines];
      next[conflictAt] = replacement;
      const gates = runBoth(next.join('\n'), parens.html);
      assert.equal(gates.md.status, 1, `${label}: a malformed prior-close attribution fails the gate`);
      assert.match(gates.md.stdout, /weekly-conflict/, `${label}: the weekly-conflict rule reports`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('conflict gate tests tolerate vs/semicolon sources built through the renderer and still reject malformed attributions', () => {
  const series = 'Example Market Data S&P 500 daily closes';
  const buildWeekly = (
    { currentSource = 'Example Market Data', priorSource = 'Example Market Data', readingSources = ['Other Wire'], ambiguous = true, readingValues = [5150] } = {},
  ) =>
    buildWeeklyArtifact({
      date: '2026-12-13',
      week: { start: '2026-12-07T00:00:00+08:00', end: '2026-12-13T23:59:59+08:00' },
      previousWeek: { start: '2026-11-30T00:00:00+08:00', end: '2026-12-06T23:59:59+08:00' },
      recordedAt: '2026-12-13T20:00:00+08:00',
      claims: [],
      deepTreatment: null,
      calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
      gaps: [],
      items: [],
      account: {
        writtenWithoutArtifacts: true,
        explanations: [{ instrument: 'S&P 500', mechanism: 'Asset prices' }],
        domainMechanisms: [],
        whatWouldChangeMyMind: 'A different week would change my mind.',
      },
      tape: {
        current: [
          {
            instrument: 'S&P 500',
            value: 5123.45,
            driver: 'Asset prices',
            series,
            dailyChanges: [30, 5],
            dailyChangeDates: ['2026-12-07', '2026-12-08'],
            normalRange: 20,
            normalRangeSource: 'Example Range',
            normalRangeAsOf: '2026-12-11T14:00:00+08:00',
            normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
            source: currentSource,
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
            priorClose: {
              value: 5120,
              source: priorSource,
              publicationTime: '2026-12-10T15:00:00+08:00',
              asOf: '2026-12-10T16:00:00+08:00',
              series,
            },
            conflict: {
              ambiguous,
              readings: readingSources.map((source, position) => ({
                value: readingValues[position] ?? 5140,
                source,
                publicationTime: '2026-12-11T15:00:00+08:00',
                asOf: '2026-12-11T16:00:00+08:00',
              })),
            },
          },
        ],
        previous: [
          {
            instrument: 'S&P 500',
            value: 5090,
            source: 'Example Previous',
            publicationTime: '2026-12-04T15:00:00+08:00',
            asOf: '2026-12-04T16:00:00+08:00',
            series,
          },
        ],
      },
    });

  const dailyRendered = ({ currentSource, priorSource, readingSource }) =>
    renderArtifact({
      cadence: 'daily',
      date: '2026-12-09',
      timeZone: 'Asia/Shanghai',
      generatedAt: '2026-12-09T20:00:00+08:00',
      marketSummary: tapeSummaryRows({
        'S&P 500': {
          status: 'open',
          value: 5123.45,
          source: currentSource,
          publicationTime: '2026-12-09T15:00:00+08:00',
          asOf: '2026-12-09T15:00:00+08:00',
          series,
          priorClose: {
            value: 5120,
            source: priorSource,
            publicationTime: '2026-12-08T15:00:00+08:00',
            asOf: '2026-12-08T16:00:00+08:00',
            series,
          },
          normalRange: 20,
          normalRangeSource: 'Example Range',
          normalRangeAsOf: '2026-12-09T14:00:00+08:00',
          normalRangePublicationTime: '2026-12-09T13:00:00+08:00',
          conflict: {
            ambiguous: true,
            readings: [
              {
                value: 5150,
                source: readingSource,
                publicationTime: '2026-12-09T15:00:00+08:00',
                asOf: '2026-12-09T15:00:00+08:00',
              },
            ],
          },
        },
      }),
      clearedBarCount: 1,
      items: [],
      carry: { count: 0, items: [], deferred: 0 },
      retries: [],
      rehearsals: [],
      claimsSettled: [],
      claimInvitation: 'About one or two claims a week, chosen by the reader.',
      corrections: null,
    });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-conflict-vs-'));
  const runBoth = (prefix, markdown, html) => {
    const mdFile = path.join(dir, `${prefix}.md`);
    const htmlFile = path.join(dir, `${prefix}.html`);
    fs.writeFileSync(mdFile, markdown, 'utf8');
    fs.writeFileSync(htmlFile, html, 'utf8');
    return {
      md: spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      html: runGate([htmlFile]),
    };
  };
  try {
    // Weekly conflict/corroboration with ' vs ' and ';' sources pass both gates.
    const weeklyCases = [
      ['weekly vs conflict', { currentSource: 'Example vs Market Data', priorSource: 'Example vs Market Data', readingSources: ['Other vs Wire'] }],
      ['weekly semicolon conflict', { currentSource: 'Example; Market Data', priorSource: 'Example; Market Data', readingSources: ['Other; Wire'] }],
      ['weekly vs prior', { priorSource: 'Desk vs Note' }],
      ['weekly multi-reading', { readingSources: ['Other vs Wire', 'Third; Source'], readingValues: [5150, 5140] }],
      ['weekly vs corroboration', { currentSource: 'Example vs Market Data', priorSource: 'Desk vs Note', readingSources: ['Other vs Wire'], ambiguous: false, readingValues: [5124] }],
      ['weekly semicolon corroboration', { currentSource: 'Example; Market Data', readingSources: ['Other; Wire'], ambiguous: false, readingValues: [5124] }],
    ];
    weeklyCases.forEach(([label, options], index) => {
      const rendered = renderArtifact(buildWeekly(options));
      const gates = runBoth(`weekly-${index}`, rendered.markdown, rendered.html);
      assertPass(gates.md, `${label}: Markdown gate`);
      assertPass(gates.html, `${label}: HTML gate`);
    });

    // Daily conflict with ' vs ' and ';' sources pass both gates.
    const dailyCases = [
      ['daily vs conflict', { currentSource: 'Example vs Market Data', priorSource: 'Example vs Market Data', readingSource: 'Other vs Wire' }],
      ['daily semicolon conflict', { currentSource: 'Example; Market Data', priorSource: 'Example; Market Data', readingSource: 'Other; Wire' }],
    ];
    dailyCases.forEach(([label, options], index) => {
      const rendered = dailyRendered(options);
      const gates = runBoth(`daily-${index}`, rendered.markdown, rendered.html);
      assertPass(gates.md, `${label}: Markdown gate`);
      assertPass(gates.html, `${label}: HTML gate`);
    });

    // Malformed weekly attribution still fails weekly-conflict.
    const weeklyPlain = renderArtifact(buildWeekly());
    const wLines = weeklyPlain.markdown.split('\n');
    const wAt = wLines.findIndex((line) => /Conflict:/.test(line));
    assert.ok(wAt >= 0);
    const wLine = wLines[wAt];
    const wCases = [
      ['weekly placeholder reading source', wLine.replace('Other Wire', '—')],
      ['weekly bad reading time', wLine.replace(/as of 2026-12-11T16:00:00\+08:00/, 'as of xyz')],
      ['weekly stripped reading attribution', wLine.replace(/5150 \(Other Wire, as of [^)]*\)/, '5150')],
    ];
    for (const [label, replacement] of wCases) {
      assert.notEqual(replacement, wLine, `${label}: line mutated`);
      const next = [...wLines];
      next[wAt] = replacement;
      const out = runBoth('weekly-bad', next.join('\n'), weeklyPlain.html).md;
      assert.equal(out.status, 1, `${label}: fails the weekly gate`);
      assert.match(out.stdout, /weekly-conflict/, `${label}: weekly-conflict`);
    }

    // Malformed daily attribution still fails daily-conflict, and a 100k line is linear.
    const dailyPlain = dailyRendered({ currentSource: 'Example Market Data', priorSource: 'Example Market Data', readingSource: 'Other Wire' });
    const dLines = dailyPlain.markdown.split('\n');
    const dAt = dLines.findIndex((line) => /Conflict:/.test(line));
    assert.ok(dAt >= 0);
    const dLine = dLines[dAt];
    const dCases = [
      ['daily placeholder reading source', dLine.replace('Other Wire', '—')],
      ['daily stripped reading attribution', dLine.replace(/5150 \(Other Wire, as of [^)]*\)/, '5150')],
    ];
    for (const [label, replacement] of dCases) {
      assert.notEqual(replacement, dLine, `${label}: line mutated`);
      const next = [...dLines];
      next[dAt] = replacement;
      const out = runBoth('daily-bad', next.join('\n'), dailyPlain.html).md;
      assert.equal(out.status, 1, `${label}: fails the daily gate`);
      assert.match(out.stdout, /daily-conflict/, `${label}: daily-conflict`);
    }
    const longNext = [...dLines];
    longNext[dAt] = dLine.replace('Other Wire', 'Other Wire ' + 'a'.repeat(100000));
    const started = Date.now();
    const longOut = runBoth('daily-long', longNext.join('\n'), dailyPlain.html).md;
    const elapsed = Date.now() - started;
    assert.equal(longOut.status, 1, 'a crafted 100k conflict reading source is refused');
    assert.ok(elapsed < 1000, `the daily gate stays linear on a 100k conflict line (took ${elapsed}ms)`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('conflict gate tests reject nonnumeric/missing extra readings and malformed middle readings (conflict readings)', () => {
  const series = 'Example Market Data S&P 500 daily closes';
  const dailyFor = (readings) =>
    renderArtifact({
      cadence: 'daily',
      date: '2026-12-09',
      timeZone: 'Asia/Shanghai',
      generatedAt: '2026-12-09T20:00:00+08:00',
      marketSummary: tapeSummaryRows({
        'S&P 500': {
          status: 'open',
          value: 5123.45,
          source: 'Example Market Data',
          publicationTime: '2026-12-09T15:00:00+08:00',
          asOf: '2026-12-09T15:00:00+08:00',
          series,
          priorClose: {
            value: 5120,
            source: 'Example Market Data',
            publicationTime: '2026-12-08T15:00:00+08:00',
            asOf: '2026-12-08T16:00:00+08:00',
            series,
          },
          normalRange: 20,
          normalRangeSource: 'Example Range',
          normalRangeAsOf: '2026-12-09T14:00:00+08:00',
          normalRangePublicationTime: '2026-12-09T13:00:00+08:00',
          conflict: { ambiguous: true, readings },
        },
      }),
      clearedBarCount: 1,
      items: [],
      carry: { count: 0, items: [], deferred: 0 },
      retries: [],
      rehearsals: [],
      claimsSettled: [],
      claimInvitation: 'About one or two claims a week, chosen by the reader.',
      corrections: null,
    });
  const weeklyFor = (readings) =>
    renderArtifact(
      buildWeeklyArtifact({
        date: '2026-12-13',
        week: { start: '2026-12-07T00:00:00+08:00', end: '2026-12-13T23:59:59+08:00' },
        previousWeek: { start: '2026-11-30T00:00:00+08:00', end: '2026-12-06T23:59:59+08:00' },
        recordedAt: '2026-12-13T20:00:00+08:00',
        claims: [],
        deepTreatment: null,
        calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
        gaps: [],
        items: [],
        account: {
          writtenWithoutArtifacts: true,
          explanations: [{ instrument: 'S&P 500', mechanism: 'Asset prices' }],
          domainMechanisms: [],
          whatWouldChangeMyMind: 'A different week would change my mind.',
        },
        tape: {
          current: [
            {
              instrument: 'S&P 500',
              value: 5123.45,
              driver: 'Asset prices',
              series,
              dailyChanges: [30, 5],
              dailyChangeDates: ['2026-12-07', '2026-12-08'],
              normalRange: 20,
              normalRangeSource: 'Example Range',
              normalRangeAsOf: '2026-12-11T14:00:00+08:00',
              normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
              source: 'Example Market Data',
              publicationTime: '2026-12-11T15:00:00+08:00',
              asOf: '2026-12-11T15:00:00+08:00',
              priorClose: {
                value: 5120,
                source: 'Example Market Data',
                publicationTime: '2026-12-10T15:00:00+08:00',
                asOf: '2026-12-10T16:00:00+08:00',
                series,
              },
              conflict: { ambiguous: true, readings },
            },
          ],
          previous: [
            {
              instrument: 'S&P 500',
              value: 5090,
              source: 'Example Previous',
              publicationTime: '2026-12-04T15:00:00+08:00',
              asOf: '2026-12-04T16:00:00+08:00',
              series,
            },
          ],
        },
      }),
    );
  const reading = (value, source, at = '2026-12-11T16:00:00+08:00') => ({
    value,
    source,
    publicationTime: at,
    asOf: at,
  });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-conflict-readings-'));
  const runBoth = (prefix, markdown, html) => {
    const mdFile = path.join(dir, `${prefix}.md`);
    const htmlFile = path.join(dir, `${prefix}.html`);
    fs.writeFileSync(mdFile, markdown, 'utf8');
    fs.writeFileSync(htmlFile, html, 'utf8');
    return {
      md: spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      html: runGate([htmlFile]),
    };
  };
  try {
    const t = '2026-12-11T16:00:00+08:00';
    const dT = '2026-12-09T15:00:00+08:00';
    const dailyReadings = [
      reading(5150, 'Other Wire', dT),
      reading(5160, 'Third Source', dT),
    ];
    const weeklyReadings = [reading(5150, 'Other Wire'), reading(5160, 'Third Source')];
    const validDaily = dailyFor(dailyReadings);
    const validWeekly = weeklyFor(weeklyReadings);
    assertPass(runBoth('daily-valid', validDaily.markdown, validDaily.html).md, 'valid multi-reading daily Markdown gate');
    assertPass(runBoth('daily-valid', validDaily.markdown, validDaily.html).html, 'valid multi-reading daily HTML gate');
    assertPass(runBoth('weekly-valid', validWeekly.markdown, validWeekly.html).md, 'valid multi-reading weekly Markdown gate');
    assertPass(runBoth('weekly-valid', validWeekly.markdown, validWeekly.html).html, 'valid multi-reading weekly HTML gate');

    // Multi-reading with ' vs '/';' sources passes both gates.
    const vsDaily = dailyFor([reading(5150, 'Other vs Wire', dT), reading(5160, 'Third; Source', dT)]);
    const vsWeekly = weeklyFor([reading(5150, 'Other vs Wire'), reading(5160, 'Third; Source')]);
    assertPass(runBoth('daily-vs', vsDaily.markdown, vsDaily.html).md, 'multi-reading vs/semicolon daily Markdown gate');
    assertPass(runBoth('daily-vs', vsDaily.markdown, vsDaily.html).html, 'multi-reading vs/semicolon daily HTML gate');
    assertPass(runBoth('weekly-vs', vsWeekly.markdown, vsWeekly.html).md, 'multi-reading vs/semicolon weekly Markdown gate');
    assertPass(runBoth('weekly-vs', vsWeekly.markdown, vsWeekly.html).html, 'multi-reading vs/semicolon weekly HTML gate');

    const conflictOf = (rendered) => {
      const lines = rendered.markdown.split('\n');
      const at = lines.findIndex((line) => /Conflict:/.test(line));
      assert.ok(at >= 0, 'the conflict line renders');
      return { lines, at, line: lines[at] };
    };
    const mutate = ({ lines, at }, line, replacement) => {
      assert.notEqual(replacement, line, 'the conflict line was mutated');
      const next = [...lines];
      next[at] = replacement;
      return next.join('\n');
    };

    // Weekly: extra reading nonnumeric / missing value, and malformed middle reading.
    const wBase = conflictOf(validWeekly);
    const wCases = [
      ['weekly extra reading nonnumeric', wBase.line.replace(/; marked ambiguous/, ` vs abc (Other Wire, as of ${t}); marked ambiguous`)],
      ['weekly extra reading missing value', wBase.line.replace(/; marked ambiguous/, ` vs (Other Wire, as of ${t}); marked ambiguous`)],
    ];
    const wMulti = conflictOf(weeklyFor([reading(5150, 'Other Wire'), reading(5170, 'Third Source')]));
    wCases.push([
      'weekly malformed middle reading',
      wMulti.line.replace(/ vs 5170 \(Third Source, as of/, ` vs 5160 vs 5170 (Third Source, as of`),
    ]);
    for (const [label, replacement] of wCases) {
      const source = label.startsWith('weekly malformed middle') ? wMulti : wBase;
      const out = runBoth('weekly-bad', mutate(source, source.line, replacement), validWeekly.html).md;
      assert.equal(out.status, 1, `${label}: fails the weekly gate`);
      assert.match(out.stdout, /weekly-conflict/, `${label}: weekly-conflict`);
    }

    // Daily: extra reading nonnumeric / missing value, and three malformed middle readings.
    const dBase = conflictOf(validDaily);
    const dMulti = conflictOf(dailyFor([reading(5150, 'Other Wire', dT), reading(5160, 'Third', dT)]));
    const dCases = [
      ['daily extra reading nonnumeric', dBase.line.replace(/; marked ambiguous/, ` vs abc (Other Wire, as of ${dT}); marked ambiguous`)],
      ['daily extra reading missing value', dBase.line.replace(/; marked ambiguous/, ` vs (Other Wire, as of ${dT}); marked ambiguous`)],
      ['daily middle missing attribution', dMulti.line.replace(/ vs 5160 \(Third, as of/, ` vs 5140 vs 5160 (Third, as of`)],
      ['daily middle placeholder source', dMulti.line.replace(/ vs 5160 \(Third, as of/, ` vs 5140 (—, as of ${dT}) vs 5160 (Third, as of`)],
      ['daily middle nonnumeric value', dMulti.line.replace(/ vs 5160 \(Third, as of/, ` vs abc (Other2, as of ${dT}) vs 5160 (Third, as of`)],
    ];
    for (const [label, replacement] of dCases) {
      const source = label.startsWith('daily extra') ? dBase : dMulti;
      const out = runBoth('daily-bad', mutate(source, source.line, replacement), validDaily.html).md;
      assert.equal(out.status, 1, `${label}: fails the daily gate`);
      assert.match(out.stdout, /daily-conflict/, `${label}: daily-conflict`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('weekly Corroboration validates its reading and placeholder sources are refused by builder and gate (ADV5-1, ADV5-2)', () => {
  const series = 'Example Market Data S&P 500 daily closes';
  const build = (overrides = {}) => {
    const reading = {
      value: overrides.readingValue ?? 5124,
      source: overrides.readingSource ?? 'Other Wire',
      publicationTime: '2026-12-11T15:00:00+08:00',
      asOf: '2026-12-11T16:00:00+08:00',
      ...(overrides.readingOverrides ?? {}),
    };
    return buildWeeklyArtifact({
      date: '2026-12-13',
      week: { start: '2026-12-07T00:00:00+08:00', end: '2026-12-13T23:59:59+08:00' },
      previousWeek: { start: '2026-11-30T00:00:00+08:00', end: '2026-11-30T00:00:00+08:00'.replace('2026-11-30', '2026-12-06') },
      recordedAt: '2026-12-13T20:00:00+08:00',
      claims: [],
      deepTreatment: null,
      calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
      gaps: [],
      items: [],
      account: {
        writtenWithoutArtifacts: true,
        explanations: [{ instrument: 'S&P 500', mechanism: 'Asset prices' }],
        domainMechanisms: [],
        whatWouldChangeMyMind: 'A different week would change my mind.',
      },
      tape: {
        current: [
          {
            instrument: 'S&P 500',
            value: 5123.45,
            driver: 'Asset prices',
            series,
            dailyChanges: [30, 5],
            dailyChangeDates: ['2026-12-07', '2026-12-08'],
            normalRange: 20,
            normalRangeSource: overrides.barSource ?? 'Example Range',
            normalRangeAsOf: '2026-12-11T14:00:00+08:00',
            normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
            source: overrides.currentSource ?? 'Example Market Data',
            publicationTime: '2026-12-11T15:00:00+08:00',
            asOf: '2026-12-11T15:00:00+08:00',
            priorClose: {
              value: 5120,
              source: overrides.priorSource ?? 'Example Market Data',
              publicationTime: '2026-12-10T15:00:00+08:00',
              asOf: '2026-12-10T16:00:00+08:00',
              series,
            },
            conflict: { ambiguous: overrides.ambiguous ?? false, readings: [reading] },
          },
        ],
        previous: [
          {
            instrument: 'S&P 500',
            value: 5090,
            source: overrides.previousSource ?? 'Example Previous',
            publicationTime: '2026-12-04T15:00:00+08:00',
            asOf: '2026-12-04T16:00:00+08:00',
            series,
          },
        ],
      },
    });
  };

  const rendered = renderArtifact(build());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-weekly-corr-'));
  const runBoth = (prefix, markdown, html) => {
    const mdFile = path.join(dir, `${prefix}.md`);
    const htmlFile = path.join(dir, `${prefix}.html`);
    fs.writeFileSync(mdFile, markdown, 'utf8');
    fs.writeFileSync(htmlFile, html, 'utf8');
    return {
      md: spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      html: runGate([htmlFile]),
    };
  };
  try {
    assertPass(runBoth('corr-valid', rendered.markdown, rendered.html).md, 'valid weekly corroboration Markdown gate');
    assertPass(runBoth('corr-valid', rendered.markdown, rendered.html).html, 'valid weekly corroboration HTML gate');

    const lines = rendered.markdown.split('\n');
    const at = lines.findIndex((line) => /Corroboration:/.test(line));
    assert.ok(at >= 0, 'the weekly Corroboration line renders');
    const line = lines[at];
    const badCases = [
      ['extra nonnumeric reading', line.replace(/; the other reading does not change qualification\./, ` vs abc (Bad, as of 2026-12-11T16:00:00+08:00); the other reading does not change qualification.`)],
      ['extra missing-value reading', line.replace(/; the other reading does not change qualification\./, ` vs (Bad, as of 2026-12-11T16:00:00+08:00); the other reading does not change qualification.`)],
      ['placeholder reading source', line.replace('Other Wire', '—')],
      ['nonnumeric reading value', line.replace('5124', 'abc')],
      ['bad reading as-of', line.replace('2026-12-11T16:00:00+08:00', 'banana')],
    ];
    for (const [label, replacement] of badCases) {
      assert.notEqual(replacement, line, `${label}: line mutated`);
      const next = [...lines];
      next[at] = replacement;
      const out = runBoth('corr-bad', next.join('\n'), rendered.html).md;
      assert.equal(out.status, 1, `${label}: fails the weekly gate`);
      assert.match(out.stdout, /weekly-conflict/, `${label}: weekly-conflict`);
    }

    // Builder refuses placeholder sources naming the instrument.
    for (const placeholder of ['—', 'N/A', 'none', 'unknown', 'TBD', 'no source']) {
      for (const [label, overrides] of [
        ['current source', { currentSource: placeholder }],
        ['bar source', { barSource: placeholder }],
        ['previous source', { previousSource: placeholder }],
        ['prior source', { priorSource: placeholder }],
        ['reading source', { readingSource: placeholder }],
      ]) {
        assert.throws(
          () => build({ ...overrides, ambiguous: true, readingValue: 5150 }),
          (error) => {
            assert.ok(error instanceof TypeError, `${label} ${placeholder}: throws TypeError`);
            assert.match(String(error.message), /S&P 500/, `${label}: names the instrument`);
            assert.ok(String(error.message).length <= 300, `${label}: message bounded`);
            return true;
          },
        );
      }
    }

    // Gate rejects a weekly current Source placeholder.
    const headers = lines[lines.findIndex((l) => /^\| Instrument \| Previous \| Current \|/.test(l))].split('|').slice(1, -1).map((c) => c.trim());
    const rowAt = lines.findIndex((l, i) => i > 0 && l.startsWith('| S&P 500 |'));
    const sourceAt = headers.findIndex((h) => /^source$/i.test(h));
    assert.ok(sourceAt >= 0, 'the weekly Source column exists');
    const cells = lines[rowAt].split('|').slice(1, -1).map((c) => c.trim());
    cells[sourceAt] = 'N/A';
    const next = [...lines];
    next[rowAt] = `| ${cells.join(' | ')} |`;
    const placeholderGate = runBoth('corr-src', next.join('\n'), rendered.html).md;
    assert.equal(placeholderGate.status, 1, 'a weekly current Source placeholder fails the gate');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a rendered daily artifact with an NA Corp outlet passes both gates (NA sources)', () => {
  const artifact = {
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE}T09:00:00+08:00`,
    marketSummary: tapeSummaryRows({
      'S&P 500': { status: 'open', value: 5123.45 },
      copper: { status: 'unavailable' },
    }),
    clearedBarCount: 1,
    items: [
      {
        id: 'item-na',
        headline: 'An item sourced from NA Corp',
        domain: 'global_markets',
        mark: 'new',
        publicationTime: `${DATE}T06:00:00Z`,
        asOf: `${DATE}T06:30:00Z`,
        primary: { outlet: 'NA Corp', url: 'https://ok.example/1' },
        corroboration: [],
        figures: [],
        context: {
          label: 'S&P 500',
          level: 150,
          range: { window: '60-day', low: 100, high: 300 },
          source: 'Example Market Data',
          publicationTime: `${DATE}T15:00:00+08:00`,
          asOf: `${DATE}T15:00:00+08:00`,
        },
      },
    ],
    carry: { count: 0, items: [], deferred: 0 },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
  };
  const rendered = renderArtifact(artifact);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-na-outlet-'));
  try {
    const mdFile = path.join(dir, `${DATE}-daily.md`);
    const htmlFile = path.join(dir, `${DATE}-daily.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      'NA Corp daily Markdown gate',
    );
    assertPass(runGate([htmlFile]), 'NA Corp daily HTML gate');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('item outlets with phrase tokens or NA+digit/dash forms are refused by the renderer, while NA-prefixed names pass both gates (phrase sources)', () => {
  const daily = (outlet) => ({
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE}T09:00:00+08:00`,
    marketSummary: tapeSummaryRows({
      'S&P 500': { status: 'open', value: 5123.45 },
      copper: { status: 'unavailable' },
    }),
    clearedBarCount: 1,
    items: [
      {
        id: 'item-phrase',
        headline: 'An item with a phrase outlet',
        domain: 'global_markets',
        mark: 'new',
        publicationTime: `${DATE}T06:00:00Z`,
        asOf: `${DATE}T06:30:00Z`,
        primary: { outlet, url: 'https://ok.example/1' },
        corroboration: [],
        figures: [],
        context: {
          label: 'S&P 500',
          level: 150,
          range: { window: '60-day', low: 100, high: 300 },
          source: 'Example Market Data',
          publicationTime: `${DATE}T15:00:00+08:00`,
          asOf: `${DATE}T15:00:00+08:00`,
        },
      },
    ],
    carry: { count: 0, items: [], deferred: 0 },
    retries: [],
    rehearsals: [],
    claimsSettled: [],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-phrase-outlet-'));
  try {
    for (const bad of ['Wire not recorded', 'Example not recorded', 'NA - 2', 'NA — 2', 'NA—2']) {
      assert.throws(
        () => renderArtifact(daily(bad)),
        (error) => {
          assert.ok(error instanceof TypeError, `outlet ${JSON.stringify(bad)}: renderer throws`);
          assert.match(String(error.message), /An item with a phrase outlet/);
          assert.ok(String(error.message).length <= 300);
          return true;
        },
      );
    }
    for (const good of ['NA École', 'NA & Co', 'NA Corp2']) {
      const rendered = renderArtifact(daily(good));
      const mdFile = path.join(dir, `${DATE}-daily.md`);
      const htmlFile = path.join(dir, `${DATE}-daily.html`);
      fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
      fs.writeFileSync(htmlFile, rendered.html, 'utf8');
      assertPass(
        spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
        `outlet ${JSON.stringify(good)}: Markdown gate`,
      );
      assertPass(runGate([htmlFile]), `outlet ${JSON.stringify(good)}: HTML gate`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rendered daily conflict readings 1e-7 and 1e+21 pass both gates (conflict numeric forms)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-conflict-num-'));
  try {
    for (const value of [1e-7, 1e21]) {
      const artifact = {
        ...dailyArtifact(),
        marketSummary: tapeSummaryRows({
          'S&P 500': {
            status: 'open',
            value: 5123.45,
            priorClose: { ...TAPE_PRIOR_CLOSE, value },
            conflict: {
              ambiguous: true,
              readings: [
                {
                  value,
                  source: 'Other Wire',
                  publicationTime: `${DATE}T14:00:00+08:00`,
                  asOf: `${DATE}T15:00:00+08:00`,
                },
              ],
            },
          },
          copper: { status: 'unavailable' },
        }),
      };
      const rendered = renderArtifact(artifact);
      const mdFile = path.join(dir, `${DATE}-conflict-${value}.md`);
      const htmlFile = path.join(dir, `${DATE}-conflict-${value}.html`);
      fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
      fs.writeFileSync(htmlFile, rendered.html, 'utf8');
      assertPass(
        spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
        `rendered conflict reading ${value}: Markdown gate`,
      );
      assertPass(runGate([htmlFile]), `rendered conflict reading ${value}: HTML gate`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('long header values render bounded header lines in Markdown and HTML while ordinary headers stay unchanged (M4)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(5000 - canary.length)}`;
  const weekly = buildWeeklyArtifact({
    date: DATE,
    week: { start: '2026-12-04T00:00:00+08:00', end: '2026-12-10T23:59:00+08:00' },
    previousWeek: { start: '2026-11-27T00:00:00+08:00', end: '2026-12-03T23:59:00+08:00' },
    recordedAt: `${DATE}T09:00:00+08:00`,
    claims: [],
    deepTreatment: null,
    calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
    gaps: [],
    items: [],
    tape: { current: [], previous: [] },
    account: {
      writtenWithoutArtifacts: true,
      explanations: [],
      domainMechanisms: [],
      whatWouldChangeMyMind: 'A week that contradicts this account would change my mind.',
    },
  });
  const monthly = buildMonthlyArtifact({
    date: DATE,
    month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    proxy: { indices: proposeProxySet().indices },
    recordedAt: `${DATE}T09:00:00+08:00`,
    modelRevision: {
      text: 'I now think the policy rate stays higher for longer than I assumed last month.',
      asOf: '2026-12-09T09:00:00+08:00',
      recordedAt: '2026-12-09T09:05:00+08:00',
    },
  });
  const quarterly = buildQuarterlyArtifact({
    quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
  });
  const yearly = buildYearlyArtifact({
    date: DATE,
    year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    recordedAt: `${DATE}T09:00:00+08:00`,
    letter: {
      text: 'Dear self, this year taught me to write the channel before the conclusion.',
      nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
    },
  });
  const artifacts = {
    daily: dailyArtifact(),
    weekly: { ...weekly, cadence: 'weekly' },
    monthly: { ...monthly, cadence: 'monthly' },
    quarterly: { ...quarterly, cadence: 'quarterly' },
    yearly: { ...yearly, cadence: 'yearly' },
  };
  for (const [cadence, artifact] of Object.entries(artifacts)) {
    const hostile = { ...artifact, date: long, timeZone: long, generatedAt: long, correctionDue: long };
    const rendered = renderArtifact(hostile);
    for (const [part, text] of [['Markdown', rendered.markdown], ['HTML', rendered.html]]) {
      assert.ok(!text.includes(canary), `${cadence} ${part}: canary absent`);
      assert.ok(!/A{64}/.test(text), `${cadence} ${part}: no 64-char payload run`);
    }
    const headerLines = rendered.markdown
      .split('\n')
      .filter((line) => /^# Market Desk|^-\s*(Date|Time zone|Generated|Correction due):/.test(line));
    assert.ok(headerLines.length >= 2, `${cadence}: header lines exist`);
    for (const line of headerLines) {
      assert.ok(line.length <= 300, `${cadence}: header line bounded (${line.length}): ${line.slice(0, 80)}`);
    }
  }
  const normal = renderArtifact(dailyArtifact());
  assert.ok(normal.markdown.startsWith(`# Market Desk — Daily — ${DATE}`), 'ordinary daily title unchanged');
  assert.ok(normal.markdown.includes(`- Date: ${DATE}`), 'ordinary Date line unchanged');
  assert.ok(normal.markdown.includes('- Time zone: Asia/Shanghai'), 'ordinary Time zone line unchanged');
});

test('a long unknown status class produces bounded HTML gate output (observation)', (t) => {
  const base = renderedHtmlByCadence().daily;
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(5000 - canary.length)}`;
  const html = base.replace(/class="status status-ok"/, `class="status status-${long}"`);
  assert.notEqual(html, base, 'the status class was mutated');
  const file = writeHtml(t, 'long-status.html', html);
  const result = runGate([file]);
  assert.equal(result.status, 1, 'the long unknown status class fails the gate');
  const output = `${result.stdout}${result.stderr}`;
  assert.ok(!output.includes(canary), 'canary absent from gate output');
  assert.ok(!/A{64}/.test(output), 'no 64-char payload run in gate output');
  assert.ok(output.length <= 500, `gate output bounded (${output.length})`);
});

test('hostile header objects in daily/weekly/monthly/quarterly/yearly render safely with bounded errors or placeholders (ADV20-2)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  const hostile = {
    toString() {
      throw new Error(long);
    },
    toJSON() {
      throw new Error(long);
    },
  };
  const weekly = buildWeeklyArtifact({
    date: DATE,
    week: { start: '2026-12-04T00:00:00+08:00', end: '2026-12-10T23:59:00+08:00' },
    previousWeek: { start: '2026-11-27T00:00:00+08:00', end: '2026-12-03T23:59:00+08:00' },
    recordedAt: `${DATE}T09:00:00+08:00`,
    claims: [],
    deepTreatment: null,
    calendar: { retrieved: false, statement: 'The calendar could not be retrieved.' },
    gaps: [],
    items: [],
    tape: { current: [], previous: [] },
    account: {
      writtenWithoutArtifacts: true,
      explanations: [],
      domainMechanisms: [],
      whatWouldChangeMyMind: 'A week that contradicts this account would change my mind.',
    },
  });
  const monthly = buildMonthlyArtifact({
    date: DATE,
    month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    proxy: { indices: proposeProxySet().indices },
    recordedAt: `${DATE}T09:00:00+08:00`,
    modelRevision: {
      text: 'I now think the policy rate stays higher for longer than I assumed last month.',
      asOf: '2026-12-09T09:00:00+08:00',
      recordedAt: '2026-12-09T09:05:00+08:00',
    },
  });
  const quarterly = buildQuarterlyArtifact({
    quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
  });
  const yearly = buildYearlyArtifact({
    date: DATE,
    year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
    recordedAt: `${DATE}T09:00:00+08:00`,
    letter: {
      text: 'Dear self, this year taught me to write the channel before the conclusion.',
      nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
    },
  });
  const artifacts = {
    daily: dailyArtifact(),
    weekly: { ...weekly, cadence: 'weekly' },
    monthly: { ...monthly, cadence: 'monthly' },
    quarterly: { ...quarterly, cadence: 'quarterly' },
    yearly: { ...yearly, cadence: 'yearly' },
  };
  for (const [cadence, artifact] of Object.entries(artifacts)) {
    const withHostile = { ...artifact, date: hostile, timeZone: hostile, generatedAt: hostile, correctionDue: hostile };
    let rendered = null;
    let failure = null;
    try {
      rendered = renderArtifact(withHostile);
    } catch (error) {
      failure = error;
    }
    if (failure !== null) {
      const message = String(failure.message);
      assert.ok(message.length <= 300, `${cadence}: error bounded (${message.length})`);
      assert.ok(!message.includes(canary), `${cadence}: canary absent from error`);
      assert.ok(!/A{64}/.test(message), `${cadence}: no long payload run in error`);
      assert.ok(message.includes('[unprintable]'), `${cadence}: safe placeholder in error (${message})`);
    } else {
      for (const part of [rendered.markdown, rendered.html]) {
        assert.ok(!part.includes(canary), `${cadence}: canary absent from artifact`);
        assert.ok(!/A{64}/.test(part), `${cadence}: no long payload run in artifact`);
        assert.ok(part.includes('[unprintable]'), `${cadence}: safe placeholder in artifact`);
      }
    }
  }
});

test('quarterly and trend expectations fall back from recorded to recordedAt and render through the gate (ADV25-1)', () => {
  const recorded = '2026-11-10T09:00:00+08:00';
  const recordedAt = '2026-11-11T09:00:00+08:00';
  const asOf = '2026-11-15T09:00:00+08:00';
  const quarter = {
    start: '2026-10-01T00:00:00+08:00',
    end: '2026-12-31T23:59:59+08:00',
  };

  // recorded-only input: the quarterly entry recordedAt equals the recorded instant and renders the full line.
  const recordedOnly = buildQuarterlyArtifact({
    quarter,
    expectations: [
      { holder: 'informed', basis: 'consensus', asOf, recorded, expected: '3.0 per cent', outcome: '3.1 per cent' },
    ],
  });
  const entry = recordedOnly.sections['Expectation comparison'].entries[0];
  assert.equal(entry.recordedAt, recorded, 'recorded-only quarterly expectation maps recordedAt to recorded');
  const rendered = renderArtifact({
    ...recordedOnly,
    cadence: 'quarterly',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE}T09:00:00+08:00`,
  });
  assert.doesNotMatch(rendered.markdown, /Not compared/, 'the expectation line is compared, not skipped');
  assert.match(rendered.markdown, /Informed expectation — holder: informed/, 'the full expectation line renders');

  // recordedAt-only control unchanged.
  const recordedAtOnly = buildQuarterlyArtifact({
    quarter,
    expectations: [
      { holder: 'informed', basis: 'consensus', asOf, recordedAt, expected: '3.0 per cent', outcome: '3.1 per cent' },
    ],
  });
  assert.equal(recordedAtOnly.sections['Expectation comparison'].entries[0].recordedAt, recordedAt, 'recordedAt-only control unchanged');

  // Both fields: recordedAt is used.
  const both = buildQuarterlyArtifact({
    quarter,
    expectations: [
      { holder: 'informed', basis: 'consensus', asOf, recorded, recordedAt, expected: '3.0 per cent', outcome: '3.1 per cent' },
    ],
  });
  assert.equal(both.sections['Expectation comparison'].entries[0].recordedAt, recordedAt, 'recordedAt wins when both are present');

  // Trend expectationEntries recorded-only maps to recordedAt ISO.
  const domain = DOMAINS.find((candidate) => candidate.market === true) ?? DOMAINS[0];
  const trend = buildTrendView({
    month: '2026-12',
    domains: [domain],
    expectations: [
      { domain: domain.label, holder: 'informed', basis: 'consensus', asOf, recorded, expectation: '3.1 per cent' },
    ],
  });
  const trendEntry = trend.views
    .flatMap((view) => view.expectations.entries)
    .find((candidate) => candidate.holder === 'informed');
  assert.ok(trendEntry, 'the trend expectation entry exists');
  assert.equal(trendEntry.recordedAt, recorded, 'recorded-only trend expectation maps recordedAt to recorded ISO');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-quarterly-recorded-'));
  try {
    const mdFile = path.join(dir, '2026-12-11-quarterly.md');
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      'recorded-only quarterly expectation passes the gate',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('trend and monthly expectations accept expected or expectation and render the value through the gate (ADV25-1b)', () => {
  const asOf = '2026-11-15T09:00:00+08:00';
  const recorded = '2026-11-10T09:00:00+08:00';
  const domain = DOMAINS.find((candidate) => candidate.market === true) ?? DOMAINS[0];
  const entryFor = (fields) =>
    buildTrendView({
      month: '2026-12',
      domains: [domain],
      expectations: [
        { domain: domain.label, holder: 'informed', basis: 'consensus', asOf, recorded, ...fields },
      ],
    }).views
      .flatMap((view) => view.expectations.entries)
      .find((candidate) => candidate.holder === 'informed');

  const expectedOnly = entryFor({ expected: '3.1 per cent' });
  assert.equal(expectedOnly.expectation, '3.1 per cent', 'expected-only carries the value');
  const expectationOnly = entryFor({ expectation: '3.1 per cent' });
  assert.equal(expectationOnly.expectation, '3.1 per cent', 'expectation-only carries the value');
  const both = entryFor({ expected: '3.2 per cent', expectation: '3.1 per cent' });
  assert.equal(both.expectation, '3.2 per cent', 'expected wins when both are present');
  const neither = entryFor({});
  assert.equal(neither.expectation, null, 'neither expected nor expectation yields null');

  const monthly = (fields) =>
    buildMonthlyArtifact({
      date: DATE,
      month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      proxy: { indices: proposeProxySet().indices },
      recordedAt: `${DATE}T09:00:00+08:00`,
      trend: {
        month: '2026-12',
        domains: [domain],
        expectations: [
          { domain: domain.label, holder: 'informed', basis: 'consensus', asOf, recorded, ...fields },
        ],
      },
      modelRevision: {
        text: 'I now think the policy rate stays higher for longer than I assumed last month.',
        asOf: `${DATE}T09:00:00+08:00`,
        recordedAt: `${DATE}T09:05:00+08:00`,
      },
    });
  const renderMonthly = (artifact) =>
    renderArtifact({
      ...artifact,
      cadence: 'monthly',
      date: DATE,
      timeZone: 'Asia/Shanghai',
      generatedAt: `${DATE}T09:00:00+08:00`,
    });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-trend-expected-'));
  try {
    for (const [label, fields, present, absent] of [
      ['expected-only', { expected: '3.1 per cent' }, /3\.1 per cent/, /3\.2 per cent/],
      ['expectation-only', { expectation: '3.1 per cent' }, /3\.1 per cent/, /3\.2 per cent/],
      ['both', { expected: '3.2 per cent', expectation: '3.1 per cent' }, /3\.2 per cent/, /3\.1 per cent/],
    ]) {
      const rendered = renderMonthly(monthly(fields));
      assert.match(rendered.markdown, present, `${label}: renders the expectation value`);
      assert.doesNotMatch(rendered.markdown, absent, `${label}: does not render the losing value`);
      const mdFile = path.join(dir, `${label}.md`);
      fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
      assertPass(
        spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
        `${label}: monthly passes the gate`,
      );
    }
    const renderedNeither = renderMonthly(monthly({}));
    assert.doesNotMatch(renderedNeither.markdown, /3\.1 per cent|3\.2 per cent/, 'neither: no expectation value is rendered');
    const mdFile = path.join(dir, 'neither.md');
    fs.writeFileSync(mdFile, renderedNeither.markdown, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      'neither: monthly passes the gate',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quarterly expectations accept expectation-only input and prefer expected when both are present (ADV25-1b)', () => {
  const asOf = '2026-11-15T09:00:00+08:00';
  const recorded = '2026-11-10T09:00:00+08:00';
  const quarter = {
    start: '2026-10-01T00:00:00+08:00',
    end: '2026-12-31T23:59:59+08:00',
  };
  const build = (fields) =>
    buildQuarterlyArtifact({
      quarter,
      expectations: [
        { holder: 'informed', basis: 'consensus', asOf, recorded, outcome: '3.1 per cent', ...fields },
      ],
    });
  const expectationOnly = build({ expectation: '3.1 per cent' });
  assert.equal(
    expectationOnly.sections['Expectation comparison'].entries[0].expected,
    '3.1 per cent',
    'expectation-only maps expected',
  );
  const expectedOnly = build({ expected: '3.0 per cent' });
  assert.equal(
    expectedOnly.sections['Expectation comparison'].entries[0].expected,
    '3.0 per cent',
    'expected-only control unchanged',
  );
  const both = build({ expected: '3.2 per cent', expectation: '3.1 per cent' });
  assert.equal(
    both.sections['Expectation comparison'].entries[0].expected,
    '3.2 per cent',
    'expected wins when both are present',
  );

  const rendered = renderArtifact({
    ...expectationOnly,
    cadence: 'quarterly',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: `${DATE}T09:00:00+08:00`,
  });
  assert.match(rendered.markdown, /Informed expectation — holder: informed/, 'full expectation line renders');
  assert.match(rendered.markdown, /expected: 3\.1 per cent/, 'expectation-only expected value renders');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-quarterly-expectation-'));
  try {
    const mdFile = path.join(dir, '2026-12-11-quarterly.md');
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      'expectation-only quarterly passes the gate',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yearly system expectations accept expectation-only input and render through both gates (ADV25-1c)', () => {
  const asOf = '2026-01-05T09:00:00+08:00';
  const recorded = '2026-01-02T09:00:00+08:00';
  const build = (fields) =>
    buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: {
        systemExpectations: [
          {
            id: 'sys-1',
            proposition: 'US CPI stays above 3 per cent through the third quarter.',
            basis: 'Recorded monthly CPI observations and the scheduled release calendar.',
            asOf,
            recorded,
            outcome: 'above 3 per cent',
            ...fields,
          },
        ],
        readerClaims: [],
      },
    });
  const expectationOnly = build({ expectation: 'above 3 per cent' });
  const entry = expectationOnly.sections['Annual calibration review'].systemExpectations.entries[0];
  assert.equal(entry.expected, 'above 3 per cent', 'expectation-only yearly input maps expected');
  assert.equal(entry.matched, true, 'matched is computed from the mapped expected value');
  const expectedOnly = build({ expected: 'above 3 per cent' });
  assert.equal(
    expectedOnly.sections['Annual calibration review'].systemExpectations.entries[0].expected,
    'above 3 per cent',
    'expected-only control unchanged',
  );
  const both = build({ expected: 'below 2 per cent', expectation: 'above 3 per cent' });
  assert.equal(
    both.sections['Annual calibration review'].systemExpectations.entries[0].expected,
    'below 2 per cent',
    'expected wins when both are present',
  );

  const rendered = renderArtifact(expectationOnly);
  assert.match(rendered.markdown, /System expectation — holder: the system/, 'full system expectation line renders');
  assert.match(rendered.markdown, /expected: above 3 per cent/, 'the expected value renders in Markdown');
  assert.match(rendered.html, /above 3 per cent/, 'the expected value renders in HTML');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-yearly-expectation-'));
  try {
    const mdFile = path.join(dir, `${DATE}-yearly.md`);
    const htmlFile = path.join(dir, `${DATE}-yearly.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      'yearly expectation-only Markdown gate',
    );
    assertPass(runGate([htmlFile]), 'yearly expectation-only HTML gate');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yearly reader claims accept expectation aliases and string outcomes and render through both gates (ADV25-1d)', () => {
  const asOf = '2026-01-05T09:00:00+08:00';
  const recorded = '2026-01-02T09:00:00+08:00';
  const buildClaim = (fields) =>
    buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: {
        systemExpectations: [],
        readerClaims: [
          {
            id: 'claim-1',
            proposition: 'US CPI stays above 3 per cent.',
            confidence: 0.7,
            basis: 'Recorded monthly CPI observations.',
            asOf,
            recorded,
            ...fields,
          },
        ],
      },
    });
  const entryFor = (fields) => {
    const artifact = buildClaim(fields);
    return {
      artifact,
      entry: artifact.sections['Annual calibration review'].readerClaims.entries[0],
    };
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-yearly-reader-'));
  const gateYearly = (artifact, label) => {
    const rendered = renderArtifact(artifact);
    const mdFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: HTML gate`);
    return rendered;
  };
  try {
    // 1. proposition + boolean outcome true, no expected alias.
    const plain = entryFor({ outcome: true });
    assert.equal(plain.entry.compared, true, 'plain claim compared');
    assert.equal(plain.entry.matched, true, 'plain claim matched');
    assert.equal(plain.entry.scored, true, 'plain claim scored');
    gateYearly(plain.artifact, 'plain boolean true');

    // 2. expectation 'paid' + proposition + boolean outcome true -> matched true, scored true, renders proposition.
    const withExpectation = entryFor({ expectation: 'paid', proposition: 'US CPI stays above 3 per cent.', outcome: true });
    assert.equal(withExpectation.entry.matched, true, 'expectation alias keeps boolean matched semantics');
    assert.equal(withExpectation.entry.scored, true, 'expectation alias scored');
    const renderedProposition = gateYearly(withExpectation.artifact, 'proposition+expectation');
    assert.match(renderedProposition.markdown, /US CPI stays above 3 per cent\./, 'renders the proposition');

    // 3. expectation 'paid' with no proposition + outcome true -> renders expected value, not an empty expected field.
    const noProposition = entryFor({ proposition: undefined, expectation: 'paid', outcome: true });
    const renderedPaid = gateYearly(noProposition.artifact, 'expectation only');
    assert.match(renderedPaid.markdown, /paid/, 'renders the expected value');
    assert.doesNotMatch(renderedPaid.markdown, /expected:\s*;/, 'no empty expected field');

    // 4. expectation only, outcome omitted -> false/false/false.
    const noOutcome = entryFor({ expectation: 'paid', outcome: undefined });
    assert.equal(noOutcome.entry.compared, false, 'no outcome compared false');
    assert.equal(noOutcome.entry.matched, false, 'no outcome matched false');
    assert.equal(noOutcome.entry.scored, false, 'no outcome scored false');

    // 5. expected string + matching string outcome -> matched true, scored true.
    const stringMatch = entryFor({ expected: 'paid', outcome: 'paid' });
    assert.equal(stringMatch.entry.matched, true, 'string outcome match');
    assert.equal(stringMatch.entry.scored, true, 'string outcome scored');

    // 6. expected string + non-matching string outcome -> matched false, scored true.
    const stringMismatch = entryFor({ expected: 'paid', outcome: 'open' });
    assert.equal(stringMismatch.entry.matched, false, 'string outcome mismatch');
    assert.equal(stringMismatch.entry.scored, true, 'string outcome mismatch scored');

    // 7. no expected alias, proposition + outcome false -> matched false, scored true.
    const booleanFalse = entryFor({ outcome: false });
    assert.equal(booleanFalse.entry.matched, false, 'boolean false matched false');
    assert.equal(booleanFalse.entry.scored, true, 'boolean false scored true');

    // 8. no expected alias, no outcome -> false/false/false.
    const neither = entryFor({ outcome: undefined });
    assert.equal(neither.entry.compared, false, 'no expected/no outcome compared false');
    assert.equal(neither.entry.matched, false, 'no expected/no outcome matched false');
    assert.equal(neither.entry.scored, false, 'no expected/no outcome scored false');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yearly reader claims render string outcomes, not-compared lines and boolean controls through both gates (ADV26-1)', () => {
  const asOf = '2026-01-05T09:00:00+08:00';
  const recorded = '2026-01-02T09:00:00+08:00';
  const buildClaim = (fields) =>
    buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: {
        systemExpectations: [],
        readerClaims: [
          {
            id: 'claim-1',
            proposition: 'US CPI stays above 3 per cent.',
            confidence: 0.7,
            basis: 'Recorded monthly CPI observations.',
            asOf,
            recorded,
            ...fields,
          },
        ],
      },
    });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-yearly-outcome-'));
  const gateYearly = (artifact, label) => {
    const rendered = renderArtifact(artifact);
    const mdFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: HTML gate`);
    return rendered;
  };
  const entryFor = (fields) => {
    const artifact = buildClaim(fields);
    return {
      artifact,
      entry: artifact.sections['Annual calibration review'].readerClaims.entries[0],
      section: artifact.sections['Annual calibration review'],
    };
  };
  try {
    const paid = entryFor({ expected: 'paid', outcome: 'paid' });
    assert.equal(paid.entry.compared, true, 'paid outcome compared');
    assert.equal(paid.entry.matched, true, 'paid outcome matched');
    assert.equal(paid.entry.scored, true, 'paid outcome scored');
    const paidRendered = gateYearly(paid.artifact, 'string paid');
    assert.match(paidRendered.markdown, /outcome: paid; matched: yes; scored: yes/, 'paid outcome line renders');
    assert.match(paidRendered.html, /outcome: paid/);
    assert.match(paidRendered.html, /matched: yes/);
    assert.match(paidRendered.html, /scored: yes/);

    const notPaid = entryFor({ expected: 'paid', outcome: 'not paid' });
    assert.equal(notPaid.entry.matched, false, 'not paid outcome matched false');
    assert.equal(notPaid.entry.scored, true, 'not paid outcome scored true');
    const notPaidRendered = gateYearly(notPaid.artifact, 'string not paid');
    assert.match(notPaidRendered.markdown, /outcome: not paid; matched: no; scored: yes/, 'not paid outcome line renders');

    const open = entryFor({ proposition: undefined, expectation: 'paid', outcome: 'open' });
    assert.equal(open.entry.matched, false, 'open outcome matched false');
    assert.equal(open.entry.scored, true, 'open outcome scored true');
    const openRendered = gateYearly(open.artifact, 'string open');
    assert.match(openRendered.markdown, /outcome: open; matched: no; scored: yes/, 'open outcome line renders');

    const notCompared = entryFor({ expected: undefined, proposition: 'US CPI stays above 3 per cent.', outcome: 'above 3 per cent' });
    assert.equal(notCompared.entry.compared, false, 'unaliased string outcome not compared');
    assert.equal(notCompared.entry.matched, false, 'unaliased string outcome not matched');
    assert.equal(notCompared.entry.scored, false, 'unaliased string outcome not scored');
    assert.equal(notCompared.section.readerClaims.comparedCount, 0, 'compared count is 0');
    assert.match(notCompared.section.statement, /1 entry was not compared/i, 'statement counts 1 not compared');
    const notComparedRendered = gateYearly(notCompared.artifact, 'not compared');
    assert.match(notComparedRendered.markdown, /Not compared — Reader expectation/, 'Not compared line renders');
    assert.doesNotMatch(notComparedRendered.markdown, /outcome: open/, 'unaliased string outcome does not render as open');

    const booleanExpected = entryFor({ expected: 'paid', outcome: true });
    assert.equal(booleanExpected.entry.compared, true, 'boolean expected control compared');
    assert.equal(booleanExpected.entry.matched, true, 'boolean expected control matched');
    assert.equal(booleanExpected.entry.scored, true, 'boolean expected control scored');
    const booleanExpectedRendered = gateYearly(booleanExpected.artifact, 'boolean with expected');
    assert.match(booleanExpectedRendered.markdown, /outcome: paid; matched: yes; scored: yes/, 'boolean expected control renders paid');

    const booleanPlain = entryFor({ expected: undefined, proposition: 'US CPI stays above 3 per cent.', outcome: true });
    assert.equal(booleanPlain.entry.compared, true, 'plain boolean compared');
    assert.equal(booleanPlain.entry.matched, true, 'plain boolean matched');
    assert.equal(booleanPlain.entry.scored, true, 'plain boolean scored');
    const booleanPlainRendered = gateYearly(booleanPlain.artifact, 'boolean plain');
    assert.match(booleanPlainRendered.markdown, /outcome: paid/, 'plain boolean renders paid');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yearly reader claims without proposition/expected render Not compared while expected aliases still render (ADV26-1b)', () => {
  const asOf = '2026-01-05T09:00:00+08:00';
  const recorded = '2026-01-02T09:00:00+08:00';
  const buildClaim = (fields) =>
    buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: {
        systemExpectations: [],
        readerClaims: [
          {
            id: 'claim-1',
            proposition: 'US CPI stays above 3 per cent.',
            confidence: 0.7,
            basis: 'Recorded monthly CPI observations.',
            asOf,
            recorded,
            ...fields,
          },
        ],
      },
    });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-yearly-notcompared-'));
  const gateYearly = (artifact, label) => {
    const rendered = renderArtifact(artifact);
    const mdFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: HTML gate`);
    return rendered;
  };
  const entryFor = (fields) => {
    const artifact = buildClaim(fields);
    return {
      artifact,
      entry: artifact.sections['Annual calibration review'].readerClaims.entries[0],
      section: artifact.sections['Annual calibration review'],
    };
  };
  try {
    for (const [label, fields] of [
      ['outcome true no proposition/expected', { proposition: undefined, expected: undefined, outcome: true }],
      ['outcome false no proposition/expected', { proposition: undefined, expected: undefined, outcome: false }],
      ['empty proposition outcome true', { proposition: '', expected: undefined, outcome: true }],
    ]) {
      const { artifact, entry } = entryFor(fields);
      assert.equal(entry.compared, false, `${label}: compared false`);
      assert.equal(entry.matched, false, `${label}: matched false`);
      assert.equal(entry.scored, false, `${label}: scored false`);
      const rendered = gateYearly(artifact, label);
      assert.match(rendered.markdown, /Not compared — Reader expectation/, `${label}: renders Not compared line`);
      assert.doesNotMatch(rendered.markdown, /matched: yes/, `${label}: does not render a match`);
    }

    const emptyPropositionWithExpected = entryFor({ proposition: '', expected: 'paid', outcome: true });
    assert.equal(emptyPropositionWithExpected.entry.compared, true, 'empty proposition with expected compared true');
    const renderedExpected = gateYearly(emptyPropositionWithExpected.artifact, 'empty proposition with expected');
    assert.match(renderedExpected.markdown, /expected: paid; confidence: [^;]+; outcome: paid; matched: yes/, 'empty proposition falls back to expected: paid matched yes');

    const expectationTrue = entryFor({ proposition: undefined, expectation: 'paid', outcome: true });
    const renderedExpectation = gateYearly(expectationTrue.artifact, 'expectation alias boolean true');
    assert.match(renderedExpectation.markdown, /expected: paid;.*outcome: paid; matched: yes/, 'expectation alias renders expected/outcome/matched');

    const stringPaid = entryFor({ proposition: undefined, expected: 'paid', outcome: 'paid' });
    const renderedStringPaid = gateYearly(stringPaid.artifact, 'string paid');
    assert.match(renderedStringPaid.markdown, /outcome: paid; matched: yes; scored: yes/, 'string paid renders outcome/matched/scored');

    const notCompared = entryFor({ proposition: 'US CPI stays above 3 per cent.', expected: undefined, expectation: undefined, outcome: 'above 3 per cent' });
    assert.equal(notCompared.entry.compared, false, 'string outcome without expected not compared');
    assert.match(notCompared.section.statement, /1 entry was not compared/i, 'statement counts one not compared');
    const renderedNotCompared = gateYearly(notCompared.artifact, 'string outcome without expected');
    assert.match(renderedNotCompared.markdown, /Not compared — Reader expectation/, 'renders Not compared line for unaliased string outcome');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yearly and trend expectations treat empty or whitespace outcomes as absent (ADV27-1)', () => {
  const asOf = '2026-01-05T09:00:00+08:00';
  const recorded = '2026-01-02T09:00:00+08:00';
  const buildYearly = ({ readerClaims = [], systemExpectations = [] } = {}) =>
    buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: { systemExpectations, readerClaims },
    });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-empty-outcome-'));
  const gateYearly = (artifact, label) => {
    const rendered = renderArtifact(artifact);
    const mdFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: HTML gate`);
    return rendered;
  };
  const readerBase = {
    id: 'claim-1',
    proposition: 'US CPI stays above 3 per cent.',
    confidence: 0.7,
    basis: 'Recorded monthly CPI observations.',
    asOf,
    recorded,
  };
  try {
    for (const [label, outcome] of [
      ['reader empty outcome', ''],
      ['reader whitespace outcome', '   '],
    ]) {
      const artifact = buildYearly({
        readerClaims: [{ ...readerBase, expected: 'paid', outcome }],
      });
      const section = artifact.sections['Annual calibration review'];
      const entry = section.readerClaims.entries[0];
      assert.equal(entry.compared, false, `${label}: compared false`);
      assert.equal(entry.matched, false, `${label}: matched false`);
      assert.equal(entry.scored, false, `${label}: scored false`);
      assert.equal(section.readerClaims.comparedCount, 0, `${label}: comparedCount 0`);
      assert.match(section.statement, /1 entry was not compared/i, `${label}: statement counts not compared 1`);
      const rendered = gateYearly(artifact, label);
      assert.match(rendered.markdown, /Not compared — Reader expectation/, `${label}: renders Not compared line`);
    }

    const systemEmpty = buildYearly({
      systemExpectations: [
        {
          id: 'sys-1',
          proposition: 'US CPI stays above 3 per cent through the third quarter.',
          basis: 'Recorded monthly CPI observations.',
          asOf,
          recorded,
          expected: 'paid',
          outcome: '',
        },
      ],
    });
    const systemSection = systemEmpty.sections['Annual calibration review'];
    const systemEntry = systemSection.systemExpectations.entries[0];
    assert.equal(systemEntry.compared, false, 'system empty outcome compared false');
    assert.equal(systemEntry.matched, false, 'system empty outcome matched false');
    const systemRendered = gateYearly(systemEmpty, 'system empty outcome');
    assert.match(systemRendered.markdown, /outcome: —/, 'system empty outcome renders the dash placeholder');
    assert.match(systemRendered.markdown, /outcome: —; matched: no; scored: no/, 'system line renders dash placeholder with matched/scored');
    assert.doesNotMatch(systemRendered.markdown, /outcome:\s*;/, 'no empty outcome field');

    const systemMatched = buildYearly({
      systemExpectations: [
        {
          id: 'sys-2',
          proposition: 'US CPI stays above 3 per cent through the third quarter.',
          basis: 'Recorded monthly CPI observations.',
          asOf,
          recorded,
          expected: 'paid',
          outcome: 'paid',
        },
      ],
    });
    const matchedEntry = systemMatched.sections['Annual calibration review'].systemExpectations.entries[0];
    assert.equal(matchedEntry.compared, true, 'system matching string outcome compared true');
    assert.equal(matchedEntry.matched, true, 'system matching string outcome matched true');

    const domain = DOMAINS.find((candidate) => candidate.market === true) ?? DOMAINS[0];
    const trend = buildTrendView({
      month: '2026-12',
      domains: [domain],
      expectations: [
        { domain: domain.label, holder: 'informed', basis: 'consensus', asOf: recorded, recorded, expectation: 'paid', outcome: '' },
      ],
    });
    const trendEntry = trend.views
      .flatMap((view) => view.expectations.entries)
      .find((candidate) => candidate.holder === 'informed');
    assert.ok(trendEntry, 'trend expectation entry exists for empty outcome');
    if ('compared' in trendEntry) {
      assert.equal(trendEntry.compared, false, 'trend empty outcome compared false');
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quarterly and yearly system expectations require a string expected and stringify scalar outcomes (ADV27-1b)', () => {
  const asOf = '2026-11-15T09:00:00+08:00';
  const recorded = '2026-11-10T09:00:00+08:00';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-expectation-types-'));
  const gateQuarterly = (artifact, label) => {
    const rendered = renderArtifact({
      ...artifact,
      cadence: 'quarterly',
      date: DATE,
      timeZone: 'Asia/Shanghai',
      generatedAt: `${DATE}T09:00:00+08:00`,
    });
    const mdFile = path.join(dir, `q-${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `q-${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: quarterly Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: quarterly HTML gate`);
    return rendered;
  };
  const gateYearly = (artifact, label) => {
    const rendered = renderArtifact(artifact);
    const mdFile = path.join(dir, `y-${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `y-${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: yearly Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: yearly HTML gate`);
    return rendered;
  };
  const quarterlyFor = (fields) =>
    buildQuarterlyArtifact({
      quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      expectations: [{ holder: 'informed', basis: 'consensus', asOf, recorded, ...fields }],
    });
  const yearlySystemFor = (fields) =>
    buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: {
        readerClaims: [],
        systemExpectations: [
          {
            id: 'sys-1',
            proposition: 'US CPI stays above 3 per cent through the third quarter.',
            basis: 'Recorded monthly CPI observations.',
            asOf,
            recorded,
            ...fields,
          },
        ],
      },
    });
  try {
    const cases = [
      ['string expected numeric outcome', { expected: '42', outcome: 42 }, true, true],
      ['numeric expected numeric outcome', { expected: 42, outcome: 42 }, false, false],
      ['string expected boolean outcome', { expected: 'true', outcome: true }, true, true],
      ['boolean expected boolean outcome', { expected: true, outcome: true }, false, false],
    ];
    for (const [label, fields, compared, matched] of cases) {
      const quarterly = quarterlyFor(fields);
      const qEntry = quarterly.sections['Expectation comparison'].entries[0];
      assert.equal(qEntry.compared, compared, `quarterly ${label}: compared`);
      assert.equal(qEntry.matched, matched, `quarterly ${label}: matched`);
      const qRendered = gateQuarterly(quarterly, label);
      if (!compared) {
        assert.match(qRendered.markdown, /Not compared — Informed expectation/, `quarterly ${label}: Not compared line`);
      } else {
        assert.doesNotMatch(qRendered.markdown, /Not compared — Informed expectation/, `quarterly ${label}: full line`);
      }

      const yearly = yearlySystemFor(fields);
      const yEntry = yearly.sections['Annual calibration review'].systemExpectations.entries[0];
      assert.equal(yEntry.compared, compared, `yearly system ${label}: compared`);
      assert.equal(yEntry.matched, matched, `yearly system ${label}: matched`);
      const yRendered = gateYearly(yearly, `system-${label}`);
      if (!compared) {
        assert.match(yRendered.markdown, /- Not compared — System expectation/, `yearly system ${label}: Not compared line`);
      } else {
        assert.doesNotMatch(yRendered.markdown, /Not compared — System expectation/, `yearly system ${label}: full line`);
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('empty or hostile expected/outcome fields render Not compared lines through both gates (ADV27-1c)', () => {
  const asOf = '2026-11-15T09:00:00+08:00';
  const recorded = '2026-11-10T09:00:00+08:00';
  const hostile = {
    toString() {
      throw new Error('CANARY-SECRET-123' + 'A'.repeat(4983));
    },
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-empty-expected-'));
  const gate = (rendered, label) => {
    const mdFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: HTML gate`);
    return rendered;
  };
  const renderQuarterly = (artifact) =>
    renderArtifact({
      ...artifact,
      cadence: 'quarterly',
      date: DATE,
      timeZone: 'Asia/Shanghai',
      generatedAt: `${DATE}T09:00:00+08:00`,
    });
  const yearlyFor = ({ readerClaims = [], systemExpectations = [] } = {}) =>
    buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: { systemExpectations, readerClaims },
    });
  const quarterlyFor = (fields) =>
    buildQuarterlyArtifact({
      quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      expectations: [{ holder: 'informed', basis: 'consensus', asOf, recorded, ...fields }],
    });
  try {
    // Yearly reader hostile outcome.
    const readerHostile = yearlyFor({
      readerClaims: [
        {
          id: 'claim-1',
          proposition: 'US CPI stays above 3 per cent.',
          confidence: 0.7,
          basis: 'Recorded monthly CPI observations.',
          asOf,
          recorded,
          expected: 'paid',
          outcome: hostile,
        },
      ],
    });
    const readerEntry = readerHostile.sections['Annual calibration review'].readerClaims.entries[0];
    assert.equal(readerEntry.compared, false, 'hostile outcome compared false');
    assert.equal(readerEntry.matched, false, 'hostile outcome matched false');
    assert.equal(readerEntry.scored, false, 'hostile outcome scored false');
    const readerRendered = gate(renderArtifact(readerHostile), 'reader hostile outcome');
    assert.match(readerRendered.markdown, /Not compared — Reader expectation/, 'hostile outcome renders Not compared line');
    assert.doesNotMatch(readerRendered.markdown, /Reader expectation — holder: the reader/, 'no full line for hostile outcome');
    assert.ok(!readerRendered.markdown.includes('[unprintable]'), 'no unprintable placeholder in the artifact');

    // Yearly system empty/missing expected and empty outcome.
    for (const [label, fields] of [
      ['empty expected', { expected: '', outcome: 'paid' }],
      ['whitespace expected', { expected: '   ', outcome: 'paid' }],
      ['missing expected', { outcome: 'paid' }],
    ]) {
      const artifact = yearlyFor({
        systemExpectations: [
          {
            id: 'sys-1',
            proposition: 'US CPI stays above 3 per cent through the third quarter.',
            basis: 'Recorded monthly CPI observations.',
            asOf,
            recorded,
            ...fields,
          },
        ],
      });
      const entry = artifact.sections['Annual calibration review'].systemExpectations.entries[0];
      assert.equal(entry.compared, false, `system ${label}: compared false`);
      assert.equal(entry.matched, false, `system ${label}: matched false`);
      const rendered = gate(renderArtifact(artifact), `system ${label}`);
      assert.match(rendered.markdown, /- Not compared — System expectation/, `system ${label}: Not compared line`);
    }
    const systemEmptyOutcome = yearlyFor({
      systemExpectations: [
        {
          id: 'sys-2',
          proposition: 'US CPI stays above 3 per cent through the third quarter.',
          basis: 'Recorded monthly CPI observations.',
          asOf,
          recorded,
          expected: 'paid',
          outcome: '',
        },
      ],
    });
    const emptyOutcomeEntry = systemEmptyOutcome.sections['Annual calibration review'].systemExpectations.entries[0];
    assert.equal(emptyOutcomeEntry.compared, false, 'system empty outcome compared false');
    assert.equal(emptyOutcomeEntry.matched, false, 'system empty outcome matched false');
    const emptyOutcomeRendered = gate(renderArtifact(systemEmptyOutcome), 'system empty outcome');
    assert.match(emptyOutcomeRendered.markdown, /outcome: —/, 'system empty outcome renders dash placeholder');
    assert.doesNotMatch(emptyOutcomeRendered.markdown, /- Not compared — System expectation/, 'system empty outcome renders the full system line');
    const systemMatched = yearlyFor({
      systemExpectations: [
        {
          id: 'sys-3',
          proposition: 'US CPI stays above 3 per cent through the third quarter.',
          basis: 'Recorded monthly CPI observations.',
          asOf,
          recorded,
          expected: 'paid',
          outcome: 'paid',
        },
      ],
    });
    assert.equal(
      systemMatched.sections['Annual calibration review'].systemExpectations.entries[0].matched,
      true,
      'system matching paid outcome matched true',
    );

    // Quarterly missing/empty expected.
    for (const [label, fields] of [
      ['missing expected', { outcome: 'paid' }],
      ['empty expected', { expected: '', outcome: 'paid' }],
    ]) {
      const artifact = quarterlyFor(fields);
      const entry = artifact.sections['Expectation comparison'].entries[0];
      assert.equal(entry.compared, false, `quarterly ${label}: compared false`);
      const rendered = gate(renderQuarterly(artifact), `quarterly ${label}`);
      assert.match(rendered.markdown, /Not compared — Informed expectation/, `quarterly ${label}: Not compared line`);
    }
    const quarterlyValid = quarterlyFor({ expected: 'paid', outcome: 'paid' });
    const qEntry = quarterlyValid.sections['Expectation comparison'].entries[0];
    assert.equal(qEntry.compared, true, 'quarterly valid compared true');
    assert.equal(qEntry.matched, true, 'quarterly valid matched true');
    gate(renderQuarterly(quarterlyValid), 'quarterly valid control');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('trend and monthly expectations reject non-string or blank expected values and state no expectation through both gates (ADV27-1d)', () => {
  const asOf = '2026-11-15T09:00:00+08:00';
  const recorded = '2026-11-10T09:00:00+08:00';
  const domain = DOMAINS.find((candidate) => candidate.market === true) ?? DOMAINS[0];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-trend-expected-types-'));
  const trendEntryFor = (fields) =>
    buildTrendView({
      month: '2026-12',
      domains: [domain],
      expectations: [
        { domain: domain.label, holder: 'informed', basis: 'consensus', asOf, recorded, ...fields },
      ],
    }).views
      .flatMap((view) => view.expectations.entries)
      .find((candidate) => candidate.holder === 'informed');
  const renderMonthly = (fields) => {
    const artifact = buildMonthlyArtifact({
      date: DATE,
      month: { start: '2026-12-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      proxy: { indices: proposeProxySet().indices },
      recordedAt: `${DATE}T09:00:00+08:00`,
      trend: {
        month: '2026-12',
        domains: [domain],
        expectations: [
          { domain: domain.label, holder: 'informed', basis: 'consensus', asOf, recorded, ...fields },
        ],
      },
      modelRevision: {
        text: 'I now think the policy rate stays higher for longer than I assumed last month.',
        asOf: `${DATE}T09:00:00+08:00`,
        recordedAt: `${DATE}T09:05:00+08:00`,
      },
    });
    return renderArtifact({
      ...artifact,
      cadence: 'monthly',
      date: DATE,
      timeZone: 'Asia/Shanghai',
      generatedAt: `${DATE}T09:00:00+08:00`,
    });
  };
  const checkGates = (rendered, label) => {
    const mdFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: HTML gate`);
  };
  try {
    for (const [label, fields] of [
      ['whitespace expected + valid expectation', { expected: '   ', expectation: 'paid' }],
      ['numeric expected', { expected: 42 }],
      ['boolean expected', { expected: true }],
      ['empty expected + valid expectation', { expected: '', expectation: 'paid' }],
    ]) {
      const entry = trendEntryFor(fields);
      assert.equal(entry.expected, null, `${label}: entry expected null`);
      const rendered = renderMonthly(fields);
      assert.match(rendered.markdown, /expected: no expectation was stated/, `${label}: states no expectation`);
      assert.doesNotMatch(rendered.markdown, /expected:\s*;/, `${label}: no empty expected field`);
      assert.doesNotMatch(rendered.markdown, /expected: (?:paid|42|true)/, `${label}: no valid/raw expected value rendered`);
      assert.match(rendered.html, /no expectation was stated/, `${label}: HTML states no expectation`);
      checkGates(rendered, label);
    }

    for (const [label, fields, value, losing] of [
      ['expected only', { expected: 'paid' }, 'paid', null],
      ['expectation only', { expectation: 'paid' }, 'paid', null],
      ['both', { expected: '3.2 per cent', expectation: '3.1 per cent' }, '3.2 per cent', '3.1 per cent'],
    ]) {
      const entry = trendEntryFor(fields);
      assert.equal(entry.expected, value, `${label}: entry expected ${value}`);
      const rendered = renderMonthly(fields);
      assert.match(rendered.markdown, new RegExp(`expected: ${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), `${label}: renders expected value`);
      if (losing !== null) {
        assert.doesNotMatch(rendered.markdown, new RegExp(`expected: ${losing}`), `${label}: losing value not rendered`);
      }
      checkGates(rendered, label);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('yearly expectations treat non-settled states and absent outcomes as not compared (ADV28-1)', () => {
  const asOf = '2026-01-05T09:00:00+08:00';
  const recorded = '2026-01-02T09:00:00+08:00';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-non-settled-'));
  const build = ({ systemExpectations = [], readerClaims = [] } = {}) =>
    buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: { systemExpectations, readerClaims },
    });
  const gateYearly = (artifact, label) => {
    const rendered = renderArtifact(artifact);
    const mdFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: HTML gate`);
    return rendered;
  };
  const systemBase = {
    id: 'sys-1',
    proposition: 'US CPI stays above 3 per cent through the third quarter.',
    basis: 'Recorded monthly CPI observations.',
    asOf,
    recorded,
    expected: 'paid',
  };
  try {
    for (const [label, fields] of [
      ['voided', { outcome: 'paid', state: 'voided' }],
      ['disputed', { outcome: 'paid', state: 'disputed' }],
      ['open', { outcome: 'paid', state: 'open' }],
      ['null state', { outcome: 'paid', state: null }],
      ['outcome absent', {}],
      ['outcome null', { outcome: null }],
    ]) {
      const artifact = build({ systemExpectations: [{ ...systemBase, ...fields }] });
      const section = artifact.sections['Annual calibration review'];
      const entry = section.systemExpectations.entries[0];
      assert.equal(entry.compared, false, `${label}: compared false`);
      assert.equal(entry.matched, false, `${label}: matched false`);
      assert.equal(section.systemExpectations.comparedCount, 0, `${label}: comparedCount 0`);
      assert.match(section.statement, /not compared/i, `${label}: statement counts not compared`);
      const rendered = gateYearly(artifact, `system ${label}`);
      assert.match(
        rendered.markdown,
        /- Not compared — System expectation: no settled outcome was recorded\./,
        `${label}: Not compared settled-outcome line`,
      );
      assert.doesNotMatch(rendered.markdown, /System expectation — holder: the system/, `${label}: no full System line`);
    }

    const settledPaid = build({ systemExpectations: [{ ...systemBase, outcome: 'paid', state: 'settled' }] });
    const settledPaidEntry = settledPaid.sections['Annual calibration review'].systemExpectations.entries[0];
    assert.equal(settledPaidEntry.compared, true, 'settled paid compared true');
    assert.equal(settledPaidEntry.matched, true, 'settled paid matched true');
    const settledPaidRendered = gateYearly(settledPaid, 'settled paid');
    assert.match(settledPaidRendered.markdown, /System expectation — holder: the system/, 'settled paid renders full line');
    assert.match(settledPaidRendered.markdown, /matched: yes/, 'settled paid matched yes');

    const settledEmptyOutcome = build({ systemExpectations: [{ ...systemBase, outcome: '', state: 'settled' }] });
    const settledEmptyEntry = settledEmptyOutcome.sections['Annual calibration review'].systemExpectations.entries[0];
    assert.equal(settledEmptyEntry.compared, false, 'settled empty outcome compared false');
    assert.equal(settledEmptyEntry.matched, false, 'settled empty outcome matched false');
    const settledEmptyRendered = gateYearly(settledEmptyOutcome, 'settled empty outcome');
    assert.doesNotMatch(settledEmptyRendered.markdown, /- Not compared — System expectation/, 'settled empty outcome renders full line');
    assert.match(settledEmptyRendered.markdown, /outcome: —/, 'settled empty outcome renders outcome dash');

    const readerVoided = build({
      readerClaims: [
        {
          id: 'claim-1',
          proposition: 'US CPI stays above 3 per cent.',
          confidence: 0.7,
          basis: 'Recorded monthly CPI observations.',
          asOf,
          recorded,
          expected: 'paid',
          outcome: 'paid',
          state: 'voided',
        },
      ],
    });
    const readerEntry = readerVoided.sections['Annual calibration review'].readerClaims.entries[0];
    assert.equal(readerEntry.compared, false, 'voided reader claim compared false');
    assert.equal(readerEntry.matched, false, 'voided reader claim matched false');
    assert.equal(readerEntry.scored, false, 'voided reader claim scored false');
    const readerRendered = gateYearly(readerVoided, 'reader voided');
    assert.match(readerRendered.markdown, /Not compared — Reader expectation/, 'reader voided renders Not compared line');
    assert.doesNotMatch(readerRendered.markdown, /Reader expectation — holder: the reader/, 'reader voided renders no full line');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('quarterly and yearly non-finite outcomes are treated as absent and never rendered (ADV28-2)', () => {
  const asOf = '2026-11-15T09:00:00+08:00';
  const recorded = '2026-11-10T09:00:00+08:00';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-nonfinite-outcome-'));
  const gateQuarterly = (artifact, label) => {
    const rendered = renderArtifact({
      ...artifact,
      cadence: 'quarterly',
      date: DATE,
      timeZone: 'Asia/Shanghai',
      generatedAt: `${DATE}T09:00:00+08:00`,
    });
    const mdFile = path.join(dir, `q-${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `q-${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: quarterly Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: quarterly HTML gate`);
    return rendered;
  };
  const gateYearly = (artifact, label) => {
    const rendered = renderArtifact(artifact);
    const mdFile = path.join(dir, `y-${label.replace(/[^a-z0-9-]+/gi, '-')}.md`);
    const htmlFile = path.join(dir, `y-${label.replace(/[^a-z0-9-]+/gi, '-')}.html`);
    fs.writeFileSync(mdFile, rendered.markdown, 'utf8');
    fs.writeFileSync(htmlFile, rendered.html, 'utf8');
    assertPass(
      spawnSync(process.execPath, [MARKDOWN_CLI_PATH, '--check', mdFile], { encoding: 'utf8' }),
      `${label}: yearly Markdown gate`,
    );
    assertPass(runGate([htmlFile]), `${label}: yearly HTML gate`);
    return rendered;
  };
  try {
    for (const [label, expected, outcome, expectCompared, expectMatched] of [
      ['NaN outcome', 'NaN', NaN, false, false],
      ['Infinity outcome', 'Infinity', Infinity, false, false],
      ['-Infinity outcome', '-Infinity', -Infinity, false, false],
      ['paid with NaN outcome', 'paid', NaN, false, false],
      ['finite numeric match', '42', 42, true, true],
    ]) {
      const artifact = buildQuarterlyArtifact({
        quarter: { start: '2026-10-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
        expectations: [{ holder: 'informed', basis: 'consensus', asOf, recorded, expected, outcome }],
      });
      const entry = artifact.sections['Expectation comparison'].entries[0];
      assert.equal(entry.compared, expectCompared, `quarterly ${label}: compared`);
      assert.equal(entry.matched, expectMatched, `quarterly ${label}: matched`);
      const rendered = gateQuarterly(artifact, label);
      assert.doesNotMatch(rendered.markdown, /NaN|Infinity/, `quarterly ${label}: Markdown never renders NaN/Infinity`);
      assert.doesNotMatch(rendered.html, /NaN|Infinity/, `quarterly ${label}: HTML never renders NaN/Infinity`);
      if (!expectCompared) {
        assert.match(rendered.markdown, /Not compared — Informed expectation/, `quarterly ${label}: Not compared line`);
      }
    }

    const yearly = buildYearlyArtifact({
      date: DATE,
      year: { start: '2026-01-01T00:00:00+08:00', end: '2026-12-31T23:59:59+08:00' },
      recordedAt: `${DATE}T09:00:00+08:00`,
      letter: {
        text: 'Dear self, this year taught me to write the channel before the conclusion.',
        nextYearFocus: 'Trace how a credit impulse reaches China property prices.',
      },
      calibration: {
        readerClaims: [],
        systemExpectations: [
          {
            id: 'sys-nan',
            proposition: 'US CPI stays above 3 per cent through the third quarter.',
            basis: 'Recorded monthly CPI observations.',
            asOf,
            recorded,
            expected: 'NaN',
            outcome: NaN,
            state: 'settled',
          },
        ],
      },
    });
    const yearlyEntry = yearly.sections['Annual calibration review'].systemExpectations.entries[0];
    assert.equal(yearlyEntry.compared, false, 'yearly NaN outcome compared false');
    assert.equal(yearlyEntry.matched, false, 'yearly NaN outcome matched false');
    const yearlyRendered = gateYearly(yearly, 'system NaN');
    assert.match(yearlyRendered.markdown, /- Not compared — System expectation/, 'yearly NaN renders Not compared line');
    assert.doesNotMatch(yearlyRendered.markdown, /NaN|Infinity/, 'yearly Markdown never renders NaN/Infinity');
    assert.doesNotMatch(yearlyRendered.html, /NaN|Infinity/, 'yearly HTML never renders NaN/Infinity');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
