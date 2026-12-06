// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
//
// A from-scratch implementation of Kociemba's two-phase algorithm, written
// for this entry. Phase 1 (IDA*) brings the cube into the G1 subgroup
// (all edges and corners oriented, E-slice edges in the slice) using the
// flip/slice and twist/slice pruning tables. Phase 2 (IDA*) solves within
// G1 using corner-permutation / edge-permutation pruning tables. All
// tables are generated deterministically at startup by this program itself;
// the search is budgeted by a fixed node count, never by the wall clock,
// so two runs of the program produce byte-identical output.
//
// Input:  /input/<id>/cube.txt  (54-letter facelet string, Kociemba order
//         U,R,F,D,L,B) for i001..i010
// Output: /output/<id>/solution.txt (moves separated by spaces, half-turn
//         metric). MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the
//         default directories, as in the kit starter.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U,R,F,D,L,B. Corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB and edges
// UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR, numbered in that order. The six
// face turns below are the standard cubie permutations for a clockwise
// quarter turn of each face as seen looking at it.
const FACES = 'URFDLB';
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Facelet indices (9 per face, faces in order U,R,F,D,L,B) of each cubie.
const F = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [F('U', 9), F('R', 1), F('F', 3)], [F('U', 7), F('F', 1), F('L', 3)],
  [F('U', 1), F('L', 1), F('B', 3)], [F('U', 3), F('B', 1), F('R', 3)],
  [F('D', 3), F('F', 9), F('R', 7)], [F('D', 1), F('L', 9), F('F', 7)],
  [F('D', 7), F('B', 9), F('L', 7)], [F('D', 9), F('R', 9), F('B', 7)],
];
const EDGE_FACELET = [
  [F('U', 6), F('R', 2)], [F('U', 8), F('F', 2)], [F('U', 4), F('L', 2)], [F('U', 2), F('B', 2)],
  [F('D', 6), F('R', 8)], [F('D', 2), F('F', 8)], [F('D', 4), F('L', 8)], [F('D', 8), F('B', 8)],
  [F('F', 6), F('R', 4)], [F('F', 4), F('L', 6)], [F('B', 6), F('L', 4)], [F('B', 4), F('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Move numbering: move = face * 3 + power, power 0 = quarter turn,
// 1 = half turn, 2 = counter-clockwise quarter turn. Faces in FACES order.
const MOVE_NAME: string[] = [];
for (let f = 0; f < 6; f++) {
  MOVE_NAME.push(FACES[f]);
  MOVE_NAME.push(FACES[f] + '2');
  MOVE_NAME.push(FACES[f] + "'");
}
// Phase 2 moves: U, U2, U', D, D2, D', R2, L2, F2, B2.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const OPPOSITE = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B

// ------------------------------------------------------------ combinatorics
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
// Factorial rank of a permutation of 0..n-1.
function permRank(p: number[]): number {
  let r = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}
function permUnrank(rank: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = Math.floor(rank / f);
    rank -= q * f;
    out.push(avail.splice(q, 1)[0]);
  }
  return out;
}
// Combination rank: which 4 of 12 positions are chosen, in increasing order.
function combRank(pos: number[]): number {
  let r = 0;
  for (let i = 0; i < 4; i++) r += binom(pos[i], i + 1);
  return r;
}
function combUnrank(rank: number): number[] {
  const pos: number[] = [];
  let x = 4;
  for (let i = 11; i >= 0 && x > 0; i--) {
    const c = binom(i, x);
    if (rank >= c) {
      rank -= c;
      pos.unshift(i);
      x--;
    }
  }
  return pos;
}

// ------------------------------------------------------------------- cubie
interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }
function solvedCubie(): Cubie {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function applyBasic(c: Cubie, face: number): void {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = BASIC_CP[face][to];
    cp[to] = c.cp[from];
    co[to] = (c.co[from] + BASIC_CO[face][to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = BASIC_EP[face][to];
    ep[to] = c.ep[from];
    eo[to] = (c.eo[from] + BASIC_EO[face][to]) % 2;
  }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}
function applyMove(c: Cubie, m: number): void {
  const face = Math.floor(m / 3);
  const times = (m % 3) + 1;
  for (let i = 0; i < times; i++) applyBasic(c, face);
}
function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Parse a 54-letter facelet string into cubie form.
function parseFacelets(s: string): Cubie {
  const c = solvedCubie();
  // Corners.
  for (let i = 0; i < 8; i++) {
    const letters = CORNER_FACELET[i].map((idx) => s[idx]).join('');
    let cubie = -1;
    for (let k = 0; k < 8; k++) {
      const col = CORNER_COLOR[k];
      if (letters.split('').sort().join('') === col.split('').sort().join('')) { cubie = k; break; }
    }
    if (cubie < 0) throw new Error('bad corner facelets');
    c.cp[i] = cubie;
    // The U/D colour of this cubie sits at facelet index co in the list.
    const ud = CORNER_COLOR[cubie][0];
    c.co[i] = CORNER_FACELET[i].findIndex((idx) => s[idx] === ud);
  }
  // Edges.
  for (let i = 0; i < 12; i++) {
    const letters = EDGE_FACELET[i].map((idx) => s[idx]).join('');
    let cubie = -1;
    for (let k = 0; k < 12; k++) {
      const col = EDGE_COLOR[k];
      if (letters.split('').sort().join('') === col.split('').sort().join('')) { cubie = k; break; }
    }
    if (cubie < 0) throw new Error('bad edge facelets');
    c.ep[i] = cubie;
    c.eo[i] = s[EDGE_FACELET[i][0]] === EDGE_COLOR[cubie][0] ? 0 : 1;
  }
  return c;
}
function toFacelets(c: Cubie): string {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}

// ------------------------------------------------------------- coordinates
function twistOf(co: number[]): number {
  let r = 0;
  for (let i = 0; i < 7; i++) r = r * 3 + co[i];
  return r;
}
function flipOf(eo: number[]): number {
  let r = 0;
  for (let i = 0; i < 11; i++) r = r * 2 + eo[i];
  return r;
}
function sliceOf(ep: number[]): number {
  // Encoded so the solved cube (E edges at positions 8..11) has slice 0.
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return 494 - combRank(pos);
}
function cpIndexOf(cp: number[]): number { return permRank(cp); }
function epUDIndexOf(ep: number[]): number {
  // The 8 U/D edges (values 0..7) as they appear in positions 0..7.
  const p: number[] = [];
  for (let i = 0; i < 8; i++) p.push(ep[i]);
  return permRank(p);
}
function esIndexOf(ep: number[]): number {
  const p: number[] = [];
  for (let i = 8; i < 12; i++) p.push(ep[i] - 8);
  return permRank(p);
}
function coFromTwist(t: number): number[] {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = Math.floor(t / 3); }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function eoFromFlip(f: number): number[] {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f % 2; sum += eo[i]; f = Math.floor(f / 2); }
  eo[11] = sum % 2;
  return eo;
}
function epFromSlice(s: number): number[] {
  const pos = combUnrank(494 - s);
  const ep = new Array(12).fill(0);
  const rest: number[] = [];
  for (let i = 0; i < 12; i++) if (!pos.includes(i)) rest.push(i);
  for (let i = 0; i < 8; i++) ep[rest[i]] = i;
  for (let i = 0; i < 4; i++) ep[pos[i]] = 8 + i;
  return ep;
}

// ----------------------------------------------------------- move tables
// All tables are built once, deterministically, by applying moves to
// representative cubies and reading the resulting coordinates.
let TWIST_MOVE: Uint16Array;
let FLIP_MOVE: Uint16Array;
let SLICE_MOVE: Uint16Array;
let CP_MOVE: Uint16Array;
let EP_MOVE: Uint16Array;
let ES_MOVE: Uint8Array;

function buildMoveTables(): void {
  TWIST_MOVE = new Uint16Array(2187 * 18);
  FLIP_MOVE = new Uint16Array(2048 * 18);
  SLICE_MOVE = new Uint16Array(495 * 18);
  for (let t = 0; t < 2187; t++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      c.co = coFromTwist(t);
      applyMove(c, m);
      TWIST_MOVE[t * 18 + m] = twistOf(c.co);
    }
  }
  for (let f = 0; f < 2048; f++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      c.eo = eoFromFlip(f);
      applyMove(c, m);
      FLIP_MOVE[f * 18 + m] = flipOf(c.eo);
    }
  }
  for (let s = 0; s < 495; s++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      c.ep = epFromSlice(s);
      applyMove(c, m);
      SLICE_MOVE[s * 18 + m] = sliceOf(c.ep);
    }
  }
  // Phase 2 tables: 10 moves only.
  CP_MOVE = new Uint16Array(40320 * 10);
  EP_MOVE = new Uint16Array(40320 * 10);
  ES_MOVE = new Uint8Array(24 * 10);
  for (let p = 0; p < 40320; p++) {
    for (let j = 0; j < 10; j++) {
      const c = solvedCubie();
      c.cp = permUnrank(p, 8);
      applyMove(c, PHASE2_MOVES[j]);
      CP_MOVE[p * 10 + j] = cpIndexOf(c.cp);
    }
  }
  for (let p = 0; p < 40320; p++) {
    for (let j = 0; j < 10; j++) {
      const c = solvedCubie();
      const ud = permUnrank(p, 8);
      for (let i = 0; i < 8; i++) c.ep[i] = ud[i];
      applyMove(c, PHASE2_MOVES[j]);
      EP_MOVE[p * 10 + j] = epUDIndexOf(c.ep);
    }
  }
  for (let p = 0; p < 24; p++) {
    for (let j = 0; j < 10; j++) {
      const c = solvedCubie();
      const es = permUnrank(p, 4);
      for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + es[i];
      applyMove(c, PHASE2_MOVES[j]);
      ES_MOVE[p * 10 + j] = esIndexOf(c.ep);
    }
  }
}

