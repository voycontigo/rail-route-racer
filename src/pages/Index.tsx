import React, { useState, useEffect, useCallback, useRef, Suspense, lazy } from 'react';

const Train3D = lazy(() => import('@/components/Train3D'));

const webglAvailable = (): boolean => {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
};
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// ── Types ──────────────────────────────────────────────
type TrackType = 'straight_v' | 'straight_h' | 'curve_br' | 'curve_bl' | 'curve_tr' | 'curve_tl';
type TunnelType = 'tunnel_h' | 'tunnel_v';
type CellContent = 'empty' | 'obstacle' | 'station_start' | 'station_end' | TrackType | TunnelType;
type Direction = 'top' | 'right' | 'bottom' | 'left';
type GameScreen = 'menu' | 'playing' | 'animating' | 'success' | 'fail';
type Difficulty = 'easy' | 'medium' | 'hard';

// ── Constants ──────────────────────────────────────────
const PIECE_INFO: { type: TrackType; name: string }[] = [
  { type: 'straight_v', name: '↕ Vertical' },
  { type: 'straight_h', name: '↔ Horizontal' },
  { type: 'curve_bl', name: '↓← Curva' },
  { type: 'curve_br', name: '↓→ Curva' },
  { type: 'curve_tl', name: '↑← Curva' },
  { type: 'curve_tr', name: '↑→ Curva' },
];

const TRACK_CONNECTIONS: Record<string, Direction[]> = {
  straight_v: ['top', 'bottom'],
  straight_h: ['left', 'right'],
  curve_br: ['bottom', 'right'],
  curve_bl: ['bottom', 'left'],
  curve_tr: ['top', 'right'],
  curve_tl: ['top', 'left'],
  tunnel_h: ['left', 'right'],
  tunnel_v: ['top', 'bottom'],
  station_start: ['right', 'bottom'],
  station_end: ['left', 'top'],
};

const OPPOSITE: Record<Direction, Direction> = {
  top: 'bottom', right: 'left', bottom: 'top', left: 'right',
};

const DELTAS: Record<Direction, [number, number]> = {
  top: [-1, 0], right: [0, 1], bottom: [1, 0], left: [0, -1],
};

const BOARD_SIZES = [3, 4, 5, 6, 7, 8, 9, 10];

// ── Board Generation ───────────────────────────────────
function isPassable(cell: CellContent): boolean {
  // Cells the train could potentially traverse (not stations/obstacles)
  return cell !== 'obstacle' && cell !== 'station_start' && cell !== 'station_end';
}

function isReachable(grid: CellContent[][], size: number): boolean {
  const visited = new Set<string>();
  const queue: [number, number][] = [];

  for (const [dr, dc] of [[0, 1], [1, 0]]) {
    const r = dr, c = dc;
    if (r < size && c < size && isPassable(grid[r][c])) {
      queue.push([r, c]);
      visited.add(`${r},${c}`);
    }
  }

  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    if ((r === size - 1 && c === size - 2) || (r === size - 2 && c === size - 1)) {
      return true;
    }
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < size && nc >= 0 && nc < size && !visited.has(`${nr},${nc}`)) {
        if (isPassable(grid[nr][nc])) {
          visited.add(`${nr},${nc}`);
          queue.push([nr, nc]);
        }
      }
    }
  }
  return false;
}

function getTunnelIndex(grid: CellContent[][], size: number): Map<string, number> {
  const tunnels = new Map<string, number>();
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c] === 'tunnel_h' || grid[r][c] === 'tunnel_v') {
        tunnels.set(`${r},${c}`, tunnels.size);
      }
    }
  }
  return tunnels;
}

// A valid puzzle route must respect each tunnel's axis, use every tunnel,
// and never enter the same tunnel twice.
export function isReachableWithTunnels(grid: CellContent[][], size: number): boolean {
  const tunnelIndex = getTunnelIndex(grid, size);
  const allTunnelsMask = (1 << tunnelIndex.size) - 1;
  type State = [number, number, Direction | null, number];
  const visited = new Set<string>(['0,0,null,0']);
  const queue: State[] = [[0, 0, null, 0]];

  while (queue.length > 0) {
    const state = queue.shift();
    if (!state) break;
    const [r, c, entry, tunnelMask] = state;
    if (r === size - 1 && c === size - 1 && tunnelMask === allTunnelsMask) return true;

    const cell = grid[r][c];
    let allowedExits: Direction[] = ['top', 'right', 'bottom', 'left'];
    if (cell === 'tunnel_h') {
      if (entry !== 'left' && entry !== 'right') continue;
      allowedExits = [OPPOSITE[entry]];
    } else if (cell === 'tunnel_v') {
      if (entry !== 'top' && entry !== 'bottom') continue;
      allowedExits = [OPPOSITE[entry]];
    }
    for (const dir of allowedExits) {
      const [dr, dc] = DELTAS[dir];
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      if (grid[nr][nc] === 'obstacle') continue;

      const nextEntry = OPPOSITE[dir];
      const nextCell = grid[nr][nc];
      if (nextCell === 'tunnel_h' && nextEntry !== 'left' && nextEntry !== 'right') continue;
      if (nextCell === 'tunnel_v' && nextEntry !== 'top' && nextEntry !== 'bottom') continue;

      let nextMask = tunnelMask;
      const tunnelBitIndex = tunnelIndex.get(`${nr},${nc}`);
      if (tunnelBitIndex !== undefined) {
        const bit = 1 << tunnelBitIndex;
        if ((tunnelMask & bit) !== 0) continue;
        nextMask |= bit;
      }

      const key = `${nr},${nc},${nextEntry},${nextMask}`;
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push([nr, nc, nextEntry, nextMask]);
    }
  }
  return false;
}

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Monotone (right/down) run-based walk between two cells. Because every
// step moves right or down, the resulting path never revisits a cell.
function monotoneSegment(from: [number, number], to: [number, number]): [number, number][] {
  const moves: ('R' | 'D')[] = [];
  let rights = to[1] - from[1];
  let downs = to[0] - from[0];
  let last: 'R' | 'D' | null = null;
  while (rights > 0 || downs > 0) {
    let dir: 'R' | 'D';
    if (rights === 0) dir = 'D';
    else if (downs === 0) dir = 'R';
    else if (last && Math.random() < 0.35) dir = last === 'R' ? 'D' : 'R';
    else dir = last ?? (Math.random() < 0.5 ? 'R' : 'D');
    // Runs of 2-3 cells create straight stretches where tunnels can sit.
    const available = dir === 'R' ? rights : downs;
    const run = Math.min(available, 1 + Math.floor(Math.random() * 3));
    for (let i = 0; i < run; i++) moves.push(dir);
    if (dir === 'R') rights -= run; else downs -= run;
    last = dir;
  }
  const path: [number, number][] = [];
  let [r, c] = from;
  for (const m of moves) {
    if (m === 'R') c++; else r++;
    path.push([r, c]);
  }
  return path;
}

// Distance from a cell to the nearest board edge (0 = on the edge).
function edgeDistance(r: number, c: number, size: number): number {
  return Math.min(r, c, size - 1 - r, size - 1 - c);
}

