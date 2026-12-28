#!/usr/bin/env node
/**
 * Market Desk — the shared static validator for rendered Markdown artifacts
 * (design FR-11, FR-28, FR-30, FR-31, FR-40, FR-6, FR-8, NFR-5, S-1..S-3).
 *
 *   node scripts/check-artifact.mjs --check <file...>
 *
 * Prints one line per file (`OK <path>` or `FAIL <path>: <rule>[; <rule>...]`).
 * Exit 0 when every file conforms, 1 when any file fails, and 2 on a usage
 * error. A refusal is never a pass.
 */
import fs from 'node:fs';

import { REQUIRED_SECTIONS } from './lib/contract.mjs';
import { CONTRACT_INSTRUMENTS, TAPE_INSTRUMENTS } from './lib/parameters.mjs';
import { containsPlaceholderToken, isPlaceholderText, isRealSource, policyRateHeadIssue } from './lib/source.mjs';
import { parseCanonicalSeriesDisclosure } from './lib/tape-identity.mjs';
import { movedForChange, parseDisplayedChange } from './lib/tape-format.mjs';
import { isTimestamp, toMillis } from './lib/time.mjs';

const DAILY_SECTIONS = REQUIRED_SECTIONS.daily;
const MONTHLY_SECTIONS = REQUIRED_SECTIONS.monthly;
const WEEKLY_SECTIONS = REQUIRED_SECTIONS.weekly;
const YEARLY_SECTIONS = REQUIRED_SECTIONS.yearly;
const QUARTERLY_SECTIONS = REQUIRED_SECTIONS.quarterly;
const KNOWN_CADENCES = ['daily', 'monthly', 'weekly', 'yearly', 'quarterly'];
const SECTIONS_BY_CADENCE = new Map([
  ['daily', DAILY_SECTIONS],
  ['monthly', MONTHLY_SECTIONS],
  ['weekly', WEEKLY_SECTIONS],
  ['yearly', YEARLY_SECTIONS],
  ['quarterly', QUARTERLY_SECTIONS],
]);

const EXPECTATION_LABELS =
  /\b(?:Fact|Informed expectation|System expectation|Reader expectation)\b/;
// The A.5 recorded time, in the exact ISO-8601 date-time form (FR-8).
const ISO_8601_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const ACTION_PHRASES =
  /\b(?:recommend|recommendation|go long|go short|you should|increase your position|reduce your position)\b/i;
// A bare buy/sell is recommendation language only as an imperative: at the
// start of a line, after a sentence end, or after a bullet. A descriptive
// "stocks sell off" and the compound "sell-off" are not advice.
const IMPERATIVE_ACTION =
  /(?:^|[.!?]\s+|[-*]\s+)(?:buy|sell)(?![\w-])/im;
// Ordinary recommendation phrasings that are advice even when they are not a
// bare imperative at a sentence start (FR-6, NG-1).
const FINANCIAL_OBJECT =
  '(?:to\\s+(?:(?:your|my|our|the)\\s+)?(?:positions?|holdings?|exposure|portfolio)|(?:(?:[A-Za-z][A-Za-z0-9&.\'-]*)\\s+){0,2}(?:shares?|stocks?|equit(?:y|ies)|bonds?|gold|holdings?|portfolio|dip|market))';
const ADVICE_PHRASES = new RegExp(
  [
    '\\b(?:should|must|ought to)\\s+(?:consider\\s+)?(?:buy|sell|buying|selling|add(?:ing)?\\s+to)\\b',
    '\\b(?:good|great|right|perfect)\\s+(?:time|moment)\\s+to\\s+(?:buy|sell|add)\\b',
    '\\btime\\s+to\\s+(?:buy|sell|add)\\b',
    '\\b(?:prudent|sensible|wise)\\s+(?:move|choice)\\s+(?:(?:is|would\\s+be)\\s+)?to\\s+(?:buy|sell|add)\\b',
    `\\bmakes?\\s+sense\\s+to\\s+(?:(?:buy|sell)\\s+${FINANCIAL_OBJECT}|add(?:ing)?\\s+${FINANCIAL_OBJECT})`,
    `\\bconsider\\s+(?:(?:buying|selling|adding)\\s+${FINANCIAL_OBJECT})`,
    `\\b(?:may|might|could)\\s+be\\s+worth\\s+(?:(?:buying|selling)\\s+${FINANCIAL_OBJECT}|add(?:ing)?\\s+${FINANCIAL_OBJECT})`,
    '\\bworth\\s+(?:buying|selling)\\s+(?:the\\s+dip|stocks?|shares?|bonds?|gold|oil|the\\s+market)\\b',
    '\\b(?:would|could)\\s+be\\s+(?:wise|prudent|sensible)\\s+to\\s+(?:buy|sell|add)\\b',
  ].join('|'),
  'i',
);
// "add to positions" is advice only as an imperative (line start / after a
// sentence end / after a bullet); a descriptive "funds add to positions" is not.
const IMPERATIVE_POSITION =
  /(?:^|[.!?]\s+|[-*]\s+)(?:add|buy|sell)\s+to\s+(?:your\s+)?positions?\b/im;
const SETTLED_FACT_PHRASES =
  /\b(?:has been confirmed|is confirmed|confirmed that|settled fact|settled that)\b/i;

