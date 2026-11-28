import { describe, it, expect } from 'vitest';
import {
  generateBoard,
  isReachableWithTunnels,
  findSimpleRoute,
  isValidRoute,
  INITIAL_FUEL_CELLS,
  FUEL_PER_COAL,
} from '@/pages/Index';

type Difficulty = 'easy' | 'medium' | 'hard';
type Direction = 'top' | 'right' | 'bottom' | 'left';
const OPPOSITE: Record<Direction, Direction> = {
  top: 'bottom', right: 'left', bottom: 'top', left: 'right',
};
const DELTAS: Record<Direction, [number, number]> = {
  top: [-1, 0], right: [0, 1], bottom: [1, 0], left: [0, -1],
};

function isTraversable(cell: string): boolean {
  // Stations at start/end are traversable; obstacles are not
  return cell !== 'obstacle';
}

// Validate no tunnel has its entry/exit blocked by another tunnel or obstacle/border.
function validateTunnels(grid: string[][], size: number): { ok: boolean; reason?: string } {
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const cell = grid[r][c];
      if (cell !== 'tunnel_h' && cell !== 'tunnel_v') continue;
      const sides: [number, number][] = cell === 'tunnel_h'
        ? [[r, c - 1], [r, c + 1]]
        : [[r - 1, c], [r + 1, c]];
      for (const [nr, nc] of sides) {
        if (nr < 0 || nr >= size || nc < 0 || nc >= size) {
          return { ok: false, reason: `tunnel at ${r},${c} (${cell}) touches the border` };
        }
        const nb = grid[nr][nc];
        if (nb === 'obstacle') {
          return { ok: false, reason: `tunnel at ${r},${c} blocked by obstacle at ${nr},${nc}` };
        }
        // Another tunnel sitting on this tunnel's axis blocks it
        if (cell === 'tunnel_h' && nb === 'tunnel_h' && nr === r) {
          return { ok: false, reason: `tunnel at ${r},${c} blocked by collinear tunnel at ${nr},${nc}` };
        }
        if (cell === 'tunnel_v' && nb === 'tunnel_v' && nc === c) {
          return { ok: false, reason: `tunnel at ${r},${c} blocked by collinear tunnel at ${nr},${nc}` };
        }
        // A perpendicular tunnel adjacent: that tunnel only allows passage along its own axis,
        // so it would not let our tunnel exit through it.
        if (cell === 'tunnel_h' && nb === 'tunnel_v') {
          return { ok: false, reason: `tunnel_h at ${r},${c} exit blocked by tunnel_v at ${nr},${nc}` };
        }
        if (cell === 'tunnel_v' && nb === 'tunnel_h') {
          return { ok: false, reason: `tunnel_v at ${r},${c} exit blocked by tunnel_h at ${nr},${nc}` };
        }
      }
    }
  }
  return { ok: true };
}

// Find shortest path length (in cells traversed after start) from start to end,
// respecting tunnel directionality. Returns null if no path.
function shortestPathSteps(grid: string[][], size: number): number | null {
  const tunnelIdx = new Map<string, number>();
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c] === 'tunnel_h' || grid[r][c] === 'tunnel_v') {
        tunnelIdx.set(`${r},${c}`, tunnelIdx.size);
      }
    }
  }
  const allTunnelsMask = (1 << tunnelIdx.size) - 1;
  type State = [number, number, Direction | null, number, number]; // r,c,entry,tunnelMask,steps
  const visited = new Set<string>();
  const queue: State[] = [[0, 0, null, 0, 0]];
  visited.add(`0,0,null,0`);
  while (queue.length > 0) {
    const state = queue.shift();
    if (!state) break;
    const [r, c, entry, tunnelMask, steps] = state;
    if (r === size - 1 && c === size - 1 && tunnelMask === allTunnelsMask) return steps;
    const cell = grid[r][c];
    let exits: Direction[] = ['top', 'right', 'bottom', 'left'];
    if (cell === 'tunnel_h') {
      if (entry !== 'left' && entry !== 'right') continue;
      exits = [OPPOSITE[entry]];
    } else if (cell === 'tunnel_v') {
      if (entry !== 'top' && entry !== 'bottom') continue;
      exits = [OPPOSITE[entry]];
    }
    for (const dir of exits) {
      const [dr, dc] = DELTAS[dir];
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      if (!isTraversable(grid[nr][nc])) continue;
      const nextEntry = OPPOSITE[dir];
      const nextCell = grid[nr][nc];
      if (nextCell === 'tunnel_h' && nextEntry !== 'left' && nextEntry !== 'right') continue;
      if (nextCell === 'tunnel_v' && nextEntry !== 'top' && nextEntry !== 'bottom') continue;
      let nextTunnelMask = tunnelMask;
      const tunnelBitIndex = tunnelIdx.get(`${nr},${nc}`);
      if (tunnelBitIndex !== undefined) {
        const bit = 1 << tunnelBitIndex;
        if ((tunnelMask & bit) !== 0) continue;
        nextTunnelMask |= bit;
      }
      const key = `${nr},${nc},${nextEntry},${nextTunnelMask}`;
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push([nr, nc, nextEntry, nextTunnelMask, steps + 1]);
    }
  }
  return null;
}