function buildGuaranteedRoute(size: number, tunnelCount: number): {
  path: [number, number][];
  tunnels: { r: number; c: number; type: TunnelType }[];
} {
  // Route through 1-2 random waypoints in the inner part of the board so the
  // solution (and therefore the tunnels) run through the centre.
  const inner = (): number => {
    if (size <= 3) return 1;
    const margin = size >= 7 ? 2 : 1;
    return margin + Math.floor(Math.random() * (size - 2 * margin));
  };
  const waypoints: [number, number][] = [];
  const wpCount = size >= 7 && Math.random() < 0.6 ? 2 : 1;
  for (let i = 0; i < wpCount; i++) waypoints.push([inner(), inner()]);
  waypoints.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
  // Keep waypoints mutually reachable with right/down moves only.
  if (waypoints.length === 2) {
    waypoints[1] = [Math.max(waypoints[0][0], waypoints[1][0]), Math.max(waypoints[0][1], waypoints[1][1])];
  }

  const path: [number, number][] = [[0, 0]];
  let current: [number, number] = [0, 0];
  for (const target of [...waypoints, [size - 1, size - 1] as [number, number]]) {
    path.push(...monotoneSegment(current, target));
    current = target;
  }

  const candidates: { index: number; r: number; c: number; type: TunnelType }[] = [];
  for (let i = 1; i < path.length - 1; i++) {
    const previous = path[i - 1];
    const current = path[i];
    const next = path[i + 1];
    if (previous[0] === current[0] && current[0] === next[0]) {
      candidates.push({ index: i, r: current[0], c: current[1], type: 'tunnel_h' });
    } else if (previous[1] === current[1] && current[1] === next[1]) {
      candidates.push({ index: i, r: current[0], c: current[1], type: 'tunnel_v' });
    }
  }

  // Prefer central candidates: weighted random order by distance to the edge.
  const ordered = candidates
    .map(cand => ({ cand, key: Math.random() * (1 + 2 * edgeDistance(cand.r, cand.c, size)) }))
    .sort((a, b) => b.key - a.key)
    .map(x => x.cand);

  const selected: typeof candidates = [];
  if (tunnelCount > 0) {
    for (const candidate of ordered) {
      if (selected.every(existing => Math.abs(existing.index - candidate.index) > 1)) {
        selected.push(candidate);
        if (selected.length === tunnelCount) break;
      }
    }
  }

  return { path, tunnels: selected.map(({ r, c, type }) => ({ r, c, type })) };
}

const isTunnelCell = (cell: CellContent): boolean => cell === 'tunnel_h' || cell === 'tunnel_v';

