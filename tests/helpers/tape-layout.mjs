/**
 * Shared layout-fit assertions for the daily HTML tape table (H3, verifier
 * Minor 3): parse the inline CSS column widths and the `<colgroup>`, subtract
 * the cell padding and border from each border-box width, and assert the
 * content width covers the conservative maxima of the non-wrapping cell
 * content across common system fonts.
 *
 * The conservative maxima were measured from TTF `hmtx`/`cmap` advances at the
 * tape font size (0.82rem = 13.12px) for DejaVu Sans, Liberation Sans (Arial
 * metrics), Lato and Ubuntu:
 *   - status: `unavailable` <= 82px (budget 90px)
 *   - value: `151.2000` / `39100.50` <= 63px (budget 65px)
 *   - change: `+100.00 bp` <= 78px (budget 80px)
 *   - ratio/moved: `1.172 — not moved` <= 130px (budget 135px)
 *   - timestamp: `2026-12-09 15:00` <= 119px (budget 125px)
 *     (overlong bounded timestamps wrap via `overflow-wrap: anywhere`)
 *
 * Test-only helper: it is not a durable test and is never run by the suite.
 */
import assert from 'node:assert/strict';

export const TAPE_FIT_MAXIMA = Object.freeze({
  'c-status': 90,
  'c-value': 65,
  'c-change': 80,
  'c-ratio': 135,
  'c-time': 125,
});

/** Assert one daily HTML document's tape column budgets fit their content. */
export function assertDailyTapeColumnFit(html, label) {
  const style = html.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? '';
  assert.ok(style.length > 0, `${label}: the daily HTML carries an inline style block`);

  const minWidth = Number(style.match(/table\.tape\s*\{[^}]*min-width:\s*(\d+)px/)?.[1]);
  assert.ok(
    Number.isFinite(minWidth) && minWidth > 0,
    `${label}: table.tape declares an explicit pixel min-width`,
  );

  const padding = style.match(
    /table\.tape\s+th,\s*table\.tape\s+td\s*\{[^}]*padding:\s*([\d.]+)rem\s+([\d.]+)rem/,
  );
  assert.ok(padding, `${label}: the tape cells declare their padding`);
  const rootFontSize = 16;
  const horizontalPadding = Number(padding[2]) * rootFontSize * 2;
  // border-collapse: collapse shares a 1px border at the cell edge; count the
  // full pixel so the content budget stays conservative.
  const horizontalBorder = 1;
  const overhead = horizontalPadding + horizontalBorder;

  const widthOf = (columnClass) => {
    const match = style.match(new RegExp(`\\.${columnClass}\\s*\\{[^}]*width:\\s*(\\d+)px`));
    assert.ok(match, `${label}: .${columnClass} has an explicit column width`);
    return Number(match[1]);
  };

  const columns = [...html.matchAll(/<col\b[^>]*class="([^"]+)"[^>]*>/g)].map((match) => match[1]);
  assert.equal(columns.length, 10, `${label}: the tape table declares ten <col> widths`);
  let total = 0;
  for (const columnClass of columns) {
    const width = widthOf(columnClass);
    total += width;
    const content = width - overhead;
    const needed = TAPE_FIT_MAXIMA[columnClass];
    if (needed !== undefined) {
      assert.ok(
        content >= needed,
        `${label}: .${columnClass} content width ${content}px (column ${width}px minus ${overhead}px padding/border) fits the conservative ${needed}px measured maximum`,
      );
    }
  }
  assert.equal(
    total,
    minWidth,
    `${label}: the column widths sum to the table min-width (${minWidth}px)`,
  );

  assert.match(
    style,
    /\.cell-prov\s*\{[^}]*overflow-wrap:\s*anywhere/,
    `${label}: provenance sub-lines break bounded long labels instead of overflowing`,
  );
  assert.match(
    style,
    /table\.tape\s+\.instrument\s*\{[^}]*overflow-wrap:\s*anywhere/,
    `${label}: instrument labels break bounded long tokens instead of overflowing`,
  );
  assert.match(
    style,
    /table\.tape\s+\.source\s*\{[^}]*overflow-wrap:\s*anywhere/,
    `${label}: source labels break bounded long tokens instead of overflowing`,
  );
  assert.match(
    style,
    /table\.tape\s+\.num\s*\{[^}]*font-variant-numeric:\s*tabular-nums/,
    `${label}: numeric and ratio/moved cells use tabular figures`,
  );
  assert.match(
    style,
    /table\.tape\s+\.num\s*\{[^}]*white-space:\s*nowrap/,
    `${label}: numeric and ratio/moved tokens stay non-wrapping`,
  );
  assert.match(
    style,
    /table\.tape\s+\.time\s*\{[^}]*font-variant-numeric:\s*tabular-nums/,
    `${label}: timestamp cells use tabular figures`,
  );
  assert.match(
    style,
    /table\.tape\s+\.time\s*\{[^}]*overflow-wrap:\s*anywhere/,
    `${label}: overlong bounded timestamps break instead of overflowing`,
  );
  assert.match(
    style,
    /\.cell-value\s*\{[^}]*white-space:\s*nowrap/,
    `${label}: primary numeric values stay non-wrapping`,
  );

  return { minWidth, overhead, columns, widthOf };
}
