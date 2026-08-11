import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';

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

function buildGuaranteedRoute(size: number, tunnelCount: number): {
  path: [number, number][];
  tunnels: { r: number; c: number; type: TunnelType }[];
} {
  const makePath = (horizontalFirst: boolean): [number, number][] => {
    const path: [number, number][] = [[0, 0]];
    if (horizontalFirst) {
      for (let c = 1; c < size; c++) path.push([0, c]);
      for (let r = 1; r < size; r++) path.push([r, size - 1]);
    } else {
      for (let r = 1; r < size; r++) path.push([r, 0]);
      for (let c = 1; c < size; c++) path.push([size - 1, c]);
    }
    return path;
  };

  const path = makePath(Math.random() < 0.5);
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

  const selected: typeof candidates = [];
  if (tunnelCount > 0) {
    for (const candidate of shuffled(candidates)) {
      if (selected.every(existing => Math.abs(existing.index - candidate.index) > 1)) {
        selected.push(candidate);
        if (selected.length === tunnelCount) break;
      }
    }
  }

  return { path, tunnels: selected.map(({ r, c, type }) => ({ r, c, type })) };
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

// Bitmask DFS that checks whether the train can reach the end with available fuel,
// considering coal pickups (each grants FUEL_PER_COAL up to the maximum) and tunnel directionality.
function hasFuelFeasiblePath(grid: CellContent[][], size: number, coal: Set<string>): boolean {
  const coalList = Array.from(coal);
  if (coalList.length > 24) return true; // bail-out guard, should not happen
  const coalIdx = new Map<string, number>();
  coalList.forEach((k, i) => coalIdx.set(k, i));
  const maxFuel = INITIAL_FUEL_CELLS;
  const tunnelIndex = getTunnelIndex(grid, size);
  const allTunnelsMask = (1 << tunnelIndex.size) - 1;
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
      if (grid[nr][nc] === 'obstacle') continue;
      const nextEntry = OPPOSITE[dir];
      const nextCell = grid[nr][nc];
      if (nextCell === 'tunnel_h' && nextEntry !== 'left' && nextEntry !== 'right') continue;
      if (nextCell === 'tunnel_v' && nextEntry !== 'top' && nextEntry !== 'bottom') continue;

      let nfuel = s.fuel - 1;
      let nextCoalMask = s.coalMask;
      let nextTunnelMask = s.tunnelMask;
      const tunnelBitIndex = tunnelIndex.get(`${nr},${nc}`);
      if (tunnelBitIndex !== undefined) {
        const bit = 1 << tunnelBitIndex;
        if ((s.tunnelMask & bit) !== 0) continue;
        nextTunnelMask |= bit;
      }
      const ck = `${nr},${nc}`;
      if (coalIdx.has(ck)) {
        const coalBitIndex = coalIdx.get(ck);
        if (coalBitIndex !== undefined) {
          const bit = 1 << coalBitIndex;
          if ((nextCoalMask & bit) === 0) {
            nextCoalMask |= bit;
            nfuel = Math.min(maxFuel, nfuel + FUEL_PER_COAL);
          }
        }
      }
      stack.push({ r: nr, c: nc, entry: nextEntry, coalMask: nextCoalMask, tunnelMask: nextTunnelMask, fuel: nfuel });
    }
  }
  return false;
}

function generateBoardOnce(size: number, difficulty: Difficulty): { grid: CellContent[][]; coal: Set<string> } {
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

  let coal = new Set<string>();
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

  return { grid, coal };
}

// Final solvability check used both after generation and right before rendering.
export function isBoardSolvable(
  grid: CellContent[][],
  size: number,
  difficulty: Difficulty,
  coal: Set<string>,
): boolean {
  // Requires a route start→end that crosses every tunnel exactly once.
  if (!isReachableWithTunnels(grid, size)) return false;
  if (difficulty === 'hard') return hasFuelFeasiblePath(grid, size, coal);
  return true;
}

