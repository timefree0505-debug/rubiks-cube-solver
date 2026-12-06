# Rubik's Cube Solver — make.fun bounty entry

A from-scratch implementation of Kociemba's two-phase algorithm for the
make.fun `rubiks-cube-solver-01` bounty. Written independently; no solver
library code is used.

## How it works

- **Cube model**: cubie representation (corner/edge permutation and
  orientation) with a 54-letter facelet parser in Kociemba order
  (U, R, F, D, L, B).
- **Phase 1**: IDA* to the G1 subgroup using three admissible pruning
  tables generated at startup by BFS: edge flip × E-slice (1,013,760),
  corner twist × E-slice (1,083,315), and the E-slice coordinate itself.
  Leaves are enumerated under every first move so the search covers
  diverse prefixes.
- **Phase 2**: within G1 (moves U, D, R2, L2, F2, B2), IDA* guided by
  the max of two admissible pruning tables, corner permutation × E-slice
  and edge permutation × E-slice, also BFS-generated at startup.
- **Determinism**: the search budget is a fixed node count, never the
  wall clock, so two runs produce byte-identical output. Every solution
  is verified by replaying it on the cube before it is written out.

## Layout

- `main.ts` — the whole solver (Node 22, erasable TypeScript only,
  node built-ins only). Run with `node main.ts`.
- `LICENSE` — MIT.
- `README.md` — this file.

## Running locally

```sh
# Practice set from the kit:
MAKEFUN_INPUT_DIR=/path/to/kit/practice/input \
MAKEFUN_OUTPUT_DIR=/tmp/out \
node main.ts
# Writes /tmp/out/<id>/solution.txt for i001..i010.
```

## Grading (make.fun kit)

```sh
cd /path/to/rubiks-cube-solver-01-run-20261206-kit
node cli/makefun.mjs grade-local --kit . --bot /path/to/rubiks-entry --driver process
```

Practice result (2026-12-07, grade-local, committed code): **score
663,744** (per-instance: i001 712, i002 592, i003 650, i004 555.556,
i005 767.313, i006 592, i007 664.399, i008 755.556, i009 698.615,
i010 650; solutions of 18–21 moves), both executions 9.5 s / 9.6 s —
16% of the 60 s wall budget, and the L1 regrade reproduced the output
byte for byte. The house baseline practice score is 585,405.
