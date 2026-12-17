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

/** A bounded, exception-safe rendering of a caller value for diagnostics. */
function boundedDiagnostic(value, limit = 120) {
  const text = String(value ?? '');
  return text.length <= limit ? text : `[${text.length} chars]`;
}

const STATUS_CLASSES = ['status-ok', 'status-warn', 'status-dim'];
const ALLOWED_STATUS_CLASSES = new Set(['status', ...STATUS_CLASSES]);

// The HTML5 named character references that can spell a URL or a class name.
const NAMED_ENTITIES = Object.freeze({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  sol: '/', colon: ':', period: '.', quest: '?', equals: '=', num: '#',
  semi: ';', comma: ',', lpar: '(', rpar: ')', lbrack: '[', rbrack: ']',
  bsol: '\\', nbsp: '\u00a0', NewLine: '\n', Tab: '\t',
  hyphen: '-', dash: '-', percnt: '%', plus: '+', commat: '@',
});

/** A code point rendered safely: an out-of-range reference becomes U+FFFD. */
function codePointValue(codePoint) {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return '\uFFFD';
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return '\uFFFD';
  return String.fromCodePoint(codePoint);
}

/** Decode HTML character references so an entity-encoded value cannot bypass a check. */
function decodeEntities(value) {
  return String(value)
    // Browsers decode numeric references without the trailing semicolon in
    // attribute values, so the gate must too (B-3).
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => codePointValue(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, decimal) => codePointValue(Number(decimal)))
    .replace(/&([a-z][a-z0-9]*);/gi, (match, name) =>
      Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : match,
    );
}

/** Whether the document contains a numeric character reference out of range. */
function hasInvalidCharacterReference(text) {
  for (const match of String(text).matchAll(/&#(x[0-9a-f]+|\d+);?/gi)) {
    const codePoint = match[1][0].toLowerCase() === 'x'
      ? Number.parseInt(match[1].slice(1), 16)
      : Number(match[1]);
    if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return true;
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) return true;
  }
  return false;
}

/** Decode CSS escapes (e.g. `\2f` for `/`) so they cannot spell a URL/import. */
function decodeCssEscapes(text) {
  return String(text)
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex) => codePointValue(Number.parseInt(hex, 16)))
    .replace(/\\(.)/g, (_, character) => character);
}

/** The decoded values of one attribute in any quoting style. */
function attributeValues(text, name) {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'gi');
  const values = [];
  for (const match of text.matchAll(pattern)) {
    values.push(decodeEntities(match[1] ?? match[2] ?? match[3] ?? ''));
  }
  return values;
}

