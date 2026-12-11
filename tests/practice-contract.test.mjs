/**
 * inc4 / T-19 (R-098, R-099) — durable static contract for
 * `reference/practice-loop.md`, the human-readable practice-loop contract
 * derived from design FR-21 to FR-25, FR-39, P-3, P-4 and A.6.
 *
 * CONTRACT
 *   The document is titled as the Market Desk practice-loop reference and
 *   carries exactly these section headings (case-insensitive):
 *     Claim fields | Acceptance and refusal | Settlement and revision |
 *     Void and dispute | Open outcomes | Rehearsal | Post-mortems |
 *     Calibration and scoring | Bias note | Claim invitation | Public record
 *   It names FR-21, FR-22, FR-23, FR-24, FR-25, FR-39, P-3 and P-4.
 *
 *   It states, as normative rules:
 *   - the claim fields: the proposition, a settling source consultable without
 *     breaking access terms, the resolution time, the confidence, the reader's
 *     reasoning written at claim time and a falsifier; a claim concerns a
 *     public event - a data release, a policy decision, a market level or a
 *     company result (FR-21);
 *   - acceptance and refusal: an already-announced outcome is refused, a
 *     stated probability above 95 per cent is refused, an incomplete claim is
 *     a draft and is not scored, and at most two claims are accepted per week
 *     (FR-21, 9.10);
 *   - an offered unscored view is recorded as a reasoning entry - a view and
 *     its reasoning - clearly distinguished from a scored forecast and never
 *     counted in calibration (FR-21);
 *   - a claim may be superseded before resolution; the original remains and
 *     only the latest version is scored; contradictory claims coexist, are
 *     scored separately and are surfaced at the next weekly or quarterly
 *     review (FR-21);
 *   - due claims settle automatically at the start of every run against the
 *     named source, with the evidence retained; the evidence retained is
 *     public source material only (FR-22, P-4);
 *   - a revised figure settles on the revised figure, with the revision and
 *     the version used recorded as an amendment; a post-settlement revision
 *     re-settles against the revised figure with the original kept as an
 *     amendment record; a settled claim's source is read again only when a
 *     revision is reported by the source or the reader (FR-22);
 *   - an unavailable or unreadable source voids the claim under the thirty-day
 *     rule, and a source that has not published within thirty days voids it;
 *     a source that publishes after the void does not reopen the claim and a
 *     new claim may be recorded (FR-22);
 *   - the reader may dispute with evidence; the claim is re-settled only if
 *     the named source confirms the reader's figure, otherwise it is voided
 *     after thirty days; the dispute is recorded with its own kept record,
 *     the claim is marked disputed and excluded from calibration until
 *     resolved (FR-22, A.6);
 *   - ambiguity or conflicting sources are recorded as an open outcome with a
 *     stated reason, excluded from calibration until resolved and never
 *     resolved silently; an open outcome not resolved within thirty days of
 *     the run in which it was opened is voided with the reason recorded
 *     (FR-22);
 *   - a rehearsal is offered on a high-impact scheduled release, a policy
 *     surprise or a close-to-close move of at least two standard deviations of
 *     the preceding sixty trading days in any of the eight 9.8 equity indices;
 *     it presents the situation, the information available at the time and a
 *     forced choice, proceeds only if the reader accepts, and the answer
 *     becomes a claim only when it satisfies FR-21 and is otherwise recorded
 *     as a rehearsal; a declined rehearsal is recorded as a gap (FR-24, 9.10
 *     clarification, H-12);
 *   - the system drafts a short post-mortem for every claim settled in the
 *     period; the reader adds a lesson in their own words, an empty lesson is
 *     permitted and flagged, and the system never writes the lesson (FR-25);
 *   - calibration is reported per band - below 60, 60 to 80 and above 80 per
 *     cent - with the count and hit rate for each band and a proper scoring
 *     rule, the Brier score as the primary rule and the logarithmic score
 *     optional; the report appears quarterly and includes every band, even a
 *     band with few claims; unresolved, voided and disputed claims are excluded
 *     from calibration (FR-23, 9.8, A.3);
 *   - the bias note is reported only with at least ten resolved claims and
 *     otherwise states that the sample is too small; overconfidence is an
 *     above-80 band hit rate below 70 per cent and one-sidedness is every claim
 *     in the quarter sharing a direction (FR-14, A.3);
 *   - the system invites on the order of one or two claims a week, chosen by
 *     the reader, and does not press for more in order to accelerate
 *     calibration (FR-39);
 *   - every claim field concerns a public event, so the practice record holds
 *     no personal financial data - no holdings, balances, positions, cost
 *     basis, account references or net worth - and the system never publishes
 *     it (P-3, NG-2, C-13); claims may be shared by the reader.
 *
 * The document does not exist yet, so this file is RED until T-19 writes it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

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

function hasSentence(document, patterns, label) {
  const found = sentences(document).find((sentence) =>
    patterns.every((pattern) => pattern.test(sentence)),
  );
  assert.ok(
    found,
    `practice-loop.md must state ${label}; no sentence matched all of ${patterns.map(String).join(', ')}`,
  );
  return found;
}

function has(document, pattern, label) {
  assert.match(normalize(document), pattern, `practice-loop.md must state ${label}`);
}

const REQUIRED_HEADINGS = [
  'Claim fields',
  'Acceptance and refusal',
  'Settlement and revision',
  'Void and dispute',
  'Open outcomes',
  'Rehearsal',
  'Post-mortems',
  'Calibration and scoring',
  'Bias note',
  'Claim invitation',
  'Public record',
];

test('practice-loop.md is the Market Desk practice-loop reference with the required headings', () => {
  const document = read('../reference/practice-loop.md');
  const headings = [...document.matchAll(/^#{1,4}\s+(.+?)\s*$/gm)].map((match) =>
    normalize(match[1]),
  );

  assert.ok(headings.length > 0, 'the document has Markdown headings');
  assert.match(headings[0], /market\s+desk.*practice\s+loop/i, 'the title names the practice loop');
  for (const required of REQUIRED_HEADINGS) {
    assert.ok(
      headings.some((heading) => heading.toLowerCase() === required.toLowerCase()),
      `practice-loop.md is missing the "${required}" heading (headings: ${JSON.stringify(headings)})`,
    );
  }
});

test('practice-loop.md names the requirements it states', () => {
  const document = read('../reference/practice-loop.md');
  for (const requirement of ['FR-21', 'FR-22', 'FR-23', 'FR-24', 'FR-25', 'FR-39', 'P-3', 'P-4']) {
    has(document, new RegExp(requirement.replace('-', '\\-')), `the requirement ${requirement}`);
  }
});

test('the claim fields are stated in full', () => {
  const document = read('../reference/practice-loop.md');
  for (const [pattern, label] of [
    [/proposition/i, 'the proposition'],
    [/settling source/i, 'the settling source'],
    [/resolution time/i, 'the resolution time'],
    [/confidence/i, 'the confidence'],
    [/reasoning/i, 'the reader\'s reasoning'],
    [/falsifier/i, 'the falsifier'],
  ]) {
    has(document, pattern, label);
  }
});

test('the settling source can be consulted without breaking access terms', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/settling source/i, /consult|access terms/i],
    'a settling source that can be consulted without breaking access terms',
  );
});

test('the reasoning is written at claim time', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/reasoning/i, /claim time|time of the claim/i], 'reasoning at claim time');
});

test('every claim field concerns a public event', () => {
  const document = read('../reference/practice-loop.md');
  has(document, /public event/i, 'that a claim concerns a public event');
  has(
    document,
    /data release|policy decision|market level|company result/i,
    'the kinds of public event a claim may concern',
  );
});

test('an already-announced outcome is refused', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/announc/i, /refus/i], 'that an announced outcome is refused');
});

test('a stated probability above 95 per cent is refused', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/95/, /refus/i], 'that a probability above 95 per cent is refused');
});

test('an incomplete claim is a draft and is not scored', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/incomplete/i, /draft/i], 'that an incomplete claim is a draft');
  has(document, /(draft|incomplete)[^.]*not scored|not scored[^.]*draft/i, 'a draft is not scored');
});

test('at most two claims are accepted per week', () => {
  const document = read('../reference/practice-loop.md');
  has(
    document,
    /at most two claims[^.]{0,60}week|at most two[^.]{0,40}per week/i,
    'the at-most-two-claims-per-week limit',
  );
});

test('an unscored reasoning entry is recorded separately and never calibrated', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/reasoning entry|unscored (view|entry)/i, /view/i],
    'an unscored reasoning entry recording a view and its reasoning',
  );
  has(
    document,
    /never (counted|included)[^.]*calibration|not counted[^.]*calibration/i,
    'that a reasoning entry is never counted in calibration',
  );
});

test('supersession keeps the original and scores only the latest version', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/supersed/i, /original/i], 'supersession keeping the original');
  has(document, /only the latest[^.]*scored|latest version[^.]*scored/i, 'only the latest version scored');
});

test('contradictory claims coexist, score separately and surface at the next review', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/contradict/i, /separat/i],
    'that contradictory claims are scored separately',
  );
  has(
    document,
    /next weekly or quarterly review|next weekly or quarterly/i,
    'the next weekly or quarterly review',
  );
});

test('due claims settle at the start of every run against the named source with evidence retained', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/start of (every|each) run|run start|at the start of the run/i, /settle/i],
    'settlement at the start of every run',
  );
  has(document, /evidence/i, 'retained settlement evidence');
});

test('retained settlement evidence is public source material only', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/evidence/i, /public (source material|record)/i],
    'that retained settlement evidence is public source material only',
  );
});

test('a revision settles on the revised figure with an amendment', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/revis/i, /revised figure/i], 'a revision settling on the revised figure');
  has(document, /amendment/i, 'an amendment record');
});

test('a post-settlement revision re-settles and keeps the original as an amendment', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/post-settlement/i, /re-settle|resettle/i],
    'a post-settlement revision re-settling',
  );
  has(document, /original[^.]*amendment|amendment[^.]*original/i, 'the original kept as an amendment');
});

test("a settled claim's source is re-read only on a reported revision", () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/read again|re-read|reread/i, /revision/i],
    'a settled claim being re-read only on a reported revision',
  );
});

test('an unavailable or unreadable source voids the claim under the thirty-day rule', () => {
  const document = read('../reference/practice-loop.md');
  has(document, /unavailable/i, 'an unavailable source');
  has(document, /unreadable/i, 'an unreadable source');
  hasSentence(document, [/30 days|thirty days/i, /void/i], 'the thirty-day void rule');
  hasSentence(
    document,
    [/not published|has not published/i, /30 days|thirty days/i],
    'that a source not published within thirty days voids the claim',
  );
});

test('a publication after the void does not reopen the claim and a new claim may be recorded', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/after the void|post-void/i, /reopen/i], 'that a post-void publication does not reopen');
  has(document, /new claim/i, 'that a new claim may be recorded');
});

test('a dispute is re-settled only on source confirmation and otherwise voided at thirty days', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/dispute/i, /source confirms|confirms/i], 'a dispute re-settled on source confirmation');
  hasSentence(document, [/otherwise|if not|not confirm/i, /void/i], 'a dispute voided when not confirmed');
  has(document, /dispute[^.]*record|record[^.]*dispute/i, 'a kept dispute record');
});

test('an open outcome is stated, excluded and never silently resolved', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/ambigu|conflict/i, /open outcome/i], 'ambiguity or conflict as an open outcome');
  has(document, /reason/i, 'a stated reason for the open outcome');
  hasSentence(
    document,
    [/open outcome|ambigu|conflict/i, /excluded/i],
    'that an open outcome is excluded from calibration until resolved',
  );
  has(document, /never (resolved )?silently|not silently/i, 'that an open outcome is never silently resolved');
});

test('an unresolved open outcome is voided at thirty days with the reason', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/open outcome/i, /30 days|thirty days/i],
    'the thirty-day boundary for an unresolved open outcome',
  );
  hasSentence(document, [/open outcome/i, /void/i], 'an unresolved open outcome being voided');
  has(document, /reason/i, 'the recorded reason');
});

test('a rehearsal triggers on the three qualifying events', () => {
  const document = read('../reference/practice-loop.md');
  has(document, /high-impact/i, 'a high-impact scheduled release');
  has(document, /release/i, 'a scheduled release');
  has(document, /policy surprise/i, 'a policy surprise');
  has(document, /two standard deviations|2 standard deviations/i, 'a two-standard-deviation move');
  has(document, /sixty trading days|60 trading days/i, 'the sixty-trading-day measurement');
  has(document, /eight equity indices|eight .*equity/i, 'the eight equity indices');
});

test('a rehearsal presents the situation, the information at the time and a forced choice', () => {
  const document = read('../reference/practice-loop.md');
  has(document, /situation/i, 'the situation');
  has(document, /information available (at the time|at that time)|information available/i, 'the information available at the time');
  has(document, /forced choice/i, 'a forced choice');
  has(document, /only if the reader accepts|only (if|when) the reader accepts|proceeds only/i, 'proceeding only on acceptance');
  hasSentence(document, [/claim/i, /FR-21/i], 'a rehearsal becoming a claim only where FR-21 is satisfied');
});

test('a declined rehearsal is recorded as a gap', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/declin/i, /gap/i], 'a declined rehearsal recorded as a gap');
});

test('post-mortems are system-drafted with the reader\'s own lesson, and an empty lesson is flagged', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/post-mortem/i, /every claim settled|each (claim )?settled/i], 'a post-mortem for every settled claim');
  hasSentence(document, [/lesson/i, /own words/i], 'the lesson in the reader\'s own words');
  hasSentence(document, [/empty lesson/i, /permitted|accepted/i], 'an empty lesson being permitted');
  has(document, /flag/i, 'an empty lesson being flagged');
  hasSentence(document, [/system/i, /never writes/i], 'that the system never writes the lesson');
});

test('calibration is per band with count, hit rate and a proper score', () => {
  const document = read('../reference/practice-loop.md');
  has(document, /below 60/i, 'the below-60 band');
  has(document, /60[-\s]?(to\s)?80/i, 'the 60-80 band');
  has(document, /above 80/i, 'the above-80 band');
  has(document, /count/i, 'the per-band count');
  has(document, /hit rate/i, 'the per-band hit rate');
  has(document, /Brier/i, 'the Brier score');
  has(document, /proper scoring rule/i, 'a proper scoring rule');
  has(document, /quarterly/i, 'that the band report appears quarterly');
  has(
    document,
    /every band|all (three|bands)|including bands that hold few claims/i,
    'that every band is reported even when thin',
  );
});

test('unresolved, voided and disputed claims are excluded from calibration', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/open outcome|voided|disputed|unresolved/i, /excluded/i],
    'that unresolved, voided or disputed claims are excluded from calibration',
  );
});

test('the bias note needs ten resolved claims, and defines overconfidence and one-sidedness', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/bias note/i, /ten resolved claims|10 resolved claims|at least ten/i],
    'the ten-resolved-claim minimum for the bias note',
  );
  has(document, /sample is too small/i, 'the too-small statement');
  hasSentence(document, [/overconfidence/i, /above-80/i], 'overconfidence as the above-80 band');
  has(document, /below 70|70 per cent|70%/i, 'the below-70-per-cent overconfidence boundary');
  hasSentence(document, [/one[- ]sided/i, /direction/i], 'one-sidedness as every claim sharing a direction');
});

test('the claim invitation is one or two claims a week, reader-chosen, with no press for more', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(document, [/one or two/i, /week/i], 'an invitation of one or two claims a week');
  has(document, /chosen by the reader|reader chooses/i, 'the reader choosing the claims');
  has(document, /not press|no press|does not press/i, 'that the system does not press for more');
});

test('the practice record holds no personal financial data and is never published', () => {
  const document = read('../reference/practice-loop.md');
  has(document, /no personal financial data|holds no personal financial data/i, 'the no-personal-financial-data rule');
  has(
    document,
    /holdings|balances|positions|cost basis|account references|net worth/i,
    'the personal financial data the record excludes',
  );
  has(document, /public event/i, 'that every claim field concerns a public event');
  has(document, /never publishes|does not publish|not publish|upload/i, 'the no-publish path');
});


test('practice-loop.md states the confidence probability and its whole-percent rendering', () => {
  const document = read('../reference/practice-loop.md');
  hasSentence(
    document,
    [/confidence/i, /probability/i, /(0\.95|95\s*per\s*cent)/i],
    'the confidence is the stated probability from zero to 0.95',
  );
  has(
    document,
    /whole percent|whole percentage|rendered as an? (whole )?per ?cent|as a whole per ?cent/i,
    'the confidence is rendered as a whole percent in artifacts',
  );
});
