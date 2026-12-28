/**
 * Market Desk — shared tape display precision and change formatting
 * (design FR-4, FR-11, 9.8; findings H1, J1).
 *
 * Pure helpers: no I/O, no clock, no mutable state. `market.mjs`, `render.mjs`
 * and `check-artifact.mjs` all derive the instrument's native precision, the
 * rounded native change, the change cell, the normal-range ratio and the moved
 * flag from this one module so the display and the gate cannot drift.
 *
 * Native display precision (decimals of the instrument's native unit):
 *   equity indices, Brent, gold, policy rates        2
 *   the three 10-year yields (percentage points)    4
 *   US dollar index                                  3
 *   USD/JPY, USD/CNH, copper                         4
 *
 * The change cell is in basis points with two decimals (`+3.10 bp`) for the
 * three 10-year yields (1 bp = 0.01 percentage point) and the signed change at
 * native precision for every other instrument (`+23.45`, `-0.0012`, `0.0000`);
 * zero carries no sign. The ratio and moved flag always derive from the same
 * rounded native change the change cell displays.
 */
import { boundedValue, safeText } from './time.mjs';

/** The native display decimals of the twenty 9.8 tape instruments. */
export const TAPE_INSTRUMENT_PRECISION = Object.freeze({
  'S&P 500': 2,
  'Nasdaq 100': 2,
  'STOXX 600': 2,
  'Nikkei 225': 2,
  'Hang Seng': 2,
  'CSI 300': 2,
  'Shanghai Composite': 2,
  'Shenzhen Component': 2,
  'US 10-year yield': 4,
  'China 10-year yield': 4,
  'German 10-year yield': 4,
  'Fed funds target upper bound': 2,
  'ECB deposit rate': 2,
  'PBoC seven-day reverse repo': 2,
  'US dollar index': 3,
  'USD/JPY': 4,
  'USD/CNH': 4,
  Brent: 2,
  gold: 2,
  copper: 4,
});

/** The three 10-year yields whose change cell is shown in basis points. */
export const YIELD_INSTRUMENTS = Object.freeze([
  'US 10-year yield',
  'China 10-year yield',
  'German 10-year yield',
]);

const NUMERIC_TOKEN_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const SIGNED_TOKEN_PATTERN = /^[+-](?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const ZERO_TOKEN_PATTERN = /^0(?:\.0+)?$/;

function hasInstrument(instrument) {
  return (
    typeof instrument === 'string' &&
    Object.prototype.hasOwnProperty.call(TAPE_INSTRUMENT_PRECISION, instrument)
  );
}

/** Whether the instrument's change cell is shown in basis points. */
export function isYieldInstrument(instrument) {
  return typeof instrument === 'string' && YIELD_INSTRUMENTS.includes(instrument);
}

/** The instrument's native display decimals; refuses an unknown instrument. */
export function nativeDecimals(instrument) {
  if (!hasInstrument(instrument)) {
    throw new TypeError(`unknown tape instrument for display precision: ${boundedValue(instrument)}`);
  }
  return TAPE_INSTRUMENT_PRECISION[instrument];
}

/** Round a finite number to `decimals` places, normalising -0 to 0. */
export function roundToDecimals(value, decimals) {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * The change from the prior close rounded to the instrument's native
 * precision. Percent instruments return percentage points; the renderer turns
 * them into basis points and the ratio/moved flag use them directly.
 */
export function nativeChange(instrument, value, priorValue) {
  const decimals = nativeDecimals(instrument);
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    typeof priorValue !== 'number' ||
    !Number.isFinite(priorValue)
  ) {
    throw new TypeError(
      `native change for ${boundedValue(instrument)} requires a finite value and prior close`,
    );
  }
  return roundToDecimals(value - priorValue, decimals);
}

/** A value or prior-close token at the instrument's native fixed decimals. */
export function formatNativeValue(instrument, value) {
  const decimals = nativeDecimals(instrument);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`native value for ${boundedValue(instrument)} must be a finite number`);
  }
  const rounded = roundToDecimals(value, decimals);
  return (rounded === 0 ? 0 : rounded).toFixed(decimals);
}

/**
 * The displayed change cell: signed basis points with two decimals plus ` bp`
 * for yields, and the signed change at native precision for other instruments;
 * zero carries no sign.
 */
export function formatChange(instrument, change) {
  const decimals = nativeDecimals(instrument);
  if (typeof change !== 'number' || !Number.isFinite(change)) {
    throw new TypeError(`display change for ${boundedValue(instrument)} must be a finite number`);
  }
  if (isYieldInstrument(instrument)) {
    const basisPoints = roundToDecimals(change * 100, 2);
    if (basisPoints === 0) return '0.00 bp';
    return `${basisPoints > 0 ? '+' : ''}${basisPoints.toFixed(2)} bp`;
  }
  const rounded = roundToDecimals(change, decimals);
  if (rounded === 0) return (0).toFixed(decimals);
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(decimals)}`;
}

function parseSignedChangeToken(token) {
  if (!NUMERIC_TOKEN_PATTERN.test(token)) return null;
  const value = Number(token);
  if (!Number.isFinite(value)) return null;
  if (value === 0) return ZERO_TOKEN_PATTERN.test(token) ? 0 : null;
  return SIGNED_TOKEN_PATTERN.test(token) ? value : null;
}

/**
 * Parse a displayed change cell for the instrument. Yield rows require the
 * ` bp` form; non-yield rows reject `bp`. Returns the native change (percentage
 * points for yields) rounded at native precision, or the refusal reason:
 * unknown instrument, wrong unit, or malformed content.
 */
export function parseDisplayedChange(instrument, text) {
  if (!hasInstrument(instrument)) return { ok: false, reason: 'unknown-instrument' };
  const trimmed = safeText(text ?? '').trim();
  if (isYieldInstrument(instrument)) {
    if (!trimmed.endsWith(' bp')) return { ok: false, reason: 'unit' };
    const token = trimmed.slice(0, -3).trim();
    const basisPoints = parseSignedChangeToken(token);
    if (basisPoints === null) return { ok: false, reason: 'format' };
    return { ok: true, native: roundToDecimals(basisPoints / 100, 4), unit: 'bp' };
  }
  if (/bp\s*$/i.test(trimmed)) return { ok: false, reason: 'unit' };
  const value = parseSignedChangeToken(trimmed);
  if (value === null) return { ok: false, reason: 'format' };
  return {
    ok: true,
    native: roundToDecimals(value, TAPE_INSTRUMENT_PRECISION[instrument]),
    unit: 'native',
  };
}

/** Whether a rounded native change exceeds the normal range (strict >). */
export function movedForChange(roundedChange, normalRange) {
  return normalRange > 0
    ? Math.abs(roundedChange) > normalRange
    : Math.abs(roundedChange) > 0;
}

/** The normal-range ratio from the rounded native change; null for a zero range. */
export function ratioForChange(roundedChange, normalRange) {
  return normalRange > 0 ? roundToDecimals(Math.abs(roundedChange) / normalRange, 3) : null;
}