// ---------------------------------------------------------- pruning tables
function bfsPrune(size: number, moves: number, moveA: { [k: number]: number }, moveB: { [k: number]: number }, n2: number): Uint8Array {
  // Generic BFS over pairs (a, b): index = a * n2 + b. moveA/moveB are flat
  // tables indexed [coord * moves + move]. Implemented with typed arrays.
  const dist = new Uint8Array(size);
  dist.fill(255);
  dist[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    const a = Math.floor(cur / n2);
    const b = cur - a * n2;
    for (let m = 0; m < moves; m++) {
      const na = (moveA as unknown as Uint16Array | Uint8Array)[a * moves + m];
      const nb = (moveB as unknown as Uint16Array | Uint8Array)[b * moves + m];
      const ni = na * n2 + nb;
      if (dist[ni] === 255) {
        dist[ni] = d + 1;
        queue[tail++] = ni;
      }
    }
  }
  return dist;
}

let FLIP_SLICE_PRUNE: Uint8Array;
let TWIST_SLICE_PRUNE: Uint8Array;
let CP_ES_PRUNE: Uint8Array;
let EP_ES_PRUNE: Uint8Array;

function buildPruneTables(): void {
  FLIP_SLICE_PRUNE = bfsPrune(2048 * 495, 18, FLIP_MOVE as unknown as { [k: number]: number }, SLICE_MOVE as unknown as { [k: number]: number }, 495);
  TWIST_SLICE_PRUNE = bfsPrune(2187 * 495, 18, TWIST_MOVE as unknown as { [k: number]: number }, SLICE_MOVE as unknown as { [k: number]: number }, 495);
  CP_ES_PRUNE = bfsPrune(40320 * 24, 10, CP_MOVE as unknown as { [k: number]: number }, ES_MOVE as unknown as { [k: number]: number }, 24);
  EP_ES_PRUNE = bfsPrune(40320 * 24, 10, EP_MOVE as unknown as { [k: number]: number }, ES_MOVE as unknown as { [k: number]: number }, 24);
}

