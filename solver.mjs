// Two-phase Rubik's Cube solver (Kociemba's algorithm), written from the
// published algorithm description for make.fun's rubiks-cube-solver-01 run.
// Plain JavaScript: Node 22 runs it as-is. Deterministic: the search counts
// nodes, never reads the clock.
//
// Coordinates (all standard Kociemba):
//   twist  - corner orientation, 3^7 = 2187
//   flip   - edge orientation, 2^11 = 2048
//   frtobr - slice edges (FR,FL,BL,BR): combination of their 4 positions
//            (495) x permutation of the 4 (24) = 11880. The combination is
//            ranked with positions counted from the far end, so the solved
//            slice (positions 8,9,10,11) has rank 0 and a cube in the phase-2
//            subgroup always has frtobr < 24.
//   urftodlf - corners URF..DLF: C(8,6) x 6! = 20160
//   urtodf   - edges UR..DF in the 8 non-slice slots: C(8,6) x 6! = 20160
//   urtoul / ubtodf - edges UR..UL / UB..DF in the 8 non-slice slots:
//            C(8,3) x 3! = 336 each; merged into urtodf at phase 2.
//   parity - corner permutation parity, 2.
//
// Phase 1 reaches the subgroup <U,D,R2,F2,L2,B2> (twist = flip = slice = 0).
// Phase 2 solves inside it. Pruning tables are built once by BFS.

export const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR.
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

// The six quarter-turns as cubie permutations and orientation deltas.
// cp[to]/ep[to] is the cubie that moves INTO position `to`.
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 479001600];

function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = (s * (n - i)) / (i + 1);
  return Math.round(s);
}

// Colex rank of a sorted k-subset of {0..n-1}.
function combRank(pos, k) {
  let a = 0;
  for (let i = 0; i < k; i++) a += cnk(pos[i], i + 1);
  return a;
}

// Inverse of combRank: the k-subset of {0..n-1} with the given rank.
function combUnrank(rank, n, k) {
  const pos = new Array(k);
  let r = rank;
  for (let i = k - 1; i >= 0; i--) {
    let p = i;
    while (cnk(p + 1, i + 1) <= r) p++;
    pos[i] = p;
    r -= cnk(p, i + 1);
  }
  return pos;
}

// Lehmer code of `seq` (a permutation of the sorted array `set`).
function lehmerCode(seq, set) {
  const rest = set.slice();
  let b = 0;
  for (let i = 0; i < seq.length; i++) {
    const j = rest.indexOf(seq[i]);
    b = b * (seq.length - i) + j;
    rest.splice(j, 1);
  }
  return b;
}

// Inverse of lehmerCode.
function lehmerUnrank(code, set) {
  const rest = set.slice();
  const seq = new Array(set.length);
  let c = code;
  for (let i = set.length - 1; i >= 0; i--) {
    const f = FACT[i];
    const d = (c / f) | 0;
    c -= d * f;
    seq[set.length - 1 - i] = rest.splice(d, 1)[0];
  }
  return seq;
}

/** A cube in cubie form. */
export class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() {
    const c = new Cube();
    c.cp = this.cp.slice(); c.co = this.co.slice();
    c.ep = this.ep.slice(); c.eo = this.eo.slice();
    return c;
  }
  cornerMultiply(m) {
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    this.cp = cp; this.co = co;
    return this;
  }
  edgeMultiply(m) {
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.ep = ep; this.eo = eo;
    return this;
  }
  /** Applies move number m (face*3 + power: 0 quarter, 1 half, 2 counter). */
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) this.cornerMultiply(face).edgeMultiply(face);
    return this;
  }
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
}

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

// Facelet layout (Kociemba order, faces U,R,F,D,L,B, nine facelets each).
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The cube a 54-letter facelet string names, or null when it names none. */
export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = new Cube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------------------------------------------------------- coordinates

// A subset-permutation coordinate: the positions of `cubies` inside a universe
// of `universe` positions, plus their order. index = combRank * k! + lehmer.
function permCoordGet(perm, cubies, universe) {
  const pos = [];
  const seq = [];
  for (let p = 0; p < universe; p++) {
    const c = perm[p];
    if (c >= 0 && cubies.indexOf(c) >= 0) {
      pos.push(p);
      seq.push(c);
    }
  }
  if (pos.length !== cubies.length) return -1;
  return combRank(pos, cubies.length) * FACT[cubies.length] + lehmerCode(seq, cubies);
}

function permCoordSet(perm, cubies, universe, index) {
  const k = cubies.length;
  const a = (index / FACT[k]) | 0;
  const b = index % FACT[k];
  const pos = combUnrank(a, universe, k);
  const seq = lehmerUnrank(b, cubies);
  for (let i = 0; i < universe; i++) perm[i] = -1;
  for (let i = 0; i < k; i++) perm[pos[i]] = seq[i];
}

