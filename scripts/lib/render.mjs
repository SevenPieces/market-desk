/**
 * Market Desk — the daily artifact renderer and its date-addressable archive
 * (design FR-28, FR-38, NFR-8, NFR-10, C-11).
 *
 * The renderer produces a dated Markdown source and one self-contained HTML
 * document with inline CSS and no external asset, so the artifact stays
 * readable offline and as structured text without script execution. No
 * network, no external asset and no I/O at render time.
 */
import { DECLARED_TIME_ZONE, REQUIRED_SECTIONS } from './contract.mjs';

// Adapted from the family renderer's HTML-escape chain; see reuse.md (same escape order keeps rendered HTML safe).
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

function showTime(value) {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

/**
 * One settled claim in the fixed machine-readable form: proposition, stated
 * confidence as a whole percentage, settlement state and lesson (S-2, R-102).
 * A plain string entry renders exactly as before.
 */
function claimText(entry) {
  if (entry === null || typeof entry !== 'object') return String(entry);
  const settled = entry.settled === true || entry.settled === 'yes' ? 'yes' : 'no';
  return `Claim: ${entry.proposition ?? ''} · Confidence: ${entry.confidence}% · Settled: ${settled} · Lesson: ${entry.lesson ?? ''}`;
}

/** The family's green/amber state accents for a market status. */
function statusClass(status) {
  const value = String(status ?? '').toLowerCase();
  if (value === 'open' || value === 'confirmed') return 'status status-ok';
  if (value === 'unavailable' || value === 'developing' || value === 'unconfirmed' || value === 'missing') {
    return 'status status-warn';
  }
  return 'status status-dim';
}

function markdownTable(headers, rows) {
  const lines = [];
  lines.push(`| ${headers.join(' | ')} |`);
  lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
  for (const row of rows) lines.push(`| ${row.join(' | ')} |`);
  return lines.join('\n');
}

function htmlTable(headers, rows) {
  const head = headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
  const body = rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function marketRows(artifact) {
  return artifact.marketSummary.map((row) => [
    row.instrument,
    row.status,
    showValue(row.value),
    showValue(row.source),
    showTime(row.publicationTime),
    showTime(row.asOf),
  ]);
}

function listOrNone(values, format = (value) => String(value)) {
  if (!Array.isArray(values) || values.length === 0) return ['- none due'];
  return values.map((value) => `- ${format(value)}`);
}

function itemMarkdown(item, index) {
  const mark = item.mark === 'follow_up' ? 'Follow-up' : 'New';
  const lines = [`### ${index + 1}. ${item.headline} — ${mark}`, ''];
  lines.push(`- Domain: ${item.domain}`);
  lines.push(`- Mark: ${mark}`);
  if (item.followsUp) lines.push(`- Follows up: ${item.followsUp}`);
  lines.push(`- Published: ${showTime(item.publicationTime)} (Asia/Shanghai)`);
  lines.push(`- As of: ${showTime(item.asOf)} (Asia/Shanghai)`);
  if (item.primary) {
    lines.push(`- Source: ${item.primary.outlet} — ${item.primary.url}`);
  }
  if (item.corroboration && item.corroboration.length > 0) {
    lines.push(
      `- Corroboration: ${item.corroboration
        .map((report) => `${report.outlet} — ${report.url}`)
        .join('; ')}`,
    );
  }
  for (const [field, label] of [
    ['whatChanged', 'What changed'],
    ['channel', 'Channel'],
    ['reactingActors', 'Reacting actors'],
    ['affected', 'Affected'],
    ['status', 'Status'],
    ['spineConcept', 'Spine concept'],
  ]) {
    if (item[field]) lines.push(`- ${label}: ${item[field]}`);
  }
  lines.push('- Explanation: withheld until attempted');
  if (item.figures && item.figures.length > 0) {
    lines.push('');
    lines.push(
      markdownTable(
        ['Figure', 'Value', 'Unit', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
        item.figures.map((figure) => [
          figure.label,
          showValue(figure.value),
          showValue(figure.unit),
          figure.source,
          showTime(figure.publicationTime),
          showTime(figure.asOf),
        ]),
      ),
    );
  }
  return lines.join('\n');
}

function itemHtml(item, index) {
  const mark = item.mark === 'follow_up' ? 'Follow-up' : 'New';
  const parts = [`<h3>${index + 1}. ${escapeHtml(item.headline)} — ${mark}</h3>`];
  const fields = [`<li><strong>Domain:</strong> ${escapeHtml(item.domain)}</li>`];
  fields.push(`<li><strong>Mark:</strong> ${mark}</li>`);
  if (item.followsUp) {
    fields.push(`<li><strong>Follows up:</strong> ${escapeHtml(item.followsUp)}</li>`);
  }
  fields.push(
    `<li><strong>Published:</strong> ${escapeHtml(showTime(item.publicationTime))} (Asia/Shanghai)</li>`,
  );
  fields.push(
    `<li><strong>As of:</strong> ${escapeHtml(showTime(item.asOf))} (Asia/Shanghai)</li>`,
  );
  if (item.primary) {
    fields.push(
      `<li><strong>Source:</strong> <a href="${escapeHtml(item.primary.url)}">${escapeHtml(
        item.primary.outlet,
      )}</a></li>`,
    );
  }
  if (item.corroboration && item.corroboration.length > 0) {
    const links = item.corroboration
      .map(
        (report) =>
          `<a href="${escapeHtml(report.url)}">${escapeHtml(report.outlet)}</a>`,
      )
      .join('; ');
    fields.push(`<li><strong>Corroboration:</strong> ${links}</li>`);
  }
  for (const [field, label] of [
    ['whatChanged', 'What changed'],
    ['channel', 'Channel'],
    ['reactingActors', 'Reacting actors'],
    ['affected', 'Affected'],
    ['status', 'Status'],
    ['spineConcept', 'Spine concept'],
  ]) {
    if (item[field]) {
      fields.push(`<li><strong>${label}:</strong> ${escapeHtml(item[field])}</li>`);
    }
  }
  fields.push('<li><strong>Explanation:</strong> withheld until attempted</li>');
  parts.push(`<ul>${fields.join('')}</ul>`);
  if (item.figures && item.figures.length > 0) {
    parts.push(
      htmlTable(
        ['Figure', 'Value', 'Unit', 'Source', 'Published (Asia/Shanghai)', 'As of (Asia/Shanghai)'],
        item.figures.map((figure) => [
          figure.label,
          showValue(figure.value),
          showValue(figure.unit),
          figure.source,
          showTime(figure.publicationTime),
          showTime(figure.asOf),
        ]),
      ),
    );
  }
  return parts.join('\n');
}

function correctionsMarkdown(corrections) {
  if (!Array.isArray(corrections) || corrections.length === 0) return [];
  return ['', '## Corrections', '', ...corrections.map((entry) => `- ${entry}`)];
}

function correctionsHtml(corrections) {
  if (!Array.isArray(corrections) || corrections.length === 0) return '';
  return `<h2>Corrections</h2>${corrections
    .map((entry) => `<p>${escapeHtml(entry)}</p>`)
    .join('')}`;
}

function baseRateCell(rate) {
  if (rate.computable) {
    return `${(rate.value * 100).toFixed(1)}% (${rate.sameDirectionCount} of ${rate.observations} months)`;
  }
  return `cannot be computed (${rate.observations} observations)`;
}

function expectationLine(entry) {
  const label = /system/i.test(String(entry.holder)) ? 'System expectation' : 'Informed expectation';
  return `- ${label} — holder: ${showValue(entry.holder)}; basis: ${showValue(entry.basis)}; as of: ${showValue(entry.asOf)}; recorded: ${showValue(entry.recordedAt)}; scored: no.`;
}

function monthlyRegimeLines(section) {
  return [
    `Covered month: ${section.month}; compared with ${section.previousMonth}.`,
    '',
    markdownTable(
      ['Dimension', 'Current', 'Previous', 'Change', 'Source', 'As of'],
      section.entries.map((entry) => [
        entry.dimension,
        showValue(entry.current),
        showValue(entry.previous),
        showValue(entry.change),
        showValue(entry.source),
        showTime(entry.asOf),
      ]),
    ),
  ];
}

function monthlyTrendLines(section) {
  const lines = [];
  for (const view of section.views) {
    lines.push(`### ${view.domain}`, '');
    if (view.market) {
      lines.push(
        markdownTable(
          ['Series', 'Direction', 'Regime label', 'Shifted', 'Base rate'],
          view.series.map((entry) => [
            entry.series,
            showValue(entry.direction),
            entry.regimeLabel,
            entry.shifted ? 'yes' : 'no',
            baseRateCell(entry.baseRate),
          ]),
        ),
      );
    } else {
      const [entry] = view.series;
      lines.push(
        `- Item count this month: ${showValue(entry.count)}; direction: ${showValue(entry.direction)}.`,
        `- Regime label: ${entry.regimeLabel}; previous: ${entry.previousLabel}; shifted: ${entry.shifted ? 'yes' : 'no'}.`,
        `- Base rate: ${entry.baseRate.statement}`,
      );
    }
    lines.push(
      '',
      `- Uncertainty: ${view.uncertainty}`,
      `- What would change it: ${view.whatWouldChangeIt}`,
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
    `Covered month: ${section.month}; previous month: ${section.previousMonth}.`,
    '',
    markdownTable(
      ['Instrument', 'Previous', 'Current', 'Change', 'Direction', 'Driver'],
      section.rows.map((row) => [
        row.instrument,
        showValue(row.previousValue),
        showValue(row.currentValue),
        showValue(row.change),
        showValue(row.direction),
        showValue(row.driver),
      ]),
    ),
    '',
    `Drivers: ${section.drivers.length === 0 ? 'none recorded' : section.drivers.join('; ')}.`,
  ];
}

function monthlyLearningLines(section) {
  const list = (values, format) =>
    values.length === 0 ? 'none' : values.map(format).join(', ');
  return [
    `- Demonstrated concepts: ${list(section.demonstrated, (order) => `order ${order}`)}.`,
    `- Open retries: ${list(section.openRetries, (order) => `order ${order}`)}.`,
    `- Deferred concepts re-offered this month: ${
      section.deferredReoffers.length === 0
        ? 'none'
        : section.deferredReoffers
            .map((entry) => `order ${entry.order} — ${entry.reason || 'reason not recorded'}`)
            .join('; ')
    }.`,
  ];
}

function monthlyClaimsLines(section) {
  const lines = [`Claims due next month: ${section.count}.`];
  if (section.count === 0) {
    lines.push('- No claim falls due next month.');
  } else {
    for (const entry of section.entries) {
      lines.push(
        `- ${entry.claimId} — ${showValue(entry.proposition)} — resolves ${showValue(entry.resolutionTime)} — settled by ${showValue(entry.settlingSource)}.`,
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
        row.index,
        row.whatMoved,
        showValue(row.driver),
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
        entry.mechanism,
        ...entry.transmissions.map((transmission) => transmission.transmission),
      ]),
    ),
  ];
}

function monthlyPracticeLines(section) {
  return [
    `${section.statement} Tape instruments explained: ${section.tapeInstrumentsExplained}.`,
  ];
}

function monthlyRevisionLines(section) {
  return [
    `The reader wrote this model revision on ${showTime(section.asOf)}; it is stored as the ${section.record.kind} record, in state ${section.record.state}.`,
    '',
    `> ${section.text}`,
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
    `# Market Desk — Monthly — ${date}`,
    '',
    '- Cadence: monthly',
    `- Date: ${date}`,
    `- Time zone: ${timeZone}`,
    `- Generated: ${artifact.generatedAt ?? '—'}`,
    `- Correction due: ${correctionDue}`,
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
    ['Dimension', 'Current', 'Previous', 'Change', 'Source', 'As of'],
    regimeSection.entries.map((entry) => [
      entry.dimension,
      showValue(entry.current),
      showValue(entry.previous),
      showValue(entry.change),
      showValue(entry.source),
      showTime(entry.asOf),
    ]),
  )}`;

  const trendSection = sections['Trend and expectation view'];
  const trendHtml = trendSection.views
    .map((view) => {
      const parts = [`<h3>${escapeHtml(view.domain)}</h3>`];
      if (view.market) {
        parts.push(
          htmlTable(
            ['Series', 'Direction', 'Regime label', 'Shifted', 'Base rate'],
            view.series.map((entry) => [
              entry.series,
              showValue(entry.direction),
              entry.regimeLabel,
              entry.shifted ? 'yes' : 'no',
              baseRateCell(entry.baseRate),
            ]),
          ),
        );
      } else {
        const [entry] = view.series;
        parts.push(
          `<p>Item count this month: ${escapeHtml(showValue(entry.count))}; direction: ${escapeHtml(showValue(entry.direction))}.</p>`,
          `<p>Regime label: ${escapeHtml(entry.regimeLabel)}; previous: ${escapeHtml(entry.previousLabel)}; shifted: ${entry.shifted ? 'yes' : 'no'}.</p>`,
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
    ['Instrument', 'Previous', 'Current', 'Change', 'Direction', 'Driver'],
    comparisonSection.rows.map((row) => [
      row.instrument,
      showValue(row.previousValue),
      showValue(row.currentValue),
      showValue(row.change),
      showValue(row.direction),
      showValue(row.driver),
    ]),
  )}<p>Drivers: ${escapeHtml(
    comparisonSection.drivers.length === 0 ? 'none recorded' : comparisonSection.drivers.join('; '),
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
              `<li>${escapeHtml(entry.claimId)} — ${escapeHtml(showValue(entry.proposition))} — resolves ${escapeHtml(showValue(entry.resolutionTime))} — settled by ${escapeHtml(showValue(entry.settlingSource))}.</li>`,
          )
          .join('')}</ul>`
  }`;

  const proxySection = sections['Proxy table'];
  const proxyHtml = htmlTable(
    ['Index', 'What moved', 'Driver', 'Transmission'],
    proxySection.rows.map((row) => [
      row.index,
      row.whatMoved,
      showValue(row.driver),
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
      entry.mechanism,
      ...entry.transmissions.map((transmission) => transmission.transmission),
    ]),
  );

  const practiceSection = sections['Practice exposure'];
  const practiceHtml = `<p>${escapeHtml(practiceSection.statement)} Tape instruments explained: ${escapeHtml(
    showValue(practiceSection.tapeInstrumentsExplained),
  )}.</p>`;

  const revisionSection = sections['Model revision'];
  const revisionHtml = `<p>The reader wrote this model revision on ${escapeHtml(
    showTime(revisionSection.asOf),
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
<title>Market Desk — Monthly — ${escapeHtml(date)}</title>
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
<h1>Market Desk — Monthly — ${escapeHtml(date)}</h1>
<ul class="meta">
<li>Cadence: monthly</li>
<li>Date: ${escapeHtml(date)}</li>
<li>Time zone: ${escapeHtml(timeZone)}</li>
<li>Generated: ${escapeHtml(artifact.generatedAt ?? '—')}</li>
<li>Correction due: ${escapeHtml(correctionDue)}</li>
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
      markdown: `${date}-monthly.md`,
      html: `${date}-monthly.html`,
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
  const lines = [`Claims resolved since the previous weekly: ${section.count}.`];
  if (section.count === 0) {
    lines.push('- No claim resolved in the covered week.');
  } else {
    for (const entry of section.entries) {
      lines.push(
        `- ${entry.claimId} — ${showValue(entry.proposition)} — outcome: ${outcomeWord(entry.outcome)} — lesson: ${entry.lessonEmpty ? 'none recorded' : entry.lesson}`,
      );
    }
  }
  return lines;
}

function weeklyDeepTreatmentLines(section) {
  const lines = [
    `Mechanism: ${showValue(section.mechanism)}`,
    `Origin: ${showValue(section.origin)}`,
    `Transmission: ${showValue(section.transmission)}`,
    `Historical parallel: ${showValue(section.historicalParallel.period)} — ${showValue(section.historicalParallel.source)}`,
    `Historical parallel detail: ${showValue(section.historicalParallel.description)}`,
    `What would refute it: ${showValue(section.falsifier)}`,
    `Complete: ${section.complete ? 'yes' : 'no'}`,
  ];
  if (section.missing.length > 0) {
    lines.push(`Missing parts: ${section.missing.join(', ')}.`);
  }
  return lines;
}

function weeklyCalendarLines(section) {
  if (!section.retrieved) return [section.statement];
  const lines = ["The coming week's calendar was retrieved from the 9.8 bodies.", ''];
  if (section.releases.length > 0) {
    lines.push(
      'Scheduled releases:',
      '',
      markdownTable(
        ['Body', 'Date', 'Scheduled release', 'Impact'],
        section.releases.map((entry) => [
          entry.body,
          entry.date,
          entry.release,
          showValue(entry.impact),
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
        section.decisions.map((entry) => [entry.body, entry.date, entry.decision]),
      ),
    );
  } else {
    lines.push('No scheduled decision was listed for the covered bodies.');
  }
  return lines;
}

function weeklyGapText(entry) {
  if ('instrument' in entry) {
    return `${entry.instrument} — missing ${entry.missing} — source: ${entry.source} — recorded as ${entry.record.kind} ${entry.record.id} in state ${entry.record.state}.`;
  }
  return `${showValue(entry.itemId)} — missing ${entry.missing}${entry.linkId ? ` (link ${entry.linkId})` : ''}${entry.quote ? ` — quote: "${entry.quote}"` : '.'}`;
}

function weeklyGapLines(section) {
  const lines = [`Explanation gaps recorded in the covered week: ${section.count}.`];
  if (section.count === 0) {
    lines.push('- None was recorded.');
  } else {
    for (const entry of section.entries) lines.push(`- ${weeklyGapText(entry)}`);
  }
  return lines;
}

function weeklyComparisonLines(section) {
  const movedText =
    section.moved.length === 0
      ? 'none'
      : `${section.moved.join('; ')} (${section.movedCount} of ${section.rows.length})`;
  return [
    `Covered week: ${showValue(section.week?.start)} to ${showValue(section.week?.end)}; previous week: ${showValue(section.previousWeek?.start)} to ${showValue(section.previousWeek?.end)}.`,
    '',
    markdownTable(
      ['Instrument', 'Previous', 'Current', 'Change', 'Direction', 'Driver'],
      section.rows.map((row) => [
        row.instrument,
        showValue(row.previousValue),
        showValue(row.currentValue),
        showValue(row.change),
        showValue(row.direction),
        showValue(row.driver),
      ]),
    ),
    '',
    `Moved beyond normal range: ${movedText}.`,
    `Drivers: ${section.drivers.length === 0 ? 'none recorded' : section.drivers.join('; ')}.`,
  ];
}

function weeklyAccountLines(section) {
  const lines = [
    `Written without reference to the week's artifacts: ${section.writtenWithoutArtifacts ? 'yes' : 'no'}.`,
    section.scoreStatement,
    '',
    `Instruments addressed: ${section.addressed.length === 0 ? 'none' : section.addressed.join('; ')}.`,
    `Instruments that moved beyond normal range: ${section.moved.length === 0 ? 'none' : section.moved.join('; ')}.`,
    `Addressed and moved: ${section.addressedMoved} of ${section.movedCount}; score: ${showValue(section.score)}.`,
    '',
    `Unread bar items: ${section.unreadBarItems.length}.`,
  ];
  for (const item of section.unreadBarItems) {
    lines.push(`- ${item.itemId} — ${item.headline} — ${item.domain}.`);
  }
  lines.push(
    '',
    `A mechanism was named for at least one item in every clearing non-market domain: ${section.mechanismCoverage.complete ? 'yes' : 'no'}.`,
  );
  for (const entry of section.mechanismCoverage.domains) {
    lines.push(
      entry.itemId === null
        ? `- ${entry.domain} — no mechanism was named.`
        : `- ${entry.domain} — ${entry.itemId} — ${entry.mechanism}.`,
    );
  }
  if (section.gaps.length > 0) {
    lines.push('', 'Missing links from the account:');
    for (const entry of section.gaps) lines.push(`- ${weeklyGapText(entry)}`);
  }
  lines.push('', `What would change my mind: ${showValue(section.whatWouldChangeMyMind)}`);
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
        `<li>${escapeHtml(entry.claimId)} — ${escapeHtml(showValue(entry.proposition))} — outcome: ${escapeHtml(outcomeWord(entry.outcome))} — lesson: ${escapeHtml(entry.lessonEmpty ? 'none recorded' : entry.lesson)}</li>`,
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
  if (!section.retrieved) return `<p>${escapeHtml(section.statement)}</p>`;
  const parts = ["<p>The coming week's calendar was retrieved from the 9.8 bodies.</p>"];
  if (section.releases.length > 0) {
    parts.push(
      '<h3>Scheduled releases</h3>',
      htmlTable(
        ['Body', 'Date', 'Scheduled release', 'Impact'],
        section.releases.map((entry) => [
          entry.body,
          entry.date,
          entry.release,
          showValue(entry.impact),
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
        section.decisions.map((entry) => [entry.body, entry.date, entry.decision]),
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
      : `${section.moved.join('; ')} (${section.movedCount} of ${section.rows.length})`;
  return `<p>Covered week: ${escapeHtml(showValue(section.week?.start))} to ${escapeHtml(showValue(section.week?.end))}; previous week: ${escapeHtml(showValue(section.previousWeek?.start))} to ${escapeHtml(showValue(section.previousWeek?.end))}.</p>${htmlTable(
    ['Instrument', 'Previous', 'Current', 'Change', 'Direction', 'Driver'],
    section.rows.map((row) => [
      row.instrument,
      showValue(row.previousValue),
      showValue(row.currentValue),
      showValue(row.change),
      showValue(row.direction),
      showValue(row.driver),
    ]),
  )}<p>Moved beyond normal range: ${escapeHtml(movedText)}.</p><p>Drivers: ${escapeHtml(
    section.drivers.length === 0 ? 'none recorded' : section.drivers.join('; '),
  )}.</p>`;
}

function weeklyAccountHtml(section) {
  const parts = [
    `<p>Written without reference to the week's artifacts: ${section.writtenWithoutArtifacts ? 'yes' : 'no'}.</p>`,
    `<p>${escapeHtml(section.scoreStatement)}</p>`,
    `<p>Instruments addressed: ${escapeHtml(section.addressed.length === 0 ? 'none' : section.addressed.join('; '))}.</p>`,
    `<p>Instruments that moved beyond normal range: ${escapeHtml(section.moved.length === 0 ? 'none' : section.moved.join('; '))}.</p>`,
    `<p>Addressed and moved: ${escapeHtml(showValue(section.addressedMoved))} of ${escapeHtml(showValue(section.movedCount))}; score: ${escapeHtml(showValue(section.score))}.</p>`,
    `<p>Unread bar items: ${escapeHtml(showValue(section.unreadBarItems.length))}.</p>`,
  ];
  if (section.unreadBarItems.length > 0) {
    parts.push(
      `<ul>${section.unreadBarItems
        .map(
          (item) =>
            `<li>${escapeHtml(item.itemId)} — ${escapeHtml(showValue(item.headline))} — ${escapeHtml(showValue(item.domain))}.</li>`,
        )
        .join('')}</ul>`,
    );
  }
  parts.push(
    `<p>A mechanism was named for at least one item in every clearing non-market domain: ${section.mechanismCoverage.complete ? 'yes' : 'no'}.</p>`,
    `<ul>${section.mechanismCoverage.domains
      .map((entry) =>
        entry.itemId === null
          ? `<li>${escapeHtml(entry.domain)} — no mechanism was named.</li>`
          : `<li>${escapeHtml(entry.domain)} — ${escapeHtml(entry.itemId)} — ${escapeHtml(entry.mechanism)}.</li>`,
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
    `# Market Desk — Weekly — ${date}`,
    '',
    '- Cadence: weekly',
    `- Date: ${date}`,
    `- Time zone: ${timeZone}`,
    `- Generated: ${artifact.generatedAt ?? '—'}`,
    `- Correction due: ${correctionDue}`,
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
<title>Market Desk — Weekly — ${escapeHtml(date)}</title>
<style>
${DOCUMENT_STYLE}
</style>
</head>
<body>
<header>
<h1>Market Desk — Weekly — ${escapeHtml(date)}</h1>
<ul class="meta">
<li>Cadence: weekly</li>
<li>Date: ${escapeHtml(date)}</li>
<li>Time zone: ${escapeHtml(timeZone)}</li>
<li>Generated: ${escapeHtml(artifact.generatedAt ?? '—')}</li>
<li>Correction due: ${escapeHtml(correctionDue)}</li>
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
      markdown: `${date}-weekly.md`,
      html: `${date}-weekly.html`,
    },
  };
}

function yearlyDiffLines(section) {
  const addedText = section.added.length === 0 ? 'none' : section.added.map((entry) => entry.id).join('; ');
  const removedText =
    section.removed.length === 0 ? 'none' : section.removed.map((entry) => entry.id).join('; ');
  const changedText =
    section.changed.length === 0 ? 'none' : section.changed.map((entry) => entry.id).join('; ');
  const unchangedText = section.unchanged.length === 0 ? 'none' : section.unchanged.join('; ');
  const lines = [
    `From ${showValue(section.fromVersion)} to ${showValue(section.toVersion)}.`,
    '',
    `Added (${section.counts.added}): ${addedText}.`,
    `Removed (${section.counts.removed}): ${removedText}.`,
    `Changed (${section.counts.changed}): ${changedText}.`,
    `Unchanged (${section.counts.unchanged}): ${unchangedText}.`,
  ];
  if (section.changed.length > 0) {
    lines.push(
      '',
      markdownTable(
        ['Entry', 'Previous', 'Current'],
        section.changed.map((entry) => [
          entry.id,
          showValue(entry.before.connection),
          showValue(entry.after.connection),
        ]),
      ),
    );
  }
  return lines;
}

function systemExpectationLine(entry) {
  return `System expectation — holder: the system; basis: ${showValue(entry.basis)}; as of: ${showValue(entry.asOf)}; recorded: ${showValue(entry.recorded)}; expected: ${showValue(entry.expected)}; outcome: ${showValue(entry.outcome)}; matched: ${entry.matched ? 'yes' : 'no'}; scored: no.`;
}

function readerExpectationLine(entry) {
  return `Reader expectation — holder: the reader; basis: ${showValue(entry.basis)}; as of: ${showValue(entry.asOf)}; recorded: ${showValue(entry.recorded)}; expected: ${showValue(entry.proposition)}; confidence: ${showValue(entry.confidence)}; outcome: ${outcomeWord(entry.outcome)}; matched: ${entry.matched ? 'yes' : 'no'}; scored: yes.`;
}

function yearlyCalibrationLines(section) {
  const lines = [section.statement, ''];
  for (const entry of section.systemExpectations.entries) lines.push(`- ${systemExpectationLine(entry)}`);
  for (const entry of section.readerClaims.entries) lines.push(`- ${readerExpectationLine(entry)}`);
  return lines;
}

function yearlySpineLines(section) {
  return [
    section.statement,
    '',
    ...section.mechanisms.map((mechanism, index) => `${index + 1}. ${mechanism}`),
  ];
}

function yearlyLetterLines(section) {
  return [
    `To: ${section.to}. Written by: ${section.writtenBy}.`,
    '',
    `> ${section.text}`,
    '',
    `Next year's focus: ${section.nextYearFocus}`,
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
          `Recorded as ${version.record.kind} ${version.record.id} in state ${version.record.state}; version ${version.version} succeeds ${version.previousVersion}.`,
          `What changed, in the reader's words: ${showValue(version.whatChanged)}`,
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
    `<p>From ${escapeHtml(showValue(section.fromVersion))} to ${escapeHtml(showValue(section.toVersion))}.</p>`,
    `<ul><li>Added (${escapeHtml(showValue(section.counts.added))}): ${escapeHtml(section.added.length === 0 ? 'none' : section.added.map((entry) => entry.id).join('; '))}.</li><li>Removed (${escapeHtml(showValue(section.counts.removed))}): ${escapeHtml(section.removed.length === 0 ? 'none' : section.removed.map((entry) => entry.id).join('; '))}.</li><li>Changed (${escapeHtml(showValue(section.counts.changed))}): ${escapeHtml(section.changed.length === 0 ? 'none' : section.changed.map((entry) => entry.id).join('; '))}.</li><li>Unchanged (${escapeHtml(showValue(section.counts.unchanged))}): ${escapeHtml(section.unchanged.length === 0 ? 'none' : section.unchanged.join('; '))}.</li></ul>`,
  ];
  if (section.changed.length > 0) {
    parts.push(
      htmlTable(
        ['Entry', 'Previous', 'Current'],
        section.changed.map((entry) => [
          entry.id,
          showValue(entry.before.connection),
          showValue(entry.after.connection),
        ]),
      ),
    );
  }
  const version = artifact.frameworkVersion;
  if (version && version.record) {
    parts.push(
      `<p>Recorded as ${escapeHtml(version.record.kind)} ${escapeHtml(version.record.id)} in state ${escapeHtml(version.record.state)}; version ${escapeHtml(showValue(version.version))} succeeds ${escapeHtml(showValue(version.previousVersion))}.</p>`,
      `<p><strong>What changed, in the reader's words:</strong> ${escapeHtml(showValue(version.whatChanged))}</p>`,
    );
  }
  return parts.join('\n');
}

function yearlyCalibrationHtml(section) {
  const items = [
    ...section.systemExpectations.entries.map((entry) => systemExpectationLine(entry)),
    ...section.readerClaims.entries.map((entry) => readerExpectationLine(entry)),
  ];
  return `<p>${escapeHtml(section.statement)}</p><ul>${items
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('')}</ul>`;
}

function yearlySpineHtml(section) {
  return `<p>${escapeHtml(section.statement)}</p><ol>${section.mechanisms
    .map((mechanism) => `<li>${escapeHtml(mechanism)}</li>`)
    .join('')}</ol>`;
}

function yearlyLetterHtml(section) {
  return `<p>To: ${escapeHtml(section.to)}. Written by: ${escapeHtml(section.writtenBy)}.</p><blockquote>${escapeHtml(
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
    `# Market Desk — Yearly — ${date}`,
    '',
    '- Cadence: yearly',
    `- Date: ${date}`,
    `- Time zone: ${timeZone}`,
    `- Generated: ${artifact.generatedAt ?? '—'}`,
    `- Correction due: ${correctionDue}`,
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
<title>Market Desk — Yearly — ${escapeHtml(date)}</title>
<style>
${DOCUMENT_STYLE}
</style>
</head>
<body>
<header>
<h1>Market Desk — Yearly — ${escapeHtml(date)}</h1>
<ul class="meta">
<li>Cadence: yearly</li>
<li>Date: ${escapeHtml(date)}</li>
<li>Time zone: ${escapeHtml(timeZone)}</li>
<li>Generated: ${escapeHtml(artifact.generatedAt ?? '—')}</li>
<li>Correction due: ${escapeHtml(correctionDue)}</li>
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
      markdown: `${date}-yearly.md`,
      html: `${date}-yearly.html`,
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
  return Object.entries(excluded ?? {})
    .filter(([, count]) => count > 0)
    .map(
      ([key, count]) =>
        `${count} ${QUARTERLY_EXCLUDED_LABELS[key] ?? key}${count === 1 ? '' : 's'}`,
    )
    .join('; ');
}

function quarterlyRateText(band) {
  if (band.hitRate === null || band.hitRate === undefined) return '—';
  return `${(band.hitRate * 100).toFixed(1)}%`;
}

function quarterlyScoreText(band) {
  if (band.brierScore === null || band.brierScore === undefined) return '—';
  return band.brierScore.toFixed(3);
}

function quarterlyCountText(values) {
  return values.length === 0 ? 'none' : values.join(', ');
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
        band.label,
        showValue(band.count),
        quarterlyRateText(band),
        quarterlyScoreText(band),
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
      `- ${entry.claimId} — ${showValue(entry.proposition)} — outcome: ${outcomeWord(entry.outcome)} — lesson: ${entry.lessonEmpty ? 'none recorded' : entry.lesson}`,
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
      `- ${entry.claimId} — channel named: ${entry.channelNamed ? 'yes' : 'no'}; falsifier consistent: ${entry.falsifierConsistent ? 'yes' : 'no'}; adequate: ${entry.adequate ? 'yes' : 'no'}; paid: ${entry.paid ? 'yes' : 'no'}.`,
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
        `- ${showValue(entry.name)} — requirement: ${entry.requirement || 'not recorded'} — monthly spend: ${showValue(entry.monthlyUsd)} USD — keep: ${entry.keep ? 'yes' : 'no'}.`,
      );
    }
  }
  lines.push(
    '',
    `Total monthly spend: ${showValue(section.totalMonthlyUsd)} USD.`,
    section.ceilingStatement,
  );
  if (section.missingRequirement.length > 0) {
    lines.push(
      `Not kept for want of a named requirement: ${section.missingRequirement.join('; ')}.`,
    );
  }
  return lines;
}

function quarterlyBiasLines(section) {
  if (section === undefined || typeof section.statement !== 'string') {
    return ['- The bias note was not recorded.'];
  }
  return [section.statement];
}

function quarterlyClaimRecordLines(section) {
  return [
    `- Recorded: ${showValue(section.recorded)}; accepted: ${showValue(section.accepted)}; self-selected: ${section.selfSelected ? 'yes' : 'no'}.`,
  ];
}

function quarterlyExpectationLabel(holder) {
  const value = String(holder ?? '');
  if (/system/i.test(value)) return 'System expectation';
  if (/reader/i.test(value)) return 'Reader expectation';
  if (/fact/i.test(value)) return 'Fact';
  return 'Informed expectation';
}

function quarterlyExpectationLines(section) {
  const lines = [`Entries compared: ${section.entries.length}.`];
  if (section.entries.length === 0) return [...lines, '', '- None was recorded for the quarter.'];
  lines.push('');
  for (const entry of section.entries) {
    lines.push(
      `- ${quarterlyExpectationLabel(entry.holder)} — holder: ${showValue(entry.holder)}; basis: ${showValue(entry.basis)}; as of: ${showTime(entry.asOf)}; recorded: ${showTime(entry.recordedAt)}; expected: ${showValue(entry.expected)}; outcome: ${showValue(entry.outcome)}; matched: ${entry.matched ? 'yes' : 'no'}; scored: ${entry.scored ? 'yes' : 'no'}.`,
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
      band.label,
      showValue(band.count),
      quarterlyRateText(band),
      quarterlyScoreText(band),
    ]),
  )}${excluded.length > 0 ? `<p>Excluded from scoring: ${escapeHtml(excluded)}.</p>` : ''}`;
}

function quarterlyClaimsHtml(entries) {
  const intro = `<p>Claims resolved in the quarter: ${escapeHtml(String(entries.length))}.</p>`;
  if (entries.length === 0) return `${intro}<p>No claim settled in the quarter.</p>`;
  return `${intro}<ul>${entries
    .map(
      (entry) =>
        `<li>${escapeHtml(entry.claimId)} — ${escapeHtml(showValue(entry.proposition))} — outcome: ${escapeHtml(outcomeWord(entry.outcome))} — lesson: ${escapeHtml(entry.lessonEmpty ? 'none recorded' : entry.lesson)}</li>`,
    )
    .join('')}</ul>`;
}

function quarterlyAuditHtml(entries) {
  const intro = `<p>Judgement audit entries: ${escapeHtml(String(entries.length))}.</p>`;
  if (entries.length === 0) return `${intro}<p>No claim was audited in the quarter.</p>`;
  return `${intro}<ul>${entries
    .map(
      (entry) =>
        `<li>${escapeHtml(entry.claimId)} — channel named: ${entry.channelNamed ? 'yes' : 'no'}; falsifier consistent: ${entry.falsifierConsistent ? 'yes' : 'no'}; adequate: ${entry.adequate ? 'yes' : 'no'}; paid: ${entry.paid ? 'yes' : 'no'}.</li>`,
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
              `<li>${escapeHtml(showValue(entry.name))} — requirement: ${escapeHtml(entry.requirement || 'not recorded')} — monthly spend: ${escapeHtml(showValue(entry.monthlyUsd))} USD — keep: ${entry.keep ? 'yes' : 'no'}.</li>`,
          )
          .join('');
  const missing =
    section.missingRequirement.length > 0
      ? `<p>Not kept for want of a named requirement: ${escapeHtml(section.missingRequirement.join('; '))}.</p>`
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
  return `<ul><li>Recorded: ${escapeHtml(showValue(section.recorded))}; accepted: ${escapeHtml(showValue(section.accepted))}; self-selected: ${section.selfSelected ? 'yes' : 'no'}.</li></ul>`;
}

function quarterlyExpectationHtml(section) {
  const intro = `<p>Entries compared: ${escapeHtml(String(section.entries.length))}.</p>`;
  if (section.entries.length === 0) {
    return `${intro}<p>None was recorded for the quarter.</p>`;
  }
  const items = section.entries
    .map(
      (entry) =>
        `<li>${escapeHtml(quarterlyExpectationLabel(entry.holder))} — holder: ${escapeHtml(showValue(entry.holder))}; basis: ${escapeHtml(showValue(entry.basis))}; as of: ${escapeHtml(showTime(entry.asOf))}; recorded: ${escapeHtml(showTime(entry.recordedAt))}; expected: ${escapeHtml(showValue(entry.expected))}; outcome: ${escapeHtml(showValue(entry.outcome))}; matched: ${entry.matched ? 'yes' : 'no'}; scored: ${entry.scored ? 'yes' : 'no'}.</li>`,
    )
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
    `# Market Desk — Quarterly — ${date}`,
    '',
    '- Cadence: quarterly',
    `- Date: ${date}`,
    `- Time zone: ${timeZone}`,
    `- Generated: ${artifact.generatedAt ?? '—'}`,
    `- Correction due: ${correctionDue}`,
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
<title>Market Desk — Quarterly — ${escapeHtml(date)}</title>
<style>
${DOCUMENT_STYLE}
</style>
</head>
<body>
<header>
<h1>Market Desk — Quarterly — ${escapeHtml(date)}</h1>
<ul class="meta">
<li>Cadence: quarterly</li>
<li>Date: ${escapeHtml(date)}</li>
<li>Time zone: ${escapeHtml(timeZone)}</li>
<li>Generated: ${escapeHtml(artifact.generatedAt ?? '—')}</li>
<li>Correction due: ${escapeHtml(correctionDue)}</li>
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
      markdown: `${date}-quarterly.md`,
      html: `${date}-quarterly.html`,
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
      `only the daily, weekly, monthly, yearly and quarterly artifacts are rendered, saw ${String(artifact.cadence)}`,
    );
  }
  const date = artifact.date;
  const timeZone = artifact.timeZone ?? DECLARED_TIME_ZONE;
  const measures = artifact.marketSummary.map((row) => row.instrument);

  const markdownLines = [
    `# Market Desk — Daily — ${date}`,
    '',
    '- Cadence: daily',
    `- Date: ${date}`,
    `- Time zone: ${timeZone}`,
    `- Generated: ${artifact.generatedAt ?? '—'}`,
    `- Correction due: ${Array.isArray(artifact.corrections) && artifact.corrections.length > 0 ? date : 'none'}`,
    '',
    'Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.',
    '',
    '## Market summary',
    '',
    `Cleared the bar: ${artifact.clearedBarCount}.`,
    '',
    markdownTable(
      [
        'Instrument',
        'Status',
        'Value',
        'Source',
        'Published (Asia/Shanghai)',
        'As of (Asia/Shanghai)',
      ],
      marketRows(artifact),
    ),
  ];
  if (artifact.carry) {
    markdownLines.push(
      '',
      `Carry queue: ${artifact.carry.count} item(s) carried from this run (cap five); further qualifying items are deferred to a later run.`,
      ...artifact.carry.items.map((id) => `- ${id}`),
    );
  }
  if (artifact.expectationNote) {
    markdownLines.push('', artifact.expectationNote);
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
  markdownLines.push('', '## Claims settled since the previous run', '');
  markdownLines.push(...listOrNone(artifact.claimsSettled, claimText));
  markdownLines.push('', '## Claim invitation', '', artifact.claimInvitation ?? '—');
  markdownLines.push(...correctionsMarkdown(artifact.corrections));

  const markdown = `${markdownLines.join('\n')}\n`;

  const summaryRows = marketRows(artifact)
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row[0])}</td><td class="${statusClass(row[1])}">${escapeHtml(
          row[1],
        )}</td><td>${escapeHtml(row[2])}</td><td>${escapeHtml(row[3])}</td><td>${escapeHtml(
          row[4],
        )}</td><td>${escapeHtml(row[5])}</td></tr>`,
    )
    .join('');

  const carryHtml = artifact.carry
    ? `<p><strong>Carry queue:</strong> ${artifact.carry.count} item(s) carried from this run (cap five); further qualifying items are deferred to a later run.</p>`
    : '';
  const expectationHtml = artifact.expectationNote
    ? `<p>${escapeHtml(artifact.expectationNote)}</p>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Market Desk — Daily — ${escapeHtml(date)}</title>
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
ul { padding-left: 1.3rem; }
li { margin: 0.25rem 0; }
.status-ok { color: var(--ok); }
.status-warn { color: var(--warn); }
.status-dim { color: var(--dim); }
</style>
</head>
<body>
<header>
<h1>Market Desk — Daily — ${escapeHtml(date)}</h1>
<ul class="meta">
<li>Cadence: daily</li>
<li>Date: ${escapeHtml(date)}</li>
<li>Time zone: ${escapeHtml(timeZone)}</li>
<li>Generated: ${escapeHtml(artifact.generatedAt ?? '—')}</li>
<li>Correction due: ${Array.isArray(artifact.corrections) && artifact.corrections.length > 0 ? escapeHtml(date) : 'none'}</li>
</ul>
<p class="framing">Decision support only, not advice. Uncertainty is stated; conflicting reports are shown side by side.</p>
</header>
<main>
<section>
<h2>Market summary</h2>
<p>Cleared the bar: ${escapeHtml(artifact.clearedBarCount)}.</p>
<table><thead><tr><th>Instrument</th><th>Status</th><th>Value</th><th>Source</th><th>Published (Asia/Shanghai)</th><th>As of (Asia/Shanghai)</th></tr></thead><tbody>${summaryRows}</tbody></table>
${carryHtml}${expectationHtml}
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
<ul>${[...(artifact.retries ?? []), ...(artifact.rehearsals ?? [])]
    .map((entry) => `<li>${escapeHtml(entry)}</li>`)
    .join('')}</ul>
</section>
<section>
<h2>Claims settled since the previous run</h2>
<ul>${(artifact.claimsSettled ?? [])
    .map((entry) => `<li>${escapeHtml(claimText(entry))}</li>`)
    .join('')}</ul>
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
      markdown: `${date}-daily.md`,
      html: `${date}-daily.html`,
    },
  };
}