// ------------------------------------------------------------------ search
// Node budget per cube (deterministic; the wall clock is never read).
const NODE_LIMIT = 6000000;
const LEAF_NODE_CAP = 30000;

interface SearchState {
  nodes: number;
  nodes1: number;
  nodes2: number;
  aborted: boolean;
  budget: number;
  leafAborted: boolean;
  bestLen: number;
  bestMoves: number[];
  leavesTried: number;
  leafLimit: number;
}

function h1(t: number, f: number, s: number): number {
  const a = FLIP_SLICE_PRUNE[f * 495 + s];
  const b = TWIST_SLICE_PRUNE[t * 495 + s];
  return a > b ? a : b;
}
function h2(cp: number, ep: number, es: number): number {
  const a = CP_ES_PRUNE[cp * 24 + es];
  const b = EP_ES_PRUNE[ep * 24 + es];
  return a > b ? a : b;
}

// Phase 2 search from a G1 state: iterative deepening from the heuristic
// floor up to depthLimit, so the first solution found is the shortest for
// this leaf. Returns the move list, or null.
function searchPhase2(st: SearchState, cp0: number, ep0: number, es0: number, depthLimit: number): number[] | null {
  const h = h2(cp0, ep0, es0);
  if (h > depthLimit) return null;
  const cpStack: number[] = new Array(depthLimit + 1);
  const epStack: number[] = new Array(depthLimit + 1);
  const esStack: number[] = new Array(depthLimit + 1);
  cpStack[0] = cp0; epStack[0] = ep0; esStack[0] = es0;
  const path: number[] = new Array(depthLimit);
  const candBuf: number[] = new Array(20 * 10);
  const candHBuf: number[] = new Array(20 * 10);

  function dfs(depth: number, target: number, prevFace: number): boolean {
    st.nodes++;
    st.nodes2++;
    if (st.nodes > st.budget) {
      if (st.budget < NODE_LIMIT) st.leafAborted = true; else st.aborted = true;
      return false;
    }
    const rem = target - depth;
    if (rem === 0) return cpStack[depth] === 0 && epStack[depth] === 0 && esStack[depth] === 0;
    const base = depth * 10;
    let nc = 0;
    const cpD = cpStack[depth];
    const epD = epStack[depth];
    const esD = esStack[depth];
    for (let j = 0; j < 10; j++) {
      const m = PHASE2_MOVES[j];
      const face = Math.floor(m / 3);
      if (face === prevFace) continue;
      if (prevFace >= 0 && face === OPPOSITE[prevFace] && face < prevFace) continue;
      const ncp = CP_MOVE[cpD * 10 + j];
      const nep = EP_MOVE[epD * 10 + j];
      const nes = ES_MOVE[esD * 10 + j];
      const hh = h2(ncp, nep, nes);
      if (hh > rem - 1) continue;
      candBuf[base + nc] = j;
      candHBuf[base + nc] = hh;
      nc++;
    }
    for (let i = 1; i < nc; i++) {
      const cj = candBuf[base + i];
      const ch = candHBuf[base + i];
      let k = i - 1;
      while (k >= 0 && candHBuf[base + k] > ch) { candBuf[base + k + 1] = candBuf[base + k]; candHBuf[base + k + 1] = candHBuf[base + k]; k--; }
      candBuf[base + k + 1] = cj; candHBuf[base + k + 1] = ch;
    }
    for (let i = 0; i < nc; i++) {
      const j = candBuf[base + i];
      const m = PHASE2_MOVES[j];
      cpStack[depth + 1] = CP_MOVE[cpD * 10 + j];
      epStack[depth + 1] = EP_MOVE[epD * 10 + j];
      esStack[depth + 1] = ES_MOVE[esD * 10 + j];
      path[depth] = m;
      if (dfs(depth + 1, target, Math.floor(m / 3))) return true;
      if (st.aborted || st.leafAborted) return false;
    }
    return false;
  }

  for (let d = h; d <= depthLimit; d++) {
    const before = st.nodes;
    if (dfs(0, d, -1)) return path.slice(0, d);
    if (st.aborted || st.leafAborted) return null;
  }
  return null;
}