// Checks a concrete start→end route the way the player has to build it:
// one piece per cell (no cell used twice, so no track crosses another),
// tunnels entered along their axis, every tunnel used, and on hard the
// fuel never runs out.
export function isValidRoute(
  grid: CellContent[][],
  size: number,
  route: [number, number][],
  coal?: Set<string>,
): boolean {
  if (route.length < 2) return false;
  const [sr, sc] = route[0];
  const [er, ec] = route[route.length - 1];
  if (sr !== 0 || sc !== 0 || er !== size - 1 || ec !== size - 1) return false;
  const seen = new Set<string>();
  let fuel = INITIAL_FUEL_CELLS;
  for (let i = 0; i < route.length; i++) {
    const [r, c] = route[i];
    if (r < 0 || r >= size || c < 0 || c >= size) return false;
    const key = `${r},${c}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const cell = grid[r][c];
    if (cell === 'obstacle') return false;
    if (i > 0) {
      const [pr, pc] = route[i - 1];
      if (Math.abs(pr - r) + Math.abs(pc - c) !== 1) return false;
      if (coal) {
        fuel -= 1;
        if (fuel < 0) return false;
        if (coal.has(key)) fuel = Math.min(INITIAL_FUEL_CELLS, fuel + FUEL_PER_COAL);
      }
    }
    if (isTunnelCell(cell)) {
      if (i === 0 || i === route.length - 1) return false;
      const [pr, pc] = route[i - 1];
      const [nr, nc] = route[i + 1];
      const horizontal = pr === r && nr === r;
      const vertical = pc === c && nc === c;
      if (cell === 'tunnel_h' && !horizontal) return false;
      if (cell === 'tunnel_v' && !vertical) return false;
    }
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (isTunnelCell(grid[r][c]) && !seen.has(`${r},${c}`)) return false;
    }
  }
  return true;
}

// Exhaustive search for a route that never reuses a cell (see isValidRoute).
// Returns the route, null if none exists, or 'unknown' if the search budget ran out.
export function findSimpleRoute(
  grid: CellContent[][],
  size: number,
  coal?: Set<string>,
  budget = 200000,
): [number, number][] | null | 'unknown' {
  const tunnels: [number, number][] = [];
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (isTunnelCell(grid[r][c])) tunnels.push([r, c]);
  const visited: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const route: [number, number][] = [[0, 0]];
  visited[0][0] = true;
  let nodes = 0;
  let tunnelsUsed = 0;

  const tunnelUsed: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  // Prune: from the current cell, the end and every unused tunnel (with both
  // of its axis neighbours free) must still be reachable through free cells.
  const stillPossible = (r: number, c: number): boolean => {
    const seen: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
    const queue: [number, number][] = [[r, c]];
    seen[r][c] = true;
    while (queue.length) {
      const [qr, qc] = queue.pop() as [number, number];
      for (const [dr, dc] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const nr = qr + dr, nc = qc + dc;
        if (nr < 0 || nr >= size || nc < 0 || nc >= size || seen[nr][nc] || visited[nr][nc]) continue;
        const cell = grid[nr][nc];
        if (cell === 'obstacle' || cell === 'station_start') continue;
        seen[nr][nc] = true;
        if (!(nr === size - 1 && nc === size - 1)) queue.push([nr, nc]);
      }
    }
    if (!seen[size - 1][size - 1]) return false;
    for (const [tr, tc] of tunnels) {
      if (tunnelUsed[tr][tc]) continue;
      if (!seen[tr][tc]) return false;
      const sides: [number, number][] = grid[tr][tc] === 'tunnel_h' ? [[tr, tc - 1], [tr, tc + 1]] : [[tr - 1, tc], [tr + 1, tc]];
      for (const [sr, sc] of sides) {
        if (sr < 0 || sr >= size || sc < 0 || sc >= size) return false;
        if (visited[sr][sc] && !(sr === r && sc === c)) return false;
        if (grid[sr][sc] === 'obstacle') return false;
      }
    }
    return true;
  };

  const dfs = (r: number, c: number, entry: Direction | null, fuel: number): boolean | 'unknown' => {
    if (++nodes > budget) return 'unknown';
    if (r === size - 1 && c === size - 1) return tunnelsUsed === tunnels.length;
    if (!stillPossible(r, c)) return false;
    const cell = grid[r][c];
    let exits: Direction[] = ['right', 'bottom', 'left', 'top'];
    if (cell === 'tunnel_h' || cell === 'tunnel_v') exits = [OPPOSITE[entry as Direction]];
    // Head for the nearest unused tunnel first, then for the end.
    let target: [number, number] = [size - 1, size - 1];
    let bestDist = Infinity;
    if (!isTunnelCell(cell)) {
      for (const [tr, tc] of tunnels) {
        if (tunnelUsed[tr][tc]) continue;
        // Aim at the tunnel mouth (an axis neighbour), not the tunnel itself.
        const mouths: [number, number][] = grid[tr][tc] === 'tunnel_h' ? [[tr, tc - 1], [tr, tc + 1]] : [[tr - 1, tc], [tr + 1, tc]];
        for (const [mr, mc] of mouths) {
          const d = Math.abs(mr - r) + Math.abs(mc - c);
          if (d === 0) { bestDist = -1; target = [tr, tc]; }
          else if (d < bestDist) { bestDist = d; target = [mr, mc]; }
        }
      }
    }
    const distAfter = (d: Direction) => Math.abs(r + DELTAS[d][0] - target[0]) + Math.abs(c + DELTAS[d][1] - target[1]);
    exits = [...exits].sort((a, b) => distAfter(a) - distAfter(b));
    for (const dir of exits) {
      const [dr, dc] = DELTAS[dir];
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size || visited[nr][nc]) continue;
      const next = grid[nr][nc];
      if (next === 'obstacle' || next === 'station_start') continue;
      if (nr === size - 1 && nc === size - 1 && tunnelsUsed < tunnels.length) continue;
      const nextEntry = OPPOSITE[dir];
      if (next === 'tunnel_h' && nextEntry !== 'left' && nextEntry !== 'right') continue;
      if (next === 'tunnel_v' && nextEntry !== 'top' && nextEntry !== 'bottom') continue;
      let nfuel = fuel;
      if (coal) {
        nfuel = fuel - 1;
        if (nfuel < 0) continue;
        if (coal.has(`${nr},${nc}`)) nfuel = Math.min(INITIAL_FUEL_CELLS, nfuel + FUEL_PER_COAL);
      }
      const isT = isTunnelCell(next);
      visited[nr][nc] = true;
      if (isT) { tunnelsUsed++; tunnelUsed[nr][nc] = true; }
      route.push([nr, nc]);
      const res = dfs(nr, nc, nextEntry, nfuel);
      if (res === true || res === 'unknown') return res;
      route.pop();
      if (isT) { tunnelsUsed--; tunnelUsed[nr][nc] = false; }
      visited[nr][nc] = false;
    }
    return false;
  };

  const res = dfs(0, 0, null, INITIAL_FUEL_CELLS);
  if (res === 'unknown') return 'unknown';
  return res ? route : null;
}

function placeCoal(grid: CellContent[][], size: number, count: number, exclude: Set<string> = new Set()): Set<string> {
  const coal = new Set<string>();
  let placed = 0;
  let attempts = 0;
  while (placed < count && attempts < 400) {
    attempts++;
    const r = Math.floor(Math.random() * size);
    const c = Math.floor(Math.random() * size);
    const key = `${r},${c}`;
    if (grid[r][c] !== 'empty') continue;
    if (exclude.has(key)) continue;
    if (coal.has(key)) continue;
    coal.add(key);
    placed++;
  }
  return coal;
}

type GeneratedBoard = { grid: CellContent[][]; coal: Set<string>; route: [number, number][] };

function generateBoardOnce(size: number, difficulty: Difficulty): GeneratedBoard {
  const grid: CellContent[][] = Array.from({ length: size }, () => Array(size).fill('empty') as CellContent[]);
  grid[0][0] = 'station_start';
  grid[size - 1][size - 1] = 'station_end';

  const tunnelCount = difficulty === 'easy' ? 0 : size <= 4 ? 1 : size <= 6 ? 2 : 3;
  const guaranteed = buildGuaranteedRoute(size, tunnelCount);
  const protectedCells = new Set(guaranteed.path.map(([r, c]) => `${r},${c}`));
  for (const tunnel of guaranteed.tunnels) grid[tunnel.r][tunnel.c] = tunnel.type;

  const maxObstacles = Math.max(1, Math.floor(size * size * 0.15));
  let placed = 0;
  let attempts = 0;

  while (placed < maxObstacles && attempts < 500) {
    const r = Math.floor(Math.random() * size);
    const c = Math.floor(Math.random() * size);
    if (grid[r][c] === 'empty' && !protectedCells.has(`${r},${c}`)) {
      grid[r][c] = 'obstacle';
      if (!isReachable(grid, size)) {
        grid[r][c] = 'empty';
      } else {
        placed++;
      }
    }
    attempts++;
  }

  const coal = new Set<string>();
  if (difficulty === 'hard') {
    const coalCount = Math.max(2, Math.floor(size * 0.7));
    // Seed fuel stops on the guaranteed route before adding random coal.
    // A stop every five moves keeps this known solution within the fuel limit.
    for (let target = 5; target < guaranteed.path.length - 1; target += 5) {
      let index = target;
      while (index > 0) {
        const [r, c] = guaranteed.path[index];
        if (grid[r][c] === 'empty') {
          coal.add(`${r},${c}`);
          break;
        }
        index--;
      }
    }
    const randomCoal = placeCoal(grid, size, Math.max(0, coalCount - coal.size), coal);
    randomCoal.forEach(key => coal.add(key));
  }

  return { grid, coal, route: guaranteed.path };
}

// Final solvability check used both after generation and right before rendering:
// there must be a route the player can actually build with one piece per cell
// (never crossing an existing track) that uses every tunnel along its axis and,
// on hard, never runs out of fuel. A known witness route is checked first;
// otherwise an exhaustive search is run.
export function isBoardSolvable(
  grid: CellContent[][],
  size: number,
  difficulty: Difficulty,
  coal: Set<string>,
  route?: [number, number][],
): boolean {
  const fuelCoal = difficulty === 'hard' ? coal : undefined;
  if (route && isValidRoute(grid, size, route, fuelCoal)) return true;
  const found = findSimpleRoute(grid, size, fuelCoal);
  return Array.isArray(found) && isValidRoute(grid, size, found, fuelCoal);
}

export function generateBoard(size: number, difficulty: Difficulty): GeneratedBoard {
  // The board is built around a guaranteed route that is kept free of
  // obstacles; on hard, extra coal is added if that route would run dry.
  while (true) {
    const board = generateBoardOnce(size, difficulty);
    if (difficulty !== 'hard') {
      if (isBoardSolvable(board.grid, size, difficulty, board.coal, board.route)) return board;
      continue;
    }
    const { grid, coal, route } = board;
    for (let extra = 0; extra < 6; extra++) {
      if (isBoardSolvable(grid, size, difficulty, coal, route)) return board;
      const more = placeCoal(grid, size, 1, coal);
      if (more.size === 0) break;
      more.forEach((k) => coal.add(k));
    }
  }
}


// ── Path Finding ───────────────────────────────────────
function findPath(grid: CellContent[][], size: number): [number, number][] | null {
  const visited = new Set<string>();
  const parent = new Map<string, string | null>();
  const queue: [number, number][] = [[0, 0]];
  visited.add('0,0');
  parent.set('0,0', null);

  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    if (r === size - 1 && c === size - 1) {
      const path: [number, number][] = [];
      let key: string | null = `${r},${c}`;
      while (key !== null) {
        const [pr, pc] = key.split(',').map(Number);
        path.unshift([pr, pc]);
        key = parent.get(key) ?? null;
      }
      return path;
    }

    const cell = grid[r][c];
    const connections = TRACK_CONNECTIONS[cell];
    if (!connections) continue;

    for (const dir of connections) {
      const [dr, dc] = DELTAS[dir];
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      const nKey = `${nr},${nc}`;
      if (visited.has(nKey)) continue;

      const neighborCell = grid[nr][nc];
      const neighborConns = TRACK_CONNECTIONS[neighborCell];
      if (!neighborConns) continue;

      if (neighborConns.includes(OPPOSITE[dir])) {
        visited.add(nKey);
        parent.set(nKey, `${r},${c}`);
        queue.push([nr, nc]);
      }
    }
  }
  return null;
}

// ── SVG Track Renderer ─────────────────────────────────
const RAIL_COLOR = '#3E2723';
const SLEEPER_COLOR = '#6D4C41';
const RAIL_W = 4;
const SLEEPER_W = 3;

// Renders many small sleepers perpendicular to a path
function Sleepers({ points }: { points: { x: number; y: number; angle: number }[] }) {
  return (
    <>
      {points.map((p, i) => {
        const half = 14;
        const rad = (p.angle * Math.PI) / 180;
        const dx = Math.cos(rad) * half;
        const dy = Math.sin(rad) * half;
        return (
          <line
            key={i}
            x1={p.x - dx}
            y1={p.y - dy}
            x2={p.x + dx}
            y2={p.y + dy}
            stroke={SLEEPER_COLOR}
            strokeWidth={SLEEPER_W}
            strokeLinecap="round"
          />
        );
      })}
    </>
  );
}

// Generate sleeper positions along a straight line
function straightSleepers(horizontal: boolean): { x: number; y: number; angle: number }[] {
  const pts = [];
  const angle = horizontal ? 90 : 0; // perpendicular to track direction
  for (let t = 8; t <= 92; t += 12) {
    pts.push(horizontal ? { x: t, y: 50, angle } : { x: 50, y: t, angle });
  }
  return pts;
}

// Generate sleeper positions along a quarter-circle arc centered at (cx, cy) with radius r
// startAngle/endAngle in degrees
function arcSleepers(cx: number, cy: number, r: number, startAngle: number, endAngle: number): { x: number; y: number; angle: number }[] {
  const pts = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startAngle + (endAngle - startAngle) * t;
    const rad = (a * Math.PI) / 180;
    const x = cx + r * Math.cos(rad);
    const y = cy + r * Math.sin(rad);
    // Sleeper is along the radius direction (perpendicular to tangent)
    pts.push({ x, y, angle: a });
  }
  return pts;
}

function TrackSVG({ type }: { type: TrackType }) {
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" style={{ display: 'block' }}>
      {type === 'straight_v' && (
        <>
          <Sleepers points={straightSleepers(false)} />
          <line x1="36" y1="0" x2="36" y2="100" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
          <line x1="64" y1="0" x2="64" y2="100" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
        </>
      )}
      {type === 'straight_h' && (
        <>
          <Sleepers points={straightSleepers(true)} />
          <line x1="0" y1="36" x2="100" y2="36" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
          <line x1="0" y1="64" x2="100" y2="64" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
        </>
      )}
      {/* Curves: arc center at the corner of the cell, radius 50.
          curve_br: connects bottom & right -> center (100,100), arc 180→270 */}
      {type === 'curve_br' && (
        <>
          <Sleepers points={arcSleepers(100, 100, 50, 180, 270)} />
          <path d="M 36,100 A 64,64 0 0 1 100,36" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <path d="M 64,100 A 36,36 0 0 1 100,64" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
        </>
      )}
      {type === 'curve_bl' && (
        <>
          <Sleepers points={arcSleepers(0, 100, 50, 270, 360)} />
          <path d="M 64,100 A 64,64 0 0 0 0,36" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <path d="M 36,100 A 36,36 0 0 0 0,64" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
        </>
      )}
      {type === 'curve_tr' && (
        <>
          <Sleepers points={arcSleepers(100, 0, 50, 90, 180)} />
          <path d="M 36,0 A 64,64 0 0 0 100,64" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <path d="M 64,0 A 36,36 0 0 0 100,36" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
        </>
      )}
      {type === 'curve_tl' && (
        <>
          <Sleepers points={arcSleepers(0, 0, 50, 0, 90)} />
          <path d="M 64,0 A 64,64 0 0 1 0,64" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <path d="M 36,0 A 36,36 0 0 1 0,36" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
        </>
      )}
    </svg>
  );
}

// Station building SVG (fills the cell)
function StationSVG({ kind }: { kind: 'start' | 'end' }) {
  const roofColor = kind === 'start' ? '#1B5E20' : '#B71C1C';
  const wallColor = kind === 'start' ? '#A5D6A7' : '#FFCDD2';
  const accentColor = kind === 'start' ? '#2E7D32' : '#C62828';
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" style={{ display: 'block' }}>
      {/* Building base */}
      <rect x="8" y="38" width="84" height="54" fill={wallColor} stroke={accentColor} strokeWidth="2" />
      {/* Roof */}
      <polygon points="2,42 50,8 98,42" fill={roofColor} stroke="#000" strokeOpacity="0.2" strokeWidth="1" />
      {/* Chimney */}
      <rect x="70" y="14" width="10" height="18" fill={accentColor} />
      {/* Door */}
      <rect x="42" y="62" width="16" height="30" fill={accentColor} rx="2" />
      <circle cx="54" cy="78" r="1.5" fill="#FFD700" />
      {/* Windows */}
      <rect x="16" y="50" width="18" height="14" fill="#FFF9C4" stroke={accentColor} strokeWidth="1.5" />
      <line x1="25" y1="50" x2="25" y2="64" stroke={accentColor} strokeWidth="1" />
      <line x1="16" y1="57" x2="34" y2="57" stroke={accentColor} strokeWidth="1" />
      <rect x="66" y="50" width="18" height="14" fill="#FFF9C4" stroke={accentColor} strokeWidth="1.5" />
      <line x1="75" y1="50" x2="75" y2="64" stroke={accentColor} strokeWidth="1" />
      <line x1="66" y1="57" x2="84" y2="57" stroke={accentColor} strokeWidth="1" />
      {/* Sign */}
      <rect x="36" y="44" width="28" height="6" fill="#FFF" stroke={accentColor} strokeWidth="1" />
      <text x="50" y="49" textAnchor="middle" fontSize="5" fontWeight="bold" fill={accentColor}>
        {kind === 'start' ? 'INICIO' : 'FINAL'}
      </text>
    </svg>
  );
}

// Tunnel SVG: brown earth filling the cell, two black semicircular openings on the
// entry/exit edges, with a stone-block border framing the mouth and rails visible
// running through the passage.
function TunnelSVG({ orientation }: { orientation: 'h' | 'v' }) {
  const EARTH = '#8B5A2B';
  const EARTH_DARK = '#6B4423';
  const STONE = '#C68A55';
  const STONE_DARK = '#7A4A28';
  const HOLE = '#0A0A0A';
  const R = 26; // mouth radius

  // Scattered dirt specks for texture
  const specks = [
    [12, 18, 2.2], [22, 70, 1.8], [80, 22, 2], [88, 80, 2.4],
    [10, 50, 1.4], [90, 50, 1.6], [18, 90, 1.6], [82, 10, 1.4],
  ] as const;

  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" style={{ display: 'block' }}>
      <g transform={orientation === 'v' ? 'rotate(90 50 50)' : undefined}>
        {/* Earth background */}
        <rect x="0" y="0" width="100" height="100" fill={EARTH} />
        {specks.map(([x, y, r], i) => (
          <circle key={i} cx={x} cy={y} r={r} fill={EARTH_DARK} opacity="0.55" />
        ))}
        {/* Rails running through */}
        <line x1="0" y1="42" x2="100" y2="42" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
        <line x1="0" y1="58" x2="100" y2="58" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
        {/* Wooden sleepers in the open passage */}
        {[12, 28, 44, 60, 76, 92].map((x) => (
          <rect key={x} x={x - 3} y="38" width="6" height="24" fill="#5C3A1E" />
        ))}
        {/* Left mouth */}
        <path d={`M 0,${50 - R} A ${R},${R} 0 0 1 0,${50 + R} Z`} fill={HOLE} />
        {/* Right mouth */}
        <path d={`M 100,${50 - R} A ${R},${R} 0 0 0 100,${50 + R} Z`} fill={HOLE} />
        {/* Stone block borders */}
        <path d={`M 0,${50 - R} A ${R},${R} 0 0 1 0,${50 + R}`} fill="none" stroke={STONE} strokeWidth="6" />
        <path d={`M 0,${50 - R} A ${R},${R} 0 0 1 0,${50 + R}`} fill="none" stroke={STONE_DARK} strokeWidth="1.5" strokeDasharray="4 2" />
        <path d={`M 100,${50 - R} A ${R},${R} 0 0 0 100,${50 + R}`} fill="none" stroke={STONE} strokeWidth="6" />
        <path d={`M 100,${50 - R} A ${R},${R} 0 0 0 100,${50 + R}`} fill="none" stroke={STONE_DARK} strokeWidth="1.5" strokeDasharray="4 2" />
      </g>
    </svg>
  );
}

// Coal pile overlay
function CoalSVG() {
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" style={{ display: 'block' }}>
      <ellipse cx="50" cy="78" rx="28" ry="6" fill="rgba(0,0,0,0.25)" />
      <polygon points="22,75 50,40 78,75" fill="#212121" stroke="#000" strokeWidth="1.5" />
      <polygon points="32,72 50,48 68,72" fill="#424242" />
      <circle cx="42" cy="62" r="4" fill="#616161" />
      <circle cx="58" cy="68" r="3" fill="#616161" />
      <circle cx="50" cy="55" r="3" fill="#757575" opacity="0.7" />
    </svg>
  );
}

function TrainSVG() {
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" style={{ display: 'block' }}>
      <ellipse cx="48" cy="78" rx="34" ry="8" fill="hsl(var(--foreground) / 0.18)" />
      <rect x="18" y="38" width="54" height="28" rx="6" fill="hsl(var(--game-train))" stroke="hsl(var(--foreground) / 0.45)" strokeWidth="2" />
      <rect x="20" y="24" width="24" height="20" rx="4" fill="hsl(var(--primary))" stroke="hsl(var(--foreground) / 0.45)" strokeWidth="2" />
      <rect x="26" y="29" width="12" height="9" rx="2" fill="hsl(var(--background) / 0.8)" />
      <rect x="66" y="45" width="14" height="14" rx="3" fill="hsl(var(--destructive))" stroke="hsl(var(--foreground) / 0.45)" strokeWidth="2" />
      <polygon points="80,48 93,55 80,62" fill="hsl(var(--destructive))" stroke="hsl(var(--foreground) / 0.45)" strokeWidth="2" />
      <rect x="58" y="27" width="10" height="15" rx="2" fill="hsl(var(--foreground) / 0.75)" />
      <circle cx="65" cy="20" r="5" fill="hsl(var(--muted-foreground) / 0.35)" />
      <circle cx="73" cy="15" r="4" fill="hsl(var(--muted-foreground) / 0.25)" />
      <circle cx="28" cy="70" r="8" fill="hsl(var(--foreground) / 0.82)" />
      <circle cx="52" cy="70" r="8" fill="hsl(var(--foreground) / 0.82)" />
      <circle cx="28" cy="70" r="3" fill="hsl(var(--background))" />
      <circle cx="52" cy="70" r="3" fill="hsl(var(--background))" />
    </svg>
  );
}

// ── Train position helper ──────────────────────────────
function normalizeAngle(angle: number): number {
  return ((angle + 180) % 360 + 360) % 360 - 180;
}

function sideBetween(from: [number, number], to: [number, number]): Direction {
  const dr = to[0] - from[0];
  const dc = to[1] - from[1];
  if (dr === -1) return 'top';
  if (dr === 1) return 'bottom';
  if (dc === 1) return 'right';
  return 'left';
}

function sidePoint(side: Direction): { x: number; y: number } {
  switch (side) {
    case 'top': return { x: 50, y: 0 };
    case 'right': return { x: 100, y: 50 };
    case 'bottom': return { x: 50, y: 100 };
    case 'left': return { x: 0, y: 50 };
  }
}

function angleBetween(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return normalizeAngle(Math.atan2(b.y - a.y, b.x - a.x) * (180 / Math.PI));
}

const CURVE_GEOMETRY: Record<TrackType, { cx: number; cy: number; sideAngles: Partial<Record<Direction, number>> } | null> = {
  straight_v: null,
  straight_h: null,
  curve_br: { cx: 100, cy: 100, sideAngles: { bottom: 180, right: 270 } },
  curve_bl: { cx: 0, cy: 100, sideAngles: { bottom: 0, left: 270 } },
  curve_tr: { cx: 100, cy: 0, sideAngles: { top: 180, right: 90 } },
  curve_tl: { cx: 0, cy: 0, sideAngles: { top: 0, left: 90 } },
};

function getTrainVisual(angle: number): { rotation: number; flip: boolean } {
  const normalized = normalizeAngle(angle);
  const flip = normalized > 90 || normalized < -90;
  return {
    rotation: flip ? normalizeAngle(normalized - 180) : normalized,
    flip,
  };
}

// Returns pixel offset (0-100%) within the grid and a forward-facing tangent angle
function getTrainPixelPos(
  path: [number, number][],
  index: number,
  progress: number,
  boardSize: number,
  grid: CellContent[][]
): { x: number; y: number; angle: number } {
  const safeIndex = Math.min(index, path.length - 1);
  const [r, c] = path[safeIndex];
  const clampedProgress = Math.max(0, Math.min(progress, 1));
  const cellPct = 100 / boardSize;

  let local = { x: 50, y: 50 };
  let angle = 0;

  if (safeIndex === 0 && path.length > 1) {
    const exitSide = sideBetween(path[0], path[1]);
    const start = { x: 50, y: 50 };
    const end = sidePoint(exitSide);
    local = {
      x: start.x + (end.x - start.x) * clampedProgress,
      y: start.y + (end.y - start.y) * clampedProgress,
    };
    angle = angleBetween(start, end);
  } else if (safeIndex === path.length - 1 && path.length > 1) {
    const entrySide = sideBetween(path[safeIndex], path[safeIndex - 1]);
    const start = sidePoint(entrySide);
    const end = { x: 50, y: 50 };
    local = {
      x: start.x + (end.x - start.x) * clampedProgress,
      y: start.y + (end.y - start.y) * clampedProgress,
    };
    angle = angleBetween(start, end);
  } else {
    const entrySide = sideBetween(path[safeIndex], path[safeIndex - 1]);
    const exitSide = sideBetween(path[safeIndex], path[safeIndex + 1]);
    const cellType = grid[r][c] as TrackType;
    const curve = CURVE_GEOMETRY[cellType];

    if (curve && curve.sideAngles[entrySide] !== undefined && curve.sideAngles[exitSide] !== undefined) {
      const startAngle = curve.sideAngles[entrySide]!;
      const endAngle = curve.sideAngles[exitSide]!;
      const delta = normalizeAngle(endAngle - startAngle);
      const polar = startAngle + delta * clampedProgress;
      const rad = (polar * Math.PI) / 180;
      local = {
        x: curve.cx + 50 * Math.cos(rad),
        y: curve.cy + 50 * Math.sin(rad),
      };
      angle = normalizeAngle(polar + (delta >= 0 ? 90 : -90));
    } else {
      const start = sidePoint(entrySide);
      const end = sidePoint(exitSide);
      local = {
        x: start.x + (end.x - start.x) * clampedProgress,
        y: start.y + (end.y - start.y) * clampedProgress,
      };
      angle = angleBetween(start, end);
    }
  }

  return {
    x: (c + local.x / 100) * cellPct,
    y: (r + local.y / 100) * cellPct,
    angle,
  };
}

// ── Cell Component ─────────────────────────────────────
function CellView({
  content,
  onClick,
  isOnPath,
  disabled,
  hasCoal,
}: {
  content: CellContent;
  onClick: () => void;
  isOnPath: boolean;
  disabled: boolean;
  hasCoal: boolean;
}) {
  const isTrack = PIECE_INFO.some(p => p.type === content);
  const isTunnel = content === 'tunnel_h' || content === 'tunnel_v';
  const isStation = content === 'station_start' || content === 'station_end';

  return (
    <button
      onClick={onClick}
      disabled={disabled || isTunnel}
      className={`
        relative aspect-square w-full border border-border/50 rounded-sm transition-all duration-150 overflow-hidden
        ${content === 'empty' ? 'bg-game-grass hover:brightness-110 cursor-pointer' : ''}
        ${content === 'obstacle' ? 'bg-game-rock cursor-not-allowed' : ''}
        ${isStation ? 'cursor-not-allowed bg-game-grass' : ''}
        ${isTunnel ? 'bg-game-grass cursor-not-allowed' : ''}
        ${isTrack ? 'bg-game-cell cursor-pointer hover:brightness-95' : ''}
        ${isOnPath && !isStation && !isTunnel ? 'ring-2 ring-game-train' : ''}
      `}
    >
      {content === 'station_start' && (
        <div className="absolute inset-0"><StationSVG kind="start" /></div>
      )}
      {content === 'station_end' && (
        <div className="absolute inset-0"><StationSVG kind="end" /></div>
      )}
      {content === 'obstacle' && (
        <div className="absolute inset-0 flex items-center justify-center">
          <svg viewBox="0 0 100 100" className="w-[85%] h-[85%]">
            <polygon points="50,8 82,25 90,55 75,85 45,92 15,78 8,45 25,18" fill="#78909C" />
            <polygon points="50,14 76,28 83,53 70,78 47,84 22,72 15,45 30,22" fill="#90A4AE" />
            <line x1="40" y1="30" x2="55" y2="55" stroke="#607D8B" strokeWidth="2" />
            <line x1="55" y1="55" x2="45" y2="70" stroke="#607D8B" strokeWidth="2" />
            <line x1="55" y1="55" x2="70" y2="60" stroke="#607D8B" strokeWidth="2" />
            <polygon points="35,22 50,18 45,32" fill="#B0BEC5" opacity="0.6" />
          </svg>
        </div>
      )}
      {isTrack && (
        <div className="absolute inset-0">
          <TrackSVG type={content as TrackType} />
        </div>
      )}
      {isTunnel && (
        <div className="absolute inset-0">
          <TunnelSVG orientation={content === 'tunnel_h' ? 'h' : 'v'} />
        </div>
      )}
      {hasCoal && !isStation && !isTunnel && (
        <div className="absolute inset-0 pointer-events-none flex items-end justify-center">
          <div className="w-[55%] h-[55%]"><CoalSVG /></div>
        </div>
      )}
    </button>
  );
}

// ── Main Component ─────────────────────────────────────
const DIFFICULTIES: { id: Difficulty; label: string; emoji: string; desc: string }[] = [
  { id: 'easy', label: 'Fácil', emoji: '🟢', desc: 'Solo vías' },
  { id: 'medium', label: 'Medio', emoji: '🟡', desc: 'Con túneles' },
  { id: 'hard', label: 'Difícil', emoji: '🔴', desc: 'Túneles + combustible' },
];

export const FUEL_PER_COAL = 6; // cells of fuel each coal pickup grants
export const INITIAL_FUEL_CELLS = 8; // initial fuel in number of cells

const Index = () => {
  const [screen, setScreen] = useState<GameScreen>('menu');
  const [boardSize, setBoardSize] = useState(5);
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [grid, setGrid] = useState<CellContent[][]>([]);
  const [coal, setCoal] = useState<Set<string>>(new Set());
  const [collectedCoal, setCollectedCoal] = useState<Set<string>>(new Set());
  const [selectedPiece, setSelectedPiece] = useState<TrackType>('straight_v');
  const [trainPath, setTrainPath] = useState<[number, number][] | null>(null);
  const [trainIndex, setTrainIndex] = useState(0);
  const [trainProgress, setTrainProgress] = useState(0); // 0..1 interpolation
  const [fuel, setFuel] = useState(INITIAL_FUEL_CELLS);
  const [maxFuel] = useState(INITIAL_FUEL_CELLS);
  const [message, setMessage] = useState('');
  const [boardBlocked, setBoardBlocked] = useState(false);
  const [show3D, setShow3D] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const animFrameRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);

  const startGame = useCallback((size: number, diff: Difficulty) => {
    // Final safety net: only render a board that is provably solvable
    // (route start→end crossing every tunnel exactly once, and fuel-feasible on hard).
    let newGrid: CellContent[][] = [];
    let newCoal: Set<string> = new Set();
    let ok = false;
    for (let attempt = 0; attempt < 10 && !ok; attempt++) {
      const board = generateBoard(size, diff);
      newGrid = board.grid;
      newCoal = board.coal;
      ok = isBoardSolvable(newGrid, size, diff, newCoal, board.route);
    }
    setBoardBlocked(!ok);
    setBoardSize(size);
    setDifficulty(diff);
    setGrid(newGrid);
    setCoal(newCoal);
    setCollectedCoal(new Set());
    setScreen('playing');
    setShow3D(false);
    setTrainPath(null);
    setTrainIndex(0);
    setFuel(INITIAL_FUEL_CELLS);
    setMessage(ok ? '' : 'No se ha podido generar un tablero resoluble. Pulsa "Nuevo tablero". ⚠️');
    setSelectedPiece('straight_v');
  }, []);


  const handleCellClick = useCallback((r: number, c: number) => {
    if (screen !== 'playing') return;
    setGrid(prev => {
      const cell = prev[r][c];
      if (cell === 'obstacle' || cell === 'station_start' || cell === 'station_end' || cell === 'tunnel_h' || cell === 'tunnel_v') return prev;
      // Empty cell: place the selected piece. Placed piece: remove it.
      const next: CellContent = cell === 'empty' ? selectedPiece : 'empty';
      const newGrid = prev.map(row => [...row]);
      newGrid[r][c] = next;
      return newGrid;
    });
    setMessage('');
  }, [screen, selectedPiece]);

  const handleArranca = useCallback(() => {
    if (boardBlocked) {
      setMessage('Este tablero no es resoluble. Genera uno nuevo. ⚠️');
      return;
    }
    const path = findPath(grid, boardSize);

    if (!path) {
      setMessage('¡Las vías no conectan las estaciones! Intenta de nuevo. 🚧');
      return;
    }
    // Validate that all tunnels are part of the path (medium/hard)
    if (difficulty !== 'easy') {
      const pathSet = new Set(path.map(([r, c]) => `${r},${c}`));
      for (let r = 0; r < boardSize; r++) {
        for (let c = 0; c < boardSize; c++) {
          const cell = grid[r][c];
          if ((cell === 'tunnel_h' || cell === 'tunnel_v') && !pathSet.has(`${r},${c}`)) {
            setMessage('¡El tren debe pasar por todos los túneles! 🚇');
            return;
          }
        }
      }
    }
    setTrainPath(path);
    setTrainIndex(0);
    setCollectedCoal(new Set());
    setFuel(INITIAL_FUEL_CELLS);
    setShow3D(webglAvailable());
    setScreen('animating');
    setMessage('');
  }, [grid, boardSize, difficulty, boardBlocked]);

  const handleClear = useCallback(() => {
    setGrid(prev => prev.map(row => row.map(cell => {
      if (cell === 'obstacle' || cell === 'station_start' || cell === 'station_end' || cell === 'empty' || cell === 'tunnel_h' || cell === 'tunnel_v') return cell;
      return 'empty';
    })));
    setTrainPath(null);
    setTrainIndex(0);
    setCollectedCoal(new Set());
    setFuel(INITIAL_FUEL_CELLS);
    setShow3D(false);
    setScreen('playing');
    setMessage('');
  }, []);

  const handleNewBoard = useCallback(() => {
    startGame(boardSize, difficulty);
  }, [boardSize, difficulty, startGame]);

  // Train animation with requestAnimationFrame for smooth movement
  useEffect(() => {
    // The 3D view drives its own animation; this is the 2D fallback.
    if (screen !== 'animating' || !trainPath || show3D) return;
    const SPEED = 2.2; // cells per second
    lastTimeRef.current = 0;
    let currentIndex = 0;
    let currentProgress = 0;
    let currentFuel = INITIAL_FUEL_CELLS;
    const collected = new Set<string>();
    const isHard = difficulty === 'hard';

    // Helper: when arriving at a new cell, decrement fuel & check coal
    const onArriveAtCell = (idx: number): boolean => {
      const [r, c] = trainPath[idx];
      const key = `${r},${c}`;
      if (coal.has(key) && !collected.has(key)) {
        collected.add(key);
        currentFuel = Math.min(maxFuel, currentFuel + FUEL_PER_COAL);
        setCollectedCoal(new Set(collected));
      }
      return true;
    };

    const tick = (time: number) => {
      if (!lastTimeRef.current) lastTimeRef.current = time;
      const dt = (time - lastTimeRef.current) / 1000;
      lastTimeRef.current = time;
      currentProgress += dt * SPEED;

      while (currentProgress >= 1 && currentIndex < trainPath.length - 1) {
        currentProgress -= 1;
        currentIndex++;
        if (isHard) {
          currentFuel -= 1;
          setFuel(Math.max(0, currentFuel));
          onArriveAtCell(currentIndex);
          if (currentFuel <= 0 && currentIndex < trainPath.length - 1) {
            // Out of fuel before reaching the destination
            setTrainIndex(currentIndex);
            setTrainProgress(0);
            setScreen('fail');
            setMessage('¡Te has quedado sin combustible! ⛽');
            return;
          }
        }
      }

      if (currentIndex >= trainPath.length - 1 && currentProgress >= 1) {
        setTrainIndex(trainPath.length - 1);
        setTrainProgress(1);
        setScreen('success');
        return;
      }

      setTrainIndex(currentIndex);
      setTrainProgress(Math.min(currentProgress, 1));
      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [screen, trainPath, difficulty, coal, maxFuel, show3D]);

  // ── MENU ──
  if (screen === 'menu') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-6 p-4 bg-background">
        <div className="text-center animate-bounce-in">
          <div className="text-6xl mb-4">🚂</div>
          <h1 className="text-4xl md:text-6xl font-bold text-primary font-game">
            ¡Trenes!
          </h1>
          <p className="text-lg md:text-xl text-muted-foreground mt-2 font-game">
            Construye las vías y conecta las estaciones
          </p>
        </div>

        <div className="w-full max-w-md">
          <p className="text-center text-foreground font-game font-semibold text-base mb-3">
            Dificultad:
          </p>
          <div className="grid grid-cols-3 gap-2 mb-5">
            {DIFFICULTIES.map(d => (
              <Button
                key={d.id}
                onClick={() => setDifficulty(d.id)}
                variant={difficulty === d.id ? 'default' : 'outline'}
                className="font-game font-bold h-auto py-2 flex flex-col gap-0.5"
              >
                <span className="text-base">{d.emoji} {d.label}</span>
                <span className="text-[10px] font-normal opacity-80">{d.desc}</span>
              </Button>
            ))}
          </div>

          <p className="text-center text-foreground font-game font-semibold text-base mb-3">
            Tamaño del tablero:
          </p>
          <div className="grid grid-cols-4 gap-3">
            {BOARD_SIZES.map(size => (
              <Button
                key={size}
                onClick={() => startGame(size, difficulty)}
                variant="outline"
                className="text-lg font-game font-bold h-14 hover:bg-primary hover:text-primary-foreground transition-colors"
              >
                {size}×{size}
              </Button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── GAME ──
  const trainPixelPos = trainPath
    ? getTrainPixelPos(trainPath, trainIndex, trainProgress, boardSize, grid)
    : null;
  const trainVisual = trainPixelPos ? getTrainVisual(trainPixelPos.angle) : null;
  const fuelPct = Math.max(0, Math.min(100, (fuel / maxFuel) * 100));
  const fuelColor = fuelPct > 50 ? 'bg-green-500' : fuelPct > 25 ? 'bg-yellow-500' : 'bg-red-500';
  const diffInfo = DIFFICULTIES.find(d => d.id === difficulty)!;

  const isPlaying = screen === 'playing';
  // Laid out like the shapes they draw: corners at the corners, straights in the middle.
  const paletteOrder: TrackType[] = ['curve_br', 'straight_h', 'curve_bl', 'curve_tr', 'straight_v', 'curve_tl'];
  const tools = paletteOrder.map(type => ({ id: type, label: PIECE_INFO.find(p => p.type === type)!.name }));

  return (
    <div
      className="flex flex-col items-center bg-background px-2 md:px-4 gap-2 select-none"
      style={{
        height: '100dvh',
        paddingTop: 'max(env(safe-area-inset-top), var(--safe-area-inset-top, 0px), 0.5rem)',
        paddingBottom: 'max(env(safe-area-inset-bottom), var(--safe-area-inset-bottom, 0px), 0.5rem)',
      }}
    >
      {/* Header: menu actions live behind one button so they can't be hit by accident */}
      <div className="flex items-center gap-2 w-full max-w-3xl shrink-0">
        <div className="w-[6.5rem]">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" className="h-10 w-10 text-xl" aria-label="Opciones">
              ☰
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="font-game">
            <DropdownMenuItem onSelect={handleNewBoard} className="text-base py-3">
              🎲 Nuevo tablero
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setScreen('menu')} className="text-base py-3">
              🏠 Menú principal
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
        <h2 className="font-game font-bold text-base md:text-lg text-primary flex-1 text-center">
          {diffInfo.emoji} {boardSize}×{boardSize}
        </h2>
        {isPlaying ? (
          <Button onClick={handleClear} variant="outline" className="font-game font-bold text-sm h-10 px-3">
            🧹 Limpiar
          </Button>
        ) : (
          <div className="h-10 w-[6.5rem]" />
        )}
      </div>

      {/* Fuel bar (hard only) */}
      {difficulty === 'hard' && (
        <div className="w-full max-w-md flex items-center gap-2 px-2 shrink-0">
          <span className="text-xl">⛽</span>
          <div className="flex-1 h-4 bg-muted rounded-full overflow-hidden border border-border">
            <div
              className={`h-full ${fuelColor} transition-all duration-200`}
              style={{ width: `${fuelPct}%` }}
            />
          </div>
          <span className="font-game font-bold text-sm text-foreground w-10 text-right">
            {fuel}/{maxFuel}
          </span>
        </div>
      )}

      {/* Board: takes all remaining space, always square */}
      <div className="flex-1 min-h-0 w-full flex items-center justify-center" style={{ containerType: 'size' }}>
        <div
          className="relative grid gap-0 border-2 border-foreground/20 rounded-lg overflow-hidden shadow-lg"
          style={{
            gridTemplateColumns: `repeat(${boardSize}, 1fr)`,
            width: 'min(100cqw, 100cqh, 40rem)',
            height: 'min(100cqw, 100cqh, 40rem)',
            touchAction: 'manipulation',
          }}
        >
          {grid.map((row, r) =>
            row.map((cell, c) => {
              const key = `${r},${c}`;
              const showCoal = coal.has(key) && !collectedCoal.has(key);
              return (
                <CellView
                  key={`${r}-${c}`}
                  content={cell}
                  onClick={() => handleCellClick(r, c)}
                  isOnPath={trainPath?.some(([pr, pc]) => pr === r && pc === c) ?? false}
                  disabled={!isPlaying}
                  hasCoal={showCoal}
                />
              );
            })
          )}

          {/* Train overlay — positioned absolutely over the grid */}
          {trainPixelPos && (screen === 'animating' || screen === 'success' || screen === 'fail') && (
            <div
              className="absolute pointer-events-none z-20"
              style={{
                left: `${trainPixelPos.x}%`,
                top: `${trainPixelPos.y}%`,
                width: `min(${140 / boardSize}vmin, 5rem)`,
                aspectRatio: '1 / 1',
                transform: `translate(-50%, -50%) rotate(${trainVisual?.rotation ?? 0}deg)`,
                filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.3))',
                transition: 'transform 0.15s ease',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                style={{
                  fontSize: `min(${120 / boardSize}vmin, 4.5rem)`,
                  lineHeight: 1,
                  transform: `scaleX(${trainVisual?.flip ? 1 : -1})`,
                }}
              >
                🚂
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Messages */}
      {message && (
        <div className="text-center text-accent font-game font-semibold text-sm md:text-base animate-bounce-in shrink-0">
          {message}
        </div>
      )}
      {screen === 'success' && (
        <p className="text-center text-2xl md:text-3xl font-game font-bold text-primary animate-bounce-in shrink-0">
          🎉 ¡El tren llegó a su destino! 🎉
        </p>
      )}
      {screen === 'fail' && (
        <p className="text-center text-xl md:text-2xl font-game font-bold text-destructive animate-bounce-in shrink-0">
          💥 ¡Misión fallida!
        </p>
      )}

      {/* Piece palette: 2 rows × 3, full width */}
      <div
        style={{ maxWidth: 'min(100%, 46dvh)' }}
        className={`grid grid-cols-3 gap-3 w-full shrink-0 ${isPlaying ? '' : 'opacity-40 pointer-events-none'}`}
      >
        {tools.map(({ id, label }) => {
          const selected = selectedPiece === id;
          return (
            <button
              key={id}
              onClick={() => setSelectedPiece(id)}
              disabled={!isPlaying}
              style={{ touchAction: 'manipulation' }}
              aria-label={label}
              aria-pressed={selected}
              className={`
                aspect-square rounded-2xl border-4 transition-all overflow-hidden bg-game-cell
                ${selected
                  ? 'border-primary ring-4 ring-primary/30 shadow-lg'
                  : 'border-border shadow-sm active:scale-95'}
              `}
            >
              <TrackSVG type={id} />
            </button>
          );
        })}
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap gap-3 w-full max-w-lg shrink-0 mt-2">
        {isPlaying && (
          <>
            <Button onClick={handleArranca} disabled={boardBlocked} className="font-game font-bold text-lg h-12 flex-1">
              🚂 ¡ARRANCA!
            </Button>
          </>
        )}
        {(screen === 'success' || screen === 'fail') && (
          <>
            {trainPath && webglAvailable() && (
              <Button
                onClick={() => { setReplayKey(k => k + 1); setShow3D(true); }}
                className="font-game font-bold text-base h-12 basis-full"
              >
                🎬 Ver la repetición
              </Button>
            )}
            <Button onClick={handleClear} variant="outline" className="font-game font-bold text-base h-12 flex-1">
              🔄 Reintentar
            </Button>
            <Button onClick={handleNewBoard} className="font-game font-bold text-base h-12 flex-1">
              🎲 Nuevo tablero
            </Button>
          </>
        )}
      </div>

      {show3D && trainPath && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-[#9fd7f5]" />}>
          <Train3D
            key={replayKey}
            grid={grid}
            size={boardSize}
            path={trainPath}
            coal={coal}
            hard={difficulty === 'hard'}
            initialFuel={INITIAL_FUEL_CELLS}
            fuelPerCoal={FUEL_PER_COAL}
            onFinish={(outcome, stopIndex, collected) => {
              setTrainIndex(stopIndex);
              setTrainProgress(outcome === 'success' ? 1 : 0);
              setCollectedCoal(collected);
              setScreen(outcome);
              if (outcome === 'fail') setMessage('¡Te has quedado sin combustible! ⛽');
            }}
            onClose={() => setShow3D(false)}
            onRetry={handleClear}
            onReplay={() => setReplayKey(k => k + 1)}
            onNewBoard={handleNewBoard}
            onUnavailable={() => setShow3D(false)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default Index;
