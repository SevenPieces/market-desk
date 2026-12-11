/**
 * Shared daily-tape fixture (A-15): the twenty 9.8 tape instruments in their
 * fixed order, each with a valid status/source/published/as-of row, so daily
 * artifacts satisfy the renderer's and the Markdown gate's structural rule.
 *
 * Test-only helper: it is not a durable test and is never run by the suite.
 * A fixture keeps the specific row it exercises and takes the rest from here.
 */
import { tapeRow } from '../../scripts/lib/market.mjs';
import { TAPE_INSTRUMENTS } from '../../scripts/lib/parameters.mjs';

export const TAPE_FIXTURE_SOURCE = 'Example Market Data';
export const TAPE_FIXTURE_PUBLISHED = '2026-12-09T15:00:00+08:00';
export const TAPE_FIXTURE_AS_OF = '2026-12-09T15:00:00+08:00';

export const TAPE_ROW_DEFAULTS = Object.freeze({
  status: 'open',
  value: 100,
  source: TAPE_FIXTURE_SOURCE,
  publicationTime: TAPE_FIXTURE_PUBLISHED,
  asOf: TAPE_FIXTURE_AS_OF,
});

/** The twenty tape instruments in 9.8 order as `tapeRow` objects. */
export function tapeSummaryRows(overrides = {}) {
  return TAPE_INSTRUMENTS.map((instrument) => {
    const params = { instrument, ...TAPE_ROW_DEFAULTS, ...(overrides[instrument] ?? {}) };
    // `tapeRow` builds a closed row from `lastClose` and an unavailable row
    // with no value/source/attribution; drop the defaults those forms reject.
    if (params.status === 'closed') delete params.value;
    if (params.status === 'unavailable') {
      delete params.value;
      delete params.source;
      delete params.publicationTime;
      delete params.asOf;
    }
    return tapeRow(params);
  });
}

/**
 * The twenty tape instruments in 9.8 order as Markdown data rows for the
 * market-summary table. `publishedDisplay`/`asOfDisplay` override the
 * display-form cells; `value`/`source` of `'—'` produce an unavailable row.
 */
export function tapeMarkdownRows({ overrides = {}, date = '2026-12-09' } = {}) {
  return TAPE_INSTRUMENTS.map((instrument) => {
    const row = { ...TAPE_ROW_DEFAULTS, ...(overrides[instrument] ?? {}) };
    const status = row.status ?? 'open';
    const value = row.value === undefined || row.value === null ? '—' : String(row.value);
    const source = row.source ?? '—';
    const published = row.publishedDisplay ?? `${date} 15:00`;
    const asOf = row.asOfDisplay ?? `${date} 15:00`;
    return `| ${instrument} | ${status} | ${value} | ${source} | ${published} | ${asOf} |`;
  });
}
