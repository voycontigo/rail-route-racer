import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';

// ── Types ──────────────────────────────────────────────
type TrackType = 'straight_v' | 'straight_h' | 'curve_br' | 'curve_bl' | 'curve_tr' | 'curve_tl';
type CellContent = 'empty' | 'obstacle' | 'station_start' | 'station_end' | TrackType;
type Direction = 'top' | 'right' | 'bottom' | 'left';
type GameScreen = 'menu' | 'playing' | 'animating' | 'success' | 'fail';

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
function isReachable(grid: CellContent[][], size: number): boolean {
  const visited = new Set<string>();
  const queue: [number, number][] = [];

  // Find all empty cells adjacent to start station (0,0)
  for (const [dr, dc] of [[0, 1], [1, 0]]) {
    const r = dr, c = dc;
    if (r < size && c < size && grid[r][c] !== 'obstacle' && grid[r][c] !== 'station_start' && grid[r][c] !== 'station_end') {
      queue.push([r, c]);
      visited.add(`${r},${c}`);
    }
  }

  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    // Check adjacency to end station
    if ((r === size - 1 && c === size - 2) || (r === size - 2 && c === size - 1)) {
      return true;
    }
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < size && nc >= 0 && nc < size && !visited.has(`${nr},${nc}`)) {
        const cell = grid[nr][nc];
        if (cell !== 'obstacle' && cell !== 'station_start' && cell !== 'station_end') {
          visited.add(`${nr},${nc}`);
          queue.push([nr, nc]);
        }
      }
    }
  }
  return false;
}