export function generateBoard(size: number, difficulty: Difficulty): { grid: CellContent[][]; coal: Set<string> } {
  // For hard difficulty, ensure the produced board is fuel-feasible. Retry with
  // additional coal placement if needed; as a last resort, regenerate the whole board.
  for (let attempt = 0; attempt < 30; attempt++) {
    const board = generateBoardOnce(size, difficulty);
    if (difficulty !== 'hard') {
      if (isBoardSolvable(board.grid, size, difficulty, board.coal)) return board;
      continue;
    }
    // Try to top up coal up to a reasonable cap if not feasible
    let { grid, coal } = board;
    for (let extra = 0; extra < 6; extra++) {
      if (isBoardSolvable(grid, size, difficulty, coal)) return { grid, coal };
      const more = placeCoal(grid, size, 1, coal);
      if (more.size === 0) break;
      more.forEach((k) => coal.add(k));
    }
    if (isBoardSolvable(grid, size, difficulty, coal)) return { grid, coal };
  }
  // The seeded solution is solvable by construction; retain an explicit
  // guard instead of ever returning an unchecked board.
  while (true) {
    const board = generateBoardOnce(size, difficulty);
    if (isBoardSolvable(board.grid, size, difficulty, board.coal)) return board;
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
      ok = isBoardSolvable(newGrid, size, diff, newCoal);
    }
    setBoardBlocked(!ok);
    setBoardSize(size);
    setDifficulty(diff);
    setGrid(newGrid);
    setCoal(newCoal);
    setCollectedCoal(new Set());
    setScreen('playing');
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
      const newGrid = prev.map(row => [...row]);
      newGrid[r][c] = cell === 'empty' ? selectedPiece : 'empty';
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
    setScreen('playing');
    setMessage('');
  }, []);

  const handleNewBoard = useCallback(() => {
    startGame(boardSize, difficulty);
  }, [boardSize, difficulty, startGame]);

  // Train animation with requestAnimationFrame for smooth movement
  useEffect(() => {
    if (screen !== 'animating' || !trainPath) return;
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
  }, [screen, trainPath, difficulty, coal, maxFuel]);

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

  return (
    <div className="min-h-screen flex flex-col items-center bg-background p-2 md:p-4 gap-2">
      {/* Header */}
      <div className="flex items-center gap-3 w-full max-w-3xl">
        <Button variant="ghost" onClick={() => setScreen('menu')} className="font-game text-sm">
          ← Menú
        </Button>
        <h2 className="font-game font-bold text-base md:text-lg text-primary flex-1 text-center">
          {diffInfo.emoji} {boardSize}×{boardSize}
        </h2>
        <Button variant="ghost" onClick={handleNewBoard} className="font-game text-sm">
          🔄 Nuevo
        </Button>
      </div>

      {/* Fuel bar (hard only) */}
      {difficulty === 'hard' && (
        <div className="w-full max-w-md flex items-center gap-2 px-2">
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

      {/* Piece Palette */}
      <div className="flex gap-1 md:gap-2 flex-wrap justify-center">
        {PIECE_INFO.map(({ type, name }) => (
          <button
            key={type}
            onClick={() => { setSelectedPiece(type); }}
            disabled={screen !== 'playing'}
            className={`
              flex flex-col items-center gap-0.5 p-1 md:p-2 rounded-lg border-2 transition-all
              ${selectedPiece === type
                ? 'border-primary bg-primary/10 scale-105 shadow-md'
                : 'border-border bg-card hover:border-primary/50'
              }
              ${screen !== 'playing' ? 'opacity-50' : ''}
            `}
          >
            <div className="w-8 h-8 md:w-10 md:h-10 bg-game-cell rounded">
              <TrackSVG type={type} />
            </div>
            <span className="text-[10px] md:text-xs font-game font-medium text-foreground leading-tight text-center">
              {name}
            </span>
          </button>
        ))}
      </div>

      {/* Board */}
      <div
        className="flex-1 flex items-center justify-center w-full"
        style={{ maxHeight: 'calc(100vh - 14rem)' }}
      >
        <div
          className="relative grid gap-0 border-2 border-foreground/20 rounded-lg overflow-hidden shadow-lg"
          style={{
            gridTemplateColumns: `repeat(${boardSize}, 1fr)`,
            width: `min(calc(100vw - 1rem), calc(100vh - 16rem))`,
            height: `min(calc(100vw - 1rem), calc(100vh - 16rem))`,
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
                  disabled={screen !== 'playing'}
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

      {/* Message */}
      {message && (
        <div className="text-center text-accent font-game font-semibold text-sm md:text-base animate-bounce-in">
          {message}
        </div>
      )}

      {/* Success message */}
      {screen === 'success' && (
        <div className="text-center animate-bounce-in">
          <p className="text-2xl md:text-3xl font-game font-bold text-primary">
            🎉 ¡El tren llegó a su destino! 🎉
          </p>
        </div>
      )}

      {/* Fail message */}
      {screen === 'fail' && (
        <div className="text-center animate-bounce-in">
          <p className="text-xl md:text-2xl font-game font-bold text-destructive">
            💥 ¡Misión fallida!
          </p>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex gap-3">
        {screen === 'playing' && (
          <>
            <Button onClick={handleArranca} disabled={boardBlocked} className="font-game font-bold text-base px-6">
              🚂 ¡ARRANCA!
            </Button>

            <Button onClick={handleClear} variant="outline" className="font-game font-bold text-base">
              🧹 Limpiar
            </Button>
          </>
        )}
        {(screen === 'success' || screen === 'fail') && (
          <>
            <Button onClick={handleNewBoard} className="font-game font-bold text-base px-6">
              🎲 Nuevo tablero
            </Button>
            <Button onClick={handleClear} variant="outline" className="font-game font-bold text-base">
              🔄 Reintentar
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

export default Index;