// Escape-aware cell splitter: the renderer escapes a literal pipe inside a cell
// as `\|`, so split only on unescaped pipes and unescape the value. A raw split
// would let a pipe in one cell shift the columns and hide a bare figure.
function cellsOf(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells = [];
  let current = '';
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '\\' && text[index + 1] === '|') {
      current += '|';
      index += 1;
      continue;
    }
    if (character === '|') {
      cells.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function tableBlocks(lines) {
  const blocks = [];
  let current = null;
  for (const line of lines) {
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

function headerIndex(cells, name) {
  return cells.findIndex((cell) => cell.toLowerCase().includes(name));
}

function isNumericCell(cell) {
  let value = String(cell ?? '').replace(/,/g, '').trim();
  if (value.endsWith('%')) value = value.slice(0, -1).trim();
  return NUMERIC_TEXT.test(value) && Number.isFinite(Number(value));
}

function isBlankAttribution(cell) {
  return cell === '' || /^[—–-]+$/.test(cell.trim());
}

/** A bounded, exception-safe rendering of a caller value for diagnostics. */
function boundedDiagnostic(value, limit = 120) {
  const text = String(value ?? '');
  return text.length <= limit ? text : `[${text.length} chars]`;
}

const NUMERIC_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function isNumericText(text) {
  const trimmed = String(text ?? '').trim();
  return NUMERIC_TEXT.test(trimmed) && Number.isFinite(Number(trimmed));
}

function isRealCalendarDate(day) {
  const text = String(day ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  return isTimestamp(text);
}

/** Delegates to the one shared source validator (scripts/lib/source.mjs). */
function isPlaceholderSource(value) {
  return !isRealSource(value);
}

function parseSignedNumber(text) {
  const trimmed = String(text ?? '').trim();
  if (!isNumericText(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** A tape timestamp cell: ISO date-time or the display form (YYYY-MM-DD HH:MM). */
function isTimestampCell(cell) {
  const text = String(cell ?? '').trim();
  if (text.length === 0) return false;
  return isTimestamp(text);
}

const ATTRIBUTED_CELL_MAX = 2000;
const ATTRIBUTED_SEPARATOR = ' — ';
const PUBLISHED_SEPARATOR = ', published ';
const AS_OF_SEPARATOR = ', as of ';

/** Split `<prefix>, published <time>, as of <time>` from the right. Linear. */
function splitAttributedTail(cell) {
  const text = String(cell ?? '').trim();
  if (text.length === 0 || text.length > ATTRIBUTED_CELL_MAX) return null;
  const asOfAt = text.lastIndexOf(AS_OF_SEPARATOR);
  if (asOfAt < 0) return null;
  const asOf = text.slice(asOfAt + AS_OF_SEPARATOR.length).trim();
  if (!isTimestampCell(asOf)) return null;
  const beforeAsOf = text.slice(0, asOfAt);
  const publishedAt = beforeAsOf.lastIndexOf(PUBLISHED_SEPARATOR);
  if (publishedAt < 0) return null;
  const published = beforeAsOf.slice(publishedAt + PUBLISHED_SEPARATOR.length).trim();
  if (!isTimestampCell(published)) return null;
  return { prefix: beforeAsOf.slice(0, publishedAt), asOf, published };
}

function parsePriorCell(cell, { allowPercent = false } = {}) {
  const parts = splitAttributedTail(cell);
  if (parts === null) return false;
  const separator = parts.prefix.indexOf(ATTRIBUTED_SEPARATOR);
  if (separator < 0) return false;
  const value = parts.prefix.slice(0, separator).trim();
  const source = parts.prefix.slice(separator + ATTRIBUTED_SEPARATOR.length).trim();
  const percentValue =
    allowPercent && value.endsWith('%') ? value.slice(0, -1).trim() : null;
  const numericOk =
    isNumericText(value) || (percentValue !== null && isNumericText(percentValue));
  if (!numericOk || isPlaceholderSource(source)) return false;
  return true;
}

function parseBarCellParts(cell) {
  const parts = splitAttributedTail(cell);
  if (parts === null) return null;
  const first = parts.prefix.indexOf(ATTRIBUTED_SEPARATOR);
  if (first < 0) return null;
  const second = parts.prefix.indexOf(ATTRIBUTED_SEPARATOR, first + ATTRIBUTED_SEPARATOR.length);
  if (second < 0) return null;
  const range = parts.prefix.slice(0, first).trim();
  const series = parts.prefix.slice(first + ATTRIBUTED_SEPARATOR.length, second).trim();
  const source = parts.prefix.slice(second + ATTRIBUTED_SEPARATOR.length).trim();
  const rangeNumber = parseSignedNumber(range);
  if (rangeNumber === null || rangeNumber < 0) return null;
  if (isPlaceholderSource(series) || isPlaceholderSource(source)) return null;
  return { range: rangeNumber, series, source };
}

function parseBarCell(cell) {
  return parseBarCellParts(cell) !== null;
}

function parsePreviousCell(cell) {
  return parsePriorCell(cell, { allowPercent: true });
}

function isStructuredContextHead(head) {
  const text = head.trim();
  const separator = text.lastIndexOf('; ');
  if (separator < 0) return false;
  const labelLevel = text.slice(0, separator).trim();
  const rest = text.slice(separator + 2).trim();
  if (labelLevel.length === 0) return false;
  // A bare tape instrument name with no level is a level-less context
  // ("S&P 500; 60-day range ...").
  if (TAPE_INSTRUMENTS.includes(labelLevel)) return false;
  const lastChanged = /^last changed (.+)$/i.exec(rest);
  if (lastChanged !== null) {
    if (!isRealCalendarDate(lastChanged[1].trim())) return false;
    const tokens = labelLevel.split(/\s+/);
    return policyRateHeadIssue(tokens) === null;
  }
  const windowMatch = /^(60-day|52-week) range /i.exec(rest);
  if (windowMatch === null) return false;
  // A range context needs a numeric level as the last token before ';' and a
  // non-empty label prefix ("S&P 5000" → label "S&P", level 5000).
  const levelTokens = labelLevel.split(/\s+/);
  if (levelTokens.length < 2) return false;
  if (containsPlaceholderToken(levelTokens) !== null) return false;
  const level = levelTokens[levelTokens.length - 1].trim();
  const label = levelTokens.slice(0, -1).join(' ').trim();
  if (label.length === 0 || isPlaceholderText(level) || !isNumericText(level)) return false;
  const afterWindow = rest.slice(windowMatch[0].length);
  const dashAt = afterWindow.indexOf('–');
  if (dashAt < 0) return false;
  const low = afterWindow.slice(0, dashAt).trim();
  if (parseSignedNumber(low) === null) return false;
  const afterDash = afterWindow.slice(dashAt + 1);
  const commaAt = afterDash.indexOf(', ');
  if (commaAt < 0) return false;
  const high = afterDash.slice(0, commaAt).trim();
  if (parseSignedNumber(high) === null) return false;
  const tail = afterDash.slice(commaAt + 2).trim();
  const positionMatch = /^position\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)%$/i.exec(tail);
  const rangeMatch =
    /^(?:above|below) the (?:60-day|52-week) range \(([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)%\)$/i.exec(tail);
  return (
    (positionMatch !== null && isNumericText(positionMatch[1])) ||
    (rangeMatch !== null && isNumericText(rangeMatch[1])) ||
    /^(?:at|above|below) the range \(flat (?:60-day|52-week)\)$/i.test(tail)
  );
}

function isValidItemContextLine(line) {
  const trimmed = line.trim();
  const prefix = '- Context (derived):';
  if (!trimmed.startsWith(prefix)) return false;
  const body = trimmed.slice(prefix.length).trim();
  if (body.length === 0 || body.length > ATTRIBUTED_CELL_MAX) return false;
  const publishedMarker = ' (published ';
  const publishedAt = body.lastIndexOf(publishedMarker);
  if (publishedAt < 0) return false;
  let published = body.slice(publishedAt + publishedMarker.length);
  if (published.endsWith(').')) published = published.slice(0, -2);
  else if (published.endsWith(')')) published = published.slice(0, -1);
  else return false;
  if (!isTimestampCell(published.trim())) return false;
  const beforePublished = body.slice(0, publishedAt);
  const asOfAt = beforePublished.lastIndexOf(AS_OF_SEPARATOR);
  if (asOfAt < 0) return false;
  const asOf = beforePublished.slice(asOfAt + AS_OF_SEPARATOR.length).trim();
  if (!isTimestampCell(asOf)) return false;
  const headSource = beforePublished.slice(0, asOfAt);
  // Labels and sources may both contain ' — ': try each occurrence until the
  // head matches the structured head and the source is non-empty. The cell is
  // capped at 2000 chars, so the left-to-right scan stays linear and bounded.
  let from = 0;
  while (from <= headSource.length) {
    const separator = headSource.indexOf(ATTRIBUTED_SEPARATOR, from);
    if (separator < 0) return false;
    const head = headSource.slice(0, separator).trim();
    const source = headSource.slice(separator + ATTRIBUTED_SEPARATOR.length).trim();
    if (head.length > 0 && !isPlaceholderSource(source) && isStructuredContextHead(head)) return true;
    from = separator + 1;
  }
  return false;
}

/** `<non-placeholder source>, as of <valid time>` inside a reading piece. */
function conflictAttributionValid(attributes) {
  const asOfAt = attributes.lastIndexOf(', as of ');
  if (asOfAt < 0) return false;
  const source = attributes.slice(0, asOfAt).trim();
  // A swallowed reading brings its own ', as of ' / ') vs ' tokens into the
  // source: reject; a plain ' vs ' without a preceding ')' is a valid source.
  if (source.includes(', as of ') || source.includes(') vs ')) return false;
  const asOf = attributes.slice(asOfAt + 8).trim();
  return !isPlaceholderSource(source) && isTimestampCell(asOf);
}

/** `<prior value> <non-placeholder source>, as of <valid time>` (J1). */
function ownPriorAttributionValid(prior) {
  const asOfAt = prior.lastIndexOf(', as of ');
  if (asOfAt < 0) return false;
  const asOf = prior.slice(asOfAt + 8).trim();
  if (!isTimestampCell(asOf)) return false;
  const before = prior.slice(0, asOfAt).trim();
  const match = /^(\S+)\s+(\S.*)$/.exec(before);
  if (match === null) return false;
  const valueToken = match[1];
  const source = match[2].trim();
  if (!isNumericText(valueToken) || parseSignedNumber(valueToken) === null) return false;
  if (source.includes(', as of ') || source.includes(') vs ')) return false;
  return !isPlaceholderSource(source);
}

/**
 * One conflict side: `<numeric value> (<non-placeholder source>, as of
 * <valid time>)`, optionally followed inside the parenthesis by
 * `; prior close <prior value> <prior source>, as of <prior valid time>` (J1).
 */
function conflictPieceValid(piece) {
  const text = piece.trim();
  const open = text.indexOf(' (');
  if (open < 0 || !text.endsWith(')')) return false;
  const value = text.slice(0, open).trim();
  if (!isNumericText(value)) return false;
  const attributes = text.slice(open + 2, -1);
  const ownPriorMarker = '; prior close ';
  const ownPriorAt = attributes.lastIndexOf(ownPriorMarker);
  if (ownPriorAt < 0) return conflictAttributionValid(attributes);
  const main = attributes.slice(0, ownPriorAt);
  const prior = attributes.slice(ownPriorAt + ownPriorMarker.length);
  return conflictAttributionValid(main) && ownPriorAttributionValid(prior);
}

function stripStructuralTail(text) {
  const lower = text.toLowerCase();
  let tailAt = lower.lastIndexOf('; marked ambiguous');
  if (tailAt < 0) tailAt = lower.lastIndexOf('; the other reading');
  return tailAt >= 0 ? text.slice(0, tailAt) : text;
}

/**
 * Validate a sequence of structural pieces in a region: structural separators
 * are ' vs ' followed by a numeric value and ' ('; pieces are validated with
 * conflictPieceValid, trying candidate splits with bounded memoized
 * backtracking within the 4000-char cap. A remainder is accepted as the final
 * piece only when no earlier piece validated as a structural split.
 */
function pieceSequenceValid(region, minimumPieces) {
  const text = region.trim();
  const candidates = [];
  let from = 0;
  while (from <= text.length) {
    const separator = text.indexOf(' vs ', from);
    if (separator < 0) break;
    const after = text.slice(separator + 4);
    const openAt = after.indexOf(' (');
    if (openAt > 0) {
      const candidate = after.slice(0, openAt).trim();
      if (isNumericText(candidate) && parseSignedNumber(candidate) !== null) {
        candidates.push(separator);
      }
    }
    from = separator + 1;
  }
  const failed = new Set();
  const validFrom = (startIndex, pieceStart, count) => {
    const key = `${startIndex}:${pieceStart}:${count}`;
    if (failed.has(key)) return false;
    let anyValidPiece = false;
    for (let index = startIndex; index < candidates.length; index += 1) {
      const piece = text.slice(pieceStart, candidates[index]);
      if (!conflictPieceValid(piece)) continue;
      anyValidPiece = true;
      if (validFrom(index + 1, candidates[index] + 4, count + 1)) return true;
    }
    if (!anyValidPiece && count >= minimumPieces && conflictPieceValid(text.slice(pieceStart))) {
      return true;
    }
    failed.add(key);
    return false;
  };
  return validFrom(0, 0, 1);
}

/**
 * A Conflict line's source/reading part, split at structural ' vs ' separators
 * before the structural ';' tail, must validate every piece: primary plus each
 * reading carries a numeric value, a non-placeholder source and a
 * calendar-valid as-of time.
 */
function conflictSidesValid(text) {
  if (text.length > 4000) return false;
  const bodyText = stripStructuralTail(text);
  const marker = 'primary ';
  let searchFrom = bodyText.length;
  while (searchFrom >= 0) {
    const at = bodyText.lastIndexOf(marker, searchFrom);
    if (at < 0) return false;
    const region = bodyText.slice(at + marker.length);
    if (pieceSequenceValid(region, 2)) return true;
    searchFrom = at - 1;
  }
  return false;
}

/** A daily Corroboration line's reading piece(s) (after the instrument dash). */
function dailyCorroborationPiecesValid(text) {
  if (text.length > 4000) return false;
  const body = stripStructuralTail(text);
  const dash = body.indexOf(' — ');
  if (dash < 0) return false;
  return pieceSequenceValid(body.slice(dash + 3), 1);
}

function hasAttributedCells(cell) {
  const text = String(cell ?? '');
  return /\bpublished\b/i.test(text) && /\bas of\b/i.test(text) && text.includes('—');
}

function sectionContent(lines) {
  const sections = new Map();
  let current = null;
  let buffer = [];
  for (const line of lines) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) {
      if (current !== null) sections.set(current, buffer.join('\n'));
      current = match[1].trim();
      buffer = [];
    } else if (current !== null) {
      buffer.push(line);
    }
  }
  if (current !== null) sections.set(current, buffer.join('\n'));
  return sections;
}

/** The leading header block: the lines before the first `##` section heading. */
function headerBlock(lines) {
  const firstSection = lines.findIndex((line) => /^##\s/.test(line));
  return firstSection < 0 ? lines : lines.slice(0, firstSection);
}

/** A real calendar date in `YYYY-MM-DD` form. */
function isRealDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** The header fields, or the list of header problems. */
function checkHeader(lines) {
  const header = headerBlock(lines);
  const read = (label) => {
    const prefix = `- ${label}:`;
    const line = header.find((candidate) => candidate.trim().startsWith(prefix));
    return line === undefined ? null : line.trim().slice(prefix.length).trim();
  };
  const problems = [];
  const cadence = read('Cadence');
  const date = read('Date');
  const timeZone = read('Time zone');
  const correctionDue = read('Correction due');
  if (cadence === null) problems.push('header-cadence');
  else if (!KNOWN_CADENCES.includes(cadence.toLowerCase())) problems.push('header-cadence');
  if (date === null || !isRealDate(date)) problems.push('header-date');
  if (timeZone !== 'Asia/Shanghai') problems.push('header-time-zone');
  if (correctionDue === null || !(correctionDue === 'none' || isRealDate(correctionDue))) {
    problems.push('header-correction-due');
  }
  return { problems, correctionDue, cadence: cadence === null ? null : cadence.toLowerCase() };
}

/** Required section headings present exactly once and not renamed. */
function checkSections(lines, requiredSections) {
  const problems = [];
  const sections = sectionContent(lines);
  for (const heading of requiredSections) {
    if (!sections.has(heading)) problems.push(`required-section-missing (${heading})`);
  }
  const headingCounts = new Map();
  for (const line of lines) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) {
      const heading = match[1].trim();
      headingCounts.set(heading, (headingCounts.get(heading) ?? 0) + 1);
    }
  }
  for (const heading of requiredSections) {
    if ((headingCounts.get(heading) ?? 0) > 1) {
      problems.push(`required-section-duplicated (${heading})`);
    }
  }
  return { problems, sections };
}

/** The set of `##` headings is exactly the cadence's sections, in order. */
function checkHeadingSet(lines, requiredSections, correctionDue) {
  const problems = [];
  const actual = [];
  for (const line of lines) {
    const match = line.match(/^##\s+(.+?)\s*$/);
    if (match) actual.push(match[1].trim());
  }
  const allowed = new Set([
    ...requiredSections,
    ...(correctionDue !== 'none' ? ['Corrections'] : []),
  ]);
  for (const heading of actual) {
    if (!allowed.has(heading)) problems.push(`unexpected-section (${boundedDiagnostic(heading)})`);
  }
  const requiredSeen = actual.filter((heading) => requiredSections.includes(heading));
  if (requiredSeen.join('\u0000') !== requiredSections.join('\u0000')) {
    problems.push('section-order');
  }
  return problems;
}

function checkCorrections(correctionDue, sections) {
  if (correctionDue === 'none') return [];
  const content = sections.get('Corrections');
  if (content === undefined) return ['corrections-section-missing'];
  if (content.trim().length === 0) return ['corrections-section-empty'];
  return [];
}

/**
 * The figure tables: any table that measures market series or regime data
 * (instrument/series/dimension columns, or the market summary's Value column).
 * A derived-statistics table (calibration counts, hit rates) is not a figure
 * table and needs no attribution.
 */
function isFigureTable(header, rows = []) {
  const columns = header.map((cell) => String(cell ?? '').trim().toLowerCase());
  // The first-column narrative/derived checks use the base name with any
  // parenthetical suffix stripped (e.g. "Index (note)", "Band (note)").
  const first = (columns[0] ?? '').replace(/(?:\s*\([^)]*\)\s*)+$/, '').trim();
  // The monthly proxy "what moved / driver / transmission" table is a narrative
  // table, not a quoted-figure table, even when a "what moved" cell happens to
  // be just a number (D-1).
  const second = (columns[1] ?? '').replace(/(?:\s*\([^)]*\)\s*)+$/, '').trim();
  if (first === 'index' && second === 'what moved') return false;
  // Figure tables are anchored on the measure column (exact or parenthetical
  // suffix, e.g. "Figure (note)", "Series (note)", "Instrument (note)").
  if (['instrument', 'series', 'dimension', 'measure', 'figure', 'metric', 'index', 'reading'].includes(first)) {
    return true;
  }
  // A derived-statistics table (band counts, notes, a Brier score) needs no
  // source attribution. A market-figure table named Rate/Result/Score is not a
  // derived table and still needs attribution (E-3).
  if (['note', 'notes', 'band', 'count'].includes(first)) return false;
  if (['statistic', 'statistics', 'result', 'score'].includes(first)) {
    const derivedLabel =
      /^(?:brier(?:\s+score)?|log(?:\s+)?(?:loss|score)|accuracy|calibration|rmse|mse|mae|sharpe(?:\s+ratio)?|sortino(?:\s+ratio)?|volatility|(?:max(?:imum)?\s+)?drawdown|turnover|tracking\s+error|information\s+ratio|alpha|beta|correlation|count|hit\s*rate|proper\s+score|observations?|sample(?:\s+size)?|total|excluded|unscored|drafts?|superseded|open[- ]outcome|voided|disputed|active|score|frequency|mean|median|variance|standard\s+deviation|.*\bscore\b|\d+)$/i;
    const labels = rows.map((line) => (cellsOf(line)[0] ?? '').trim()).filter(Boolean);
    return !labels.every((label) => derivedLabel.test(label));
  }
  return header.some((cell) => /^(?:value|amount)(?:\s*\([^)]*\))*$/i.test(cell.trim()));
}

/** Every numeric figure row carries its source, publication and as-of cells. */
function checkFigures(lines) {
  const problems = [];
  for (const block of tableBlocks(lines)) {
    if (block.length < 2) continue;
    const header = cellsOf(block[0]);
    const headerCells = header.map((cell) => String(cell ?? '').trim());
    const rows = block.slice(2);
    if (!isFigureTable(header, rows)) continue;
    const exactColumn = (name) =>
      headerCells.findIndex((cell) => cell.toLowerCase() === name);
    const suffixColumn = (pattern) => headerCells.findIndex((cell) => pattern.test(cell));
    const matchingColumns = (pattern) => {
      const indices = [];
      headerCells.forEach((cell, index) => {
        if (pattern.test(cell)) indices.push(index);
      });
      return indices;
    };
    // Column collection always unions the exact canonical column, every
    // parenthetical-suffix match and every fallback alias match (deduped, exact
    // canonical first so it is preferred for per-row value/status checks); a
    // decoy/alias column can never hide a bad canonical column or vice versa.
    const FALLBACK_TERMS = {
      source: ['source'],
      published: ['published', 'publication'],
      'as of': ['as of', 'asof', 'as-of', 'timestamp'],
      value: ['value', 'amount'],
      unit: ['unit'],
    };
    const columnsFor = (canonical, pattern) => {
      const indices = [];
      const add = (index) => {
        if (index >= 0 && !indices.includes(index)) indices.push(index);
      };
      add(exactColumn(canonical));
      matchingColumns(pattern).forEach(add);
      const terms = FALLBACK_TERMS[canonical] ?? [canonical];
      headerCells.forEach((cell, index) => {
        // Alias fallback matches the header outside any parenthetical context,
        // so a context column like "Prior close (source, as of)" or
        // "Normal-range bar (series, source, as of)" is not mistaken for a
        // Source/As-of attribution column.
        const lower = cell.replace(/\([^)]*\)/g, ' ').toLowerCase();
        if (terms.some((term) => lower.includes(term))) add(index);
      });
      return indices;
    };
    // Status is resolved from the exact canonical header first, else a
    // parenthetical suffix (Status (note)/(derived)); a decoy "Status note"
    // column is not a status column.
    const statusExact = exactColumn('status');
    const statusAt =
      statusExact >= 0 ? statusExact : suffixColumn(/^status(?:\s*\([^)]*\))*$/i);
    const sourceColumns = columnsFor('source', /^source(?:\s*\([^)]*\))*$/i);
    const publishedColumns = columnsFor('published', /^published(?:\s*\([^)]*\))*$/i);
    const asOfColumns = columnsFor('as of', /^as of(?:\s*\([^)]*\))*$/i);
    const valueColumns = columnsFor('value', /^value(?:\s*\([^)]*\))*$/i);
    const unitColumns = columnsFor('unit', /^unit(?:\s*\([^)]*\))*$/i);
    const hasNumericCell = rows.some((line) =>
      cellsOf(line).some((cell) => isNumericCell(cell)),
    );
    const hasFigureHeader = headerCells.some((cell) =>
      /^figure(?:\s*\([^)]*\))*$/i.test(cell),
    );
    const hasValueColumn = valueColumns.length > 0;
    const hasAttribution =
      sourceColumns.length > 0 && publishedColumns.length > 0 && asOfColumns.length > 0;
    const hasOtherFigureColumns =
      unitColumns.length > 0 ||
      sourceColumns.length > 0 ||
      publishedColumns.length > 0 ||
      asOfColumns.length > 0;
    const hasAnyFigureColumn = hasValueColumn || hasOtherFigureColumns;
    // Comparison columns (Previous/Current/Change/Changes/% Change) and trend
    // columns (Direction/Regime/Regime label/Base rate/Shifted) classify
    // value-optional narrative tables. A Figure-headed table always requires a
    // Value/Amount column; only non-Figure Series/Dimension comparison/trend
    // shapes (or >=2 comparison columns anywhere) are value-optional.
    const comparisonPattern =
      /^(?:%?\s*(?:changes?|percent(?:age)?\s*change|pct\s*change|delta)|previous|current)(?:\b|\s|\(|%|$)/i;
    const trendPattern =
      /^(?:directions?|regimes?|regime[\s_-]?labels?|base[\s_-]?rates?|shift(?:ed)?)(?:\b|\s|\(|$)/i;
    const comparisonColumns = [];
    headerCells.forEach((cell, index) => {
      if (comparisonPattern.test(cell.trim())) comparisonColumns.push(index);
    });
    const comparisonCount = comparisonColumns.length;
    const trendCount = headerCells.filter((cell) => trendPattern.test(cell.trim())).length;
    const firstBase = String(headerCells[0] ?? '')
      .trim()
      .toLowerCase()
      .replace(/(?:\s*\([^)]*\)\s*)+$/, '')
      .trim();
    const firstIsComparisonAnchor = firstBase === 'series' || firstBase === 'dimension';
    const firstIsTrendAnchor = [
      'series',
      'dimension',
      'metric',
      'measure',
      'index',
      'reading',
    ].includes(firstBase);
    const hasComparisonShape =
      comparisonCount >= 2 || (firstIsComparisonAnchor && comparisonCount >= 1);
    const hasTrendShape = firstIsTrendAnchor && trendCount >= 1;
    const valueOptionalTable = !hasFigureHeader && (hasComparisonShape || hasTrendShape);
    // Supplementary no-figure/no-numeric/no-shape tables (Instrument/Status,
    // Note/Value text tables) are not figure tables.
    if (
      !hasAnyFigureColumn &&
      !hasNumericCell &&
      !hasFigureHeader &&
      !hasComparisonShape &&
      !hasTrendShape
    ) {
      continue;
    }
    const validateComparisonCells = comparisonColumns.length > 0;
    const comparisonCellValid = (index, trimmed, firstCell = '') => {
      if (trimmed === '' || /^[—–-]+$/.test(trimmed)) return true;
      const percentNumeric = trimmed.endsWith('%') && isNumericText(trimmed.slice(0, -1).trim());
      if (isNumericText(trimmed) || percentNumeric) return true;
      const header = headerCells[index] ?? '';
      // A daily tape row's change cell is formatted per instrument (basis
      // points for yields, signed native precision otherwise).
      if (
        /^change(?:\b|\s|\(|$)/i.test(header.trim()) &&
        TAPE_INSTRUMENTS.includes(String(firstCell ?? '').trim()) &&
        parseDisplayedChange(String(firstCell ?? '').trim(), trimmed).ok
      ) {
        return true;
      }
      if (/^previous(?:\b|\s|\(|%|$)/i.test(header) && parsePreviousCell(trimmed)) return true;
      return false;
    };
    const comparisonCellsBad = () => {
      for (const line of block.slice(2)) {
        const cells = cellsOf(line);
        if (/^:?-{2,}:?$/.test((cells[0] ?? '').trim())) continue;
        const trimmedCells = comparisonColumns.map((index) =>
          String(cells[index] ?? '').trim(),
        );
        const markerPosition = trimmedCells.findIndex(
          (cell) => cell.toLowerCase() === 'unavailable',
        );
        if (markerPosition >= 0) {
          for (let position = 0; position < comparisonColumns.length; position += 1) {
            if (position === markerPosition) continue;
            const value = trimmedCells[position];
            if (value !== '' && !/^[—–-]+$/.test(value)) return true;
          }
          continue;
        }
        for (let position = 0; position < comparisonColumns.length; position += 1) {
          const index = comparisonColumns[position];
          if (!comparisonCellValid(index, trimmedCells[position], cells[0])) return true;
        }
      }
      return false;
    };
    const hasComparisonContent = rows.some((line) => {
      const cells = cellsOf(line);
      if (/^:?-{2,}:?$/.test((cells[0] ?? '').trim())) return false;
      return comparisonColumns.some((index) => {
        const trimmed = String(cells[index] ?? '').trim();
        return trimmed !== '' && !/^[—–-]+$/.test(trimmed);
      });
    });
    const comparisonMarkerUnavailableBad = () => {
      for (const line of block.slice(2)) {
        const cells = cellsOf(line);
        if (/^:?-{2,}:?$/.test((cells[0] ?? '').trim())) continue;
        const hasMarker = comparisonColumns.some(
          (index) => String(cells[index] ?? '').trim().toLowerCase() === 'unavailable',
        );
        if (!hasMarker) continue;
        for (const index of [...valueColumns, ...unitColumns, ...extraColumns]) {
          const trimmed = String(cells[index] ?? '').trim();
          if (trimmed !== '' && !/^[—–-]+$/.test(trimmed)) return true;
        }
      }
      return false;
    };
    const statusUnavailableShapeProblems = () => {
      const found = [];
      if (statusAt < 0) return found;
      for (const line of block.slice(2)) {
        const cells = cellsOf(line);
        if (/^:?-{2,}:?$/.test((cells[0] ?? '').trim())) continue;
        if (String(cells[statusAt] ?? '').trim().toLowerCase() !== 'unavailable') continue;
        const textAt = (index) => String(cells[index] ?? '').trim();
        const blankOrDashAt = (index) => {
          const value = textAt(index);
          return value === '' || /^[—–-]+$/.test(value);
        };
        const dashOnlyAt = (index) => /^[—–-]+$/.test(textAt(index));
        if (unavailableCheckColumns.every((index) => blankOrDashAt(index))) continue;
        if (
          [...valueColumns, ...unitColumns, ...extraColumns].some(
            (index) => !blankOrDashAt(index),
          )
        ) {
          found.push('bare-figure (unavailable)');
        }
        const markerAt = comparisonColumns.find(
          (index) => textAt(index).toLowerCase() === 'unavailable',
        );
        if (
          comparisonColumns.some(
            (index) => index !== markerAt && !blankOrDashAt(index),
          )
        ) {
          found.push('bare-figure (value)');
        }
        for (const [columns, name] of [
          [sourceColumns, 'source'],
          [publishedColumns, 'published'],
          [asOfColumns, 'as of'],
        ]) {
          if (columns.some((index) => !dashOnlyAt(index))) {
            found.push(`bare-figure (${name})`);
          }
        }
      }
      return found;
    };
    const attributionColumns = [...new Set([...sourceColumns, ...publishedColumns, ...asOfColumns])];
    const categorizedColumns = new Set([
      ...valueColumns,
      ...unitColumns,
      ...comparisonColumns,
      ...attributionColumns,
    ]);
    const extraColumns = headerCells
      .map((_, index) => index)
      .filter((index) => index !== 0 && index !== statusAt && !categorizedColumns.has(index));
    const unavailableCheckColumns = headerCells
      .map((_, index) => index)
      .filter((index) => index !== 0 && index !== statusAt);
    if (!hasValueColumn) {
      if ((hasFigureHeader || hasOtherFigureColumns) && !valueOptionalTable) {
        problems.push('bare-figure (missing-value-column)');
        if (!hasAttribution) {
          problems.push('bare-figure (missing-attribution-columns)');
          if (comparisonColumns.length > 0 && comparisonCellsBad()) {
            problems.push('bare-figure (value)');
          }
          if (comparisonColumns.length > 0 && comparisonMarkerUnavailableBad()) {
            problems.push('bare-figure (unavailable)');
          }
          problems.push(...statusUnavailableShapeProblems());
          continue;
        }
        // Fall through so the row attribution checks still run even though the
        // Value column is missing (e.g. Figure (note) | Source | Published |
        // As of with an N/A source reports bare-figure (source) too).
      } else if (valueOptionalTable) {
        // Non-Figure narrative/comparison tables with no Value: a numeric
        // comparison row (Dimension | Current | Previous | Change, Instrument |
        // Previous | Current | Change) with no attribution columns fails
        // missing-attribution-columns; non-numeric narrative tables (Series |
        // Direction) pass without attribution; with attribution columns the
        // row attribution checks below apply.
        if (!hasAttribution) {
          if (hasOtherFigureColumns || hasNumericCell || hasComparisonContent) {
            problems.push('bare-figure (missing-attribution-columns)');
            if (comparisonCellsBad()) problems.push('bare-figure (value)');
            if (comparisonColumns.length > 0 && comparisonMarkerUnavailableBad()) {
              problems.push('bare-figure (unavailable)');
            }
          }
          problems.push(...statusUnavailableShapeProblems());
          continue;
        }
      } else if (!hasAttribution) {
        // Numeric table without attribution (e.g. Instrument/Reading) fails.
        if (hasNumericCell) {
          problems.push('bare-figure (missing-attribution-columns)');
          if (comparisonColumns.length > 0 && comparisonCellsBad()) {
            problems.push('bare-figure (value)');
          }
          if (comparisonColumns.length > 0 && comparisonMarkerUnavailableBad()) {
            problems.push('bare-figure (unavailable)');
          }
        }
        problems.push(...statusUnavailableShapeProblems());
        continue;
      }
    } else if (!hasAttribution) {
      problems.push('bare-figure (missing-attribution-columns)');
      if (comparisonCellsBad()) problems.push('bare-figure (value)');
      if (comparisonColumns.length > 0 && comparisonMarkerUnavailableBad()) {
        problems.push('bare-figure (unavailable)');
      }
      problems.push(...statusUnavailableShapeProblems());
      continue;
    }
    for (const line of block.slice(2)) {
      const cells = cellsOf(line);
      if (/^:?-{2,}:?$/.test((cells[0] ?? '').trim())) continue;
      const status = statusAt >= 0 ? (cells[statusAt] ?? '').trim().toLowerCase() : '';
      const cellText = (index) => String(cells[index] ?? '').trim();
      const dashOnly = (index) => /^[—–-]+$/.test(cellText(index));
      const blankOrDash = (index) => cellText(index) === '' || dashOnly(index);
      if (status === 'unavailable') {
        // An unavailable figure row must show dashes in EVERY value/unit and
        // attribution cell (a fully dash/blank row passes). Non-dash value/unit
        // reports bare-figure (unavailable); non-dash (or blank in a row that
        // carries any content) attribution reports the matching attribution rule.
        if (unavailableCheckColumns.every((index) => blankOrDash(index))) continue;
        if (
          [...valueColumns, ...unitColumns, ...extraColumns].some(
            (index) => !blankOrDash(index),
          )
        ) {
          problems.push('bare-figure (unavailable)');
        }
        const markerAt = comparisonColumns.find(
          (index) => cellText(index).toLowerCase() === 'unavailable',
        );
        if (
          comparisonColumns.some(
            (index) => index !== markerAt && !blankOrDash(index),
          )
        ) {
          problems.push('bare-figure (value)');
        }
        for (const [columns, name] of [
          [sourceColumns, 'source'],
          [publishedColumns, 'published'],
          [asOfColumns, 'as of'],
        ]) {
          if (columns.some((index) => !dashOnly(index))) {
            problems.push(`bare-figure (${name})`);
          }
        }
        continue;
      }
      // Whenever any comparison cell is the `unavailable` marker, every other
      // non-label/non-Status cell must be dash/blank (the weekly unavailable
      // row passes); otherwise non-dash comparison → (value), non-dash
      // value/unit/extra → (unavailable), non-dash attribution → matching rule.
      const unavailableComparisonAt = comparisonColumns.find(
        (index) => cellText(index).toLowerCase() === 'unavailable',
      );
      if (unavailableComparisonAt !== undefined) {
        const otherCells = unavailableCheckColumns.filter(
          (index) =>
            index !== unavailableComparisonAt && !attributionColumns.includes(index),
        );
        const otherComparisonBad = otherCells
          .filter((index) => comparisonColumns.includes(index))
          .some((index) => !blankOrDash(index));
        const otherNonComparisonBad = otherCells
          .filter((index) => !comparisonColumns.includes(index))
          .some((index) => !blankOrDash(index));
        if (otherComparisonBad) problems.push('bare-figure (value)');
        if (otherNonComparisonBad) problems.push('bare-figure (unavailable)');
        // Attribution is validated normally; a fully dash/blank attribution
        // set is allowed (the weekly unavailable row), and valid attribution
        // is allowed beside the unavailable Current marker.
        const attributionAllBlankOrDash = attributionColumns.every((index) =>
          blankOrDash(index),
        );
        if (!attributionAllBlankOrDash) {
          for (const [columns, name] of [
            [sourceColumns, 'source'],
            [publishedColumns, 'published'],
            [asOfColumns, 'as of'],
          ]) {
            for (const index of columns) {
              const cell = cells[index] ?? '';
              const invalid =
                name === 'source'
                  ? isPlaceholderSource(cell)
                  : isBlankAttribution(cell) ||
                    isPlaceholderSource(cell) ||
                    !isTimestampCell(String(cell).trim());
              if (invalid) {
                problems.push(`bare-figure (${name})`);
                break;
              }
            }
          }
        }
        continue;
      }
      // Every non-unavailable figure row is validated. A fully dash/blank row
      // (value, unit, comparison and all attribution cells dash/blank) passes;
      // otherwise value cells must be numeric or dash (not blank), source must
      // be real, and published/as-of must be valid timestamps.
      const rowCells = [
        ...valueColumns,
        ...unitColumns,
        ...comparisonColumns,
        ...attributionColumns,
      ];
      const hasValueUnitColumns = valueColumns.length > 0 || unitColumns.length > 0;
      const rowHasNumeric = cells.some((cell) => isNumericCell(cell));
      if (
        rowCells.every((index) => blankOrDash(index)) &&
        (hasValueUnitColumns || !rowHasNumeric)
      ) {
        continue;
      }
      let valueBad = false;
      let sourceBad = false;
      let publishedBad = false;
      let asOfBad = false;
      if (validateComparisonCells) {
        for (const index of comparisonColumns) {
          if (!comparisonCellValid(index, cellText(index), cellText(0))) valueBad = true;
        }
      }
      for (const index of valueColumns) {
        const trimmed = cellText(index);
        const validValue = isNumericText(trimmed) || /^[—–-]+$/.test(trimmed);
        if (!validValue) valueBad = true;
      }
      for (const index of sourceColumns) {
        if (isPlaceholderSource(cells[index] ?? '')) sourceBad = true;
      }
      for (const index of publishedColumns) {
        const cell = cells[index] ?? '';
        if (
          isBlankAttribution(cell) ||
          isPlaceholderSource(cell) ||
          !isTimestampCell(String(cell).trim())
        ) {
          publishedBad = true;
        }
      }
      for (const index of asOfColumns) {
        const cell = cells[index] ?? '';
        if (
          isBlankAttribution(cell) ||
          isPlaceholderSource(cell) ||
          !isTimestampCell(String(cell).trim())
        ) {
          asOfBad = true;
        }
      }
      if (valueBad) problems.push('bare-figure (value)');
      if (sourceBad) problems.push('bare-figure (source)');
      if (publishedBad) problems.push('bare-figure (published)');
      if (asOfBad) problems.push('bare-figure (as of)');
    }
  }
  return problems;
}

/** No recommendation or imperative action language anywhere. */
function checkActionLanguage(lines) {
  const problems = [];
  for (const [index, line] of lines.entries()) {
    const match =
      line.match(ACTION_PHRASES) ??
      line.match(IMPERATIVE_ACTION) ??
      line.match(ADVICE_PHRASES) ??
      line.match(IMPERATIVE_POSITION);
    if (match) problems.push(`recommendation-language (line ${index + 1}: "${boundedDiagnostic(match[0].trim())}")`);
  }
  return problems;
}

// A narrowly scoped forecast trigger: a desk/system/reader subject with a
// forecast verb, or "is/are forecast to". General news prose that merely uses
// the word forecast is not treated as an unlabelled expectation.
const FORECAST_TRIGGER =
  /\b(?:the desk|the system|the reader|investors?|analysts?|economists?|markets?|consensus)\b[^.]{0,60}\b(?:expects?|expected|expecting|forecasts?|forecast|forecasting|projects?|projecting|predicts?|predicting|anticipates?|anticipating)\b|\b(?:is|are)\s+(?:expected|forecast)\s+(?:to|by)\b/i;
/** Whether the Markdown contains a numeric character reference out of range. */
function hasInvalidCharacterReference(text) {
  for (const match of String(text).matchAll(/&#(x[0-9a-f]+|\d+);?/gi)) {
    const codePoint =
      match[1][0].toLowerCase() === 'x'
        ? Number.parseInt(match[1].slice(1), 16)
        : Number(match[1]);
    if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return true;
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) return true;
  }
  return false;
}

/** A code point rendered safely: an out-of-range reference becomes U+FFFD. */
function safeCodePoint(codePoint) {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return '\uFFFD';
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return '\uFFFD';
  return String.fromCodePoint(codePoint);
}

const PLACEHOLDER_VALUE =
  /^(?:[—–-]+|none|n\/a|unknown|tbd|not recorded|not available|no view|nil)$/i;

/**
 * Whether a line looks like an expectation statement worth checking. Ordinary
 * market prose that merely contains "unexpected", "expectations" or "expect"
 * is not treated as an unlabelled expectation (NEW-35); a labelled form, the
 * expectation field tokens, or a desk/system/reader forecast trigger is.
 */
function isExpectationCandidate(line) {
  const lower = line.toLowerCase();
  const fieldCount = ['holder:', 'basis:', 'as of:', 'recorded:'].filter((token) =>
    lower.includes(token),
  ).length;
  // A label-only line ("System expectation: …") is a stated expectation and
  // must carry its four FR-8 fields; a desk/system/reader (or investor/analyst)
  // expects/forecasts statement is also a candidate (B-2).
  const hasExpectationLabel = /\b(?:Informed|System|Reader)\s+expectation\b/i.test(line);
  return hasExpectationLabel || FORECAST_TRIGGER.test(line) || fieldCount >= 2;
}

/** Every expectation line is labelled and names holder, basis, as-of and recorded. */
function checkExpectations(lines, cadence) {
  const problems = [];
  for (const [index, line] of lines.entries()) {
    if (/^#{1,6}\s/.test(line)) continue;
    if (!isExpectationCandidate(line)) continue;
    if (/^\s*-\s+Not compared — /i.test(line)) continue;
    const labelled =
      EXPECTATION_LABELS.test(line) &&
      /holder:/i.test(line) &&
      /basis:/i.test(line) &&
      /as of:/i.test(line) &&
      /recorded:/i.test(line);
    if (!labelled) {
      problems.push(`unlabelled-expectation (line ${index + 1})`);
      continue;
    }
    const fieldValue = (name) => {
      // A capture must not stop at the semicolon inside a character reference
      // such as `&mdash;` (B-12).
      const match = line.match(
        new RegExp(`${name}:\\s*((?:&[a-z][a-z0-9]*;|&#[0-9a-fx]+;|[^;])*)`, 'i'),
      );
      if (match === null) return '';
      // Decode the character references that can spell a dash/placeholder.
      return match[1]
        .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => safeCodePoint(Number.parseInt(hex, 16)))
        .replace(/&#(\d+);?/g, (_, decimal) => safeCodePoint(Number(decimal)))
        .replace(/&mdash;/gi, '—')
        .replace(/&ndash;/gi, '–')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .trim();
    };
    // An A.5 expectation line must state its expected content, not only its
    // metadata; a missing expected field fails like a placeholder (E-4).
    const placeholderFields = ['holder', 'basis', 'as of', 'recorded', 'expected'];
    const placeholders = placeholderFields.filter((name) => {
      const value = fieldValue(name);
      return value.length === 0 || PLACEHOLDER_VALUE.test(value);
    });
    if (placeholders.length > 0) {
      problems.push(`unlabelled-expectation (line ${index + 1})`);
    }
    // An expectation recorded after the event it concerns is not a forecast
    // recorded before the event (FR-8); checked whenever both times parse.
    const asOfMatch = line.match(/as of:\s*([^;]*)/i);
    const recordedMatch = line.match(/recorded:\s*([^;]*)/i);
    const asOfValue = asOfMatch ? asOfMatch[1].trim() : '';
    const recordedValue = recordedMatch ? recordedMatch[1].trim() : '';
    if (
      isTimestamp(asOfValue) &&
      isTimestamp(recordedValue) &&
      toMillis(recordedValue) > toMillis(asOfValue)
    ) {
      problems.push(`expectation-recorded-after-event (line ${index + 1})`);
    }
    // Only the quarterly cadence constrains the recorded time to ISO-8601; the
    // daily, monthly, weekly and yearly artifacts keep their display-form times.
    if (cadence !== 'quarterly') continue;
    const recorded = line.match(/recorded:\s*([^;]*)/);
    const value = recorded ? recorded[1].trim() : '';
    if (!ISO_8601_DATE_TIME.test(value) || !isTimestamp(value)) {
      problems.push(`expectation-recorded-not-iso (line ${index + 1})`);
    }
  }
  return problems;
}

/** Blank-line blocks, with a heading-only block joined to the block it announces. */
function logicalBlocks(text) {
  const blocks = text.split(/\n\s*\n/);
  const merged = [];
  for (let index = 0; index < blocks.length; index += 1) {
    if (
      index + 1 < blocks.length &&
      blocks[index]
        .split('\n')
        .every((line) => line.trim() === '' || /^#{1,6}\s/.test(line.trim()))
    ) {
      merged.push(`${blocks[index]}\n${blocks[index + 1]}`);
      index += 1;
    } else {
      merged.push(blocks[index]);
    }
  }
  return merged;
}

/** Unconfirmed/developing reports are labelled, linked and never settled fact. */
function checkUnconfirmed(text) {
  const problems = [];
  for (const block of logicalBlocks(text)) {
    if (!/\b(?:unconfirmed|developing|reportedly)\b/i.test(block)) continue;
    if (!/\b(?:Unconfirmed|Developing)\b/i.test(block)) {
      problems.push('unlabelled-unconfirmed-report');
    }
    if (!/https?:\/\//i.test(block)) {
      problems.push('unconfirmed-report-without-link');
    }
    if (SETTLED_FACT_PHRASES.test(block)) {
      problems.push('unconfirmed-report-as-settled-fact');
    }
  }
  return problems;
}

/** A quiet day lowers no bar and carries no item forward (affirmative only). */
function checkQuietDay(text) {
  const quiet = /Cleared the bar:\s*0\b/i.test(text) || /no item cleared the bar/i.test(text);
  if (!quiet) return [];
  const problems = [];
  if (/bar was lowered|lowered the bar|threshold was lowered/i.test(text)) {
    problems.push('quiet-day-lowered-bar');
  }
  const carried = /\b(?:carried forward|carried over|carry-forward|carries forward)\b/i;
  for (const line of text.split('\n')) {
    const match = carried.exec(line);
    if (match === null) continue;
    const before = line.slice(0, match.index);
    const after = line.slice(match.index + match[0].length);
    const negated =
      /\b(?:no|not|never|nothing|none)\b/i.test(before) ||
      /^\s*[:\-—]?\s*(?:none|nothing|no)\b/i.test(after);
    if (negated) continue;
    problems.push('quiet-day-carried-forward');
    break;
  }
  return problems;
}

/** Every table row has the same number of escaped-pipe-aware cells as its header. */
function checkTableColumns(lines) {
  const problems = [];
  for (const block of tableBlocks(lines)) {
    if (block.length < 2) continue;
    const expected = cellsOf(block[0]).length;
    for (const line of block.slice(1)) {
      if (cellsOf(line).length !== expected) {
        problems.push('table-column-count');
        break;
      }
    }
  }
  return problems;
}

/** The daily structural limits: the fixed tape, the item cap and the carry cap. */
function checkDailyStructure(lines, cadence, sections) {
  const problems = [];
  if (cadence !== 'daily') return problems;

  // The tape table must be the one in the Market summary section, with the
  // fixed Instrument/Status header, and must list the twenty 9.8 instruments
  // in order. A supplementary table elsewhere is not the market summary, and a
  // renamed header is not accepted (B-6).
  const summaryLines = (sections.get('Market summary') ?? '').split('\n');
  let tapeTableSeen = false;
  for (const block of tableBlocks(summaryLines)) {
    if (block.length < 2) continue;
    const header = cellsOf(block[0]);
    const instrumentAt = headerIndex(header, 'instrument');
    const statusAt = headerIndex(header, 'status');
    if (instrumentAt < 0 || statusAt < 0) continue;
    tapeTableSeen = true;
    const findColumn = (pattern) => header.findIndex((cell) => pattern.test(cell.trim()));
    const valueAt = findColumn(/^value\b/i);
    const sourceAt = findColumn(/^source\b/i);
    const publishedAt = findColumn(/^published\b/i);
    const asOfAt = findColumn(/^as of\b/i);
    const changeAt = findColumn(/^change\b/i);
    const priorAt = findColumn(/^prior close\b/i);
    const ratioAt = findColumn(/^normal-range ratio\b/i);
    const barAt = findColumn(/^normal-range bar\b/i);
    if ([changeAt, priorAt, ratioAt, barAt].some((at) => at < 0)) {
      problems.push('daily-tape-context');
    }
    const names = [];
    for (const line of block.slice(2)) {
      const cells = cellsOf(line);
      const name = cells[instrumentAt] ?? '';
      names.push(name);
      const status = (cells[statusAt] ?? '').trim().toLowerCase();
      if (!['open', 'closed', 'unavailable'].includes(status)) {
        problems.push(`daily-tape-status (${boundedDiagnostic(name || 'row')})`);
        continue;
      }
      if (status === 'unavailable') {
        const value = valueAt >= 0 ? (cells[valueAt] ?? '').trim() : '';
        if (value !== '' && !/^[—–-]+$/.test(value)) problems.push(`daily-tape-value (${boundedDiagnostic(name || 'row')})`);
        for (const index of [sourceAt, publishedAt, asOfAt]) {
          const cell = index >= 0 ? (cells[index] ?? '').trim() : '';
          if (cell !== '' && !/^[—–-]+$/.test(cell)) {
            problems.push('daily-tape-attribution (unavailable)');
            break;
          }
        }
        // An unavailable row shows dashes or blanks in every context cell.
        for (const index of [changeAt, priorAt, ratioAt, barAt]) {
          if (index < 0) continue;
          const cell = (cells[index] ?? '').trim();
          if (cell !== '' && !/^[—–-]+$/.test(cell)) {
            problems.push(`daily-tape-context (${boundedDiagnostic(name || 'row')}:unavailable)`);
            break;
          }
        }
        continue;
      }
      const value = valueAt >= 0 ? (cells[valueAt] ?? '').trim() : '';
      if (!isNumericText(value)) {
        problems.push(`daily-tape-value (${boundedDiagnostic(name || 'row')})`);
      }
      if (
        sourceAt < 0 ||
        isBlankAttribution(cells[sourceAt] ?? '') ||
        isPlaceholderSource(cells[sourceAt] ?? '')
      ) {
        problems.push('daily-tape-attribution (source)');
      } else {
        for (const [index, label] of [
          [publishedAt, 'published'],
          [asOfAt, 'as of'],
        ]) {
          const cell = index >= 0 ? (cells[index] ?? '').trim() : '';
          if (isBlankAttribution(cell) || !isTimestampCell(cell)) {
            problems.push(`daily-tape-attribution (${label})`);
          }
        }
      }
      // Open and closed rows state their reference context with the derived
      // change, ratio/moved flag, prior close and normal-range bar, each
      // carrying its attribution (FR-4, D7, ADV-6/7).
      let changeNumber = null;
      if (changeAt >= 0) {
        const parsedChange = parseDisplayedChange(name, cells[changeAt] ?? '');
        if (parsedChange.ok) {
          changeNumber = parsedChange.native;
        } else if (parsedChange.reason !== 'unknown-instrument') {
          problems.push(`daily-tape-context (${boundedDiagnostic(name || 'row')}:change)`);
        }
      }
      const priorCell = priorAt >= 0 ? (cells[priorAt] ?? '') : '';
      const barCell = barAt >= 0 ? (cells[barAt] ?? '') : '';
      if (priorAt >= 0 && !parsePriorCell(priorCell)) {
        problems.push(`daily-tape-context (${boundedDiagnostic(name || 'row')}:prior)`);
      }
      if (barAt >= 0) {
        const barParts = parseBarCellParts(barCell);
        if (barParts === null) {
          problems.push(`daily-tape-context (${boundedDiagnostic(name || 'row')}:bar)`);
        } else if (
          CONTRACT_INSTRUMENTS.includes(name) &&
          parseCanonicalSeriesDisclosure(barParts.series) === null
        ) {
          problems.push(`daily-tape-context (${boundedDiagnostic(name || 'row')}:series)`);
        }
      }
      if (ratioAt >= 0) {
        const ratioCell = String(cells[ratioAt] ?? '').trim();
        const ratioSeparator = ratioCell.indexOf(' — ');
        const ratioPart = ratioSeparator < 0 ? '' : ratioCell.slice(0, ratioSeparator).trim();
        const movedPart = ratioSeparator < 0 ? '' : ratioCell.slice(ratioSeparator + 3).trim();
        const barText = String(barCell).trim();
        const barSeparator = barText.indexOf(' — ');
        const barRange =
          barSeparator < 0 ? null : parseSignedNumber(barText.slice(0, barSeparator).trim());
        let ratioValid = false;
        if (
          barRange !== null &&
          Number.isFinite(barRange) &&
          barRange >= 0 &&
          changeNumber !== null &&
          (movedPart === 'moved' || movedPart === 'not moved')
        ) {
          const absoluteChange = Math.abs(changeNumber);
          const expectedMoved = movedForChange(changeNumber, barRange);
          const movedMatches = (movedPart === 'moved') === expectedMoved;
          if (barRange > 0) {
            const ratioNumber =
              ratioPart.length > 0 && isNumericText(ratioPart)
                ? parseSignedNumber(ratioPart)
                : null;
            ratioValid =
              movedMatches &&
              ratioNumber !== null &&
              ratioNumber >= 0 &&
              Math.abs(ratioNumber - absoluteChange / barRange) <= 0.002;
          } else {
            ratioValid = movedMatches && /^[—–-]+$/.test(ratioPart);
          }
        }
        if (!ratioValid) problems.push(`daily-tape-context (${boundedDiagnostic(name || 'row')}:ratio)`);
      }
    }
    if (
      names.length !== TAPE_INSTRUMENTS.length ||
      names.some((name, index) => name !== TAPE_INSTRUMENTS[index])
    ) {
      problems.push('daily-tape-instruments');
    }
    break;
  }
  if (!tapeTableSeen) problems.push('daily-market-summary-table');

  const selected = sections.get('Selected items') ?? '';
  const itemHeadings = selected.match(/^###\s+.*$/gm) ?? [];
  for (const heading of itemHeadings) {
    if (!/^###\s+\d+\.\s+/.test(heading)) problems.push('daily-item-heading');
  }
  if (itemHeadings.length > 5) problems.push(`too-many-selected-items (${itemHeadings.length})`);
  // Each selected item states its derived reference context with source/as-of,
  // and its Published/As of lines must carry a timestamp shape.
  for (const block of selected.split(/(?=^###\s+)/m).filter((part) => /^###\s+/.test(part))) {
    const contextLine = block
      .split('\n')
      .find((line) => /^- Context \(derived\):/.test(line.trim()));
    if (contextLine === undefined || !isValidItemContextLine(contextLine)) {
      problems.push('daily-item-context');
    }
    for (const line of block.split('\n')) {
      const trimmedLine = line.trim();
      const match = /^-(?:\s*)(Published|As of):\s*(.*)$/i.exec(trimmedLine);
      if (match === null) continue;
      const value = match[2].replace(/\s*\(Asia\/Shanghai\)\s*$/i, '').trim();
      if (!isTimestampCell(value)) problems.push('daily-item-timestamp');
    }
    const itemLines = block.split('\n').map((line) => line.trim());
    if (!itemLines.some((line) => /^-\s*Source:/i.test(line))) {
      problems.push('daily-item-source');
    }
    for (const trimmedLine of itemLines) {
      const outletMatch = /^-\s*(Source|Corroboration):\s?(.*)$/i.exec(trimmedLine);
      if (outletMatch === null) continue;
      const segments =
        outletMatch[1].toLowerCase() === 'corroboration'
          ? outletMatch[2].split(';')
          : [outletMatch[2]];
      const labels = [];
      let outletProblem = false;
      for (const segment of segments) {
        const trimmedSegment = segment.trim();
        // The outlet label is all text before the LAST ' — ' only when the
        // trailer is a real URL/safe link target (http(s)://...); otherwise
        // there is no URL separator and the whole segment is the outlet label,
        // so '- Source: Example — n/a' fails placeholder validation while
        // '- Source: Example — desk note' stays a valid em-dash outlet.
        const lastSeparator = trimmedSegment.lastIndexOf(' — ');
        let outlet = trimmedSegment;
        if (lastSeparator >= 0) {
          const trailer = trimmedSegment.slice(lastSeparator + 3).trim();
          if (/^https?:\/\/\S+$/i.test(trailer)) {
            outlet = trimmedSegment.slice(0, lastSeparator).trim();
          }
        }
        labels.push(outlet);
        if (
          /^[—–\-]/.test(trimmedSegment) ||
          /^[—–\-]/.test(outlet) ||
          !isRealSource(outlet) ||
          containsPlaceholderToken(
            outlet.split(/\s+/).filter((token) => token.length > 0),
            { allowNamedPrefix: true },
          ) !== null
        ) {
          outletProblem = true;
          break;
        }
      }
      if (!outletProblem && labels.length > 0) {
        // Validate the combined label across segments too, so a placeholder
        // phrase split by a semicolon ("not;recorded — https://...") fails.
        const combined = labels.join(';');
        if (
          !isRealSource(combined) ||
          containsPlaceholderToken(
            combined.split(/\s+/).filter((token) => token.length > 0),
            { allowNamedPrefix: true },
          ) !== null
        ) {
          outletProblem = true;
        }
      }
      if (outletProblem) problems.push('daily-item-source');
    }
  }

  // Validate the optional incoming carry queue line (K2): the shipped sentence
  // form only, non-negative integer counts, selected <= merged, and at most
  // one incoming summary (two contradictory summaries are refused).
  const incomingCarryLine = (line) => /Incoming\s+carry\s+queue/i.test(line);
  const incomingCarryLines = lines.filter(incomingCarryLine);
  if (incomingCarryLines.length > 1) {
    problems.push('incoming-carry-duplicate');
  }
  const incomingCarryPattern =
    /^Incoming carry queue: (\d+) item\(s\) merged into the ranking; (\d+) selected in this run\.$/i;
  for (const line of incomingCarryLines) {
    const match = incomingCarryPattern.exec(line.trim());
    if (match === null) {
      problems.push('incoming-carry-format');
      continue;
    }
    const merged = Number(match[1]);
    const selected = Number(match[2]);
    if (selected > merged) {
      problems.push('incoming-carry-selected-exceeds-merged');
    }
  }
  // The incoming sentence is not the outgoing carry sentence: exclude it from
  // the carry cap and overflow checks below.
  const carryText = lines.filter((line) => !incomingCarryLine(line)).join('\n');
  // Read the carry count from the shipped sentence form or any plain phrasing
  // that states the queue size ("the carry queue holds 7 items").
  for (const carry of carryText.matchAll(/carry\s+queue[^\n.]{0,80}?(\d+)\s+items?/gi)) {
    if (Number(carry[1]) > 5) {
      problems.push(`carry-queue-over-cap (${carry[1]})`);
      break;
    }
  }
  // Verify the carry sentence's overflow statement against its count and the
  // cap of five: a deferred claim needs the queue at its cap, and "nothing was
  // deferred" cannot be paired with deferred wording (F3).
  for (const line of lines) {
    if (incomingCarryLine(line)) continue;
    if (!/Carry queue:/i.test(line)) continue;
    const countMatch = /Carry queue:\s*(\d+)/i.exec(line);
    const count = countMatch === null ? null : Number(countMatch[1]);
    if (count !== null && count > 5) problems.push(`carry-queue-over-cap (${count})`);
    let deferred = null;
    if (/nothing was deferred/i.test(line)) {
      deferred = 0;
    } else {
      const match = /(\d+)\s+(?:further\s+)?(?:qualifying\s+)?items?\s*(?:\(s\))?\s*(?:were|are)\s+deferred/i.exec(
        line,
      );
      if (match !== null) deferred = Number(match[1]);
      else if (/deferred/i.test(line)) {
        problems.push('carry-queue-deferred-statement');
        continue;
      }
    }
    if (deferred !== null && deferred > 0 && count !== null && count < 5) {
      problems.push(`carry-queue-deferred-below-cap (${count}<5)`);
    }
    if (
      deferred === 0 &&
      /further qualifying items are deferred|deferred to a later run/i.test(line) &&
      !/nothing was deferred/i.test(line)
    ) {
      problems.push('carry-queue-deferred-claim');
    }
  }
  // Also cap the listed carry items, whatever the sentence says.
  const carryIndex = lines.findIndex(
    (line) => /Carry queue:/i.test(line) && !incomingCarryLine(line),
  );
  if (carryIndex >= 0) {
    let items = 0;
    for (let index = carryIndex + 1; index < lines.length; index += 1) {
      const line = lines[index];
      if (line.trim() === '' || /^##\s/.test(line)) break;
      if (/^-\s+/.test(line)) items += 1;
    }
    if (items > 5) problems.push(`carry-queue-over-cap (${items})`);
  }

  // A capped run states its coverage gap inside Market summary with both
  // covered-zone instants; a coverage/capped statement missing its instants is
  // refused (F4).
  // Conflicting/corroborating market-data lines must state both sides and the
  // ambiguity, with their own as-of times (9.8, D6).
  let conflictProblem = false;
  for (const line of summaryLines) {
    const trimmed = line.trim();
    const conflictMatch = /^-\s*(Conflict|Corroboration):/i.exec(trimmed);
    if (conflictMatch === null) continue;
    const kind = conflictMatch[1].toLowerCase();
    const instrumentMatch = /^-[\s]*(?:Conflict|Corroboration):\s*(.*?)\s+—\s+/i.exec(trimmed);
    if (instrumentMatch === null || !TAPE_INSTRUMENTS.includes(instrumentMatch[1].trim())) {
      conflictProblem = true;
      continue;
    }
    if (kind === 'conflict') {
      const asOfCount = (trimmed.match(/\bas of\b/gi) ?? []).length;
      if (
        !/\bvs\b/i.test(trimmed) ||
        !/marked ambiguous/i.test(trimmed) ||
        !/held out[^.;]*until resolved/i.test(trimmed) ||
        asOfCount < 2 ||
        !conflictSidesValid(trimmed)
      ) {
        conflictProblem = true;
      }
    } else if (
      !/\bas of\b/i.test(trimmed) ||
      !/the other reading does not change qualification/i.test(trimmed) ||
      !dailyCorroborationPiecesValid(trimmed)
    ) {
      conflictProblem = true;
    }
  }
  if (conflictProblem) problems.push('daily-conflict');

  const coverageLine = summaryLines.find((line) => /coverage|uncovered|capped/i.test(line));
  if (coverageLine !== undefined) {
    const instants = [
      ...coverageLine.matchAll(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})/g),
    ].map((match) => match[0]);
    if (
      instants.length < 2 ||
      !Number.isFinite(Date.parse(instants[0])) ||
      !Number.isFinite(Date.parse(instants[1])) ||
      Date.parse(instants[0]) > Date.parse(instants[1])
    ) {
      problems.push('daily-coverage-gap');
    }
  }
  return problems;
}

/** Parse the prior-close prefix up to a candidate closing ')' boundary. */
function parseWeeklyPriorCloseSegment(segment) {
  const open = segment.indexOf(' (');
  if (open < 0) return false;
  const value = segment.slice(0, open).trim();
  if (!isNumericText(value)) return false;
  // Split the attribution from the right so parentheses and commas inside the
  // source ("Yahoo Finance (COMEX copper HG=F)", "Example Market Data — desk
  // note") stay inside the source.
  const attributes = segment.slice(open + 2);
  const pubSeparator = ', published ';
  const asOfSeparator = ', as of ';
  const asOfAt = attributes.lastIndexOf(asOfSeparator);
  if (asOfAt < 0) return false;
  const publishedBoundary = attributes.lastIndexOf(pubSeparator, asOfAt);
  if (publishedBoundary < 0) return false;
  const source = attributes.slice(0, publishedBoundary).trim();
  const published = attributes.slice(publishedBoundary + pubSeparator.length, asOfAt).trim();
  const asOf = attributes.slice(asOfAt + asOfSeparator.length).trim();
  return !isPlaceholderSource(source) && isTimestampCell(published) && isTimestampCell(asOf);
}

/** Every "(<source>, as of <time>)" part in the suffix has a real source and time. */
function hasValidAttributionParts(text) {
  if (text.length > 4000) return false;
  const body = stripStructuralTail(text);
  const dash = body.indexOf(' — ');
  const trimmed = (dash >= 0 ? body.slice(dash + 3) : body).trim();
  if (/^primary\s+/i.test(trimmed)) {
    return pieceSequenceValid(trimmed.replace(/^primary\s+/i, ''), 2);
  }
  return pieceSequenceValid(trimmed, 1);
}

/** Absolute index of the valid prior-close closing ')' boundary, or -1. */
function findWeeklyPriorCloseBoundary(text) {
  if (text.length > 4000) return -1;
  const marker = 'prior close ';
  const markerAt = text.indexOf(marker);
  if (markerAt < 0) return -1;
  const restStart = markerAt + marker.length;
  const rest = text.slice(restStart);
  // Restrict the boundary scan to the part before the structural reading
  // separator, so a reading source that itself contains ') — primary 9' or
  // ') — 7 note' cannot become the boundary candidate.
  const isConflict = /^-\s*Conflict:/i.test(text.trim());
  let region = rest;
  if (isConflict) {
    // Cut before the primary piece at the structural ' — primary <number> ('
    // marker while keeping the prior-close closing ') — ' for the candidate
    // scan; a prior-close source containing ' vs ' stays whole.
    const primaryPattern = / — primary [+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)? \(/g;
    let match;
    let markerAt2 = -1;
    while ((match = primaryPattern.exec(rest)) !== null) markerAt2 = match.index;
    if (markerAt2 >= 0) region = rest.slice(0, markerAt2 + 3);
    else {
      const vsPattern = / vs [+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)? \(/g;
      let vsMatch;
      let vsAt = -1;
      while ((vsMatch = vsPattern.exec(rest)) !== null) vsAt = vsMatch.index;
      if (vsAt >= 0) region = rest.slice(0, vsAt);
    }
  } else {
    const tailAt = rest.lastIndexOf('; the other reading');
    if (tailAt >= 0) region = rest.slice(0, tailAt);
  }
  const candidates = [];
  let from = 0;
  while (from <= region.length) {
    const at = region.indexOf(') — ', from);
    if (at < 0) break;
    candidates.push(at);
    from = at + 1;
  }
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    if (!parseWeeklyPriorCloseSegment(region.slice(0, candidates[index]))) continue;
    return restStart + candidates[index];
  }
  return -1;
}

/** The weekly Conflict/Corroboration prior-close part: value (source, published, as of). */
function hasWeeklyPriorCloseAttribution(text) {
  return findWeeklyPriorCloseBoundary(text) >= 0;
}

/** A weekly Corroboration line's reading piece(s) after the prior-close part. */
function weeklyCorroborationPiecesValid(text) {
  if (text.length > 4000) return false;
  const boundary = findWeeklyPriorCloseBoundary(text);
  if (boundary < 0) return false;
  const body = stripStructuralTail(text);
  if (boundary >= body.length) return false;
  const after = body.slice(boundary + 1);
  const dash = after.indexOf(' — ');
  if (dash < 0) return false;
  return pieceSequenceValid(after.slice(dash + 3), 1);
}

/** The weekly comparison must carry the named series and the normal-range bar columns. */
function checkWeeklyComparison(cadence, sections) {
  const problems = [];
  if (cadence !== 'weekly') return problems;
  const section = sections.get('Week-over-week comparison') ?? '';
  const sectionLines = section.split('\n');
  const table = tableBlocks(sectionLines).find(
    (block) => block.length >= 2 && headerIndex(cellsOf(block[0]), 'instrument') >= 0,
  );
  if (table === undefined) {
    problems.push('weekly-comparison-table');
    return problems;
  }
  const header = cellsOf(table[0]).map((cell) => cell.trim());
  const missing = [];
  if (!header.some((cell) => /\bseries\b/i.test(cell))) missing.push('Series');
  if (!header.some((cell) => /\bnormal-range\s+bar\b/i.test(cell))) missing.push('Normal-range bar');
  if (!header.some((cell) => /^covered-day changes$/i.test(cell))) missing.push('Covered-day changes');
  if (!header.some((cell) => /^held out$/i.test(cell))) missing.push('Held out');
  if (missing.length > 0) {
    problems.push(`weekly-comparison-header (missing ${missing.join(', ')})`);
    return problems;
  }
  const seriesAt = header.findIndex((cell) => /\bseries\b/i.test(cell));
  const sourceAt = header.findIndex((cell) => /^source\b/i.test(cell));
  const currentAt = header.findIndex((cell) => /^current\b/i.test(cell));
  const barAt = header.findIndex((cell) => /\bnormal-range bar\b/i.test(cell));
  const previousAt = header.findIndex((cell) => /^previous\b/i.test(cell));
  const publishedAt = header.findIndex((cell) => /^published\b/i.test(cell));
  const asOfAt = header.findIndex((cell) => /^as of\b/i.test(cell));
  const coveredAt = header.findIndex((cell) => /^covered-day changes$/i.test(cell));
  const heldOutAt = header.findIndex((cell) => /^held out$/i.test(cell));
  const yesRows = [];
  for (const line of table.slice(2)) {
    const cells = cellsOf(line);
    const name = (cells[0] ?? '').trim() || 'row';
    const currentCell = currentAt >= 0 ? (cells[currentAt] ?? '').trim() : '';
    const unavailableRow = /^unavailable$/i.test(currentCell);
    let rowProblem = false;
    if (!TAPE_INSTRUMENTS.includes(name)) rowProblem = true;
    if (unavailableRow) {
      // An unavailable row carries `unavailable` in Current and dashes/blanks
      // in every other cell; any other value in those cells is refused.
      for (let index = 0; index < cells.length; index += 1) {
        if (index === 0 || index === currentAt) continue;
        if (!isBlankAttribution(cells[index] ?? '')) {
          rowProblem = true;
          break;
        }
      }
      if (rowProblem) problems.push(`weekly-comparison-row (${boundedDiagnostic(name)})`);
      continue;
    }
    // An available row (including a Current of '—') must carry a numeric
    // current value and valid source/bar/previous/covered-day cells.
    if (!isNumericText(currentCell)) rowProblem = true;
    if (seriesAt < 0 || isBlankAttribution(cells[seriesAt] ?? '')) rowProblem = true;
    if (sourceAt < 0 || isPlaceholderSource(cells[sourceAt] ?? '')) rowProblem = true;
    const barCell = barAt >= 0 ? (cells[barAt] ?? '') : '';
    const barParts = parseBarCellParts(barCell);
    if (barParts === null) rowProblem = true;
    if (CONTRACT_INSTRUMENTS.includes(name)) {
      const seriesCell = seriesAt >= 0 ? (cells[seriesAt] ?? '').trim() : '';
      if (
        seriesAt < 0 ||
        isBlankAttribution(seriesCell) ||
        parseCanonicalSeriesDisclosure(seriesCell) === null
      ) {
        rowProblem = true;
      }
      if (
        barParts !== null &&
        parseCanonicalSeriesDisclosure(barParts.series) === null
      ) {
        rowProblem = true;
      }
    }
    const previousCell = previousAt >= 0 ? (cells[previousAt] ?? '').trim() : '';
    if (previousAt >= 0 && !isBlankAttribution(previousCell)) {
      if (/^[+-]?\d/.test(previousCell) || previousCell.includes('—')) {
        if (!parsePreviousCell(previousCell)) rowProblem = true;
      }
    }
    const coveredCell = coveredAt >= 0 ? (cells[coveredAt] ?? '').trim() : '';
    if (coveredCell.length === 0) {
      rowProblem = true;
    } else if (!/^[—–-]+$/.test(coveredCell)) {
      const pairs = coveredCell.split('; ');
      const pairsValid =
        pairs.length > 0 &&
        pairs.every((pair) => {
          const match = /^(\d{4}-\d{2}-\d{2})\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)$/.exec(
            pair.trim(),
          );
          return (
            match !== null &&
            isRealCalendarDate(match[1]) &&
            parseSignedNumber(match[2]) !== null
          );
        });
      if (!pairsValid) rowProblem = true;
    }
    const heldOutCell = heldOutAt >= 0 ? (cells[heldOutAt] ?? '').trim() : '';
    if (!/^(?:yes|no)$/i.test(heldOutCell)) rowProblem = true;
    else if (/^yes$/i.test(heldOutCell)) yesRows.push(name);
    if (rowProblem) problems.push(`weekly-comparison-row (${boundedDiagnostic(name)})`);
    for (const [index, label] of [
      [publishedAt, 'published'],
      [asOfAt, 'as of'],
    ]) {
      if (index < 0) continue;
      const value = (cells[index] ?? '').trim();
      if (isBlankAttribution(value) || !isTimestampCell(value)) {
        problems.push(`weekly-comparison-row (${label})`);
      }
    }
  }
  const heldOutLine = sectionLines.find((line) => /^Held out \(ambiguous\):/i.test(line.trim()));
  if (heldOutLine === undefined) {
    problems.push('weekly-comparison-held-out');
  } else if (yesRows.length === 0) {
    if (!/\bnone\b/i.test(heldOutLine)) problems.push('weekly-comparison-held-out');
  } else {
    for (const instrument of yesRows) {
      if (!heldOutLine.includes(instrument)) problems.push('weekly-comparison-held-out');
    }
  }
  // Weekly Conflict/Corroboration lines are validated like the daily ones:
  // tape instrument, both sides, the ambiguity, and both as-of times.
  let conflictProblem = false;
  for (const line of sectionLines) {
    const trimmed = line.trim();
    const conflictMatch = /^-\s*(Conflict|Corroboration):/i.exec(trimmed);
    if (conflictMatch === null) continue;
    const kind = conflictMatch[1].toLowerCase();
    const instrumentMatch = /^-\s*(?:Conflict|Corroboration):\s*(.*?)\s+—\s+/i.exec(trimmed);
    if (instrumentMatch === null || !TAPE_INSTRUMENTS.includes(instrumentMatch[1].trim())) {
      conflictProblem = true;
      continue;
    }
    if (!hasWeeklyPriorCloseAttribution(trimmed)) {
      conflictProblem = true;
    }
    if (kind === 'conflict') {
      const asOfCount = (trimmed.match(/\bas of\b/gi) ?? []).length;
      if (
        !/\bvs\b/i.test(trimmed) ||
        !/marked ambiguous/i.test(trimmed) ||
        !/held out[^.;]*until resolved/i.test(trimmed) ||
        asOfCount < 2 ||
        !conflictSidesValid(trimmed)
      ) {
        conflictProblem = true;
      }
    } else if (
      !/\bas of\b/i.test(trimmed) ||
      !/the other reading does not change qualification/i.test(trimmed) ||
      !weeklyCorroborationPiecesValid(trimmed)
    ) {
      conflictProblem = true;
    }
  }
  if (conflictProblem) problems.push('weekly-conflict');
  // A gap quote is content but must not be a dash-only placeholder.
  const gapsSection = sections.get('Explanation gaps') ?? '';
  for (const line of gapsSection.split('\n')) {
    const quoteMatch = /quote:\s*"([^"]*)"/i.exec(line);
    if (quoteMatch !== null) {
      const quote = quoteMatch[1].trim();
      if (quote.length === 0 || /^[—–\-\s]+$/.test(quote)) problems.push('weekly-gap-quote');
    }
  }
  return problems;
}

/**
 * The quarterly Claim record section must carry exactly one canonical Recorded
 * statement (any Markdown list marker or none, optional spaces before colons)
 * with numeric counts and self-selected yes/no, and no other non-empty lines.
 */
function checkQuarterlyClaimRecord(cadence, sections) {
  if (cadence !== 'quarterly') return [];
  const section = sections.get('Claim record') ?? '';
  const contentLines = section
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const recordedPattern =
    /^(?:(?:[-*+]|\d+[.)])\s+)?Recorded\s*:/i;
  const recordedLines = contentLines.filter((line) => recordedPattern.test(line));
  if (recordedLines.length !== 1) return ['quarterly-claim-record'];
  const line = recordedLines[0];
  if (
    !/^(?:(?:[-*+]|\d+[.)])\s+)?Recorded\s*:\s*\d+\s*;\s*accepted\s*:\s*\d+\s*;\s*self-selected\s*:\s*(?:yes|no)\.$/i.test(
      line,
    )
  ) {
    return ['quarterly-claim-record'];
  }
  return [];
}

function checkArtifact(text) {
  const lines = text.split('\n');
  const { problems: headerProblems, correctionDue, cadence } = checkHeader(lines);
  const requiredSections = SECTIONS_BY_CADENCE.get(cadence) ?? DAILY_SECTIONS;
  const { problems: sectionProblems, sections } = checkSections(lines, requiredSections);
  return [
    ...(hasInvalidCharacterReference(text) ? ['invalid-character-reference'] : []),
    ...headerProblems,
    ...sectionProblems,
    ...checkHeadingSet(lines, requiredSections, correctionDue),
    ...checkDailyStructure(lines, cadence, sections),
    ...checkWeeklyComparison(cadence, sections),
    ...checkCorrections(correctionDue, sections),
    ...checkFigures(lines),
    ...checkTableColumns(lines),
    ...checkActionLanguage(lines),
    ...checkExpectations(lines, cadence),
    ...checkUnconfirmed(text),
    ...checkQuietDay(text),
    ...checkQuarterlyClaimRecord(cadence, sections),
  ];
}

function main(argv) {
  if (argv.length < 2 || argv[0] !== '--check') {
    console.error('usage: node scripts/check-artifact.mjs --check <file...>');
    process.exit(2);
  }
  const files = argv.slice(1);
  let failed = false;
  for (const file of files) {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      failed = true;
      console.log(`FAIL ${file}: unreadable (${error.code ?? error.message})`);
      continue;
    }
    const problems = checkArtifact(text);
    if (problems.length === 0) {
      console.log(`OK ${file}`);
    } else {
      failed = true;
      console.log(`FAIL ${file}: ${problems.join('; ')}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

main(process.argv.slice(2));
