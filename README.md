[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/irfanfauzy/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/irfanfauzy/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Diff two texts faster

Entry for the make.fun competition
[diff-speed-01-run-20261126](https://make.fun/bounty/diff-speed-01-run-20261126):
a faster drop-in for makefun-diff 1.0.0 — same patch, byte for byte, in
about half the CPU time.

## What it is

`solve.js` (dependency-free ES module) exports `run(input)`, which returns
make.fun's own patch of `{ old, new }` as one string: the same line
splitting (cut after every `\n`, a last line without one is a line too),
the same common prefix/suffix trim, the same Myers greedy search with
make.fun's tie-break (on equal reach the deletion wins, no edge pruning),
and the same patch format (context 3, hunks merged at most 6 kept lines
apart, `%` after a line with no trailing newline).

`main.ts` is the harness driver: it reads every case from
`/input/cases.json`, answers each with `run`, and writes
`/output/answers.json`.

## Why it is faster

- The Myers search stores no objects: for each `d` it stores one integer
  per diagonal (the furthest old position reached) in a single
  preallocated `Int32Array`, keeping the history of all rows. The edit
  script is recovered by walking that history backwards and re-applying
  the exact same tie-break the forward search used. The house baseline
  builds a fresh path object plus a fresh component object per `(d, k)`
  step — millions of short-lived objects per case.
- Lines are never interned or copied: the search only moves indices
  around, and the only line comparisons are the snake steps and the
  short prefix/suffix scans, as plain string `===` on the split parts.

## Local check

On the kit's practice set (4 cases, ~20k–32k lines each) the entry's
answers are identical to the house baseline's on all 4 cases
(`program/scorer/main.ts`: `passed: 1, cases_passed: 4/4`), and
17 hand-written edge cases (empty texts, identical texts, bare last
lines, CRLF) plus 300 fuzzed cases match the reference exactly.
CPU time on this machine is about half the baseline's
(~1.0 s vs ~2.0 s user time for the 4 practice cases).

## License

MIT — see [LICENSE](LICENSE).