// Solve one cube. Returns the move numbers of the best solution found.
function solveCube(c0: Cubie): number[] {
  const st: SearchState = { nodes: 0, nodes1: 0, nodes2: 0, aborted: false, budget: NODE_LIMIT, leafAborted: false, bestLen: Infinity, bestMoves: [], leavesTried: 0, leafLimit: 100000000 };
  const t0 = twistOf(c0.co);
  const f0 = flipOf(c0.eo);
  const s0 = sliceOf(c0.ep);
  const startH = h1(t0, f0, s0);

  // Phase-2 state of the cube after a phase-1 prefix: derived from the
  // cubie by applying the prefix moves.
  function tryPhase2(prefix: number[], cp: number, ep: number, es: number, d1: number): void {
    const hh = h2(cp, ep, es);
    const limit = st.bestLen === Infinity ? 18 : st.bestLen - d1 - 1;
    if (limit < 0) return;
    // A leaf whose phase-2 floor already exceeds what we need is skipped.
    if (st.bestLen === Infinity ? hh > 14 : hh > limit) return;
    st.leafAborted = false;
    st.budget = st.nodes + (hh <= 9 ? 100000 : LEAF_NODE_CAP);
    const p2 = searchPhase2(st, cp, ep, es, limit);
    st.budget = NODE_LIMIT;
    if (p2 !== null) {
      const total = d1 + p2.length;
      if (total < st.bestLen) {
        st.bestLen = total;
        st.bestMoves = prefix.concat(p2);
      }
    }
  }

  // Phase 1 DFS to exactly depth d1, enumerating G1 leaves. Coordinate
  // stacks only; the cubie is rebuilt from the path at a leaf.
  const tStack: number[] = new Array(14);
  const fStack: number[] = new Array(14);
  const sStack: number[] = new Array(14);
  function dfs1(depth: number, d1: number, prevFace: number, path: number[]): void {
    if (st.aborted || st.leavesTried >= st.leafLimit) return;
    st.nodes++;
    st.nodes1++;
    if (st.nodes > NODE_LIMIT) { st.aborted = true; return; }
    const t = tStack[depth];
    const f = fStack[depth];
    const s = sStack[depth];
    const rem = d1 - depth;
    if (rem === 0) {
      if (t === 0 && f === 0 && s === 0) {
        st.leavesTried++;
        const cube = { cp: c0.cp.slice(), co: c0.co.slice(), ep: c0.ep.slice(), eo: c0.eo.slice() };
        for (const m of path) applyMove(cube, m);
        tryPhase2(path.slice(), cpIndexOf(cube.cp), epUDIndexOf(cube.ep), esIndexOf(cube.ep), d1);
      }
      return;
    }
    const cand: number[] = [];
    const candH: number[] = [];
    for (let m = 0; m < 18; m++) {
      const face = Math.floor(m / 3);
      if (face === prevFace) continue;
      if (prevFace >= 0 && face === OPPOSITE[prevFace] && face < prevFace) continue;
      const nt = TWIST_MOVE[t * 18 + m];
      const nf = FLIP_MOVE[f * 18 + m];
      const ns = SLICE_MOVE[s * 18 + m];
      const hh = h1(nt, nf, ns);
      if (hh > rem - 1) continue;
      cand.push(m);
      candH.push(hh);
    }
    for (let i = 1; i < cand.length; i++) {
      const cm = cand[i];
      const ch = candH[i];
      let k = i - 1;
      while (k >= 0 && candH[k] > ch) { cand[k + 1] = cand[k]; candH[k + 1] = candH[k]; k--; }
      cand[k + 1] = cm; candH[k + 1] = ch;
    }
    for (let i = 0; i < cand.length; i++) {
      const m = cand[i];
      tStack[depth + 1] = TWIST_MOVE[t * 18 + m];
      fStack[depth + 1] = FLIP_MOVE[f * 18 + m];
      sStack[depth + 1] = SLICE_MOVE[s * 18 + m];
      path.push(m);
      dfs1(depth + 1, d1, Math.floor(m / 3), path);
      path.pop();
      if (st.aborted || st.leavesTried >= st.leafLimit) return;
    }
  }

  for (let d1 = startH; d1 <= 12; d1++) {
    if (st.bestLen !== Infinity && d1 >= st.bestLen) break;
    tStack[0] = t0; fStack[0] = f0; sStack[0] = s0;
    // Enumerate leaves under every first move, so the leaves tried are
    // diverse instead of all sharing one prefix.
    for (let m1 = 0; m1 < 18; m1++) {
      const nt = TWIST_MOVE[t0 * 18 + m1];
      const nf = FLIP_MOVE[f0 * 18 + m1];
      const ns = SLICE_MOVE[s0 * 18 + m1];
      if (h1(nt, nf, ns) > d1 - 1) continue;
      st.leavesTried = 0;
      tStack[1] = nt; fStack[1] = nf; sStack[1] = ns;
      dfs1(1, d1, Math.floor(m1 / 3), [m1]);
      if (st.aborted) break;
      if (st.bestLen !== Infinity && st.bestLen <= 17) break;
    }
    if (st.aborted) break;
    // If we already have a strong solution and deeper phase 1 is unlikely
    // to beat it by more than the phase-2 floor, stop early.
    if (st.bestLen !== Infinity && st.bestLen <= 17) break;
    if (st.bestLen !== Infinity && st.bestLen <= 19 && d1 >= startH + 5) break;
  }

  if (st.bestMoves.length === 0) {
    // Last resort: widen the search once with a larger leaf budget.
    st.aborted = false;
    st.nodes = 0;
    st.leafLimit = 400;
    for (let d1 = startH; d1 <= 12; d1++) {
      st.leavesTried = 0;
      tStack[0] = t0; fStack[0] = f0; sStack[0] = s0;
      dfs1(0, d1, -1, []);
      if (st.bestMoves.length > 0 || st.aborted) break;
    }
  }
  return st.bestMoves;
}

// --------------------------------------------------------------------- main
function main(): void {
  buildMoveTables();
  buildPruneTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = parseFacelets(facelets);
    const moves = solveCube(cube);
    if (moves.length === 0) throw new Error(`${id}: no solution found`);
    // Verify by replaying the solution on the cube before writing it out.
    const check = { cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() };
    for (const m of moves) applyMove(check, m);
    if (!isSolved(check)) throw new Error(`${id}: solution does not solve the cube`);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAME[m]).join(' ') + '\n');
  }
}

main();
