// Rubik's Cube solver entry: one program answers a whole set of 10 cubes.
// Reads /input/<id>/cube.txt, writes /output/<id>/solution.txt for each.
//
// Strategy (Kociemba two-phase, solver.mjs): first take the first solution
// of at most 22 moves for every cube, so no cube is ever left unanswered;
// then spend fixed node budgets trying to shorten each solution to at most
// 20 moves, in three passes with growing budgets, only for cubes still at
// 21+ moves. Node budgets are deterministic (the search counts nodes, never
// the clock), so two executions write the same bytes. Expected wall on the
// practice set is ~12 seconds, well inside the 60-second budget.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cubeFromFacelets, initTables, moveName, solve } from './solver.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();

for (const id of readdirSync(I).sort()) {
  let best = null;
  try {
    const cube = cubeFromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube !== null) {
      // Pass A: first solution of at most 22 moves (the guarantee).
      best = solve(cube, { maxLength: 22, first: true }).moves;
      // Pass B: shorten to at most 20 moves, 5M nodes.
      const b = solve(cube, { maxLength: 20, first: false, nodes: 5_000_000 });
      if (b.moves && b.moves.length < best.length) best = b.moves;
      // Pass C: cubes still at 21+ get 20M nodes.
      if (best.length >= 21) {
        const c = solve(cube, { maxLength: 20, first: false, nodes: 20_000_000 });
        if (c.moves && c.moves.length < best.length) best = c.moves;
      }
      // Pass D: cubes still at 21+ get 50M nodes.
      if (best.length >= 21) {
        const d = solve(cube, { maxLength: 20, first: false, nodes: 50_000_000 });
        if (d.moves && d.moves.length < best.length) best = d.moves;
      }
    }
  } catch {
    // One bad cube must not sink the whole set: leave it unanswered (an
    // empty solution file) and keep going.
    best = null;
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (best ?? []).map(moveName).join(' ') + '\n');
}
