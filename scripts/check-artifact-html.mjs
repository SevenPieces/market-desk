#!/usr/bin/env node
/**
 * Market Desk — the shared static validator for rendered HTML artifacts
 * (design FR-28, NFR-8, NFR-10, C-4; reference/output-contract.md
 * "Presentation").
 *
 *   node scripts/check-artifact-html.mjs --check <file...>
 *
 * Prints one line per file (`OK <path>` or `FAIL <path>: <rule>[; <rule>...]`).
 * Exit 0 when every file conforms, 1 when any file fails, and 2 on a usage
 * error. A refusal is never a pass.
 *
 * It asserts the presentation contract only: one self-contained HTML document
 * with an inline `<style>` and no external asset or script, a non-empty title,
 * a `<header>` and at least one `<section>` panel, the six presentation tokens
 * the output contract names (`--bg`, `--panel`, `--fg`, `--dim`, `--ok`,
 * `--warn`) defined in the inline CSS, and — when a `status...` class is used
 * in any attribute quoting style — that only the three allowed status classes
 * appear and all three are defined in the inline CSS. Content is the Markdown
 * gate's concern.
 */
import fs from 'node:fs';

const STATUS_CLASSES = ['status-ok', 'status-warn', 'status-dim'];
const ALLOWED_STATUS_CLASSES = new Set(['status', ...STATUS_CLASSES]);

function checkHtml(text) {
  const problems = [];

  if (!/<!doctype\s+html>/i.test(text)) problems.push('missing-doctype');
  if (!/<html[\s>]/i.test(text)) problems.push('missing-html');
  const styleCount = (text.match(/<style\b/gi) ?? []).length;
  if (styleCount !== 1) problems.push(`style-count (${styleCount})`);
  if (!/<title>[\s\S]*?\S[\s\S]*?<\/title>/i.test(text)) problems.push('missing-title');
  if (!/<header\b/i.test(text)) problems.push('missing-header-panel');
  if (!/<section\b/i.test(text)) problems.push('missing-section-panel');

  if (/<link\b/i.test(text)) problems.push('external-stylesheet');
  if (/<script\b/i.test(text)) problems.push('external-script');
  if (/@import\b/i.test(text)) problems.push('external-stylesheet');
  if (/<iframe\b/i.test(text)) problems.push('external-asset');
  if (/<img\b[^>]*\bsrc\s*=\s*["']?\s*(?:https?:|\/\/)/i.test(text)) {
    problems.push('external-asset');
  }
  if (/\burl\(\s*["']?\s*(?:https?:|\/\/)/i.test(text)) problems.push('external-asset');

  const used = [...text.matchAll(/class\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/gi)]
    .flatMap((match) => (match[1] ?? match[2] ?? match[3] ?? '').split(/\s+/))
    .filter((name) => /^status(?:-|$)/.test(name));
  for (const name of used) {
    if (!ALLOWED_STATUS_CLASSES.has(name)) problems.push(`unknown-status-class (${name})`);
  }
  if (used.length > 0) {
    for (const required of STATUS_CLASSES) {
      if (!new RegExp(`\\.${required}(?![\\w-])`).test(text)) {
        problems.push(`status-class-undefined (${required})`);
      }
    }
  }

  for (const token of ['--bg', '--panel', '--fg', '--dim', '--ok', '--warn']) {
    if (!new RegExp(`${token}\\s*:`).test(text)) problems.push(`missing-token (${token})`);
  }

  return problems;
}

function main(argv) {
  if (argv.length < 2 || argv[0] !== '--check') {
    console.error('usage: node scripts/check-artifact-html.mjs --check <file...>');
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
    const problems = checkHtml(text);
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
