/**
 * Market Desk — the daily artifact renderer and its date-addressable archive
 * (design FR-28, FR-38, NFR-8, NFR-10, C-11).
 *
 * The renderer produces a dated Markdown source and one self-contained HTML
 * document with inline CSS and no external asset, so the artifact stays
 * readable offline and as structured text without script execution. No
 * network, no external asset and no I/O at render time.
 */
import { DECLARED_TIME_ZONE, REQUIRED_SECTIONS, toDeclaredZone } from './contract.mjs';
import { boundedValue, isTimestamp, safeText } from './time.mjs';
import { CONTRACT_INSTRUMENTS, PRIOR_CLOSE_ORIGINS, TAPE_INSTRUMENTS } from './parameters.mjs';
import {
  requireReadingPriorContract,
  requireSameProviderMetadata,
  requireSeriesIdentity,
} from './tape-identity.mjs';
import { containsPlaceholderToken, isRealSource, policyRateHeadIssue } from './source.mjs';
import {
  formatChange,
  formatNativeValue,
  movedForChange,
  nativeChange,
  ratioForChange,
} from './tape-format.mjs';

const safeString = safeText;

function safeField(target, key) {
  try {
    return target === null || target === undefined ? undefined : target[key];
  } catch {
    return '[unprintable]';
  }
}

function safeFiniteNumber(value) {
  try {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  } catch {
    return null;
  }
}

