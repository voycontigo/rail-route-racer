import React, { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';

// ── Types ──────────────────────────────────────────────
type TrackType = 'straight_v' | 'straight_h' | 'curve_br' | 'curve_bl' | 'curve_tr' | 'curve_tl';
type CellContent = 'empty' | 'obstacle' | 'station_start' | 'station_end' | TrackType;
type Direction = 'top' | 'right' | 'bottom' | 'left';
type GameScreen = 'menu' | 'playing' | 'animating' | 'success' | 'fail';

// ── Constants ──────────────────────────────────────────
const PIECE_INFO: { type: TrackType; name: string }[] = [
  { type: 'straight_v', name: 'Recta Vertical' },
  { type: 'straight_h', name: 'Recta Horizontal' },
  { type: 'curve_bl', name: 'Giro Izquierda' },
  { type: 'curve_br', name: 'Giro Derecha' },
  { type: 'curve_tl', name: 'Giro Arriba' },
  { type: 'curve_tr', name: 'Giro Abajo' },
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

function TrackSVG({ type }: { type: TrackType }) {
  return (
    <svg viewBox="0 0 100 100" className="w-full h-full" style={{ display: 'block' }}>
      {type === 'straight_v' && (
        <>
          <rect x="28" y="8" width="44" height="7" fill={SLEEPER_COLOR} rx="2" />
          <rect x="28" y="32" width="44" height="7" fill={SLEEPER_COLOR} rx="2" />
          <rect x="28" y="56" width="44" height="7" fill={SLEEPER_COLOR} rx="2" />
          <rect x="28" y="80" width="44" height="7" fill={SLEEPER_COLOR} rx="2" />
          <line x1="35" y1="0" x2="35" y2="100" stroke={RAIL_COLOR} strokeWidth="5" />
          <line x1="65" y1="0" x2="65" y2="100" stroke={RAIL_COLOR} strokeWidth="5" />
        </>
      )}
      {type === 'straight_h' && (
        <>
          <rect x="8" y="28" width="7" height="44" fill={SLEEPER_COLOR} rx="2" />
          <rect x="32" y="28" width="7" height="44" fill={SLEEPER_COLOR} rx="2" />
          <rect x="56" y="28" width="7" height="44" fill={SLEEPER_COLOR} rx="2" />
          <rect x="80" y="28" width="7" height="44" fill={SLEEPER_COLOR} rx="2" />
          <line x1="0" y1="35" x2="100" y2="35" stroke={RAIL_COLOR} strokeWidth="5" />
          <line x1="0" y1="65" x2="100" y2="65" stroke={RAIL_COLOR} strokeWidth="5" />
        </>
      )}
      {type === 'curve_br' && (
        <>
          <path d="M 65 100 A 35 35 0 0 0 100 65" fill="none" stroke={RAIL_COLOR} strokeWidth="5" />
          <path d="M 35 100 A 65 65 0 0 0 100 35" fill="none" stroke={RAIL_COLOR} strokeWidth="5" />
        </>
      )}
      {type === 'curve_bl' && (
        <>
          <path d="M 35 100 A 35 35 0 0 1 0 65" fill="none" stroke={RAIL_COLOR} strokeWidth="5" />
          <path d="M 65 100 A 65 65 0 0 1 0 35" fill="none" stroke={RAIL_COLOR} strokeWidth="5" />
        </>
      )}
      {type === 'curve_tr' && (
        <>
          <path d="M 100 35 A 35 35 0 0 0 65 0" fill="none" stroke={RAIL_COLOR} strokeWidth="5" />
          <path d="M 100 65 A 65 65 0 0 0 35 0" fill="none" stroke={RAIL_COLOR} strokeWidth="5" />
        </>
      )}
      {type === 'curve_tl' && (
        <>
          <path d="M 0 35 A 35 35 0 0 1 35 0" fill="none" stroke={RAIL_COLOR} strokeWidth="5" />
          <path d="M 0 65 A 65 65 0 0 1 65 0" fill="none" stroke={RAIL_COLOR} strokeWidth="5" />
        </>
      )}
    </svg>
  );
}

// ── Cell Component ─────────────────────────────────────
function CellView({
  content,
  isTrainHere,
  onClick,
  isOnPath,
  disabled,
}: {
  content: CellContent;
  isTrainHere: boolean;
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
      {/* Station icon */}
      {isStation && (
        <div className="absolute inset-0 flex items-center justify-center text-[min(2rem,70%)]">
          🏠
        </div>
      )}

      {/* Obstacle icon */}
      {content === 'obstacle' && (
        <div className="absolute inset-0 flex items-center justify-center text-[min(1.5rem,60%)]">
          🪨
        </div>
      )}

      {/* Track SVG */}
      {isTrack && (
        <div className="absolute inset-0">
          <TrackSVG type={content as TrackType} />
        </div>
      )}

      {/* Train */}
      {isTrainHere && (
        <div className="absolute inset-0 flex items-center justify-center text-[min(2rem,70%)] z-10 animate-train-chug">
          🚂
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
  const [message, setMessage] = useState('');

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

  // Train animation
  useEffect(() => {
    if (screen !== 'animating' || !trainPath) return;
    const interval = setInterval(() => {
      setTrainIndex(prev => {
        if (prev >= trainPath.length - 1) {
          setScreen('success');
          return prev;
        }
        return prev + 1;
      });
    }, 450);
    return () => clearInterval(interval);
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
  const trainPos = trainPath?.[trainIndex] ?? null;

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
          className="grid gap-0 border-2 border-foreground/20 rounded-lg overflow-hidden shadow-lg"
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
                isTrainHere={trainPos !== null && trainPos[0] === r && trainPos[1] === c}
                onClick={() => handleCellClick(r, c)}
                isOnPath={trainPath?.some(([pr, pc]) => pr === r && pc === c) ?? false}
                disabled={screen !== 'playing'}
              />
            ))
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
