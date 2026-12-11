# Market Desk — Operations

This document states the operating contract of the Market Desk. It records the run model, self-containment, the five cadences, and the opening, due, catch-up, serialization, durability and retention rules. It is the operating companion to `reference/records-schema.md`, which carries the run lock and the completion markers in the records directory.

## The run model

A run is one execution of one cadence.
The run model is a harness invocation.
The harness fetches public sources and reasons over them.
No separate runtime is required.
The system runs within the host agent harness and calls no engine of its own.

## Self-containment and the host harness

The system is self-contained apart from the host agent harness.
It requires no runtime dependency beyond the host agent harness.
The host agent harness is the environment rather than a dependency.
A run needs only the skill's own files, the records directory and network access to public sources.

## The five cadences

The system operates at five cadences, daily, weekly, monthly, quarterly and yearly.
The daily run is typically taken before the working day begins.
Each cadence answers a question the others cannot, and no cadence repeats another cadence's content under a different name.

## Opening a session

A cadence begins when the reader asks rather than on a fixed schedule.
On opening, the system states which cadences are due.
Nothing is pushed and nothing runs unattended.
The session is the reader's; a cadence that the reader does not ask for waits.

## When a cadence is due

A cadence is due when it has not completed in its current period: daily today, weekly within seven days, monthly within the calendar month, quarterly within thirteen weeks, and yearly within twelve months.
The current period is the period of the cadence's nominal length ending at the run date, and it starts at the completion marker.
A cadence with no completed run in that period is due, and a cadence that has completed in its period is not.

## Running several cadences in one session

When several cadences are due they run daily, weekly, monthly, quarterly and yearly in one session.
The order is fixed, so a shorter cadence completes before the longer cadence that consumes its records.

## Catch-up

Catch-up is capped.
The caps are 72 hours for the daily, four weeks for the weekly, three months for the monthly, two quarters for the quarterly and two years for the yearly.
Beyond the cap the uncovered period is stated.
A run that reaches the cap completes, advances its completion marker to the covered end, and records the uncovered period as a stated gap.
The cap keeps the most recent part of the window and truncates its start.

## Serialization

Record-modifying runs do not interleave.
A record-modifying run holds the run lock for its whole lifetime.
A concurrent run is refused or deferred.
The refused run writes no record and leaves the completion marker unmoved.

## Durability: records and artifacts

Records survive replacement or update of the system.
Every run finds the same records rather than creating a second archive.
Records are the durable store and rendered artifacts are disposable outputs.
A rendered artifact is never an input to a later cadence, and deleting one leaves every record in place.

## Retention

Records and evidence are kept indefinitely by default.
Deletion requires explicit reader action.
Deleting a rendered artifact does not delete records.
No run, read or ordinary operation sweeps, prunes or expires a record.