// Adapted from the family renderer's HTML-escape chain; see reuse.md (same escape order keeps rendered HTML safe).
function escapeHtml(value) {
  return safeString(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  return safeString(value);
}

function showTime(value) {
  if (value === null || value === undefined || value === '') return '—';
  return safeString(value);
}

/**
 * One settled claim in the fixed machine-readable form: proposition, stated
 * confidence as a whole percentage, settlement state and lesson (S-2, R-102).
 * A plain string entry renders exactly as before.
 */
/**
 * Project a settled practice claim record to the daily line shape (FR-25/S-2):
 * whole-percent confidence and yes|no settlement, with the reader's lesson.
 * The canonical stored confidence is a probability in [0, 0.95]; a value above
 * 1 is already a whole percent (so a mixed {confidence:70, state:'settled'}
 * entry is never multiplied twice). The displayed percent is floored so it
 * cannot cross a calibration band (0.599 stays 59%, not 60%).
 */
export function projectSettledClaim(claim, lesson = null) {
  const source = claim !== null && typeof claim === 'object' ? claim : {};
  const raw = source.confidence;
  const confidence =
    typeof raw === 'number' ? (raw <= 1 ? Math.floor(raw * 100 + 1e-9) : raw) : raw;
  const settled =
    source.state === 'settled' || source.settled === true || source.settled === 'yes'
      ? 'yes'
      : 'no';
  return Object.freeze({
    proposition: source.proposition ?? '',
    confidence,
    settled,
    lesson: lesson ?? source.lesson ?? '',
  });
}

function claimText(entry) {
  if (entry === null || typeof entry !== 'object') return safeString(entry);
  const isClaimRecord = entry.state !== undefined || entry.kind === 'claim';
  if (isClaimRecord) {
    const projected = projectSettledClaim(entry, entry.lesson ?? null);
    return `Claim: ${safeString(projected.proposition)} · Confidence: ${safeString(projected.confidence)}% · Settled: ${safeString(projected.settled)} · Lesson: ${safeString(projected.lesson)}`;
  }
  const settled = entry.settled === true || entry.settled === 'yes' ? 'yes' : 'no';
  return `Claim: ${safeString(entry.proposition ?? '')} · Confidence: ${safeString(entry.confidence)}% · Settled: ${settled} · Lesson: ${safeString(entry.lesson ?? '')}`;
}

/** The family's green/amber state accents for a market status. */
function statusClass(status) {
  const value = safeString(status ?? '').toLowerCase();
  if (value === 'open' || value === 'confirmed') return 'status status-ok';
  if (value === 'unavailable' || value === 'developing' || value === 'unconfirmed' || value === 'missing') {
    return 'status status-warn';
  }
  return 'status status-dim';
}

/**
 * A link target that is safe to place in an `href` (FR-1, S-3): an absolute
 * `http:`/`https:` URL or a relative/path value only. A `javascript:`, `data:`,
 * `file:`, `vbscript:` or any other scheme is not a link and renders as text.
 */
function safeHref(value) {
  const url = safeString(value ?? '').trim();
  if (url === '') return null;
  if (/[\u0000-\u0020]/u.test(url)) return null;
  if (/^https?:\/\//i.test(url)) return url;
  // A single leading slash is a local path; a protocol-relative //host is a
  // network-path reference and is not an accepted relative path.
  if (/^\/(?!\/)/.test(url) || /^(?:\.\/|\.\.\/|#)/.test(url)) return url;
  if (/^[a-zA-Z0-9._~][a-zA-Z0-9._~/-]*$/u.test(url) && !url.includes(':')) return url;
  return null;
}

/** An HTML anchor when the target is safe, otherwise the plain outlet name. */
function anchorHtml(label, url) {
  const href = safeHref(url);
  const bounded = boundedLabel(label, 120);
  if (href === null) return escapeHtml(bounded);
  return `<a href="${escapeHtml(href)}">${escapeHtml(bounded)}</a>`;
}

/**
 * Untrusted inline text for the Markdown artifact: one line only, with angle
 * brackets, square brackets, exclamation marks and backslashes escaped so
 * source-controlled text cannot open raw HTML, forge a Markdown link/image or
 * start a heading/structure line (FR-28, NFR-2). Literal parentheses stay
 * readable (F5 recurrence); link syntax cannot form because the brackets are
 * escaped, and an input backslash cannot neutralise that escaping.
 */
function inlineText(value) {
  return safeString(value ?? '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\[\]!])/g, '\\$1');
}

/**
 * Trusted generated prose for the Markdown artifact: single-line, with angle
 * brackets escaped so it cannot open raw HTML, but parentheses, brackets and
 * exclamation marks left as written (F5). Only renderer-generated metadata
 * (dates, timestamps, source labels, table labels) goes through this;
 * source-controlled text keeps full inlineText/tableText escaping.
 */
function proseText(value) {
  return safeString(value ?? '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * A run-supplied label on the trusted path (source/outlet names, figure or
 * market-table labels, instruments, timestamps): parentheses stay readable
 * ("Yahoo Finance (COMEX copper HG=F)") while Markdown link/HTML syntax is
 * escaped — brackets, exclamation marks, angle brackets and line breaks — so a
 * label cannot become a Markdown link or raw HTML (NEW-1).
 */
function labelText(value) {
  return safeString(value ?? '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    // Break any literal Markdown link/image delimiter pair while leaving
    // ordinary parentheses ("Yahoo Finance (COMEX copper HG=F)") readable.
    .replace(/\]\(/g, ']\\(')
    .replace(/([\[\]!])/g, '\\$1');
}

const LABEL_CELL = Symbol('label-cell');

/** Mark a table cell as a run-supplied label rather than renderer prose. */
function labelCell(value) {
  return { [LABEL_CELL]: true, value: safeString(value ?? '') };
}

const TRUSTED_CELL = Symbol('trusted-cell');

/** Mark a table cell as trusted generated prose rather than untrusted text. */
function trusted(value) {
  return { [TRUSTED_CELL]: true, value: safeString(value ?? '') };
}

/**
 * Untrusted text inside a Markdown table cell: pipes are escaped too, while
 * literal parentheses stay readable (F5 recurrence).
 */
function tableText(value) {
  if (value !== null && typeof value === 'object' && value[TRUSTED_CELL]) {
    return proseText(value.value).replace(/\|/g, '\\|');
  }
  if (value !== null && typeof value === 'object' && value[LABEL_CELL]) {
    return labelText(value.value).replace(/\|/g, '\\|');
  }
  return inlineText(value).replace(/\|/g, '\\|');
}

/**
 * Untrusted block prose (a blockquote): angle brackets, square brackets,
 * exclamation marks and backslashes escaped, newlines kept; literal
 * parentheses stay readable (F5 recurrence) while escaped brackets and
 * backslashes prevent link/image syntax.
 */
function blockText(value) {
  return safeString(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\[\]!])/g, '\\$1');
}

/** Percent-encode the Markdown-hostile characters in a link target. */
function markdownHref(href) {
  return href
    .replace(/[()\[\]]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/</g, '%3C')
    .replace(/>/g, '%3E');
}

/** A Markdown link when the target is safe, otherwise the plain label text. */
function markdownLink(label, url) {
  const href = safeHref(url);
  return href === null
    ? inlineText(label)
    : `[${inlineText(label)}](${markdownHref(href)})`;
}

function linkMarkdown(label, url) {
  // The outlet label is a run-supplied label (parentheses stay readable, link
  // syntax escaped); the URL stays untrusted text (F5/NEW-1).
  const bounded = boundedLabel(label, 120);
  return url === null || url === undefined || safeString(url).trim() === ''
    ? labelText(bounded)
    : `${labelText(bounded)} — ${inlineText(url)}`;
}

function markdownTable(headers, rows) {
  const lines = [];
  // Headers are mostly renderer labels, but a data-derived one (the proxy
  // transmission map) can carry a proxy index name: escape pipes and line
  // breaks so the table cannot break or forge structure (B-7).
  lines.push(
    `| ${headers
      .map((header) =>
        boundedLabel(safeString(header ?? ''), 120)
          .replace(/\r\n|\r|\n/g, ' ')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/([\[\]!])/g, '\\$1')
          .replace(/\|/g, '\\|'),
      )
      .join(' | ')} |`,
  );
  lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
  for (const row of rows) lines.push(`| ${row.map((cell) => tableText(cell)).join(' | ')} |`);
  return lines.join('\n');
}

function htmlTable(headers, rows) {
  const head = headers.map((header) => `<th>${escapeHtml(boundedLabel(safeString(header ?? ''), 120))}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

const DAILY_STATUSES = new Set(['open', 'closed', 'unavailable']);

function dailyStatus(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!DAILY_STATUSES.has(normalized)) {
    throw new TypeError(
      `daily market summary status must be open, closed or unavailable, saw ${boundedValue(value)}`,
    );
  }
  return normalized;
}


function renderRound(value, places = 6) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function requireContextText(value, where, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${where}: ${field} must be non-empty text`);
  }
  return value;
}

function requireSource(value, where, field) {
  if (!isRealSource(value)) {
    throw new TypeError(`${where}: ${field} must be a real source, not a placeholder`);
  }
  return value;
}

const PRIOR_CLOSE_METADATA_SUFFIX = ' (previous-close metadata)';

function requirePriorOrigin(value, where, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !PRIOR_CLOSE_ORIGINS.includes(value)) {
    throw new TypeError(
      `${where}: ${field} must be one of ${PRIOR_CLOSE_ORIGINS.join(', ')}`,
    );
  }
  return value;
}

function requireOptionalContract(value, where, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${where}: ${field} must be non-empty text`);
  }
  return value;
}

function displayIdentityDisclosure(identity) {
  if (identity.seriesRollAdjusted === true) {
    return ` (roll-adjusted; roll dates: ${boundedLabel(identity.rollDates.join(', '), 200)})`;
  }
  if (identity.contract !== undefined) {
    return ` (contract: ${boundedLabel(identity.contract, 120)})`;
  }
  return '';
}

function validateTapeConflict(conflict, where, { expectedContract } = {}) {
  if (conflict === null || conflict === undefined) return null;
  if (typeof conflict !== 'object' || Array.isArray(conflict)) {
    throw new TypeError(`${where}: conflict must be an object`);
  }
  if (typeof conflict.ambiguous !== 'boolean') {
    throw new TypeError(`${where}: conflict.ambiguous must be a boolean`);
  }
  if (!Array.isArray(conflict.readings) || conflict.readings.length === 0) {
    throw new TypeError(`${where}: conflict.readings must be a non-empty array`);
  }
  const readings = conflict.readings.map((reading, index) => {
    const field = `conflict.readings[${index}]`;
    if (reading === null || typeof reading !== 'object') {
      throw new TypeError(`${where}: ${field} must be an object`);
    }
    if (typeof reading.value !== 'number' || !Number.isFinite(reading.value)) {
      throw new TypeError(`${where}: ${field}.value must be a finite number`);
    }
    const readingSource = requireSource(reading.source, where, `${field}.source`);
    let priorClose = null;
    if (reading.priorClose !== undefined && reading.priorClose !== null) {
      if (typeof reading.priorClose !== 'object' || Array.isArray(reading.priorClose)) {
        throw new TypeError(`${where}: ${field}.priorClose must be an object`);
      }
      if (
        typeof reading.priorClose.value !== 'number' ||
        !Number.isFinite(reading.priorClose.value)
      ) {
        throw new TypeError(`${where}: ${field}.priorClose.value must be a finite number`);
      }
      const priorSource = requireSource(
        reading.priorClose.source,
        where,
        `${field}.priorClose.source`,
      );
      const priorPublicationTime = requireContextText(
        reading.priorClose.publicationTime,
        where,
        `${field}.priorClose.publicationTime`,
      );
      const priorAsOf = requireContextText(
        reading.priorClose.asOf,
        where,
        `${field}.priorClose.asOf`,
      );
      if (!isTimestamp(priorPublicationTime)) {
        throw new TypeError(
          `${where}: ${field}.priorClose.publicationTime must be a valid timestamp`,
        );
      }
      if (!isTimestamp(priorAsOf)) {
        throw new TypeError(`${where}: ${field}.priorClose.asOf must be a valid timestamp`);
      }
      const priorOrigin = requirePriorOrigin(
        reading.priorClose.origin,
        where,
        `${field}.priorClose.origin`,
      );
      const priorContract = requireOptionalContract(
        reading.priorClose.contract,
        where,
        `${field}.priorClose.contract`,
      );
      requireSameProviderMetadata({
        origin: priorOrigin,
        priorSource,
        quoteSource: readingSource,
        where,
        field: `${field}.priorClose.source`,
      });
      requireReadingPriorContract({
        rowContract: expectedContract,
        priorContract,
        where,
        field: `${field}.priorClose.contract`,
      });
      priorClose = {
        value: reading.priorClose.value,
        source: priorSource,
        publicationTime: priorPublicationTime,
        asOf: priorAsOf,
        ...(priorOrigin === undefined ? {} : { origin: priorOrigin }),
        ...(priorContract === undefined ? {} : { contract: priorContract }),
      };
    }
    return {
      value: reading.value,
      source: readingSource,
      publicationTime: requireContextText(
        reading.publicationTime,
        where,
        `${field}.publicationTime`,
      ),
      asOf: requireContextText(reading.asOf, where, `${field}.asOf`),
      ...(priorClose === null ? {} : { priorClose }),
    };
  });
  return { ambiguous: conflict.ambiguous, readings };
}

/** Validate one tape row's context and derive its display cells (FR-4, 9.8). */
function buildDailyTapeRow(row, index) {
  const name = row?.instrument ?? `row ${index + 1}`;
  const where = `daily tape row ${boundedValue(name)}`;
  const display = (value) => boundedLabel(value, 120);
  // Timestamps keep their full valid form (ISO or display) while a hostile
  // long value is cut to 40 chars so no long payload reaches the artifact.
  const displayTime = (value) => boundedLabel(showTime(value), 40);
  const status = dailyStatus(row?.status);
  if (status === 'unavailable') {
    return {
      instrument: name,
      status,
      value: null,
      source: null,
      publicationTime: null,
      asOf: null,
      conflict: null,
      provenance: null,
      cells: [name, status, '—', '—', '—', '—', '—', '—', '—', '—'],
    };
  }
  if (typeof row?.value !== 'number' || !Number.isFinite(row.value)) {
    throw new TypeError(`${where}: value must be a finite number`);
  }
  const quoteSource = requireSource(row?.source, where, 'source');
  const prior = row.priorClose;
  if (prior === null || typeof prior !== 'object') {
    throw new TypeError(`${where}: priorClose is required`);
  }
  if (typeof prior.value !== 'number' || !Number.isFinite(prior.value)) {
    throw new TypeError(`${where}: priorClose.value must be a finite number`);
  }
  const priorSource = requireSource(prior.source, where, 'priorClose.source');
  const priorPublication = requireContextText(
    prior.publicationTime,
    where,
    'priorClose.publicationTime',
  );
  const priorAsOf = requireContextText(prior.asOf, where, 'priorClose.asOf');
  const priorSeries = requireContextText(prior.series, where, 'priorClose.series');
  if (
    typeof row.normalRange !== 'number' ||
    !Number.isFinite(row.normalRange) ||
    row.normalRange < 0
  ) {
    throw new TypeError(`${where}: normalRange must be a non-negative finite number`);
  }
  const normalRangeSource = requireSource(row.normalRangeSource, where, 'normalRangeSource');
  const normalRangePublication = requireContextText(
    row.normalRangePublicationTime,
    where,
    'normalRangePublicationTime',
  );
  const normalRangeAsOf = requireContextText(row.normalRangeAsOf, where, 'normalRangeAsOf');
  const series = requireContextText(row.series, where, 'series');
  if (priorSeries !== series) {
    throw new TypeError(`${where}: priorClose.series must be the same named series as the quote`);
  }
  const priorOrigin = requirePriorOrigin(prior.origin, where, 'priorClose.origin');
  requireSameProviderMetadata({ origin: priorOrigin, priorSource, quoteSource, where });
  const identity = requireSeriesIdentity({
    contract: row.contract,
    priorContract: prior.contract,
    hasPriorClose: true,
    seriesRollAdjusted: row.seriesRollAdjusted,
    rollDates: row.rollDates,
    contractInstrument: CONTRACT_INSTRUMENTS.includes(name),
    where,
  });
  const conflict = validateTapeConflict(row?.conflict, where, {
    expectedContract: identity.contract,
  });
  const displayedSeries = `${display(series)}${displayIdentityDisclosure(identity)}`;
  const change = nativeChange(name, row.value, prior.value);
  // A zero normal range (flat series) has no ratio; the moved flag compares
  // the change against zero (ADV-5).
  const ratio = ratioForChange(change, row.normalRange);
  const moved = movedForChange(change, row.normalRange);
  const changeText = formatChange(name, change);
  const priorOriginText =
    priorOrigin === 'provider_previous_close' ? PRIOR_CLOSE_METADATA_SUFFIX : '';
  const priorSourceLabel = `${display(priorSource)}${priorOriginText}`;
  const priorText = `${formatNativeValue(name, prior.value)} — ${priorSourceLabel}, published ${boundedLabel(priorPublication, 40)}, as of ${boundedLabel(priorAsOf, 40)}`;
  const ratioText = `${ratio === null ? '—' : showValue(ratio)} — ${moved ? 'moved' : 'not moved'}`;
  const barText = `${showValue(row.normalRange)} — ${displayedSeries} — ${display(normalRangeSource)}, published ${boundedLabel(normalRangePublication, 40)}, as of ${boundedLabel(normalRangeAsOf, 40)}`;
  return {
    instrument: name,
    status,
    value: row.value,
    source: row.source ?? null,
    asOf: row.asOf ?? null,
    conflict,
    provenance: {
      priorValue: formatNativeValue(name, prior.value),
      priorSource: priorSourceLabel,
      priorPublication: boundedLabel(priorPublication, 40),
      priorAsOf: boundedLabel(priorAsOf, 40),
      barValue: showValue(row.normalRange),
      series: displayedSeries,
      barSource: display(normalRangeSource),
      barPublication: boundedLabel(normalRangePublication, 40),
      barAsOf: boundedLabel(normalRangeAsOf, 40),
    },
    cells: [
      name,
      status,
      formatNativeValue(name, row.value),
      changeText,
      priorText,
      ratioText,
      barText,
      display(row.source),
      displayTime(row.publicationTime),
      displayTime(row.asOf),
    ],
  };
}

/** Bound a run-supplied label in a conflict/corroboration line so it cannot flood the artifact. */
function boundedLabel(value, limit = 40) {
  const text = safeString(value ?? '');
  if (text.length <= limit) return text;
  const collapsed = text.replace(/(.)\1{31,}/g, (match, ch) => `${ch.repeat(16)}...`);
  return collapsed.length <= limit ? collapsed : `${collapsed.slice(0, limit)}...`;
}

const RETRY_NOTE_LIMIT = 240;

/** Bound a run-supplied note to one bounded line so it cannot flood the artifact. */
function boundedNote(value, limit = RETRY_NOTE_LIMIT) {
  const text = safeString(value ?? '').replace(/\r\n|\r|\n/g, ' ');
  if (text.length <= limit) return text;
  const collapsed = text.replace(/(.)\1{31,}/g, (match, ch) => `${ch.repeat(16)}...`);
  if (collapsed.length <= limit) return collapsed;
  return `${collapsed.slice(0, limit - 3)}...`;
}

/**
 * One daily conflict/corroboration reading piece. When the reading carries its
 * own prior close, its value, source and as-of are shown inside the same
 * attribution parenthesis: `<value> (<source>, as of <asOf>; prior close
 * <priorValue> <priorSource>, as of <priorAsOf>)` (J1).
 */
function dailyReadingPieceMarkdown(reading) {
  const prior = reading.priorClose;
  const originSuffix =
    prior?.origin === 'provider_previous_close' ? PRIOR_CLOSE_METADATA_SUFFIX : '';
  const ownPrior =
    prior === null || prior === undefined
      ? ''
      : `; prior close ${showValue(prior.value)} ${labelText(boundedLabel(prior.source))}${originSuffix}, as of ${labelText(boundedLabel(prior.asOf))}`;
  return `${showValue(reading.value)} (${labelText(boundedLabel(reading.source))}, as of ${labelText(boundedLabel(reading.asOf))}${ownPrior})`;
}

function dailyReadingPieceHtml(reading) {
  const prior = reading.priorClose;
  const originSuffix =
    prior?.origin === 'provider_previous_close' ? PRIOR_CLOSE_METADATA_SUFFIX : '';
  const ownPrior =
    prior === null || prior === undefined
      ? ''
      : `; prior close ${escapeHtml(showValue(prior.value))} ${escapeHtml(boundedLabel(prior.source))}${originSuffix}, as of ${escapeHtml(boundedLabel(prior.asOf))}`;
  return `${escapeHtml(showValue(reading.value))} (${escapeHtml(boundedLabel(reading.source))}, as of ${escapeHtml(boundedLabel(reading.asOf))}${ownPrior})`;
}

/**
 * The daily HTML tape legend (H3, H4): defines the derived columns and the
 * provenance order, including that a single time shown for equal publication
 * and as-of is both, and that the bar cell names its series.
 */
const DAILY_TAPE_LEGEND =
  'Derived columns: Change is the move from the prior close (basis points for the three 10-year yields); Ratio / moved is the change divided by the normal-range bar, marked moved when the absolute change exceeded that bar. Provenance sub-lines read value first, then source · pub <publication> · as of <as-of>; the bar cell puts its named series before the source, and when pub equals as-of the single time shown is both. Published and As of times are in Asia/Shanghai.';

/**
 * The publication and as-of time parts of one provenance sub-line; an equal
 * displayed time is shown once and the legend states it is both (H4).
 */
function provenanceTimeParts(publication, asOf) {
  return publication === asOf
    ? [`pub ${publication}`]
    : [`pub ${publication}`, `as of ${asOf}`];
}

/** One structured daily HTML provenance cell: primary value line plus muted provenance. */
function provenanceCellHtml(value, parts) {
  return `<td class="cell-provenance"><span class="cell-value">${escapeHtml(value)}</span><span class="cell-prov">${escapeHtml(parts.join(' · '))}</span></td>`;
}

/** One daily HTML tape row (H3, H4): compact cell classes and structured provenance cells. */
function dailyTapeRowHtml(entry) {
  const cells = entry.cells;
  const td = (className, content) => `<td class="${className}">${escapeHtml(content)}</td>`;
  const statusTd = `<td class="${statusClass(cells[1])}">${escapeHtml(cells[1])}</td>`;
  if (entry.provenance === null) {
    return `<tr>${td('instrument', cells[0])}${statusTd}${td('num', cells[2])}${td('num', cells[3])}${td('cell-provenance', cells[4])}${td('num', cells[5])}${td('cell-provenance', cells[6])}${td('source', cells[7])}${td('time', cells[8])}${td('time', cells[9])}</tr>`;
  }
  const provenance = entry.provenance;
  const priorParts = [
    provenance.priorSource,
    ...provenanceTimeParts(provenance.priorPublication, provenance.priorAsOf),
  ];
  const barParts = [
    provenance.series,
    provenance.barSource,
    ...provenanceTimeParts(provenance.barPublication, provenance.barAsOf),
  ];
  return `<tr>${td('instrument', cells[0])}${statusTd}${td('num', cells[2])}${td('num', cells[3])}${provenanceCellHtml(provenance.priorValue, priorParts)}${td('num', cells[5])}${provenanceCellHtml(provenance.barValue, barParts)}${td('source', cells[7])}${td('time', cells[8])}${td('time', cells[9])}</tr>`;
}

function conflictMarkdownLines(tapeDisplay) {
  const lines = [];
  for (const entry of tapeDisplay) {
    if (entry.conflict === null) continue;
    if (entry.conflict.ambiguous) {
      const readings = entry.conflict.readings
        .map((reading) => dailyReadingPieceMarkdown(reading))
        .join(' vs ');
      lines.push(
        `- Conflict: ${labelText(boundedLabel(entry.instrument))} — primary ${showValue(entry.value)} (${labelText(boundedLabel(entry.source ?? '—'))}, as of ${labelText(boundedLabel(entry.asOf ?? '—'))}) vs ${readings}; marked ambiguous and held out from selection until resolved.`,
      );
    } else {
      for (const reading of entry.conflict.readings) {
        lines.push(
          `- Corroboration: ${labelText(boundedLabel(entry.instrument))} — ${dailyReadingPieceMarkdown(reading)}; the other reading does not change qualification.`,
        );
      }
    }
  }
  return lines;
}

function conflictHtml(tapeDisplay) {
  const items = [];
  for (const entry of tapeDisplay) {
    if (entry.conflict === null) continue;
    if (entry.conflict.ambiguous) {
      const readings = entry.conflict.readings
        .map((reading) => dailyReadingPieceHtml(reading))
        .join(' vs ');
      items.push(
        `Conflict: ${escapeHtml(boundedLabel(entry.instrument))} — primary ${escapeHtml(showValue(entry.value))} (${escapeHtml(boundedLabel(entry.source ?? '—'))}, as of ${escapeHtml(boundedLabel(entry.asOf ?? '—'))}) vs ${readings}; marked ambiguous and held out from selection until resolved.`,
      );
    } else {
      for (const reading of entry.conflict.readings) {
        items.push(
          `Corroboration: ${escapeHtml(boundedLabel(entry.instrument))} — ${dailyReadingPieceHtml(reading)}; the other reading does not change qualification.`,
        );
      }
    }
  }
  return items.length === 0 ? '' : `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
}

function validateItemContext(item, index) {
  const name = item?.headline ?? item?.id ?? `item ${index + 1}`;
  const where = `selected item ${boundedValue(name)}`;
  const context = item?.context;
  if (context === null || typeof context !== 'object' || Array.isArray(context)) {
    throw new TypeError(`${where}: context is required`);
  }
  const label = requireContextText(context.label, where, 'context.label');
  const source = requireSource(context.source, where, 'context.source');
  const publicationTime = requireContextText(
    context.publicationTime,
    where,
    'context.publicationTime',
  );
  const asOf = requireContextText(context.asOf, where, 'context.asOf');
  const range = context.range ?? null;
  const changedAt = context.changedAt ?? null;
  if (range === null && changedAt === null) {
    throw new TypeError(`${where}: context requires either range or changedAt`);
  }
  let normalizedRange = null;
  if (range !== null) {
    if (typeof range !== 'object' || Array.isArray(range)) {
      throw new TypeError(`${where}: context.range must be an object or null`);
    }
    if (range.window !== '60-day' && range.window !== '52-week') {
      throw new TypeError(`${where}: context.range.window must be 60-day or 52-week`);
    }
    if (
      typeof range.low !== 'number' ||
      !Number.isFinite(range.low) ||
      typeof range.high !== 'number' ||
      !Number.isFinite(range.high) ||
      !(range.low <= range.high)
    ) {
      throw new TypeError(`${where}: context.range requires finite low <= high`);
    }
    if (typeof context.level !== 'number' || !Number.isFinite(context.level)) {
      throw new TypeError(`${where}: context.level must be a finite number when range is stated`);
    }
    const rangeTokens = `${label} ${String(context.level)}`.split(/\s+/).filter((token) => token.length > 0);
    const rangeIssue = containsPlaceholderToken(rangeTokens);
    if (rangeIssue !== null) {
      throw new TypeError(`${where}: context ${rangeIssue}`);
    }
    normalizedRange = { window: range.window, low: range.low, high: range.high };
  }
  let normalizedChangedAt = null;
  if (changedAt !== null) {
    normalizedChangedAt = requireContextText(changedAt, where, 'context.changedAt');
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalizedChangedAt);
    const valid =
      match !== null &&
      (() => {
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const probe = new Date(Date.UTC(year, month - 1, day));
        return (
          probe.getUTCFullYear() === year &&
          probe.getUTCMonth() === month - 1 &&
          probe.getUTCDate() === day
        );
      })();
    if (!valid) {
      throw new TypeError(`${where}: context.changedAt must be a real YYYY-MM-DD date`);
    }
  }
  if (normalizedRange === null) {
    const levelOk =
      (typeof context.level === 'number' && Number.isFinite(context.level)) ||
      (typeof context.level === 'string' && context.level.trim().length > 0);
    if (!levelOk) {
      throw new TypeError(`${where}: context.level must be a number or non-empty text`);
    }
    const policyLevel = String(context.level).trim();
    if (!/[0-9]/.test(policyLevel)) {
      throw new TypeError(`${where}: context.level for a policy rate must contain a digit`);
    }
    const headTokens = `${label} ${policyLevel}`.split(/\s+/).filter((token) => token.length > 0);
    const headIssue = policyRateHeadIssue(headTokens);
    if (headIssue !== null) {
      throw new TypeError(`${where}: policy-rate context ${headIssue}`);
    }
  }
  return {
    label,
    level: context.level,
    source,
    publicationTime,
    asOf,
    range: normalizedRange,
    changedAt: normalizedChangedAt,
  };
}

function itemContextParts(context) {
  const display = (value) => boundedLabel(showValue(value), 120);
  const displayTime = (value) => boundedLabel(showValue(value), 40);
  let positionText = null;
  if (context.range !== null) {
    const { window, low, high } = context.range;
    if (high > low) {
      const pct = renderRound(((context.level - low) / (high - low)) * 100, 1);
      if (pct < 0) positionText = `below the ${window} range (${pct}%)`;
      else if (pct > 100) positionText = `above the ${window} range (${pct}%)`;
      else positionText = `position ${pct}%`;
    } else if (context.level === low) {
      positionText = `at the range (flat ${window})`;
    } else if (context.level > low) {
      positionText = `above the range (flat ${window})`;
    } else {
      positionText = `below the range (flat ${window})`;
    }
  }
  return {
    label: display(context.label),
    level: display(context.level),
    source: display(context.source),
    asOf: displayTime(context.asOf),
    publicationTime: displayTime(context.publicationTime),
    changedAt: context.changedAt === null ? null : displayTime(context.changedAt),
    window: context.range?.window ?? null,
    low: context.range === null ? null : showValue(context.range.low),
    high: context.range === null ? null : showValue(context.range.high),
    positionText,
  };
}

function itemContextText(context) {
  const parts = itemContextParts(context);
  if (parts.window !== null) {
    return `${parts.label} ${parts.level}; ${parts.window} range ${parts.low}–${parts.high}, ${parts.positionText} — ${parts.source}, as of ${parts.asOf} (published ${parts.publicationTime}).`;
  }
  return `${parts.label} ${parts.level}; last changed ${parts.changedAt} — ${parts.source}, as of ${parts.asOf} (published ${parts.publicationTime}).`;
}

function itemContextMarkdown(context) {
  const parts = itemContextParts(context);
  if (parts.window !== null) {
    return `- Context (derived): ${labelText(parts.label)} ${labelText(parts.level)}; ${parts.window} range ${parts.low}–${parts.high}, ${parts.positionText} — ${labelText(parts.source)}, as of ${labelText(parts.asOf)} (published ${labelText(parts.publicationTime)}).`;
  }
  return `- Context (derived): ${labelText(parts.label)} ${labelText(parts.level)}; last changed ${labelText(parts.changedAt)} — ${labelText(parts.source)}, as of ${labelText(parts.asOf)} (published ${labelText(parts.publicationTime)}).`;
}

function marketRows(artifact) {
  return artifact.marketSummary.map((row, index) => buildDailyTapeRow(row, index));
}

function listOrNone(values, format = (value) => safeString(value), emptyText = '- none due') {
  if (!Array.isArray(values) || values.length === 0) return [emptyText];
  return values.map((value) => `- ${inlineText(format(value))}`);
}

function validateItemSources(item, index) {
  const where = `selected item ${boundedValue(item?.headline ?? item?.id ?? `item ${index + 1}`)}`;
  if (item?.primary === null || item?.primary === undefined || typeof item.primary !== 'object') {
    throw new TypeError(`${where}: primary report/source is required`);
  }
  requireSource(item.primary.outlet, where, 'primary.outlet');
  if (Array.isArray(item?.corroboration)) {
    item.corroboration.forEach((report, position) => {
      requireSource(report?.outlet, where, `corroboration[${position}].outlet`);
    });
  }
  if (Array.isArray(item?.figures)) {
    item.figures.forEach((figure, position) => {
      requireSource(figure?.source, where, `figures[${position}].source`);
    });
  }
  if (item?.context !== null && typeof item?.context === 'object' && !Array.isArray(item.context)) {
    requireSource(item.context.source, where, 'context.source');
  }
}

function itemMarkdown(item, index) {
  validateItemSources(item, index);
  const mark = item.mark === 'follow_up' ? 'Follow-up' : 'New';
  const lines = [`### ${index + 1}. ${inlineText(item.headline)} — ${mark}`, ''];
  lines.push(`- Domain: ${inlineText(weeklyText(item.domain))}`);
  lines.push(`- Mark: ${mark}`);
  if (item.followsUp) lines.push(`- Follows up: ${inlineText(weeklyText(item.followsUp))}`);
  lines.push(
    `- Published: ${labelText(boundedLabel(showTime(item.publicationTime), 40))} (Asia/Shanghai)`,
  );
  lines.push(`- As of: ${labelText(boundedLabel(showTime(item.asOf), 40))} (Asia/Shanghai)`);
  lines.push(`- Source: ${linkMarkdown(item.primary.outlet, item.primary.url)}`);
  if (item.corroboration && item.corroboration.length > 0) {
    lines.push(
      `- Corroboration: ${item.corroboration
        .map((report) => linkMarkdown(report.outlet, report.url))
        .join('; ')}`,
    );
  }
  for (const [field, label] of [
    ['whatChanged', 'What changed'],
    ['channel', 'Channel'],
    ['reactingActors', 'Reacting actors'],
    ['affected', 'Affected'],
  ]) {
    if (item[field]) lines.push(`- ${label}: ${inlineText(item[field])}`);
  }
  for (const [field, label] of [
    ['status', 'Status'],
    ['spineConcept', 'Spine concept'],
  ]) {
    if (item[field]) lines.push(`- ${label}: ${inlineText(weeklyText(item[field]))}`);
  }
  const context = validateItemContext(item, index);
  lines.push(itemContextMarkdown(context));
  lines.push('- Explanation: withheld until attempted');
  if (item.figures && item.figures.length > 0) {
    lines.push('');
    lines.push(
      markdownTable(
        ['Figure', 'Value', 'Unit', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
        item.figures.map((figure) => [
          labelCell(weeklyText(figure.label)),
          showValue(figure.value),
          labelCell(weeklyText(figure.unit)),
          labelCell(weeklyText(figure.source)),
          labelCell(weeklyTimeText(figure.publicationTime)),
          labelCell(weeklyTimeText(figure.asOf)),
        ]),
      ),
    );
  }
  return lines.join('\n');
}

function itemHtml(item, index) {
  validateItemSources(item, index);
  const mark = item.mark === 'follow_up' ? 'Follow-up' : 'New';
  const parts = [`<h3>${index + 1}. ${escapeHtml(item.headline)} — ${mark}</h3>`];
  const fields = [`<li><strong>Domain:</strong> ${escapeHtml(weeklyText(item.domain))}</li>`];
  fields.push(`<li><strong>Mark:</strong> ${mark}</li>`);
  if (item.followsUp) {
    fields.push(`<li><strong>Follows up:</strong> ${escapeHtml(weeklyText(item.followsUp))}</li>`);
  }
  fields.push(
    `<li><strong>Published:</strong> ${escapeHtml(boundedLabel(showTime(item.publicationTime), 40))} (Asia/Shanghai)</li>`,
  );
  fields.push(
    `<li><strong>As of:</strong> ${escapeHtml(boundedLabel(showTime(item.asOf), 40))} (Asia/Shanghai)</li>`,
  );
  fields.push(
    `<li><strong>Source:</strong> ${anchorHtml(item.primary.outlet, item.primary.url)}</li>`,
  );
  if (item.corroboration && item.corroboration.length > 0) {
    const links = item.corroboration
      .map((report) => anchorHtml(report.outlet, report.url))
      .join('; ');
    fields.push(`<li><strong>Corroboration:</strong> ${links}</li>`);
  }
  for (const [field, label] of [
    ['whatChanged', 'What changed'],
    ['channel', 'Channel'],
    ['reactingActors', 'Reacting actors'],
    ['affected', 'Affected'],
  ]) {
    if (item[field]) {
      fields.push(`<li><strong>${label}:</strong> ${escapeHtml(item[field])}</li>`);
    }
  }
  for (const [field, label] of [
    ['status', 'Status'],
    ['spineConcept', 'Spine concept'],
  ]) {
    if (item[field]) {
      fields.push(`<li><strong>${label}:</strong> ${escapeHtml(weeklyText(item[field]))}</li>`);
    }
  }
  const context = validateItemContext(item, index);
  fields.push(`<li>Context (derived): ${escapeHtml(itemContextText(context))}</li>`);
  fields.push('<li><strong>Explanation:</strong> withheld until attempted</li>');
  parts.push(`<ul>${fields.join('')}</ul>`);
  if (item.figures && item.figures.length > 0) {
    parts.push(
      htmlTable(
        ['Figure', 'Value', 'Unit', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
        item.figures.map((figure) => [
          weeklyText(figure.label),
          showValue(figure.value),
          weeklyText(figure.unit),
          weeklyText(figure.source),
          weeklyTimeText(figure.publicationTime),
          weeklyTimeText(figure.asOf),
        ]),
      ),
    );
  }
  return parts.join('\n');
}

function correctionsMarkdown(corrections) {
  if (!Array.isArray(corrections) || corrections.length === 0) return [];
  return ['', '## Corrections', '', ...corrections.map((entry) => `- ${inlineText(entry)}`)];
}

function correctionsHtml(corrections) {
  if (!Array.isArray(corrections) || corrections.length === 0) return '';
  return `<section>\n<h2>Corrections</h2>${corrections
    .map((entry) => `<p>${escapeHtml(entry)}</p>`)
    .join('')}\n</section>`;
}

function baseRateCell(rate) {
  if (rate.computable) {
    const value = safeFiniteNumber(rate.value);
    if (value === null) return '—';
    return `${(value * 100).toFixed(1)}% (${safeString(rate.sameDirectionCount)} of ${safeString(rate.observations)} months)`;
  }
  return `cannot be computed (${safeString(rate.observations)} observations)`;
}

function expectationLine(entry) {
  const label = /system/i.test(safeString(entry.holder)) ? 'System expectation' : 'Informed expectation';
  const rawExpected = entry.expected ?? entry.expectation ?? null;
  const expectedText =
    typeof rawExpected === 'string' && rawExpected.trim().length > 0 ? rawExpected : '';
  // An expectation with no content states that gap rather than silently
  // omitting the field the gate requires (E-4).
  const expectedPart =
    expectedText === '' || expectedText === '—'
      ? '; expected: no expectation was stated'
      : `; expected: ${inlineText(expectedText)}`;
  return `- ${label} — holder: ${inlineText(showValue(entry.holder))}; basis: ${inlineText(showValue(entry.basis))}; as of: ${weeklyTimeText(entry.asOf)}; recorded: ${weeklyTimeText(entry.recordedAt)}${expectedPart}; scored: no.`;
}

function monthlyRegimeLines(section) {
  return [
    `Covered month: ${inlineText(section.month)}; compared with ${inlineText(section.previousMonth)}.`,
    '',
    markdownTable(
      ['Dimension', 'Current', 'Previous', 'Change', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
      section.entries.map((entry) => [
        labelCell(weeklyText(entry.dimension)),
        labelCell(weeklyText(entry.current)),
        labelCell(weeklyText(entry.previous)),
        labelCell(weeklyText(entry.change)),
        labelCell(weeklyText(entry.source)),
        labelCell(weeklyTimeText(entry.publicationTime)),
        labelCell(weeklyTimeText(entry.asOf)),
      ]),
    ),
  ];
}

function monthlyTrendLines(section) {
  const lines = [];
  for (const view of section.views) {
    lines.push(`### ${inlineText(view.domain)}`, '');
    if (view.market) {
      if (view.attribution === null || view.attribution === undefined) {
        lines.push('- Trend figures unavailable: no source and as-of time were recorded for these series.');
      } else {
        lines.push(
          markdownTable(
          ['Series', 'Direction', 'Regime label', 'Shifted', 'Base rate', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
          view.series.map((entry) => [
            labelCell(weeklyText(entry.series)),
            labelCell(weeklyText(entry.direction)),
            labelCell(weeklyText(entry.regimeLabel)),
            trusted(entry.shifted ? 'yes' : 'no'),
            trusted(baseRateCell(entry.baseRate)),
            labelCell(weeklyText(view.attribution?.source)),
            labelCell(weeklyTimeText(view.attribution?.publicationTime)),
            labelCell(weeklyTimeText(view.attribution?.asOf)),
          ]),
          ),
        );
      }
    } else {
      const [entry] = view.series;
      lines.push(
        `- Item count this month: ${inlineText(showValue(entry.count))}; direction: ${inlineText(showValue(entry.direction))}.`,
        `- Regime label: ${inlineText(weeklyText(entry.regimeLabel))}; previous: ${inlineText(weeklyText(entry.previousLabel))}; shifted: ${entry.shifted ? 'yes' : 'no'}.`,
        `- Base rate: ${inlineText(entry.baseRate.statement)}`,
      );
    }
    lines.push(
      '',
      `- Uncertainty: ${inlineText(view.uncertainty)}`,
      `- What would change it: ${inlineText(view.whatWouldChangeIt)}`,
    );
    if (view.expectations.recorded === 0) {
      lines.push('- None was available for this domain.');
    } else {
      for (const entry of view.expectations.entries) lines.push(expectationLine(entry));
    }
    lines.push('');
  }
  return lines;
}

function monthlyComparisonLines(section) {
  return [
    `Covered month: ${inlineText(section.month)}; previous month: ${inlineText(section.previousMonth)}.`,
    '',
    markdownTable(
      ['Instrument', 'Previous', 'Current', 'Change', 'Direction', 'Driver', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
      section.rows.map((row) => [
        labelCell(weeklyText(row.instrument)),
        labelCell(weeklyText(row.previousValue)),
        labelCell(weeklyText(row.currentValue)),
        labelCell(weeklyText(row.change)),
        labelCell(weeklyText(row.direction)),
        labelCell(weeklyText(row.driver)),
        labelCell(weeklyText(row.source)),
        labelCell(weeklyTimeText(row.publicationTime)),
        labelCell(weeklyTimeText(row.asOf)),
      ]),
    ),
    '',
    `Drivers: ${section.drivers.length === 0 ? 'none recorded' : section.drivers.map((driver) => inlineText(weeklyText(driver))).join('; ')}.`,
  ];
}

function monthlyLearningLines(section) {
  const list = (values, format) =>
    values.length === 0 ? 'none' : values.map(format).join(', ');
  return [
    `- Demonstrated concepts: ${list(section.demonstrated, (order) => `order ${safeString(order)}`)}.`,
    `- Open retries: ${list(section.openRetries, (order) => `order ${safeString(order)}`)}.`,
    `- Deferred concepts re-offered this month: ${
      section.deferredReoffers.length === 0
        ? 'none'
        : section.deferredReoffers
            .map((entry) => `order ${safeString(entry.order)} — ${inlineText(entry.reason || 'reason not recorded')}`)
            .join('; ')
    }.`,
  ];
}

function monthlyClaimsLines(section) {
  const lines = [`Claims due next month: ${safeString(section.count)}.`];
  if (section.count === 0) {
    lines.push('- No claim falls due next month.');
  } else {
    for (const entry of section.entries) {
      lines.push(
        `- ${inlineText(weeklyText(entry.claimId))} — ${inlineText(showValue(entry.proposition))} — resolves ${weeklyTimeText(entry.resolutionTime)} — settled by ${inlineText(weeklyText(entry.settlingSource))}.`,
      );
    }
  }
  return lines;
}

function monthlyProxyLines(section) {
  return [
    markdownTable(
      ['Index', 'What moved', 'Driver', 'Transmission'],
      section.rows.map((row) => [
        labelCell(weeklyText(row.index)),
        showValue(row.whatMoved),
        labelCell(weeklyText(row.driver)),
        showValue(row.transmission),
      ]),
    ),
  ];
}

function monthlyTransmissionLines(section) {
  const indices = section.mechanisms.length === 0 ? [] : section.mechanisms[0].transmissions.map((entry) => entry.index);
  return [
    markdownTable(
      ['Mechanism', ...indices],
      section.mechanisms.map((entry) => [
        labelCell(weeklyText(entry.mechanism)),
        ...entry.transmissions.map((transmission) => showValue(transmission.transmission)),
      ]),
    ),
  ];
}

function monthlyPracticeLines(section) {
  return [
    `${inlineText(section.statement)} Tape instruments explained: ${inlineText(section.tapeInstrumentsExplained)}.`,
  ];
}

function monthlyRevisionLines(section) {
  return [
    `The reader wrote this model revision on ${weeklyTimeText(section.asOf)}; it is stored as the ${inlineText(section.record.kind)} record, in state ${inlineText(section.record.state)}.`,
    '',
    `> ${blockText(section.text).split('\n').join('\n> ')}`,
  ];
}

const MONTHLY_SECTION_ORDER = [
  'Regime check',
  'Trend and expectation view',
  'Month-over-month comparison',
  'Learning progress',
  'Claims due next month',
  'Proxy table',
  'Transmission map',
  'Practice exposure',
  'Model revision',
];

function monthlySectionLines(heading, section) {
  switch (heading) {
    case 'Regime check':
      return monthlyRegimeLines(section);
    case 'Trend and expectation view':
      return monthlyTrendLines(section);
    case 'Month-over-month comparison':
      return monthlyComparisonLines(section);
    case 'Learning progress':
      return monthlyLearningLines(section);
    case 'Claims due next month':
      return monthlyClaimsLines(section);
    case 'Proxy table':
      return monthlyProxyLines(section);
    case 'Transmission map':
      return monthlyTransmissionLines(section);
    case 'Practice exposure':
      return monthlyPracticeLines(section);
    case 'Model revision':
      return monthlyRevisionLines(section);
    default:
      return [];
  }
}

function renderMonthlyArtifact(artifact) {
  const date = artifact.date;
  const timeZone = artifact.timeZone ?? DECLARED_TIME_ZONE;
  const sections = artifact.sections ?? {};
  const proxyRows = sections['Proxy table']?.rows ?? [];
  const measures = proxyRows.map((row) => row.index);
  const correctionDue =
    Array.isArray(artifact.corrections) && artifact.corrections.length > 0 ? date : 'none';

  const markdownLines = [
    `# Market Desk — Monthly — ${headerTimeMarkdown(date)}`,
    '',
    '- Cadence: monthly',
    `- Date: ${headerTimeMarkdown(date)}`,
    `- Time zone: ${headerLabelMarkdown(timeZone)}`,
    `- Generated: ${headerTimeMarkdown(artifact.generatedAt ?? '—')}`,
    `- Correction due: ${headerTimeMarkdown(correctionDue)}`,
    '',
    'Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.',
  ];
  for (const heading of MONTHLY_SECTION_ORDER) {
    markdownLines.push('', `## ${heading}`, '', ...monthlySectionLines(heading, sections[heading]));
  }
  markdownLines.push(...correctionsMarkdown(artifact.corrections));
  const markdown = `${markdownLines.join('\n')}\n`;

  const regimeSection = sections['Regime check'];
  const regimeHtml = `<p>Covered month: ${escapeHtml(regimeSection.month)}; compared with ${escapeHtml(regimeSection.previousMonth)}.</p>${htmlTable(
    ['Dimension', 'Current', 'Previous', 'Change', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
    regimeSection.entries.map((entry) => [
      weeklyText(entry.dimension),
      weeklyText(entry.current),
      weeklyText(entry.previous),
      weeklyText(entry.change),
      weeklyText(entry.source),
      weeklyTimeText(entry.publicationTime),
      weeklyTimeText(entry.asOf),
    ]),
  )}`;

  const trendSection = sections['Trend and expectation view'];
  const trendHtml = trendSection.views
    .map((view) => {
      const parts = [`<h3>${escapeHtml(view.domain)}</h3>`];
      if (view.market) {
        if (view.attribution === null || view.attribution === undefined) {
          parts.push('<p>Trend figures unavailable: no source and as-of time were recorded for these series.</p>');
        } else {
          parts.push(
          htmlTable(
            ['Series', 'Direction', 'Regime label', 'Shifted', 'Base rate', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
            view.series.map((entry) => [
              weeklyText(entry.series),
              weeklyText(entry.direction),
              weeklyText(entry.regimeLabel),
              entry.shifted ? 'yes' : 'no',
              baseRateCell(entry.baseRate),
              weeklyText(view.attribution?.source),
              weeklyTimeText(view.attribution?.publicationTime),
              weeklyTimeText(view.attribution?.asOf),
            ]),
          ),
          );
        }
      } else {
        const [entry] = view.series;
        parts.push(
          `<p>Item count this month: ${escapeHtml(showValue(entry.count))}; direction: ${escapeHtml(showValue(entry.direction))}.</p>`,
          `<p>Regime label: ${escapeHtml(weeklyText(entry.regimeLabel))}; previous: ${escapeHtml(weeklyText(entry.previousLabel))}; shifted: ${entry.shifted ? 'yes' : 'no'}.</p>`,
          `<p>Base rate: ${escapeHtml(entry.baseRate.statement)}</p>`,
        );
      }
      parts.push(
        `<p><strong>Uncertainty:</strong> ${escapeHtml(view.uncertainty)}</p>`,
        `<p><strong>What would change it:</strong> ${escapeHtml(view.whatWouldChangeIt)}</p>`,
      );
      if (view.expectations.recorded === 0) {
        parts.push('<p>None was available for this domain.</p>');
      } else {
        parts.push(
          `<ul>${view.expectations.entries
            .map((entry) => `<li>${escapeHtml(expectationLine(entry).slice(2))}</li>`)
            .join('')}</ul>`,
        );
      }
      return parts.join('\n');
    })
    .join('\n');

  const comparisonSection = sections['Month-over-month comparison'];
  const comparisonHtml = `<p>Covered month: ${escapeHtml(comparisonSection.month)}; previous month: ${escapeHtml(comparisonSection.previousMonth)}.</p>${htmlTable(
    ['Instrument', 'Previous', 'Current', 'Change', 'Direction', 'Driver', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
    comparisonSection.rows.map((row) => [
      weeklyText(row.instrument),
      weeklyText(row.previousValue),
      weeklyText(row.currentValue),
      weeklyText(row.change),
      weeklyText(row.direction),
      weeklyText(row.driver),
      weeklyText(row.source),
      weeklyTimeText(row.publicationTime),
      weeklyTimeText(row.asOf),
    ]),
  )}<p>Drivers: ${escapeHtml(
    comparisonSection.drivers.length === 0
      ? 'none recorded'
      : comparisonSection.drivers.map((driver) => weeklyText(driver)).join('; '),
  )}.</p>`;

  const learningSection = sections['Learning progress'];
  const learningHtml = `<ul>${monthlyLearningLines(learningSection)
    .map((line) => `<li>${escapeHtml(line.slice(2))}</li>`)
    .join('')}</ul>`;

  const claimsSection = sections['Claims due next month'];
  const claimsHtml = `<p>Claims due next month: ${escapeHtml(showValue(claimsSection.count))}.</p>${
    claimsSection.count === 0
      ? '<p>No claim falls due next month.</p>'
      : `<ul>${claimsSection.entries
          .map(
            (entry) =>
              `<li>${escapeHtml(weeklyText(entry.claimId))} — ${escapeHtml(showValue(entry.proposition))} — resolves ${escapeHtml(weeklyTimeText(entry.resolutionTime))} — settled by ${escapeHtml(weeklyText(entry.settlingSource))}.</li>`,
          )
          .join('')}</ul>`
  }`;

  const proxySection = sections['Proxy table'];
  const proxyHtml = htmlTable(
    ['Index', 'What moved', 'Driver', 'Transmission'],
    proxySection.rows.map((row) => [
      weeklyText(row.index),
      showValue(row.whatMoved),
      weeklyText(row.driver),
      showValue(row.transmission),
    ]),
  );

  const transmissionSection = sections['Transmission map'];
  const transmissionIndices =
    transmissionSection.mechanisms.length === 0
      ? []
      : transmissionSection.mechanisms[0].transmissions.map((entry) => entry.index);
  const transmissionHtml = htmlTable(
    ['Mechanism', ...transmissionIndices],
    transmissionSection.mechanisms.map((entry) => [
      weeklyText(entry.mechanism),
      ...entry.transmissions.map((transmission) => showValue(transmission.transmission)),
    ]),
  );

  const practiceSection = sections['Practice exposure'];
  const practiceHtml = `<p>${escapeHtml(practiceSection.statement)} Tape instruments explained: ${escapeHtml(
    showValue(practiceSection.tapeInstrumentsExplained),
  )}.</p>`;

  const revisionSection = sections['Model revision'];
  const revisionHtml = `<p>The reader wrote this model revision on ${escapeHtml(
    weeklyTimeText(revisionSection.asOf),
  )}; it is stored as the ${escapeHtml(revisionSection.record.kind)} record, in state ${escapeHtml(revisionSection.record.state)}.</p><blockquote>${escapeHtml(
    revisionSection.text,
  )}</blockquote>`;

  const sectionHtml = {
    'Regime check': regimeHtml,
    'Trend and expectation view': trendHtml,
    'Month-over-month comparison': comparisonHtml,
    'Learning progress': learningHtml,
    'Claims due next month': claimsHtml,
    'Proxy table': proxyHtml,
    'Transmission map': transmissionHtml,
    'Practice exposure': practiceHtml,
    'Model revision': revisionHtml,
  };

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Market Desk — Monthly — ${escapeHtml(headerTimeText(date))}</title>
<style>
:root { color-scheme: dark; --bg: #0f1216; --panel: #161b22; --panel2: #1c232c; --fg: #e6edf3; --dim: #9aa7b4; --line: #28313c; --acc: #4da3ff; --ok: #3fb950; --warn: #d29922; }
* { box-sizing: border-box; }
html { background: var(--bg); }
body { max-width: 1100px; margin: 0 auto; padding: 2rem 1.25rem 3rem; background: var(--bg); color: var(--fg); font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.55; }
h1, h2, h3 { font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.25; color: var(--fg); }
h1 { font-size: 1.6rem; margin: 0 0 0.5rem; }
h2 { font-size: 1.2rem; margin: 1.75rem 0 0.75rem; padding-bottom: 0.35rem; border-bottom: 1px solid var(--line); }
h3 { font-size: 1.05rem; margin: 1.5rem 0 0.5rem; }
a { color: var(--acc); text-decoration: none; }
a:hover { text-decoration: underline; }
header { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 1rem 1.25rem; margin-bottom: 1.5rem; }
header h1 { margin-top: 0; }
header ul { margin: 0; padding-left: 1.1rem; color: var(--dim); font-size: 0.95rem; }
header p { margin: 0.5rem 0 0; color: var(--dim); font-size: 0.95rem; }
section { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 0.25rem 1.25rem 1rem; margin-bottom: 1.25rem; }
section > h2:first-child { margin-top: 0.5rem; }
table { border-collapse: collapse; width: 100%; margin: 1rem 0; font-size: 0.85rem; }
th, td { border: 1px solid var(--line); padding: 0.4rem 0.6rem; text-align: left; vertical-align: top; }
th { background: var(--panel2); color: var(--fg); font-weight: 600; }
tbody tr:nth-child(even) { background: var(--panel2); }
ul { padding-left: 1.3rem; }
li { margin: 0.25rem 0; }
.status-ok { color: var(--ok); }
.status-warn { color: var(--warn); }
.status-dim { color: var(--dim); }
</style>
</head>
<body>
<header>
<h1>Market Desk — Monthly — ${escapeHtml(headerTimeText(date))}</h1>
<ul class="meta">
<li>Cadence: monthly</li>
<li>Date: ${escapeHtml(headerTimeText(date))}</li>
<li>Time zone: ${escapeHtml(headerLabelText(timeZone))}</li>
<li>Generated: ${escapeHtml(headerTimeText(artifact.generatedAt ?? '—'))}</li>
<li>Correction due: ${escapeHtml(headerTimeText(correctionDue))}</li>
</ul>
<p class="framing">Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.</p>
</header>
<main>
${MONTHLY_SECTION_ORDER.map(
  (heading) => `<section>\n<h2>${escapeHtml(heading)}</h2>\n${sectionHtml[heading]}\n</section>`,
).join('\n')}
${correctionsHtml(artifact.corrections)}
</main>
</body>
</html>
`;

  return {
    markdown,
    html,
    measures,
    fileNames: {
      markdown: `${headerTimeText(date)}-monthly.md`,
      html: `${headerTimeText(date)}-monthly.html`,
    },
  };
}

/** The shared family document style for the added cadence renderers: inline CSS, no external asset. */
const DOCUMENT_STYLE = `:root { color-scheme: dark; --bg: #0f1216; --panel: #161b22; --panel2: #1c232c; --fg: #e6edf3; --dim: #9aa7b4; --line: #28313c; --acc: #4da3ff; --ok: #3fb950; --warn: #d29922; }
* { box-sizing: border-box; }
html { background: var(--bg); }
body { max-width: 1100px; margin: 0 auto; padding: 2rem 1.25rem 3rem; background: var(--bg); color: var(--fg); font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.55; }
h1, h2, h3 { font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.25; color: var(--fg); }
h1 { font-size: 1.6rem; margin: 0 0 0.5rem; }
h2 { font-size: 1.2rem; margin: 1.75rem 0 0.75rem; padding-bottom: 0.35rem; border-bottom: 1px solid var(--line); }
h3 { font-size: 1.05rem; margin: 1.5rem 0 0.5rem; }
a { color: var(--acc); text-decoration: none; }
a:hover { text-decoration: underline; }
header { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 1rem 1.25rem; margin-bottom: 1.5rem; }
header h1 { margin-top: 0; }
header ul { margin: 0; padding-left: 1.1rem; color: var(--dim); font-size: 0.95rem; }
header p { margin: 0.5rem 0 0; color: var(--dim); font-size: 0.95rem; }
section { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 0.25rem 1.25rem 1rem; margin-bottom: 1.25rem; }
section > h2:first-child { margin-top: 0.5rem; }
table { border-collapse: collapse; width: 100%; margin: 1rem 0; font-size: 0.9rem; }
th, td { border: 1px solid var(--line); padding: 0.4rem 0.6rem; text-align: left; vertical-align: top; }
th { background: var(--panel2); color: var(--fg); font-weight: 600; }
tbody tr:nth-child(even) { background: var(--panel2); }
ul, ol { padding-left: 1.3rem; }
li { margin: 0.25rem 0; }`;

function outcomeWord(value) {
  if (value === true) return 'paid';
  if (value === false) return 'not paid';
  return 'open';
}

function weeklyClaimsLines(section) {
  const lines = [`Claims resolved since the previous weekly: ${safeString(section.count)}.`];
  if (section.count === 0) {
    lines.push('- No claim resolved in the covered week.');
  } else {
    for (const entry of section.entries) {
      lines.push(
        `- ${inlineText(weeklyText(entry.claimId))} — ${inlineText(showValue(entry.proposition))} — outcome: ${outcomeWord(entry.outcome)} — lesson: ${inlineText(entry.lessonEmpty ? 'none recorded' : entry.lesson)}`,
      );
    }
  }
  return lines;
}

function weeklyDeepTreatmentLines(section) {
  const lines = [
    `Mechanism: ${inlineText(showValue(section.mechanism))}`,
    `Origin: ${inlineText(showValue(section.origin))}`,
    `Transmission: ${inlineText(showValue(section.transmission))}`,
    `Historical parallel: ${inlineText(showValue(section.historicalParallel.period))} — ${inlineText(showValue(section.historicalParallel.source))}`,
    `Historical parallel detail: ${inlineText(showValue(section.historicalParallel.description))}`,
    `What would refute it: ${inlineText(showValue(section.falsifier))}`,
    `Complete: ${section.complete ? 'yes' : 'no'}`,
  ];
  if (section.missing.length > 0) {
    lines.push(`Missing parts: ${section.missing.map(inlineText).join(', ')}.`);
  }
  return lines;
}

function weeklyCalendarLines(section) {
  if (!section.retrieved) return [inlineText(weeklyText(section.statement))];
  const lines = ["The coming week's calendar was retrieved from the 9.8 bodies.", ''];
  if (section.releases.length > 0) {
    lines.push(
      'Scheduled releases:',
      '',
      markdownTable(
        ['Body', 'Date', 'Scheduled release', 'Impact'],
        section.releases.map((entry) => [
          labelCell(weeklyText(entry.body)),
          labelCell(weeklyTimeText(entry.date)),
          labelCell(weeklyText(entry.release)),
          labelCell(weeklyText(entry.impact)),
        ]),
      ),
    );
  } else {
    lines.push('No scheduled release was listed for the covered bodies.');
  }
  lines.push('');
  if (section.decisions.length > 0) {
    lines.push(
      'Scheduled decisions:',
      '',
      markdownTable(
        ['Body', 'Date', 'Decision'],
        section.decisions.map((entry) => [
          labelCell(weeklyText(entry.body)),
          labelCell(weeklyTimeText(entry.date)),
          labelCell(weeklyText(entry.decision)),
        ]),
      ),
    );
  } else {
    lines.push('No scheduled decision was listed for the covered bodies.');
  }
  return lines;
}

function weeklyGapText(entry) {
  if ('instrument' in entry) {
    return `${inlineText(weeklyText(entry.instrument))} — missing ${inlineText(weeklyText(entry.missing))} — source: ${inlineText(weeklyText(entry.source))} — recorded as ${inlineText(weeklyText(entry.record.kind))} ${inlineText(weeklyText(entry.record.id))} in state ${inlineText(weeklyText(entry.record.state))}.`;
  }
  const hasQuote = entry.quote !== null && entry.quote !== undefined;
  return `${inlineText(weeklyText(showValue(entry.itemId)))} — missing ${inlineText(weeklyText(entry.missing))}${entry.linkId ? ` (link ${inlineText(weeklyText(entry.linkId))})` : ''}${hasQuote ? ` — quote: "${inlineText(entry.quote)}"` : '.'}`;
}

function weeklyGapLines(section) {
  const lines = [`Explanation gaps recorded in the covered week: ${safeString(section.count)}.`];
  if (section.count === 0) {
    lines.push('- None was recorded.');
  } else {
    for (const entry of section.entries) lines.push(`- ${inlineText(weeklyGapText(entry))}`);
  }
  return lines;
}

function weeklyText(value, limit = 120) {
  return boundedLabel(showValue(value), limit);
}

function weeklyDisplayedSeries(row) {
  const base = weeklyText(row.series);
  if (row.unavailable === true) return base;
  if (row.seriesRollAdjusted === true && Array.isArray(row.rollDates)) {
    return `${base} (roll-adjusted; roll dates: ${boundedLabel(row.rollDates.join(', '), 200)})`;
  }
  if (typeof row.contract === 'string' && row.contract.trim().length > 0) {
    return `${base} (contract: ${boundedLabel(row.contract, 120)})`;
  }
  return base;
}

function headerTimeText(value) {
  let text;
  try {
    text = showTime(value);
  } catch {
    return boundedValue(value, 40);
  }
  return boundedValue(text, 40);
}

function headerLabelText(value, limit = 120) {
  let text;
  try {
    text = showValue(value);
  } catch {
    return boundedValue(value, limit);
  }
  return boundedValue(text, limit);
}

function headerTextMarkdown(text) {
  if (text === '[unprintable]' || /^\[value of \d+ chars\]$/.test(text)) return text;
  return labelText(text);
}

function headerTimeMarkdown(value) {
  return headerTextMarkdown(headerTimeText(value));
}

function headerLabelMarkdown(value, limit = 120) {
  return headerTextMarkdown(headerLabelText(value, limit));
}

function weeklyTimeText(value) {
  return boundedLabel(showTime(value), 40);
}

function weeklyCoveredDayCell(row) {
  const changes = Array.isArray(row.dailyChanges) ? row.dailyChanges : [];
  const dates = Array.isArray(row.dailyChangeDates) ? row.dailyChangeDates : [];
  if (changes.length === 0) return '—';
  const parts = changes.map((change, index) => {
    const signed = !Number.isFinite(change)
      ? showValue(change)
      : change === 0
        ? '0'
        : `${change > 0 ? '+' : ''}${change}`;
    return `${safeString(dates[index] ?? '—')} ${signed}`;
  });
  return parts.join('; ');
}

function weeklyComparisonBarText(row) {
  if (row.unavailable === true) return '—';
  return `${weeklyText(row.normalRange, 40)} — ${weeklyDisplayedSeries(row)} — ${weeklyText(row.normalRangeSource)}, published ${weeklyTimeText(row.normalRangePublicationTime)}, as of ${weeklyTimeText(row.normalRangeAsOf)}`;
}

function weeklyPreviousCellText(row) {
  if (row.unavailable === true) return '—';
  const value = Number.isFinite(row.previousValue)
    ? weeklyText(row.previousValue, 40)
    : weeklyText(row.previousValue);
  const hasAttribution =
    row.previousSource != null ||
    row.previousPublicationTime != null ||
    row.previousAsOf != null;
  if (!hasAttribution) return value;
  return `${value} — ${weeklyText(row.previousSource)}, published ${weeklyTimeText(row.previousPublicationTime)}, as of ${weeklyTimeText(row.previousAsOf)}`;
}

function weeklyConflictEntries(section) {
  const entries = [];
  for (const row of section.rows) {
    if (row.conflict === null || row.conflict === undefined) continue;
    entries.push({
      ambiguous: row.ambiguous === true,
      instrument: row.instrument,
      priorClose: row.priorClose ?? null,
      value: row.currentValue,
      source: row.source,
      asOf: row.asOf,
      readings: row.conflict.readings,
    });
  }
  return entries;
}

function weeklyPriorCloseMarkdownText(prior) {
  const entry = prior ?? {};
  const originSuffix =
    entry.origin === 'provider_previous_close' ? PRIOR_CLOSE_METADATA_SUFFIX : '';
  return `prior close ${showValue(entry.value)} (${labelText(boundedLabel(entry.source ?? '—', 120))}${originSuffix}, published ${labelText(boundedLabel(entry.publicationTime ?? '—', 40))}, as of ${labelText(boundedLabel(entry.asOf ?? '—', 40))})`;
}

function weeklyReadingPieceMarkdown(reading) {
  const prior = reading.priorClose;
  const originSuffix =
    prior?.origin === 'provider_previous_close' ? PRIOR_CLOSE_METADATA_SUFFIX : '';
  const ownPrior =
    prior === null || prior === undefined
      ? ''
      : `; prior close ${showValue(prior.value)} ${labelText(boundedLabel(prior.source, 120))}${originSuffix}, as of ${labelText(boundedLabel(prior.asOf, 40))}`;
  return `${showValue(reading.value)} (${labelText(boundedLabel(reading.source, 120))}, as of ${labelText(boundedLabel(reading.asOf, 40))}${ownPrior})`;
}

function weeklyConflictMarkdownLines(section) {
  const lines = [];
  for (const entry of weeklyConflictEntries(section)) {
    const priorText = weeklyPriorCloseMarkdownText(entry.priorClose);
    if (entry.ambiguous) {
      const readings = entry.readings
        .map((reading) => weeklyReadingPieceMarkdown(reading))
        .join(' vs ');
      lines.push(
        `- Conflict: ${labelText(boundedLabel(entry.instrument, 120))} — ${priorText} — primary ${showValue(entry.value)} (${labelText(boundedLabel(entry.source ?? '—', 120))}, as of ${labelText(boundedLabel(entry.asOf ?? '—', 40))}) vs ${readings}; marked ambiguous and held out from selection until resolved.`,
      );
    } else {
      for (const reading of entry.readings) {
        lines.push(
          `- Corroboration: ${labelText(boundedLabel(entry.instrument, 120))} — ${priorText} — ${weeklyReadingPieceMarkdown(reading)}; the other reading does not change qualification.`,
        );
      }
    }
  }
  return lines;
}

function weeklyPriorCloseHtmlText(prior) {
  const entry = prior ?? {};
  const originSuffix =
    entry.origin === 'provider_previous_close' ? PRIOR_CLOSE_METADATA_SUFFIX : '';
  return `prior close ${escapeHtml(showValue(entry.value))} (${escapeHtml(boundedLabel(entry.source ?? '—', 120))}${originSuffix}, published ${escapeHtml(boundedLabel(entry.publicationTime ?? '—', 40))}, as of ${escapeHtml(boundedLabel(entry.asOf ?? '—', 40))})`;
}

function weeklyReadingPieceHtml(reading) {
  const prior = reading.priorClose;
  const originSuffix =
    prior?.origin === 'provider_previous_close' ? PRIOR_CLOSE_METADATA_SUFFIX : '';
  const ownPrior =
    prior === null || prior === undefined
      ? ''
      : `; prior close ${escapeHtml(showValue(prior.value))} ${escapeHtml(boundedLabel(prior.source, 120))}${originSuffix}, as of ${escapeHtml(boundedLabel(prior.asOf, 40))}`;
  return `${escapeHtml(showValue(reading.value))} (${escapeHtml(boundedLabel(reading.source, 120))}, as of ${escapeHtml(boundedLabel(reading.asOf, 40))}${ownPrior})`;
}

function weeklyConflictHtml(section) {
  const items = [];
  for (const entry of weeklyConflictEntries(section)) {
    const priorText = weeklyPriorCloseHtmlText(entry.priorClose);
    if (entry.ambiguous) {
      const readings = entry.readings
        .map((reading) => weeklyReadingPieceHtml(reading))
        .join(' vs ');
      items.push(
        `Conflict: ${escapeHtml(boundedLabel(entry.instrument, 120))} — ${priorText} — primary ${escapeHtml(showValue(entry.value))} (${escapeHtml(boundedLabel(entry.source ?? '—', 120))}, as of ${escapeHtml(boundedLabel(entry.asOf ?? '—', 40))}) vs ${readings}; marked ambiguous and held out from selection until resolved.`,
      );
    } else {
      for (const reading of entry.readings) {
        items.push(
          `Corroboration: ${escapeHtml(boundedLabel(entry.instrument, 120))} — ${priorText} — ${weeklyReadingPieceHtml(reading)}; the other reading does not change qualification.`,
        );
      }
    }
  }
  return items.length === 0 ? '' : `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
}

function weeklyComparisonLines(section) {
  const movedText =
    section.moved.length === 0
      ? 'none'
      : `${section.moved.map((name) => inlineText(weeklyText(name))).join('; ')} (${safeString(section.movedCount)} of ${safeString(section.rows.length)})`;
  return [
    `Covered week: ${inlineText(showValue(section.week?.start))} to ${inlineText(showValue(section.week?.end))}; previous week: ${inlineText(showValue(section.previousWeek?.start))} to ${inlineText(showValue(section.previousWeek?.end))}.`,
    '',
    markdownTable(
      ['Instrument', 'Previous', 'Current', 'Change', 'Covered-day changes', 'Held out', 'Direction', 'Series', 'Normal-range bar', 'Driver', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
      section.rows.map((row) => [
        labelCell(weeklyText(row.instrument)),
        labelCell(weeklyPreviousCellText(row)),
        labelCell(row.unavailable === true ? 'unavailable' : weeklyText(row.currentValue)),
        labelCell(weeklyText(row.change)),
        labelCell(weeklyCoveredDayCell(row)),
        labelCell(row.unavailable === true ? '—' : row.ambiguous ? 'yes' : 'no'),
        labelCell(weeklyText(row.direction)),
        labelCell(weeklyDisplayedSeries(row)),
        labelCell(weeklyComparisonBarText(row)),
        labelCell(weeklyText(row.unavailable === true ? null : row.driver)),
        labelCell(weeklyText(row.source)),
        labelCell(weeklyTimeText(row.publicationTime)),
        labelCell(weeklyTimeText(row.asOf)),
      ]),
    ),
    '',
    `Moved beyond normal range: ${movedText}.`,
    `Held out (ambiguous): ${section.heldOut.length === 0 ? 'none' : section.heldOut.map((name) => inlineText(weeklyText(name))).join('; ')}.`,
    ...weeklyConflictMarkdownLines(section),
    `Drivers: ${section.drivers.length === 0 ? 'none recorded' : section.drivers.map((driver) => inlineText(weeklyText(driver))).join('; ')}.`,
  ];
}

function weeklyAccountLines(section) {
  const lines = [
    `Written without reference to the week's artifacts: ${section.writtenWithoutArtifacts ? 'yes' : 'no'}.`,
    inlineText(section.scoreStatement),
    '',
    `Instruments addressed: ${section.addressed.length === 0 ? 'none' : section.addressed.map((name) => inlineText(weeklyText(name))).join('; ')}.`,
    `Instruments that moved beyond normal range: ${section.moved.length === 0 ? 'none' : section.moved.map((name) => inlineText(weeklyText(name))).join('; ')}.`,
    `Addressed and moved: ${safeString(section.addressedMoved)} of ${safeString(section.movedCount)}; score: ${showValue(section.score)}.`,
    '',
    `Unread bar items: ${section.unreadBarItems.length}.`,
  ];
  for (const item of section.unreadBarItems) {
    lines.push(`- ${inlineText(weeklyText(item.itemId))} — ${inlineText(item.headline)} — ${inlineText(weeklyText(item.domain))}.`);
  }
  lines.push(
    '',
    `A mechanism was named for at least one item in every clearing non-market domain: ${section.mechanismCoverage.complete ? 'yes' : 'no'}.`,
  );
  for (const entry of section.mechanismCoverage.domains) {
    lines.push(
      entry.itemId === null
        ? `- ${inlineText(weeklyText(entry.domain))} — no mechanism was named.`
        : `- ${inlineText(weeklyText(entry.domain))} — ${inlineText(weeklyText(entry.itemId))} — ${inlineText(entry.mechanism)}.`,
    );
  }
  if (section.gaps.length > 0) {
    lines.push('', 'Missing links from the account:');
    for (const entry of section.gaps) lines.push(`- ${weeklyGapText(entry)}`);
  }
  lines.push('', `What would change my mind: ${inlineText(showValue(section.whatWouldChangeMyMind))}`);
  return lines;
}

const WEEKLY_SECTION_ORDER = REQUIRED_SECTIONS.weekly;

function weeklySectionLines(heading, section) {
  switch (heading) {
    case 'Claims resolved since the previous weekly':
      return weeklyClaimsLines(section);
    case 'Deep treatment':
      return weeklyDeepTreatmentLines(section);
    case "Coming week's calendar":
      return weeklyCalendarLines(section);
    case 'Explanation gaps':
      return weeklyGapLines(section);
    case 'Week-over-week comparison':
      return weeklyComparisonLines(section);
    case "Reader's unaided account":
      return weeklyAccountLines(section);
    default:
      return [];
  }
}

function weeklyClaimsHtml(section) {
  const intro = `<p>Claims resolved since the previous weekly: ${escapeHtml(showValue(section.count))}.</p>`;
  if (section.count === 0) return `${intro}<p>No claim resolved in the covered week.</p>`;
  return `${intro}<ul>${section.entries
    .map(
      (entry) =>
        `<li>${escapeHtml(weeklyText(entry.claimId))} — ${escapeHtml(showValue(entry.proposition))} — outcome: ${escapeHtml(outcomeWord(entry.outcome))} — lesson: ${escapeHtml(entry.lessonEmpty ? 'none recorded' : entry.lesson)}</li>`,
    )
    .join('')}</ul>`;
}

function weeklyDeepTreatmentHtml(section) {
  const parts = [
    `<p><strong>Mechanism:</strong> ${escapeHtml(showValue(section.mechanism))}</p>`,
    `<p><strong>Origin:</strong> ${escapeHtml(showValue(section.origin))}</p>`,
    `<p><strong>Transmission:</strong> ${escapeHtml(showValue(section.transmission))}</p>`,
    `<p><strong>Historical parallel:</strong> ${escapeHtml(showValue(section.historicalParallel.period))} — ${escapeHtml(showValue(section.historicalParallel.source))}</p>`,
    `<p><strong>Historical parallel detail:</strong> ${escapeHtml(showValue(section.historicalParallel.description))}</p>`,
    `<p><strong>What would refute it:</strong> ${escapeHtml(showValue(section.falsifier))}</p>`,
    `<p><strong>Complete:</strong> ${section.complete ? 'yes' : 'no'}</p>`,
  ];
  if (section.missing.length > 0) {
    parts.push(`<p><strong>Missing parts:</strong> ${escapeHtml(section.missing.join(', '))}</p>`);
  }
  return parts.join('\n');
}

function weeklyCalendarHtml(section) {
  if (!section.retrieved) return `<p>${escapeHtml(weeklyText(section.statement))}</p>`;
  const parts = ["<p>The coming week's calendar was retrieved from the 9.8 bodies.</p>"];
  if (section.releases.length > 0) {
    parts.push(
      '<h3>Scheduled releases</h3>',
      htmlTable(
        ['Body', 'Date', 'Scheduled release', 'Impact'],
        section.releases.map((entry) => [
          weeklyText(entry.body),
          weeklyTimeText(entry.date),
          weeklyText(entry.release),
          weeklyText(entry.impact),
        ]),
      ),
    );
  } else {
    parts.push('<p>No scheduled release was listed for the covered bodies.</p>');
  }
  if (section.decisions.length > 0) {
    parts.push(
      '<h3>Scheduled decisions</h3>',
      htmlTable(
        ['Body', 'Date', 'Decision'],
        section.decisions.map((entry) => [
          weeklyText(entry.body),
          weeklyTimeText(entry.date),
          weeklyText(entry.decision),
        ]),
      ),
    );
  } else {
    parts.push('<p>No scheduled decision was listed for the covered bodies.</p>');
  }
  return parts.join('\n');
}

function weeklyGapHtml(section) {
  const intro = `<p>Explanation gaps recorded in the covered week: ${escapeHtml(showValue(section.count))}.</p>`;
  if (section.count === 0) return `${intro}<p>None was recorded.</p>`;
  return `${intro}<ul>${section.entries
    .map((entry) => `<li>${escapeHtml(weeklyGapText(entry))}</li>`)
    .join('')}</ul>`;
}

function weeklyComparisonHtml(section) {
  const movedText =
    section.moved.length === 0
      ? 'none'
      : `${section.moved.map((name) => weeklyText(name)).join('; ')} (${safeString(section.movedCount)} of ${safeString(section.rows.length)})`;
  return `<p>Covered week: ${escapeHtml(showValue(section.week?.start))} to ${escapeHtml(showValue(section.week?.end))}; previous week: ${escapeHtml(showValue(section.previousWeek?.start))} to ${escapeHtml(showValue(section.previousWeek?.end))}.</p>${htmlTable(
    ['Instrument', 'Previous', 'Current', 'Change', 'Covered-day changes', 'Held out', 'Direction', 'Series', 'Normal-range bar', 'Driver', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
    section.rows.map((row) => [
      weeklyText(row.instrument),
      weeklyPreviousCellText(row),
      row.unavailable === true ? 'unavailable' : weeklyText(row.currentValue),
      weeklyText(row.change),
      weeklyCoveredDayCell(row),
      row.unavailable === true ? '—' : row.ambiguous ? 'yes' : 'no',
      weeklyText(row.direction),
      weeklyDisplayedSeries(row),
      weeklyComparisonBarText(row),
      weeklyText(row.unavailable === true ? null : row.driver),
      weeklyText(row.source),
      weeklyTimeText(row.publicationTime),
      weeklyTimeText(row.asOf),
    ]),
  )}<p>Moved beyond normal range: ${escapeHtml(movedText)}.</p><p>Held out (ambiguous): ${escapeHtml(section.heldOut.length === 0 ? 'none' : section.heldOut.map((name) => weeklyText(name)).join('; '))}.</p>${weeklyConflictHtml(section)}<p>Drivers: ${escapeHtml(
    section.drivers.length === 0
      ? 'none recorded'
      : section.drivers.map((driver) => weeklyText(driver)).join('; '),
  )}.</p>`;
}

function weeklyAccountHtml(section) {
  const parts = [
    `<p>Written without reference to the week's artifacts: ${section.writtenWithoutArtifacts ? 'yes' : 'no'}.</p>`,
    `<p>${escapeHtml(section.scoreStatement)}</p>`,
    `<p>Instruments addressed: ${escapeHtml(section.addressed.length === 0 ? 'none' : section.addressed.map((name) => weeklyText(name)).join('; '))}.</p>`,
    `<p>Instruments that moved beyond normal range: ${escapeHtml(section.moved.length === 0 ? 'none' : section.moved.map((name) => weeklyText(name)).join('; '))}.</p>`,
    `<p>Addressed and moved: ${escapeHtml(showValue(section.addressedMoved))} of ${escapeHtml(showValue(section.movedCount))}; score: ${escapeHtml(showValue(section.score))}.</p>`,
    `<p>Unread bar items: ${escapeHtml(showValue(section.unreadBarItems.length))}.</p>`,
  ];
  if (section.unreadBarItems.length > 0) {
    parts.push(
      `<ul>${section.unreadBarItems
        .map(
          (item) =>
            `<li>${escapeHtml(weeklyText(item.itemId))} — ${escapeHtml(showValue(item.headline))} — ${escapeHtml(weeklyText(item.domain))}.</li>`,
        )
        .join('')}</ul>`,
    );
  }
  parts.push(
    `<p>A mechanism was named for at least one item in every clearing non-market domain: ${section.mechanismCoverage.complete ? 'yes' : 'no'}.</p>`,
    `<ul>${section.mechanismCoverage.domains
      .map((entry) =>
        entry.itemId === null
          ? `<li>${escapeHtml(weeklyText(entry.domain))} — no mechanism was named.</li>`
          : `<li>${escapeHtml(weeklyText(entry.domain))} — ${escapeHtml(weeklyText(entry.itemId))} — ${escapeHtml(entry.mechanism)}.</li>`,
      )
      .join('')}</ul>`,
  );
  if (section.gaps.length > 0) {
    parts.push(
      `<p>Missing links from the account:</p><ul>${section.gaps
        .map((entry) => `<li>${escapeHtml(weeklyGapText(entry))}</li>`)
        .join('')}</ul>`,
    );
  }
  parts.push(
    `<p><strong>What would change my mind:</strong> ${escapeHtml(showValue(section.whatWouldChangeMyMind))}</p>`,
  );
  return parts.join('\n');
}

function weeklySectionHtml(heading, section) {
  switch (heading) {
    case 'Claims resolved since the previous weekly':
      return weeklyClaimsHtml(section);
    case 'Deep treatment':
      return weeklyDeepTreatmentHtml(section);
    case "Coming week's calendar":
      return weeklyCalendarHtml(section);
    case 'Explanation gaps':
      return weeklyGapHtml(section);
    case 'Week-over-week comparison':
      return weeklyComparisonHtml(section);
    case "Reader's unaided account":
      return weeklyAccountHtml(section);
    default:
      return '';
  }
}

function renderWeeklyArtifact(artifact) {
  const date = artifact.date;
  const timeZone = artifact.timeZone ?? DECLARED_TIME_ZONE;
  const sections = artifact.sections ?? {};
  const measures = (sections['Week-over-week comparison']?.rows ?? []).map((row) => row.instrument);
  const correctionDue =
    Array.isArray(artifact.corrections) && artifact.corrections.length > 0 ? date : 'none';

  const markdownLines = [
    `# Market Desk — Weekly — ${headerTimeMarkdown(date)}`,
    '',
    '- Cadence: weekly',
    `- Date: ${headerTimeMarkdown(date)}`,
    `- Time zone: ${headerLabelMarkdown(timeZone)}`,
    `- Generated: ${headerTimeMarkdown(artifact.generatedAt ?? '—')}`,
    `- Correction due: ${headerTimeMarkdown(correctionDue)}`,
    '',
    'Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.',
  ];
  for (const heading of WEEKLY_SECTION_ORDER) {
    markdownLines.push('', `## ${heading}`, '', ...weeklySectionLines(heading, sections[heading]));
  }
  markdownLines.push(...correctionsMarkdown(artifact.corrections));
  const markdown = `${markdownLines.join('\n')}\n`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Market Desk — Weekly — ${escapeHtml(headerTimeText(date))}</title>
<style>
${DOCUMENT_STYLE}
</style>
</head>
<body>
<header>
<h1>Market Desk — Weekly — ${escapeHtml(headerTimeText(date))}</h1>
<ul class="meta">
<li>Cadence: weekly</li>
<li>Date: ${escapeHtml(headerTimeText(date))}</li>
<li>Time zone: ${escapeHtml(headerLabelText(timeZone))}</li>
<li>Generated: ${escapeHtml(headerTimeText(artifact.generatedAt ?? '—'))}</li>
<li>Correction due: ${escapeHtml(headerTimeText(correctionDue))}</li>
</ul>
<p class="framing">Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.</p>
</header>
<main>
${WEEKLY_SECTION_ORDER.map(
  (heading) =>
    `<section>\n<h2>${heading}</h2>\n${weeklySectionHtml(heading, sections[heading])}\n</section>`,
).join('\n')}
${correctionsHtml(artifact.corrections)}
</main>
</body>
</html>
`;

  return {
    markdown,
    html,
    measures,
    fileNames: {
      markdown: `${headerTimeText(date)}-weekly.md`,
      html: `${headerTimeText(date)}-weekly.html`,
    },
  };
}

function yearlyDiffLines(section) {
  const addedText = section.added.length === 0 ? 'none' : section.added.map((entry) => inlineText(weeklyText(entry.id))).join('; ');
  const removedText =
    section.removed.length === 0 ? 'none' : section.removed.map((entry) => inlineText(weeklyText(entry.id))).join('; ');
  const changedText =
    section.changed.length === 0 ? 'none' : section.changed.map((entry) => inlineText(weeklyText(entry.id))).join('; ');
  const unchangedText = section.unchanged.length === 0 ? 'none' : section.unchanged.map((entry) => inlineText(weeklyText(entry))).join('; ');
  const lines = [
    `From ${inlineText(weeklyText(section.fromVersion))} to ${inlineText(weeklyText(section.toVersion))}.`,
    '',
    `Added (${safeString(safeField(section.counts, 'added'))}): ${addedText}.`,
    `Removed (${safeString(safeField(section.counts, 'removed'))}): ${removedText}.`,
    `Changed (${safeString(safeField(section.counts, 'changed'))}): ${changedText}.`,
    `Unchanged (${safeString(safeField(section.counts, 'unchanged'))}): ${unchangedText}.`,
  ];
  if (section.changed.length > 0) {
    lines.push(
      '',
      markdownTable(
        ['Entry', 'Previous', 'Current'],
        section.changed.map((entry) => [
          labelCell(weeklyText(entry.id)),
          entry.before.connection,
          entry.after.connection,
        ]),
      ),
    );
  }
  return lines;
}

function systemExpectationLine(entry) {
  return `System expectation — holder: the system; basis: ${inlineText(entry.basis)}; as of: ${weeklyTimeText(entry.asOf)}; recorded: ${weeklyTimeText(entry.recorded)}; expected: ${inlineText(entry.expected)}; outcome: ${inlineText(showValue(entry.outcome))}; matched: ${entry.matched ? 'yes' : 'no'}; scored: no.`;
}

function readerExpectationLine(entry) {
  const expectedText =
    [entry.proposition, entry.expected, entry.expectation].find(
      (value) => typeof value === 'string' && value.trim().length > 0,
    ) ?? '';
  const outcomeText =
    typeof entry.outcome === 'boolean'
      ? outcomeWord(entry.outcome)
      : inlineText(showValue(entry.outcome));
  return `Reader expectation — holder: the reader; basis: ${inlineText(entry.basis)}; as of: ${weeklyTimeText(entry.asOf)}; recorded: ${weeklyTimeText(entry.recorded)}; expected: ${inlineText(expectedText)}; confidence: ${inlineText(showValue(entry.confidence))}; outcome: ${outcomeText}; matched: ${entry.matched ? 'yes' : 'no'}; scored: ${entry.scored ? 'yes' : 'no'}.`;
}

function expectationComparable(entry) {
  return (
    entry.compared !== false &&
    hasRealAttribution(entry.asOf) &&
    hasRealAttribution(entry.recorded) &&
    hasRealAttribution(entry.basis)
  );
}

function systemExpectationRenderable(entry) {
  return (
    hasRealAttribution(entry.asOf) &&
    hasRealAttribution(entry.recorded) &&
    hasRealAttribution(entry.basis)
  );
}

function systemExpectationStatus(entry) {
  if (!systemExpectationRenderable(entry)) return 'missing-attribution';
  if (entry.settled === false) return 'non-settled';
  if (
    entry.expected === null ||
    entry.expected === undefined ||
    (typeof entry.expected === 'string' && entry.expected.trim().length === 0)
  ) {
    return 'missing-expected';
  }
  if (entry.outcomeRecorded === false) return 'no-settled-outcome';
  return 'render';
}

function systemExpectationFallback(entry) {
  const status = systemExpectationStatus(entry);
  if (status === 'non-settled' || status === 'no-settled-outcome') {
    return 'Not compared — System expectation: no settled outcome was recorded.';
  }
  return status === 'missing-expected'
    ? 'Not compared — System expectation: no expected content was stated.'
    : 'Not compared — System expectation: no recorded outcome or complete attribution, so no match is stated.';
}

function yearlyCalibrationLines(section) {
  const lines = [inlineText(section.statement), ''];
  for (const entry of section.systemExpectations.entries) {
    lines.push(
      systemExpectationStatus(entry) === 'render'
        ? `- ${systemExpectationLine(entry)}`
        : `- ${systemExpectationFallback(entry)}`,
    );
  }
  for (const entry of section.readerClaims.entries) {
    lines.push(
      expectationComparable(entry)
        ? `- ${readerExpectationLine(entry)}`
        : `- Not compared — Reader expectation: no recorded outcome or complete attribution, so no match is stated.`,
    );
  }
  return lines;
}

function yearlySpineLines(section) {
  return [
    inlineText(section.statement),
    '',
    ...section.mechanisms.map((mechanism, index) => `${index + 1}. ${inlineText(weeklyText(mechanism))}`),
  ];
}

function yearlyLetterLines(section) {
  return [
    `To: ${inlineText(weeklyText(section.to))}. Written by: ${inlineText(weeklyText(section.writtenBy))}.`,
    '',
    `> ${blockText(section.text).split('\n').join('\n> ')}`,
    '',
    `Next year's focus: ${inlineText(section.nextYearFocus)}`,
  ];
}

const YEARLY_SECTION_ORDER = REQUIRED_SECTIONS.yearly;

function yearlySectionLines(heading, section, artifact) {
  switch (heading) {
    case 'Framework diff': {
      const lines = yearlyDiffLines(section);
      const version = artifact.frameworkVersion;
      if (version && version.record) {
        lines.push(
          '',
          `Recorded as ${inlineText(version.record.kind)} ${inlineText(weeklyText(version.record.id))} in state ${inlineText(version.record.state)}; version ${inlineText(weeklyText(version.version))} succeeds ${inlineText(weeklyText(version.previousVersion))}.`,
          `What changed, in the reader's words: ${inlineText(version.whatChanged)}`,
        );
      }
      return lines;
    }
    case 'Annual calibration review':
      return yearlyCalibrationLines(section);
    case 'Spine unchanged':
      return yearlySpineLines(section);
    case 'Letter to self':
      return yearlyLetterLines(section);
    default:
      return [];
  }
}

function yearlyDiffHtml(section, artifact) {
  const parts = [
    `<p>From ${escapeHtml(weeklyText(section.fromVersion))} to ${escapeHtml(weeklyText(section.toVersion))}.</p>`,
    `<ul><li>Added (${escapeHtml(showValue(safeField(section.counts, 'added')))}): ${escapeHtml(section.added.length === 0 ? 'none' : section.added.map((entry) => weeklyText(entry.id)).join('; '))}.</li><li>Removed (${escapeHtml(showValue(safeField(section.counts, 'removed')))}): ${escapeHtml(section.removed.length === 0 ? 'none' : section.removed.map((entry) => weeklyText(entry.id)).join('; '))}.</li><li>Changed (${escapeHtml(showValue(safeField(section.counts, 'changed')))}): ${escapeHtml(section.changed.length === 0 ? 'none' : section.changed.map((entry) => weeklyText(entry.id)).join('; '))}.</li><li>Unchanged (${escapeHtml(showValue(safeField(section.counts, 'unchanged')))}): ${escapeHtml(section.unchanged.length === 0 ? 'none' : section.unchanged.map((entry) => weeklyText(entry)).join('; '))}.</li></ul>`,
  ];
  if (section.changed.length > 0) {
    parts.push(
      htmlTable(
        ['Entry', 'Previous', 'Current'],
        section.changed.map((entry) => [
          weeklyText(entry.id),
          entry.before.connection,
          entry.after.connection,
        ]),
      ),
    );
  }
  const version = artifact.frameworkVersion;
  if (version && version.record) {
    parts.push(
      `<p>Recorded as ${escapeHtml(version.record.kind)} ${escapeHtml(weeklyText(version.record.id))} in state ${escapeHtml(version.record.state)}; version ${escapeHtml(weeklyText(version.version))} succeeds ${escapeHtml(weeklyText(version.previousVersion))}.</p>`,
      `<p><strong>What changed, in the reader's words:</strong> ${escapeHtml(version.whatChanged)}</p>`,
    );
  }
  return parts.join('\n');
}

function yearlyCalibrationHtml(section) {
  const notCompared = (label) =>
    `Not compared — ${label}: no recorded outcome or complete attribution, so no match is stated.`;
  const items = [
    ...section.systemExpectations.entries.map((entry) =>
      systemExpectationStatus(entry) === 'render'
        ? systemExpectationLine(entry)
        : systemExpectationFallback(entry),
    ),
    ...section.readerClaims.entries.map((entry) =>
      expectationComparable(entry)
        ? readerExpectationLine(entry)
        : notCompared('Reader expectation'),
    ),
  ];
  return `<p>${escapeHtml(section.statement)}</p><ul>${items
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('')}</ul>`;
}

function yearlySpineHtml(section) {
  return `<p>${escapeHtml(section.statement)}</p><ol>${section.mechanisms
    .map((mechanism) => `<li>${escapeHtml(weeklyText(mechanism))}</li>`)
    .join('')}</ol>`;
}

function yearlyLetterHtml(section) {
  return `<p>To: ${escapeHtml(weeklyText(section.to))}. Written by: ${escapeHtml(weeklyText(section.writtenBy))}.</p><blockquote>${escapeHtml(
    section.text,
  )}</blockquote><p><strong>Next year's focus:</strong> ${escapeHtml(section.nextYearFocus)}</p>`;
}

function yearlySectionHtml(heading, section, artifact) {
  switch (heading) {
    case 'Framework diff':
      return yearlyDiffHtml(section, artifact);
    case 'Annual calibration review':
      return yearlyCalibrationHtml(section);
    case 'Spine unchanged':
      return yearlySpineHtml(section);
    case 'Letter to self':
      return yearlyLetterHtml(section);
    default:
      return '';
  }
}

function renderYearlyArtifact(artifact) {
  const date = artifact.date;
  const timeZone = artifact.timeZone ?? DECLARED_TIME_ZONE;
  const sections = artifact.sections ?? {};
  const diff = sections['Framework diff'];
  const measures = [
    ...(diff?.added ?? []).map((entry) => entry.id),
    ...(diff?.changed ?? []).map((entry) => entry.id),
    ...(diff?.unchanged ?? []),
  ];
  const correctionDue =
    Array.isArray(artifact.corrections) && artifact.corrections.length > 0 ? date : 'none';

  const markdownLines = [
    `# Market Desk — Yearly — ${headerTimeMarkdown(date)}`,
    '',
    '- Cadence: yearly',
    `- Date: ${headerTimeMarkdown(date)}`,
    `- Time zone: ${headerLabelMarkdown(timeZone)}`,
    `- Generated: ${headerTimeMarkdown(artifact.generatedAt ?? '—')}`,
    `- Correction due: ${headerTimeMarkdown(correctionDue)}`,
    '',
    'Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.',
  ];
  for (const heading of YEARLY_SECTION_ORDER) {
    markdownLines.push(
      '',
      `## ${heading}`,
      '',
      ...yearlySectionLines(heading, sections[heading], artifact),
    );
  }
  markdownLines.push(...correctionsMarkdown(artifact.corrections));
  const markdown = `${markdownLines.join('\n')}\n`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Market Desk — Yearly — ${escapeHtml(headerTimeText(date))}</title>
<style>
${DOCUMENT_STYLE}
</style>
</head>
<body>
<header>
<h1>Market Desk — Yearly — ${escapeHtml(headerTimeText(date))}</h1>
<ul class="meta">
<li>Cadence: yearly</li>
<li>Date: ${escapeHtml(headerTimeText(date))}</li>
<li>Time zone: ${escapeHtml(headerLabelText(timeZone))}</li>
<li>Generated: ${escapeHtml(headerTimeText(artifact.generatedAt ?? '—'))}</li>
<li>Correction due: ${escapeHtml(headerTimeText(correctionDue))}</li>
</ul>
<p class="framing">Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.</p>
</header>
<main>
${YEARLY_SECTION_ORDER.map(
  (heading) =>
    `<section>\n<h2>${heading}</h2>\n${yearlySectionHtml(heading, sections[heading], artifact)}\n</section>`,
).join('\n')}
${correctionsHtml(artifact.corrections)}
</main>
</body>
</html>
`;

  return {
    markdown,
    html,
    measures,
    fileNames: {
      markdown: `${headerTimeText(date)}-yearly.md`,
      html: `${headerTimeText(date)}-yearly.html`,
    },
  };
}

const QUARTERLY_SECTION_ORDER = REQUIRED_SECTIONS.quarterly;

const QUARTERLY_EXCLUDED_LABELS = Object.freeze({
  drafts: 'draft claim',
  superseded: 'superseded claim',
  openOutcomes: 'open-outcome claim',
  voided: 'voided claim',
  disputed: 'disputed claim',
  unscored: 'unscored entry',
  active: 'active claim',
});

function quarterlyExcludedText(excluded) {
  const parts = [];
  for (const [key, count] of Object.entries(excluded ?? {})) {
    const numeric = safeFiniteNumber(count);
    if (numeric === null || !(numeric > 0)) continue;
    parts.push(
      `${safeString(count)} ${QUARTERLY_EXCLUDED_LABELS[key] ?? safeString(key)}${numeric === 1 ? '' : 's'}`,
    );
  }
  return parts.join('; ');
}

function quarterlyRateText(band) {
  if (band.hitRate === null || band.hitRate === undefined) return '—';
  const rate = safeFiniteNumber(band.hitRate);
  if (rate === null) return '—';
  return `${(rate * 100).toFixed(1)}%`;
}

function quarterlyScoreText(band) {
  if (band.brierScore === null || band.brierScore === undefined) return '—';
  const score = safeFiniteNumber(band.brierScore);
  if (score === null) return '—';
  return score.toFixed(3);
}

function quarterlyCountText(values) {
  return !Array.isArray(values) || values.length === 0 ? 'none' : values.map(safeString).join(', ');
}

function quarterlyCalibrationLines(section) {
  const lines = [
    'Proper scoring rule: Brier (the squared error of each forecast).',
    '',
    `Resolved claims scored: ${showValue(section.totalResolved)}.`,
    '',
    markdownTable(
      ['Band', 'Count', 'Hit rate', 'Proper score'],
      section.bands.map((band) => [
        labelCell(weeklyText(band.label)),
        labelCell(weeklyText(band.count)),
        labelCell(weeklyText(quarterlyRateText(band))),
        labelCell(weeklyText(quarterlyScoreText(band))),
      ]),
    ),
  ];
  const excluded = quarterlyExcludedText(section.excluded);
  if (excluded.length > 0) lines.push('', `Excluded from scoring: ${excluded}.`);
  return lines;
}

function quarterlyClaimsLines(entries) {
  const lines = [`Claims resolved in the quarter: ${entries.length}.`];
  if (entries.length === 0) return [...lines, '', '- No claim settled in the quarter.'];
  lines.push('');
  for (const entry of entries) {
    lines.push(
      `- ${inlineText(weeklyText(entry.claimId))} — ${inlineText(showValue(entry.proposition))} — outcome: ${outcomeWord(entry.outcome)} — lesson: ${inlineText(entry.lessonEmpty ? 'none recorded' : entry.lesson)}`,
    );
  }
  return lines;
}

function quarterlyAuditLines(entries) {
  const lines = [`Judgement audit entries: ${entries.length}.`];
  if (entries.length === 0) return [...lines, '', '- No claim was audited in the quarter.'];
  lines.push('');
  for (const entry of entries) {
    lines.push(
      `- ${inlineText(weeklyText(entry.claimId))} — channel named: ${entry.channelNamed ? 'yes' : 'no'}; falsifier consistent: ${entry.falsifierConsistent ? 'yes' : 'no'}; adequate: ${entry.adequate ? 'yes' : 'no'}; paid: ${entry.paid ? 'yes' : 'no'}.`,
    );
  }
  return lines;
}

function quarterlySpineLines(section) {
  return [
    `- Demonstrated concepts: ${quarterlyCountText(section.demonstrated)}.`,
    `- Re-checked this quarter: ${quarterlyCountText(section.rechecked)}.`,
    `- Open retries: ${quarterlyCountText(section.openRetries)}.`,
  ];
}

function quarterlySubscriptionLines(section) {
  const lines = [];
  if (section.entries.length === 0) {
    lines.push('- No subscription is held.');
  } else {
    for (const entry of section.entries) {
      lines.push(
        `- ${inlineText(weeklyText(entry.name))} — requirement: ${inlineText(entry.requirement || 'not recorded')} — monthly spend: ${inlineText(showValue(entry.monthlyUsd))} USD — keep: ${entry.keep ? 'yes' : 'no'}.`,
      );
    }
  }
  lines.push(
    '',
    `Total monthly spend: ${inlineText(showValue(section.totalMonthlyUsd))} USD.`,
    inlineText(section.ceilingStatement),
  );
  if (section.missingRequirement.length > 0) {
    lines.push(
      `Not kept for want of a named requirement: ${section.missingRequirement.map((name) => inlineText(weeklyText(name))).join('; ')}.`,
    );
  }
  return lines;
}

function quarterlyBiasLines(section) {
  if (section === undefined || typeof section.statement !== 'string') {
    return ['- The bias note was not recorded.'];
  }
  return [inlineText(section.statement)];
}

function quarterlyClaimRecordLines(section) {
  return [
    `- Recorded: ${inlineText(headerLabelText(section.recorded))}; accepted: ${inlineText(headerLabelText(section.accepted))}; self-selected: ${section.selfSelected ? 'yes' : 'no'}.`,
  ];
}

function quarterlyExpectationLabel(holder) {
  const value = safeString(holder ?? '');
  if (/system/i.test(value)) return 'System expectation';
  if (/reader/i.test(value)) return 'Reader expectation';
  if (/fact/i.test(value)) return 'Fact';
  return 'Informed expectation';
}

/** Whether an expectation carries real (non-placeholder) attribution. */
function hasRealAttribution(value) {
  const text = safeString(value ?? '').trim();
  return text.length > 0 && !/^(?:[—–-]+|none|n\/a|unknown|tbd|not recorded|not available|no view|nil)$/i.test(text);
}

function quarterlyExpectationLines(section) {
  const rawCompared =
    section.comparedCount ?? section.entries.filter((entry) => entry.compared).length;
  const comparedNumeric = safeFiniteNumber(rawCompared);
  const comparedCount = comparedNumeric === null ? 0 : comparedNumeric;
  const notComparedCount = Math.max(0, section.entries.length - comparedCount);
  const lines = [
    `Entries compared: ${safeString(rawCompared)}${notComparedCount > 0 ? ` (${safeString(notComparedCount)} not compared: no outcome recorded)` : ''}.`,
  ];
  if (section.entries.length === 0) return [...lines, '', '- None was recorded for the quarter.'];
  lines.push('');
  for (const entry of section.entries) {
    if (
      entry.compared === false ||
      !hasRealAttribution(entry.asOf) ||
      !hasRealAttribution(entry.recordedAt) ||
      !hasRealAttribution(entry.basis)
    ) {
      lines.push(
        `- Not compared — ${quarterlyExpectationLabel(entry.holder)}: no recorded outcome or complete attribution, so no match is stated.`,
      );
      continue;
    }
    lines.push(
      `- ${quarterlyExpectationLabel(entry.holder)} — holder: ${inlineText(weeklyText(entry.holder))}; basis: ${inlineText(showValue(entry.basis))}; as of: ${weeklyTimeText(entry.asOf)}; recorded: ${weeklyTimeText(entry.recordedAt)}; expected: ${inlineText(showValue(entry.expected))}; outcome: ${inlineText(showValue(entry.outcome))}; matched: ${entry.matched ? 'yes' : 'no'}; scored: ${entry.scored ? 'yes' : 'no'}.`,
    );
  }
  return lines;
}

function quarterlySectionLines(heading, section) {
  switch (heading) {
    case 'Per-band calibration':
      return quarterlyCalibrationLines(section);
    case 'Claims resolved in the quarter':
      return quarterlyClaimsLines(section ?? []);
    case 'Judgement audit':
      return quarterlyAuditLines(section ?? []);
    case 'Spine progress':
      return quarterlySpineLines(section);
    case 'Subscription review':
      return quarterlySubscriptionLines(section);
    case 'Bias note':
      return quarterlyBiasLines(section);
    case 'Claim record':
      return quarterlyClaimRecordLines(section);
    case 'Expectation comparison':
      return quarterlyExpectationLines(section);
    default:
      return [];
  }
}

function quarterlyCalibrationHtml(section) {
  const excluded = quarterlyExcludedText(section.excluded);
  return `<p>Proper scoring rule: Brier (the squared error of each forecast).</p><p>Resolved claims scored: ${escapeHtml(showValue(section.totalResolved))}.</p>${htmlTable(
    ['Band', 'Count', 'Hit rate', 'Proper score'],
    section.bands.map((band) => [
      weeklyText(band.label),
      weeklyText(band.count),
      weeklyText(quarterlyRateText(band)),
      weeklyText(quarterlyScoreText(band)),
    ]),
  )}${excluded.length > 0 ? `<p>Excluded from scoring: ${escapeHtml(excluded)}.</p>` : ''}`;
}

function quarterlyClaimsHtml(entries) {
  const intro = `<p>Claims resolved in the quarter: ${escapeHtml(String(entries.length))}.</p>`;
  if (entries.length === 0) return `${intro}<p>No claim settled in the quarter.</p>`;
  return `${intro}<ul>${entries
    .map(
      (entry) =>
        `<li>${escapeHtml(weeklyText(entry.claimId))} — ${escapeHtml(showValue(entry.proposition))} — outcome: ${escapeHtml(outcomeWord(entry.outcome))} — lesson: ${escapeHtml(entry.lessonEmpty ? 'none recorded' : entry.lesson)}</li>`,
    )
    .join('')}</ul>`;
}

function quarterlyAuditHtml(entries) {
  const intro = `<p>Judgement audit entries: ${escapeHtml(String(entries.length))}.</p>`;
  if (entries.length === 0) return `${intro}<p>No claim was audited in the quarter.</p>`;
  return `${intro}<ul>${entries
    .map(
      (entry) =>
        `<li>${escapeHtml(weeklyText(entry.claimId))} — channel named: ${entry.channelNamed ? 'yes' : 'no'}; falsifier consistent: ${entry.falsifierConsistent ? 'yes' : 'no'}; adequate: ${entry.adequate ? 'yes' : 'no'}; paid: ${entry.paid ? 'yes' : 'no'}.</li>`,
    )
    .join('')}</ul>`;
}

function quarterlySpineHtml(section) {
  return `<ul><li>Demonstrated concepts: ${escapeHtml(quarterlyCountText(section.demonstrated))}.</li><li>Re-checked this quarter: ${escapeHtml(quarterlyCountText(section.rechecked))}.</li><li>Open retries: ${escapeHtml(quarterlyCountText(section.openRetries))}.</li></ul>`;
}

function quarterlySubscriptionHtml(section) {
  const items =
    section.entries.length === 0
      ? '<li>No subscription is held.</li>'
      : section.entries
          .map(
            (entry) =>
              `<li>${escapeHtml(weeklyText(entry.name))} — requirement: ${escapeHtml(entry.requirement || 'not recorded')} — monthly spend: ${escapeHtml(showValue(entry.monthlyUsd))} USD — keep: ${entry.keep ? 'yes' : 'no'}.</li>`,
          )
          .join('');
  const missing =
    section.missingRequirement.length > 0
      ? `<p>Not kept for want of a named requirement: ${escapeHtml(section.missingRequirement.map((name) => weeklyText(name)).join('; '))}.</p>`
      : '';
  return `<ul>${items}</ul><p>Total monthly spend: ${escapeHtml(showValue(section.totalMonthlyUsd))} USD.</p><p>${escapeHtml(section.ceilingStatement)}</p>${missing}`;
}

function quarterlyBiasHtml(section) {
  if (section === undefined || typeof section.statement !== 'string') {
    return '<p>The bias note was not recorded.</p>';
  }
  return `<p>${escapeHtml(section.statement)}</p>`;
}

function quarterlyClaimRecordHtml(section) {
  return `<ul><li>Recorded: ${escapeHtml(headerLabelText(section.recorded))}; accepted: ${escapeHtml(headerLabelText(section.accepted))}; self-selected: ${section.selfSelected ? 'yes' : 'no'}.</li></ul>`;
}

function quarterlyExpectationHtml(section) {
  const rawCompared =
    section.comparedCount ?? section.entries.filter((entry) => entry.compared).length;
  const comparedNumeric = safeFiniteNumber(rawCompared);
  const comparedCount = comparedNumeric === null ? 0 : comparedNumeric;
  const notComparedCount = Math.max(0, section.entries.length - comparedCount);
  const intro = `<p>Entries compared: ${escapeHtml(safeString(rawCompared))}${notComparedCount > 0 ? ` (${escapeHtml(safeString(notComparedCount))} not compared: no outcome recorded)` : ''}.</p>`;
  if (section.entries.length === 0) {
    return `${intro}<p>None was recorded for the quarter.</p>`;
  }
  const items = section.entries
    .map((entry) => {
      if (
        entry.compared === false ||
        !hasRealAttribution(entry.asOf) ||
        !hasRealAttribution(entry.recordedAt) ||
        !hasRealAttribution(entry.basis)
      ) {
        return `<li>Not compared — ${escapeHtml(quarterlyExpectationLabel(entry.holder))}: no recorded outcome or complete attribution, so no match is stated.</li>`;
      }
      return `<li>${escapeHtml(quarterlyExpectationLabel(entry.holder))} — holder: ${escapeHtml(weeklyText(entry.holder))}; basis: ${escapeHtml(showValue(entry.basis))}; as of: ${escapeHtml(weeklyTimeText(entry.asOf))}; recorded: ${escapeHtml(weeklyTimeText(entry.recordedAt))}; expected: ${escapeHtml(showValue(entry.expected))}; outcome: ${escapeHtml(showValue(entry.outcome))}; matched: ${entry.matched ? 'yes' : 'no'}; scored: ${entry.scored ? 'yes' : 'no'}.</li>`;
    })
    .join('');
  return `${intro}<ul>${items}</ul>`;
}

function quarterlySectionHtml(heading, section) {
  switch (heading) {
    case 'Per-band calibration':
      return quarterlyCalibrationHtml(section);
    case 'Claims resolved in the quarter':
      return quarterlyClaimsHtml(section ?? []);
    case 'Judgement audit':
      return quarterlyAuditHtml(section ?? []);
    case 'Spine progress':
      return quarterlySpineHtml(section);
    case 'Subscription review':
      return quarterlySubscriptionHtml(section);
    case 'Bias note':
      return quarterlyBiasHtml(section);
    case 'Claim record':
      return quarterlyClaimRecordHtml(section);
    case 'Expectation comparison':
      return quarterlyExpectationHtml(section);
    default:
      return '';
  }
}

function renderQuarterlyArtifact(artifact) {
  const date = artifact.date;
  const timeZone = artifact.timeZone ?? DECLARED_TIME_ZONE;
  const sections = artifact.sections ?? {};
  // The quarterly artifact carries no market series of its own; the fixed
  // calibration bands are section content, not a run-over-run measure list.
  const measures = [];
  const correctionDue =
    Array.isArray(artifact.corrections) && artifact.corrections.length > 0 ? date : 'none';

  const markdownLines = [
    `# Market Desk — Quarterly — ${headerTimeMarkdown(date)}`,
    '',
    '- Cadence: quarterly',
    `- Date: ${headerTimeMarkdown(date)}`,
    `- Time zone: ${headerLabelMarkdown(timeZone)}`,
    `- Generated: ${headerTimeMarkdown(artifact.generatedAt ?? '—')}`,
    `- Correction due: ${headerTimeMarkdown(correctionDue)}`,
    '',
    'Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.',
  ];
  for (const heading of QUARTERLY_SECTION_ORDER) {
    markdownLines.push(
      '',
      `## ${heading}`,
      '',
      ...quarterlySectionLines(heading, sections[heading]),
    );
  }
  markdownLines.push(...correctionsMarkdown(artifact.corrections));
  const markdown = `${markdownLines.join('\n')}\n`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Market Desk — Quarterly — ${escapeHtml(headerTimeText(date))}</title>
<style>
${DOCUMENT_STYLE}
</style>
</head>
<body>
<header>
<h1>Market Desk — Quarterly — ${escapeHtml(headerTimeText(date))}</h1>
<ul class="meta">
<li>Cadence: quarterly</li>
<li>Date: ${escapeHtml(headerTimeText(date))}</li>
<li>Time zone: ${escapeHtml(headerLabelText(timeZone))}</li>
<li>Generated: ${escapeHtml(headerTimeText(artifact.generatedAt ?? '—'))}</li>
<li>Correction due: ${escapeHtml(headerTimeText(correctionDue))}</li>
</ul>
<p class="framing">Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.</p>
</header>
<main>
${QUARTERLY_SECTION_ORDER.map(
  (heading) =>
    `<section>\n<h2>${escapeHtml(heading)}</h2>\n${quarterlySectionHtml(heading, sections[heading])}\n</section>`,
).join('\n')}
${correctionsHtml(artifact.corrections)}
</main>
</body>
</html>
`;

  return {
    markdown,
    html,
    measures,
    fileNames: {
      markdown: `${headerTimeText(date)}-quarterly.md`,
      html: `${headerTimeText(date)}-quarterly.html`,
    },
  };
}

/**
 * Render one dated daily artifact as a self-contained Markdown/HTML pair.
 * The daily required sections appear in their fixed order; Corrections is
 * added only when a correction is due; the same measures keep the same order
 * across runs (FR-11, FR-28, FR-38).
 */
export function renderArtifact(artifact = {}) {
  if (artifact.cadence === 'weekly') return renderWeeklyArtifact(artifact);
  if (artifact.cadence === 'yearly') return renderYearlyArtifact(artifact);
  if (artifact.cadence === 'monthly') return renderMonthlyArtifact(artifact);
  if (artifact.cadence === 'quarterly') return renderQuarterlyArtifact(artifact);
  if (artifact.cadence !== 'daily') {
    throw new TypeError(
      `only the daily, weekly, monthly, yearly and quarterly artifacts are rendered, saw ${boundedValue(artifact.cadence)}`,
    );
  }
  const date = artifact.date;
  const timeZone = artifact.timeZone ?? DECLARED_TIME_ZONE;
  // The daily tape is fixed: the twenty 9.8 instruments in order, up to five
  // selected items, and a carry queue capped at five (FR-4, FR-11, FR-38).
  const tapeRows = Array.isArray(artifact.marketSummary) ? artifact.marketSummary : [];
  const instrumentNames = tapeRows.map((row) => row?.instrument);
  if (
    instrumentNames.length !== TAPE_INSTRUMENTS.length ||
    instrumentNames.some((name, index) => name !== TAPE_INSTRUMENTS[index])
  ) {
    throw new TypeError(
      'daily market summary must list the twenty tape instruments in 9.8 order, without duplicates',
    );
  }
  const selectedItems = Array.isArray(artifact.items) ? artifact.items : [];
  if (selectedItems.length > 5) {
    throw new TypeError(`daily selected items are capped at five, saw ${selectedItems.length}`);
  }
  const carryCount = artifact.carry?.count ?? 0;
  if (!Number.isInteger(carryCount) || carryCount < 0 || carryCount > 5) {
    throw new TypeError(`daily carry queue is capped at five, saw ${boundedValue(carryCount)}`);
  }
  if (Array.isArray(artifact.carry?.items) && artifact.carry.items.length > 5) {
    throw new TypeError(`daily carry queue is capped at five, saw ${artifact.carry.items.length} items`);
  }
  const deferredRaw = artifact.carry?.deferred ?? 0;
  if (!Number.isInteger(deferredRaw) || deferredRaw < 0) {
    throw new TypeError(`daily carry deferred count must be a non-negative integer, saw ${boundedValue(artifact.carry?.deferred)}`);
  }
  const carryDeferred = deferredRaw;
  // The optional incoming carry queue summary (K2): non-negative integers
  // with selected <= merged, rendered as one additional Market summary line.
  let incomingCarry = null;
  let incomingRaw;
  try {
    const carryValue = artifact.carry;
    incomingRaw =
      carryValue === undefined || carryValue === null ? undefined : carryValue.incoming;
  } catch {
    throw new TypeError('daily incoming carry queue could not be read');
  }
  if (incomingRaw !== undefined && incomingRaw !== null) {
    if (typeof incomingRaw !== 'object' || Array.isArray(incomingRaw)) {
      throw new TypeError(
        'daily incoming carry queue must carry merged and selected counts',
      );
    }
    let merged;
    let selected;
    try {
      merged = incomingRaw.merged;
      selected = incomingRaw.selected;
    } catch {
      throw new TypeError('daily incoming carry queue could not be read');
    }
    if (!Number.isInteger(merged) || merged < 0) {
      throw new TypeError(
        `daily incoming carry merged count must be a non-negative integer, saw ${boundedValue(merged)}`,
      );
    }
    if (!Number.isInteger(selected) || selected < 0) {
      throw new TypeError(
        `daily incoming carry selected count must be a non-negative integer, saw ${boundedValue(selected)}`,
      );
    }
    if (selected > merged) {
      throw new TypeError(
        `daily incoming carry selected count cannot exceed merged count, saw ${boundedValue(selected)} > ${boundedValue(merged)}`,
      );
    }
    incomingCarry = { merged, selected };
  }
  // A capped catch-up period states its uncovered gap inside Market summary
  // (F4). Accept coverageGap, uncovered, or a coverageNote object.
  const coverageGap =
    artifact.coverageGap ??
    artifact.uncovered ??
    (artifact.coverageNote && artifact.coverageNote.capped ? artifact.coverageNote.uncovered : null) ??
    null;
  if (coverageGap !== null && coverageGap !== undefined) {
    if (
      typeof coverageGap !== 'object' ||
      typeof coverageGap.start !== 'string' ||
      typeof coverageGap.end !== 'string' ||
      coverageGap.start.length === 0 ||
      coverageGap.end.length === 0
    ) {
      throw new TypeError('daily coverage gap must carry start and end instants');
    }
  }
  // The sentence always states Asia/Shanghai instants: a Z or offset caller
  // timestamp is converted to the declared +08:00 zone (NEW-3).
  let coverage = null;
  if (coverageGap !== null && coverageGap !== undefined) {
    let start;
    let end;
    try {
      start = toDeclaredZone(coverageGap.start);
      end = toDeclaredZone(coverageGap.end);
    } catch {
      throw new TypeError('daily coverage gap must carry valid start and end instants');
    }
    if (Date.parse(start) > Date.parse(end)) {
      throw new TypeError('daily coverage gap start must not follow its end');
    }
    coverage = { start, end };
  }
  const tapeDisplay = tapeRows.map((row, index) => buildDailyTapeRow(row, index));
  const measures = instrumentNames;

  // The optional run-supplied retry filter note: a non-empty string, escaped
  // and bounded at 240 characters when rendered as a line in the daily retries
  // section (H2). Absent or null keeps the rendered artifact unchanged.
  let retryNoteRaw;
  try {
    retryNoteRaw = artifact.retryNote;
  } catch {
    throw new TypeError('daily retry note could not be read');
  }
  let retryNote = null;
  if (retryNoteRaw !== undefined && retryNoteRaw !== null) {
    if (typeof retryNoteRaw !== 'string' || retryNoteRaw.trim().length === 0) {
      throw new TypeError(
        `daily retry note must be a non-empty string, saw ${boundedValue(retryNoteRaw)}`,
      );
    }
    retryNote = boundedNote(retryNoteRaw);
  }

  const markdownLines = [
    `# Market Desk — Daily — ${headerTimeMarkdown(date)}`,
    '',
    '- Cadence: daily',
    `- Date: ${headerTimeMarkdown(date)}`,
    `- Time zone: ${headerLabelMarkdown(timeZone)}`,
    `- Generated: ${headerTimeMarkdown(artifact.generatedAt ?? '—')}`,
    `- Correction due: ${Array.isArray(artifact.corrections) && artifact.corrections.length > 0 ? headerTimeMarkdown(date) : 'none'}`,
    '',
    'Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.',
    '',
    '## Market summary',
    '',
    `Cleared the bar: ${inlineText(artifact.clearedBarCount)}.`,
  ];
  if (coverage !== null) {
    markdownLines.push(
      '',
      `Coverage gap: the covered period is capped; ${labelText(coverage.start)} to ${labelText(coverage.end)} was not covered (Asia/Shanghai).`,
    );
  }
  markdownLines.push(
    '',
    markdownTable(
      [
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
      ],
      tapeDisplay.map((entry) => [
        trusted(entry.cells[0]),
        trusted(entry.cells[1]),
        labelCell(entry.cells[2]),
        labelCell(entry.cells[3]),
        labelCell(entry.cells[4]),
        labelCell(entry.cells[5]),
        labelCell(entry.cells[6]),
        labelCell(entry.cells[7]),
        labelCell(entry.cells[8]),
        labelCell(entry.cells[9]),
      ]),
    ),
    '',
  );
  const conflictLines = conflictMarkdownLines(tapeDisplay);
  if (conflictLines.length > 0) markdownLines.push(...conflictLines, '');
  const carryItems = Array.isArray(artifact.carry?.items) ? artifact.carry.items : [];
  markdownLines.push(
    'This artifact is not trimmed to meet a reading-time target; a heavy day may run longer.',
    '',
    `Carry queue: ${inlineText(carryCount)} item(s) carried from this run (cap five); ${
      carryDeferred === 0
        ? 'nothing was deferred.'
        : `${inlineText(carryDeferred)} item(s) were deferred to a later run.`
    }`,
  );
  if (carryItems.length > 0) {
    markdownLines.push(...carryItems.map((id) => `- ${inlineText(weeklyText(id))}`));
  }
  if (incomingCarry !== null) {
    markdownLines.push(
      '',
      `Incoming carry queue: ${inlineText(incomingCarry.merged)} item(s) merged into the ranking; ${inlineText(incomingCarry.selected)} selected in this run.`,
    );
  }
  if (artifact.expectationNote) {
    markdownLines.push('', inlineText(artifact.expectationNote));
  }
  markdownLines.push('', '## Selected items', '');
  markdownLines.push(
    artifact.items.length === 0
      ? 'No item cleared the bar in this period.'
      : 'Each item asks for a written explanation; the system explanation is withheld until attempted.',
  );
  artifact.items.forEach((item, index) => {
    markdownLines.push('', itemMarkdown(item, index));
  });
  markdownLines.push('', '## Due retries and rehearsal prompts', '');
  markdownLines.push(...listOrNone([...(artifact.retries ?? []), ...(artifact.rehearsals ?? [])]));
  if (retryNote !== null) {
    markdownLines.push('', `Retry filter: ${labelText(retryNote)}`);
  }
  markdownLines.push('', '## Claims settled since the previous run', '');
  markdownLines.push(...listOrNone(artifact.claimsSettled, claimText, '- none settled'));
  markdownLines.push('', '## Claim invitation', '', inlineText(artifact.claimInvitation ?? '—'));
  markdownLines.push(...correctionsMarkdown(artifact.corrections));

  const markdown = `${markdownLines.join('\n')}\n`;

  const summaryRows = tapeDisplay.map((entry) => dailyTapeRowHtml(entry)).join('');
  const conflictsHtml = conflictHtml(tapeDisplay);

  const carryHtml = `<p><strong>Carry queue:</strong> ${escapeHtml(carryCount)} item(s) carried from this run (cap five); ${
    carryDeferred === 0
      ? 'nothing was deferred.'
      : `${escapeHtml(carryDeferred)} item(s) were deferred to a later run.`
  }</p>${
    carryItems.length > 0
      ? `<ul>${carryItems.map((id) => `<li>${escapeHtml(weeklyText(id))}</li>`).join('')}</ul>`
      : ''
  }`;
  const coverageHtml = coverage
    ? `<p>Coverage gap: the covered period is capped; ${escapeHtml(coverage.start)} to ${escapeHtml(
        coverage.end,
      )} was not covered (Asia/Shanghai).</p>`
    : '';
  const incomingCarryHtml =
    incomingCarry === null
      ? ''
      : `<p>Incoming carry queue: ${escapeHtml(incomingCarry.merged)} item(s) merged into the ranking; ${escapeHtml(incomingCarry.selected)} selected in this run.</p>`;
  const expectationHtml = artifact.expectationNote
    ? `<p>${escapeHtml(artifact.expectationNote)}</p>`
    : '';
  const retryNoteHtml = retryNote === null ? '' : `\n<p>Retry filter: ${escapeHtml(retryNote)}</p>`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Market Desk — Daily — ${escapeHtml(headerTimeText(date))}</title>
<style>
:root { color-scheme: dark; --bg: #0f1216; --panel: #161b22; --panel2: #1c232c; --fg: #e6edf3; --dim: #9aa7b4; --line: #28313c; --acc: #4da3ff; --ok: #3fb950; --warn: #d29922; }
* { box-sizing: border-box; }
html { background: var(--bg); }
body { max-width: 1100px; margin: 0 auto; padding: 2rem 1.25rem 3rem; background: var(--bg); color: var(--fg); font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.55; }
h1, h2, h3 { font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.25; color: var(--fg); }
h1 { font-size: 1.6rem; margin: 0 0 0.5rem; }
h2 { font-size: 1.2rem; margin: 1.75rem 0 0.75rem; padding-bottom: 0.35rem; border-bottom: 1px solid var(--line); }
h3 { font-size: 1.05rem; margin: 1.5rem 0 0.5rem; }
a { color: var(--acc); text-decoration: none; }
a:hover { text-decoration: underline; }
header { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 1rem 1.25rem; margin-bottom: 1.5rem; }
header h1 { margin-top: 0; }
header ul { margin: 0; padding-left: 1.1rem; color: var(--dim); font-size: 0.95rem; }
header p { margin: 0.5rem 0 0; color: var(--dim); font-size: 0.95rem; }
section { background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 0.25rem 1.25rem 1rem; margin-bottom: 1.25rem; }
section > h2:first-child { margin-top: 0.5rem; }
table { border-collapse: collapse; width: 100%; margin: 1rem 0; font-size: 0.95rem; }
th, td { border: 1px solid var(--line); padding: 0.4rem 0.6rem; text-align: left; vertical-align: top; }
th { background: var(--panel2); color: var(--fg); font-weight: 600; }
tbody tr:nth-child(even) { background: var(--panel2); }
.tape-legend { color: var(--dim); font-size: 0.82rem; margin: 0.5rem 0 0; }
.tape-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; margin: 1rem 0; }
table.tape { table-layout: fixed; width: 100%; min-width: 1460px; margin: 0; font-size: 0.82rem; }
table.tape th, table.tape td { padding: 0.35rem 0.5rem; }
table.tape th { white-space: normal; }
table.tape .c-instrument { width: 140px; }
table.tape .c-status { width: 110px; }
table.tape .c-value { width: 100px; }
table.tape .c-change { width: 100px; }
table.tape .c-prior { width: 185px; }
table.tape .c-ratio { width: 165px; }
table.tape .c-bar { width: 250px; }
table.tape .c-source { width: 110px; }
table.tape .c-time { width: 150px; }
table.tape .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
table.tape .time { font-variant-numeric: tabular-nums; white-space: normal; overflow-wrap: anywhere; }
table.tape .instrument { white-space: normal; overflow-wrap: anywhere; }
table.tape .source { white-space: normal; overflow-wrap: anywhere; }
.cell-value { display: block; font-variant-numeric: tabular-nums; white-space: nowrap; }
.cell-prov { display: block; color: var(--dim); font-size: 0.78rem; line-height: 1.35; overflow-wrap: anywhere; }
ul { padding-left: 1.3rem; }
li { margin: 0.25rem 0; }
.status-ok { color: var(--ok); }
.status-warn { color: var(--warn); }
.status-dim { color: var(--dim); }
</style>
</head>
<body>
<header>
<h1>Market Desk — Daily — ${escapeHtml(headerTimeText(date))}</h1>
<ul class="meta">
<li>Cadence: daily</li>
<li>Date: ${escapeHtml(headerTimeText(date))}</li>
<li>Time zone: ${escapeHtml(headerLabelText(timeZone))}</li>
<li>Generated: ${escapeHtml(headerTimeText(artifact.generatedAt ?? '—'))}</li>
<li>Correction due: ${Array.isArray(artifact.corrections) && artifact.corrections.length > 0 ? escapeHtml(headerTimeText(date)) : 'none'}</li>
</ul>
<p class="framing">Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.</p>
</header>
<main>
<section>
<h2>Market summary</h2>
<p>Cleared the bar: ${escapeHtml(artifact.clearedBarCount)}.</p>
${coverageHtml}
<p>This artifact is not trimmed to meet a reading-time target; a heavy day may run longer.</p>
<p class="tape-legend">${escapeHtml(DAILY_TAPE_LEGEND)}</p>
<div class="tape-wrap">
<table class="tape">
<colgroup><col class="c-instrument"><col class="c-status"><col class="c-value"><col class="c-change"><col class="c-prior"><col class="c-ratio"><col class="c-bar"><col class="c-source"><col class="c-time"><col class="c-time"></colgroup>
<thead><tr><th>Instrument</th><th>Status</th><th>Value</th><th>Change</th><th>Prior close</th><th>Ratio / moved</th><th>Normal-range bar</th><th>Source</th><th>Published</th><th>As of</th></tr></thead>
<tbody>${summaryRows}</tbody>
</table>
</div>
${conflictsHtml}${carryHtml}${incomingCarryHtml}${expectationHtml}
</section>
<section>
<h2>Selected items</h2>
<p>${
    artifact.items.length === 0
      ? 'No item cleared the bar in this period.'
      : 'Each item asks for a written explanation; the system explanation is withheld until attempted.'
  }</p>
${artifact.items.map((item, index) => itemHtml(item, index)).join('\n')}
</section>
<section>
<h2>Due retries and rehearsal prompts</h2>
<ul>${(() => {
    const due = [...(artifact.retries ?? []), ...(artifact.rehearsals ?? [])];
    return due.length === 0
      ? '<li>none due</li>'
      : due.map((entry) => `<li>${escapeHtml(entry)}</li>`).join('');
  })()}</ul>${retryNoteHtml}
</section>
<section>
<h2>Claims settled since the previous run</h2>
<ul>${(() => {
    const settled = artifact.claimsSettled ?? [];
    return settled.length === 0
      ? '<li>none settled</li>'
      : settled.map((entry) => `<li>${escapeHtml(claimText(entry))}</li>`).join('');
  })()}</ul>
</section>
<section>
<h2>Claim invitation</h2>
<p>${escapeHtml(artifact.claimInvitation ?? '—')}</p>
</section>
${correctionsHtml(artifact.corrections)}
</main>
</body>
</html>
`;

  return {
    markdown,
    html,
    measures,
    fileNames: {
      markdown: `${headerTimeText(date)}-daily.md`,
      html: `${headerTimeText(date)}-daily.html`,
    },
  };
}

function archiveEntryAnchor(entry, defaultOpen) {
  const id = `artifact-${safeString(entry.date)}-${safeString(entry.cadence)}`;
  const defaultAttr = defaultOpen ? ' data-default-open="true"' : '';
  const htmlHref = safeHref(entry.htmlPath);
  const mdHref = safeHref(entry.markdownPath);
  const title = escapeHtml(entry.title);
  const htmlLink = htmlHref === null
    ? `<span id="${escapeHtml(id)}"${defaultAttr}>${title}</span>`
    : `<a id="${escapeHtml(id)}" href="${escapeHtml(htmlHref)}"${defaultAttr}>${title}</a>`;
  const mdLink = mdHref === null
    ? 'Markdown'
    : `<a href="${escapeHtml(mdHref)}">Markdown</a>`;
  return `<li>${htmlLink} — ${mdLink}</li>`;
}

/**
 * The date-addressable archive: every entry carries
 * `id="artifact-<date>-<cadence>"`, and the archive opens on the most recent
 * daily entry (FR-28).
 */
export function renderArchive({ entries } = {}) {
  const list = Array.isArray(entries) ? [...entries] : [];
  const sorted = list.sort((a, b) => safeString(a.date).localeCompare(safeString(b.date)));
  const dailyEntries = sorted.filter((entry) => entry.cadence === 'daily');
  const openEntry =
    dailyEntries.length === 0
      ? null
      : dailyEntries.reduce((latest, entry) =>
          safeString(entry.date) > safeString(latest.date) ? entry : latest,
        );

  const markdownLines = ['# Market Desk — Archive', '', 'Entries by date:', ''];
  for (const entry of [...sorted].reverse()) {
    const opened = openEntry !== null && entry === openEntry ? ' (opens by default)' : '';
    markdownLines.push(
      `- ${inlineText(entry.date)} — ${inlineText(entry.title)} — ${markdownLink(
        'Markdown',
        entry.markdownPath,
      )} — ${markdownLink('HTML', entry.htmlPath)}${opened}`,
    );
  }
  if (openEntry !== null) {
    markdownLines.push('', `The archive opens on the most recent daily, ${inlineText(openEntry.date)}.`);
  }
  const markdown = `${markdownLines.join('\n')}\n`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Market Desk — Archive</title>
<style>
:root { color-scheme: dark; --bg: #0f1216; --panel: #161b22; --panel2: #1c232c; --fg: #e6edf3; --dim: #9aa7b4; --line: #28313c; --acc: #4da3ff; --ok: #3fb950; --warn: #d29922; }
* { box-sizing: border-box; }
html { background: var(--bg); }
body { max-width: 1100px; margin: 0 auto; padding: 2rem 1.25rem 3rem; background: var(--bg); color: var(--fg); font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.55; }
h1, h2, h3 { font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.25; color: var(--fg); }
h1 { font-size: 1.6rem; margin: 0 0 1rem; padding-bottom: 0.5rem; border-bottom: 1px solid var(--line); }
p { color: var(--dim); }
a { color: var(--acc); text-decoration: none; }
a:hover { text-decoration: underline; }
ul { padding-left: 1.3rem; }
li { margin: 0.25rem 0; }
</style>
</head>
<body>
<h1>Market Desk — Archive</h1>
${
  openEntry !== null
    ? (() => {
        const href = safeHref(openEntry.htmlPath);
        const label = `Open the most recent daily (${escapeHtml(openEntry.date)})`;
        return href === null
          ? `<p>${label}</p>`
          : `<p><a data-default-open="true" href="${escapeHtml(href)}">${label}</a></p>`;
      })()
    : ''
}
<ul>
${[...sorted].reverse().map((entry) => archiveEntryAnchor(entry, entry === openEntry)).join('\n')}
</ul>
</body>
</html>
`;

  return { html, markdown, openEntry };
}
