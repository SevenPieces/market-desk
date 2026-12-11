# Market Desk — Proxy Set

The proxy set is the market exposure layer of [FR-26](../docs/design/market-desk-design.md) (FR-26): a small set of public indices that stands in for the markets this desk watches, so that a mechanism can be traced from a driver into a market even when the reader holds nothing in it. The set is a proxy for exposure, never the reader's holdings. Exposure means the markets this set covers, not any balance, position or account.

## The proxy set

- The first run proposes five to seven public indices spanning global and China markets. Five is the minimum and seven the maximum.
- The proposed set is S&P 500, Nasdaq 100, STOXX 600 and Nikkei 225 for global markets, and CSI 300 and Hang Seng for China markets.
- Every index is a public index; the set is five to seven public indices spanning global and China markets (FR-26), and it is not restricted to the 9.8 tape instruments, so a public index outside the tape (for example FTSE 100 or ChiNext) may be included. No private basket, fund holding or personal instrument enters the set.
- The proxy set is a proxy for exposure, never the reader's holdings: it describes which markets are watched, not what the reader owns.
- Readers confirm or adjust the proposal. A valid set is five to seven unique public indices that span both global and China markets; a set outside that bound, with a duplicate index or missing a market, is refused.
- The set is a named proxy basket of the record model (FR-27): it is stored as a record when the reader confirms it, and adjusting it writes a new record rather than editing the old one.

## Monthly review

The proxy set is reviewed monthly. The reader confirms or adjusts the proposal at the first run, and at each monthly review the reader confirms or adjusts the set again; an adjustment replaces the set only as a new record, leaving the earlier set in the archive.

- The monthly review names the current set, its size and the two markets it spans.
- A set that no longer spans both markets, or that drifts outside five to seven indices, is corrected at the review rather than carried forward silently.
- The review is recorded, so a later monthly artifact can state what changed in the set and when.

## Transmission map

The transmission map explains how every spine mechanism transmits into every proxy index. It is the FR-26 requirement that the system explain each of the twelve 9.8 spine mechanisms against each index of the set, so that no mechanism is left as an unexplained label.

The six proxy indices are S&P 500, Nasdaq 100, STOXX 600, Nikkei 225, CSI 300 and Hang Seng. For a set of n indices the map carries 12 × n explanations, one for every spine mechanism and every proxy index, and every explanation is a distinct sentence.

| Order | Mechanism | Transmission into a proxy index |
|---|---|---|
| 1 | Policy rates and money | The policy rate and liquidity change the discount rate applied to the index's future cash flows and the liquidity available to trade it. |
| 2 | Inflation | The price level changes the future path of real cash flows and the discount rate that prices them. |
| 3 | Growth | Output and activity change future revenue and earnings through the activity cycle the index tracks. |
| 4 | Credit | Financing conditions and default risk change the financing cost and default risk carried by the index constituents. |
| 5 | Currency | The exchange rate changes the translation of local-currency earnings into the reader's reference currency. |
| 6 | Asset prices | The repricing of future cash flows against the risk-adjusted discount rate moves the index directly. |
| 7 | Fiscal policy | Government spending, taxation and debt issuance change the demand, taxation and issuance channel the index faces. |
| 8 | Trade and supply chains | Tariffs, export controls and logistics change the cost and availability of the goods and inputs the index constituents move. |
| 9 | Earnings and valuation | Margins and earnings revisions change the earnings and equity-risk-premium repricing of the index constituents. |
| 10 | China credit and property | Property, local-government finance and the credit impulse change the credit channel the China indices carry. |
| 11 | Liquidity and positioning | Flows, leverage and crowding amplify the index's moves without changing its fundamentals. |
| 12 | Commodity supply shocks | Inventories and supply disruptions change the input-cost and inventory channel that reaches the index constituents. |

Every spine mechanism transmits into every proxy index in this table; the map is complete for the confirmed set and no cell is left blank.

## Monthly proxy table

The monthly proxy table carries one row per proxy index. Each row states what moved, the driver and how it transmitted into each index: the transmission is named for each index, so a reader can see the mechanism behind the move rather than only the move.

- **What moved** — the observed monthly change of each index, or a statement that no qualifying move was recorded.
- **Driver** — the spine mechanism whose change moved the index.
- **Transmission** — how that driver reached each index, through the channel named in the transmission map.

An index with no recorded move keeps its row and states that no qualifying move was recorded; it carries no invented driver and no invented transmission.

## Practice exposure

Practice exposure is explained items read plus explanations attempted, and it is never money. The figure counts how many items the reader explained and how many explanation attempts were recorded; it does not count holdings, balances, positions, cost basis or net worth, and no money value is derived from it.

- **Explained items read** — the items whose recorded state is explained.
- **Explanations attempted** — the recorded explanation attempts, whether or not they succeeded.
- The distinct tape instruments among the explained items are reported alongside as a component, not as a replacement for the two counts.
