/**
 * Shared daily-tape fixture (A-15, D7): the twenty 9.8 tape instruments in
 * their fixed order, each with a valid status/source/published/as-of row plus
 * the reference context every open/closed row requires (prior close with its
 * own source and as-of, normal-range bar with its source and as-of, and the
 * named series), so daily artifacts satisfy the renderer's and the Markdown
 * gate's structural rules.
 *
 * Test-only helper: it is not a durable test and is never run by the suite.
 * A fixture keeps the specific row it exercises and takes the rest from here.
 */
import { tapeRow } from '../../scripts/lib/market.mjs';
import { CONTRACT_INSTRUMENTS, TAPE_INSTRUMENTS } from '../../scripts/lib/parameters.mjs';
import {
  formatChange,
  formatNativeValue,
  movedForChange,
  nativeChange,
  ratioForChange,
} from '../../scripts/lib/tape-format.mjs';

export const TAPE_FIXTURE_SOURCE = 'Example Market Data';
export const TAPE_FIXTURE_PUBLISHED = '2026-12-09T15:00:00+08:00';
export const TAPE_FIXTURE_AS_OF = '2026-12-09T15:00:00+08:00';
export const TAPE_FIXTURE_SERIES = 'Example Market Data tape series';
export const TAPE_FIXTURE_PRIOR_PUBLISHED = '2026-12-08T14:00:00+08:00';
export const TAPE_FIXTURE_PRIOR_AS_OF = '2026-12-08T15:00:00+08:00';
export const TAPE_FIXTURE_NORMAL_RANGE_PUBLISHED = '2026-12-09T14:00:00+08:00';
export const TAPE_FIXTURE_CONTRACT = 'Example Contract';

export const TAPE_PRIOR_CLOSE = Object.freeze({
  value: 99,
  source: TAPE_FIXTURE_SOURCE,
  publicationTime: TAPE_FIXTURE_PRIOR_PUBLISHED,
  asOf: TAPE_FIXTURE_PRIOR_AS_OF,
  series: TAPE_FIXTURE_SERIES,
});

export const TAPE_ROW_DEFAULTS = Object.freeze({
  status: 'open',
  value: 100,
  source: TAPE_FIXTURE_SOURCE,
  publicationTime: TAPE_FIXTURE_PUBLISHED,
  asOf: TAPE_FIXTURE_AS_OF,
  series: TAPE_FIXTURE_SERIES,
  priorClose: TAPE_PRIOR_CLOSE,
  normalRange: 2,
  normalRangeSource: TAPE_FIXTURE_SOURCE,
  normalRangeAsOf: TAPE_FIXTURE_AS_OF,
  normalRangePublicationTime: TAPE_FIXTURE_NORMAL_RANGE_PUBLISHED,
});

/** Add a default specific contract to an available commodity fixture row. */
function withCommodityContract(instrument, params) {
  if (!CONTRACT_INSTRUMENTS.includes(instrument) || params.status === 'unavailable') {
    return params;
  }
  if (params.seriesRollAdjusted === true) return params;
  const next = { ...params };
  if (next.contract === undefined) next.contract = TAPE_FIXTURE_CONTRACT;
  if (next.priorClose !== null && typeof next.priorClose === 'object') {
    if (next.priorClose.contract === undefined) {
      next.priorClose = { ...next.priorClose, contract: next.contract };
    }
  }
  return next;
}

/** The canonical rendered series disclosure for one fixture row. */
function disclosedSeries(row) {
  if (row.seriesRollAdjusted === true) {
    return `${row.series} (roll-adjusted; roll dates: ${(row.rollDates ?? []).join(', ')})`;
  }
  if (row.contract !== undefined) return `${row.series} (contract: ${row.contract})`;
  return row.series;
}

/** The twenty tape instruments in 9.8 order as `tapeRow` objects. */
export function tapeSummaryRows(overrides = {}) {
  return TAPE_INSTRUMENTS.map((instrument) => {
    const params = { instrument, ...TAPE_ROW_DEFAULTS, ...(overrides[instrument] ?? {}) };
    // `tapeRow` builds a closed row from `lastClose` and an unavailable row
    // with no figure or attribution; drop the fields those forms reject.
    if (params.status === 'closed') delete params.value;
    if (params.status === 'unavailable') {
      delete params.value;
      delete params.source;
      delete params.publicationTime;
      delete params.asOf;
      delete params.series;
      delete params.priorClose;
      delete params.normalRange;
      delete params.normalRangeSource;
      delete params.normalRangeAsOf;
      delete params.normalRangePublicationTime;
      return tapeRow(params);
    }
    return tapeRow(withCommodityContract(instrument, params));
  });
}

/** The daily tape table header (D7 reference-context columns). */
export const TAPE_MARKDOWN_HEADER =
  '| Instrument | Status | Value | Change (derived) | Prior close (source, as of) | Normal-range ratio / moved (derived) | Normal-range bar (series, source, as of) | Source | Published (Asia/Shanghai) | As of (Asia/Shanghai) |';

/**
 * The twenty tape instruments in 9.8 order as Markdown data rows for the
 * market-summary table (D7 columns). `publishedDisplay`/`asOfDisplay` override
 * the display-form cells; `value`/`source` of `'—'` produce an unavailable row.
 */
export function tapeMarkdownRows({ overrides = {}, date = '2026-12-09' } = {}) {
  return TAPE_INSTRUMENTS.map((instrument) => {
    const row = { ...TAPE_ROW_DEFAULTS, ...(overrides[instrument] ?? {}) };
    const status = row.status ?? 'open';
    if (status === 'unavailable') {
      return `| ${instrument} | unavailable | — | — | — | — | — | — | — | — |`;
    }
    const identified = withCommodityContract(instrument, row);
    const value =
      identified.value === undefined || identified.value === null
        ? '—'
        : formatNativeValue(instrument, identified.value);
    const source = identified.source ?? '—';
    const published = identified.publishedDisplay ?? `${date} 15:00`;
    const asOf = identified.asOfDisplay ?? `${date} 15:00`;
    const prior = identified.priorClose;
    const change =
      Number.isFinite(identified.value) && Number.isFinite(prior?.value)
        ? nativeChange(instrument, identified.value, prior.value)
        : null;
    const ratio =
      change !== null && Number.isFinite(identified.normalRange)
        ? ratioForChange(change, identified.normalRange)
        : null;
    const moved =
      change !== null && Number.isFinite(identified.normalRange)
        ? movedForChange(change, identified.normalRange)
        : false;
    const priorCell = prior
      ? `${formatNativeValue(instrument, prior.value)} — ${prior.source}, published ${prior.publicationTime}, as of ${prior.asOf}`
      : '—';
    const ratioCell = ratio === null ? `— — ${moved ? 'moved' : 'not moved'}` : `${ratio} — ${moved ? 'moved' : 'not moved'}`;
    const barCell = Number.isFinite(identified.normalRange)
      ? `${identified.normalRange} — ${disclosedSeries(identified)} — ${identified.normalRangeSource}, published ${identified.normalRangePublicationTime}, as of ${identified.normalRangeAsOf}`
      : '—';
    return `| ${instrument} | ${status} | ${value} | ${change === null ? '—' : formatChange(instrument, change)} | ${priorCell} | ${ratioCell} | ${barCell} | ${source} | ${published} | ${asOf} |`;
  });
}
