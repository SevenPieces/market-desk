/**
 * Market Desk — the single machine-readable copy of the design's fixed
 * parameters (design 9.8, 9.9, A.1, A.3, A.4, A.8).
 *
 * Every value below is normative and frozen. The human contracts in
 * `reference/parameters.md` and `reference/spine.md` state the same values and
 * order; changing one here without a design revision is a defect.
 *
 * No dependencies beyond the language; this module reads no clock and holds no
 * mutable state.
 */

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

/** The twenty tape instruments, in 9.8 order. */
export const TAPE_INSTRUMENTS = deepFreeze([
  'S&P 500',
  'Nasdaq 100',
  'STOXX 600',
  'Nikkei 225',
  'Hang Seng',
  'CSI 300',
  'Shanghai Composite',
  'Shenzhen Component',
  'US 10-year yield',
  'China 10-year yield',
  'German 10-year yield',
  'Fed funds target upper bound',
  'ECB deposit rate',
  'PBoC seven-day reverse repo',
  'US dollar index',
  'USD/JPY',
  'USD/CNH',
  'Brent',
  'gold',
  'copper',
]);

/**
 * The commodity/contract-based tape instruments whose named public series is
 * a specific contract or a documented roll-adjusted continuous series with
 * documented roll dates (K3).
 */
export const CONTRACT_INSTRUMENTS = deepFreeze(['Brent', 'gold', 'copper']);

/**
 * Allowed prior-close origins (J3): a daily bar (the default when omitted) or
 * the same provider's own previous-close metadata for the same named series.
 */
export const PRIOR_CLOSE_ORIGINS = deepFreeze(['daily_bar', 'provider_previous_close']);

/** The seven coverage domains, in 9.8 order. Exactly two are market domains. */
export const DOMAINS = deepFreeze([
  { id: 'global_macro_and_policy', label: 'Global macro and policy', market: false },
  { id: 'china_macro_and_policy', label: 'China macro and policy', market: false },
  { id: 'global_markets', label: 'Global markets', market: true },
  { id: 'china_markets', label: 'China markets', market: true },
  { id: 'corporate_and_earnings', label: 'Corporate and earnings', market: false },
  { id: 'industry_and_technology', label: 'Industry and technology', market: false },
  { id: 'geopolitics_and_trade', label: 'Geopolitics and trade', market: false },
]);

/** The ids of the market domains; every other domain is non-market. */
export const MARKET_DOMAINS = deepFreeze(['global_markets', 'china_markets']);

/** The twelve spine mechanisms, in 9.9 order, with statement and prerequisites. */
export const SPINE = deepFreeze([
  {
    order: 1,
    mechanism: 'Policy rates and money',
    statement: 'The central-bank policy rate and liquidity set the risk-free rate and money conditions.',
    prerequisites: [],
  },
  {
    order: 2,
    mechanism: 'Inflation',
    statement: 'The change in the price level, driven by demand, supply and expectations.',
    prerequisites: [1],
  },
  {
    order: 3,
    mechanism: 'Growth',
    statement: 'Output and activity, in real terms, relative to potential.',
    prerequisites: [1, 2],
  },
  {
    order: 4,
    mechanism: 'Credit',
    statement: 'Bank and bond financing conditions, spreads and default risk.',
    prerequisites: [1, 3],
  },
  {
    order: 5,
    mechanism: 'Currency',
    statement: 'The exchange rate as the relative price of two monies.',
    prerequisites: [1, 4],
  },
  {
    order: 6,
    mechanism: 'Asset prices',
    statement: 'Expected cash flows discounted at risk-adjusted rates.',
    prerequisites: [1, 2, 3, 4, 5],
  },
  {
    order: 7,
    mechanism: 'Fiscal policy',
    statement: 'Government spending, taxation and debt issuance.',
    prerequisites: [1, 3],
  },
  {
    order: 8,
    mechanism: 'Trade and supply chains',
    statement: 'Tariffs, export controls, logistics and sourcing shifts.',
    prerequisites: [2, 3, 5],
  },
  {
    order: 9,
    mechanism: 'Earnings and valuation',
    statement: 'Margins, earnings revisions and the equity risk premium.',
    prerequisites: [6],
  },
  {
    order: 10,
    mechanism: 'China credit and property',
    statement: 'Property, local-government finance and the credit impulse.',
    prerequisites: [4, 7],
  },
  {
    order: 11,
    mechanism: 'Liquidity and positioning',
    statement: 'Flows, leverage and crowding that amplify moves.',
    prerequisites: [6],
  },
  {
    order: 12,
    mechanism: 'Commodity supply shocks',
    statement: 'Inventories, supply disruptions and their price effects.',
    prerequisites: [2, 8],
  },
]);

/** The spine is a closed list: exactly twelve mechanisms in this revision. */
export const SPINE_CLOSED = 12;

/** The three confidence bands, in 9.8 order. */
export const CONFIDENCE_BANDS = deepFreeze([
  { id: 'below_60', label: 'Below 60%' },
  { id: '60_80', label: '60-80%' },
  { id: 'above_80', label: 'Above 80%' },
]);

/** Retry spacing, in FR-17 order: two days, one week, one month. */
export const RETRY_SPACING = deepFreeze([
  { id: 'two_days', label: 'two days', unit: 'days', count: 2 },
  { id: 'one_week', label: 'one week', unit: 'weeks', count: 1 },
  { id: 'one_month', label: 'one month', unit: 'months', count: 1 },
]);

/** A large move is at least two standard deviations over sixty trading days. */
export const LARGE_MOVE = deepFreeze({ standardDeviations: 2, tradingDays: 60 });

/** The normal range is the middle 50 per cent width over sixty daily changes. */
export const NORMAL_RANGE = deepFreeze({ middlePercent: 50, dailyChanges: 60 });

/** A base rate needs at least twenty-four monthly observations over ten years. */
export const BASE_RATE = deepFreeze({ monthlyObservations: 24, years: 10 });

/** Catch-up caps: 72 hours / 4 weeks / 3 months / 2 quarters / 2 years. */
export const CATCH_UP_CAPS = deepFreeze({
  daily: { label: '72 hours', unit: 'hours', count: 72 },
  weekly: { label: '4 weeks', unit: 'weeks', count: 4 },
  monthly: { label: '3 months', unit: 'months', count: 3 },
  quarterly: { label: '2 quarters', unit: 'quarters', count: 2 },
  yearly: { label: '2 years', unit: 'years', count: 2 },
});

/** One declared time zone for records and artifact headers (A.8). */
export const DECLARED_TIME_ZONE = 'Asia/Shanghai';

/** Claim limits: at most 95 per cent stated probability, two accepted per week. */
export const CLAIM_LIMITS = deepFreeze({ maxStatedProbability: 0.95, maxAcceptedPerWeek: 2 });
