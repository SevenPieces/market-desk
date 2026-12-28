/**
 * inc8 / T-28 (design FR-4, FR-11, 9.8; findings H1, J1) — durable contract
 * for `scripts/lib/tape-format.mjs`, the shared pure tape display-precision
 * helpers used by market.mjs, render.mjs and check-artifact.mjs.
 *
 * CONTRACT (named exports, pure functions/objects, no classes, no I/O, no
 * clock, no mutable state)
 *   TAPE_INSTRUMENT_PRECISION : frozen record mapping every one of the twenty
 *     9.8 tape instruments to its native display decimals: equity indices,
 *     Brent, gold and the three policy rates 2; the three 10-year yields 4
 *     (percentage points); US dollar index 3; USD/JPY, USD/CNH and copper 4.
 *   YIELD_INSTRUMENTS : frozen ['US 10-year yield', 'China 10-year yield',
 *     'German 10-year yield'].
 *   isYieldInstrument(instrument) -> boolean
 *   nativeDecimals(instrument) -> number (throws bounded TypeError for an
 *     unknown instrument)
 *   roundToDecimals(value, decimals) -> number (normalises -0 to 0)
 *   nativeChange(instrument, value, priorValue) -> rounded native change
 *     (value - priorValue rounded to the instrument's native precision)
 *   formatNativeValue(instrument, value) -> fixed-native-decimals token
 *   formatChange(instrument, roundedChange) ->
 *     yields: `<signed basis points with 2 decimals> bp` (zero unsigned);
 *     other instruments: signed change at native precision (zero unsigned).
 *   parseDisplayedChange(instrument, text) ->
 *     { ok: true, native, unit: 'bp' | 'native' }
 *     | { ok: false, reason: 'unit' | 'format' | 'unknown-instrument' }
 *     Yield rows require the `bp` form; non-yield rows reject `bp`.
 *   movedForChange(roundedChange, normalRange) -> boolean
 *     `|change| > normalRange` (or `> 0` when the range is zero).
 *   ratioForChange(roundedChange, normalRange) -> number | null
 *     `round(|change| / normalRange, 3)`, or null when the range is zero.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { TAPE_INSTRUMENTS } from '../scripts/lib/parameters.mjs';
import {
  TAPE_INSTRUMENT_PRECISION,
  YIELD_INSTRUMENTS,
  isYieldInstrument,
  nativeDecimals,
  roundToDecimals,
  nativeChange,
  formatNativeValue,
  formatChange,
  parseDisplayedChange,
  movedForChange,
  ratioForChange,
} from '../scripts/lib/tape-format.mjs';

const EXPECTED_PRECISION = {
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
};

test('the instrument display precision map covers the twenty 9.8 instruments', () => {
  assert.deepEqual(
    Object.keys(TAPE_INSTRUMENT_PRECISION).sort(),
    [...TAPE_INSTRUMENTS].sort(),
    'the precision map names exactly the twenty tape instruments',
  );
  for (const instrument of TAPE_INSTRUMENTS) {
    assert.equal(
      TAPE_INSTRUMENT_PRECISION[instrument],
      EXPECTED_PRECISION[instrument],
      `${instrument} native display precision`,
    );
    assert.equal(nativeDecimals(instrument), EXPECTED_PRECISION[instrument]);
  }
  assert.ok(Object.isFrozen(TAPE_INSTRUMENT_PRECISION), 'the precision map is frozen');
  assert.deepEqual(
    [...YIELD_INSTRUMENTS],
    ['US 10-year yield', 'China 10-year yield', 'German 10-year yield'],
    'the basis-point instruments are the three 10-year yields',
  );
  for (const instrument of TAPE_INSTRUMENTS) {
    assert.equal(
      isYieldInstrument(instrument),
      YIELD_INSTRUMENTS.includes(instrument),
      `${instrument} yield classification`,
    );
  }
  assert.ok(Object.isFrozen(YIELD_INSTRUMENTS), 'the yield list is frozen');
});

test('nativeDecimals refuses an unknown instrument with a bounded TypeError', () => {
  for (const bad of ['Not an instrument', 'x'.repeat(5000), { toString: () => 'y'.repeat(5000) }]) {
    assert.throws(
      () => nativeDecimals(bad),
      (error) => {
        assert.ok(error instanceof TypeError, 'throws a TypeError');
        const message = String(error.message);
        assert.ok(message.length <= 200, `message bounded (saw ${message.length} chars)`);
        assert.ok(!/x{64,}/.test(message), 'long string payload not echoed');
        assert.ok(!/y{64,}/.test(message), 'long toString payload not echoed');
        return true;
      },
    );
  }
});

test('native rounding is per instrument and normalises negative zero', () => {
  assert.equal(roundToDecimals(1.005, 2), 1);
  assert.equal(roundToDecimals(-0.0000001, 4), 0);
  assert.ok(Object.is(roundToDecimals(-0.0000001, 4), 0), 'negative zero becomes positive zero');

  assert.equal(nativeChange('S&P 500', 5123.45, 5090), 33.45);
  assert.equal(nativeChange('US 10-year yield', 5.011, 4.98), 0.031);
  assert.equal(nativeChange('China 10-year yield', 1.5389, 1.5339), 0.005);
  assert.equal(nativeChange('China 10-year yield', 1.5638, 1.5456), 0.0182);
  assert.equal(nativeChange('US dollar index', 106.244, 106.109), 0.135);
  assert.equal(nativeChange('USD/CNH', 6.6845, 6.6794), 0.0051);
  assert.equal(nativeChange('USD/JPY', 151.2, 151.0), 0.2);
  assert.equal(nativeChange('copper', 5.5125, 5.411), 0.1015);

  // The change is rounded at native precision before display or derivation.
  assert.equal(
    nativeChange('China 10-year yield', 1.5483, 1.53386),
    0.0144,
    'a 0.01444 raw move rounds to 0.0144 at yield precision',
  );
  assert.equal(
    nativeChange('US dollar index', 106.2444, 106.109),
    0.135,
    'DXY change is rounded to 3 decimals',
  );
  assert.throws(
    () => nativeChange('S&P 500', NaN, 1),
    (error) => error instanceof TypeError && error.message.length <= 200,
  );
});

test('display values and prior tokens use native fixed decimals', () => {
  assert.equal(formatNativeValue('S&P 500', 5100), '5100.00');
  assert.equal(formatNativeValue('S&P 500', 5123.45), '5123.45');
  assert.equal(formatNativeValue('US 10-year yield', 5.011), '5.0110');
  assert.equal(formatNativeValue('US 10-year yield', 4.98), '4.9800');
  assert.equal(formatNativeValue('China 10-year yield', 1.5389), '1.5389');
  assert.equal(formatNativeValue('US dollar index', 106.244), '106.244');
  assert.equal(formatNativeValue('USD/CNH', 6.6845), '6.6845');
  assert.equal(formatNativeValue('USD/JPY', 151.2), '151.2000');
  assert.equal(formatNativeValue('copper', 5.5125), '5.5125');
  assert.equal(formatNativeValue('Fed funds target upper bound', 4.5), '4.50');
  assert.equal(formatNativeValue('gold', 2650.4), '2650.40');
  assert.equal(formatNativeValue('USD/CNH', 0), '0.0000');
});

test('change cells are basis points for yields and signed native precision otherwise', () => {
  // The H1 real-data examples.
  assert.equal(formatChange('US 10-year yield', nativeChange('US 10-year yield', 5.011, 4.98)), '+3.10 bp');
  assert.equal(formatChange('China 10-year yield', nativeChange('China 10-year yield', 1.5389, 1.5339)), '+0.50 bp');
  assert.equal(formatChange('China 10-year yield', nativeChange('China 10-year yield', 1.5638, 1.5456)), '+1.82 bp');
  assert.equal(formatChange('US dollar index', nativeChange('US dollar index', 106.244, 106.109)), '+0.135');
  assert.equal(formatChange('USD/CNH', nativeChange('USD/CNH', 6.6845, 6.6794)), '+0.0051');
  assert.equal(formatChange('copper', nativeChange('copper', 5.5125, 5.411)), '+0.1015');
  assert.equal(formatChange('S&P 500', nativeChange('S&P 500', 5123.45, 5100)), '+23.45');

  // Negative changes and zero (zero carries no sign, at native decimals).
  assert.equal(formatChange('US 10-year yield', -0.005), '-0.50 bp');
  assert.equal(formatChange('German 10-year yield', 0), '0.00 bp');
  assert.equal(formatChange('US dollar index', -0.114), '-0.114');
  assert.equal(formatChange('copper', -0.0012), '-0.0012');
  assert.equal(formatChange('USD/CNH', 0), '0.0000');
  assert.equal(formatChange('USD/JPY', 0), '0.0000');
  assert.equal(formatChange('US dollar index', 0), '0.000');
  assert.equal(formatChange('S&P 500', 0), '0.00');
});

test('ratio and moved derive from the same rounded native change', () => {
  const cases = [
    // [instrument, value, prior, bar, change, ratio, moved]
    ['US 10-year yield', 5.011, 4.98, 0.064, 0.031, 0.484, false],
    ['China 10-year yield', 1.5389, 1.5339, 0.0144, 0.005, 0.347, false],
    ['China 10-year yield', 1.5638, 1.5456, 0.0145, 0.0182, 1.255, true],
    ['US dollar index', 106.244, 106.109, 0.48, 0.135, 0.281, false],
    ['USD/CNH', 6.6845, 6.6794, 0.0067, 0.0051, 0.761, false],
    ['copper', 5.5125, 5.411, 0.115, 0.1015, 0.883, false],
  ];
  for (const [instrument, value, prior, bar, change, ratio, moved] of cases) {
    const rounded = nativeChange(instrument, value, prior);
    assert.equal(rounded, change, `${instrument} ${value} vs ${prior} change`);
    assert.equal(formatChange(instrument, rounded), formatChange(instrument, change));
    assert.equal(ratioForChange(rounded, bar), ratio, `${instrument} ratio`);
    assert.equal(movedForChange(rounded, bar), moved, `${instrument} moved`);
  }
  // Range zero: ratio absent, any nonzero change moved.
  assert.equal(ratioForChange(0, 0), null);
  assert.equal(movedForChange(0, 0), false);
  assert.equal(movedForChange(0.01, 0), true);
  assert.equal(ratioForChange(0, 2), 0);
});

test('parseDisplayedChange parses the per-instrument change cell and enforces the unit', () => {
  const native = (text) => parseDisplayedChange('S&P 500', text);
  for (const [instrument, cell, expected] of [
    ['S&P 500', '+23.45', 23.45],
    ['copper', '-0.0012', -0.0012],
    ['US dollar index', '+0.135', 0.135],
    ['USD/CNH', '+0.0051', 0.0051],
    ['S&P 500', '0.00', 0],
    ['S&P 500', '+.5', 0.5],
    ['S&P 500', '+5.', 5],
    ['S&P 500', '+1e0', 1],
  ]) {
    const parsed = parseDisplayedChange(instrument, cell);
    assert.equal(parsed.ok, true, `non-yield change "${cell}" parses`);
    assert.equal(parsed.unit, 'native');
    assert.equal(parsed.native, expected, `${instrument} "${cell}" native change`);
  }
  for (const [instrument, cell, expected] of [
    ['US 10-year yield', '+3.10 bp', 0.031],
    ['US 10-year yield', '-0.50 bp', -0.005],
    ['US 10-year yield', '0.00 bp', 0],
    ['China 10-year yield', '+1.82 bp', 0.0182],
    ['German 10-year yield', '-0.10 bp', -0.001],
  ]) {
    const parsed = parseDisplayedChange(instrument, cell);
    assert.equal(parsed.ok, true, `yield change "${cell}" parses`);
    assert.equal(parsed.unit, 'bp');
    assert.equal(parsed.native, expected);
  }

  // Yield rows require the bp form; non-yield rows reject bp.
  for (const cell of ['+0.03', '0.00', '-0.5', '+3.10', 'banana']) {
    assert.deepEqual(
      parseDisplayedChange('US 10-year yield', cell),
      { ok: false, reason: 'unit' },
      `yield change "${cell}" is refused as the wrong unit`,
    );
  }
  for (const cell of ['+3.10 bp', '-0.50 bp', '0.00 bp', '100bp']) {
    assert.deepEqual(
      parseDisplayedChange('S&P 500', cell),
      { ok: false, reason: 'unit' },
      `non-yield change "${cell}" is refused as the wrong unit`,
    );
  }

  // Malformed content and sign forms.
  for (const cell of ['', 'banana', '+', '0', '+0.00', '-0.00', '5', '1,000', '5%', '+3.10 bpx']) {
    const parsed = native(cell);
    if (cell === '0') {
      assert.equal(parsed.ok, true, 'unsigned zero is the zero change form');
      assert.equal(parsed.native, 0);
      continue;
    }
    assert.equal(parsed.ok, false, `"${cell}" does not parse`);
    assert.ok(
      parsed.reason === 'format' || parsed.reason === 'unit',
      `"${cell}" reports a format or unit reason, saw ${parsed.reason}`,
    );
  }
  assert.deepEqual(parseDisplayedChange('US 10-year yield', '+3.10'), { ok: false, reason: 'unit' });
  assert.deepEqual(parseDisplayedChange('US 10-year yield', '+3.10 bp; extra'), { ok: false, reason: 'unit' });
  assert.deepEqual(parseDisplayedChange('US 10-year yield', '+3.1.0 bp'), { ok: false, reason: 'format' });
  assert.deepEqual(parseDisplayedChange('US 10-year yield', '+0.00 bp'), { ok: false, reason: 'format' });
  assert.deepEqual(parseDisplayedChange('US 10-year yield', '  +3.10 bp  '), { ok: true, native: 0.031, unit: 'bp' });

  assert.deepEqual(parseDisplayedChange('Not an instrument', '+1.00'), { ok: false, reason: 'unknown-instrument' });
});
