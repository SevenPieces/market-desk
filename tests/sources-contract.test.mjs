/**
 * inc7 / T-26 (R-079, R-080, R-085, R-086, R-087, R-091, R-092, R-093, R-094,
 * R-095) — durable static contract for `reference/sources.md`, the source
 * selection, paid-source, budget, precedence, language and assumption contract
 * derived from design C-2, C-3, C-8, C-9, C-10 and A-1 to A-5.
 *
 * CONTRACT
 *   The document is the Market Desk sources reference and is organised into
 *   sections whose headings name: the free-public default, the paid-source
 *   boundary (C-9), the budget (C-10), precedence (C-8), the source language,
 *   and the assumptions with a retrieval-failure path.
 *
 *   It records, as normative statements:
 *   - free public sources are the default, and a paid source is admitted only
 *     when a named requirement cannot otherwise be met (C-2);
 *   - every paid source is tied to the named requirement it closes, with the
 *     two permitted needs — consensus expectations and deep China macro
 *     history — each naming the requirement it serves (C-2, C-9);
 *   - the paid permission is limited to those two needs, and no other need
 *     uses a paid source (C-9);
 *   - a source the system cannot read is still listed as inaccessible for
 *     settlement purposes (C-9);
 *   - institutional transcripts are used only where publicly available and no
 *     paid transcript subscription is required (C-9);
 *   - a lapsed paid subscription makes the source unavailable, the affected
 *     analyses state the gap, and past settlements are not reopened (C-9);
 *   - each subscription closes a named requirement, spend is reviewed
 *     quarterly, and the working ceiling is in the low tens of US dollars per
 *     month (C-10);
 *   - the C-8 ladder is stated in full — authenticity over completeness,
 *     understanding over coverage, the reader's reasoning over the system's
 *     confidence, and refusing personal data over convenience — and is applied
 *     explicitly to concrete source conflicts;
 *   - news follows its source language, global-in-English and China-in-Chinese
 *     are the expected norm rather than a rule overriding the source, and
 *     analysis is in English (C-3, NFR-7);
 *   - A-1 to A-5 are each recorded with their obligation, and every
 *     schedule-dependent behavior states its retrieval-failure path (A-1,
 *     A-2, A-5);
 *   - the release calendar, settlement and consensus expectations each state
 *     what happens when retrieval fails.
 *
 * The document does not exist yet, so this file is RED until T-26 writes it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function readRequired(relativePath) {
  const url = new URL(relativePath, import.meta.url);
  assert.ok(fs.existsSync(url), `${relativePath} does not exist yet; T-26 must create it`);
  return fs.readFileSync(url, 'utf8');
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
    `sources.md must state ${label}; no sentence matched all of ${patterns.map(String).join(', ')}`,
  );
  return found;
}

function has(document, pattern, label) {
  assert.match(normalize(document), pattern, `sources.md must state ${label}`);
}

function headings(document) {
  return [...document.matchAll(/^#{1,4}\s+(.+?)\s*$/gm)].map((match) => normalize(match[1]));
}

const REQUIREMENT_REF = /\b(?:FR|NFR|C|A)[-.]?\d+\b|\bnamed\s+requirement\b|\brequirement\b/i;

const LADDER_RUNGS = [
  { name: 'authenticity over completeness', win: /authentic/i, lose: /complet/i },
  { name: 'understanding over coverage', win: /understanding/i, lose: /coverage/i },
  {
    name: "the reader's reasoning over the system's confidence",
    win: /reader'?s\s+reasoning/i,
    lose: /(system'?s\s+)?confidence/i,
  },
  {
    name: 'refusing personal data over convenience',
    win: /(refus\w*|refusal)/i,
    lose: /personal\s+data/i,
    also: /convenien/i,
  },
];

function rungsNamed(sentence) {
  return LADDER_RUNGS.filter(
    (rung) =>
      rung.win.test(sentence) &&
      rung.lose.test(sentence) &&
      (!rung.also || rung.also.test(sentence)),
  ).length;
}

test('sources.md is the Market Desk sources reference, organised by contract topic', () => {
  const document = readRequired('../reference/sources.md');
  const found = headings(document);

  assert.ok(found.length > 0, 'sources.md has Markdown headings');
  assert.match(found[0], /market\s+desk/i, 'the title names Market Desk');
  assert.match(found[0], /sources?|sourcing/i, 'the title names the sources reference');
  assert.ok(
    found.length >= 7,
    `sources.md is organised into at least seven sections (headings: ${JSON.stringify(found)})`,
  );

  const preamble = document.slice(0, document.search(/^##\s/m));
  assert.match(normalize(preamble), /(states?|records?|defines?)/i, 'a scope paragraph introduces the document');
  assert.match(normalize(preamble), /source|sourcing/i, 'the scope paragraph frames source selection');

  const topics = [
    ['free-public default', /free|default/i],
    ['paid-source boundary (C-9)', /paid|C-9/i],
    ['budget (C-10)', /budget|spend|C-10/i],
    ['precedence (C-8)', /precedence|conflict|C-8/i],
    ['source language', /language|locali[sz]ation/i],
    ['assumptions and retrieval failure', /assumption|retrieval|failure/i],
  ];
  for (const [label, pattern] of topics) {
    assert.ok(
      found.some((heading) => pattern.test(heading)),
      `sources.md has a section for the ${label} (headings: ${JSON.stringify(found)})`,
    );
  }
});

test('free public sources are the default, and a paid source needs a named unmet requirement', () => {
  const document = readRequired('../reference/sources.md');

  hasSentence(
    document,
    [/\bfree\b/i, /\bpublic\b/i, /default/i],
    'free public sources are the default',
  );
  hasSentence(
    document,
    [/\bpaid\b/i, /(named\s+requirement|cannot\s+otherwise\s+be\s+met)/i, /(only\s+when|only\s+if|justif|clos|added)/i],
    'a paid source is added only when a named requirement cannot otherwise be met',
  );
});

test('every paid source is tied to the named requirement it closes', () => {
  const document = readRequired('../reference/sources.md');

  hasSentence(
    document,
    [/(each|every|any|all)\s+(paid|subscription)/i, /(named\s+requirement)/i, /(clos|tie|map|serves?|meets?|justif)/i],
    'every paid source is tied to the named requirement it closes',
  );

  for (const [label, pattern] of [
    ['consensus expectations', /consensus\s+expectations?/i],
    ['deep China macro history', /(deep\s+)?china\s+macro(\s+history)?/i],
  ]) {
    const found = sentences(document).find(
      (sentence) =>
        pattern.test(sentence) &&
        /(paid|subscription|provider)/i.test(sentence) &&
        REQUIREMENT_REF.test(sentence),
    );
    assert.ok(
      found,
      `sources.md ties the paid need "${label}" to the named requirement it closes; no sentence matched the need, a paid provider and a requirement reference`,
    );
  }
});

test('the C-9 paid permission is limited to consensus expectations and deep China macro history', () => {
  const document = readRequired('../reference/sources.md');

  hasSentence(
    document,
    [/(paid|subscription|provider)/i, /(only|limited|permitted|permission)/i, /consensus/i, /(deep\s+)?china\s+macro/i],
    'paid sources are permitted only for consensus expectations and deep China macro history',
  );
  hasSentence(
    document,
    [/(no\s+other|all\s+other|every\s+other)/i, /(paid|paid\s+source)/i, /(free|public)/i],
    'no need other than those two uses a paid source',
  );
});

test('a source the system cannot read is listed as inaccessible for settlement', () => {
  const document = readRequired('../reference/sources.md');

  hasSentence(
    document,
    [
      /(unreadable|cannot\s+(be\s+)?read|can\s+not\s+(be\s+)?read)/i,
      /(list|record|mark|shown|keep)/i,
      /inaccessible/i,
      /settlement/i,
    ],
    'an unreadable source is still listed as inaccessible for settlement purposes',
  );
});

test('institutional transcripts are used only where publicly available, with no paid subscription', () => {
  const document = readRequired('../reference/sources.md');

  hasSentence(
    document,
    [/(institutional\s+)?transcripts?/i, /(public|published|publicly\s+available)/i, /(only|where|no\s+paid)/i],
    'transcripts are used only where publicly available',
  );
  has(
    document,
    /(no|never|without)\s+(a\s+)?paid\s+(transcript\s+)?subscription|transcripts?[^.]{0,80}(no|never|not)\s+require/i,
    'no paid transcript subscription is required',
  );
});

test('a lapsed subscription yields unavailability and a stated gap with no reopened settlement', () => {
  const document = readRequired('../reference/sources.md');

  hasSentence(
    document,
    [/(lapse|lapses|lapsed|expires|ends)/i, /unavailable/i],
    'a lapsed paid source is treated as unavailable',
  );
  hasSentence(
    document,
    [/(affected\s+analys|affected\s+analysis|analyses?)/i, /gap/i, /(state|stated|record|reported)/i],
    'the affected analyses state the gap',
  );
  hasSentence(
    document,
    [/(past\s+settlements?|settled\s+claims?|settlement)/i, /(not|never|no)/i, /(reopen|reopened|re-open)/i],
    'past settlements are not reopened',
  );
});

test('the C-10 budget rule names a requirement per subscription, a quarterly review and the monthly ceiling', () => {
  const document = readRequired('../reference/sources.md');

  hasSentence(
    document,
    [/(each|every|subscription|paid)/i, /(named\s+requirement)/i, /(clos|tie|map|justif)/i],
    'each subscription closes a named requirement',
  );
  hasSentence(
    document,
    [/(quarter|quarterly)/i, /(review|reviewed)/i, /(spend|budget|cost|subscription)/i],
    'spend is reviewed quarterly',
  );
  hasSentence(
    document,
    [/(ceiling|cap|limit|budget)/i, /low\s+tens/i, /(US\s+dollars?|USD|\$)/i, /(per\s+month|monthly|a\s+month|\/\s*month)/i],
    'the working ceiling is in the low tens of US dollars per month',
  );
});

test('the C-8 precedence ladder is stated in full', () => {
  const document = readRequired('../reference/sources.md');

  for (const rung of LADDER_RUNGS) {
    const found = sentences(document).find(
      (sentence) =>
        rung.win.test(sentence) &&
        rung.lose.test(sentence) &&
        (!rung.also || rung.also.test(sentence)) &&
        /(over|before|above|wins|precedence|rather\s+than)/i.test(sentence),
    );
    assert.ok(found, `sources.md states the C-8 ladder rung: ${rung.name}`);
  }
});

test('the C-8 precedence ladder is applied explicitly to concrete source conflicts', () => {
  const document = readRequired('../reference/sources.md');

  const applied = sentences(document).filter((sentence) => {
    const named = rungsNamed(sentence);
    if (named < 1 || named > 2) return false;
    const conditional = /(when|where|if|rather\s+than|instead|in\s+practice|for\s+example)/i.test(sentence);
    const outcome = /(gap|held\s+out|inaccessible|unavailable|refus\w*|free\s+source|no\s+paid\s+source|stated|listed)/i.test(sentence);
    return conditional && outcome;
  });

  assert.ok(
    applied.length >= 2,
    `sources.md applies the C-8 ladder explicitly in at least two statements (found ${applied.length}); each must name one rung, a conflict and the concrete choice it forces`,
  );
});

test('news follows its source language, the arrangement is a norm, and analysis is in English', () => {
  const document = readRequired('../reference/sources.md');

  hasSentence(
    document,
    [/(news|headlines?|items?)/i, /source\s+language/i, /(follow|keep|remain|stay)/i],
    'news sections follow their source language',
  );
  hasSentence(
    document,
    [/(global|english)/i, /(china|chinese)/i, /(norm|expected|default)/i],
    'global-in-English and China-in-Chinese describe the expected norm',
  );
  has(
    document,
    /(norm|expected)[^.]{0,140}(not\s+(a\s+)?rule|does\s+not\s+override|never\s+overrides|gives?\s+way\s+to)/i,
    'the norm is not a rule that overrides the source',
  );
  hasSentence(document, [/(analysis|analyses)/i, /english/i], 'analysis is written in English');
});

test('A-1 is recorded: the reader has network access to public sources, and no behavior is valid without it', () => {
  const document = readRequired('../reference/sources.md');

  has(document, /\bA-1\b/, 'the A-1 assumption is labelled');
  hasSentence(
    document,
    [/network\s+access/i, /public\s+sources?/i],
    'the reader has network access to public sources',
  );
  hasSentence(
    document,
    [/(behaviou?r|run|analysis|retrieval)/i, /without/i, /(network|public\s+sources?)/i, /(no|not|never|invalid|fails?|gap)/i],
    'no behavior is valid without network access to public sources',
  );
});

test('A-2 is recorded: public sources stay accessible and predictable, and schedule-dependent behavior states its failure path', () => {
  const document = readRequired('../reference/sources.md');

  has(document, /\bA-2\b/, 'the A-2 assumption is labelled');
  hasSentence(
    document,
    [/public\s+sources?/i, /(remain|stay|are)/i, /(accessible|available)/i, /(predictable|schedule)/i],
    'public sources remain accessible and broadly predictable in schedule',
  );
  hasSentence(
    document,
    [/(schedule-dependent|schedule\s+dependent)/i, /(retrieval[-\s]+failure|failure\s+to\s+(fetch|retrieve)|retrieval\s+fails|failed\s+retrieval)/i, /(path|stated|gap|unavailable|held\s+out|never\s+filled)/i],
    'every schedule-dependent behavior states its retrieval-failure path',
  );
});

test('the release calendar, settlement and consensus expectations each state their retrieval-failure path', () => {
  const document = readRequired('../reference/sources.md');

  const behaviors = [
    [
      'the release calendar',
      /(release\s+calendar|calendar)/i,
      /(could\s+not\s+be\s+retrieved|cannot\s+be\s+retrieved|unavailable|retrieval[-\s]+failure)/i,
    ],
    [
      'settlement',
      /settle/i,
      /(unreadable|inaccessible|unavailable|not\s+published|open\s+outcome)/i,
    ],
    [
      'consensus expectations',
      /consensus/i,
      /(none\s+(is\s+)?recorded|no\s+consensus|not\s+published|unavailable)/i,
    ],
  ];

  for (const [label, behavior, failure] of behaviors) {
    const found = sentences(document).find(
      (sentence) =>
        behavior.test(sentence) &&
        failure.test(sentence) &&
        /(state|stated|mark|marked|record|recorded|list|listed|gap|report)/i.test(sentence),
    );
    assert.ok(
      found,
      `sources.md states the retrieval-failure path for ${label}; no sentence named the behavior, the failure and the stated consequence`,
    );
  }
});

test('A-3 is recorded: about ten minutes a day, with longer sessions at longer cadences', () => {
  const document = readRequired('../reference/sources.md');

  has(document, /\bA-3\b/, 'the A-3 assumption is labelled');
  hasSentence(
    document,
    [/(ten|10)\s+minutes/i, /(a\s+)?day|daily/i],
    'the reader can commit about ten minutes a day',
  );
  hasSentence(
    document,
    [/(longer\s+sessions?|longer\s+cadences?)/i, /(weekly|monthly|quarterly|yearly|longer)/i],
    'longer sessions are committed at longer cadences',
  );
});

test('A-4 is recorded: the reader reads English and Chinese, and the language rules rest on it', () => {
  const document = readRequired('../reference/sources.md');

  has(document, /\bA-4\b/, 'the A-4 assumption is labelled');
  hasSentence(
    document,
    [/reader/i, /(reads?|understands?)/i, /english/i, /chinese/i],
    'the reader reads English and Chinese',
  );
  has(
    document,
    /(NFR-7|C-3|language\s+rules?|content-language\s+rules?)[^.]{0,140}(rest|depend|rely)[^.]{0,80}(A-4|assumption|reader\s+reads)/i,
    'the language rules rest on the A-4 assumption',
  );
});

test('A-5 is recorded: statistics publish on schedule, and delay and revision are edge cases the settlement handles', () => {
  const document = readRequired('../reference/sources.md');

  has(document, /\bA-5\b/, 'the A-5 assumption is labelled');
  hasSentence(
    document,
    [/(official\s+statistics|statistics?)/i, /(usually|normally|generally)/i, /on\s+schedule/i],
    'official statistics usually publish on schedule',
  );
  hasSentence(
    document,
    [/(delays?|late)/i, /(revisions?|revised)/i, /edge\s+cases?/i],
    'delays and revisions are edge cases',
  );
  hasSentence(
    document,
    [/(revised?\s+figure|revision)/i, /(settle|re-settle|settlement|amendment)/i],
    'a revision settles on the revised figure and is recorded as an amendment',
  );
});
