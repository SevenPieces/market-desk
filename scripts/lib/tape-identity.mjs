/**
 * Market Desk — shared tape series-identity helpers (K3, J3).
 *
 * Commodity/contract tape instruments require an explicit, machine-validated
 * series identity on every available row: either a specific contract named on
 * both the row and its prior close (present and equal), or a documented
 * roll-adjusted continuous series with a non-empty ordered list of real
 * YYYY-MM-DD roll dates. The canonical rendered disclosure is part of the
 * series label: `<series> (contract: <contract>)` or
 * `<series> (roll-adjusted; roll dates: <d1>, <d2>)`.
 *
 * Pure helpers: no I/O, no clock, no mutable state. Every refusal is a bounded
 * TypeError; callers pass a `where` prefix naming the instrument.
 */
import { isPlaceholderText } from './source.mjs';
import { boundedValue, isTimestamp } from './time.mjs';

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whether a value is one real YYYY-MM-DD calendar date. */
export function isRealCalendarDate(value) {
  return (
    typeof value === 'string' &&
    CALENDAR_DATE.test(value) &&
    isTimestamp(value)
  );
}

/** Optional non-empty contract text; undefined stays absent, anything else invalid is refused. */
export function requireOptionalContractValue(value, where, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${where}: ${field} must be non-empty text`);
  }
  return value;
}

function requireRollDates(value, where) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new TypeError(
      `${where}: a documented roll-adjusted series requires a non-empty rollDates array`,
    );
  }
  const dates = [];
  let previous = null;
  for (let index = 0; index < value.length; index += 1) {
    const date = value[index];
    if (!isRealCalendarDate(date)) {
      throw new TypeError(
        `${where}: rollDates[${index}] must be a real YYYY-MM-DD calendar date`,
      );
    }
    if (previous !== null && date <= previous) {
      throw new TypeError(
        `${where}: rollDates must be unique and in ascending order`,
      );
    }
    dates.push(date);
    previous = date;
  }
  return Object.freeze(dates);
}

/**
 * Validate and normalize one available row's series identity.
 *
 * `contractInstrument` says whether the instrument is one of the contract
 * instruments (Brent, gold, copper); pass `CONTRACT_INSTRUMENTS.includes(...)`
 * from the caller. `hasPriorClose` is false only for a weekly comparison row
 * that carries no daily prior close (a specific contract can then live on the
 * row alone; the weekly previous value must still carry the same contract).
 */
export function requireSeriesIdentity({
  contract,
  priorContract,
  hasPriorClose = true,
  seriesRollAdjusted,
  rollDates,
  contractInstrument,
  where,
}) {
  if (seriesRollAdjusted !== undefined && typeof seriesRollAdjusted !== 'boolean') {
    throw new TypeError(`${where}: seriesRollAdjusted must be a boolean`);
  }
  const rowContract = requireOptionalContractValue(contract, where, 'contract');
  const prior = requireOptionalContractValue(priorContract, where, 'priorClose.contract');
  if (seriesRollAdjusted === true) {
    if (rowContract !== undefined || prior !== undefined) {
      throw new TypeError(
        `${where}: contract roll guard refuses a contract alongside a documented roll-adjusted series`,
      );
    }
    return Object.freeze({
      seriesRollAdjusted: true,
      rollDates: requireRollDates(rollDates, where),
    });
  }
  if (rollDates !== undefined) {
    throw new TypeError(`${where}: rollDates require seriesRollAdjusted: true`);
  }
  if (rowContract === undefined && prior === undefined) {
    if (contractInstrument) {
      throw new TypeError(
        `${where}: contract roll guard requires a specific contract on the row and priorClose or a documented roll-adjusted series with roll dates`,
      );
    }
    return Object.freeze({});
  }
  if (hasPriorClose) {
    if (rowContract === undefined || prior === undefined) {
      throw new TypeError(
        `${where}: contract roll guard requires both the row contract and priorClose.contract`,
      );
    }
  } else if (rowContract === undefined) {
    throw new TypeError(
      `${where}: contract roll guard requires the row contract or a documented roll-adjusted series`,
    );
  }
  if (rowContract !== undefined && prior !== undefined && rowContract !== prior) {
    throw new TypeError(
      `${where}: contract roll between prior close contract ${boundedValue(prior)} and current contract ${boundedValue(rowContract)} is not a close-to-close move`,
    );
  }
  return Object.freeze({
    ...(rowContract === undefined ? {} : { contract: rowContract }),
    ...(prior === undefined ? {} : { priorContract: prior }),
  });
}

/** Renderer-side canonical disclosure suffix (raw; the renderer bounds the labels). */
export function seriesDisclosureSuffix({ contract, seriesRollAdjusted, rollDates }) {
  if (seriesRollAdjusted === true) {
    return ` (roll-adjusted; roll dates: ${rollDates.join(', ')})`;
  }
  if (contract !== undefined) return ` (contract: ${contract})`;
  return '';
}

/**
 * Parse the canonical series disclosure appended to a rendered series label.
 * Returns `{ mode: 'contract', contract }`, `{ mode: 'roll_adjusted', rollDates, truncated }`
 * or null when the label lacks a canonical disclosure. A bounded renderer label
 * may end its roll-date list with `...`; the dates before it still validate.
 */
export function parseCanonicalSeriesDisclosure(seriesText) {
  const text = String(seriesText ?? '');
  if (!text.endsWith(')')) return null;
  const hasNestedDisclosure = (value) =>
    value.includes(' (contract: ') || value.includes(' (roll-adjusted; roll dates: ');
  const contractPrefix = ' (contract: ';
  const contractAt = text.lastIndexOf(contractPrefix);
  if (contractAt > 0) {
    const base = text.slice(0, contractAt).trim();
    const contract = text.slice(contractAt + contractPrefix.length, -1).trim();
    if (
      base.length === 0 ||
      contract.length === 0 ||
      isPlaceholderText(base) ||
      isPlaceholderText(contract) ||
      hasNestedDisclosure(base)
    ) {
      return null;
    }
    return { mode: 'contract', contract };
  }
  const rollPrefix = ' (roll-adjusted; roll dates: ';
  const rollAt = text.lastIndexOf(rollPrefix);
  if (rollAt > 0) {
    const base = text.slice(0, rollAt).trim();
    if (base.length === 0 || isPlaceholderText(base) || hasNestedDisclosure(base)) return null;
    const inner = text.slice(rollAt + rollPrefix.length, -1).trim();
    if (inner.length === 0) return null;
    const truncated = inner.endsWith('...');
    const body = truncated ? inner.slice(0, -3).replace(/,\s*$/, '') : inner;
    if (body.trim().length === 0) return null;
    const parts = body.split(',').map((part) => part.trim());
    if (truncated && parts.length > 0 && !isRealCalendarDate(parts[parts.length - 1])) {
      parts.pop();
    }
    if (parts.length === 0) return null;
    let previous = null;
    for (const date of parts) {
      if (!isRealCalendarDate(date)) return null;
      if (previous !== null && date <= previous) return null;
      previous = date;
    }
    return { mode: 'roll_adjusted', rollDates: parts, truncated };
  }
  return null;
}

/**
 * J3 same-provider rule: when a prior close is provider previous-close
 * metadata, its source must be the same provider as the quote source.
 */
export function requireSameProviderMetadata({
  origin,
  priorSource,
  quoteSource,
  where,
  field = 'priorClose.source',
}) {
  if (origin !== 'provider_previous_close') return;
  if (
    typeof priorSource !== 'string' ||
    typeof quoteSource !== 'string' ||
    priorSource.trim() !== quoteSource.trim()
  ) {
    throw new TypeError(
      `${where}: ${field} for provider_previous_close metadata must be the same provider as the quote source`,
    );
  }
}

/**
 * K3 Minor 2: a conflict reading's own prior close must sit on the same
 * contract as the row when the row names a specific contract, and must not
 * name a contract when the row does not.
 */
export function requireReadingPriorContract({
  rowContract,
  priorContract,
  where,
  field = 'priorClose.contract',
}) {
  if (priorContract === undefined) {
    if (rowContract === undefined) return;
    throw new TypeError(
      `${where}: ${field} must equal the row contract ${boundedValue(rowContract)} for a same-contract reading prior (contract roll)`,
    );
  }
  if (rowContract === undefined) {
    throw new TypeError(
      `${where}: ${field} requires the row to name the same contract (contract roll)`,
    );
  }
  if (priorContract !== rowContract) {
    throw new TypeError(
      `${where}: contract roll between reading prior contract ${boundedValue(priorContract)} and row contract ${boundedValue(rowContract)} is not like-for-like`,
    );
  }
}
