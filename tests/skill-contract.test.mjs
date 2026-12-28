/**
 * inc3 fix loop (R-029, R-039, R-040, R-041, R-042, R-057, R-058, R-067) —
 * durable static contract for the `SKILL.md` wiring of the inc3 learning and
 * safety contracts (design FR-7, FR-16 to FR-20, FR-35, FR-36).
 *
 * CONTRACT
 *   SKILL.md, in its body:
 *   - lists `reference/learning-loop.md` and `reference/safety-privacy.md`
 *     among its mandatory contracts: both references appear in one contracts
 *     section that states the contracts are mandatory, and each reference is
 *     named as a contract;
 *   - its Daily run procedure includes:
 *       * the explanation-before-reveal step: the reader writes an explanation
 *         before the system explanation is revealed;
 *       * a learning-loop review step that points at `reference/learning-loop.md`
 *         (or names the learning loop) and reviews the loop state - due
 *         retries, re-teach, admission, diagnostic, re-check or deferral;
 *   - carries a Refusals (or safety and privacy) section that:
 *       * refuses personal financial data, requests a rephrase, and requests
 *         and stores none;
 *       * refuses to recommend any action - no buying, selling, sizing or
 *         timing - and states that output is decision support only, never
 *         advice.
 *
 * RED: the current SKILL.md references neither contract, has no learning-loop
 * review step and carries no refusal section.
 *
 * inc4 fix loop (F-inc4-a-2) extension: SKILL.md also names
 * `reference/practice-loop.md` among its mandatory artifact contracts and
 * records the practice loop against it - at most two claims a week with their
 * six fields, settlement at the start of the run, rehearsals, post-mortems,
 * per-band calibration and the quarterly artifact review.
 *
 * RED (inc4 fix loop): the current SKILL.md omits `reference/practice-loop.md`
 * from its mandatory contracts and carries no practice procedure at all.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const LEARNING_LOOP = 'reference/learning-loop.md';
const SAFETY_PRIVACY = 'reference/safety-privacy.md';
const PRACTICE_LOOP = 'reference/practice-loop.md';

function readSkillBody() {
  const document = fs.readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');
  const bodyAt = document.indexOf('# Market Desk');
  assert.ok(bodyAt >= 0, 'SKILL.md carries the "# Market Desk" body');
  return document.slice(bodyAt);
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
    `SKILL.md must state ${label}; no sentence matched all of ${patterns.map(String).join(', ')}`,
  );
  return found;
}

function sectionsOf(markdown) {
  const matches = [...markdown.matchAll(/^##\s+(.+?)\s*$/gm)];
  return matches.map((match, index) => {
    const start = match.index + match[0].length;
    const end = index + 1 < matches.length ? matches[index + 1].index : markdown.length;
    return { heading: match[1].trim(), body: markdown.slice(start, end) };
  });
}

function dailyProcedure(skill) {
  const section = sectionsOf(skill).find((entry) => /daily\s+run\s+procedure/i.test(entry.heading));
  assert.ok(section, 'SKILL.md carries a "Daily run procedure" section');
  return section.body;
}

function numberedSteps(body) {
  return body.split(/\n(?=\d+\.\s)/).filter((step) => /^\d+\.\s/.test(step.trim()));
}

test('SKILL.md lists the learning-loop, safety-privacy and practice-loop references among its mandatory contracts', () => {
  const skill = readSkillBody();

  const listing = sectionsOf(skill).find(
    (section) =>
      section.body.includes(LEARNING_LOOP) &&
      section.body.includes(SAFETY_PRIVACY) &&
      section.body.includes(PRACTICE_LOOP) &&
      (/mandatory|binding|required/i.test(section.heading) ||
        /mandatory|binding|required/i.test(section.body)),
  );
  assert.ok(
    listing,
    `SKILL.md must list ${LEARNING_LOOP}, ${SAFETY_PRIVACY} and ${PRACTICE_LOOP} ` +
      'in one contracts section that states they are mandatory',
  );

  for (const reference of [LEARNING_LOOP, SAFETY_PRIVACY, PRACTICE_LOOP]) {
    const named = sentences(listing.body).find((sentence) => sentence.includes(reference));
    assert.ok(named, `SKILL.md must name ${reference} in the mandatory contracts section`);
    const headingFramesContracts =
      /contract/i.test(listing.heading) && /mandatory|binding|required/i.test(listing.heading);
    if (!headingFramesContracts) {
      assert.match(
        named,
        /contract|mandatory|binding|required|must/i,
        `${reference} must be named as a mandatory contract`,
      );
    }
  }
});

test('the daily procedure carries the explanation-before-reveal and learning-loop review steps', () => {
  const procedure = dailyProcedure(readSkillBody());
  const steps = numberedSteps(procedure);
  assert.ok(steps.length >= 5, 'the daily procedure is a numbered list of steps');

  assert.ok(
    steps.some(
      (step) => /explanation/i.test(step) && /before/i.test(step) && /(reveal|shown)/i.test(step),
    ),
    'a daily step requires the written explanation before the system explanation is revealed',
  );

  assert.ok(
    steps.some((step) => {
      const namesLoop = /learning[- ]loop|reference\/learning-loop\.md/i.test(step);
      const reviewsLoop = /(retr(y|ies)|re-?teach|re-?check|admission|diagnostic|deferr)/i.test(step);
      return namesLoop && reviewsLoop;
    }),
    'a daily step reviews the learning loop (due retries, re-teach, admission, diagnostic, ' +
      're-check or deferral) against reference/learning-loop.md',
  );
});

function practiceProcedure(skill) {
  const section = sectionsOf(skill).find(
    (entry) => /practice/i.test(entry.heading) && entry.body.includes(PRACTICE_LOOP),
  );
  if (section) return section.body;

  const procedure = dailyProcedure(skill);
  const step = numberedSteps(procedure).find((entry) => entry.includes(PRACTICE_LOOP));
  assert.ok(
    step,
    `SKILL.md must carry a daily-procedure step or a practice section that names ${PRACTICE_LOOP}`,
  );
  return step;
}

test('the practice procedure records acceptance, settlement, rehearsals, post-mortems, calibration and the quarterly review against reference/practice-loop.md', () => {
  const block = practiceProcedure(readSkillBody());

  hasSentence(
    block,
    [/(at most two|no more than two|at most 2|one or two)/i, /claims?/i, /week/i],
    'claims are accepted at most two a week',
  );
  hasSentence(block, [/six fields|6 fields/i], 'every claim states its six fields');
  for (const field of [
    'proposition',
    'settling source',
    'resolution time',
    'confidence',
    'reasoning',
    'falsifier',
  ]) {
    assert.ok(
      new RegExp(field.replace(/\s+/g, '\\s+'), 'i').test(block),
      `the practice procedure names the claim field "${field}"`,
    );
  }

  hasSentence(
    block,
    [/settle|settlement/i, /(start of (the |every |each )?run|at run start|run start)/i],
    'due claims settle at the start of the run',
  );
  assert.match(block, /rehearsal/i, 'the practice procedure records rehearsals');
  assert.match(block, /post-?mortem/i, 'the practice procedure records post-mortems');
  hasSentence(block, [/calibration/i, /band/i], 'calibration is reported per band');
  assert.match(block, /(below|under)\s*60/i, 'the below-60 band is reported');
  assert.match(block, /60\s*(?:to|–|-|—)\s*80/i, 'the 60-to-80 band is reported');
  assert.match(block, /(above|over)\s*80/i, 'the above-80 band is reported');
  hasSentence(
    block,
    [/quarterly/i, /artifact/i, /review/i],
    'the quarterly artifact is reviewed',
  );
});

test('SKILL.md states the calendar-unit due rule and carries no rolling-window due wording', () => {
  const body = readSkillBody();
  const text = normalize(body);

  hasSentence(
    body,
    [
      /due/i,
      /current\s+(calendar\s+)?(day|week|month|quarter|year)|calendar\s+(day|week|month|quarter|year|period)/i,
    ],
    'a cadence is due on its current calendar day/week/month/quarter/year',
  );
  assert.match(
    text,
    /week[^.]{0,140}monday|monday[^.]{0,140}week/i,
    'SKILL.md states that the calendar week starts on Monday',
  );

  // Operator ruling 2026-12-11: the rolling windows are replaced by the
  // calendar unit in every due statement (daily opening, weekly, yearly).
  assert.doesNotMatch(
    text,
    /due[^.]{0,240}within\s+(seven|7)\s+days/i,
    'no rolling seven-day due rule',
  );
  assert.doesNotMatch(
    text,
    /due[^.]{0,240}within\s+(thirteen|13)\s+weeks/i,
    'no rolling thirteen-week due rule',
  );
  assert.doesNotMatch(
    text,
    /due[^.]{0,240}within\s+(twelve|12)\s+months/i,
    'no rolling twelve-month due rule',
  );
});

test('SKILL.md records the personal-financial-data and advice refusals', () => {
  const refusal = sectionsOf(readSkillBody()).find((section) =>
    /refus|safety|privacy/i.test(section.heading),
  );
  assert.ok(refusal, 'SKILL.md carries a Refusals (or safety and privacy) section');

  hasSentence(
    refusal.body,
    [/personal\s+financial\s+data/i, /refus/i],
    'personal financial data is refused',
  );
  hasSentence(
    refusal.body,
    [/(rephrase|re-phrase)/i, /(request|ask|invite)/i],
    'a refusal requests a rephrase',
  );
  hasSentence(
    refusal.body,
    [/(never|not|no)/i, /(request|store|retain|collect|keep|hold)/i, /personal\s+financial\s+data/i],
    'the system requests and stores no personal financial data',
  );
  hasSentence(
    refusal.body,
    [/refus/i, /recommend/i],
    'it refuses to recommend any action',
  );
  hasSentence(
    refusal.body,
    [/(buy(ing)?|sell(ing)?|siz(e|ing)|tim(e|ing))/i, /(not|never|no|refus)/i],
    'no buying, selling, sizing or timing recommendation',
  );
  hasSentence(
    refusal.body,
    [/decision\s+support/i, /(only|not\s+advice|never\s+advice)/i],
    'output is decision support only, never advice',
  );
});

test('SKILL.md states the admission-filtered due retries, legacy retry reconciliation and daily retryNote (H2)', () => {
  const skill = readSkillBody();
  const procedure = dailyProcedure(skill);

  hasSentence(
    procedure,
    [/dueRetries/, /concept\s+admission/i, /filter/i],
    'the daily learning-loop step computes due retries with the admission filter',
  );
  hasSentence(
    procedure,
    [
      /legacy/i,
      /queued\s+retry/i,
      /unadmitted/i,
      /append-only/i,
      /(not\s+edited|do\s+not\s+edit)/i,
      /carried\s+as\s+due/i,
    ],
    'legacy queued retry records are not edited, closed, rewritten or carried as due',
  );
  hasSentence(
    procedure,
    [/observation/i, /retryNote/i, /filter\s+statement/i],
    'the run records the filter in its observation and sets the daily retryNote',
  );

  const contract = sectionsOf(skill).find((section) =>
    /daily\s+artifact\s+content\s+contract/i.test(section.heading),
  );
  assert.ok(contract, 'SKILL.md carries the Daily artifact content contract');
  hasSentence(
    contract.body,
    [
      /Due\s+retries\s+and\s+rehearsal\s+prompts/i,
      /retryNote/i,
      /Retry\s+filter:/i,
      /(240|bounded)/i,
    ],
    'the daily artifact contract states the optional retryNote line and its bound',
  );
});
