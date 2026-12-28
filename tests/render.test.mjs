/**
 * inc2 / T-09 (R-050, R-060, R-071, R-103; design FR-28, FR-38, NFR-8, NFR-10,
 * C-11) — durable contract for `scripts/lib/render.mjs`, the daily artifact
 * renderer and its date-addressable archive.
 *
 * CONTRACT (named exports, plain functions, no classes; no network and no
 * external asset at render time)
 *   renderArtifact(artifact) -> {
 *       markdown, html, measures, fileNames: { markdown, html } }
 *     `artifact` is:
 *       {
 *         cadence: 'daily'  (only daily is rendered in this increment),
 *         date: 'YYYY-MM-DD', timeZone: 'Asia/Shanghai',
 *         generatedAt: ISO-8601,
 *         marketSummary: tapeRow results in the 9.8 summary order,
 *         clearedBarCount: number,
 *         items: createItem results (at most five),
 *         carry: { count: number, items: string[], deferred?: number,
 *                  incoming?: { merged: number, selected: number } } | null,
 *         retries: string[], rehearsals: string[],
 *         claimsSettled: string[], claimInvitation: string,
 *         corrections: string[] | null,
 *         expectationNote?: string,
 *         retryNote?: string
 *       }
 *     - `markdown` is a dated self-contained Markdown artifact with the header
 *       date and `Asia/Shanghai`, and the daily required sections in order:
 *       Market summary, Selected items, Due retries and rehearsal prompts,
 *       Claims settled since the previous run, Claim invitation, plus
 *       Corrections only when a correction is due.
 *     - `html` is one self-contained HTML document: `<!doctype html>`, no
 *       `<link>`, no `<script>`, no `@import`, no `url(http...)` and no remote
 *       image; CSS is inline in a `<style>` element. Source links (`<a
 *       href="https://...">`) are content, not assets.
 *     - `measures` is the market-summary instrument order; two renders over the
 *       same instrument set/order return the same measures in the same order.
 *     - `fileNames` are the dated pair: `YYYY-MM-DD-daily.md` and
 *       `YYYY-MM-DD-daily.html`.
 *   renderArchive({ entries }) -> { html, markdown, openEntry }
 *     `entries` are `{ date, cadence, title, markdownPath, htmlPath }`.
 *     `openEntry` is the entry with the greatest date among `cadence ===
 *     'daily'` (the archive opens on the most recent daily), or null when no
 *     daily entry exists. Each HTML entry is date-addressable with
 *     `id="artifact-<date>-<cadence>"`; a default-open anchor carries
 *     `data-default-open` and `href` = openEntry.htmlPath.
 *
 * The module does not exist yet, so this file is RED (missing module).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { tapeRow } from '../scripts/lib/market.mjs';
import { CONTRACT_INSTRUMENTS, TAPE_INSTRUMENTS } from '../scripts/lib/parameters.mjs';
import { tapeSummaryRows } from './helpers/tape-fixture.mjs';
import { assertDailyTapeColumnFit } from './helpers/tape-layout.mjs';
import * as CALIBRATION from '../scripts/lib/calibration.mjs';
import { createFigure, createItem } from '../scripts/lib/contract.mjs';
import { renderArtifact, renderArchive } from '../scripts/lib/render.mjs';
import * as PRACTICE from '../scripts/lib/practice.mjs';

const DATE = '2026-12-09';

function wireReport(overrides = {}) {
  return {
    developmentId: 'dev-1',
    headline: 'Example development',
    domain: 'global_markets',
    sourceClass: 'primary',
    outlet: 'Example Wire',
    url: 'https://example.com/a',
    publicationTime: '2026-12-09T06:00:00Z',
    asOf: '2026-12-09T06:30:00Z',
    ...overrides,
  };
}

const DEFAULT_CONTEXT = Object.freeze({
  label: 'S&P 500',
  level: 150,
  range: { window: '60-day', low: 100, high: 300 },
  source: 'Example Market Data',
  publicationTime: '2026-12-09T15:00:00+08:00',
  asOf: '2026-12-09T15:00:00+08:00',
});

function makeItems() {
  return [
    {
      ...createItem({
      id: 'dev-1',
      headline: 'Indexes rise on a policy signal',
      domain: 'global_markets',
      mark: 'new',
      reports: [wireReport()],
        figures: [
          createFigure({
            label: 'S&P 500',
            value: 5123.45,
            unit: 'index points',
            source: 'Example Market Data',
            publicationTime: '2026-12-09T07:00:00Z',
            asOf: '2026-12-09T07:00:00Z',
          }),
        ],
      }),
      context: DEFAULT_CONTEXT,
    },
    {
      ...createItem({
      id: 'dev-2',
      headline: 'Follow-up: earnings guidance raised',
      domain: 'corporate_and_earnings',
      mark: 'follow_up',
      followsUp: 'dev-1',
      reports: [
        wireReport({
          developmentId: 'dev-2',
          headline: 'Follow-up: earnings guidance raised',
          domain: 'corporate_and_earnings',
          url: 'https://example.com/b',
        }),
      ],
        figures: [
          createFigure({
            label: 'EPS guidance',
            value: 4.2,
            unit: 'USD per share',
            source: 'Example Wire',
            publicationTime: '2026-12-09T08:00:00Z',
            asOf: '2026-12-09T08:00:00Z',
          }),
        ],
      }),
      context: {
        ...DEFAULT_CONTEXT,
        label: 'EPS guidance',
        level: 4.2,
        range: { window: '60-day', low: 2, high: 6 },
      },
    },
  ];
}

function makeArtifact(overrides = {}) {
  return {
    cadence: 'daily',
    date: DATE,
    timeZone: 'Asia/Shanghai',
    generatedAt: '2026-12-09T12:05:00Z',
    marketSummary: tapeSummaryRows({
      'S&P 500': { status: 'open', value: 5123.45 },
      'Nasdaq 100': {
        status: 'closed',
        lastClose: 18000.25,
        publicationTime: '2026-12-09T14:00:00+08:00',
      },
      copper: { status: 'unavailable' },
    }),
    clearedBarCount: 6,
    items: makeItems(),
    carry: { count: 2, items: ['dev-3', 'dev-4'] },
    retries: ['policy rates and money — due 2026-12-11'],
    rehearsals: ['none due'],
    claimsSettled: ['example claim — settled, lesson recorded'],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
    ...overrides,
  };
}

test('a daily artifact renders a dated Markdown + self-contained HTML pair', () => {
  const rendered = renderArtifact(makeArtifact());
  assert.equal(typeof rendered.markdown, 'string');
  assert.equal(typeof rendered.html, 'string');
  assert.ok(rendered.markdown.length > 0);
  assert.ok(rendered.html.length > 0);

  for (const text of [rendered.markdown, rendered.html]) {
    assert.match(text, new RegExp(DATE), 'the artifact is dated');
    assert.match(text, /Asia\/Shanghai/, 'the header states the declared time zone');
    for (const heading of [
      'Market summary',
      'Selected items',
      'Due retries and rehearsal prompts',
      'Claims settled since the previous run',
      'Claim invitation',
    ]) {
      assert.ok(text.includes(heading), `the artifact carries the "${heading}" section`);
    }
  }

  assert.match(rendered.html, /^<!doctype html>/i);
  assert.match(rendered.html, /<style[\s>]/i, 'CSS is inline');
  assert.deepEqual(rendered.measures, [...TAPE_INSTRUMENTS], 'the twenty tape instruments keep the 9.8 order');
  assert.match(rendered.fileNames.markdown, /^2026-12-09-daily\.md$/);
  assert.match(rendered.fileNames.html, /^2026-12-09-daily\.html$/);
});

test('the HTML is self-contained: inline CSS and no external asset', () => {
  const { html } = renderArtifact(makeArtifact());
  assert.doesNotMatch(html, /<link\b/i, 'no external stylesheet or preload');
  assert.doesNotMatch(html, /<script\b/i, 'no script-dependent content');
  assert.doesNotMatch(html, /@import/i, 'no CSS import');
  assert.doesNotMatch(html, /url\(\s*["']?https?:/i, 'no remote CSS asset');
  assert.doesNotMatch(html, /<img\b[^>]*\bsrc\s*=\s*["']https?:/i, 'no remote image');
  assert.match(html, /<style[\s>]/i);
});

test('the same measures appear in the same order across runs', () => {
  const first = renderArtifact(makeArtifact());
  const second = renderArtifact(
    makeArtifact({
      generatedAt: '2026-12-09T13:00:00Z',
      clearedBarCount: 7,
      items: makeItems().slice(0, 1),
    }),
  );
  assert.deepEqual(first.measures, second.measures);
  assert.deepEqual(first.measures, [...TAPE_INSTRUMENTS]);
  assert.ok(first.html.indexOf('S&P 500') < first.html.indexOf('Nasdaq 100'));
  assert.ok(first.html.indexOf('Nasdaq 100') < first.html.indexOf('copper'));
});

test('content is complete as structured text, without script dependence', () => {
  const { html } = renderArtifact(makeArtifact());
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Indexes rise on a policy signal/);
  assert.match(text, /Follow-up: earnings guidance raised/);
  assert.match(text, /5123\.45/);
  assert.match(text, /Example Market Data/);
  assert.match(text, /Asia\/Shanghai/);
  assert.doesNotMatch(html, /<script\b/i);
  assert.doesNotMatch(html, /<noscript\b/i, 'no content is hidden behind script availability');
});

test('selected items withhold the explanation until the reader attempts it', () => {
  const { markdown, html } = renderArtifact(makeArtifact());
  assert.match(markdown, /withheld/i);
  assert.match(html, /withheld/i);
});

test('the archive is date-addressable and opens on the most recent daily', () => {
  const entries = [
    {
      date: '2026-12-08',
      cadence: 'daily',
      title: 'Daily — 2026-12-08',
      markdownPath: '2026-12-08-daily.md',
      htmlPath: '2026-12-08-daily.html',
    },
    {
      date: '2026-12-09',
      cadence: 'weekly',
      title: 'Weekly — 2026-12-09',
      markdownPath: '2026-12-09-weekly.md',
      htmlPath: '2026-12-09-weekly.html',
    },
    {
      date: '2026-12-10',
      cadence: 'daily',
      title: 'Daily — 2026-12-10',
      markdownPath: '2026-12-10-daily.md',
      htmlPath: '2026-12-10-daily.html',
    },
  ];
  const archive = renderArchive({ entries });
  assert.equal(archive.openEntry.date, '2026-12-10');
  assert.equal(archive.openEntry.cadence, 'daily');
  assert.equal(archive.openEntry.htmlPath, '2026-12-10-daily.html');
  assert.match(archive.html, /data-default-open/);
  assert.ok(archive.html.includes('2026-12-10-daily.html'), 'the default open points at the most recent daily');
  for (const entry of entries) {
    assert.ok(
      archive.html.includes(`id="artifact-${entry.date}-${entry.cadence}"`),
      `the ${entry.date} ${entry.cadence} entry is date-addressable`,
    );
  }
  assert.match(archive.markdown, /2026-12-10/);
  assert.match(archive.markdown, /2026-12-09/);
  assert.match(archive.markdown, /2026-12-08/);
});

// inc2-b repair / cs-inc2-T-12b (R-050, FR-28): the archive template is the
// family's self-contained HTML, so its inline <style> must carry the family
// visual tokens (the seven palette variables plus the green/amber state
// accents), a system font stack, the 1100px content width, and no Georgia
// serif. The token change must leave the date-addressable entry ids and the
// default-opening anchor behavior untouched. Before this test the only
// renderArchive assertions were behavioural, so a palette/font/width
// regression in the archive template would have gone uncaught.
test('the archive HTML carries the family visual tokens and stays self-contained', () => {
  const entries = [
    {
      date: '2026-12-08',
      cadence: 'daily',
      title: 'Daily — 2026-12-08',
      markdownPath: '2026-12-08-daily.md',
      htmlPath: '2026-12-08-daily.html',
    },
    {
      date: '2026-12-09',
      cadence: 'weekly',
      title: 'Weekly — 2026-12-09',
      markdownPath: '2026-12-09-weekly.md',
      htmlPath: '2026-12-09-weekly.html',
    },
    {
      date: '2026-12-10',
      cadence: 'daily',
      title: 'Daily — 2026-12-10',
      markdownPath: '2026-12-10-daily.md',
      htmlPath: '2026-12-10-daily.html',
    },
    {
      date: '2026-12-11',
      cadence: 'weekly',
      title: 'Weekly — 2026-12-11',
      markdownPath: '2026-12-11-weekly.md',
      htmlPath: '2026-12-11-weekly.html',
    },
  ];
  const archive = renderArchive({ entries });
  const { html } = archive;

  // The family's neutral dark palette, plus the green/amber state accents.
  const familyTokens = [
    ['--bg', '#0f1216'],
    ['--panel', '#161b22'],
    ['--panel2', '#1c232c'],
    ['--fg', '#e6edf3'],
    ['--dim', '#9aa7b4'],
    ['--line', '#28313c'],
    ['--acc', '#4da3ff'],
    ['--ok', '#3fb950'],
    ['--warn', '#d29922'],
  ];
  const style = html.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1];
  assert.ok(style, 'the archive carries an inline <style> block');
  for (const [name, value] of familyTokens) {
    assert.match(
      style,
      new RegExp(`${name}\\s*:\\s*${value}\\b`, 'i'),
      `the archive <style> carries the family token ${name} ${value}`,
    );
  }

  // System font stack for body and headings; not the pre-repair Georgia serif.
  assert.match(
    style,
    /body\s*\{[^}]*font-family:\s*[^;]*\bsystem-ui\b/i,
    'the body uses the system font stack',
  );
  assert.match(
    style,
    /h1,\s*h2,\s*h3\s*\{[^}]*font-family:\s*[^;]*\bsystem-ui\b/i,
    'the headings use the system font stack',
  );
  assert.doesNotMatch(style, /Georgia/i, 'no Georgia serif font');

  // The family 1100px content width, not the pre-repair 60rem.
  assert.match(style, /max-width:\s*1100px\b/i, 'the content width is the family 1100px');
  assert.doesNotMatch(style, /max-width:\s*60rem\b/i, 'not the pre-repair 60rem width');

  // Self-contained: inline CSS only; no external asset and no script.
  assert.match(html, /^<!doctype html>/i);
  assert.equal(
    (html.match(/<style[\s>]/gi) ?? []).length,
    1,
    'exactly one inline <style> block',
  );
  assert.doesNotMatch(html, /<link\b/i, 'no external stylesheet or preload');
  assert.doesNotMatch(html, /<script\b/i, 'no script-dependent content');
  assert.doesNotMatch(html, /@import/i, 'no CSS import');
  assert.doesNotMatch(html, /url\(\s*["']?https?:/i, 'no remote CSS asset');

  // Unchanged behavior: the archive still opens on the most recent daily,
  // every entry stays date-addressable, and the default-open anchor points
  // at that entry.
  assert.equal(archive.openEntry.date, '2026-12-10');
  assert.equal(archive.openEntry.cadence, 'daily');
  for (const entry of entries) {
    assert.ok(
      html.includes(`id="artifact-${entry.date}-${entry.cadence}"`),
      `the ${entry.date} ${entry.cadence} entry is date-addressable`,
    );
  }
  const defaultOpenAnchors = html.match(/<a\b[^>]*data-default-open="true"[^>]*>/g) ?? [];
  assert.ok(defaultOpenAnchors.length > 0, 'the archive has a default-opening anchor');
  for (const anchor of defaultOpenAnchors) {
    assert.ok(
      anchor.includes(`href="${archive.openEntry.htmlPath}"`),
      'the default-opening anchor points at the most recent daily',
    );
  }
});


function urlItem(url, overrides = {}) {
  return {
    id: 'dev-url',
    headline: 'Indexes rise on a policy signal',
    domain: 'Global markets',
    mark: 'new',
    publicationTime: '2026-12-09T06:00:00Z',
    asOf: '2026-12-09T06:30:00Z',
    primary: { outlet: 'Example Wire', url },
    corroboration: [{ outlet: 'Second Wire', url: 'https://example.com/c' }],
    figures: [],
    context: DEFAULT_CONTEXT,
    ...overrides,
  };
}

test('untrusted URL schemes are plain text, never hrefs or Markdown links (H-10)', () => {
  const BAD_SCHEMES = [
    'javascript:alert(1)',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'file:///etc/passwd',
    'vbscript:msgbox(1)',
  ];
  const HREF_BAD = /href\s*=\s*["']\s*(?:javascript|data|file|vbscript):/i;

  for (const url of BAD_SCHEMES) {
    const rendered = renderArtifact(makeArtifact({ items: [urlItem(url)] }));
    assert.doesNotMatch(rendered.html, HREF_BAD, `${url} must not be an href`);
    assert.doesNotMatch(
      rendered.markdown,
      /\]\(\s*(?:javascript|data|file|vbscript):/i,
      `${url} must not be a Markdown link target`,
    );
    assert.ok(rendered.html.includes('Example Wire'), 'the outlet stays visible as text');
  }

  const corroboration = renderArtifact(
    makeArtifact({
      items: [
        urlItem('https://example.com/a', {
          corroboration: [{ outlet: 'Second Wire', url: 'javascript:alert(1)' }],
        }),
      ],
    }),
  );
  assert.doesNotMatch(corroboration.html, HREF_BAD, 'a corroboration scheme is rejected too');

  // http/https and relative hrefs are kept.
  const https = renderArtifact(makeArtifact({ items: [urlItem('https://example.com/a')] }));
  assert.match(https.html, /href="https:\/\/example\.com\/a"/, 'https href kept');
  const relative = renderArtifact(
    makeArtifact({ items: [urlItem('./2026-12-09-daily.html')] }),
  );
  assert.match(relative.html, /href="\.\/2026-12-09-daily\.html"/, 'relative href kept');

  // Archive paths follow the same rule.
  const archive = renderArchive({
    entries: [
      {
        date: '2026-12-09',
        cadence: 'daily',
        title: 'Daily',
        htmlPath: 'javascript:alert(1)',
        markdownPath: 'data:text/plain,hidden',
      },
      {
        date: '2026-12-10',
        cadence: 'daily',
        title: 'Daily',
        htmlPath: 'https://example.com/2026-12-10-daily.html',
        markdownPath: 'archive/2026-12-10-daily.md',
      },
    ],
  });
  assert.doesNotMatch(archive.html, HREF_BAD, 'an archive scheme is rejected');
  assert.match(archive.html, /href="https:\/\/example\.com\/2026-12-10-daily\.html"/);
  assert.match(archive.html, /href="archive\/2026-12-10-daily\.md"/);
});

test('untrusted item text cannot inject Markdown structure or raw HTML (H-11)', () => {
  const injected = renderArtifact(
    makeArtifact({
      items: [
        urlItem('https://example.com/a', {
          headline: 'Oil jumps\n\n## Forged section\n\nForged body.',
        }),
      ],
    }),
  );
  const headings = [...injected.markdown.matchAll(/^##\s+(.+)$/gm)].map((match) => match[1].trim());
  assert.deepEqual(headings, [
    'Market summary',
    'Selected items',
    'Due retries and rehearsal prompts',
    'Claims settled since the previous run',
    'Claim invitation',
  ]);
  assert.doesNotMatch(injected.markdown, /^##\s+Forged section/m);

  const tags = renderArtifact(
    makeArtifact({
      items: [
        urlItem('https://example.com/a', {
          headline: 'Markets <script>alert(1)</script> and <img src=x onerror=alert(1)>',
        }),
      ],
    }),
  );
  assert.doesNotMatch(tags.markdown, /<script\b|<img\b/i, 'raw HTML tags are escaped in the Markdown');
  assert.doesNotMatch(tags.html, /<script\b|<img\b/i, 'raw HTML tags are escaped in the HTML');
});

test('a renderer-only daily still states the carry queue and the not-trimmed rule (H-18)', () => {
  const artifact = makeArtifact();
  delete artifact.carry;
  delete artifact.expectationNote;

  const rendered = renderArtifact(artifact);
  assert.match(rendered.markdown, /not trimmed/i, 'Markdown states it is not trimmed');
  assert.match(rendered.markdown, /carry queue/i, 'Markdown states the carry queue');
  assert.match(rendered.markdown, /deferred|overflow/i, 'Markdown states the deferred overflow');

  assert.match(rendered.html, /not trimmed/i, 'HTML states it is not trimmed');
  assert.match(rendered.html, /carry queue/i, 'HTML states the carry queue');
  assert.match(rendered.html, /deferred|overflow/i, 'HTML states the deferred overflow');
});


test('Markdown link syntax in untrusted text cannot carry an unsafe scheme (NEW-27)', () => {
  const injected = renderArtifact(
    makeArtifact({
      items: [
        urlItem('https://example.com/a', {
          headline: '[click me](javascript:alert(1))',
          whatChanged: '[open](data:text/html,y)',
          figures: [
            {
              label: '[passwd](file:///etc/passwd)',
              value: 1,
              unit: 'x',
              source: 'Wire',
              publicationTime: '2026-12-09T06:00:00Z',
              asOf: '2026-12-09T06:00:00Z',
            },
          ],
        }),
      ],
    }),
  );

  assert.doesNotMatch(
    injected.markdown,
    /(?<!\\)\[[^\]\n]*\]\(\s*(?:javascript|data|file|vbscript):/i,
    'no live Markdown link target from untrusted text',
  );
  assert.match(
    injected.markdown,
    /\\\[click me\\\]\(javascript:alert\(1\)\)/,
    'the untrusted headline escapes its brackets while keeping parentheses readable',
  );
  assert.match(
    injected.markdown,
    /\\\[open\\\]\(data:text\/html,y\)/,
    'the untrusted whatChanged escapes its brackets while keeping parentheses readable',
  );
  assert.doesNotMatch(
    injected.html,
    /href\s*=\s*["']\s*(?:javascript|data|file|vbscript):/i,
    'no unsafe href from untrusted text',
  );

  // A renderer-generated safe link still renders.
  assert.match(injected.html, /href="https:\/\/example\.com\/a"/, 'the safe https link renders');
  const archive = renderArchive({
    entries: [
      {
        date: '2026-12-09',
        cadence: 'daily',
        title: 'Daily',
        htmlPath: 'archive/2026-12-09-daily.html',
        markdownPath: 'archive/2026-12-09-daily.md',
      },
    ],
  });
  assert.match(archive.markdown, /\]\(archive\/2026-12-09-daily\.md\)/, 'a safe Markdown link renders');

  // A protocol-relative URL is not emitted as an href or a Markdown target.
  const protocolRelative = renderArtifact(makeArtifact({ items: [urlItem('//evil.example/a')] }));
  assert.doesNotMatch(protocolRelative.html, /href\s*=\s*["']\/\//, 'no protocol-relative href');
  const relativeArchive = renderArchive({
    entries: [
      {
        date: '2026-12-09',
        cadence: 'daily',
        title: 'Daily',
        htmlPath: '//evil.example/a.html',
        markdownPath: '//evil.example/a.md',
      },
    ],
  });
  assert.doesNotMatch(relativeArchive.html, /href\s*=\s*["']\/\//, 'no protocol-relative archive href');
  assert.doesNotMatch(
    relativeArchive.markdown,
    /\]\(\s*\/\//,
    'no protocol-relative Markdown link target',
  );
});

function splitTableCells(line) {
  const cells = [];
  let current = '';
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '\\' && index + 1 < line.length) {
      current += line[index + 1];
      index += 1;
      continue;
    }
    if (character === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }
  cells.push(current.trim());
  return cells.filter((cell, position, all) => !(cell === '' && (position === 0 || position === all.length - 1)));
}

test('a figure label containing a pipe stays one properly escaped table cell (NEW-31)', () => {
  const rendered = renderArtifact(
    makeArtifact({
      items: [
        urlItem('https://example.com/a', {
          figures: [
            {
              label: 'CPI|core',
              value: 3.1,
              unit: '%',
              source: 'Example Wire',
              publicationTime: '2026-12-09T06:00:00Z',
              asOf: '2026-12-09T06:00:00Z',
            },
          ],
        }),
      ],
    }),
  );

  const lines = rendered.markdown.split('\n');
  const header = lines.find((line) => /^\| Figure \| Value \|/.test(line));
  assert.ok(header, 'the figures table header is rendered');
  const row = lines.find((line) => line.includes('CPI'));
  assert.ok(row, 'the figure row is rendered');

  assert.doesNotMatch(row, /\\\\/, 'the pipe is escaped with a single backslash, not doubled');

  const headerCells = splitTableCells(header);
  const rowCells = splitTableCells(row);
  assert.equal(
    rowCells.length,
    headerCells.length,
    `the row keeps the header's ${headerCells.length} columns (got ${rowCells.length})`,
  );
  assert.equal(rowCells[0], 'CPI|core', 'the label is one cell');
  assert.deepEqual(rowCells.slice(1, 5), ['3.1', '%', 'Example Wire', '2026-12-09T06:00:00Z']);
});


test('a settled practice claim renders a whole-percent confidence and Settled: yes (A-1)', () => {
  const claim = PRACTICE.assessClaim({
    id: 'claim-rendered',
    proposition: 'CPI below 3 per cent in March',
    settlingSource: { name: 'US Bureau of Labor Statistics', consultable: true },
    resolutionTime: '2026-12-01T00:00:00+08:00',
    confidence: 0.7,
    reasoning: 'Shelter disinflation slows the index.',
    falsifier: 'A print at or above 3 per cent would show the channel absent.',
    now: '2026-11-01T00:00:00+08:00',
  }).claim;
  const settled = PRACTICE.settleClaim({
    claim,
    now: '2026-12-11T21:00:00+08:00',
    reading: { status: 'published', outcome: true, value: 'CPI 2.4 per cent' },
  }).claim;
  assert.equal(settled.state, 'settled');
  assert.equal(settled.outcome, true);
  assert.equal(settled.confidence, 0.7);

  const settledLine = renderArtifact(
    makeArtifact({ claimsSettled: [{ ...settled, lesson: 'Shelter disinflation was slower than expected.' }] }),
  )
    .markdown.split('\n')
    .find((line) => line.startsWith('- Claim:') || /Claim:/.test(line));
  assert.ok(settledLine, 'the settled claim line renders');
  assert.match(settledLine, /Confidence: 70%/, 'a 0.7 probability renders as 70%');
  assert.match(settledLine, /Settled: yes/, 'a settled claim renders as settled');
  assert.doesNotMatch(settledLine, /Confidence:\s*(?:0?\.\d+|\d+\.\d+)%/, 'no raw fraction with a percent sign');

  const activeLine = renderArtifact(
    makeArtifact({ claimsSettled: [{ ...claim, lesson: 'not settled yet' }] }),
  )
    .markdown.split('\n')
    .find((line) => /Claim:/.test(line));
  assert.match(activeLine, /Confidence: 70%/, 'the active claim also renders 70%');
  assert.match(activeLine, /Settled: no/, 'an unsettled claim renders as not settled');
  assert.doesNotMatch(activeLine, /Confidence:\s*(?:0?\.\d+|\d+\.\d+)%/);

  // A pre-projected whole-percent entry keeps its form.
  const projectedLine = renderArtifact(
    makeArtifact({
      claimsSettled: [{ proposition: 'Payrolls below 150,000.', confidence: 70, settled: true, lesson: 'lesson' }],
    }),
  )
    .markdown.split('\n')
    .find((line) => /Claim:/.test(line));
  assert.match(projectedLine, /Confidence: 70%/);
  assert.match(projectedLine, /Settled: yes/);
});


const DAILY_GATE_CLI = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));

function dailyRow(instrument) {
  const contract = CONTRACT_INSTRUMENTS.includes(instrument) ? 'Example Contract' : undefined;
  return tapeRow({
    instrument,
    status: 'open',
    value: 100,
    source: 'Example Market Data',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
    series: 'Example Market Data tape series',
    priorClose: {
      value: 99,
      source: 'Example Market Data',
      publicationTime: '2026-12-08T14:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series: 'Example Market Data tape series',
      ...(contract === undefined ? {} : { contract }),
    },
    ...(contract === undefined ? {} : { contract }),
    normalRange: 2,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
  });
}

function dailyGateAccepts(markdown) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-desk-daily-shape-'));
  try {
    const file = path.join(dir, 'daily.md');
    fs.writeFileSync(file, markdown, 'utf8');
    return spawnSync(process.execPath, [DAILY_GATE_CLI, '--check', file], { encoding: 'utf8' })
      .status === 0;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** True when the renderer refuses the artifact or the rendered Markdown fails the gate. */
