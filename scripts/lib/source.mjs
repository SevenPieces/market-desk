/**
 * Market Desk — the one shared source/label validator (ADV7-1, ADV7-3).
 *
 * A real source is trimmed non-empty text, does not start with a dash
 * (`—`, `–`, `-`, even glued to a word or URL), and is not a placeholder word
 * or punctuation/bracket/case variant of one (`N/A`, `N.A.`, `(n/a)`,
 * `N/A.`, `none`, `unknown`, `TBD`, `no source`, ...). Ordinary names such as
 * `Example Market Data`, `N/A Corp` or `Example Wire (research)` stay valid.
 * One rule for builders, renderer and the static gate.
 */

const PLACEHOLDER_WORDS = new Set([
  'na',
  'n/a',
  'n.a',
  'none',
  'null',
  'nil',
  'unknown',
  'tbd',
  'todo',
  'placeholder',
  'not available',
  'no source',
  'missing',
  'not recorded',
  'unavailable',
]);

function normalizePlaceholder(value) {
  let text = String(value ?? '').trim().toLowerCase();
  if (text.length === 0) return '';
  text = text.replace(/^[([{"']+/, '').replace(/[)\]}"',;:!?.]+$/g, '');
  text = text.replace(/\./g, '');
  text = text.replace(/[\s-]+/g, ' ').trim();
  return text;
}

/** Whether a token/text is a placeholder word or a punctuation/bracket variant. */
export function isPlaceholderText(value) {
  if (typeof value !== 'string') return false;
  if (value.trim().length === 0) return false;
  const normalized = normalizePlaceholder(value);
  if (normalized.length === 0) return true;
  if (/^[—–-]+$/.test(normalized)) return true;
  return PLACEHOLDER_WORDS.has(normalized);
}

/** Whether text starts with a dash, even glued to a word or URL. */
export function isDashLeading(value) {
  return typeof value === 'string' && /^[—–-]/.test(value.trim());
}

/** The one real-source rule shared by builders, renderer and gate. */
export function isRealSource(value) {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  if (text.length === 0) return false;
  if (isDashLeading(text)) return false;
  return !isPlaceholderText(text);
}

/**
 * Validate the undelimited policy-rate head tokens `<label> ... <level>`:
 * at least two tokens, a digit somewhere, no leading dash, no placeholder
 * token (dash punctuation inside a wordy label is allowed), and no dash token
 * adjacent to a digit. Returns null when valid, else a short reason.
 */
export function policyRateHeadIssue(tokens) {
  if (!Array.isArray(tokens) || tokens.length < 2) return 'needs a label and level';
  if (/^[—–-]/.test(String(tokens[0] ?? ''))) return 'label must not start with a dash';
  const joined = tokens.join(' ');
  if (/\bnot\s+available\b|\bno\s+source\b/i.test(joined)) return 'contains a placeholder';
  if (!tokens.some((token) => /[0-9]/.test(token))) return 'level must contain a digit';
  for (let index = 0; index < tokens.length; index += 1) {
    const token = String(tokens[index] ?? '');
    const previous = String(tokens[index - 1] ?? '');
    const next = String(tokens[index + 1] ?? '');
    const dashOnly = /^[—–-]+$/.test(token);
    if (dashOnly) {
      if (index === 0) return 'label must not start with a dash';
      if (index === tokens.length - 1) return 'contains a placeholder';
      if (/[0-9]/.test(previous) || /[0-9]/.test(next)) {
        return 'dash must not sit next to a digit';
      }
      continue;
    }
    if (/^[—–-]/.test(token)) return 'contains a dash-leading token';
    if (/[—–-]/.test(token)) {
      // Hyphenated words ("US 10-year yield") stay valid; a dash glued next to
      // a digit ("4.50—per") or adjacent to a digit token is refused.
      if (/[0-9][—–]|[—–][0-9]/.test(token)) return 'dash must not sit next to a digit';
      if (/[0-9]/.test(previous) || /[0-9]/.test(next)) {
        return 'dash must not sit next to a digit';
      }
      continue;
    }
    if (isPlaceholderText(token)) return 'contains a placeholder';
  }
  return null;
}