function generateBoard(size: number): CellContent[][] {
  const grid: CellContent[][] = Array.from({ length: size }, () => Array(size).fill('empty') as CellContent[]);
  grid[0][0] = 'station_start';
  grid[size - 1][size - 1] = 'station_end';

  const maxObstacles = Math.max(1, Math.floor(size * size * 0.15));
  let placed = 0;
  let attempts = 0;

  while (placed < maxObstacles && attempts < 500) {
    const r = Math.floor(Math.random() * size);
    const c = Math.floor(Math.random() * size);
    if (grid[r][c] === 'empty') {
      grid[r][c] = 'obstacle';
      if (!isReachable(grid, size)) {
        grid[r][c] = 'empty';
      } else {
        placed++;
      }
    }
    attempts++;
  }
  return grid;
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
const RAIL_COLOR = '#5D4037';
const SLEEPER_COLOR = '#8D6E63';
const ARROW_COLOR = '#3E2723';
const RAIL_W = 5;

function TrackSVG({ type }: { type: TrackType }) {
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" style={{ display: 'block' }}>
      {type === 'straight_v' && (
        <>
          <rect x="28" y="8" width="44" height="7" fill={SLEEPER_COLOR} rx="2" />
          <rect x="28" y="32" width="44" height="7" fill={SLEEPER_COLOR} rx="2" />
          <rect x="28" y="56" width="44" height="7" fill={SLEEPER_COLOR} rx="2" />
          <rect x="28" y="80" width="44" height="7" fill={SLEEPER_COLOR} rx="2" />
          <line x1="35" y1="0" x2="35" y2="100" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
          <line x1="65" y1="0" x2="65" y2="100" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
          <polygon points="50,78 40,62 60,62" fill={ARROW_COLOR} opacity="0.4" />
        </>
      )}
      {type === 'straight_h' && (
        <>
          <rect x="8" y="28" width="7" height="44" fill={SLEEPER_COLOR} rx="2" />
          <rect x="32" y="28" width="7" height="44" fill={SLEEPER_COLOR} rx="2" />
          <rect x="56" y="28" width="7" height="44" fill={SLEEPER_COLOR} rx="2" />
          <rect x="80" y="28" width="7" height="44" fill={SLEEPER_COLOR} rx="2" />
          <line x1="0" y1="35" x2="100" y2="35" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
          <line x1="0" y1="65" x2="100" y2="65" stroke={RAIL_COLOR} strokeWidth={RAIL_W} />
          <polygon points="78,50 62,40 62,60" fill={ARROW_COLOR} opacity="0.4" />
        </>
      )}
      {/* curve_br: connects BOTTOM and RIGHT — arc from bottom to right */}
      {type === 'curve_br' && (
        <>
          {/* Curved sleepers along the arc */}
          <path d="M 35,88 Q 38,88 42,84" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 55,72 Q 62,65 72,62" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 84,42 Q 88,38 88,35" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          {/* Outer rail arc */}
          <path d="M 35,100 L 35,35 Q 35,35 35,35 L 100,35" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          {/* Replace with smooth arc */}
          <path d="M 35,100 L 35,35 L 100,35" stroke="none" fill="none" />
          <path d="M 35,100 Q 35,35 100,35" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          {/* Inner rail arc */}
          <path d="M 65,100 Q 65,65 100,65" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <polygon points="50,85 42,95 58,95" fill={ARROW_COLOR} opacity="0.4" />
          <polygon points="85,50 95,42 95,58" fill={ARROW_COLOR} opacity="0.4" />
        </>
      )}
      {/* curve_bl: connects BOTTOM and LEFT — arc from bottom to left */}
      {type === 'curve_bl' && (
        <>
          <path d="M 65,88 Q 62,88 58,84" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 45,72 Q 38,65 28,62" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 16,42 Q 12,38 12,35" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 65,100 Q 65,35 0,35" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <path d="M 35,100 Q 35,65 0,65" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <polygon points="50,85 42,95 58,95" fill={ARROW_COLOR} opacity="0.4" />
          <polygon points="15,50 5,42 5,58" fill={ARROW_COLOR} opacity="0.4" />
        </>
      )}
      {/* curve_tr: connects TOP and RIGHT — arc from top to right */}
      {type === 'curve_tr' && (
        <>
          <path d="M 35,12 Q 38,12 42,16" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 55,28 Q 62,35 72,38" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 84,58 Q 88,62 88,65" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 35,0 Q 35,65 100,65" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <path d="M 65,0 Q 65,35 100,35" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <polygon points="50,15 42,5 58,5" fill={ARROW_COLOR} opacity="0.4" />
          <polygon points="85,50 95,42 95,58" fill={ARROW_COLOR} opacity="0.4" />
        </>
      )}
      {/* curve_tl: connects TOP and LEFT — arc from top to left */}
      {type === 'curve_tl' && (
        <>
          <path d="M 65,12 Q 62,12 58,16" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 45,28 Q 38,35 28,38" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 16,58 Q 12,62 12,65" stroke={SLEEPER_COLOR} strokeWidth="7" fill="none" strokeLinecap="round" />
          <path d="M 65,0 Q 65,65 0,65" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <path d="M 35,0 Q 35,35 0,35" stroke={RAIL_COLOR} strokeWidth={RAIL_W} fill="none" />
          <polygon points="50,15 42,5 58,5" fill={ARROW_COLOR} opacity="0.4" />
          <polygon points="15,50 5,42 5,58" fill={ARROW_COLOR} opacity="0.4" />
        </>
      )}
    </svg>
  );
}

// ── Train position helper ──────────────────────────────
// Returns pixel offset (0-100%) within the grid for smooth animation
function getTrainPixelPos(
  path: [number, number][],
  index: number,
  progress: number, // 0..1 between current and next
  boardSize: number
): { x: number; y: number } {
  const [r1, c1] = path[Math.min(index, path.length - 1)];
  const [r2, c2] = path[Math.min(index + 1, path.length - 1)];
  const cellPct = 100 / boardSize;
  const x = (c1 + (c2 - c1) * progress + 0.5) * cellPct;
  const y = (r1 + (r2 - r1) * progress + 0.5) * cellPct;
  return { x, y };
}