/** Whether a navigation target is safe: http/https or a relative value only. */
function isSafeNavigation(value) {
  const url = decodeEntities(value).trim();
  if (url === '') return true;
  if (/^https?:\/\//i.test(url)) return true;
  if (/^\/(?!\/)/.test(url) || /^(?:\.\/|\.\.\/|#)/.test(url)) return true;
  if (/^[a-zA-Z0-9._~][a-zA-Z0-9._~\/-]*$/.test(url) && !url.includes(':')) return true;
  return false;
}

/** A `<base href>` must stay relative: an external base redirects every link. */
function isSafeBase(value) {
  const url = decodeEntities(value).trim();
  if (url === '') return true;
  return !/(?:https?:)?\/\//i.test(url) && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url);
}

/**
 * Whether an asset attribute value is unsafe: a network reference (http(s)://,
 * //host or any scheme://) or an active/content scheme a browser would load or
 * execute (javascript:, data:, vbscript:, file:).
 */
function isNetworkAsset(value) {
  const text = String(value);
  if (/(?:https?:)?\/\//i.test(text)) return true;
  if (/^\s*[a-z][a-z0-9+.-]*:\/\//i.test(text)) return true;
  return /\b(?:javascript|data|vbscript|file):/i.test(text);
}

function checkHtml(text) {
  const problems = [];

  if (!/<!doctype\s+html>/i.test(text)) problems.push('missing-doctype');
  if (!/<html[\s>]/i.test(text)) problems.push('missing-html');
  const styleCount = (text.match(/<style\b/gi) ?? []).length;
  if (styleCount !== 1) problems.push(`style-count (${styleCount})`);
  if (!/<title>[\s\S]*?\S[\s\S]*?<\/title>/i.test(text)) problems.push('missing-title');
  if (!/<header\b/i.test(text)) problems.push('missing-header-panel');
  if (!/<section\b/i.test(text)) problems.push('missing-section-panel');

  if (hasInvalidCharacterReference(text)) problems.push('invalid-character-reference');
  const cssText = decodeCssEscapes(text);
  if (/<link\b/i.test(text)) problems.push('external-stylesheet');
  if (/<script\b/i.test(text)) problems.push('external-script');
  if (/@import\b/i.test(cssText)) problems.push('external-stylesheet');
  if (/<iframe\b/i.test(text)) problems.push('external-asset');

  // Every way an external asset can be referenced: src/srcset/poster/background
  // (including <video>/<audio>/<source>/<embed>/<img srcset>), an <object>'s
  // data, and a CSS url() — with entity decoding so an encoded value cannot
  // bypass the check.
  for (const attribute of ['src', 'srcset', 'poster', 'background', 'data']) {
    if (attributeValues(text, attribute).some(isNetworkAsset)) {
      problems.push('external-asset');
      break;
    }
  }
  const urlValues = [
    ...cssText.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\)/gi),
  ].map((match) => decodeEntities(match[1] ?? match[2] ?? match[3] ?? ''));
  if (urlValues.some(isNetworkAsset)) problems.push('external-asset');

  // SVG elements that fetch: a network/active href or xlink:href on <image>,
  // <use> or <feImage> is an external asset even though it is not a src
  // attribute (NEW-34/B-3).
  for (const tag of text.matchAll(/<(?:image|use|feimage)\b[^>]*>/gi)) {
    if (['href', 'xlink:href'].some((name) => attributeValues(tag[0], name).some(isNetworkAsset))) {
      problems.push('external-asset');
      break;
    }
  }

  // Navigation attributes follow the same scheme rules as content links: a
  // javascript:/data:/vbscript:/file: or protocol-relative target is unsafe,
  // and an external <base> would redirect every relative link (C-12).
  for (const tag of text.matchAll(/<a\b[^>]*>/gi)) {
    if (['href', 'xlink:href'].some((name) => attributeValues(tag[0], name).some((value) => !isSafeNavigation(value)))) {
      problems.push('unsafe-navigation');
      break;
    }
  }
  for (const tag of text.matchAll(/<base\b[^>]*>/gi)) {
    if (attributeValues(tag[0], 'href').some((value) => !isSafeBase(value))) {
      problems.push('unsafe-base');
      break;
    }
  }
  for (const tag of text.matchAll(/<form\b[^>]*>/gi)) {
    // A form action submits data: an external/network action is a leak, so only
    // a relative action is allowed (C-12).
    if (attributeValues(tag[0], 'action').some((value) => !isSafeBase(value))) {
      problems.push('unsafe-navigation');
      break;
    }
  }

  // A meta refresh that navigates to a network/active URL is an external load.
  for (const tag of text.matchAll(/<meta\b[^>]*>/gi)) {
    const httpEquiv = attributeValues(tag[0], 'http-equiv').join(' ').toLowerCase();
    if (!httpEquiv.includes('refresh')) continue;
    const content = attributeValues(tag[0], 'content').join(' ');
    if (/\burl\s*=/i.test(content) && isNetworkAsset(decodeEntities(content))) {
      problems.push('external-asset');
      break;
    }
  }

  const used = [...text.matchAll(/class\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/gi)]
    .flatMap((match) =>
      decodeEntities(match[1] ?? match[2] ?? match[3] ?? '').split(/\s+/),
    )
    .filter((name) => /^status(?:-|$)/.test(name));
  for (const name of used) {
    if (!ALLOWED_STATUS_CLASSES.has(name)) problems.push(`unknown-status-class (${boundedDiagnostic(name)})`);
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
