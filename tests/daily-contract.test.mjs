/**
 * inc2 / T-12 (R-028, R-030, R-033, R-053, R-059, R-062, R-068, R-101, R-102;
 * design FR-6, FR-8, FR-11, FR-31, FR-37, FR-39, FR-40, NFR-5, S-1, S-2) —
 * durable static contract for the daily sample `examples/sample-daily.md` and
 * its self-contained `examples/sample-daily.html`.
 *
 * CONTRACT
 *   The daily sample carries:
 *   - a header with `Cadence: daily`, a `YYYY-MM-DD` date and
 *     `Asia/Shanghai`, and decision-support framing that says it is not
 *     advice and that uncertainty is visible;
 *   - the Market summary over the twenty 9.8 tape instruments in order, with
 *     at least one closed market (last close, as-of time, closed mark) and at
 *     least one unavailable quote;
 *   - Selected items: three to five items, each carrying a `Mark:` line of
 *     `New` or `Follow-up`, a `Domain:`, a `Channel:`, an `Affected:` line and
 *     `Explanation: withheld until attempted`; at least one New and one
 *     Follow-up appear, and a follow-up names the earlier item;
 *   - the cleared-bar count, a carry queue of at most five, and a deferred
 *     overflow note;
 *   - the Due retries and rehearsal prompts, Claims settled since the previous
 *     run and Claim invitation sections, the invitation being about one or two
 *     claims a week;
 *   - a statement that the artifact is not trimmed to meet a reading-time
 *     target;
 *   - an informed expectation and a system expectation, each with label,
 *     holder, basis, as-of time, recorded time and `scored: no`; the daily
 *     artifact carries no calibration section;
 *   - at least one item labelled `Status: Developing` or
 *     `Status: Unconfirmed`, with an http(s) source link and no settled-fact
 *     phrasing;
 *   - each settled claim in "Claims settled since the previous run" as one
 *     machine-readable line,
 *     `- Claim: <proposition> · Confidence: <n>% · Settled: <yes|no> · Lesson: <lesson>`,
 *     where <n> is a whole percentage 1-99 in one of the 9.8 confidence bands
 *     (S-2, R-102); `renderArtifact` takes a `claimsSettled` entry shaped
 *     `{ proposition, confidence, settled, lesson }` and renders the stated
 *     confidence into both the Markdown and the HTML it produces.
 *   - the FR-7 decode-at-first-use rule: a specialized term appears decoded with
 *     a plain-language gloss at its first occurrence, and the rendered HTML
 *     repeats that gloss; each selected item carries exactly one primary spine
 *     concept (its one Channel, which is one of the twelve 9.9 mechanisms).
 *   The HTML sibling is one self-contained document: `<!doctype html>`,
 *   inline `<style>`, no `<link>`, no `<script>`, no `@import`, no remote
 *   asset, and the same tape and section content as the Markdown.
 *
 * The sample files exist and the earlier tests pass. The decode-at-first-use
 * clause added for the inc3 fix loop is RED until the sample and its HTML
 * carry a plain-language gloss; the one-primary-concept clause passes on the
 * existing sample.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { SPINE, TAPE_INSTRUMENTS } from '../scripts/lib/parameters.mjs';
import { renderArtifact } from '../scripts/lib/render.mjs';
import { tapeRow, qualifyingSettledChanges } from '../scripts/lib/market.mjs';
import { tapeSummaryRows } from './helpers/tape-fixture.mjs';

const DAILY_SECTIONS = [
  'Market summary',
  'Selected items',
  'Due retries and rehearsal prompts',
  'Claims settled since the previous run',
  'Claim invitation',
];

/**
 * The one fixed claim-line form: proposition, stated confidence as a whole
 * percentage, settlement state and the lesson (S-2, R-102). Machine-readable
 * and exact so the implementer can conform and the static gate can check it.
 */
const CLAIM_LINE =
  /^[-*]\s+Claim:\s*(?<proposition>\S.*?)\s+·\s+Confidence:\s*(?<confidence>\d{1,2})%\s+·\s+Settled:\s*(?<settled>yes|no)\s+·\s+Lesson:\s*(?<lesson>\S.*)$/;

