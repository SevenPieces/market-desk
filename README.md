# Market Desk

A local, single-reader market learning and practice desk that turns public market data and news into dated, self-contained artifacts across five cadences.

Market Desk is an agent skill, portable across compatible agent harnesses (see Install). It collects public market and policy information, selects what actually moved, and helps one reader understand why it moved, record what they expected, and score those expectations over time. It is decision support, not advice: it frames questions, records claims, and shows how mechanisms transmit into markets, while the reader draws the conclusions.

## What it is

Market Desk runs five cadences — daily, weekly, monthly, quarterly and yearly — each answering a question the others cannot. Nothing is scheduled or pushed: a run begins when the reader opens a session and asks for it, and the system reports which cadences are due.

The method is explanation-first. For every selected item the reader writes an explanation before the system's explanation is shown, and the comparison produces a verdict, a recorded gap or a retry. Learning follows an ordered spine of twelve mechanisms, and every recorded claim is settled against a named public source and scored.

## What a run produces

Each completed cadence writes one dated, self-contained Markdown artifact and one self-contained HTML file with inline styling and no external assets. A daily artifact carries the market summary over the fixed twenty-instrument tape and up to five selected items whose explanations are withheld until attempted, plus due retries, rehearsal prompts, claims settled since the previous run and the claim invitation. The weekly account covers the week and the reader's unaided written review; the monthly artifact carries the regime check, trend and base-rate view and proxy table; the quarterly artifact carries calibration and the judgement audit; the yearly artifact carries the framework revision.

A cadence with nothing due renders nothing. A quiet day reports the tape and says that nothing cleared the bar. Records are the durable memory; rendered artifacts are disposable outputs.

## Requirements

- Node.js v24 or later, standard library only — no packages, no build step, no `package.json`.
- An agent harness — DeepSeek Harness or any compatible one — that can fetch public sources and reason over them.
- Network access while a run collects its sources. Recorded artifacts are readable offline in full.
- No database, no server and no background service.

## Install

Copy the skill directory into your agent harness's skill directory, for example `~/.dsh/skills` in DeepSeek Harness or `~/.claude/skills` in Claude Code:

```sh
cp -r market-desk "$SKILLS_DIR/market-desk"
```

Set `SKILLS_DIR` to your harness's own skill directory; its documentation states the path.

Nothing is installed globally and no package manager is invoked. Reader records live in a local records directory outside the skill tree — by default `~/.market-desk`, or the path in `MARKET_DESK_RECORDS_DIR` — so replacing or updating the skill files never moves or discards the reader's archive.

## Usage

Open a harness session, ask Market Desk to open, and the system reports the cadences that are due. A cadence runs only when the reader asks for it; any cadence the reader did not ask for remains due.

- "Open the desk for today" — states the due cadences and runs only the cadence(s) the reader asks for: daily for today; when the reader asks for several cadences they run in daily, weekly, monthly, quarterly and yearly order in one session.
- Read the selected items and write your explanation before the system's explanation is revealed.
- Record a claim when you have a view worth scoring; the system settles it at a named public source.

Every figure carries its source, publication time and as-of time in the one declared time zone, `Asia/Shanghai`.

## Repository layout

- `SKILL.md` — the run procedure and the judgement rules the harness follows.
- `reference/` — the normative human contracts: fixed parameters, spine, record schema, output contract, learning, practice, sources, proxies, safety and operating rules.
- `scripts/lib/` — the deterministic zero-dependency Node ESM mechanics (parameters, cadence clock, records and state, learning, practice, trend and proxy, rendering).
- `scripts/` — thin helper entry points.
- `tests/` — the durable `node --test` suite and `tests/run-suite.sh`, the minimal runner.
- `examples/` — sanitized sample artifacts.
- `docs/design/` — the frozen design document.
- `README.md` and `LICENSE` at the root.

## Tests

The durable tests are plain Node ESM test files under `tests/`, and they run with the Node test runner. The minimal runner is:

```sh
bash tests/run-suite.sh
```

It invokes `node --test` over `tests/` from the repository root and reports pass or fail; to run one file, use `node --test tests/<name>.test.mjs`. No test framework or dependency is required.

## Sourcing rules

Free public sources are the default, and every source is cited with its publication time and an as-of time. A paid public-data source is used only where a named requirement cannot otherwise be met, and each subscription closes a named requirement and is reviewed quarterly. Where a source cannot be read, the item is marked inaccessible and excluded from explanations and claims rather than filled in or paraphrased; conflicting reports are shown side by side. News sections keep their source language, and analysis is written in English.

## Limitations

- Single reader. Market Desk has one records directory for one person; it has no accounts, roles, sharing or publication surface, and it never uploads or shares records.
- Decision support only. It does not provide investment, legal, tax or accounting advice and never recommends buying, selling, sizing or timing.
- No personal financial data. Holdings, balances, positions, cost basis, account references and net worth are refused in this revision, in structured form and in free text.
- Not a trading platform and not a real-time terminal: it places no orders, streams no prices and sends no alerts.
- It does not replace primary sources or the reader's reasoning, and it does not leave the reader more certain than the evidence justifies.
- Records are kept indefinitely by default. Nothing is deleted automatically; deleting a rendered artifact never deletes records.

## Licence

Market Desk is released under the MIT Licence. The full text is in [LICENSE](LICENSE), with the copyright holder line `Copyright (c) 2026 The market-desk authors`. The `LICENSE` is the family MIT text with its copyright holder line set to "The market-desk authors", and the adaptation and its provenance are recorded in the run's reuse inventory.
