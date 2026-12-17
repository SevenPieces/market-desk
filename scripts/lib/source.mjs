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
  if (PLACEHOLDER_WORDS.has(normalized)) return true;
  // Also test the canonical punctuation-split form so glued variants
  // ("not.recorded", "no.source", "not_recorded", "not,recorded", "not/recorded",
  // "not:recorded", "not;recorded", "not\\recorded", "not—recorded",
  // "not–recorded", "(not.recorded)", "NOT.RECORDED", "not..recorded",
  // "not, recorded", "not.recorded.") are placeholder sources too.
  const canonical = canonicalPlaceholderToken(value);
  if (canonical.length > 0 && PLACEHOLDER_WORDS.has(canonical)) return true;
  // A leading N/A variant followed by a numeric token ("NA 2", "N.A. 2") is a
  // placeholder, matching the gate's outlet digit guard.
  const tokens = value.trim().split(/\s+/);
  if (tokens.length >= 2) {
    const firstNormalized = normalizePlaceholder(tokens[0]);
    if (/^(?:na|n\/?a)$/i.test(firstNormalized) && /^[0-9]/.test(tokens[1])) return true;
  }
  return false;
}

const MULTI_WORD_PLACEHOLDERS = [...PLACEHOLDER_WORDS].filter((word) => word.includes(' '));

/**
 * The shared placeholder-token check for a head/label token list: a token that
 * is a placeholder word or punctuation/bracket/case variant, or a multi-word
 * placeholder phrase ("not recorded", "not available", "no source") split over
 * adjacent tokens (punctuation and extra whitespace tolerated). Interior dash
 * punctuation (e.g. "US — cash 4.50") is allowed; a leading/trailing dash token
 * is a placeholder. Returns null when clean, else a short reason.
 */
export function containsPlaceholderToken(tokens, { allowNamedPrefix = false } = {}) {
  if (!Array.isArray(tokens)) return null;
  const list = tokens.map((token) => String(token ?? '')).filter((token) => token.length > 0);
  // Canonicalize punctuation glued inside a token to spaces so variants like
  // "not.recorded", "not,recorded", "not/recorded", "no.source", "not_recorded"
  // and "not-recorded" become the placeholder phrase words.
  const namedPrefixAllowed =
    allowNamedPrefix &&
    list.length > 1 &&
    /^(?:na|n\/?a)$/i.test(normalizePlaceholder(list[0])) &&
    /^[A-Za-z]/.test(list[1]) &&
    !/[0-9]/.test(list[1]);
  const canonical = list
    .map((token) => canonicalPlaceholderToken(token))
    .filter((word) => word.length > 0);
  for (let index = 0; index < canonical.length; index += 1) {
    if (namedPrefixAllowed && index === 0) continue;
    if (PLACEHOLDER_WORDS.has(canonical[index])) return 'contains a placeholder';
  }
  const canonicalWords = canonical.flatMap((word) => word.split(' ').filter((part) => part.length > 0));
  const maxWords = MULTI_WORD_PLACEHOLDERS.reduce(
    (longest, phrase) => Math.max(longest, phrase.split(' ').length),
    1,
  );
  for (let start = 0; start < canonicalWords.length; start += 1) {
    for (let length = 2; length <= maxWords && start + length <= canonicalWords.length; length += 1) {
      const candidate = canonicalWords.slice(start, start + length).join(' ');
      if (MULTI_WORD_PLACEHOLDERS.includes(candidate)) return 'contains a placeholder';
    }
  }
  for (let index = 0; index < list.length; index += 1) {
    const token = list[index];
    if (!isPlaceholderText(token)) continue;
    // A dash token inside a label is punctuation ("US — cash 4.50"); leading
    // or trailing dash placeholders are refused.
    if (/^[—–-]+$/.test(token) && index > 0 && index < list.length - 1) continue;
    // Outlet labels may be a named organisation starting with a punctuation
    // variant of N/A ("N.A. Corp", "N/A Corp"); allow that only as the first
    // token of a multi-token label followed by an ordinary non-numeric word.
    if (namedPrefixAllowed && index === 0) continue;
    return 'contains a placeholder';
  }
  return null;
}

function canonicalPlaceholderToken(token) {
  return normalizePlaceholder(String(token ?? '').replace(/[.,;:_/\\—–]+/g, ' '));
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
  const phraseIssue = containsPlaceholderToken(tokens);
  if (phraseIssue !== null) return phraseIssue;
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
