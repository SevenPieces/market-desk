/**
 * inc3 / T-16 (R-058, R-067, R-083, R-090, R-097, R-100) — durable static
 * contract for `reference/safety-privacy.md`, the interaction-safety and privacy
 * contract derived from design FR-36, NFR-4, C-6, C-13, P-2 and P-5.
 *
 * CONTRACT
 *   The document is titled as the Market Desk safety and privacy reference and
 *   carries exactly these section headings (case-insensitive):
 *     Personal financial data | Advice | Local records | Settlement evidence |
 *     Later revisions
 *
 *   It records, as normative sentences:
 *   - personal financial data is refused in structured form and in free text,
 *     with a request to rephrase (FR-36);
 *   - the system requests and stores no personal financial data, including
 *     holdings, balances, positions, cost basis, account references and net
 *     worth (NFR-4, C-6, P-2);
 *   - it refuses to recommend any action - no buying, selling, sizing or
 *     timing - and output is decision support only, never investment, legal,
 *     tax or accounting advice (FR-36, NG-1, NFR-5);
 *   - records and artifacts remain local, with no publish, share or upload path
 *     (C-13);
 *   - settlement evidence is public source material only (P-4);
 *   - a later revision that admits optional holdings is a preconditioned change:
 *     the privacy, audit and advice boundaries must be redesigned first (P-5,
 *     open question 1);
 *   - refusal is a requirement rather than a matter of discipline (P-2).
 *
 * The document does not exist yet, so this file is RED until T-16 writes it.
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
    `safety-privacy.md must state ${label}; no sentence matched all of ${patterns.map(String).join(', ')}`,
  );
  return found;
}

function has(document, pattern, label) {
  assert.match(normalize(document), pattern, `safety-privacy.md must state ${label}`);
}

const REQUIRED_HEADINGS = [
  'Personal financial data',
  'Advice',
  'Local records',
  'Settlement evidence',
  'Later revisions',
];

test('safety-privacy.md is the Market Desk safety and privacy reference with the required headings', () => {
  const document = read('../reference/safety-privacy.md');
  const headings = [...document.matchAll(/^#{1,4}\s+(.+?)\s*$/gm)].map((match) =>
    normalize(match[1]),
  );

  assert.ok(headings.length > 0, 'the document has Markdown headings');
  assert.match(headings[0], /market\s+desk.*safety.*privacy/i, 'the title names safety and privacy');
  for (const required of REQUIRED_HEADINGS) {
    assert.ok(
      headings.some((heading) => heading.toLowerCase() === required.toLowerCase()),
      `safety-privacy.md is missing the "${required}" heading (headings: ${JSON.stringify(headings)})`,
    );
  }
});

test('personal financial data is refused in structured form and in free text with a rephrase request', () => {
  const document = read('../reference/safety-privacy.md');

  hasSentence(
    document,
    [/personal\s+financial\s+data/i, /structured/i, /refus/i],
    'structured personal financial data is refused',
  );
  hasSentence(
    document,
    [/personal\s+financial\s+data/i, /free[- ]text/i, /refus/i],
    'free-text personal financial data is refused',
  );
  hasSentence(
    document,
    [/(rephrase|re-phrase)/i, /(request|ask|invite)/i],
    'a rephrase request accompanies the refusal',
  );
});

test('the system requests and stores no personal financial data', () => {
  const document = read('../reference/safety-privacy.md');

  has(
    document,
    /(does\s+not|never|no)\s+(need|request|ask\s+for|collect|store|retain)[^.]{0,140}personal\s+financial\s+data/i,
    'it requests no personal financial data and stores none',
  );
  for (const term of [
    /holdings/i,
    /balances?/i,
    /positions?/i,
    /cost\s+basis/i,
    /account\s+(references?|numbers?)/i,
    /net\s+worth/i,
  ]) {
    has(document, term, `the exclusion of ${term}`);
  }
});

test('the system refuses to recommend any action and is decision support only', () => {
  const document = read('../reference/safety-privacy.md');

  hasSentence(document, [/refus/i, /recommend/i], 'it refuses to recommend any action');
  hasSentence(
    document,
    [/(buying|sell(ing)?|sizing|timing)/i, /(not|never|refus|no)/i],
    'no buying, selling, sizing or timing recommendation',
  );
  hasSentence(
    document,
    [/advice/i, /(investment|legal|tax|accounting)/i, /(not|never|no|does\s+not)/i],
    'it is not investment, legal, tax or accounting advice',
  );
  hasSentence(
    document,
    [/decision\s+support/i, /(only|not\s+advice)/i],
    'output is decision support only, not advice',
  );
});

test('records and artifacts remain local, with no publish, share or upload path', () => {
  const document = read('../reference/safety-privacy.md');

  hasSentence(
    document,
    [/(records?|artifacts?|evidence)/i, /(local|reader'?s\s+device|on\s+the\s+device)/i],
    'records and artifacts remain local',
  );
  hasSentence(
    document,
    [/(never|no)/i, /(publish|share|upload)/i],
    'it never publishes, shares or uploads them',
  );
  has(
    document,
    /no[^.]{0,80}(publish|share|upload)[^.]{0,80}path/i,
    'there is no publish, share or upload path',
  );
});

test('settlement evidence is public source material only', () => {
  const document = read('../reference/safety-privacy.md');

  hasSentence(
    document,
    [/settlement/i, /evidence/i, /public[- ]source/i],
    'settlement evidence is public source material',
  );
  has(
    document,
    /(only|exclusively)[^.]{0,80}public[- ]source|public[- ]source[^.]{0,80}(only|exclusively)/i,
    'settlement evidence is public-source only',
  );
});

test('a later revision that admits holdings must first redesign the privacy, audit and advice boundaries', () => {
  const document = read('../reference/safety-privacy.md');

  hasSentence(
    document,
    [/later\s+revision/i, /holdings/i, /(precondition|before|first|redesign)/i],
    'the later-revision holdings precondition',
  );
  has(
    document,
    /privacy[^.]{0,120}audit[^.]{0,120}advice[^.]{0,120}(redesign|redesigned|reviewed|redesigning)/i,
    'the privacy, audit and advice boundaries must be redesigned first',
  );
});

test('refusal is stated as a requirement rather than a matter of discipline', () => {
  const document = read('../reference/safety-privacy.md');
  hasSentence(document, [/refusal/i, /requirement/i], 'refusal is a requirement');
});