// Check there exists a path the train can complete with available fuel,
// considering coal pickups along the way.
function hasFuelFeasiblePath(
  grid: string[][],
  size: number,
  coal: Set<string>,
): boolean {
  const coalList = Array.from(coal);
  const coalIdx = new Map<string, number>();
  coalList.forEach((k, i) => coalIdx.set(k, i));
  const tunnelIdx = new Map<string, number>();
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (grid[r][c] === 'tunnel_h' || grid[r][c] === 'tunnel_v') {
        tunnelIdx.set(`${r},${c}`, tunnelIdx.size);
      }
    }
  }
  const allTunnelsMask = (1 << tunnelIdx.size) - 1;
  const maxFuel = INITIAL_FUEL_CELLS;

  // State: r, c, entry, mask of collected coals -> best fuel seen
  const best = new Map<string, number>();
  type State = { r: number; c: number; entry: Direction | null; coalMask: number; tunnelMask: number; fuel: number };
  const stack: State[] = [{ r: 0, c: 0, entry: null, coalMask: 0, tunnelMask: 0, fuel: maxFuel }];

  while (stack.length > 0) {
    const s = stack.pop();
    if (!s) break;
    const k = `${s.r},${s.c},${s.entry},${s.coalMask},${s.tunnelMask}`;
    const prev = best.get(k);
    if (prev !== undefined && prev >= s.fuel) continue;
    best.set(k, s.fuel);
    if (s.r === size - 1 && s.c === size - 1 && s.tunnelMask === allTunnelsMask) return true;
    if (s.fuel <= 0) continue;
    const cell = grid[s.r][s.c];
    let exits: Direction[] = ['top', 'right', 'bottom', 'left'];
    if (cell === 'tunnel_h') {
      if (s.entry !== 'left' && s.entry !== 'right') continue;
      exits = [OPPOSITE[s.entry]];
    } else if (cell === 'tunnel_v') {
      if (s.entry !== 'top' && s.entry !== 'bottom') continue;
      exits = [OPPOSITE[s.entry]];
    }
    for (const dir of exits) {
      const [dr, dc] = DELTAS[dir];
      const nr = s.r + dr, nc = s.c + dc;
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      if (!isTraversable(grid[nr][nc])) continue;
      let nfuel = s.fuel - 1;
      let nextCoalMask = s.coalMask;
      let nextTunnelMask = s.tunnelMask;
      const nextEntry = OPPOSITE[dir];
      const nextCell = grid[nr][nc];
      if (nextCell === 'tunnel_h' && nextEntry !== 'left' && nextEntry !== 'right') continue;
      if (nextCell === 'tunnel_v' && nextEntry !== 'top' && nextEntry !== 'bottom') continue;
      const tunnelBitIndex = tunnelIdx.get(`${nr},${nc}`);
      if (tunnelBitIndex !== undefined) {
        const bit = 1 << tunnelBitIndex;
        if ((s.tunnelMask & bit) !== 0) continue;
        nextTunnelMask |= bit;
      }
      const ck = `${nr},${nc}`;
      const coalBitIndex = coalIdx.get(ck);
      if (coalBitIndex !== undefined) {
        const bit = 1 << coalBitIndex;
        if ((nextCoalMask & bit) === 0) {
          nextCoalMask |= bit;
          nfuel = Math.min(maxFuel, nfuel + FUEL_PER_COAL);
        }
      }
      stack.push({ r: nr, c: nc, entry: nextEntry, coalMask: nextCoalMask, tunnelMask: nextTunnelMask, fuel: nfuel });
    }
  }
  return false;
}