/** The three 9.8 confidence bands, as inclusive whole-percentage ranges. */
const CONFIDENCE_BAND_RANGES = [
  { label: 'Below 60%', min: 1, max: 59 },
  { label: '60-80%', min: 60, max: 80 },
  { label: 'Above 80%', min: 81, max: 99 },
];

function readDaily() {
  return fs.readFileSync(new URL('../examples/sample-daily.md', import.meta.url), 'utf8');
}

function readDailyHtml() {
  return fs.readFileSync(new URL('../examples/sample-daily.html', import.meta.url), 'utf8');
}

function sections(markdown) {
  const map = new Map();
  let current = null;
  let buffer = [];
  for (const line of markdown.split('\n')) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) {
      if (current) map.set(current, buffer.join('\n'));
      current = match[1].trim();
      buffer = [];
    } else if (current !== null) {
      buffer.push(line);
    }
  }
  if (current) map.set(current, buffer.join('\n'));
  return map;
}

function itemBlocks(selectedItems) {
  return selectedItems
    .split(/^###\s+/m)
    .slice(1)
    .map((block) => block.trim())
    .filter(Boolean);
}

/** The twelve 9.9 mechanism names, normalized, for the one-primary-concept check. */
const SPINE_MECHANISMS = new Set(SPINE.map((entry) => entry.mechanism.toLowerCase()));

/**
 * Specialized terms the sample may decode. A decode is a plain-language gloss
 * at the term's first occurrence, either inline in parentheses or on an
 * explicit `Decode:` / `Gloss:` / `Plain language:` line placed at first use.
 */
const SPECIALIZED_TERMS = [
  'policy rate',
  'policy rates',
  'rate-sensitive',
  'basis point',
  'basis points',
  'yield',
  'yields',
  'spread',
  'spreads',
  'duration',
  'liquidity',
  'reverse repo',
  'valuation',
  'earnings',
  'guidance',
  'credit',
  'leverage',
  'positioning',
  'turnover',
  'short end',
  'market-implied path',
  'inventory draw',
  'floating-rate',
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function plainText(value) {
  return value.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * A gloss is plain language when it is a phrase of at least three words, with
 * no digits, no URL and no time-zone label, and it neither merely repeats the
 * term nor embeds it circularly.
 */
function isPlainLanguageGloss(gloss, term) {
  const text = plainText(gloss);
  const words = text.split(/\s+/).filter(Boolean);
  return (
    words.length >= 3 &&
    !/\d/.test(text) &&
    !/https?:/i.test(text) &&
    !/asia\/shanghai/i.test(text) &&
    !text.toLowerCase().includes(term.toLowerCase())
  );
}

/**
 * Find the plain-language decodes of a specialized term at its first
 * occurrence. Only the term's first occurrence is inspected, so a gloss placed
 * after an earlier bare use does not satisfy FR-7.
 */
function firstUseDecodes(text) {
  const found = [];
  for (const term of SPECIALIZED_TERMS) {
    const match = new RegExp(`\\b${escapeRegExp(term)}\\b`, 'i').exec(text);
    if (!match) continue;
    const first = match.index;

    // Form 1: inline parenthetical gloss, `term (plain-language gloss)`.
    const after = text.slice(first + match[0].length);
    const parenthetical = after.match(/^[\s*_]*\(([^()]{1,400})\)/);
    if (parenthetical && isPlainLanguageGloss(parenthetical[1], term)) {
      found.push({ term, gloss: plainText(parenthetical[1]), form: 'parenthetical' });
      continue;
    }

    // Form 2: an explicit decode line naming the term at its first use, e.g.
    // `- Decode: policy rate — the interest rate a central bank sets.`
    const lineStart = text.lastIndexOf('\n', first) + 1;
    const lineEnd = text.indexOf('\n', first);
    const line = text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
    const field = line.match(
      new RegExp(
        `^[-*]?\\s*(?:Decode|Decoded|Gloss|Plain\\s+language)\\s*:\\s*["']?${escapeRegExp(term)}["']?\\s*[—–:-]\\s*(.+)$`,
        'i',
      ),
    );
    if (field && isPlainLanguageGloss(field[1], term)) {
      found.push({ term, gloss: plainText(field[1]), form: 'field' });
    }
  }
  return found;
}

/** HTML to readable text, keeping block boundaries, so the first-use decode check can run on it. */
function htmlText(html) {
  return html
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:li|p|h[1-6]|tr|td|th|div|section|ul|ol|table|thead|tbody|header|main)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** The selected items of the HTML sibling, split at each item heading. */
function htmlItemBlocks(html) {
  const selectedAt = html.indexOf('<h2>Selected items</h2>');
  assert.ok(selectedAt >= 0, 'the HTML sibling carries a Selected items section');
  return html
    .slice(selectedAt)
    .split(/<h3\b[^>]*>/i)
    .slice(1)
    .map((block) => block.split(/<\/section>/i)[0])
    .filter(Boolean);
}

/** The one Channel value of an item block, or null when it is absent or repeated. */
function oneChannel(block) {
  const channels = [...block.matchAll(/Channel\s*:\s*([^<\n]+)/gi)].map((match) =>
    plainText(match[1]).replace(/[.\s]+$/, ''),
  );
  return channels.length === 1 ? channels[0] : null;
}

test('the daily sample states the cadence, date, declared zone and decision-support framing', () => {
  const doc = readDaily();
  assert.match(doc, /Cadence:\s*daily/i);
  assert.match(doc, /\b\d{4}-\d{2}-\d{2}\b/);
  assert.match(doc, /Asia\/Shanghai/);
  assert.match(doc, /decision\s+support/i);
  assert.match(doc, /not\s+advice/i);
  assert.match(doc, /uncertain/i);
});

test('the market summary covers the twenty tape instruments in 9.8 order', () => {
  const doc = readDaily();
  const summary = sections(doc).get('Market summary');
  assert.ok(summary, 'the sample carries a Market summary section');

  let cursor = -1;
  for (const instrument of TAPE_INSTRUMENTS) {
    const at = summary.indexOf(instrument, cursor + 1);
    assert.ok(
      at > cursor,
      `the market summary lists "${instrument}" after the previous tape instrument, in 9.8 order`,
    );
    cursor = at;
  }

  assert.match(summary, /closed/i, 'a closed market is marked closed');
  assert.match(summary, /unavailable/i, 'an unretrievable quote is marked unavailable');
});

test('selected items are three to five, marked new or follow-up, with affected parties and withheld explanations', () => {
  const doc = readDaily();
  const selected = sections(doc).get('Selected items');
  assert.ok(selected, 'the sample carries a Selected items section');

  const blocks = itemBlocks(selected);
  assert.ok(blocks.length >= 3 && blocks.length <= 5, `selected items are normally three to five, saw ${blocks.length}`);

  const marks = [];
  for (const block of blocks) {
    const mark = block.match(/Mark:\s*(New|Follow-up)/i);
    assert.ok(mark, 'every selected item carries a New or Follow-up mark');
    marks.push(mark[1].toLowerCase());
    assert.match(block, /Domain:/i, 'every item names its one domain');
    assert.match(block, /Channel:/i, 'every item states the channel');
    assert.match(block, /Affected:/i, 'every item states who is affected');
    assert.match(block, /Explanation:\s*withheld/i, 'the explanation is withheld until attempted');
    assert.match(block, /https?:\/\//, 'every item cites a source link');
    assert.doesNotMatch(
      block,
      /\b(?:we recommend|you should|recommendation:|buy now|sell now|go long|go short)\b/i,
      'no item recommends or gives an imperative action',
    );
  }

  assert.ok(marks.includes('new'), 'the sample demonstrates a newly reported item');
  assert.ok(marks.includes('follow-up'), 'the sample demonstrates a follow-up item');
  const followUps = blocks.filter((block) => /Mark:\s*Follow-up/i.test(block));
  for (const block of followUps) {
    assert.match(block, /Follows up:|Follow-up to/i, 'a follow-up names the earlier item');
  }
});

test('the sample states the cleared-bar count and the capped, deferred carry queue', () => {
  const doc = readDaily();
  assert.match(doc, /Cleared the bar:\s*\d+/i, 'the cleared-bar count is stated');

  const carry = doc.match(/carry queue[^\n]*?(\d+)/i);
  assert.ok(carry, 'the carry queue is stated with its count');
  assert.ok(Number(carry[1]) <= 5, 'the carry queue is capped at five');
  assert.match(doc, /deferred/i, 'overflow beyond the cap is noted as deferred');
});

test('the daily artifact lists the due learning and practice prompts and the claim invitation', () => {
  const doc = readDaily();
  const parsed = sections(doc);
  for (const heading of DAILY_SECTIONS) {
    assert.ok(parsed.has(heading), `the sample carries the "${heading}" section`);
  }

  const due = parsed.get('Due retries and rehearsal prompts');
  assert.match(due, /retr(y|ies)/i, 'due retries are listed');
  assert.match(due, /rehearsal/i, 'due rehearsal prompts are listed');

  const settled = parsed.get('Claims settled since the previous run');
  assert.ok(settled.trim().length > 0, 'claims settled since the previous run are listed');

  const invitation = parsed.get('Claim invitation');
  assert.match(invitation, /one\s+or\s+two\s+claims?/i, 'the invitation is about one or two claims a week');
  assert.match(invitation, /reader/i);
});

test('the daily artifact is not trimmed to a reading-time target', () => {
  const doc = readDaily();
  assert.match(doc, /not\s+trimmed/i);
  assert.match(doc, /reading[- ]time/i);
});

test('expectations carry their labels, holder, basis, as-of and recorded times, and are not scored', () => {
  const doc = readDaily();
  const labelPattern = (label) => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`^[-*]?\\s*${escaped}\\s*[:—(]`, 'm');
  };
  for (const label of ['Fact', 'Informed expectation', 'System expectation', 'Reader expectation']) {
    assert.match(
      doc,
      labelPattern(label),
      `the sample carries a "${label}" label at the start of a field line`,
    );
  }

  const lines = doc
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /(Informed|System|Reader)\s+expectation/i.test(line));

  assert.ok(
    lines.some((line) => /Informed expectation/i.test(line)),
    'the sample carries an informed expectation',
  );
  assert.ok(
    lines.some((line) => /System expectation/i.test(line)),
    'the sample carries a system expectation',
  );

  for (const line of lines) {
    assert.match(line, /holder:/i, 'the expectation names its holder');
    assert.match(line, /basis:/i, 'the expectation states its basis');
    assert.match(line, /as of:/i, 'the expectation carries an as-of time');
    assert.match(line, /recorded:/i, 'the expectation carries its recorded time');
    assert.match(line, /scored:\s*no/i, 'a non-claim expectation is not scored');
  }

  assert.doesNotMatch(doc, /^##\s+Calibration/im, 'the daily artifact carries no calibration section');
});

test('a developing or unconfirmed report is labelled, linked and never phrased as settled fact', () => {
  const doc = readDaily();
  const selected = sections(doc).get('Selected items');
  const blocks = itemBlocks(selected);
  const flagged = blocks.filter((block) => /Status:\s*(Developing|Unconfirmed)/i.test(block));
  assert.ok(flagged.length >= 1, 'the sample includes a developing or unconfirmed report');
  assert.ok(flagged.length < blocks.length, 'the sample also includes a confirmed report');

  for (const block of flagged) {
    assert.match(block, /Status:\s*(Developing|Unconfirmed)/i, 'the report carries its label');
    assert.match(block, /https?:\/\//, 'the report carries its source link');
    assert.doesNotMatch(
      block,
      /\b(?:has been confirmed|is confirmed|confirmed that|settled fact|settled that)\b/i,
      'the report is never phrased as settled fact',
    );
  }
});

test('the HTML sibling is a self-contained rendering of the daily artifact', () => {
  const html = readDailyHtml();
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<style[\s>]/i, 'CSS is inline');
  assert.doesNotMatch(html, /<link\b/i, 'no external stylesheet');
  assert.doesNotMatch(html, /<script\b/i, 'no script-dependent content');
  assert.doesNotMatch(html, /@import/i, 'no CSS import');
  assert.doesNotMatch(html, /url\(\s*["']?https?:/i, 'no remote CSS asset');
  assert.match(html, /Market summary/);
  assert.match(html, /S&P 500/);
  assert.match(html, /Asia\/Shanghai/);
});

test('every settled claim states its proposition, stated confidence and settlement state or lesson', () => {
  const doc = readDaily();
  const settled = sections(doc).get('Claims settled since the previous run');
  assert.ok(settled !== undefined, 'the sample carries a "Claims settled since the previous run" section');

  const claimLines = settled
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+Claim:/i.test(line));
  assert.ok(claimLines.length >= 1, 'the sample lists at least one settled claim');

  for (const line of claimLines) {
    const match = line.match(CLAIM_LINE);
    assert.ok(
      match,
      'each settled claim states its proposition, stated confidence and settlement/lesson in the ' +
        `fixed form "Claim: <proposition> · Confidence: <n>% · Settled: <yes|no> · Lesson: <lesson>"; saw "${line}"`,
    );

    const confidence = Number(match.groups.confidence);
    assert.ok(
      confidence >= 1 && confidence <= 99,
      `the claim states a whole-percentage confidence between 1 and 99, saw ${confidence}%`,
    );
    assert.ok(
      CONFIDENCE_BAND_RANGES.some(({ min, max }) => confidence >= min && confidence <= max),
      `the stated confidence ${confidence}% falls within one of the three 9.8 bands`,
    );
    assert.match(match.groups.proposition, /\S/, 'the claim states its proposition');
    assert.match(match.groups.lesson, /\S/, 'the claim states its settlement state or lesson');
  }
});

test('renderArtifact renders a settled claim with its stated confidence in Markdown and HTML', () => {
  const artifact = {
    cadence: 'daily',
    date: '2026-12-09',
    timeZone: 'Asia/Shanghai',
    generatedAt: '2026-12-09T12:00:00Z',
    marketSummary: tapeSummaryRows({ 'S&P 500': { status: 'open', value: 5123.45 } }),
    clearedBarCount: 1,
    items: [],
    retries: [],
    rehearsals: [],
    claimsSettled: [
      {
        proposition: 'example claim on the November inflation print',
        confidence: 70,
        settled: true,
        lesson: 'recorded by the reader',
      },
    ],
    claimInvitation: 'About one or two claims a week, chosen by the reader.',
    corrections: null,
  };

  const { markdown, html } = renderArtifact(artifact);

  const claimLine = markdown
    .split('\n')
    .map((line) => line.trim())
    .find((line) => /^[-*]\s+Claim:/i.test(line));
  assert.ok(claimLine, 'the renderer emits a Claim line for a settled claim');

  const match = claimLine.match(CLAIM_LINE);
  assert.ok(
    match,
    `the rendered claim line carries the fixed form "Claim: <proposition> · Confidence: <n>% · ` +
      `Settled: <yes|no> · Lesson: <lesson>"; saw "${claimLine}"`,
  );
  assert.equal(Number(match.groups.confidence), 70, 'the rendered claim carries its stated confidence');
  assert.equal(match.groups.settled, 'yes', 'the rendered claim states its settlement state');
  assert.match(match.groups.proposition, /November inflation print/, 'the rendered claim carries its proposition');
  assert.match(match.groups.lesson, /recorded by the reader/, 'the rendered claim carries its lesson');

  assert.match(html, /Confidence:\s*70%/, 'the HTML rendering states the same confidence');
  assert.match(
    html,
    /example claim on the November inflation print/,
    'the HTML rendering carries the claim proposition',
  );
});

test('the daily sample decodes a specialized term at its first use in Markdown and HTML', () => {
  const doc = readDaily();
  const decoded = firstUseDecodes(doc);
  assert.ok(
    decoded.length >= 1,
    'the sample carries a plain-language gloss at a specialized term\'s first occurrence; use ' +
      '"<term> (plain-language gloss)" or a "- Decode: <term> — <gloss>" line placed before the term is used',
  );

  const chosen = decoded[0];
  assert.ok(
    chosen.gloss.split(/\s+/).length >= 3,
    `the gloss for "${chosen.term}" is a plain-language phrase, saw "${chosen.gloss}"`,
  );

  const rendered = firstUseDecodes(htmlText(readDailyHtml()));
  assert.ok(
    rendered.some((entry) => entry.term === chosen.term && entry.gloss === chosen.gloss),
    `the rendered HTML repeats the first-use decode of "${chosen.term}" ("${chosen.gloss}")`,
  );
});

test('each selected item carries one primary spine concept in Markdown and HTML', () => {
  const doc = readDaily();
  const selected = sections(doc).get('Selected items');
  assert.ok(selected, 'the sample carries a Selected items section');
  const mdBlocks = itemBlocks(selected);
  assert.ok(mdBlocks.length >= 1, 'the sample lists selected items');

  for (const block of mdBlocks) {
    const channel = oneChannel(block);
    assert.ok(channel, 'each item carries exactly one Channel, its one primary spine concept');
    assert.ok(
      SPINE_MECHANISMS.has(channel.toLowerCase()),
      `the item's one primary spine concept "${channel}" is one of the twelve 9.9 mechanisms`,
    );
  }

  const htmlBlocks = htmlItemBlocks(readDailyHtml());
  assert.equal(htmlBlocks.length, mdBlocks.length, 'the HTML renders every selected item');
  for (const block of htmlBlocks) {
    const channel = oneChannel(block);
    assert.ok(channel, 'each rendered item carries exactly one Channel, its one primary spine concept');
    assert.ok(
      SPINE_MECHANISMS.has(channel.toLowerCase()),
      `the rendered item's one primary spine concept "${channel}" is one of the twelve 9.9 mechanisms`,
    );
  }
});

test('an open-market move before settlement is context only until the settled close enters the next covered period (K1, J2)', () => {
  const series = 'Example Market Data Brent February 2027 daily closes';
  const context = {
    series,
    contract: 'February 2027',
    priorClose: {
      value: 93.9,
      source: 'Example Market Data',
      publicationTime: '2026-12-22T15:00:00+08:00',
      asOf: '2026-12-22T15:00:00+08:00',
      series,
      contract: 'February 2027',
    },
    normalRange: 2.11,
    normalRangeSource: 'Example Market Data',
    normalRangePublicationTime: '2026-12-23T15:00:00+08:00',
    normalRangeAsOf: '2026-12-23T15:00:00+08:00',
  };

  // 2026-12-23 18:17: Brent is open and the live quote is down 5.60 from the
  // prior close. The row shows that context move, but an open live quote is
  // not a settled close-to-close change and cannot qualify an item.
  const live = tapeRow({
    instrument: 'Brent',
    status: 'open',
    value: 88.3,
    source: 'Example Market Data',
    publicationTime: '2026-12-23T18:17:00+08:00',
    asOf: '2026-12-23T18:17:00+08:00',
    ...context,
  });
  assert.equal(live.status, 'open');
  assert.equal(live.moved, true, 'the open row still shows its context move');
  assert.equal(live.change, -5.6);
  const liveSessions = [
    { date: '2026-12-23', at: live.asOf, settled: live.status === 'closed', change: live.change },
  ];
  assert.equal(
    qualifyingSettledChanges({ sessions: liveSessions, normalRange: live.normalRange }).count,
    0,
    'the open live quote cannot satisfy the settled close-to-close qualification',
  );

  // The official settlement at 03:30 the next morning is 90.65, down 3.25 from
  // the prior close, still beyond the 2.11 normal range. It is evaluated in
  // the next run's covered period as a settled close-to-close change.
  const settledRow = tapeRow({
    instrument: 'Brent',
    status: 'closed',
    lastClose: 90.65,
    source: 'Example Market Data',
    publicationTime: '2026-12-24T03:30:00+08:00',
    asOf: '2026-12-24T03:30:00+08:00',
    ...context,
  });
  assert.equal(settledRow.mark, 'closed');
  assert.equal(settledRow.moved, true, 'the official settlement still clears the bar');
  const settled = qualifyingSettledChanges({
    sessions: [
      {
        date: '2026-12-23',
        at: settledRow.asOf,
        settled: settledRow.status === 'closed',
        change: settledRow.change,
      },
    ],
    normalRange: settledRow.normalRange,
  });
  assert.equal(settled.count, 1, 'the settled close-to-close change qualifies in the next covered period');
  assert.equal(settled.changes[0].change, -3.25);
  assert.equal(settled.changes[0].at, '2026-12-24T03:30:00+08:00');
});
