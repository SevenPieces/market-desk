/**
 * Market Desk — the one shared source/label validator (ADV7-1, ADV7-3, 2b-12).
 *
 * A real source is trimmed non-empty text, does not start with a dash (`—`,
 * `–`, `-`, even glued to a word or URL), and contains no placeholder token or
 * multi-word placeholder phrase anywhere (including punctuation-glued, em/en
 * dash, underscore, slash, colon, semicolon, backslash and case variants).
 * The one NA-prefix carve-out is a named organisation (`NA Corp`, `N.A. Corp`,
 * `NA École`, `NA & Co`, `NA Corp2`): a leading N/A variant is allowed only
 * when the next token is a non-numeric, non-dash, non-placeholder word/symbol
 * token; standalone `NA`/`N.A.`/`N/A` and a leading N/A variant followed by a
 * numeric token (`NA 2`, `NA - 2`, `NA — 2`, `NA—2`, `NA.2`, `NA;2`,
 * `(N.A.) 2`, `NA 2 Corp`) are refused everywhere.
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
  'n a',
]);

const MULTI_WORD_PLACEHOLDERS = [...PLACEHOLDER_WORDS].filter((word) => word.includes(' '));

function normalizePlaceholder(value) {
  let text = String(value ?? '').trim().toLowerCase();
  if (text.length === 0) return '';
  text = text.replace(/^[([{"']+/, '').replace(/[)\]}"',;:!?.]+$/g, '');
  text = text.replace(/\./g, '');
  text = text.replace(/[\s-]+/g, ' ').trim();
  return text;
}

function canonicalPlaceholderToken(token) {
  return normalizePlaceholder(String(token ?? '').replace(/[.,;:_/\\—–]+/g, ' '));
}

/** A contiguous NA+digit token or NA variant immediately followed by a number. */
function isNaNumberContiguous(value) {
  const words = canonicalPlaceholderToken(value)
    .split(' ')
    .map((word) => word.replace(/[^a-z0-9]/g, ''))
    .filter((word) => word.length > 0);
  if (words.length === 0) return false;
  if (/^na[0-9]/.test(words[0])) return true;
  if (words[0] === 'na' && words[1] && /^[0-9]/.test(words[1])) return true;
  if (words[0] === 'n' && words[1] && /^a[0-9]/.test(words[1])) return true;
  if (words[0] === 'n' && words[1] === 'a' && words[2] && /^[0-9]/.test(words[2])) return true;
  return false;
}

/** A single token/text is itself a placeholder word or punctuation variant. */
function isPlaceholderTokenBasic(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  const normalized = normalizePlaceholder(trimmed);
  if (normalized.length === 0) return true;
  if (/^[—–-]+$/.test(normalized)) return true;
  if (PLACEHOLDER_WORDS.has(normalized)) return true;
  if (isNaNumberContiguous(trimmed)) return true;
  const canonical = canonicalPlaceholderToken(trimmed);
  if (canonical.length > 0 && PLACEHOLDER_WORDS.has(canonical)) return true;
  return false;
}

/** Detect a leading N/A variant and its remainder (raw/canonical tokens). */
function leadingNaState(rawTokens) {
  if (!Array.isArray(rawTokens) || rawTokens.length === 0) {
    return { variant: false, remainder: [] };
  }
  const first = String(rawTokens[0] ?? '');
  const firstNormalized = normalizePlaceholder(first);
  if (/^(?:na|n\/a)$/i.test(firstNormalized)) {
    return { variant: true, remainder: rawTokens.slice(1) };
  }
  const firstWords = canonicalPlaceholderToken(first).split(' ').filter(Boolean);
  if (firstWords[0] === 'na') {
    return { variant: true, remainder: [...firstWords.slice(1), ...rawTokens.slice(1)] };
  }
  if (firstWords.length >= 2 && firstWords[0] === 'n' && firstWords[1] === 'a') {
    return { variant: true, remainder: [...firstWords.slice(2), ...rawTokens.slice(1)] };
  }
  return { variant: false, remainder: rawTokens };
}

/** Exception-safe token text; null means the token could not be coerced. */
function safeTokenText(token) {
  if (typeof token === 'string') return token;
  if (token === null || token === undefined) return '';
  try {
    return String(token);
  } catch {
    return null;
  }
}

/**
 * The shared placeholder-token check for a token list. With allowNamedPrefix
 * (source validation) the unified NA-prefix carve-out is honoured; without it
 * (heads: policy-rate/range Context) a leading NA token is a placeholder.
 */