// ── Cell Component ─────────────────────────────────────
function CellView({
  content,
  onClick,
  isOnPath,
  disabled,
}: {
  content: CellContent;
  onClick: () => void;
  isOnPath: boolean;
  disabled: boolean;
}) {
  const isTrack = PIECE_INFO.some(p => p.type === content);
  const isStation = content === 'station_start' || content === 'station_end';

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`
        relative aspect-square w-full border border-border/50 rounded-sm transition-all duration-150
        ${content === 'empty' ? 'bg-game-grass hover:brightness-110 cursor-pointer' : ''}
        ${content === 'obstacle' ? 'bg-game-rock cursor-not-allowed' : ''}
        ${isStation ? 'cursor-not-allowed' : ''}
        ${isTrack ? 'bg-game-cell cursor-pointer hover:brightness-95' : ''}
        ${isOnPath && !isStation ? 'ring-2 ring-game-train' : ''}
      `}
      style={isStation ? {
        backgroundColor: content === 'station_start'
          ? 'hsl(var(--game-station-start))'
          : 'hsl(var(--game-station-end))',
      } : undefined}
    >
      {/* Station icon + yellow exit/entry arrows */}
      {content === 'station_start' && (
        <div className="absolute inset-0">
          <div className="absolute inset-0 flex items-center justify-center text-[min(1.5rem,50%)]">🏠</div>
          {/* Arrow pointing right */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
            <polygon points="92,50 72,38 72,62" fill="#FFD600" stroke="#F9A825" strokeWidth="2" />
          </svg>
          {/* Arrow pointing down */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
            <polygon points="50,92 38,72 62,72" fill="#FFD600" stroke="#F9A825" strokeWidth="2" />
          </svg>
        </div>
      )}
      {content === 'station_end' && (
        <div className="absolute inset-0">
          <div className="absolute inset-0 flex items-center justify-center text-[min(1.5rem,50%)]">🏠</div>
          {/* Arrow pointing in from left */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
            <polygon points="28,50 8,38 8,62" fill="#FFD600" stroke="#F9A825" strokeWidth="2" />
          </svg>
          {/* Arrow pointing in from top */}
          <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
            <polygon points="50,28 38,8 62,8" fill="#FFD600" stroke="#F9A825" strokeWidth="2" />
          </svg>
        </div>
      )}
      {content === 'obstacle' && (
        <div className="absolute inset-0 flex items-center justify-center">
          <svg viewBox="0 0 100 100" className="w-[85%] h-[85%]">
            {/* Large rock shape */}
            <polygon points="50,8 82,25 90,55 75,85 45,92 15,78 8,45 25,18" fill="#78909C" />
            <polygon points="50,14 76,28 83,53 70,78 47,84 22,72 15,45 30,22" fill="#90A4AE" />
            {/* Cracks */}
            <line x1="40" y1="30" x2="55" y2="55" stroke="#607D8B" strokeWidth="2" />
            <line x1="55" y1="55" x2="45" y2="70" stroke="#607D8B" strokeWidth="2" />
            <line x1="55" y1="55" x2="70" y2="60" stroke="#607D8B" strokeWidth="2" />
            {/* Highlight */}
            <polygon points="35,22 50,18 45,32" fill="#B0BEC5" opacity="0.6" />
          </svg>
        </div>
      )}
      {isTrack && (
        <div className="absolute inset-0">
          <TrackSVG type={content as TrackType} />
        </div>
      )}
    </button>
  );
}

// ── Main Component ─────────────────────────────────────
const Index = () => {
  const [screen, setScreen] = useState<GameScreen>('menu');
  const [boardSize, setBoardSize] = useState(5);
  const [grid, setGrid] = useState<CellContent[][]>([]);
  const [selectedPiece, setSelectedPiece] = useState<TrackType>('straight_v');
  const [trainPath, setTrainPath] = useState<[number, number][] | null>(null);
  const [trainIndex, setTrainIndex] = useState(0);
  const [trainProgress, setTrainProgress] = useState(0); // 0..1 interpolation
  const [message, setMessage] = useState('');
  const animFrameRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);

  const startGame = useCallback((size: number) => {
    setBoardSize(size);
    setGrid(generateBoard(size));
    setScreen('playing');
    setTrainPath(null);
    setTrainIndex(0);
    setMessage('');
    setSelectedPiece('straight_v');
  }, []);

  const handleCellClick = useCallback((r: number, c: number) => {
    if (screen !== 'playing') return;
    setGrid(prev => {
      const cell = prev[r][c];
      if (cell === 'obstacle' || cell === 'station_start' || cell === 'station_end') return prev;
      const newGrid = prev.map(row => [...row]);
      newGrid[r][c] = cell === 'empty' ? selectedPiece : 'empty';
      return newGrid;
    });
    setMessage('');
  }, [screen, selectedPiece]);

  const handleArranca = useCallback(() => {
    const path = findPath(grid, boardSize);
    if (path) {
      setTrainPath(path);
      setTrainIndex(0);
      setScreen('animating');
      setMessage('');
    } else {
      setMessage('¡Las vías no conectan las estaciones! Intenta de nuevo. 🚧');
    }
  }, [grid, boardSize]);

  const handleClear = useCallback(() => {
    setGrid(prev => prev.map(row => row.map(cell => {
      if (cell === 'obstacle' || cell === 'station_start' || cell === 'station_end' || cell === 'empty') return cell;
      return 'empty';
    })));
    setTrainPath(null);
    setTrainIndex(0);
    setScreen('playing');
    setMessage('');
  }, []);

  const handleNewBoard = useCallback(() => {
    startGame(boardSize);
  }, [boardSize, startGame]);

  // Train animation with requestAnimationFrame for smooth movement
  useEffect(() => {
    if (screen !== 'animating' || !trainPath) return;
    const SPEED = 2.2; // cells per second
    lastTimeRef.current = 0;
    let currentIndex = 0;
    let currentProgress = 0;

    const tick = (time: number) => {
      if (!lastTimeRef.current) lastTimeRef.current = time;
      const dt = (time - lastTimeRef.current) / 1000;
      lastTimeRef.current = time;
      currentProgress += dt * SPEED;

      while (currentProgress >= 1 && currentIndex < trainPath.length - 1) {
        currentProgress -= 1;
        currentIndex++;
      }

      if (currentIndex >= trainPath.length - 1) {
        setTrainIndex(trainPath.length - 1);
        setTrainProgress(0);
        setScreen('success');
        return;
      }

      setTrainIndex(currentIndex);
      setTrainProgress(Math.min(currentProgress, 1));
      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [screen, trainPath]);

  // ── MENU ──
  if (screen === 'menu') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-8 p-4 bg-background">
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
          <p className="text-center text-foreground font-game font-semibold text-lg mb-4">
            Elige el tamaño del tablero:
          </p>
          <div className="grid grid-cols-4 gap-3">
            {BOARD_SIZES.map(size => (
              <Button
                key={size}
                onClick={() => startGame(size)}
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
    ? getTrainPixelPos(trainPath, trainIndex, trainProgress, boardSize)
    : null;

  return (
    <div className="min-h-screen flex flex-col items-center bg-background p-2 md:p-4 gap-2">
      {/* Header */}
      <div className="flex items-center gap-3 w-full max-w-3xl">
        <Button variant="ghost" onClick={() => setScreen('menu')} className="font-game text-sm">
          ← Menú
        </Button>
        <h2 className="font-game font-bold text-lg text-primary flex-1 text-center">
          🚂 Tablero {boardSize}×{boardSize}
        </h2>
        <Button variant="ghost" onClick={handleNewBoard} className="font-game text-sm">
          🔄 Nuevo
        </Button>
      </div>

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
            row.map((cell, c) => (
              <CellView
                key={`${r}-${c}`}
                content={cell}
                onClick={() => handleCellClick(r, c)}
                isOnPath={trainPath?.some(([pr, pc]) => pr === r && pc === c) ?? false}
                disabled={screen !== 'playing'}
              />
            ))
          )}

          {/* Train overlay — positioned absolutely over the grid */}
          {trainPixelPos && (screen === 'animating' || screen === 'success') && (
            <div
              className="absolute pointer-events-none z-20"
              style={{
                left: `${trainPixelPos.x}%`,
                top: `${trainPixelPos.y}%`,
                transform: 'translate(-50%, -50%)',
                fontSize: `min(${80 / boardSize}vmin, 3rem)`,
                filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.3))',
              }}
            >
              🚂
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

      {/* Action Buttons */}
      <div className="flex gap-3">
        {screen === 'playing' && (
          <>
            <Button onClick={handleArranca} className="font-game font-bold text-base px-6">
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