function archiveEntryAnchor(entry, defaultOpen) {
  const id = `artifact-${entry.date}-${entry.cadence}`;
  const defaultAttr = defaultOpen ? ' data-default-open="true"' : '';
  return `<li><a id="${escapeHtml(id)}" href="${escapeHtml(entry.htmlPath)}"${defaultAttr}>${escapeHtml(
    entry.title,
  )}</a> — <a href="${escapeHtml(entry.markdownPath)}">Markdown</a></li>`;
}

/**
 * The date-addressable archive: every entry carries
 * `id="artifact-<date>-<cadence>"`, and the archive opens on the most recent
 * daily entry (FR-28).
 */
export function renderArchive({ entries } = {}) {
  const list = Array.isArray(entries) ? [...entries] : [];
  const sorted = list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const dailyEntries = sorted.filter((entry) => entry.cadence === 'daily');
  const openEntry =
    dailyEntries.length === 0
      ? null
      : dailyEntries.reduce((latest, entry) =>
          String(entry.date) > String(latest.date) ? entry : latest,
        );

  const markdownLines = ['# Market Desk — Archive', '', 'Entries by date:', ''];
  for (const entry of [...sorted].reverse()) {
    const opened = openEntry !== null && entry === openEntry ? ' (opens by default)' : '';
    markdownLines.push(
      `- ${entry.date} — ${entry.title} — [Markdown](${entry.markdownPath}) — [HTML](${entry.htmlPath})${opened}`,
    );
  }
  if (openEntry !== null) {
    markdownLines.push('', `The archive opens on the most recent daily, ${openEntry.date}.`);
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
    ? `<p><a data-default-open="true" href="${escapeHtml(openEntry.htmlPath)}">Open the most recent daily (${escapeHtml(openEntry.date)})</a></p>`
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
