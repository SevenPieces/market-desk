/**
 * inc8 / T-28 (R-051, R-070, R-073, R-088, R-096; design FR-29, NFR-7, NFR-10,
 * C-11, P-1) — durable static contract for the bilingual daily sample
 * `examples/sample-bilingual.md` and its self-contained
 * `examples/sample-bilingual.html`.
 *
 * CONTRACT
 *   `examples/sample-bilingual.md` is one bilingual daily artifact:
 *   - a daily header (`- Cadence: daily`, a `YYYY-MM-DD` date,
 *     `- Time zone: Asia/Shanghai`, `- Correction due: none|<date>`), the
 *     decision-support framing line, the five daily required sections in
 *     order, a title that names it as the bilingual sample, and a
 *     content-language declaration stating the FR-29/NFR-7 rules: news keeps
 *     its source language, analysis and reviews are written in English, and
 *     claims and lessons are the reader's own words in either language;
 *   - at least three selected items. At least one item's news is Chinese (its
 *     source language) and at least one item's news is English. Every item
 *     labels the language of its news (`- Source language: Chinese|English`)
 *     and the news text (`- What changed:`) agrees with that label. Every
 *     item's analysis fields (`- Channel:`, `- Reacting actors:`,
 *     `- Affected:`) and its `Domain:` are written in English and carry no
 *     Chinese characters;
 *   - every item is labelled `Mark: New` or `Mark: Follow-up`, a follow-up
 *     names the earlier item, and at least one of each appears;
 *   - at least one item is labelled `Status: Developing` or
 *     `Status: Unconfirmed`, carries an http(s) source link and is never
 *     phrased as settled fact (FR-40);
 *   - every item's explanation state is labelled
 *     `Explanation: withheld until attempted` (FR-11);
 *   - a `Claims settled since the previous run` section with at least two
 *     settled claims in the fixed line form
 *     `- Claim: <proposition> · Confidence: <n>% · Settled: <yes|no> · Lesson: <lesson>`;
 *     at least one proposition and at least one lesson are in Chinese (the
 *     reader's own words), and at least one proposition and at least one
 *     lesson are in English; every claim is followed by one system
 *     `- Review:` line written in English (FR-25, FR-29);
 *   - every source attribution is a fictitious `Example ...` source under
 *     `https://example.com/`, and the sample carries no personal data,
 *     credential, internal address or organisation-specific detail (P-1);
 *   - the sample passes `scripts/check-artifact.mjs`.
 *
 *   `examples/sample-bilingual.html` is its self-contained HTML counterpart:
 *   `<!doctype html>`, inline `<style>`, no `<link>`, `<script>`, `@import`,
 *   remote asset, iframe, media element or refresh, a `width=device-width`
 *   viewport, a `max-width` reading column for desktop-first use, and the same
 *   bilingual content as the Markdown (R-073, R-088).
 *
 * RED: neither sample file exists at the start of this role, so every case
 * fails with the missing-file assertion; T-28 creates the two samples.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MD_PATH = new URL('../examples/sample-bilingual.md', import.meta.url);
const HTML_PATH = new URL('../examples/sample-bilingual.html', import.meta.url);
const CLI_PATH = fileURLToPath(new URL('../scripts/check-artifact.mjs', import.meta.url));

const REQUIRED_DAILY_SECTIONS = [
  'Market summary',
  'Selected items',
  'Due retries and rehearsal prompts',
  'Claims settled since the previous run',
  'Claim invitation',
];

/** Any CJK ideograph; the news and the reader's words legitimately carry them. */
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

/** The one fixed settled-claim line form shared with the daily contract. */
const CLAIM_LINE =
  /^[-*]\s+Claim:\s*(?<proposition>\S.*?)\s+·\s+Confidence:\s*(?<confidence>\d{1,2})%\s+·\s+Settled:\s*(?<settled>yes|no)\s+·\s+Lesson:\s*(?<lesson>\S.*)$/;

const SETTLED_FACT_PHRASES =
  /\b(?:has been confirmed|is confirmed|confirmed that|settled fact|settled that)\b/i;

function readRequired(url, relativePath) {
  assert.ok(fs.existsSync(url), `${relativePath} does not exist yet; T-28 must create it`);
  return fs.readFileSync(url, 'utf8');
}

function readMarkdown() {
  return readRequired(MD_PATH, 'examples/sample-bilingual.md');
}

function readHtml() {
  return readRequired(HTML_PATH, 'examples/sample-bilingual.html');
}

