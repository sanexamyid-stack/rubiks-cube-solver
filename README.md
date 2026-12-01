# rubiks-cube-solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/sanexamyid-stack/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/sanexamyid-stack/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver,
29 November 2026" bounty: one program (`main.ts`, Node 22) answers all
10 cubes of a set in a single run, writing a move string for each to
`/output/<id>/solution.txt`.

The solver is Kociemba's two-phase algorithm, written from the published
algorithm description: phase 1 reaches the subgroup `<U,D,R2,F2,L2,B2>`
(twist, flip and slice coordinates, with BFS pruning tables built once at
startup), then phase 2 solves inside it. `main.ts` first takes the first
solution of at most 22 moves for every cube, so no cube is ever left
unanswered, then spends fixed node budgets trying to shorten each solution
to at most 20 moves (5M, then 20M, then 50M nodes, only for cubes still
at 21+ moves). Node budgets are deterministic — the search counts nodes,
never the clock — so two executions write the same bytes.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

On the kit's practice set the entry scores **665,900 of 1,000,000**
(lengths 16, 20, 20, 20, 19, 20, 20, 19, 20, 20; every cube solved),
against the house baseline's 565,000 on the same set, in about 14 seconds
of wall time — well inside the 60-second budget. Running it twice
produces byte-identical output.