function dailyStructureRejected(artifact) {
  let rendered = null;
  try {
    rendered = renderArtifact(artifact);
  } catch (error) {
    return error instanceof TypeError;
  }
  return !dailyGateAccepts(rendered.markdown);
}

test('the daily structure is enforced: instrument set, item cap and carry cap (A-15)', () => {
  assert.equal(
    dailyStructureRejected(makeArtifact({ marketSummary: [dailyRow('S&P 500')] })),
    true,
    'a one-instrument summary is refused',
  );
  assert.equal(
    dailyStructureRejected(
      makeArtifact({ marketSummary: [dailyRow('S&P 500'), dailyRow('S&P 500')] }),
    ),
    true,
    'a duplicate instrument is refused',
  );

  const sixItems = Array.from({ length: 6 }, (_, index) =>
    urlItem('https://example.com/a', { id: `dev-${index + 1}`, headline: `Headline ${index + 1}` }),
  );
  assert.equal(dailyStructureRejected(makeArtifact({ items: sixItems })), true, 'six items are refused');

  assert.equal(
    dailyStructureRejected(
      makeArtifact({ carry: { count: 6, items: ['a', 'b', 'c', 'd', 'e', 'f'] } }),
    ),
    true,
    'a carry queue of six is refused',
  );
});

test('a valid daily carries the twenty tape instruments in 9.8 order (A-15)', () => {
  const artifact = makeArtifact({
    marketSummary: TAPE_INSTRUMENTS.map((instrument) => dailyRow(instrument)),
    items: [],
    carry: { count: 0, items: [] },
  });
  const rendered = renderArtifact(artifact);

  assert.deepEqual(rendered.measures, [...TAPE_INSTRUMENTS], 'the twenty instruments keep the 9.8 order');
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the valid daily passes the static gate');
});