function normalize(value) {
  return value.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasCjk(value) {
  return CJK.test(value);
}

/** The `## ` sections of the Markdown, keyed by heading, in document order. */
function sections(markdown) {
  const map = new Map();
  let current = null;
  let buffer = [];
  for (const line of markdown.split('\n')) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) {
      if (current !== null) map.set(current, buffer.join('\n'));
      current = match[1].trim();
      buffer = [];
    } else if (current !== null) {
      buffer.push(line);
    }
  }
  if (current !== null) map.set(current, buffer.join('\n'));
  return map;
}

function sectionBody(markdown, heading) {
  const body = sections(markdown).get(heading);
  assert.ok(body !== undefined, `the sample carries the "${heading}" section`);
  return body;
}

function headings(markdown) {
  return [...markdown.matchAll(/^##\s+(.+?)\s*$/gm)].map((match) => match[1].trim());
}

/** The selected items, split at each `### ` item heading. */
function itemBlocks(selectedItems) {
  return selectedItems
    .split(/^###\s+/m)
    .slice(1)
    .map((block) => block.trim())
    .filter(Boolean);
}

/** The value of one `- Field: value` line of an item block, or null. */
function field(block, name) {
  const pattern = new RegExp(`^[-*]\\s+${escapeRegExp(name)}\\s*:\\s*(.+)$`, 'm');
  const match = block.match(pattern);
  return match === null ? null : match[1].trim();
}

/** `Chinese`, `English` or `unknown`, from the item's `Source language:` label. */
function newsLanguage(block) {
  const value = field(block, 'Source language');
  if (value === null) return null;
  if (/^(?:Chinese|zh(?:-CN)?|中文)/i.test(value)) return 'Chinese';
  if (/^(?:English|en)(?=\b|$)/i.test(value)) return 'English';
  return 'unknown';
}

/** The claim line matches, in order, from the claims section. */
function claimLines(claimsSection) {
  return claimsSection
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+Claim:/.test(line))
    .map((line) => line.match(CLAIM_LINE));
}

/** Blocks that start at each claim line and run to the next claim line. */
function claimBlocks(claimsSection) {
  const blocks = [];
  let current = null;
  for (const line of claimsSection.split('\n')) {
    if (/^[-*]\s+Claim:/.test(line.trim())) {
      if (current !== null) blocks.push(current.join('\n'));
      current = [line.trim()];
    } else if (current !== null) {
      current.push(line);
    }
  }
  if (current !== null) blocks.push(current.join('\n'));
  return blocks;
}

/** One-line statements, with Markdown emphasis removed, for content checks. */
function statements(markdown) {
  return markdown
    .split('\n')
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map(normalize)
    .filter(Boolean);
}

/** HTML to readable text, keeping block boundaries, for content checks. */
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

test('the bilingual sample is a daily artifact with the five daily sections in order', () => {
  const markdown = readMarkdown();

  assert.match(markdown.split('\n')[0], /Bilingual/i, 'the title names the bilingual sample');
  assert.match(markdown, /^- Cadence: daily$/m);
  assert.match(markdown, /^- Date: \d{4}-\d{2}-\d{2}$/m);
  assert.match(markdown, /^- Time zone: Asia\/Shanghai$/m);
  assert.match(markdown, /^- Correction due: (?:none|\d{4}-\d{2}-\d{2})$/m, 'the header carries Correction due');
  assert.match(markdown, /decision support only, not advice/i, 'the decision-support framing is carried');

  const found = headings(markdown);
  let previous = -1;
  for (const heading of REQUIRED_DAILY_SECTIONS) {
    const at = found.indexOf(heading);
    assert.ok(at >= 0, `the daily required section "${heading}" is present`);
    assert.ok(at > previous, `the daily required section "${heading}" appears in the daily order`);
    previous = at;
  }
});

test('the sample declares the three content-language rules', () => {
  const said = statements(readMarkdown());
  const find = (patterns) => said.find((statement) => patterns.every((pattern) => pattern.test(statement)));

  assert.ok(
    find([/news/i, /source\s+language/i]),
    'the sample states that news keeps its source language',
  );
  assert.ok(
    find([/analysis/i, /English/i]),
    'the sample states that analysis is written in English',
  );
  assert.ok(
    find([/review/i, /English/i]),
    'the sample states that reviews are written in English',
  );
  assert.ok(
    find([
      /claims?/i,
      /lessons?/i,
      /reader(?:'s|’s)?\s+own\s+words/i,
      /(?:either|both)\s+language|English\s+or\s+Chinese/i,
    ]),
    "the sample states that claims and lessons are the reader's own words in either language",
  );
});

test('the news appears in more than one source language', () => {
  const items = itemBlocks(sectionBody(readMarkdown(), 'Selected items'));
  assert.ok(items.length >= 3, 'the bilingual sample carries at least three selected items');

  const chinese = items.filter((block) => newsLanguage(block) === 'Chinese');
  const english = items.filter((block) => newsLanguage(block) === 'English');
  assert.ok(chinese.length >= 1, 'at least one item carries news in Chinese, its source language');
  assert.ok(english.length >= 1, 'at least one item carries news in English');
});

test('every selected item labels the language of its news', () => {
  const items = itemBlocks(sectionBody(readMarkdown(), 'Selected items'));
  for (const [index, block] of items.entries()) {
    const language = newsLanguage(block);
    assert.ok(
      language === 'Chinese' || language === 'English',
      `item ${index + 1} carries a readable "- Source language: Chinese|English" label; saw "${field(block, 'Source language')}"`,
    );
  }
});

test('the news text is kept in the language its label names', () => {
  const items = itemBlocks(sectionBody(readMarkdown(), 'Selected items'));
  for (const [index, block] of items.entries()) {
    const language = newsLanguage(block);
    const news = field(block, 'What changed');
    assert.ok(news !== null && news.length > 0, `item ${index + 1} states What changed`);
    if (language === 'Chinese') {
      assert.ok(hasCjk(news), `item ${index + 1} keeps its Chinese news in Chinese, not in translation`);
    } else if (language === 'English') {
      assert.doesNotMatch(
        news,
        CJK,
        `item ${index + 1} keeps its English news in English; saw "${news}"`,
      );
    }
  }
});

test('the system analysis fields of every item are written in English', () => {
  const items = itemBlocks(sectionBody(readMarkdown(), 'Selected items'));
  for (const [index, block] of items.entries()) {
    for (const name of ['Domain', 'Channel', 'Reacting actors', 'Affected']) {
      const value = field(block, name);
      assert.ok(value !== null && value.length > 0, `item ${index + 1} carries "${name}"`);
      assert.doesNotMatch(
        value,
        CJK,
        `item ${index + 1}'s "${name}" is analysis and must be English; saw "${value}"`,
      );
    }
  }
});

test('every item is labelled new or follow-up, and a follow-up names the earlier item', () => {
  const items = itemBlocks(sectionBody(readMarkdown(), 'Selected items'));
  const marks = items.map((block) => field(block, 'Mark'));
  for (const [index, mark] of marks.entries()) {
    assert.match(
      mark,
      /^(?:New|Follow-up)$/i,
      `item ${index + 1} carries "- Mark: New|Follow-up"; saw "${mark}"`,
    );
    if (/^follow-up$/i.test(mark)) {
      assert.match(
        items[index],
        /^[-*]\s+Follows up:\s*item\s*\d+\s*$/im,
        `follow-up item ${index + 1} names the earlier item it follows up`,
      );
    }
  }
  assert.ok(marks.some((mark) => /^new$/i.test(mark)), 'the sample carries a new item');
  assert.ok(marks.some((mark) => /^follow-up$/i.test(mark)), 'the sample carries a follow-up item');
});

test('a developing or unconfirmed report is labelled, linked and never phrased as settled fact', () => {
  const items = itemBlocks(sectionBody(readMarkdown(), 'Selected items'));
  const flagged = items.filter((block) =>
    /^[-*]\s+Status:\s*(?:Developing|Unconfirmed)\s*$/im.test(block),
  );
  assert.ok(flagged.length >= 1, 'the sample includes a developing or unconfirmed report');

  for (const block of flagged) {
    assert.match(block, /^[-*]\s+Status:\s*(?:Developing|Unconfirmed)\s*$/im);
    assert.match(block, /https?:\/\//, 'the unconfirmed report carries its source link');
    assert.doesNotMatch(
      block,
      SETTLED_FACT_PHRASES,
      'the unconfirmed report is never phrased as settled fact',
    );
  }
});

test('every item labels its explanation state as withheld until attempted', () => {
  const items = itemBlocks(sectionBody(readMarkdown(), 'Selected items'));
  for (const [index, block] of items.entries()) {
    assert.match(
      block,
      /^[-*]\s+Explanation:\s*withheld until attempted\s*$/im,
      `item ${index + 1} labels its explanation as withheld until attempted`,
    );
  }
});

test("the settled claims keep the reader's words in either language", () => {
  const claimsSection = sectionBody(readMarkdown(), 'Claims settled since the previous run');
  const matches = claimLines(claimsSection);
  assert.ok(matches.length >= 2, 'the sample lists at least two settled claims');

  for (const [index, match] of matches.entries()) {
    assert.ok(
      match !== null,
      `claim ${index + 1} states its proposition, confidence, settlement and lesson in the fixed form "Claim: <proposition> · Confidence: <n>% · Settled: <yes|no> · Lesson: <lesson>"`,
    );
    const confidence = Number(match.groups.confidence);
    assert.ok(confidence >= 1 && confidence <= 99, `claim ${index + 1} states a confidence between 1 and 99`);
    assert.match(match.groups.proposition, /\S/, `claim ${index + 1} states its proposition`);
    assert.match(match.groups.lesson, /\S/, `claim ${index + 1} states its lesson`);
  }

  const propositions = matches.map((match) => match.groups.proposition);
  const lessons = matches.map((match) => match.groups.lesson);
  assert.ok(
    propositions.some(hasCjk),
    "at least one claim proposition is in Chinese — the reader's own words in either language",
  );
  assert.ok(
    lessons.some(hasCjk),
    "at least one lesson is in Chinese — the reader's own words in either language",
  );
  assert.ok(
    propositions.some((proposition) => !hasCjk(proposition)),
    'at least one claim proposition is in English',
  );
  assert.ok(
    lessons.some((lesson) => !hasCjk(lesson)),
    'at least one lesson is in English',
  );
});

test('the system review of each settled claim is written in English', () => {
  const claimsSection = sectionBody(readMarkdown(), 'Claims settled since the previous run');
  const blocks = claimBlocks(claimsSection);
  assert.ok(blocks.length >= 2, 'the sample lists at least two settled claims');

  for (const [index, block] of blocks.entries()) {
    const review = block.match(/^[-*]\s+Review:\s*(\S.*)$/m);
    assert.ok(review !== null, `claim ${index + 1} carries a system "- Review:" line`);
    assert.doesNotMatch(
      review[1],
      CJK,
      `claim ${index + 1}'s review is written in English; saw "${review[1]}"`,
    );
  }
});

test('the bilingual sample passes the shared static gate', () => {
  const result = spawnSync(process.execPath, [CLI_PATH, '--check', fileURLToPath(MD_PATH)], {
    encoding: 'utf8',
  });
  assert.equal(
    result.status,
    0,
    `the bilingual sample must pass the shared gate\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
  );
  assert.match(result.stdout, /^OK /m, 'the gate accepts the bilingual sample');
});

test('the HTML sibling is self-contained and openable with no network', () => {
  const html = readHtml();

  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<style[\s>]/i, 'the CSS is inline');
  assert.doesNotMatch(html, /<link\b/i, 'no external stylesheet or preload');
  assert.doesNotMatch(html, /<script\b/i, 'no script-dependent content');
  assert.doesNotMatch(html, /@import/i, 'no CSS import');
  assert.doesNotMatch(html, /url\(\s*["']?(?:https?:|\/\/)/i, 'no remote CSS asset');
  assert.doesNotMatch(
    html,
    /<(?:img|iframe|object|embed|video|audio|source)\b[^>]*(?:src|data)\s*=\s*["']?(?:https?:|\/\/)/i,
    'no remote embedded asset',
  );
  assert.doesNotMatch(html, /\bsrcset\s*=/i, 'no responsive remote image set');
  assert.doesNotMatch(html, /<base\b/i, 'no remote base URL');
  assert.doesNotMatch(html, /http-equiv\s*=\s*["']?refresh/i, 'no refresh to a remote page');
  assert.doesNotMatch(html, /\b(?:src|href)\s*=\s*["']\/\//i, 'no protocol-relative asset');
});

test('the HTML carries the same bilingual article as the Markdown', () => {
  const markdown = readMarkdown();
  const plain = normalize(htmlText(readHtml()));
  const items = itemBlocks(sectionBody(markdown, 'Selected items'));

  const chineseItem = items.find((block) => newsLanguage(block) === 'Chinese');
  assert.ok(chineseItem, 'the Markdown carries a Chinese news item');
  const chineseNews = field(chineseItem, 'What changed');
  assert.ok(
    plain.includes(normalize(chineseNews)),
    `the HTML carries the Chinese news text verbatim; missing "${chineseNews}"`,
  );

  const claimsSection = sectionBody(markdown, 'Claims settled since the previous run');
  const matches = claimLines(claimsSection);
  const chineseLesson = matches.map((match) => match.groups.lesson).find(hasCjk);
  assert.ok(chineseLesson, "the Markdown carries a lesson in the reader's Chinese words");
  assert.ok(
    plain.includes(normalize(chineseLesson)),
    `the HTML carries the Chinese lesson verbatim; missing "${chineseLesson}"`,
  );

  const englishReview = [...claimsSection.matchAll(/^[-*]\s+Review:\s*(\S.*)$/gm)]
    .map((match) => match[1].trim())
    .find((review) => !hasCjk(review));
  assert.ok(englishReview, 'the Markdown carries an English review');
  assert.ok(
    plain.includes(normalize(englishReview)),
    `the HTML carries the English review verbatim; missing "${englishReview}"`,
  );

  for (const heading of REQUIRED_DAILY_SECTIONS) {
    assert.ok(plain.includes(heading), `the HTML carries the "${heading}" section`);
  }
});

test('the HTML supports desktop-first reading with a phone-usable viewport', () => {
  const html = readHtml();

  const viewport = html.match(/<meta\b[^>]*\bname=["']viewport["'][^>]*>/i);
  assert.ok(viewport !== null, 'the HTML carries a viewport meta tag');
  assert.match(viewport[0], /width\s*=\s*device-width/i, 'the viewport uses the device width');
  assert.match(html, /max-width\s*:\s*\d+(?:px|rem|em|ch)/i, 'the reading column is width-bounded');
});

test('the Markdown artifact carries no external asset', () => {
  const markdown = readMarkdown();

  assert.doesNotMatch(markdown, /!\[[^\]]*\]\(\s*(?:https?:|\/\/)/i, 'no remote Markdown image');
  assert.doesNotMatch(
    markdown,
    /<(?:img|iframe|object|embed|video|audio|source)\b/i,
    'no embedded HTML asset',
  );
  assert.doesNotMatch(markdown, /<link\b|<script\b/i, 'no external stylesheet or script');
  assert.doesNotMatch(markdown, /url\(\s*["']?(?:https?:|\/\/)/i, 'no remote CSS asset');
});

test('the sample carries no personal data, credential, internal address or organisation detail', () => {
  const sources = [
    ['examples/sample-bilingual.md', readMarkdown()],
    ['examples/sample-bilingual.html', readHtml()],
  ];
  const hygiene = [
    { label: 'an email address', pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
    { label: 'a phone number', pattern: /(?:\+?86[-\s]?)?\b1[3-9]\d{9}\b/ },
    {
      label: 'a private or internal IP address',
      pattern:
        /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|127\.0\.0\.1)\b/,
    },
    {
      label: 'an internal host name',
      pattern: /\b(?:localhost|[A-Za-z0-9-]+\.(?:local|internal|intranet|lan|corp))\b/i,
    },
    {
      label: 'an internal file or share address',
      pattern: /(?:\bfile:\/\/|\\\\[A-Za-z0-9._-]+\\|\/home\/[A-Za-z0-9._-]+|~\/)/i,
    },
    {
      label: 'a credential or secret',
      pattern:
        /\b(?:password|passwd|passphrase|api\s*key|access\s*key|secret\s*key|auth\s*token|bearer\s+[A-Za-z0-9._-]{8,}|BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16})\b/i,
    },
    {
      label: 'a personal financial record',
      pattern: /\b(?:my|our)\s+(?:holdings|portfolio|positions|account|brokerage|net worth)\b/i,
    },
    {
      label: 'organisation-specific detail',
      pattern: /\b(?:my|our)\s+(?:employer|company|firm|organisation|organization|workplace|team)\b/i,
    },
  ];

  for (const [name, text] of sources) {
    for (const { label, pattern } of hygiene) {
      assert.doesNotMatch(text, pattern, `${name} must not carry ${label}`);
    }
  }
});

test('every source attribution is a fictitious example source, not a real outlet', () => {
  const markdown = readMarkdown();
  const sourceLines = [...markdown.matchAll(/^[-*]\s+Source:\s*(.+)$/gm)].map((match) =>
    match[1].trim(),
  );
  assert.ok(sourceLines.length >= 3, 'each selected item attributes its source');

  for (const line of sourceLines) {
    assert.match(line, /\bExample\b/i, `the source name is generic; saw "${line}"`);
    assert.match(line, /https:\/\/example\.com\//i, `the source link is a placeholder; saw "${line}"`);
  }
});