// twist: base-3 number of the first seven corner orientations.
function twistGet(cube) {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
  return v;
}
function twistSet(cube, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    const ori = v % 3;
    v = (v / 3) | 0;
    cube.co[i] = ori;
    parity += ori;
  }
  cube.co[7] = (3 - (parity % 3)) % 3;
}

// flip: base-2 number of the first eleven edge orientations.
function flipGet(cube) {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
  return v;
}
function flipSet(cube, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    const ori = v % 2;
    v = (v / 2) | 0;
    cube.eo[i] = ori;
    parity += ori;
  }
  cube.eo[11] = (2 - (parity % 2)) % 2;
}

// frtobr: the four slice edges (8..11). Positions are ranked from the far
// end (q = 11 - p), so the solved slice {8,9,10,11} has combination rank 0
// and every cube in the phase-2 subgroup has frtobr < 24. The permutation
// part is the Lehmer code of the cubies in ASCENDING position order, so the
// solved arrangement has perm4 = 0 and frtobr = 0.
function frtobrGet(cube) {
  const pos = []; // reversed coordinates (11 - p), ascending
  const seq = []; // cubies in ascending actual-position order
  for (let p = 0; p < 12; p++) {
    const c = cube.ep[p];
    if (c >= 8) seq.push(c);
  }
  for (let p = 11; p >= 0; p--) {
    if (cube.ep[p] >= 8) pos.push(11 - p);
  }
  if (pos.length !== 4) return -1;
  return combRank(pos, 4) * 24 + lehmerCode(seq, [8, 9, 10, 11]);
}
function frtobrSet(cube, index) {
  const a = (index / 24) | 0;
  const b = index % 24;
  const pos = combUnrank(a, 12, 4); // reversed coordinates, ascending
  const seq = lehmerUnrank(b, [8, 9, 10, 11]); // ascending actual position
  for (let i = 0; i < 12; i++) cube.ep[i] = -1;
  // The j-th smallest actual position is 11 - pos[3 - j].
  for (let j = 0; j < 4; j++) cube.ep[11 - pos[3 - j]] = seq[j];
}

const COORDS = {
  twist: { size: 2187, get: (c) => twistGet(c), set: (c, v) => twistSet(c, v), corners: true },
  flip: { size: 2048, get: (c) => flipGet(c), set: (c, v) => flipSet(c, v), corners: false },
  frtobr: { size: 11880, get: (c) => frtobrGet(c), set: (c, v) => frtobrSet(c, v), corners: false },
  urftodlf: { size: 20160, get: (c) => permCoordGet(c.cp, [0, 1, 2, 3, 4, 5], 8), set: (c, v) => permCoordSet(c.cp, [0, 1, 2, 3, 4, 5], 8, v), corners: true },
  urtodf: { size: 20160, get: (c) => permCoordGet(c.ep, [0, 1, 2, 3, 4, 5], 8), set: (c, v) => permCoordSet(c.ep, [0, 1, 2, 3, 4, 5], 8, v), corners: false },
  urtoul: { size: 1320, get: (c) => permCoordGet(c.ep, [0, 1, 2], 12), set: (c, v) => permCoordSet(c.ep, [0, 1, 2], 12, v), corners: false },
  ubtodf: { size: 1320, get: (c) => permCoordGet(c.ep, [3, 4, 5], 12), set: (c, v) => permCoordSet(c.ep, [3, 4, 5], 12, v), corners: false },
};

function cornerParity(cube) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_SLICE2 = 24;
const N_URF = 20160;
const N_URD = 20160;

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** Moves allowed after a move of face `last` (6 = none): never the same face
 *  twice running, and opposite faces only in the order U D, R L, F B. */
function nextMoves(last, phase2) {
  const pool = phase2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  const out = [];
  for (const m of pool) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) out.push(m);
  }
  return out;
}

const T = {};

// Move table for one coordinate: table[i*18+m] = coordinate after move m.
function buildMoveTable(name) {
  const coord = COORDS[name];
  const table = new Int32Array(coord.size * 18);
  for (let i = 0; i < coord.size; i++) {
    const fresh = new Cube();
    coord.set(fresh, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        if (coord.corners) fresh.cornerMultiply(BASIC[j]);
        else fresh.edgeMultiply(BASIC[j]);
        table[i * 18 + j * 3 + k] = coord.get(fresh);
      }
      if (coord.corners) fresh.cornerMultiply(BASIC[j]);
      else fresh.edgeMultiply(BASIC[j]);
    }
  }
  return table;
}