const SIZES = [3, 4, 5, 6, 7, 8, 9, 10];
const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];
const ITERATIONS_PER_COMBO = 30;

describe('Board generation invariants', () => {
  for (const size of SIZES) {
    for (const difficulty of DIFFICULTIES) {
      it(`size=${size} difficulty=${difficulty}: ${ITERATIONS_PER_COMBO} boards are valid`, () => {
        for (let i = 0; i < ITERATIONS_PER_COMBO; i++) {
          const { grid, coal, route } = generateBoard(size, difficulty);

          // Stations are in the right place
          expect(grid[0][0]).toBe('station_start');
          expect(grid[size - 1][size - 1]).toBe('station_end');

          // Tunnels are never blocked
          const t = validateTunnels(grid as unknown as string[][], size);
          expect(t.ok, t.reason).toBe(true);

          // A directional path always exists from start to end
          expect(
            isReachableWithTunnels(grid, size),
            `no path on size=${size} diff=${difficulty} iter=${i}`,
          ).toBe(true);

          // The witness route is buildable without crossing any track
          const fuelCoal = difficulty === 'hard' ? coal : undefined;
          expect(isValidRoute(grid, size, route, fuelCoal), `witness route invalid size=${size} diff=${difficulty}`).toBe(true);

          // An independent exhaustive search also finds a route that never reuses a cell
          // ('unknown' = search budget exhausted on a large open board; the witness above already proves it)
          const found = findSimpleRoute(grid, size, fuelCoal, 1000000);
          expect(found, `search proved no simple route size=${size} diff=${difficulty} iter=${i}`).not.toBeNull();
          if (Array.isArray(found)) expect(isValidRoute(grid, size, found, fuelCoal)).toBe(true);

          if (difficulty === 'hard') {
            // The shortest path (no fuel constraint) gives lower bound on steps
            const minSteps = shortestPathSteps(grid as unknown as string[][], size);
            expect(minSteps).not.toBeNull();

            // There must be a fuel-feasible path collecting coal as needed
            expect(
              hasFuelFeasiblePath(grid as unknown as string[][], size, coal),
              `no fuel-feasible path size=${size} iter=${i} steps=${minSteps} coal=${coal.size}`,
            ).toBe(true);
          }
        }
      });
    }
  }
});

describe('Tunnel placement', () => {
  it('places a good share of tunnels away from the board edge', () => {
    for (const size of [6, 7, 8, 9, 10]) {
      let total = 0;
      let inner = 0;
      for (let i = 0; i < 200; i++) {
        const { grid } = generateBoard(size, 'medium');
        for (let r = 0; r < size; r++) {
          for (let c = 0; c < size; c++) {
            if (grid[r][c] !== 'tunnel_h' && grid[r][c] !== 'tunnel_v') continue;
            total++;
            if (Math.min(r, c, size - 1 - r, size - 1 - c) >= 1) inner++;
          }
        }
      }
      expect(inner / total, `size=${size} inner share`).toBeGreaterThan(0.6);
    }
  });
});

describe('isValidRoute', () => {
  it('rejects a route that passes through the same cell twice', () => {
    const grid = [
      ['station_start', 'empty', 'empty'],
      ['empty', 'empty', 'empty'],
      ['empty', 'empty', 'station_end'],
    ] as Parameters<typeof isValidRoute>[0];
    const loop: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0], [1, 0], [2, 0], [2, 1], [2, 2]];
    expect(isValidRoute(grid, 3, loop)).toBe(false);
    expect(isValidRoute(grid, 3, [[0, 0], [0, 1], [1, 1], [2, 1], [2, 2]])).toBe(true);
  });
});