test('an archive path cannot inject a second Markdown link (A-19)', () => {
  const archive = renderArchive({
    entries: [
      {
        date: '2026-12-09',
        cadence: 'daily',
        title: 'Daily',
        htmlPath: 'archive/2026-12-09-daily.html',
        markdownPath: '/a)[x](javascript:alert(1)',
      },
    ],
  });
  assert.doesNotMatch(archive.markdown, /\[x\]\(javascript:/i, 'no second link is created');
  assert.doesNotMatch(archive.markdown, /\]\(\s*javascript:/i, 'no javascript: link target is emitted');
});


test('a mixed percent+state claim renders 70 per cent and keeps its lesson (B-4)', () => {
  const claimLine = (entry) =>
    renderArtifact(makeArtifact({ claimsSettled: [entry] }))
      .markdown.split('\n')
      .find((line) => /Claim:/.test(line));

  const mixed = claimLine({
    proposition: 'CPI below 3 per cent.',
    confidence: 70,
    state: 'settled',
    lesson: 'Shelter disinflation was slower than expected.',
  });
  assert.match(mixed, /Confidence: 70%/, 'a whole-percent confidence is not multiplied again');
  assert.doesNotMatch(mixed, /7000%/, 'the mixed shape cannot render 7000 per cent');
  assert.match(mixed, /Settled: yes/);
  assert.match(mixed, /Shelter disinflation was slower than expected\./, 'the reader lesson is carried');

  const fraction = claimLine({
    proposition: 'CPI below 3 per cent.',
    confidence: 0.599,
    state: 'settled',
    lesson: 'lesson',
  });
  const percent = Number(fraction.match(/Confidence: (\d+)%/)[1]);
  assert.equal(
    CALIBRATION.bandFor(percent / 100),
    CALIBRATION.bandFor(0.599),
    `the rendered percentage stays in the stored confidence band (${percent}%)`,
  );
  assert.notEqual(percent, 60, '0.599 does not round across the below-60 boundary');
});


test('the carry sentence states deferred items only when items were deferred (F3)', () => {
  const noneDeferred = renderArtifact(
    makeArtifact({ carry: { count: 1, items: ['dev-3'], deferred: 0 } }),
  );
  const noneLine = noneDeferred.markdown.split('\n').find((line) => /^Carry queue:/.test(line));
  assert.ok(noneLine, 'the carry sentence renders');
  assert.match(noneLine, /nothing was deferred/i, 'zero deferred says nothing was deferred');
  assert.doesNotMatch(
    noneLine,
    /further qualifying items are deferred|deferred to a later run/i,
    'zero deferred never claims deferred items',
  );
  assert.match(noneDeferred.html, /nothing was deferred/i);
  assert.doesNotMatch(noneDeferred.html, /further qualifying items are deferred/i);

  const twoDeferred = renderArtifact(
    makeArtifact({ carry: { count: 5, items: ['a', 'b', 'c', 'd', 'e'], deferred: 2 } }),
  );
  const deferredLine = twoDeferred.markdown
    .split('\n')
    .find((line) => /^Carry queue:/.test(line));
  assert.match(deferredLine, /\b2\b/, 'the deferred count is stated');
  assert.match(deferredLine, /deferred/i, 'the deferred count is named deferred');
  assert.doesNotMatch(deferredLine, /nothing was deferred/i);
  assert.match(twoDeferred.html, /\b2\b[^<]*deferred/i);

  assert.throws(
    () =>
      renderArtifact(
        makeArtifact({ carry: { count: 6, items: ['a', 'b', 'c', 'd', 'e', 'f'], deferred: 0 } }),
      ),
    TypeError,
    'a carry count above five is still refused',
  );
});

test('a capped period states the coverage gap inside Market summary without expectationNote (F4)', () => {
  const gap = { start: '2026-12-11T17:05:00+08:00', end: '2026-12-13T18:30:00+08:00' };
  const capped = renderArtifact(makeArtifact({ coverageGap: gap, uncovered: gap }));
  const lines = capped.markdown.split('\n');
  const marketStart = lines.findIndex((line) => /^## Market summary$/.test(line));
  const marketEnd = lines.findIndex((line) => /^## Selected items$/.test(line));
  const marketSection = lines.slice(marketStart, marketEnd).join('\n');

  assert.match(marketSection, /coverage|uncovered/i, 'the Market summary states the coverage gap');
  const instants = [
    ...marketSection.matchAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?\+08:00/g),
  ].map((match) => Date.parse(match[0]));
  assert.ok(instants.includes(Date.parse(gap.start)), 'the uncovered start instant is stated');
  assert.ok(instants.includes(Date.parse(gap.end)), 'the uncovered end instant is stated');
  assert.match(capped.html, /coverage|uncovered/i, 'the HTML also states the coverage gap');

  const uncapped = renderArtifact(makeArtifact());
  const uncappedLines = uncapped.markdown.split('\n');
  const uncappedSection = uncappedLines
    .slice(
      uncappedLines.findIndex((line) => /^## Market summary$/.test(line)),
      uncappedLines.findIndex((line) => /^## Selected items$/.test(line)),
    )
    .join('\n');
  assert.doesNotMatch(uncappedSection, /coverage gap|uncovered/i, 'a non-capped run claims no gap');
});

test('trusted generated prose keeps parentheses while untrusted text escapes links and HTML (F5)', () => {
  const rendered = renderArtifact(
    makeArtifact({
      generatedAt: '2026-12-09 20:00 (Asia/Shanghai)',
      items: [
        urlItem('https://example.com/a', {
          headline: 'Headline [x] (y) ! <script>alert(1)</script>',
          whatChanged:
            "The defense ministry's own budget (about 10 trillion yen) is separate from the approved total.",
          primary: { outlet: 'Yahoo Finance (COMEX copper HG=F)', url: 'https://example.com/a' },
        }),
      ],
      corrections: [
        'Correction: the 2026-12-24 Brent item (Brent follow-up) compared the March contract ($88.33) with February.',
      ],
    }),
  );

  assert.match(
    rendered.markdown,
    /^- Generated: 2026-12-09 20:00 \(Asia\/Shanghai\)$/m,
    'the generated header keeps unescaped parentheses',
  );
  assert.ok(
    rendered.markdown.includes('Source: Yahoo Finance (COMEX copper HG=F)'),
    'a trusted parenthesised source label stays unescaped',
  );
  assert.doesNotMatch(
    rendered.markdown,
    /Yahoo Finance \\\(COMEX copper HG=F\\\)/,
    'the trusted source label is not backslash-escaped',
  );

  const headlineLine = rendered.markdown
    .split('\n')
    .find((line) => /Headline/.test(line));
  assert.ok(headlineLine, 'the headline line renders');
  for (const escaped of ['\\[', '\\]', '\\!', '&lt;script&gt;']) {
    assert.ok(headlineLine.includes(escaped), `untrusted headline keeps ${escaped}`);
  }
  assert.doesNotMatch(headlineLine, /\\\(|\\\)/, 'untrusted headline has no backslash-escaped parentheses');
  assert.ok(
    headlineLine.includes('(y)') && headlineLine.includes('(1)'),
    'untrusted headline keeps readable parentheses',
  );
  assert.ok(!headlineLine.includes('<script>'), 'raw HTML is not emitted in the Markdown');
  assert.doesNotMatch(rendered.html, /<script\b/i);

  const changedLine = rendered.markdown
    .split('\n')
    .find((line) => line.startsWith('- What changed:'));
  assert.ok(changedLine, 'the what-changed line renders');
  assert.ok(
    changedLine.includes('(about 10 trillion yen)'),
    'item prose keeps literal parentheses readable',
  );
  assert.doesNotMatch(changedLine, /\\\(|\\\)/, 'item prose has no backslash-escaped parentheses');

  const correctionLine = rendered.markdown
    .split('\n')
    .find((line) => line.startsWith('- Correction:'));
  assert.ok(correctionLine, 'the correction line renders');
  assert.ok(correctionLine.includes('(Brent follow-up)'), 'a correction keeps readable parentheses');
  assert.ok(correctionLine.includes('($88.33)'), 'a correction keeps its parenthetical figure');
  assert.doesNotMatch(correctionLine, /\\\(|\\\)/, 'the correction has no backslash-escaped parentheses');
  assert.equal(
    dailyGateAccepts(rendered.markdown),
    true,
    'the daily artifact with readable parentheses passes the gate',
  );

  const sample = fs.readFileSync(
    fileURLToPath(new URL('../examples/sample-daily.md', import.meta.url)),
    'utf8',
  );
  assert.match(
    sample,
    /^- Generated: \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(Asia\/Shanghai\)$/m,
    'the shipped daily sample matches the renderer generated-prose form',
  );
  assert.doesNotMatch(sample, /\\\(Asia\/Shanghai\\\)/, 'the sample carries no escaped date parentheses');
});

test('untrusted Markdown-link-like text keeps readable parentheses but escapes its brackets (F5 recurrence)', () => {
  const linkLike = '[link](https://example.com)';
  const rendered = renderArtifact(
    makeArtifact({
      items: [
        urlItem('https://example.com/a', {
          headline: `Headline ${linkLike}`,
          whatChanged: `The report at ${linkLike} explains the move.`,
        }),
      ],
      corrections: [`Correction: ${linkLike} was cited in error.`],
    }),
  );

  const lines = rendered.markdown.split('\n');
  const headlineLine = lines.find((line) => line.startsWith('### 1.'));
  const changedLine = lines.find((line) => line.startsWith('- What changed:'));
  const correctionLine = lines.find((line) => line.startsWith('- Correction:'));
  for (const [label, line] of [
    ['headline', headlineLine],
    ['whatChanged', changedLine],
    ['correction', correctionLine],
  ]) {
    assert.ok(line, `${label}: the line renders`);
    assert.ok(
      line.includes('\\[link\\](https://example.com)'),
      `${label}: brackets are escaped while parentheses stay readable`,
    );
    assert.ok(
      !line.includes(linkLike),
      `${label}: no raw Markdown link delimiter remains`,
    );
  }
  assert.equal(
    dailyGateAccepts(rendered.markdown),
    true,
    'the daily artifact with link-like untrusted text passes the gate',
  );
});

test('a backslash in untrusted text cannot neutralise the escaped brackets into a live Markdown link (F5 recurrence)', () => {
  const attempt = '\\[link\\](https://example.com)';
  const rendered = renderArtifact(
    makeArtifact({
      items: [urlItem('https://example.com/a', { whatChanged: `See ${attempt} here.` })],
    }),
  );
  const line = rendered.markdown
    .split('\n')
    .find((candidate) => candidate.startsWith('- What changed:'));
  assert.ok(line, 'the what-changed line renders');
  // Apply CommonMark backslash escapes: an escaped character is inert, so only
  // unescaped delimiters can form a link.
  let active = '';
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === '\\' && index + 1 < line.length) {
      index += 1;
      continue;
    }
    active += line[index];
  }
  assert.ok(!active.includes('[link](https://example.com)'), 'no live Markdown link forms');
  assert.equal(
    dailyGateAccepts(rendered.markdown),
    true,
    'the daily artifact with a backslash attempt passes the gate',
  );
});

test('an empty claims-settled list says none settled while retries still say none due (F6)', () => {
  const rendered = renderArtifact(
    makeArtifact({ claimsSettled: [], retries: [], rehearsals: [] }),
  );
  const lines = rendered.markdown.split('\n');
  const claimsStart = lines.findIndex((line) => line === '## Claims settled since the previous run');
  const claimsBody = lines.slice(claimsStart + 1).find((line) => line.trim().length > 0);
  assert.equal(claimsBody.trim(), '- none settled', 'the claims section uses its own empty text');

  const retriesStart = lines.findIndex((line) => line === '## Due retries and rehearsal prompts');
  const retriesBody = lines.slice(retriesStart + 1).find((line) => line.trim().length > 0);
  assert.equal(retriesBody.trim(), '- none due', 'retries keep the due wording');

  assert.match(rendered.html, /none settled/i, 'the HTML claims section uses the settled wording');
  assert.doesNotMatch(
    rendered.html.slice(rendered.html.indexOf('Claims settled since the previous run'), rendered.html.indexOf('Claim invitation')),
    /none due/i,
    'the HTML claims section does not say none due',
  );

  const oneEntry = renderArtifact(makeArtifact({ claimsSettled: ['claim text'] }));
  assert.match(oneEntry.markdown, /^- claim text$/m, 'a single claim entry renders unchanged');
});

test('the optional daily retryNote renders as a Retry filter line after the retries list (H2)', () => {
  const note =
    '2 queued retry record(s) for unadmitted concepts are not due (FR-17: a retry exists only for an admitted concept; FR-20 prior-knowledge retries are exempt)';
  const base = renderArtifact(makeArtifact());
  assert.doesNotMatch(base.markdown, /Retry filter:/i, 'no retryNote line by default');
  assert.doesNotMatch(base.html, /Retry filter:/i, 'no retryNote line by default');

  const rendered = renderArtifact(makeArtifact({ retryNote: note }));
  const mdLines = rendered.markdown.split('\n');
  const mdStart = mdLines.findIndex((line) => line === '## Due retries and rehearsal prompts');
  const mdEnd = mdLines.findIndex((line) => line === '## Claims settled since the previous run');
  const mdSection = mdLines.slice(mdStart, mdEnd);
  const listIndex = mdSection.findIndex((line) => line.startsWith('- '));
  const noteIndex = mdSection.findIndex((line) => line.startsWith('Retry filter: '));
  assert.ok(listIndex >= 0, 'the retries/rehearsals list renders');
  assert.ok(noteIndex > listIndex, 'the filter line follows the retries/rehearsals list');
  assert.equal(mdSection[noteIndex], `Retry filter: ${note}`);

  const htmlStart = rendered.html.indexOf('<h2>Due retries and rehearsal prompts</h2>');
  const htmlEnd = rendered.html.indexOf('<h2>Claims settled since the previous run</h2>');
  const htmlSection = rendered.html.slice(htmlStart, htmlEnd);
  assert.match(
    htmlSection,
    /<ul>[\s\S]*<\/ul>\s*<p>Retry filter: /,
    'HTML renders the filter line after the retries/rehearsals list',
  );
  assert.ok(htmlSection.includes(`Retry filter: ${note}`), 'the filter note is rendered in HTML');
  assert.equal(
    dailyGateAccepts(rendered.markdown),
    true,
    'the daily artifact with a retryNote passes the Markdown gate',
  );
});

test('the daily retryNote is escaped in Markdown and HTML (H2)', () => {
  const note = 'Hostile <script>alert(1)</script> [link](javascript:alert(1))\nsecond line';
  const rendered = renderArtifact(makeArtifact({ retryNote: note }));
  for (const [name, text] of [
    ['Markdown', rendered.markdown],
    ['HTML', rendered.html],
  ]) {
    assert.doesNotMatch(text, /<script\b|<img\b/i, `${name}: no raw HTML from the retry note`);
    assert.match(text, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/, `${name}: angle brackets are escaped`);
  }
  assert.doesNotMatch(
    rendered.markdown,
    /\[link\]\(javascript/,
    'the Markdown link delimiter is broken in the note',
  );
  assert.match(rendered.markdown, /\\\[link\\\]\\\(javascript/, 'the note brackets are escaped in Markdown');
  assert.ok(!rendered.markdown.includes('\nsecond line'), 'the note stays on one line');
  assert.match(
    rendered.markdown,
    /^Retry filter: Hostile &lt;script&gt;alert\(1\)&lt;\/script&gt;/m,
    'the Markdown filter line escapes the angle brackets',
  );
  assert.match(
    rendered.html,
    /<p>Retry filter: Hostile &lt;script&gt;alert\(1\)&lt;\/script&gt;/,
    'the HTML filter line escapes the angle brackets',
  );
});

test('the daily retryNote is bounded to 240 characters while valid notes stay unchanged (H2)', () => {
  const short = '2 queued retry record(s) for unadmitted concepts are not due';
  const shortRendered = renderArtifact(makeArtifact({ retryNote: short }));
  assert.ok(shortRendered.markdown.includes(`Retry filter: ${short}`), 'a valid short note is unchanged');

  const atLimit = 'N'.repeat(240);
  const limitRendered = renderArtifact(makeArtifact({ retryNote: atLimit }));
  assert.ok(
    limitRendered.markdown.includes(`Retry filter: ${atLimit}`),
    'a note at the 240-character cap is preserved',
  );

  const flood = 'ABCD'.repeat(1250);
  const rendered = renderArtifact(makeArtifact({ retryNote: flood }));
  const mdLine = rendered.markdown.split('\n').find((line) => line.startsWith('Retry filter: '));
  assert.ok(mdLine, 'the filter line renders for a long note');
  const noteOut = mdLine.slice('Retry filter: '.length);
  assert.ok(noteOut.length <= 240, `the rendered note is bounded (saw ${noteOut.length} chars)`);
  assert.ok(noteOut.endsWith('...'), 'the bounded note ends with an ellipsis');
  assert.ok(noteOut.startsWith('ABCD'), 'a short prefix stays visible');
  assert.ok(!rendered.html.includes(flood), 'the HTML does not echo the unbounded note');
  assert.ok(!rendered.markdown.includes('ABCD'.repeat(60)), 'no over-cap run is emitted');

  const runFlood = renderArtifact(makeArtifact({ retryNote: 'Z'.repeat(5000) }));
  for (const [name, text] of [
    ['Markdown', runFlood.markdown],
    ['HTML', runFlood.html],
  ]) {
    assert.ok(!text.includes('Z'.repeat(64)), `${name}: an over-cap repeated run is collapsed`);
    assert.ok(text.includes('Z'.repeat(16)), `${name}: a short run prefix stays visible`);
  }
});

test('the daily retryNote refuses invalid values with bounded TypeErrors and absent stays optional (H2)', () => {
  const base = makeArtifact();
  for (const bad of ['', '   ', 42, {}, [], true]) {
    assert.throws(
      () => renderArtifact({ ...base, retryNote: bad }),
      (error) => {
        assert.ok(error instanceof TypeError, `retryNote ${JSON.stringify(bad)}: throws a TypeError`);
        assert.ok(String(error.message).length <= 300, 'the error message is bounded');
        return true;
      },
    );
  }
  const plain = renderArtifact(base);
  for (const absent of [undefined, null]) {
    const rendered = renderArtifact({ ...base, retryNote: absent });
    assert.equal(rendered.markdown, plain.markdown, 'Markdown is unchanged without a retryNote');
    assert.equal(rendered.html, plain.html, 'HTML is unchanged without a retryNote');
  }
  const hostile = { ...base };
  Object.defineProperty(hostile, 'retryNote', {
    enumerable: true,
    get() {
      throw new Error(`CANARY-${'A'.repeat(5000)}`);
    },
  });
  assert.throws(
    () => renderArtifact(hostile),
    (error) => {
      assert.ok(error instanceof TypeError, 'a hostile retryNote getter throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, 'the hostile error message is bounded');
      assert.ok(!message.includes('CANARY'), 'the hostile payload is not echoed');
      return true;
    },
  );
});


test('run-supplied outlet and figure source labels cannot form Markdown links (NEW-1)', () => {
  const injection = '[x](javascript:alert(1))';

  const rendered = renderArtifact(
    makeArtifact({
      items: [
        urlItem('https://ok.example/a', {
          headline: 'A headline',
          primary: { outlet: injection, url: 'https://ok.example/a' },
          figures: [
            {
              label: 'L',
              value: 1,
              unit: 'u',
              source: injection,
              publicationTime: '2026-12-09T08:00:00Z',
              asOf: '2026-12-09T08:00:00Z',
            },
          ],
        }),
      ],
    }),
  );
  assert.doesNotMatch(
    rendered.markdown,
    /\]\(javascript:/i,
    'no Markdown link is formed from an outlet or figure source label',
  );
  assert.doesNotMatch(rendered.html, /href\s*=\s*["']\s*javascript:/i);

  // Untrusted text with link syntax keeps readable parentheses but escapes its
  // brackets, so no live Markdown link forms.
  const untrusted = renderArtifact(
    makeArtifact({
      items: [urlItem('https://ok.example/a', { headline: injection })],
    }),
  );
  assert.doesNotMatch(
    untrusted.markdown,
    /(?<!\\)\[[^\]\n]*\]\(/,
    'untrusted headline forms no live Markdown link',
  );
  assert.match(
    untrusted.markdown,
    /\\\[x\\\]\(javascript:alert\(1\)\)/,
    'untrusted headline escapes its brackets and keeps its parentheses readable',
  );

  // A trusted parenthesised label still renders with plain parentheses.
  const trustedLabel = renderArtifact(
    makeArtifact({
      items: [
        urlItem('https://ok.example/a', {
          primary: { outlet: 'Yahoo Finance (COMEX copper HG=F)', url: 'https://ok.example/a' },
        }),
      ],
    }),
  );
  assert.ok(
    trustedLabel.markdown.includes('Yahoo Finance (COMEX copper HG=F)'),
    'trusted source labels keep plain parentheses',
  );
});

test('a Z-form coverage gap renders its instants in Asia/Shanghai and passes the gate (NEW-3)', () => {
  const gap = { start: '2026-12-13T09:05:00.000Z', end: '2026-12-14T10:30:00.000Z' };
  const rendered = renderArtifact(makeArtifact({ coverageGap: gap }));
  const line = rendered.markdown.split('\n').find((candidate) => /^Coverage gap:/.test(candidate));
  assert.ok(line, 'the coverage-gap sentence renders');
  const instants = [
    ...line.matchAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g),
  ].map((match) => match[0]);
  assert.equal(instants.length, 2, 'the sentence names two instants');
  for (const instant of instants) {
    assert.match(instant, /\+08:00$/, 'the instants are in Asia/Shanghai, not UTC/Z');
  }
  assert.equal(Date.parse(instants[0]), Date.parse(gap.start), 'the start instant is the same moment');
  assert.equal(Date.parse(instants[1]), Date.parse(gap.end), 'the end instant is the same moment');
  assert.match(line, /17:05/, '09:05Z renders as 17:05 in Shanghai');
  assert.match(line, /18:30/, '10:30Z renders as 18:30 in Shanghai');
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the +08:00 artifact passes the gate');

  for (const bad of [
    { start: '2026-12-14T10:30:00.000Z', end: '2026-12-13T09:05:00.000Z' },
    { start: 'not-a-timestamp', end: '2026-12-14T10:30:00.000Z' },
  ]) {
    let badRendered = null;
    let error = null;
    try {
      badRendered = renderArtifact(makeArtifact({ coverageGap: bad }));
    } catch (caught) {
      error = caught;
    }
    if (error !== null) {
      assert.ok(error instanceof TypeError, 'a reversed or invalid gap is refused');
      continue;
    }
    assert.equal(dailyGateAccepts(badRendered.markdown), false, 'a reversed or invalid gap fails the gate');
  }
});

test('caller-supplied date, timeZone and generatedAt cannot form Markdown header links (NEW-1)', () => {
  const injection = '[x](javascript:alert(1))';
  const rendered = renderArtifact(
    makeArtifact({
      date: injection,
      timeZone: injection,
      generatedAt: injection,
    }),
  );
  assert.doesNotMatch(
    rendered.markdown,
    /\]\(javascript:/i,
    'no Markdown link is formed from the date, time zone or generatedAt header values',
  );
  assert.match(rendered.markdown, /^- Generated:/m, 'the header still carries the generated line');

  const plain = renderArtifact(
    makeArtifact({ generatedAt: '2026-12-09 20:00 (Asia/Shanghai)' }),
  );
  assert.match(
    plain.markdown,
    /^- Generated: 2026-12-09 20:00 \(Asia\/Shanghai\)$/m,
    'a plain display generatedAt keeps unescaped parentheses',
  );
  assert.doesNotMatch(plain.markdown, /\\\(Asia\/Shanghai\\\)/, 'the trusted date is not backslash-escaped');
});

test('a daily tape row with a non-string, empty or link-bearing status is refused (Batch 1c)', () => {
  const base = makeArtifact();
  const withStatus = (status) =>
    makeArtifact({
      marketSummary: base.marketSummary.map((row, index) =>
        index === 0 ? { ...row, status } : row,
      ),
    });

  for (const status of ['[x](javascript:alert(1))', '', null, 42, 'unknown']) {
    assert.throws(
      () => renderArtifact(withStatus(status)),
      TypeError,
      `status ${JSON.stringify(status)} is refused by the renderer`,
    );
  }

  // The valid statuses still render as before.
  const rendered = renderArtifact(base);
  assert.equal(rendered.measures.length, 20, 'the twenty tape instruments still render');
  assert.match(rendered.markdown, /\| S&P 500 \| open \|/, 'the open row renders');
  assert.match(rendered.markdown, /\| Nasdaq 100 \| closed \|/, 'the closed row renders');
  assert.match(rendered.markdown, /\| copper \| unavailable \|/, 'the unavailable row renders');
});


test('the daily Market summary states the derived change, prior close, series, bar and ratio, with dashes for unavailable rows (D7)', () => {
  const row = (overrides) => ({ ...overrides });
  const prior = (value, series) => ({
    value,
    source: 'Example Market Data',
    publicationTime: '2026-12-08T14:00:00+08:00',
    asOf: '2026-12-08T15:00:00+08:00',
    series,
  });
  const rendered = renderArtifact(
    makeArtifact({
      marketSummary: tapeSummaryRows({
        'S&P 500': row({
          status: 'open',
          value: 200,
          priorClose: prior(140, 'Example Market Data S&P 500 daily closes'),
          normalRange: 20,
          normalRangeSource: 'Example Market Data',
          normalRangeAsOf: '2026-12-11T14:00:00+08:00',
          normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
          series: 'Example Market Data S&P 500 daily closes',
        }),
        'Nasdaq 100': row({
          status: 'closed',
          lastClose: 150,
          priorClose: prior(160, 'Example Market Data Nasdaq 100 daily closes'),
          normalRange: 20,
          normalRangeSource: 'Example Market Data',
          normalRangeAsOf: '2026-12-11T14:00:00+08:00',
          normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
          series: 'Example Market Data Nasdaq 100 daily closes',
        }),
        copper: { status: 'unavailable' },
      }),
    }),
  );

  const lines = rendered.markdown.split('\n');
  const headerLine = lines.find(
    (line) => /^\| Instrument \|/.test(line) && /Change \(derived\)/.test(line),
  );
  assert.ok(headerLine, 'the Market summary header carries the derived context columns');
  const headerCells = headerLine
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());
  for (const required of [
    'Instrument',
    'Status',
    'Value',
    'Change (derived)',
    'Prior close (source, as of)',
    'Normal-range ratio / moved (derived)',
    'Normal-range bar (series, source, as of)',
    'Source',
    'Published (Asia/Shanghai)',
    'As of (Asia/Shanghai)',
  ]) {
    assert.ok(headerCells.includes(required), `the header carries the ${required} column`);
  }
  const rowCells = (instrument) => {
    const line = lines.find((candidate) => candidate.startsWith(`| ${instrument} |`));
    assert.ok(line, `${instrument} row renders`);
    const values = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    return Object.fromEntries(headerCells.map((heading, index) => [heading, values[index]]));
  };

  const sp = rowCells('S&P 500');
  assert.match(sp['Change (derived)'], /^\+?60(?:\.0+)?$/, 'the derived change is 60');
  assert.match(sp['Prior close (source, as of)'], /140/, 'the prior close value is shown');
  assert.match(sp['Prior close (source, as of)'], /Example Market Data/, 'the prior close source is shown');
  assert.match(sp['Prior close (source, as of)'], /2026-12-08T15:00:00\+08:00|2026-12-08 15:00/, 'the prior close as-of is shown');
  assert.match(sp['Prior close (source, as of)'], /2026-12-08T14:00:00\+08:00|2026-12-08 14:00/, 'the prior close publication time is shown');
  assert.match(sp['Normal-range bar (series, source, as of)'], /20/);
  assert.match(sp['Normal-range bar (series, source, as of)'], /Example Market Data S&P 500 daily closes/, 'the series is shown with the figure');
  assert.match(sp['Normal-range bar (series, source, as of)'], /2026-12-11T14:00:00\+08:00|2026-12-11 14:00/);
  assert.match(sp['Normal-range bar (series, source, as of)'], /2026-12-11T13:00:00\+08:00|2026-12-11 13:00/, 'the bar publication time is shown');
  assert.match(sp['Normal-range ratio / moved (derived)'], /3(?:\.0+)?/, 'the ratio is change / range');
  assert.match(sp['Normal-range ratio / moved (derived)'], /\bmoved\b/);
  assert.doesNotMatch(sp['Normal-range ratio / moved (derived)'], /not moved/);

  const nasdaq = rowCells('Nasdaq 100');
  assert.match(nasdaq['Change (derived)'], /^-10(?:\.0+)?$/);
  assert.match(nasdaq['Normal-range ratio / moved (derived)'], /not moved/);
  assert.match(
    nasdaq['Normal-range bar (series, source, as of)'],
    /Example Market Data Nasdaq 100 daily closes/,
  );

  const copper = rowCells('copper');
  for (const column of [
    'Value',
    'Change (derived)',
    'Prior close (source, as of)',
    'Normal-range ratio / moved (derived)',
    'Normal-range bar (series, source, as of)',
    'Source',
    'Published (Asia/Shanghai)',
    'As of (Asia/Shanghai)',
  ]) {
    assert.match(copper[column], /^[—–-]+$/, `an unavailable row shows a dash for ${column}`);
  }

  for (const label of ['Change', 'Prior close', 'Ratio / moved', 'Normal-range bar', 'Published', 'As of']) {
    assert.ok(rendered.html.includes(`<th>${label}</th>`), `the HTML header carries the compact ${label} column`);
  }
  assert.ok(!rendered.html.includes('Change (derived)'), 'the HTML header drops the long derived suffix');
  assert.ok(rendered.html.includes('Example Market Data S&amp;P 500 daily closes') || rendered.html.includes('Example Market Data S&P 500 daily closes'));
});

function decodeHtmlText(text) {
  return String(text)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function cellText(innerHtml) {
  return decodeHtmlText(String(innerHtml).replace(/<[^>]+>/g, '')).trim();
}

function dailyTapeHtmlParts(html) {
  const tableMatch = html.match(/<table class="tape">([\s\S]*?)<\/table>/);
  assert.ok(tableMatch, 'the daily HTML carries the tape table with class tape');
  const table = tableMatch[1];
  const thead = table.match(/<thead>([\s\S]*?)<\/thead>/);
  assert.ok(thead, 'the tape table carries a header row');
  const headers = [...thead[1].matchAll(/<th>([\s\S]*?)<\/th>/g)].map((match) => cellText(match[1]));
  const tbody = table.match(/<tbody>([\s\S]*?)<\/tbody>/);
  assert.ok(tbody, 'the tape table carries a body');
  const rows = [...tbody[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((rowMatch) =>
    [...rowMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cellMatch) => cellMatch[1]),
  );
  return { table, headers, rows };
}

function tapeRowByInstrument(rows, instrument) {
  return rows.find((cells) => cellText(cells[0]) === instrument);
}

function structuredCellParts(cellHtml) {
  const value = cellHtml.match(/<span class="cell-value">([\s\S]*?)<\/span>/);
  const provenance = cellHtml.match(/<span class="cell-prov">([\s\S]*?)<\/span>/);
  assert.ok(value, `the cell carries a span.cell-value value line (saw ${cellHtml})`);
  assert.ok(provenance, `the cell carries a span.cell-prov provenance line (saw ${cellHtml})`);
  return { value: cellText(value[1]), provenance: cellText(provenance[1]) };
}

test('the daily HTML tape table uses an overflow wrapper, fixed layout and compact headers with a legend (H3, H4)', () => {
  const rendered = renderArtifact(makeArtifact());
  const html = rendered.html;
  const style = html.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';

  assert.match(
    html,
    /<div class="tape-wrap">\s*<table class="tape">/,
    'the tape table sits in a tape-wrap scroll container',
  );
  assert.match(style, /\.tape-wrap\s*\{[^}]*overflow-x:\s*auto/, 'the wrapper scrolls horizontally');
  assert.match(style, /table\.tape\s*\{[^}]*table-layout:\s*fixed/, 'the tape table uses fixed layout');
  assert.match(style, /table\.tape\s*\{[^}]*min-width:\s*\d+px/, 'the tape table has an explicit minimum width');
  assert.match(style, /font-variant-numeric:\s*tabular-nums/, 'numeric cells use tabular figures');
  assert.match(style, /white-space:\s*nowrap/, 'numeric and timestamp cells do not wrap');
  const widthOf = (columnClass) => {
    const match = style.match(new RegExp(`\\.${columnClass}\\s*\\{[^}]*width:\\s*(\\d+)px`));
    assert.ok(match, `${columnClass} has an explicit column width`);
    return Number(match[1]);
  };
  assert.ok(widthOf('c-instrument') >= 120, 'the Instrument column has enough width');
  assert.ok(widthOf('c-status') >= 70, 'the Status column has enough width');

  const { table, headers } = dailyTapeHtmlParts(html);
  assert.equal([...table.matchAll(/<col\b[^>]*>/g)].length, 10, 'the tape table declares ten column widths');
  assert.deepEqual(headers, [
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
  ]);
  for (const stale of [
    'Change (derived)',
    'Prior close (source, as of)',
    'Normal-range ratio / moved (derived)',
    'Normal-range bar (series, source, as of)',
    'Published (Asia/Shanghai)',
    'As of (Asia/Shanghai)',
  ]) {
    assert.ok(!table.includes(stale), `the daily HTML drops the long header "${stale}"`);
  }

  const legendMatch = html.match(/<p class="tape-legend">([\s\S]*?)<\/p>/);
  assert.ok(legendMatch, 'the daily HTML carries a legend above the tape table');
  const legend = cellText(legendMatch[1]);
  assert.ok(
    html.indexOf('class="tape-legend"') < html.indexOf('class="tape-wrap"'),
    'the legend sits above the table',
  );
  assert.match(legend, /derived/i, 'the legend marks the derived columns');
  assert.match(legend, /\bChange\b/);
  assert.match(legend, /Ratio \/ moved/);
  assert.match(legend, /value first/i, 'the legend states the provenance order');
  assert.match(legend, /\bsource\b/i);
  assert.match(legend, /\bpub\b/);
  assert.match(legend, /as of/i);
  assert.match(legend, /\bseries\b/i, 'the legend explains the bar cell names its series');
  assert.match(legend, /pub equals as-of[^.]*both/i, 'the legend explains an equal time is both');
  assert.match(legend, /Asia\/Shanghai/, 'the legend keeps the time zone meaning of Published and As of');

  assert.match(
    rendered.markdown,
    /^\| Instrument \| Status \| Value \| Change \(derived\) \| Prior close \(source, as of\) \| Normal-range ratio \/ moved \(derived\) \| Normal-range bar \(series, source, as of\) \| Source \| Published \(Asia\/Shanghai\) \| As of \(Asia\/Shanghai\) \|$/m,
    'the Markdown table keeps its full machine-readable header',
  );
});

test('the daily HTML tape column width budgets fit the widest non-wrapping cell content (H3, verifier Minor 3)', () => {
  const rendered = renderArtifact(makeArtifact());
  const fit = assertDailyTapeColumnFit(rendered.html, 'rendered daily HTML');
  assert.ok(fit.minWidth >= 1400, `the widened tape keeps a min-width covering its columns (saw ${fit.minWidth}px)`);
  const { table } = dailyTapeHtmlParts(rendered.html);
  assert.match(table, /class="status status-warn">unavailable</, 'the widest status cell renders inside the budgeted column');
  assert.match(table, /class="time">\d{4}-\d{2}-\d{2}[T ]/, 'the timestamp cells render inside the budgeted column');
});

test('the daily HTML prior-close and bar cells use value and provenance spans while retaining every required field (H4)', () => {
  const rendered = renderArtifact(makeArtifact());
  const { rows } = dailyTapeHtmlParts(rendered.html);
  const sp = tapeRowByInstrument(rows, 'S&P 500');
  assert.ok(sp, 'the S&P 500 row renders in the HTML tape');
  assert.equal(sp.length, 10, 'the HTML tape row has ten cells');
  assert.match(rendered.html, /class="status status-ok">open</, 'the status cell keeps its status class');

  const prior = structuredCellParts(sp[4]);
  assert.equal(prior.value, '99.00', 'the prior close value is the primary line');
  assert.ok(prior.provenance.includes('Example Market Data'), 'the prior provenance carries the source');
  assert.ok(prior.provenance.includes('pub 2026-12-08T14:00:00+08:00'), 'the prior provenance carries pub time');
  assert.ok(prior.provenance.includes('as of 2026-12-08T15:00:00+08:00'), 'the prior provenance carries as-of time');

  const bar = structuredCellParts(sp[6]);
  assert.equal(bar.value, '2', 'the bar value is the primary line');
  for (const required of [
    'Example Market Data tape series',
    'Example Market Data',
    'pub 2026-12-09T14:00:00+08:00',
    'as of 2026-12-09T15:00:00+08:00',
  ]) {
    assert.ok(bar.provenance.includes(required), `the bar provenance carries ${required}`);
  }

  assert.equal(cellText(sp[7]), 'Example Market Data', 'the row keeps its Source column');
  assert.equal(cellText(sp[8]), '2026-12-09T15:00:00+08:00', 'the row keeps its Published column');
  assert.equal(cellText(sp[9]), '2026-12-09T15:00:00+08:00', 'the row keeps its As of column');

  const copper = tapeRowByInstrument(rows, 'copper');
  assert.ok(copper, 'the unavailable copper row renders');
  for (let index = 2; index < 10; index += 1) {
    assert.equal(cellText(copper[index]), '—', `the unavailable row cell ${index} is a dash`);
  }
  assert.ok(!copper.join('').includes('cell-prov'), 'the unavailable row carries no provenance spans');

  const hostileSeries = 'Series <b> & ' + 'S'.repeat(300);
  const base = makeArtifact();
  const hostileRow = {
    instrument: 'S&P 500',
    status: 'open',
    value: 200,
    source: 'Quote <Data> & Co',
    publicationTime: '2026-12-09 15:00 ' + 'p'.repeat(300),
    asOf: '2026-12-09 15:00 ' + 'q'.repeat(300),
    series: hostileSeries,
    priorClose: {
      value: 100,
      source: 'Prior <Data> & Co',
      publicationTime: '2026-12-08 14:00 ' + 'x'.repeat(300),
      asOf: '2026-12-08 15:00 ' + 'y'.repeat(300),
      series: hostileSeries,
    },
    normalRange: 20,
    normalRangeSource: 'Bar <Data> & Co',
    normalRangePublicationTime: '2026-12-09 14:00 ' + 'u'.repeat(300),
    normalRangeAsOf: '2026-12-09 15:00 ' + 'v'.repeat(300),
  };
  const hostile = renderArtifact({
    ...base,
    marketSummary: base.marketSummary.map((row) =>
      row.instrument === 'S&P 500' ? hostileRow : row,
    ),
  });
  const { table } = dailyTapeHtmlParts(hostile.html);
  assert.ok(!table.includes('<Data>'), 'the provenance source is HTML-escaped');
  assert.ok(!table.includes('<b>'), 'the provenance series is HTML-escaped');
  assert.ok(table.includes('Prior &lt;Data&gt; &amp; Co'), 'the escaped prior source stays visible');
  assert.ok(table.includes('Series &lt;b&gt; &amp;'), 'the escaped series stays visible');
  for (const payload of ['x', 'y', 'u', 'v', 'p', 'q', 'S']) {
    assert.ok(!table.includes(payload.repeat(64)), `the ${payload} label/time payload is bounded`);
  }
});

test('the daily HTML provenance shows an equal publication/as-of time once and the legend explains it is both (H4)', () => {
  const rendered = renderArtifact(
    makeArtifact({
      marketSummary: tapeSummaryRows({
        'S&P 500': {
          status: 'open',
          value: 200,
          priorClose: {
            value: 140,
            source: 'Example Market Data',
            publicationTime: '2026-12-08T15:00:00+08:00',
            asOf: '2026-12-08T15:00:00+08:00',
            series: 'Example Market Data S&P 500 daily closes',
          },
          normalRange: 20,
          normalRangeSource: 'Example Market Data',
          normalRangePublicationTime: '2026-12-09T15:00:00+08:00',
          normalRangeAsOf: '2026-12-09T15:00:00+08:00',
          series: 'Example Market Data S&P 500 daily closes',
        },
      }),
    }),
  );
  const { rows } = dailyTapeHtmlParts(rendered.html);
  const sp = tapeRowByInstrument(rows, 'S&P 500');
  assert.ok(sp, 'the S&P 500 row renders');
  const prior = structuredCellParts(sp[4]);
  const bar = structuredCellParts(sp[6]);
  const occurrences = (text, token) => text.split(token).length - 1;

  assert.equal(
    occurrences(prior.provenance, '2026-12-08T15:00:00+08:00'),
    1,
    'the equal prior publication/as-of time appears once',
  );
  assert.ok(prior.provenance.includes('Example Market Data'), 'the prior provenance keeps the source');
  assert.doesNotMatch(prior.provenance, /as of/i, 'the equal prior time is not repeated as an as-of field');

  assert.equal(
    occurrences(bar.provenance, '2026-12-09T15:00:00+08:00'),
    1,
    'the equal bar publication/as-of time appears once',
  );
  assert.ok(
    bar.provenance.includes('Example Market Data S&P 500 daily closes'),
    'the bar provenance keeps the named series',
  );
  assert.ok(bar.provenance.includes('Example Market Data'), 'the bar provenance keeps the source');
  assert.doesNotMatch(bar.provenance, /as of/i, 'the equal bar time is not repeated as an as-of field');

  const legend = cellText(rendered.html.match(/<p class="tape-legend">([\s\S]*?)<\/p>/)[1]);
  assert.match(legend, /pub equals as-of[^.]*both/i, 'the legend explains the single time is both');
});

test('a selected item renders its derived context with a range position or last-changed date (D7)', () => {
  const context = {
    label: 'S&P 500',
    level: 150,
    range: { window: '60-day', low: 100, high: 300 },
    source: 'Example Market Data',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
  };
  const rendered = renderArtifact(
    makeArtifact({ items: [urlItem('https://example.com/a', { context })] }),
  );
  const line = rendered.markdown.split('\n').find((candidate) => /^- Context \(derived\):/.test(candidate));
  assert.ok(line, 'the item carries a Context (derived) line');
  assert.match(line, /25(?:\.0+)?%/, 'the range position is derived as (level - low) / (high - low)');
  assert.match(line, /S&P 500/);
  assert.match(line, /150/);
  assert.match(line, /Example Market Data/);
  assert.match(line, /2026-12-09T15:00:00\+08:00|2026-12-09 15:00/);
  assert.match(rendered.html, /Context \(derived\)/);
  assert.match(rendered.html, /25(?:\.0+)?%/);

  const changedContext = {
    label: 'Fed funds target upper bound',
    level: 4.5,
    changedAt: '2026-11-07',
    source: 'Federal Reserve',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
  };
  const changed = renderArtifact(
    makeArtifact({ items: [urlItem('https://example.com/a', { context: changedContext })] }),
  );
  const changedLine = changed.markdown
    .split('\n')
    .find((candidate) => /^- Context \(derived\):/.test(candidate));
  assert.ok(changedLine, 'a changed-at context renders');
  assert.match(changedLine, /2026-11-07/, 'the last-changed date is shown');
  assert.match(changedLine, /Fed funds target upper bound/);
  assert.match(changedLine, /4\.5/);

  for (const badContext of [
    undefined,
    {},
    { label: 'S&P 500', level: 150, range: { window: '60-day', low: 300, high: 100 }, source: 'Example Market Data', publicationTime: '2026-12-09T15:00:00+08:00', asOf: '2026-12-09T15:00:00+08:00' },
    { label: 'S&P 500', level: 150, range: { window: '60-day', low: 100, high: 300 }, source: '', publicationTime: '2026-12-09T15:00:00+08:00', asOf: '2026-12-09T15:00:00+08:00' },
    { label: 'Fed funds target upper bound', level: 4.5, changedAt: 'not-a-date', source: 'Federal Reserve', publicationTime: '2026-12-09T15:00:00+08:00', asOf: '2026-12-09T15:00:00+08:00' },
  ]) {
    const item = urlItem('https://example.com/a');
    if (badContext === undefined) delete item.context;
    else item.context = badContext;
    assert.throws(
      () => renderArtifact(makeArtifact({ items: [item] })),
      TypeError,
      `an item context ${JSON.stringify(badContext)} is refused`,
    );
  }
});

test('the daily Market summary states a conflict or a corroboration once per row (D6)', () => {
  const priorFor = (series) => ({
    value: 140,
    source: 'Example Market Data',
    publicationTime: '2026-12-08T14:00:00+08:00',
    asOf: '2026-12-08T15:00:00+08:00',
    series,
  });
  const rendered = renderArtifact(
    makeArtifact({
      marketSummary: tapeSummaryRows({
        'S&P 500': {
          status: 'open',
          value: 200,
          priorClose: priorFor('Example Market Data S&P 500 daily closes'),
          normalRange: 20,
          normalRangeSource: 'Example Market Data',
          normalRangeAsOf: '2026-12-11T14:00:00+08:00',
          normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
          series: 'Example Market Data S&P 500 daily closes',
          conflict: {
            ambiguous: true,
            readings: [
              {
                value: 150,
                source: 'Other Wire',
                publicationTime: '2026-12-09T15:00:00+08:00',
                asOf: '2026-12-09T15:00:00+08:00',
              },
            ],
          },
        },
        gold: {
          status: 'open',
          value: 200,
          priorClose: priorFor('Example Market Data gold daily closes'),
          normalRange: 20,
          normalRangeSource: 'Example Market Data',
          normalRangeAsOf: '2026-12-11T14:00:00+08:00',
          normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
          series: 'Example Market Data gold daily closes',
          conflict: {
            ambiguous: false,
            readings: [
              {
                value: 205,
                source: 'Second Wire',
                publicationTime: '2026-12-09T15:00:00+08:00',
                asOf: '2026-12-09T15:00:00+08:00',
              },
            ],
          },
        },
      }),
    }),
  );

  const lines = rendered.markdown.split('\n');
  const marketStart = lines.indexOf('## Market summary');
  const marketEnd = lines.indexOf('## Selected items');
  const section = lines.slice(marketStart, marketEnd);
  const conflicts = section.filter((candidate) => /^- Conflict:/.test(candidate));
  const corroborations = section.filter((candidate) => /^- Corroboration:/.test(candidate));
  assert.equal(conflicts.length, 1, 'one Conflict line appears in Market summary for the ambiguous row');
  assert.match(conflicts[0], /S&P 500/);
  assert.match(conflicts[0], /primary/i);
  assert.match(conflicts[0], /\bvs\.?\b/i);
  assert.match(conflicts[0], /marked ambiguous and held out from selection until resolved\./);
  assert.match(conflicts[0], /200/);
  assert.match(conflicts[0], /150/);
  assert.match(conflicts[0], /Other Wire/);

  assert.equal(corroborations.length, 1, 'one Corroboration line appears for the non-ambiguous row');
  assert.match(corroborations[0], /gold/);
  assert.match(corroborations[0], /Second Wire/);
  assert.doesNotMatch(corroborations[0], /marked ambiguous/i);

  assert.match(rendered.html, /Conflict:/);
  assert.match(rendered.html, /marked ambiguous and held out from selection until resolved\./);
  assert.match(rendered.html, /Corroboration:/);
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the conflict artifact passes the daily gate');
});

test('conflict and corroboration labels are escaped and bounded (D6)', () => {
  const prior = {
    value: 140,
    source: 'Example Market Data',
    publicationTime: '2026-12-08T14:00:00+08:00',
    asOf: '2026-12-08T15:00:00+08:00',
    series: 'Example Market Data S&P 500 daily closes',
  };
  const rowWith = (sourceValue) => ({
    status: 'open',
    value: 200,
    priorClose: prior,
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00',
    normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
    series: 'Example Market Data S&P 500 daily closes',
    conflict: {
      ambiguous: true,
      readings: [
        {
          value: 150,
          source: sourceValue,
          publicationTime: '2026-12-09T15:00:00+08:00',
          asOf: '2026-12-09T15:00:00+08:00',
        },
      ],
    },
  });

  const hostile = renderArtifact(
    makeArtifact({ marketSummary: tapeSummaryRows({ 'S&P 500': rowWith('[x](javascript:alert(1))') }) }),
  );
  assert.doesNotMatch(hostile.markdown, /\]\(javascript:/i, 'a conflict label forms no Markdown link');
  assert.doesNotMatch(hostile.html, /href\s*=\s*["']\s*javascript:/i);

  const longLabel = 'Other Wire ' + 'x'.repeat(5000);
  const longRendered = renderArtifact(
    makeArtifact({ marketSummary: tapeSummaryRows({ 'S&P 500': rowWith(longLabel) }) }),
  );
  const conflictLine = longRendered.markdown
    .split('\n')
    .find((candidate) => /^- Conflict:/.test(candidate));
  assert.ok(conflictLine, 'the conflict line renders');
  assert.ok(conflictLine.length <= 1000, `the conflict line is bounded (saw ${conflictLine.length} chars)`);
  assert.ok(!conflictLine.includes('x'.repeat(64)), 'the long label payload is not echoed');
  assert.match(conflictLine, /Other Wire/, 'the short label prefix stays visible');
});


test('long timestamps in daily tape rows and items render bounded, while valid timestamps render as before (D7)', () => {
  const longPublished = '2026-12-09T15:00:00+08:00 ' + 'x'.repeat(5000);
  const longAsOf = '2026-12-09T15:00:00+08:00 ' + 'y'.repeat(5000);
  const base = makeArtifact({
    items: [urlItem('https://example.com/a')],
  });
  const mutated = {
    ...base,
    marketSummary: base.marketSummary.map((row) =>
      row.instrument === 'S&P 500'
        ? { ...row, publicationTime: longPublished, asOf: longAsOf }
        : row,
    ),
    items: base.items.map((item) => ({
      ...item,
      publicationTime: longPublished,
      asOf: longAsOf,
    })),
  };
  const rendered = renderArtifact(mutated);

  for (const [label, text] of [
    ['Markdown', rendered.markdown],
    ['HTML', rendered.html],
  ]) {
    assert.ok(!text.includes('x'.repeat(64)), `${label} does not echo the long publicationTime`);
    assert.ok(!text.includes('y'.repeat(64)), `${label} does not echo the long asOf`);
    assert.ok(text.includes('2026-12-09T15:00:00+08:00'), `${label} keeps the short timestamp prefix visible`);
  }

  const rowLine = rendered.markdown.split('\n').find((line) => line.startsWith('| S&P 500 |'));
  assert.ok(rowLine, 'the tape row renders');
  assert.ok(rowLine.length <= 1000, `the tape row line is bounded (saw ${rowLine.length} chars)`);
  for (const prefix of ['- Published:', '- As of:']) {
    const line = rendered.markdown.split('\n').find((candidate) => candidate.startsWith(prefix));
    assert.ok(line, `the item ${prefix} line renders`);
    assert.ok(line.length <= 500, `the item ${prefix} line is bounded (saw ${line.length} chars)`);
    assert.match(line, /2026-12-09T15:00:00\+08:00/, `the item ${prefix} line keeps the short prefix`);
  }

  // Valid timestamps still render exactly as before.
  const valid = renderArtifact(makeArtifact({ generatedAt: '2026-12-09 20:00 (Asia/Shanghai)' }));
  assert.ok(valid.markdown.includes('2026-12-09T15:00:00+08:00'), 'a valid tape timestamp renders in full');
  assert.ok(valid.html.includes('2026-12-09T15:00:00+08:00'), 'a valid tape timestamp renders in HTML');
});

test('invalid cadence and carry deferred render errors are bounded (D7)', () => {
  const longString = 'x'.repeat(5000);
  const longObject = { toString: () => 'y'.repeat(5000) };

  for (const cadence of [longString, longObject]) {
    assert.throws(
      () => renderArtifact(makeArtifact({ cadence })),
      (error) => {
        assert.ok(error instanceof TypeError, 'an invalid cadence throws a TypeError');
        const message = String(error.message);
        assert.ok(message.length <= 200, `cadence message bounded (saw ${message.length} chars)`);
        assert.ok(!/x{64,}/.test(message), 'the long string cadence is not echoed');
        assert.ok(!/y{64,}/.test(message), 'the long toString cadence is not echoed');
        return true;
      },
    );
  }
  assert.throws(
    () => renderArtifact(makeArtifact({ cadence: 'hourly' })),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(String(error.message), /hourly/, 'a short invalid cadence is still named');
      return true;
    },
  );

  for (const deferred of [longString, longObject]) {
    assert.throws(
      () =>
        renderArtifact(
          makeArtifact({ carry: { count: 0, items: [], deferred } }),
        ),
      (error) => {
        assert.ok(error instanceof TypeError, 'an invalid deferred count throws a TypeError');
        const message = String(error.message);
        assert.ok(message.length <= 200, `deferred message bounded (saw ${message.length} chars)`);
        assert.ok(!/x{64,}/.test(message), 'the long string deferred value is not echoed');
        assert.ok(!/y{64,}/.test(message), 'the long toString deferred value is not echoed');
        return true;
      },
    );
  }
  assert.throws(
    () =>
      renderArtifact(makeArtifact({ carry: { count: 0, items: [], deferred: 'two' } })),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(String(error.message), /two/, 'a short invalid deferred value is still named');
      return true;
    },
  );
});

test('flat and out-of-range item contexts render at/above/below, and a zero normal range renders a dash ratio (ADV-5)', () => {
  const baseContext = {
    label: 'S&P 500',
    source: 'Example Market Data',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
  };
  const contextLine = (context) => {
    const rendered = renderArtifact(
      makeArtifact({ items: [urlItem('https://example.com/a', { context })] }),
    );
    return rendered.markdown.split('\n').find((line) => /^- Context \(derived\):/.test(line));
  };

  const flatAt = contextLine({
    ...baseContext,
    level: 100,
    range: { window: '60-day', low: 100, high: 100 },
  });
  assert.ok(flatAt, 'a flat range renders');
  assert.match(flatAt, /\bat\b[^;]*range/i, 'a flat range at its level renders at the range');

  const flatAbove = contextLine({
    ...baseContext,
    level: 150,
    range: { window: '60-day', low: 100, high: 100 },
  });
  assert.match(flatAbove, /\babove\b[^;]*range/i, 'a flat range above its level renders above the range');

  const flatBelow = contextLine({
    ...baseContext,
    level: 50,
    range: { window: '60-day', low: 100, high: 100 },
  });
  assert.match(flatBelow, /\bbelow\b[^;]*range/i, 'a flat range below its level renders below the range');

  const aboveRange = contextLine({
    ...baseContext,
    level: 400,
    range: { window: '60-day', low: 100, high: 300 },
  });
  assert.match(aboveRange, /above/i, 'a level above the range is named above');
  assert.match(aboveRange, /150(?:\.0+)?%/, 'the out-of-range position is shown with its percentage');

  const belowRange = contextLine({
    ...baseContext,
    level: 0,
    range: { window: '60-day', low: 100, high: 300 },
  });
  assert.match(belowRange, /below/i, 'a level below the range is named below');
  assert.match(belowRange, /-?50(?:\.0+)?%/, 'the out-of-range position is shown with its percentage');

  // A zero-width normal range row renders the ratio as a dash with the moved flag.
  const series = 'Example Market Data policy rate series';
  const zeroRow = (value) => ({
    status: 'open',
    value,
    series,
    priorClose: {
      value: 4.5,
      source: 'Example Market Data',
      publicationTime: '2026-12-08T14:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series,
    },
    normalRange: 0,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-11T14:00:00+08:00',
    normalRangePublicationTime: '2026-12-11T13:00:00+08:00',
  });
  const rendered = renderArtifact(
    makeArtifact({
      marketSummary: tapeSummaryRows({
        'Fed funds target upper bound': zeroRow(4.5),
      }),
    }),
  );
  const lines = rendered.markdown.split('\n');
  const header = lines.find(
    (line) => line.startsWith('| Instrument |') && line.includes('Change (derived)'),
  );
  const headers = header.split('|').slice(1, -1).map((cell) => cell.trim());
  const row = lines.find((line) => line.startsWith('| Fed funds target upper bound |'));
  assert.ok(row, 'the zero-range row renders');
  const cells = row.split('|').slice(1, -1).map((cell) => cell.trim());
  const byName = Object.fromEntries(headers.map((heading, index) => [heading, cells[index]]));
  assert.match(
    byName['Normal-range ratio / moved (derived)'],
    /—/,
    'the ratio renders as a dash for a zero range',
  );
  assert.match(byName['Normal-range ratio / moved (derived)'], /not moved/);
  assert.match(byName['Normal-range bar (series, source, as of)'], /^0\b/);
});

test('a 40-character repeated label is preserved while over-limit floods are bounded (ADV2-9)', () => {
  const forty = 'A'.repeat(40);
  const fortyRendered = renderArtifact(
    makeArtifact({ marketSummary: tapeSummaryRows({ 'S&P 500': { source: forty } }) }),
  );
  const fortyRow = fortyRendered.markdown.split('\n').find((line) => line.startsWith('| S&P 500 |'));
  assert.ok(fortyRow.includes(forty), 'a 40-char label within the cap is preserved unchanged');

  const flood = 'B'.repeat(200);
  const floodRendered = renderArtifact(
    makeArtifact({ marketSummary: tapeSummaryRows({ 'S&P 500': { source: flood } }) }),
  );
  const floodRow = floodRendered.markdown.split('\n').find((line) => line.startsWith('| S&P 500 |'));
  assert.ok(!floodRow.includes('B'.repeat(64)), 'an over-limit repeated run is bounded');
  assert.ok(floodRow.includes('BBBB'), 'a short prefix stays visible');
});

test('daily item and carry labels are bounded while content fields stay full (ADV3-3)', () => {
  const label = (ch) => ch.repeat(2000);
  const content = (ch) => ch.repeat(300);
  const item = {
    ...urlItem('https://example.com/a', {
      headline: content('H'),
      whatChanged: content('W'),
      channel: content('C'),
      reactingActors: content('R'),
      affected: content('A'),
      domain: label('Z'),
      status: label('S'),
      spineConcept: label('P'),
      followsUp: label('F'),
      primary: { outlet: label('O'), url: 'https://example.com/a' },
      corroboration: [{ outlet: label('O'), url: 'https://example.com/b' }],
      figures: [
        {
          label: 'S&P 500',
          value: 5123.45,
          unit: 'points',
          source: label('G'),
          publicationTime: '2026-12-09T15:00:00+08:00',
          asOf: '2026-12-09T15:00:00+08:00',
        },
      ],
    }),
  };
  const rendered = renderArtifact(
    makeArtifact({
      items: [item],
      carry: { count: 1, items: [label('K')], deferred: 0 },
    }),
  );
  for (const [name, text] of [['Markdown', rendered.markdown], ['HTML', rendered.html]]) {
    for (const ch of ['Z', 'S', 'P', 'F', 'O', 'G', 'K']) {
      assert.ok(!text.includes(ch.repeat(64)), `${name}: the ${ch} label is bounded`);
    }
    for (const [field, ch] of [['headline', 'H'], ['whatChanged', 'W'], ['channel', 'C'], ['reactingActors', 'R'], ['affected', 'A']]) {
      assert.ok(text.includes(content(ch)), `${name}: ${field} content stays full`);
    }
    assert.ok(text.includes('ZZZZ'), `${name}: a short label prefix stays visible`);
  }
});

test('daily item, figure and context placeholder sources are refused with a bounded TypeError naming the item (ADV5-2)', () => {
  for (const placeholder of ['—', 'N/A', 'none', 'unknown', 'TBD', 'no source']) {
    const base = makeArtifact({
      items: [
        urlItem('https://example.com/a', {
          headline: 'Item headline',
          figures: [
            {
              label: 'S&P 500',
              value: 5123.45,
              unit: 'points',
              source: 'Example Market Data',
              publicationTime: '2026-12-09T15:00:00+08:00',
              asOf: '2026-12-09T15:00:00+08:00',
            },
          ],
        }),
      ],
    });
    const variants = [
      ['outlet', { primary: { outlet: placeholder, url: 'https://example.com/a' } }],
      ['corroboration outlet', { corroboration: [{ outlet: placeholder, url: 'https://example.com/b' }] }],
      ['figure source', { figures: [{ ...base.items[0].figures[0], source: placeholder }] }],
      ['context source', { context: { ...base.items[0].context, source: placeholder } }],
    ];
    for (const [label, overrides] of variants) {
      const item = { ...base.items[0], ...overrides };
      assert.throws(
        () => renderArtifact({ ...base, items: [item] }),
        (error) => {
          assert.ok(error instanceof TypeError, `${label} ${placeholder}: throws TypeError`);
          assert.match(String(error.message), /Item headline/, `${label}: names the item`);
          assert.ok(String(error.message).length <= 300, `${label}: message bounded`);
          return true;
        },
      );
    }
  }
});

test('daily unavailable rows render dashes, a missing primary or a dash-leading outlet is refused (ADV6-1, ADV6-2, ADV6-3)', () => {
  const base = makeArtifact();
  const supplied = tapeSummaryRows();
  const unavailable = tapeRow({
    instrument: 'S&P 500',
    status: 'unavailable',
    source: 'N/A',
  });
  const withUnavailable = {
    ...base,
    marketSummary: base.marketSummary.map((row) =>
      row.instrument === 'S&P 500' ? unavailable : row,
    ),
  };
  void supplied;
  const rendered = renderArtifact(withUnavailable);
  const row = rendered.markdown.split('\n').find((line) => line.startsWith('| S&P 500 |'));
  assert.ok(row, 'the unavailable row renders');
  assert.match(row, /\| S&P 500 \| unavailable \| — \|/, 'the unavailable row shows unavailable and dashes');
  assert.ok(!row.includes('N/A'), 'the supplied unavailable source is not echoed');
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the unavailable daily artifact passes the gate');
  const available = renderArtifact(makeArtifact());
  const availableRow = available.markdown.split('\n').find((line) => line.startsWith('| S&P 500 |'));
  assert.match(availableRow, /Example Market Data/, 'an available row still renders its source');

  // Missing primary is refused with a bounded TypeError naming the item.
  const noPrimary = { ...urlItem('https://example.com/a'), headline: 'No primary item', primary: undefined, corroboration: [] };
  assert.throws(
    () => renderArtifact(makeArtifact({ items: [noPrimary] })),
    (error) => {
      assert.ok(error instanceof TypeError, 'an item with no primary throws a TypeError');
      assert.match(String(error.message), /No primary item/, 'the error names the item');
      assert.ok(String(error.message).length <= 300, 'the message is bounded');
      return true;
    },
  );
  assert.throws(
    () => createItem({ id: 'dev-none', headline: 'No reports item', domain: 'global_markets' }),
    TypeError,
    'createItem without reports is refused',
  );

  // Dash-leading outlets are refused by the renderer; ordinary outlets pass.
  for (const outlet of ['—https://ok.example/1', '-https://ok.example/1', '—Example Wire']) {
    assert.throws(
      () => renderArtifact(makeArtifact({ items: [urlItem('https://example.com/a', { primary: { outlet, url: 'https://example.com/a' } })] })),
      (error) => {
        assert.ok(error instanceof TypeError, `outlet ${outlet}: throws TypeError`);
        assert.ok(String(error.message).length <= 300, 'the message is bounded');
        return true;
      },
    );
  }
  for (const outlet of ['N/A Corp', 'Example Wire', 'Example Wire (research)']) {
    const control = renderArtifact(
      makeArtifact({ items: [urlItem('https://example.com/a', { primary: { outlet, url: 'https://example.com/a' } })] }),
    );
    assert.ok(control.markdown.includes('Source:'), `${outlet}: renders its Source line`);
  }
});

test('a raw unavailable row carrying a conflict renders no conflict lines and passes the gate (ADV6-1)', () => {
  const base = makeArtifact();
  const rawUnavailable = {
    instrument: 'copper',
    status: 'unavailable',
    value: null,
    source: null,
    publicationTime: null,
    asOf: null,
    conflict: {
      ambiguous: true,
      readings: [
        {
          value: 4.2,
          source: 'Other Wire',
          publicationTime: '2026-12-09T15:00:00+08:00',
          asOf: '2026-12-09T16:00:00+08:00',
        },
      ],
    },
  };
  const artifact = {
    ...base,
    marketSummary: base.marketSummary.map((row) =>
      row.instrument === 'copper' ? rawUnavailable : row,
    ),
  };
  let rendered = null;
  try {
    rendered = renderArtifact(artifact);
  } catch (error) {
    assert.ok(error instanceof TypeError, 'if the renderer refuses the row it throws a TypeError');
    assert.ok(String(error.message).length <= 200, 'the refusal message is bounded');
    return;
  }
  assert.doesNotMatch(rendered.markdown, /^- (?:Conflict|Corroboration):/m, 'no Conflict/Corroboration line renders');
  assert.doesNotMatch(rendered.html, /Conflict:|Corroboration:/, 'no conflict wording appears in HTML');
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the rendered artifact passes the gate');
});

test('placeholder and dash-leading sources are refused by the item/figure constructors and the policy-level renderer (ADV7-1, ADV7-3)', () => {
  for (const outlet of ['—https://ok.example/1', '-Example', 'N/A', 'unknown', 'no source']) {
    assert.throws(
      () => createItem({ id: 'dev-x', headline: 'Item', domain: 'global_markets', reports: [wireReport({ outlet })] }),
      (error) => {
        assert.ok(error instanceof TypeError, `outlet ${outlet}: createItem throws`);
        assert.ok(String(error.message).length <= 300, 'the message is bounded');
        return true;
      },
    );
  }
  for (const source of ['N/A', '—x', '-x', 'no source']) {
    assert.throws(
      () => createFigure({ label: 'L', value: 1, unit: 'u', source, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' }),
      TypeError,
      `figure source ${source}: createFigure throws`,
    );
  }
  for (const outlet of ['Example Market Data', 'N/A Corp', 'Example Wire (research)']) {
    const item = createItem({ id: 'dev-ok', headline: 'Ok', domain: 'global_markets', reports: [wireReport({ outlet })] });
    assert.equal(item.primary.outlet, outlet, `createItem accepts the legitimate outlet "${outlet}"`);
  }
  const figure = createFigure({ label: 'L', value: 1, unit: 'u', source: 'N/A Corp', publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' });
  assert.equal(figure.source, 'N/A Corp', 'createFigure accepts a legitimate source');

  // The renderer requires a digit in a policy-rate level.
  for (const level of ['two per cent', 'unchanged']) {
    const context = { ...DEFAULT_CONTEXT, label: 'Fed funds target upper bound', level, range: undefined, changedAt: '2026-06-12' };
    [context.range, context.range].forEach((v) => v);
    delete context.range;
    assert.throws(
      () => renderArtifact(makeArtifact({ items: [urlItem('https://example.com/a', { context })] })),
      (error) => {
        assert.ok(error instanceof TypeError, `policy level "${level}" throws a TypeError`);
        assert.ok(String(error.message).length <= 300, 'the message is bounded');
        return true;
      },
    );
  }
  const numericContext = { ...DEFAULT_CONTEXT, label: 'Fed funds target upper bound', level: '4.50 per cent', changedAt: '2026-06-12' };
  delete numericContext.range;
  const ok = renderArtifact(makeArtifact({ items: [urlItem('https://example.com/a', { context: numericContext })] }));
  assert.match(ok.markdown, /4\.50 per cent/, 'a numeric policy level still renders');
});

test('the renderer refuses a recorded-placeholder policy level phrase with a bounded TypeError (not recorded)', () => {
  for (const level of ['not recorded 4.50', 'not.recorded 4.50']) {
    const context = {
      ...DEFAULT_CONTEXT,
      label: 'Bank of England Bank Rate',
      level,
      changedAt: '2026-06-12',
    };
    delete context.range;
    assert.throws(
      () => renderArtifact(makeArtifact({ items: [urlItem('https://example.com/a', { context })] })),
      (error) => {
        assert.ok(error instanceof TypeError, `level "${level}": throws a TypeError`);
        assert.match(String(error.message), /Bank of England Bank Rate|Item|headline/i, 'the message names the item/context');
        assert.ok(String(error.message).length <= 300, 'the message is bounded');
        return true;
      },
    );
  }
  const valid = { ...DEFAULT_CONTEXT, label: 'Bank of England Bank Rate', level: '4.75', changedAt: '2026-06-12' };
  delete valid.range;
  const rendered = renderArtifact(makeArtifact({ items: [urlItem('https://example.com/a', { context: valid })] }));
  assert.match(rendered.markdown, /Bank of England Bank Rate 4\.75/, 'a valid policy level still renders');
});

test('punctuation-glued placeholder sources are refused by tapeRow, createFigure, createItem and the renderer (source variants)', () => {
  const series = 'Example Market Data S&P 500 daily closes';
  const referenceRow = (overrides = {}) => ({
    instrument: 'S&P 500',
    status: 'open',
    value: 5123.45,
    source: 'Example Market Data',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
    series,
    priorClose: {
      value: 5090,
      source: 'Example Market Data',
      publicationTime: '2026-12-08T14:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series,
    },
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
    ...overrides,
  });
  for (const bad of ['not.recorded', 'no.source', 'not_recorded', 'not,recorded', 'not/recorded', 'not—recorded']) {
    assert.throws(
      () => tapeRow(referenceRow({ source: bad })),
      (error) => {
        assert.ok(error instanceof TypeError, `tapeRow source ${bad}: throws`);
        assert.match(String(error.message), /S&P 500/);
        assert.ok(String(error.message).length <= 200);
        return true;
      },
    );
    assert.throws(
      () => createFigure({ label: 'L', value: 1, unit: 'u', source: bad, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' }),
      TypeError,
      `createFigure source ${bad}: throws`,
    );
    assert.throws(
      () => createItem({ id: 'dev-x', headline: 'Item', domain: 'global_markets', reports: [wireReport({ outlet: bad })] }),
      TypeError,
      `createItem outlet ${bad}: throws`,
    );
  }
  for (const bad of ['not recorded', 'not-recorded', 'N.A.', 'N/A']) {
    assert.throws(() => tapeRow(referenceRow({ source: bad })), TypeError, `tapeRow source "${bad}" still refused`);
    assert.throws(
      () => createItem({ id: 'dev-x', headline: 'Item', domain: 'global_markets', reports: [wireReport({ outlet: bad })] }),
      TypeError,
      `createItem outlet "${bad}" still refused`,
    );
  }

  // The renderer refuses a mutated tape row source with a bounded TypeError.
  const base = makeArtifact();
  const mutated = {
    ...base,
    marketSummary: base.marketSummary.map((row) =>
      row.instrument === 'S&P 500' ? { ...row, source: 'not.recorded' } : row,
    ),
  };
  assert.throws(
    () => renderArtifact(mutated),
    (error) => {
      assert.ok(error instanceof TypeError, 'the renderer throws for a punctuation-glued tape source');
      assert.match(String(error.message), /S&P 500/);
      assert.ok(String(error.message).length <= 200);
      return true;
    },
  );
  for (const good of ['N.A. Corp', 'Example Market Data', 'Example Wire (research)']) {
    const row = tapeRow(referenceRow({ source: good }));
    assert.equal(row.source, good, `tapeRow accepts "${good}"`);
    const item = createItem({ id: 'dev-ok', headline: 'Ok', domain: 'global_markets', reports: [wireReport({ outlet: good })] });
    assert.equal(item.primary.outlet, good, `createItem accepts "${good}"`);
    const figure = createFigure({ label: 'L', value: 1, unit: 'u', source: good, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' });
    assert.equal(figure.source, good, `createFigure accepts "${good}"`);
  }
});

test('NA 2 / N.A. 2 sources are refused by builders while NA Corp is accepted (NA sources)', () => {
  const series = 'Example Market Data S&P 500 daily closes';
  const referenceRow = (overrides = {}) => ({
    instrument: 'S&P 500',
    status: 'open',
    value: 5123.45,
    source: 'Example Market Data',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
    series,
    priorClose: {
      value: 5090,
      source: 'Example Market Data',
      publicationTime: '2026-12-08T14:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series,
    },
    normalRange: 20,
    normalRangeSource: 'Example Market Data',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
    ...overrides,
  });
  for (const bad of ['NA 2', 'N.A. 2']) {
    assert.throws(
      () => tapeRow(referenceRow({ source: bad })),
      (error) => {
        assert.ok(error instanceof TypeError, `tapeRow source ${bad}: throws`);
        assert.match(String(error.message), /S&P 500/);
        assert.ok(String(error.message).length <= 200);
        return true;
      },
    );
    assert.throws(
      () => createFigure({ label: 'L', value: 1, unit: 'u', source: bad, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' }),
      TypeError,
      `createFigure source ${bad}: throws`,
    );
    assert.throws(
      () => createItem({ id: 'dev-x', headline: 'Item', domain: 'global_markets', reports: [wireReport({ outlet: bad })] }),
      TypeError,
      `createItem outlet ${bad}: throws`,
    );
    const base = makeArtifact();
    const mutated = {
      ...base,
      marketSummary: base.marketSummary.map((row) =>
        row.instrument === 'S&P 500' ? { ...row, source: bad } : row,
      ),
    };
    assert.throws(() => renderArtifact(mutated), TypeError, `renderer tape source ${bad}: throws`);
  }
  for (const good of ['NA Corp', 'na Corp', 'NA Research', 'NA Corp Ltd']) {
    assert.equal(tapeRow(referenceRow({ source: good })).source, good, `tapeRow accepts "${good}"`);
    assert.equal(
      createFigure({ label: 'L', value: 1, unit: 'u', source: good, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' }).source,
      good,
      `createFigure accepts "${good}"`,
    );
    assert.equal(
      createItem({ id: 'dev-ok', headline: 'Ok', domain: 'global_markets', reports: [wireReport({ outlet: good })] }).primary.outlet,
      good,
      `createItem accepts "${good}"`,
    );
  }
});

test('renderer and createItem refuse NA-variant sources and em-dash placeholder outlets (ADV8-3, ADV8-4)', () => {
  for (const bad of ['Example N A', 'Example n a', 'Example n_a', 'Example n-a', 'NA2']) {
    assert.throws(
      () => createItem({ id: 'dev-x', headline: 'Item', domain: 'global_markets', reports: [wireReport({ outlet: bad })] }),
      TypeError,
      `createItem outlet ${JSON.stringify(bad)} throws`,
    );
    assert.throws(
      () => createFigure({ label: 'L', value: 1, unit: 'u', source: bad, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' }),
      TypeError,
      `createFigure source ${JSON.stringify(bad)} throws`,
    );
    const base = makeArtifact();
    const mutated = {
      ...base,
      marketSummary: base.marketSummary.map((row) =>
        row.instrument === 'S&P 500' ? { ...row, source: bad } : row,
      ),
    };
    assert.throws(() => renderArtifact(mutated), TypeError, `renderer tape source ${JSON.stringify(bad)} throws`);
  }
  for (const good of ['NA Corp', 'N.A. Corp', 'N/A Corp', 'NA École', 'NA & Co', 'NA Corp2']) {
    assert.equal(
      createItem({ id: 'dev-ok', headline: 'Ok', domain: 'global_markets', reports: [wireReport({ outlet: good })] }).primary.outlet,
      good,
      `createItem accepts ${JSON.stringify(good)}`,
    );
    assert.equal(
      createFigure({ label: 'L', value: 1, unit: 'u', source: good, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' }).source,
      good,
      `createFigure accepts ${JSON.stringify(good)}`,
    );
  }
  for (const badOutlet of ['Example — n/a', 'Example — not recorded']) {
    assert.throws(
      () => createItem({ id: 'dev-x', headline: 'Item', domain: 'global_markets', reports: [wireReport({ outlet: badOutlet })] }),
      TypeError,
      `createItem outlet ${JSON.stringify(badOutlet)} throws`,
    );
  }
});

test('spaced-initial NA variants stay refused by createItem/createFigure while the NA Corp family passes (ADV9-2)', () => {
  for (const bad of ['N A Corp', 'Example N A']) {
    assert.throws(
      () => createItem({ id: 'dev-x', headline: 'Item', domain: 'global_markets', reports: [wireReport({ outlet: bad })] }),
      TypeError,
      `createItem outlet ${JSON.stringify(bad)} throws`,
    );
    assert.throws(
      () => createFigure({ label: 'L', value: 1, unit: 'u', source: bad, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' }),
      TypeError,
      `createFigure source ${JSON.stringify(bad)} throws`,
    );
  }
  for (const good of ['NA Corp', 'N.A. Corp', 'N/A Corp', 'NA École', 'NA & Co', 'NA Corp2']) {
    assert.equal(
      createItem({ id: 'dev-ok', headline: 'Ok', domain: 'global_markets', reports: [wireReport({ outlet: good })] }).primary.outlet,
      good,
      `createItem accepts ${JSON.stringify(good)}`,
    );
    assert.equal(
      createFigure({ label: 'L', value: 1, unit: 'u', source: good, publicationTime: '2026-12-09T06:00:00Z', asOf: '2026-12-09T06:00:00Z' }).source,
      good,
      `createFigure accepts ${JSON.stringify(good)}`,
    );
  }
});

test('a rendered figure with a tiny value 1e-7 passes its own gate (ADV11-1)', () => {
  const item = urlItem('https://example.com/a', {
    figures: [
      createFigure({
        label: 'Tiny rate',
        value: 1e-7,
        unit: 'fraction',
        source: 'Example Market Data',
        publicationTime: '2026-12-09T15:00:00+08:00',
        asOf: '2026-12-09T15:00:00+08:00',
      }),
    ],
  });
  const rendered = renderArtifact(makeArtifact({ items: [item] }));
  assert.ok(rendered.markdown.includes('1e-7'), 'the rendered figure shows the value');
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the rendered 1e-7 figure table passes the gate');
});

test('an over-limit render cadence is bounded with a length placeholder (ADV20-1)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(200)}`;
  assert.throws(
    () => renderArtifact({ cadence: long }),
    (error) => {
      assert.ok(error instanceof TypeError, 'long cadence throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      assert.ok(message.includes(`[value of ${long.length} chars]`), `length placeholder (${message})`);
      return true;
    },
  );
});

test('daily carry.count validation bounds long or hostile values and keeps the cap message (ADV28-1 remaining)', () => {
  const canary = 'CANARY-SECRET-123';
  const long = `${canary}${'A'.repeat(5000 - canary.length)}`;
  const base = makeArtifact();
  const artifactFor = (count) => ({ ...base, carry: { count, items: [], deferred: 0 } });
  assert.throws(
    () => renderArtifact(artifactFor(long)),
    (error) => {
      assert.ok(error instanceof TypeError, 'long carry.count throws TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      assert.ok(message.includes('[value of 5000 chars]'), `length placeholder (${message})`);
      return true;
    },
  );
  assert.throws(
    () => renderArtifact(artifactFor({ toString: () => long })),
    (error) => {
      assert.ok(error instanceof TypeError, 'hostile carry.count throws TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      assert.match(message, /\{\}|\[unprintable\]/, `bounded object representation (${message})`);
      return true;
    },
  );
  assert.throws(
    () => renderArtifact(artifactFor({ toJSON() { throw new Error(long); }, toString: () => long })),
    (error) => {
      assert.ok(error instanceof TypeError, 'unprintable carry.count throws TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(canary), 'canary absent');
      assert.ok(!/A{64}/.test(message), 'no long payload run');
      assert.ok(message.includes('[unprintable]'), `unprintable placeholder (${message})`);
      return true;
    },
  );
  assert.throws(
    () => renderArtifact(artifactFor(6)),
    (error) => {
      assert.ok(error instanceof TypeError, 'carry.count 6 throws TypeError');
      assert.match(String(error.message), /daily carry queue is capped at five, saw 6/, 'cap message unchanged');
      return true;
    },
  );
});

test('the optional incoming carry line renders in Market summary Markdown and HTML (K2)', () => {
  const artifact = makeArtifact({
    carry: {
      count: 2,
      items: ['dev-3', 'dev-4'],
      deferred: 0,
      incoming: { merged: 3, selected: 1 },
    },
  });
  const rendered = renderArtifact(artifact);
  const lines = rendered.markdown.split('\n');
  const marketStart = lines.findIndex((line) => /^## Market summary$/.test(line));
  const marketEnd = lines.findIndex((line) => /^## Selected items$/.test(line));
  assert.ok(marketStart >= 0 && marketEnd > marketStart, 'the Market summary section is present');
  const marketLines = lines.slice(marketStart, marketEnd);
  const incomingLine = marketLines.find((line) => /^Incoming carry queue:/.test(line));
  assert.equal(
    incomingLine,
    'Incoming carry queue: 3 item(s) merged into the ranking; 1 selected in this run.',
    'the incoming line states the shipped sentence inside Market summary',
  );
  const carryLine = marketLines.find((line) => /^Carry queue:/.test(line));
  assert.equal(
    carryLine,
    'Carry queue: 2 item(s) carried from this run (cap five); nothing was deferred.',
    'the existing carry sentence is unchanged',
  );

  const htmlStart = rendered.html.indexOf('<h2>Market summary</h2>');
  const htmlEnd = rendered.html.indexOf('<h2>Selected items</h2>');
  assert.ok(htmlStart >= 0 && htmlEnd > htmlStart, 'the HTML Market summary section is present');
  const htmlMarket = rendered.html.slice(htmlStart, htmlEnd);
  assert.ok(
    htmlMarket.includes('Incoming carry queue: 3 item(s) merged into the ranking; 1 selected in this run.'),
    'HTML renders the shipped incoming carry sentence inside Market summary',
  );
  assert.ok(htmlMarket.includes('Carry queue:'), 'the existing HTML carry sentence is unchanged');
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the rendered incoming line passes the gate');
});

test('no incoming carry line renders when the incoming queue is absent (K2)', () => {
  for (const carry of [
    { count: 0, items: [], deferred: 0 },
    { count: 0, items: [], deferred: 0, incoming: null },
  ]) {
    const rendered = renderArtifact(makeArtifact({ carry }));
    assert.doesNotMatch(rendered.markdown, /Incoming carry queue/i);
    assert.doesNotMatch(rendered.html, /Incoming carry queue/i);
  }
  const withoutCarry = makeArtifact();
  delete withoutCarry.carry;
  const rendered = renderArtifact(withoutCarry);
  assert.doesNotMatch(rendered.markdown, /Incoming carry queue/i);
  assert.doesNotMatch(rendered.html, /Incoming carry queue/i);
});

test('the renderer validates the incoming carry counts and bounds hostile values (K2)', () => {
  const CANARY = 'CANARY-SECRET-123';
  const long = `${CANARY}${'A'.repeat(5000 - CANARY.length)}`;
  const base = makeArtifact();
  const withIncoming = (incoming) => ({
    ...base,
    carry: { count: 0, items: [], deferred: 0, incoming },
  });
  for (const [label, incoming] of [
    ['missing merged', { selected: 0 }],
    ['missing selected', { merged: 1 }],
    ['merged negative', { merged: -1, selected: 0 }],
    ['selected negative', { merged: 1, selected: -1 }],
    ['merged non-integer', { merged: 1.5, selected: 1 }],
    ['selected non-integer', { merged: 2, selected: 0.5 }],
    ['merged string', { merged: '2', selected: 1 }],
    ['selected string', { merged: 2, selected: '1' }],
    ['selected exceeds merged', { merged: 1, selected: 2 }],
    ['array incoming', [1, 2]],
    ['string incoming', 'incoming'],
    ['number incoming', 3],
  ]) {
    assert.throws(
      () => renderArtifact(withIncoming(incoming)),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws TypeError`);
        const message = String(error.message);
        assert.ok(message.length <= 300, `${label}: message bounded (${message.length})`);
        assert.ok(!message.includes(CANARY), `${label}: canary absent`);
        return true;
      },
      label,
    );
  }
  const hostile = { toString: () => long, toJSON: () => { throw new Error(long); } };
  assert.throws(
    () => renderArtifact(withIncoming({ merged: hostile, selected: 0 })),
    (error) => {
      assert.ok(error instanceof TypeError, 'a hostile merged value throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(CANARY), 'canary absent');
      return true;
    },
  );
  const throwing = {};
  Object.defineProperty(throwing, 'merged', {
    enumerable: true,
    get() {
      throw new Error(long);
    },
  });
  assert.throws(
    () => renderArtifact(withIncoming(throwing)),
    (error) => {
      assert.ok(error instanceof TypeError, 'a throwing getter throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(CANARY), 'canary absent');
      return true;
    },
  );
  const hostileCarry = {};
  Object.defineProperty(hostileCarry, 'count', { enumerable: true, get() { return 0; } });
  Object.defineProperty(hostileCarry, 'items', { enumerable: true, get() { return []; } });
  Object.defineProperty(hostileCarry, 'deferred', { enumerable: true, get() { return 0; } });
  Object.defineProperty(hostileCarry, 'incoming', {
    enumerable: true,
    get() {
      throw new Error(long);
    },
  });
  assert.throws(
    () => renderArtifact({ ...base, carry: hostileCarry }),
    (error) => {
      assert.ok(error instanceof TypeError, 'a hostile incoming getter throws a TypeError');
      const message = String(error.message);
      assert.ok(message.length <= 300, `message bounded (${message.length})`);
      assert.ok(!message.includes(CANARY), 'canary absent');
      return true;
    },
  );

  const accepted = renderArtifact(withIncoming({ merged: 6, selected: 6 }));
  assert.match(
    accepted.markdown,
    /Incoming carry queue: 6 item\(s\) merged into the ranking; 6 selected in this run\./,
    'a larger merged count renders the shipped sentence',
  );
  assert.equal(dailyGateAccepts(accepted.markdown), true, 'the gate accepts the rendered merged count');
});

const renderSeriesFor = (instrument) => `Example Market Data ${instrument} daily closes`;

function renderPriorFor(instrument, value) {
  return {
    value,
    source: 'Example Market Data',
    publicationTime: '2026-12-24T15:00:00+08:00',
    asOf: '2026-12-24T16:00:00+08:00',
    series: renderSeriesFor(instrument),
  };
}

function renderRealRowOverrides(instrument, value, prior, normalRange) {
  return {
    [instrument]: {
      status: 'open',
      value,
      priorClose: renderPriorFor(instrument, prior),
      normalRange,
      normalRangeSource: 'Example Market Data',
      normalRangeAsOf: '2026-12-27T15:00:00+08:00',
      normalRangePublicationTime: '2026-12-27T14:00:00+08:00',
      series: renderSeriesFor(instrument),
    },
  };
}

function renderTableCellMap(markdown) {
  const lines = markdown.split('\n');
  const headerLine = lines.find(
    (line) => /^\| Instrument \|/.test(line) && /Change \(derived\)/.test(line),
  );
  assert.ok(headerLine, 'the Market summary header renders');
  const headers = headerLine.split('|').slice(1, -1).map((cell) => cell.trim());
  return (instrument) => {
    const line = lines.find((candidate) => candidate.startsWith(`| ${instrument} |`));
    assert.ok(line, `${instrument} row renders`);
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    return Object.fromEntries(headers.map((heading, index) => [heading, cells[index]]));
  };
}

test('the daily tape renders native value/prior precision and basis-point change cells consistently (H1)', () => {
  const realOverrides = {
    ...renderRealRowOverrides('US 10-year yield', 5.011, 4.98, 0.064),
    ...renderRealRowOverrides('China 10-year yield', 1.5389, 1.5339, 0.0144),
    ...renderRealRowOverrides('US dollar index', 106.244, 106.109, 0.48),
    ...renderRealRowOverrides('USD/CNH', 6.6845, 6.6794, 0.0067),
    ...renderRealRowOverrides('copper', 5.5125, 5.411, 0.115),
  };
  const rendered = renderArtifact(makeArtifact({ marketSummary: tapeSummaryRows(realOverrides) }));
  const cell = renderTableCellMap(rendered.markdown);

  const us10 = cell('US 10-year yield');
  assert.equal(us10.Value, '5.0110', 'yield value renders at 4 decimals');
  assert.equal(us10['Change (derived)'], '+3.10 bp', 'yield change renders in basis points');
  assert.match(us10['Prior close (source, as of)'], /^4\.9800 — /, 'prior close renders at 4 decimals');
  assert.equal(us10['Normal-range ratio / moved (derived)'], '0.484 — not moved');

  const china = cell('China 10-year yield');
  assert.equal(china.Value, '1.5389');
  assert.equal(china['Change (derived)'], '+0.50 bp');
  assert.match(china['Prior close (source, as of)'], /^1\.5339 — /);
  assert.equal(china['Normal-range ratio / moved (derived)'], '0.347 — not moved');

  const dxy = cell('US dollar index');
  assert.equal(dxy.Value, '106.244', 'DXY value renders at 3 decimals');
  assert.equal(dxy['Change (derived)'], '+0.135');
  assert.match(dxy['Prior close (source, as of)'], /^106\.109 — /);
  assert.equal(dxy['Normal-range ratio / moved (derived)'], '0.281 — not moved');

  const cnh = cell('USD/CNH');
  assert.equal(cnh.Value, '6.6845', 'USD/CNH value renders at 4 decimals');
  assert.equal(cnh['Change (derived)'], '+0.0051');
  assert.match(cnh['Prior close (source, as of)'], /^6\.6794 — /);
  assert.equal(cnh['Normal-range ratio / moved (derived)'], '0.761 — not moved');

  const copper = cell('copper');
  assert.equal(copper.Value, '5.5125', 'copper value renders at 4 decimals');
  assert.equal(copper['Change (derived)'], '+0.1015');
  assert.match(copper['Prior close (source, as of)'], /^5\.4110 — /);
  assert.equal(copper['Normal-range ratio / moved (derived)'], '0.883 — not moved');

  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the real-data tape passes the daily gate');

  const moved = renderArtifact(
    makeArtifact({
      marketSummary: tapeSummaryRows(
        renderRealRowOverrides('China 10-year yield', 1.5638, 1.5456, 0.0145),
      ),
    }),
  );
  const movedChina = renderTableCellMap(moved.markdown)('China 10-year yield');
  assert.equal(movedChina['Change (derived)'], '+1.82 bp');
  assert.equal(movedChina['Normal-range ratio / moved (derived)'], '1.255 — moved');
  assert.equal(dailyGateAccepts(moved.markdown), true, 'the moved-yield tape passes the daily gate');
});

test('daily Conflict and Corroboration lines show a reading own prior close when present (J1)', () => {
  const conflictOverrides = renderRealRowOverrides('China 10-year yield', 1.5389, 1.5339, 0.0144);
  conflictOverrides['China 10-year yield'].conflict = {
    ambiguous: true,
    readings: [
      {
        value: 1.539,
        source: 'CNBC',
        publicationTime: '2026-12-23T17:47:00+08:00',
        asOf: '2026-12-23 17:47',
        priorClose: {
          value: 1.506,
          source: 'CNBC',
          publicationTime: '2026-12-22T16:00:00+08:00',
          asOf: '2026-12-22 16:00',
        },
      },
    ],
  };
  const rendered = renderArtifact(makeArtifact({ marketSummary: tapeSummaryRows(conflictOverrides) }));
  const conflictLine = rendered.markdown
    .split('\n')
    .find((line) => /^- Conflict:/.test(line));
  assert.ok(conflictLine, 'the Conflict line renders');
  assert.ok(
    conflictLine.includes(
      '1.539 (CNBC, as of 2026-12-23 17:47; prior close 1.506 CNBC, as of 2026-12-22 16:00)',
    ),
    `the reading own prior close is shown (saw ${conflictLine})`,
  );
  assert.ok(
    rendered.html.includes('prior close 1.506 CNBC, as of 2026-12-22 16:00'),
    'the HTML Conflict entry carries the own prior close',
  );
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the own-prior Conflict passes the gate');

  const corroborationOverrides = renderRealRowOverrides('China 10-year yield', 1.5389, 1.5339, 0.0144);
  corroborationOverrides['China 10-year yield'].conflict = {
    ambiguous: false,
    readings: [
      {
        value: 1.535,
        source: 'CNBC',
        publicationTime: '2026-12-23T17:47:00+08:00',
        asOf: '2026-12-23 17:47',
        priorClose: {
          value: 1.53,
          source: 'CNBC',
          publicationTime: '2026-12-22T16:00:00+08:00',
          asOf: '2026-12-22 16:00',
        },
      },
    ],
  };
  const corroborated = renderArtifact(
    makeArtifact({ marketSummary: tapeSummaryRows(corroborationOverrides) }),
  );
  const corroborationLine = corroborated.markdown
    .split('\n')
    .find((line) => /^- Corroboration:/.test(line));
  assert.ok(corroborationLine, 'the Corroboration line renders');
  assert.ok(
    corroborationLine.includes(
      '1.535 (CNBC, as of 2026-12-23 17:47; prior close 1.53 CNBC, as of 2026-12-22 16:00)',
    ),
    `the Corroboration line shows the own prior close (saw ${corroborationLine})`,
  );
  assert.equal(
    dailyGateAccepts(corroborated.markdown),
    true,
    'the own-prior Corroboration passes the gate',
  );
});

test('the renderer validates a conflict reading priorClose and refuses malformed attribution (J1)', () => {
  const baseRows = tapeSummaryRows(renderRealRowOverrides('China 10-year yield', 1.5389, 1.5339, 0.0144));
  const index = baseRows.findIndex((row) => row.instrument === 'China 10-year yield');
  const badPrior = {
    value: 1.506,
    source: '',
    publicationTime: '2026-12-22T16:00:00+08:00',
    asOf: '2026-12-22 16:00',
  };
  const mutated = baseRows.map((row, position) =>
    position === index
      ? {
          ...row,
          conflict: {
            ambiguous: true,
            readings: [
              {
                value: 1.539,
                source: 'CNBC',
                publicationTime: '2026-12-23T17:47:00+08:00',
                asOf: '2026-12-23 17:47',
                priorClose: badPrior,
              },
            ],
          },
        }
      : row,
  );
  assert.throws(
    () => renderArtifact(makeArtifact({ marketSummary: mutated })),
    (error) => {
      assert.ok(error instanceof TypeError);
      assert.match(String(error.message), /China 10-year yield/);
      assert.match(String(error.message), /priorClose/);
      return true;
    },
  );
});

test('the daily renderer discloses a provider previous-close metadata prior and the gate accepts it (J3)', () => {
  const series = 'Yahoo Finance S&P 500 daily closes';
  const overrides = {
    'S&P 500': {
      status: 'open',
      value: 100,
      source: 'Yahoo Finance',
      publicationTime: '2026-12-09T15:00:00+08:00',
      asOf: '2026-12-09T15:00:00+08:00',
      series,
      priorClose: {
        value: 99,
        source: 'Yahoo Finance',
        publicationTime: '2026-12-08T15:00:00+08:00',
        asOf: '2026-12-08T23:00:00+08:00',
        series,
        origin: 'provider_previous_close',
      },
      normalRange: 2,
      normalRangeSource: 'Yahoo Finance',
      normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
      normalRangeAsOf: '2026-12-09T15:00:00+08:00',
    },
  };
  const rendered = renderArtifact(makeArtifact({ marketSummary: tapeSummaryRows(overrides) }));
  const sp = renderTableCellMap(rendered.markdown)('S&P 500');
  const priorCell = sp['Prior close (source, as of)'];
  assert.match(
    priorCell,
    /^99\.00 — Yahoo Finance \(previous-close metadata\), published /,
    `the Markdown prior cell discloses the metadata source (saw ${priorCell})`,
  );
  assert.match(priorCell, /2026-12-08T15:00:00\+08:00/);
  assert.match(priorCell, /2026-12-08T23:00:00\+08:00/);
  const nasdaq = renderTableCellMap(rendered.markdown)('Nasdaq 100');
  assert.doesNotMatch(
    nasdaq['Prior close (source, as of)'],
    /previous-close metadata/,
    'normal prior cells stay unchanged',
  );

  const { rows } = dailyTapeHtmlParts(rendered.html);
  const htmlSp = tapeRowByInstrument(rows, 'S&P 500');
  assert.ok(htmlSp, 'the S&P 500 HTML row renders');
  const prior = structuredCellParts(htmlSp[4]);
  assert.equal(prior.value, '99.00');
  assert.ok(
    prior.provenance.includes('Yahoo Finance (previous-close metadata)'),
    'the HTML prior provenance discloses the metadata source',
  );
  assert.ok(prior.provenance.includes('pub 2026-12-08T15:00:00+08:00'));
  assert.ok(prior.provenance.includes('as of 2026-12-08T23:00:00+08:00'));
  assert.equal(
    dailyGateAccepts(rendered.markdown),
    true,
    'the gate accepts the disclosed metadata source without a placeholder false positive',
  );
});

test('the daily renderer refuses an invalid prior-close origin and a contract roll naming the instrument (J3, K3)', () => {
  const baseRows = tapeSummaryRows();
  const replaceRow = (instrument, mutate) =>
    makeArtifact({
      marketSummary: baseRows.map((row) =>
        row.instrument === instrument
          ? mutate({ ...row, priorClose: { ...row.priorClose } })
          : row,
      ),
    });
  for (const [label, origin] of [
    ['unknown origin', 'bogus'],
    ['null origin', null],
  ]) {
    const artifact = replaceRow('S&P 500', (row) => ({
      ...row,
      priorClose: { ...row.priorClose, origin },
    }));
    assert.throws(
      () => renderArtifact(artifact),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /S&P 500/, `${label}: names the instrument`);
        assert.match(message, /origin/, `${label}: names the origin field`);
        assert.ok(message.length <= 200, `${label}: message bounded`);
        return true;
      },
    );
  }

  const withContracts = (rowContract, priorContract) =>
    replaceRow('Brent', (row) => ({
      ...row,
      contract: rowContract,
      priorClose: { ...row.priorClose, value: 90.65, contract: priorContract },
    }));
  for (const [label, rowContract, priorContract] of [
    ['mismatched contracts', 'March 2027', 'February 2027'],
    ['missing prior contract', 'March 2027', undefined],
    ['missing current contract', undefined, 'February 2027'],
  ]) {
    const artifact = withContracts(rowContract, priorContract);
    assert.throws(
      () => renderArtifact(artifact),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /contract roll/i, `${label}: states the contract roll`);
        assert.ok(message.length <= 300, `${label}: message bounded`);
        return true;
      },
      label,
    );
  }

  const series = 'ICE Brent March 2027 daily settlement';
  const likeForLikeRow = tapeRow({
    instrument: 'Brent',
    status: 'open',
    value: 87.94,
    source: 'ICE',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
    series,
    contract: 'March 2027',
    priorClose: {
      value: 88.45,
      source: 'ICE',
      publicationTime: '2026-12-08T15:00:00+08:00',
      asOf: '2026-12-08T15:00:00+08:00',
      series,
      contract: 'March 2027',
    },
    normalRange: 2.11,
    normalRangeSource: 'ICE',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
  });
  const rendered = renderArtifact(
    makeArtifact({
      marketSummary: baseRows.map((row) =>
        row.instrument === 'Brent' ? likeForLikeRow : row,
      ),
    }),
  );
  const brent = renderTableCellMap(rendered.markdown)('Brent');
  assert.match(brent['Change (derived)'], /^-0\.51$/);
  assert.match(brent['Normal-range ratio / moved (derived)'], /^0\.242 — not moved$/);
  assert.match(
    brent['Normal-range bar (series, source, as of)'],
    /ICE Brent March 2027 daily settlement/,
  );
  assert.match(brent['Prior close (source, as of)'], /88\.45 — ICE, published/);
});

function brentRenderRow(overrides = {}) {
  const series = overrides.series ?? 'ICE Brent March 2027 daily settlement';
  const rollAdjusted = overrides.seriesRollAdjusted === true;
  const identityContract = rollAdjusted ? undefined : 'March 2027';
  const priorClose = {
    value: 88.45,
    source: 'ICE',
    publicationTime: '2026-12-08T15:00:00+08:00',
    asOf: '2026-12-08T15:00:00+08:00',
    series,
    ...(overrides.priorClose ?? {}),
  };
  const { series: _series, priorClose: _priorClose, ...rest } = overrides;
  return tapeRow({
    instrument: 'Brent',
    status: 'open',
    value: 87.94,
    source: 'ICE',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
    series,
    ...(identityContract === undefined ? {} : { contract: identityContract }),
    priorClose: {
      ...priorClose,
      ...(identityContract === undefined ? {} : { contract: identityContract }),
    },
    normalRange: 2.11,
    normalRangeSource: 'ICE',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
    ...rest,
  });
}

function artifactWithBrent(row) {
  const baseRows = tapeSummaryRows();
  return makeArtifact({
    marketSummary: baseRows.map((candidate) =>
      candidate.instrument === 'Brent' ? row : candidate,
    ),
  });
}

test('the daily renderer refuses a commodity row without structured identity or valid roll dates and exempts an unavailable row (K3 Important 1)', () => {
  const valid = brentRenderRow();
  const legacy = {
    ...valid,
    series: 'Yahoo Finance BZ=F continuous Brent',
    priorClose: {
      ...valid.priorClose,
      series: 'Yahoo Finance BZ=F continuous Brent',
    },
  };
  delete legacy.contract;
  delete legacy.priorClose.contract;
  assert.throws(
    () => renderArtifact(artifactWithBrent(legacy)),
    (error) => {
      assert.ok(error instanceof TypeError, 'the legacy continuous roll row is refused');
      const message = String(error.message);
      assert.match(message, /Brent/, 'names the instrument');
      assert.match(message, /contract roll/i, 'states the contract roll');
      assert.ok(message.length <= 300, 'message is bounded');
      return true;
    },
  );
  for (const [label, rollDates] of [
    ['missing rollDates', undefined],
    ['invalid rollDates', ['2026-02-30']],
  ]) {
    const raw = {
      ...valid,
      series: 'Yahoo Finance BZ=F roll-adjusted Brent',
      priorClose: { ...valid.priorClose, series: 'Yahoo Finance BZ=F roll-adjusted Brent' },
      seriesRollAdjusted: true,
    };
    delete raw.contract;
    delete raw.priorClose.contract;
    if (rollDates === undefined) delete raw.rollDates;
    else raw.rollDates = rollDates;
    // Avoid tapeRow normalization on the raw legacy-shaped object.
    assert.throws(
      () => renderArtifact(artifactWithBrent(raw)),
      (error) => {
        assert.ok(error instanceof TypeError, `${label}: throws a TypeError`);
        const message = String(error.message);
        assert.match(message, /Brent/, `${label}: names the instrument`);
        assert.match(message, /rollDates|roll-adjusted/i, `${label}: names the roll-date requirement`);
        assert.ok(message.length <= 300, `${label}: message is bounded`);
        return true;
      },
      label,
    );
  }
  // An unavailable commodity row is exempt and renders dashes that pass the gate.
  const unavailable = tapeRow({ instrument: 'Brent', status: 'unavailable' });
  const rendered = renderArtifact(artifactWithBrent(unavailable));
  assert.match(rendered.markdown, /\| Brent \| unavailable \| — \|/);
  assert.equal(dailyGateAccepts(rendered.markdown), true, 'the unavailable commodity row passes the gate');
});

test('the daily renderer discloses canonical contract and roll-adjusted identity and the gate accepts both (K3)', () => {
  const contractRendered = renderArtifact(artifactWithBrent(brentRenderRow()));
  const contractBrent = renderTableCellMap(contractRendered.markdown)('Brent');
  assert.match(
    contractBrent['Normal-range bar (series, source, as of)'],
    /ICE Brent March 2027 daily settlement \(contract: March 2027\) — ICE, published/,
    'the bar cell discloses the specific contract canonically',
  );
  assert.equal(
    dailyGateAccepts(contractRendered.markdown),
    true,
    'the specific-contract row passes the gate',
  );
  const contractHtml = tapeRowByInstrument(
    dailyTapeHtmlParts(contractRendered.html).rows,
    'Brent',
  );
  assert.ok(
    structuredCellParts(contractHtml[6]).provenance.includes(
      'ICE Brent March 2027 daily settlement (contract: March 2027)',
    ),
    'the HTML bar provenance discloses the contract',
  );

  const rollRow = brentRenderRow({
    series: 'Yahoo Finance BZ=F roll-adjusted Brent',
    contract: undefined,
    priorClose: { value: 88.45, contract: undefined },
    seriesRollAdjusted: true,
    rollDates: ['2026-11-20', '2026-12-22'],
  });
  // Remove the contract keys brentRenderRow adds by default.
  delete rollRow.contract;
  delete rollRow.priorClose.contract;
  const rollRendered = renderArtifact(artifactWithBrent(rollRow));
  const rollBrent = renderTableCellMap(rollRendered.markdown)('Brent');
  assert.match(
    rollBrent['Normal-range bar (series, source, as of)'],
    /Yahoo Finance BZ=F roll-adjusted Brent \(roll-adjusted; roll dates: 2026-11-20, 2026-12-22\) — ICE, published/,
    'the bar cell discloses the roll-adjusted series and its roll dates canonically',
  );
  assert.equal(
    dailyGateAccepts(rollRendered.markdown),
    true,
    'the documented roll-adjusted row passes the gate',
  );
  const rollHtml = tapeRowByInstrument(
    dailyTapeHtmlParts(rollRendered.html).rows,
    'Brent',
  );
  assert.ok(
    structuredCellParts(rollHtml[6]).provenance.includes(
      'Yahoo Finance BZ=F roll-adjusted Brent (roll-adjusted; roll dates: 2026-11-20, 2026-12-22)',
    ),
    'the HTML bar provenance discloses the roll-adjusted identity',
  );
});

test('the daily renderer enforces same-provider metadata and a same-contract reading prior (J3 Minor 1, K3 Minor 2)', () => {
  const series = 'Yahoo Finance S&P 500 daily closes';
  const baseMetadataRow = tapeRow({
    instrument: 'S&P 500',
    status: 'open',
    value: 100,
    source: 'Yahoo Finance',
    publicationTime: '2026-12-09T15:00:00+08:00',
    asOf: '2026-12-09T15:00:00+08:00',
    series,
    priorClose: {
      value: 99,
      source: 'Yahoo Finance',
      publicationTime: '2026-12-08T15:00:00+08:00',
      asOf: '2026-12-08T23:00:00+08:00',
      series,
      origin: 'provider_previous_close',
    },
    normalRange: 2,
    normalRangeSource: 'Yahoo Finance',
    normalRangePublicationTime: '2026-12-09T14:00:00+08:00',
    normalRangeAsOf: '2026-12-09T15:00:00+08:00',
  });
  const metadataRow = {
    ...baseMetadataRow,
    priorClose: { ...baseMetadataRow.priorClose, source: 'CNBC' },
  };
  const metadataArtifact = makeArtifact({
    marketSummary: tapeSummaryRows().map((row) =>
      row.instrument === 'S&P 500' ? metadataRow : row,
    ),
  });
  assert.throws(
    () => renderArtifact(metadataArtifact),
    (error) => {
      assert.ok(error instanceof TypeError, 'a cross-vendor metadata prior is refused');
      const message = String(error.message);
      assert.match(message, /S&P 500/, 'names the instrument');
      assert.match(message, /same provider|provider_previous_close/i, 'names the same-provider rule');
      assert.ok(message.length <= 300);
      return true;
    },
  );

  const withReading = {
    ...brentRenderRow(),
    conflict: {
      ambiguous: false,
      readings: [
        {
          value: 87.94,
          source: 'ICE',
          publicationTime: '2026-12-09T15:00:00+08:00',
          asOf: '2026-12-09T15:00:00+08:00',
          priorClose: {
            value: 88.45,
            source: 'ICE',
            publicationTime: '2026-12-08T15:00:00+08:00',
            asOf: '2026-12-08T15:00:00+08:00',
            contract: 'February 2027',
          },
        },
      ],
    },
  };
  assert.throws(
    () => renderArtifact(artifactWithBrent(withReading)),
    (error) => {
      assert.ok(error instanceof TypeError, 'a cross-contract reading prior is refused');
      const message = String(error.message);
      assert.match(message, /Brent/, 'names the instrument');
      assert.match(message, /contract roll/i, 'states the contract roll');
      assert.ok(message.length <= 300);
      return true;
    },
  );
});