// Breadth-first pruning table: table[i] = distance from 0 under `moves`,
// where next(i, m) gives the successor index. Queue-based BFS.
function buildPruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 1;
  queue[0] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (const m of moves) {
      const j = next(i, m);
      if (j >= 0 && j < size && table[j] === 255) {
        table[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return table;
}

// Quarter turns flip corner parity; half turns do not.
function parityAfter(parity, m) {
  return (m % 3) === 1 ? parity : parity ^ 1;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable('twist');
  T.flip = buildMoveTable('flip');
  T.frtobr = buildMoveTable('frtobr');
  T.urf = buildMoveTable('urftodlf');
  T.urd = buildMoveTable('urtodf');
  T.urtoul = buildMoveTable('urtoul');
  T.ubtodf = buildMoveTable('ubtodf');

  // Merge URtoUL + UBtoDF into URtoDF. Both are tracked over all 12 edge
  // slots during phase 1, but at a phase-1 solution they sit in the 8
  // non-slice slots, so their indices are < 336 there.
  T.merge = new Int32Array(336 * 336);
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      const ca = new Cube();
      const cb = new Cube();
      COORDS.urtoul.set(ca, x);
      COORDS.ubtodf.set(cb, y);
      let ok = true;
      for (let i = 0; i < 8; i++) {
        if (ca.ep[i] !== -1) {
          if (cb.ep[i] !== -1) {
            ok = false;
            break;
          }
          cb.ep[i] = ca.ep[i];
        }
      }
      T.merge[x * 336 + y] = ok ? COORDS.urtodf.get(cb) : -1;
    }
  }

  const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  // sliceFlip[i] = distance to (flip=0, slice=0), i = flip*495 + slice.
  T.sliceFlip = buildPruningTable(N_SLICE * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.frtobr[slice * 24 * 18 + m] / 24) | 0);
  });
  // sliceTwist[i] = distance to (twist=0, slice=0), i = twist*495 + slice.
  T.sliceTwist = buildPruningTable(N_SLICE * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.frtobr[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase-2 tables: i = (coord*24 + slice2)*2 + parity, where slice2 is the
  // slice-edge permutation (frtobr < 24 inside the subgroup). The transition
  // reads the new slice2 off a representative with combination rank 0.
  T.sliceUrfParity = buildPruningTable(N_SLICE2 * N_URF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice2 = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    const fr = T.frtobr[slice2 * 18 + m];
    return (T.urf[c * 18 + m] * N_SLICE2 + (fr % N_SLICE2)) * 2 + parityAfter(parity, m);
  });
  T.sliceUrdParity = buildPruningTable(N_SLICE2 * N_URD * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice2 = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    const fr = T.frtobr[slice2 * 18 + m];
    return (T.urd[c * 18 + m] * N_SLICE2 + (fr % N_SLICE2)) * 2 + parityAfter(parity, m);
  });
  T.ready = true;
}

// Debug access to the built tables (used by local verification scripts).
export const DEBUG = { T, COORDS, N_SLICE, N_SLICE2 };

// ---------------------------------------------------------------- search

const NEXT1 = Array.from({ length: 7 }, (_, last) => nextMoves(last, false));
const NEXT2 = Array.from({ length: 7 }, (_, last) => nextMoves(last, true));

/**
 * The shortest solution of `cube` the search finds: phase 1 by iterative
 * deepening into the subgroup <U,D,R2,F2,L2,B2>, then for each phase-1
 * solution phase 2 inside the moves left. With `first` it stops at its first
 * solution; otherwise it keeps searching for shorter ones until `nodes`
 * search nodes are spent. {moves, nodes}; moves null when none fits
 * maxLength. Deterministic: the budget is counted in nodes, never time.
 */
export function solve(cube, { maxLength = 22, nodes = Infinity, first = false } = {}) {
  initTables();
  const flip0 = flipGet(cube);
  const twist0 = twistGet(cube);
  const frtobr0 = frtobrGet(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urf0 = COORDS.urftodlf.get(cube);
  const urtoul0 = COORDS.urtoul.get(cube);
  const ubtodf0 = COORDS.ubtodf.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[flip * N_SLICE + slice], T.sliceTwist[twist * N_SLICE + slice]);
  const dist2 = (urd, urf, fr, parity) =>
    Math.max(
      T.sliceUrdParity[(urd * N_SLICE2 + (fr % N_SLICE2)) * 2 + parity],
      T.sliceUrfParity[(urf * N_SLICE2 + (fr % N_SLICE2)) * 2 + parity],
    );

  function phase2(depth, togo, urd, urf, fr, parity, last) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urd, urf, fr, parity) === 0;
    if (dist2(urd, urf, fr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          T.urd[urd * 18 + m],
          T.urf[urf * 18 + m],
          T.frtobr[fr * 18 + m],
          parityAfter(parity, m),
          (m / 3) | 0,
        )
      )
        return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urf = urf0;
    let fr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urf = T.urf[urf * 18 + m];
      fr = T.frtobr[fr * 18 + m];
      parity = parityAfter(parity, m);
      urtoul = T.urtoul[urtoul * 18 + m];
      ubtodf = T.ubtodf[ubtodf * 18 + m];
    }
    const urd = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urd, urf, fr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urd, urf, fr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      // A phase-1 path ending in a subgroup move is the same solution at a
      // shorter depth; skip it here so it is only found once.
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(
        depth + 1,
        togo - 1,
        T.flip[flip * 18 + m],
        T.twist[twist * 18 + m],
        (T.frtobr[slice * 24 * 18 + m] / 24) | 0,
        (m / 3) | 0,
      );
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