export function containsPlaceholderToken(tokens, { allowNamedPrefix = false } = {}) {
  if (!Array.isArray(tokens)) return null;
  const list = [];
  for (const token of tokens) {
    const text = safeTokenText(token);
    if (text === null) return 'contains a placeholder';
    if (text.length > 0) list.push(text);
  }
  if (list.length === 0) return null;

  let namedPrefixAllowed = false;
  let remainder = null;
  if (allowNamedPrefix) {
    const na = leadingNaState(list);
    if (na.variant) {
      remainder = na.remainder;
      if (remainder.length === 0) return 'contains a placeholder';
      const nextToken = String(remainder[0] ?? '');
      const nextWords = canonicalPlaceholderToken(nextToken).split(' ').filter(Boolean);
      if (nextWords.length === 0) return 'contains a placeholder';
      const nextWord = nextWords[0];
      if (
        /^[0-9]/.test(nextWord) ||
        /^[—–-]/.test(nextWord) ||
        isPlaceholderTokenBasic(nextWord)
      ) {
        return 'contains a placeholder';
      }
      namedPrefixAllowed = true;
    }
  }

  if (namedPrefixAllowed) {
    for (const token of remainder) {
      if (token.length === 0) continue;
      if (/^[—–-]+$/.test(token)) continue;
      if (/^[()[\]{}"'.,;:!?&/\\|]+$/.test(token) && list.length > 1) continue;
      if (isPlaceholderTokenBasic(token)) return 'contains a placeholder';
    }
  }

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
    // The allowed leading NA-variant carve-out may canonicalize to the pair
    // 'n a'; skip that leading window only when the carve-out is active.
    if (namedPrefixAllowed && start === 0) continue;
    for (
      let length = 2;
      length <= maxWords && start + length <= canonicalWords.length;
      length += 1
    ) {
      const candidate = canonicalWords.slice(start, start + length).join(' ');
      if (MULTI_WORD_PLACEHOLDERS.includes(candidate)) return 'contains a placeholder';
    }
  }
  for (let index = 0; index < list.length; index += 1) {
    if (namedPrefixAllowed && index === 0) continue;
    const token = list[index];
    if (!isPlaceholderTokenBasic(token)) continue;
    // A dash or bracket/punctuation token inside a label is punctuation
    // ("US — cash 4.50", "Desk ) — primary note"); leading/trailing dash
    // placeholders are refused.
    if (/^[—–-]+$/.test(token) && index > 0 && index < list.length - 1) continue;
    if (
      allowNamedPrefix &&
      /^[()[\]{}"'.,;:!?&/\\|]+$/.test(token) &&
      list.length > 1
    ) {
      continue;
    }
    return 'contains a placeholder';
  }
  return null;
}

/** Whether text starts with a dash, even glued to a word or URL. */
export function isDashLeading(value) {
  return typeof value === 'string' && /^[—–-]/.test(value.trim());
}

/**
 * Whether text is a placeholder phrase or carries any placeholder token or
 * multi-word placeholder phrase anywhere (the unified source rule; the NA
 * named-organisation prefix carve-out is honoured).
 */
export function isPlaceholderText(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  if (isPlaceholderTokenBasic(trimmed)) return true;
  const tokens = trimmed.split(/\s+/).filter((token) => token.length > 0);
  return containsPlaceholderToken(tokens, { allowNamedPrefix: true }) !== null;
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
  const firstText = safeTokenText(tokens[0]);
  if (firstText === null) return 'contains a placeholder';
  if (/^[—–-]/.test(firstText)) return 'label must not start with a dash';
  const phraseIssue = containsPlaceholderToken(tokens);
  if (phraseIssue !== null) return phraseIssue;
  let hasDigit = false;
  for (const rawToken of tokens) {
    const text = safeTokenText(rawToken);
    if (text === null) return 'contains a placeholder';
    if (/[0-9]/.test(text)) hasDigit = true;
  }
  if (!hasDigit) return 'level must contain a digit';
  for (let index = 0; index < tokens.length; index += 1) {
    const token = safeTokenText(tokens[index]);
    const previous = safeTokenText(tokens[index - 1]);
    const next = safeTokenText(tokens[index + 1]);
    if (token === null || previous === null || next === null) return 'contains a placeholder';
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
    if (isPlaceholderTokenBasic(token)) return 'contains a placeholder';
  }
  return null;
}
