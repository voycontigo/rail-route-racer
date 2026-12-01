import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

type Direction = 'top' | 'right' | 'bottom' | 'left';

export type Train3DProps = {
  grid: string[][];
  size: number;
  path: [number, number][];
  coal: Set<string>;
  hard: boolean;
  initialFuel: number;
  fuelPerCoal: number;
  /** Called once when the train stops: reached the end, or ran out of fuel at `stopIndex`. */
  onFinish: (outcome: 'success' | 'fail', stopIndex: number, collected: Set<string>) => void;
  onRetry: () => void;
  /** Watch the same run again from the start. */
  onReplay: () => void;
  onNewBoard: () => void;
  onClose: () => void;
  /** Called if WebGL can't start, so the game can fall back to the 2D animation. */
  onUnavailable: () => void;
};

const CONNECTIONS: Record<string, Direction[]> = {
  straight_v: ['top', 'bottom'], straight_h: ['left', 'right'],
  curve_br: ['bottom', 'right'], curve_bl: ['bottom', 'left'],
  curve_tr: ['top', 'right'], curve_tl: ['top', 'left'],
  tunnel_h: ['left', 'right'], tunnel_v: ['top', 'bottom'],
};
const DIRS: Record<Direction, [number, number]> = { top: [-1, 0], bottom: [1, 0], left: [0, -1], right: [0, 1] };
const SPEED = 1.4; // cells per second

function dirBetween(a: [number, number], b: [number, number]): Direction {
  const dr = b[0] - a[0], dc = b[1] - a[1];
  return (Object.keys(DIRS) as Direction[]).find(k => DIRS[k][0] === dr && DIRS[k][1] === dc)!;
}

/** Plays the fuel rules ahead of time: where the train stops and the fuel at each cell. */
function simulateFuel(path: [number, number][], coal: Set<string>, hard: boolean, initial: number, perCoal: number) {
  const fuelAt: number[] = [initial];
  const coalAt: (string | null)[] = [null];
  let fuel = initial;
  let stopIndex = path.length - 1;
  let outcome: 'success' | 'fail' = 'success';
  for (let i = 1; i < path.length; i++) {
    let picked: string | null = null;
    if (hard) {
      fuel -= 1;
      const key = `${path[i][0]},${path[i][1]}`;
      if (coal.has(key)) { fuel = Math.min(initial, fuel + perCoal); picked = key; }
    }
    fuelAt.push(Math.max(0, fuel)); coalAt.push(picked);
    if (hard && fuel <= 0 && i < path.length - 1) { stopIndex = i; outcome = 'fail'; break; }
  }
  return { fuelAt, coalAt, stopIndex, outcome };
}

export default function Train3D(props: Train3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const camModeRef = useRef<'follow' | 'overview'>('overview');
  const fastRef = useRef(false);
  const propsRef = useRef(props);
  propsRef.current = props;
  const [camMode, setCamMode] = useState<'follow' | 'overview'>('overview');
  const [fast, setFast] = useState(false);
  const [fuel, setFuel] = useState(props.initialFuel);
  const [result, setResult] = useState<'success' | 'fail' | null>(null);

  useEffect(() => {
    const { grid, size: N, path, coal, hard, initialFuel, fuelPerCoal } = propsRef.current;
    const canvas = canvasRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    } catch {
      propsRef.current.onUnavailable();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;

    const sim = simulateFuel(path, coal, hard, initialFuel, fuelPerCoal);
    const cx = (c: number) => c - (N - 1) / 2;
    const cz = (r: number) => r - (N - 1) / 2;

    const scene = new THREE.Scene();
    const SKY = '#9fd7f5';
    scene.background = new THREE.Color(SKY);
    scene.fog = new THREE.Fog(SKY, N * 1.3 + 3, N * 3 + 8);
    const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 200);

    scene.add(new THREE.HemisphereLight('#ffffff', '#5c8a4a', 1.1));
    const sun = new THREE.DirectionalLight('#fff4dd', 2.2);
    sun.position.set(-N * 0.7, N * 1.3, -N * 0.55);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const half = N / 2 + 2.5;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0.5, far: N * 4 + 10 });
    scene.add(sun);

    const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
    const shadowy = (o: THREE.Object3D) => { o.traverse(m => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; };

    // ── Ground ──
    const earth = mat('#6d4c33'), lawn = mat('#8fca73');
    const base = new THREE.Mesh(new THREE.BoxGeometry(N + 3.4, 0.4, N + 3.4), [earth, earth, lawn, earth, earth, earth]);
    base.position.y = -0.25; base.receiveShadow = true; scene.add(base);
    const tileGeo = new THREE.BoxGeometry(0.98, 0.1, 0.98);
    const tileA = mat('#7cc07c'), tileB = mat('#74b874');
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const tile = new THREE.Mesh(tileGeo, (r + c) % 2 ? tileA : tileB);
      tile.position.set(cx(c), -0.05, cz(r)); tile.receiveShadow = true; scene.add(tile);
    }
    const meadow = new THREE.Mesh(new THREE.CircleGeometry(N * 5 + 20, 48), mat('#86c46e'));
    meadow.rotation.x = -Math.PI / 2; meadow.position.y = -0.46; meadow.receiveShadow = true; scene.add(meadow);

    // ── Track centrelines ──
    const edgePoint = (r: number, c: number, d: Direction) =>
      new THREE.Vector3(cx(c) + DIRS[d][1] * 0.5, 0, cz(r) + DIRS[d][0] * 0.5);
    /** Points along one cell from `inDir` edge (or the centre) to `outDir` edge (or the centre). */
    function cellPoints(r: number, c: number, inDir: Direction | null, outDir: Direction | null): THREE.Vector3[] {
      const centre = new THREE.Vector3(cx(c), 0, cz(r));
      const line = (a: THREE.Vector3, b: THREE.Vector3, n: number) =>
        Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n));
      if (!inDir && !outDir) return [centre];
      if (!inDir) return line(centre, edgePoint(r, c, outDir!), 8);
      if (!outDir) return line(edgePoint(r, c, inDir), centre, 8);
      const A = edgePoint(r, c, inDir), B = edgePoint(r, c, outDir);
      if (DIRS[inDir][0] === -DIRS[outDir][0] && DIRS[inDir][1] === -DIRS[outDir][1]) return line(A, B, 12);
      const corner = new THREE.Vector3(
        cx(c) + (DIRS[inDir][1] + DIRS[outDir][1]) * 0.5, 0,
        cz(r) + (DIRS[inDir][0] + DIRS[outDir][0]) * 0.5);
      const a0 = Math.atan2(A.z - corner.z, A.x - corner.x);
      let d = Math.atan2(B.z - corner.z, B.x - corner.x) - a0;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      return Array.from({ length: 15 }, (_, k) => {
        const a = a0 + d * (k / 14);
        return new THREE.Vector3(corner.x + Math.cos(a) * 0.5, 0, corner.z + Math.sin(a) * 0.5);
      });
    }

    // Route: one continuous centreline, with arc length at each cell's centre
    const P: THREE.Vector3[] = [];
    const cellStartIdx: number[] = [];
    path.forEach(([r, c], i) => {
      const inDir = i > 0 ? dirBetween([r, c], path[i - 1]) : null;
      const outDir = i < path.length - 1 ? dirBetween([r, c], path[i + 1]) : null;
      cellStartIdx.push(P.length);
      for (const p of cellPoints(r, c, inDir, outDir)) {
        if (!P.length || p.distanceTo(P[P.length - 1]) > 1e-4) P.push(p);
      }
    });
    const S = [0];
    for (let i = 1; i < P.length; i++) S.push(S[i - 1] + P[i].distanceTo(P[i - 1]));
    const LENGTH = S[S.length - 1];
    const cellMid = path.map((_, i) => (i === 0 ? 0 : i === path.length - 1 ? LENGTH : i - 0.5 + 0.0));
    // exact centres: arc length of the point closest to each cell centre
    path.forEach(([r, c], i) => {
      if (i === 0 || i === path.length - 1) return;
      const ctr = new THREE.Vector3(cx(c), 0, cz(r));
      let best = cellMid[i], bd = Infinity;
      for (let k = cellStartIdx[i] - 1; k < Math.min(P.length, cellStartIdx[i] + 20); k++) {
        if (k < 0) continue;
        const dd = P[k].distanceTo(ctr);
        if (dd < bd) { bd = dd; best = S[k]; }
      }
      cellMid[i] = best;
    });
    const sample = (s: number) => {
      s = THREE.MathUtils.clamp(s, 0, LENGTH);
      let lo = 1, hi = S.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (S[m] < s) lo = m + 1; else hi = m; }
      const i = Math.max(1, lo);
      const t = (s - S[i - 1]) / (S[i] - S[i - 1] || 1);
      return { pos: P[i - 1].clone().lerp(P[i], t), tan: P[i].clone().sub(P[i - 1]).normalize() };
    };
    const tunnelS: [number, number][] = [];
    const tunnelCells: [number, number][] = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (grid[r][c] === 'tunnel_h' || grid[r][c] === 'tunnel_v') tunnelCells.push([cx(c), cz(r)]);
    }
    path.forEach(([r, c], i) => {
      if (grid[r][c] === 'tunnel_h' || grid[r][c] === 'tunnel_v') tunnelS.push([cellMid[i] - 0.5, cellMid[i] + 0.5]);
    });
    const inTunnel = (s: number) => {
      let m = 0;
      for (const [a, b] of tunnelS) {
        const d = s < a ? a - s : s > b ? s - b : 0;
        m = Math.max(m, 1 - THREE.MathUtils.smoothstep(d, 0, 0.9));
      }
      return m;
    };

    // ── Track meshes ──
    const ballastMat = mat('#c9b48e'), sleeperMat = mat('#6d4c41');
    const railMat = mat('#8a8f99', { metalness: 0.8, roughness: 0.35 });
    const sleeperGeo = new THREE.BoxGeometry(0.06, 0.035, 0.36);
    const ballastGeo = new THREE.BoxGeometry(0.16, 0.03, 0.46);
    function buildTrack(pts: THREE.Vector3[]) {
      if (pts.length < 2) return;
      const L: number[] = [0];
      for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + pts[i].distanceTo(pts[i - 1]));
      const total = L[L.length - 1];
      const at = (s: number) => {
        let i = 1; while (i < L.length - 1 && L[i] < s) i++;
        const t = (s - L[i - 1]) / (L[i] - L[i - 1] || 1);
        return { pos: pts[i - 1].clone().lerp(pts[i], t), tan: pts[i].clone().sub(pts[i - 1]).normalize() };
      };
      const n = Math.max(1, Math.floor(total / 0.14));
      const sl = new THREE.InstancedMesh(sleeperGeo, sleeperMat, n);
      const bl = new THREE.InstancedMesh(ballastGeo, ballastMat, n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
      for (let i = 0; i < n; i++) {
        const { pos, tan } = at((i + 0.5) * (total / n));
        q.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tan);
        m4.compose(pos.clone().setY(0.02), q, one); sl.setMatrixAt(i, m4);
        m4.compose(pos.clone().setY(0.005), q, one); bl.setMatrixAt(i, m4);
      }
      sl.receiveShadow = bl.receiveShadow = true;
      scene.add(bl, sl);
      for (const side of [-0.12, 0.12]) {
        const railPts = pts.map((p, i) => {
          const t = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
          return p.clone().addScaledVector(new THREE.Vector3(-t.z, 0, t.x), side).setY(0.055);
        });
        const rail = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), railPts.length * 2, 0.018, 6), railMat);
        rail.castShadow = true; scene.add(rail);
      }
    }
    buildTrack(P);
    // Pieces placed off the route still show on the board
    const onRoute = new Set(path.map(([r, c]) => `${r},${c}`));
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const conns = CONNECTIONS[grid[r][c]];
      if (!conns || onRoute.has(`${r},${c}`)) continue;
      buildTrack(cellPoints(r, c, conns[0], conns[1]));
    }

    // ── Hollow tunnels: a hill-shaped arch the train runs through ──
    const hillShape = new THREE.Shape();
    const R_IN = 0.44;
    hillShape.moveTo(-0.5, 0);
    hillShape.bezierCurveTo(-0.5, 0.5, -0.28, 0.7, 0, 0.7);
    hillShape.bezierCurveTo(0.28, 0.7, 0.5, 0.5, 0.5, 0);
    hillShape.lineTo(R_IN, 0);
    hillShape.absarc(0, 0, R_IN, 0, Math.PI, false);
    hillShape.lineTo(-0.5, 0);
    const hillGeo = new THREE.ExtrudeGeometry(hillShape, {
      depth: 0.9, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.03, bevelSegments: 3, curveSegments: 24,
    });
    hillGeo.translate(0, 0, -0.45);
    // colour: earth inside the arch, grass outside
    {
      const pos = hillGeo.getAttribute('position');
      const colors = new Float32Array(pos.count * 3);
      const grass = new THREE.Color('#6fb04a'), earth = new THREE.Color('#5a3f2a');
      for (let i = 0; i < pos.count; i++) {
        const col = Math.hypot(pos.getX(i), pos.getY(i)) < R_IN + 0.04 ? earth : grass;
        col.toArray(colors, i * 3);
      }
      hillGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const hillMats = [mat('#b9a58f'), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide })];
    const archGeo = new THREE.TorusGeometry(R_IN + 0.02, 0.05, 8, 24, Math.PI);
    const archMat = mat('#a8937c');
    const bushGeo = new THREE.IcosahedronGeometry(1, 0), bushMat = mat('#2e7d32');
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const cell = grid[r][c];
      if (cell !== 'tunnel_h' && cell !== 'tunnel_v') continue;
      const g = new THREE.Group();
      g.position.set(cx(c), 0, cz(r));
      g.rotation.y = cell === 'tunnel_h' ? Math.PI / 2 : 0; // local z runs along the track
      g.add(new THREE.Mesh(hillGeo, hillMats));
      for (const z of [-0.5, 0.5]) {
        const arch = new THREE.Mesh(archGeo, archMat);
        arch.position.z = z; g.add(arch);
      }
      for (const [x, z, s] of [[-0.18, -0.2, 0.08], [0.2, 0.15, 0.065], [0.02, 0.32, 0.05]]) {
        const b = new THREE.Mesh(bushGeo, bushMat);
        b.scale.setScalar(s); b.position.set(x, 0.66 + s * 0.2, z); g.add(b);
      }
      scene.add(shadowy(g));
    }

    // ── Rocks, coal, stations ──
    const rockA = mat('#8f9aa3', { flatShading: true }), rockB = mat('#a3adb5', { flatShading: true });
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const coalPiles = new Map<string, THREE.Object3D>();
    const coalMat = mat('#212121', { roughness: 0.6 });
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (grid[r][c] === 'obstacle') {
        const g = new THREE.Group(); g.position.set(cx(c), 0, cz(r));
        const big = new THREE.Mesh(rockGeo, rockA);
        big.scale.set(0.32, 0.22, 0.29); big.position.y = 0.16; big.rotation.y = (r * 7 + c) % 3;
        const small = new THREE.Mesh(rockGeo, rockB);
        small.scale.setScalar(0.15); small.position.set(0.25, 0.08, 0.2);
        g.add(big, small); scene.add(shadowy(g));
      }
      const key = `${r},${c}`;
      if (hard && coal.has(key)) {
        const g = new THREE.Group(); g.position.set(cx(c) + 0.3, 0, cz(r) - 0.3);
        for (const [x, z, s] of [[0, 0, 0.09], [0.08, 0.05, 0.06], [-0.06, 0.06, 0.06], [0.02, -0.07, 0.055]]) {
          const lump = new THREE.Mesh(rockGeo, coalMat); lump.scale.setScalar(s); lump.position.set(x, s * 0.7, z); g.add(lump);
        }
        coalPiles.set(key, shadowy(g)); scene.add(g);
      }
    }
    // ── Stations: building, platform, canopy, sign, clock, bench, lamp, flowers ──
    // Local frame: the platform's front edge is z = 0 (facing the track), everything else at z < 0.
    function labelTexture(text: string, bg: string) {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
      const g = cv.getContext('2d')!;
      g.fillStyle = bg; g.fillRect(0, 0, 256, 64);
      g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.strokeRect(5, 5, 246, 54);
      g.fillStyle = '#ffffff'; g.font = 'bold 40px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, 128, 35);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return t;
    }
    function clockTexture() {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const g = cv.getContext('2d')!;
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#263238'; g.lineWidth = 4; g.stroke();
      g.lineCap = 'round'; g.beginPath(); g.moveTo(32, 32); g.lineTo(32, 12); g.moveTo(32, 32); g.lineTo(46, 38); g.stroke();
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }
    function station(x: number, z: number, rotY: number, theme: string, themeDark: string, label: string) {
      const g = new THREE.Group(); g.position.set(x, -0.05, z); g.rotation.y = rotY;
      const box = (w: number, h: number, d: number, m: THREE.Material, px: number, py: number, pz: number) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); mesh.position.set(px, py, pz); g.add(mesh); return mesh;
      };
      const cream = mat('#fff3e0'), stone = mat('#bcaaa4'), white = mat('#ffffff'), wood = mat('#8d6e63');
      const themeM = mat(theme, { roughness: 0.6 }), darkM = mat(themeDark, { roughness: 0.6 });
      const glass = mat('#90caf9', { roughness: 0.2, metalness: 0.1 });
      // platform with a yellow safety line
      box(1.5, 0.1, 0.42, stone, 0, 0.05, -0.21);
      box(1.5, 0.012, 0.05, mat('#ffd54f'), 0, 0.106, -0.04);
      // building
      const BZ = -0.62;
      box(1.0, 0.06, 0.4, mat('#8d6e63'), 0, 0.13, BZ);               // plinth
      box(0.96, 0.4, 0.36, cream, 0, 0.36, BZ);                        // walls
      for (const sx of [-0.49, 0.49]) box(0.04, 0.42, 0.38, themeM, sx, 0.37, BZ); // corner trims
      // gabled roof (triangular prism) with overhang
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-0.27, 0); roofShape.lineTo(0, 0.24); roofShape.lineTo(0.27, 0); roofShape.lineTo(-0.27, 0);
      const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 1.12, bevelEnabled: false });
      roofGeo.translate(0, 0, -0.56);
      const roof = new THREE.Mesh(roofGeo, darkM);
      roof.rotation.y = Math.PI / 2; roof.position.set(0, 0.56, BZ); g.add(roof);
      box(0.08, 0.2, 0.08, darkM, 0.28, 0.76, BZ - 0.05);              // chimney
      // door, windows, sign, clock (front face at BZ + 0.18)
      const FZ = BZ + 0.185;
      box(0.16, 0.26, 0.02, themeM, 0, 0.29, FZ);
      box(0.03, 0.03, 0.025, mat('#ffd54f', { metalness: 0.6 }), 0.05, 0.28, FZ + 0.005);
      for (const wx of [-0.3, 0.3]) {
        box(0.2, 0.17, 0.015, white, wx, 0.38, FZ);
        box(0.16, 0.13, 0.02, glass, wx, 0.38, FZ + 0.003);
        box(0.012, 0.13, 0.025, white, wx, 0.38, FZ + 0.004);
        box(0.22, 0.03, 0.06, white, wx, 0.285, FZ + 0.02);             // sill
        // flower box
        box(0.2, 0.05, 0.06, wood, wx, 0.245, FZ + 0.04);
        for (let i = 0; i < 4; i++) {
          const f = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), mat(i % 2 ? '#ff7043' : '#ffee58'));
          f.position.set(wx - 0.075 + i * 0.05, 0.285, FZ + 0.04); g.add(f);
        }
      }
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.125), new THREE.MeshBasicMaterial({ map: labelTexture(label, themeDark) }));
      sign.position.set(0, 0.5, FZ + 0.012); g.add(sign);
      const clock = new THREE.Mesh(new THREE.CircleGeometry(0.06, 24), new THREE.MeshBasicMaterial({ map: clockTexture() }));
      clock.position.set(0, 0.66, FZ + 0.02); g.add(clock);
      // canopy over the platform on slim posts
      const canopy = box(1.36, 0.03, 0.42, themeM, 0, 0.5, -0.24);
      canopy.rotation.x = -0.12;
      box(1.4, 0.03, 0.03, white, 0, 0.47, -0.04);                     // canopy edge trim
      for (const px of [-0.6, 0, 0.6]) box(0.03, 0.4, 0.03, white, px, 0.3, -0.1);
      // bench and lamp
      box(0.24, 0.02, 0.07, wood, -0.42, 0.17, -0.2);
      box(0.24, 0.07, 0.015, wood, -0.42, 0.21, -0.235);
      for (const bx of [-0.52, -0.32]) box(0.015, 0.06, 0.06, black, bx, 0.13, -0.2);
      box(0.02, 0.38, 0.02, black, 0.66, 0.29, -0.3);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff59d' }));
      bulb.position.set(0.66, 0.5, -0.3); g.add(bulb);
      scene.add(shadowy(g));
    }
    const treeTrunk = mat('#6d4c41'), treeTop = mat('#2e7d32');
    const ring = N / 2 + 2.3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.3;
      const d = ring + (i % 3) * 0.7;
      const t = new THREE.Group(); t.position.set(Math.cos(a) * d, -0.45, Math.sin(a) * d);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.4), treeTrunk); trunk.position.y = 0.2;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 8), treeTop); crown.position.y = 0.75;
      t.add(trunk, crown); scene.add(shadowy(t));
    }

    // ── Train ──
    const gold = mat('#ffc107', { metalness: 0.6, roughness: 0.3 });
    const black = mat('#263238', { roughness: 0.5 });
    // start station north of the first cell, end station east of the last one
    station(cx(0), cz(0) - 0.5, 0, '#43a047', '#1b5e20', 'INICIO');
    station(cx(N - 1) + 0.5, cz(N - 1), -Math.PI / 2, '#e53935', '#b71c1c', 'FINAL');
    function wheelSet(g: THREE.Group, xs: number[], rad: number) {
      const wheels: THREE.Mesh[] = [];
      for (const x of xs) for (const z of [-0.1, 0.1]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 0.025, 14), gold);
        w.rotation.x = Math.PI / 2; w.position.set(x, rad + 0.005, z); g.add(w); wheels.push(w);
      }
      return wheels;
    }
    const loco = new THREE.Group();
    const red = mat('#d32f2f', { roughness: 0.5 });
    const add = (g: THREE.Group, m: THREE.Mesh, x: number, y: number, z = 0) => { m.position.set(x, y, z); g.add(m); return m; };
    add(loco, new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.22), black), 0, 0.09);
    const boiler = add(loco, new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.3, 16), red), 0.07, 0.2); boiler.rotation.z = Math.PI / 2;
    const front = add(loco, new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.02, 16), black), 0.225, 0.2); front.rotation.z = Math.PI / 2;
    add(loco, new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.2), red), -0.15, 0.22);
    add(loco, new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.24), black), -0.15, 0.335);
    add(loco, new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.07, 0.205), mat('#bbdefb')), -0.15, 0.26);
    const chimney = add(loco, new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.022, 0.1, 10), black), 0.16, 0.33);
    add(loco, new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), gold), 0.04, 0.3);
    add(loco, new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff59d' })), 0.24, 0.26);
    const locoWheels = wheelSet(loco, [-0.15, 0, 0.15], 0.055);
    const head = new THREE.SpotLight('#fff3c4', 0, 3.5, 0.6, 0.5, 1.2);
    head.position.set(0.24, 0.26, 0); head.target.position.set(1.2, 0.05, 0);
    loco.add(head, head.target);
    function wagon(color: string) {
      const g = new THREE.Group();
      add(g, new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.2), mat(color, { roughness: 0.6 })), 0, 0.17);
      add(g, new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.17), mat('#212121')), 0, 0.245);
      add(g, new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 0.2), black), 0, 0.09);
      return { g, wheels: wheelSet(g, [-0.11, 0.11], 0.05) };
    }
    const w1 = wagon('#1e88e5'), w2 = wagon('#43a047');
    const cars = [loco, w1.g, w2.g];
    const allWheels = [...locoWheels, ...w1.wheels, ...w2.wheels];
    const GAPS = [0, 0.48, 0.9];
    cars.forEach(c => scene.add(shadowy(c)));

    const puffs: THREE.Mesh[] = [];
    const puffGeo = new THREE.SphereGeometry(0.035, 8, 6);

    // ── Cameras ──
    const centre = new THREE.Vector3(0, 0, 0);
    let topPos = new THREE.Vector3();
    const overDir = new THREE.Vector3(-0.22, 1.15, 0.85).normalize();
    const overPos = new THREE.Vector3();
    function resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = w < h ? 62 : 50;
      camera.updateProjectionMatrix();
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const fit = (N / 2 + 0.5) / Math.min(tanV, tanV * camera.aspect);
      topPos = new THREE.Vector3(0, fit + 0.5, 0.01);
      // Overview: the closest distance at which every corner of the board and both
      // stations projects on screen (leaving room for the buttons at the bottom).
      const ext = N / 2 + 1.0;
      const corners: THREE.Vector3[] = [];
      for (const x of [-ext, ext]) for (const y of [0, 0.9]) for (const z of [-ext, ext]) corners.push(new THREE.Vector3(x, y, z));
      const probe = camera.clone();
      const fits = (d: number) => {
        probe.position.copy(overDir).multiplyScalar(d); probe.lookAt(centre); probe.updateMatrixWorld();
        return corners.every(c => {
          const v = c.clone().project(probe);
          return v.z < 1 && Math.abs(v.x) <= 0.97 && v.y <= 0.9 && v.y >= -0.72;
        });
      };
      let lo = 1, hi = 200;
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
      overPos.copy(overDir).multiplyScalar(hi);
    }
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const endS = sim.outcome === 'success' ? LENGTH : cellMid[sim.stopIndex];
    let s = 0, intro = 0, finished = false, wasCab = false, puffTimer = 0, passed = 0;
    const camPos = topPos.clone(), camLook = centre.clone();
    const target = { pos: new THREE.Vector3(), look: new THREE.Vector3(), cab: false };
    function desiredCamera() {
      if (camModeRef.current === 'overview') {
        target.pos.copy(overPos); target.look.copy(centre); target.cab = false; return;
      }
      if (inTunnel(s) > 0.62 && !finished) {
        // driver's view while going through a tunnel
        target.pos.copy(sample(s + 0.3).pos).setY(0.25);
        target.look.copy(sample(s + 1.4).pos).setY(0.18);
        target.cab = true; return;
      }
      const back = 1.4;
      const { pos: behind, tan } = sample(s - back);
      if (s - back < 0) behind.addScaledVector(tan, s - back);
      // climb over tunnel hills so they never block the view
      const overHill = tunnelCells.some(([x, z]) => Math.abs(behind.x - x) < 0.75 && Math.abs(behind.z - z) < 0.75);
      target.pos.copy(behind).setY(overHill ? 2.0 : 1.35);
      target.look.copy(sample(s + 0.7).pos).setY(0.1);
      target.cab = false;
    }
    function placeCars() {
      cars.forEach((car, i) => {
        const { pos, tan } = sample(s - GAPS[i]);
        car.position.copy(pos);
        car.rotation.y = Math.atan2(-tan.z, tan.x);
        car.visible = s - GAPS[i] >= -0.01;
      });
    }

    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      const dt = Math.min(clock.getDelta(), 0.05);
      const moving = intro >= 1 && !finished;
      if (intro < 1) {
        intro = Math.min(1, intro + dt / 2.2);
        desiredCamera();
        const e = intro < 0.5 ? 4 * intro ** 3 : 1 - (-2 * intro + 2) ** 3 / 2;
        camPos.lerpVectors(topPos, target.pos, e); camLook.lerpVectors(centre, target.look, e);
      } else if (!finished) {
        s = Math.min(endS, s + SPEED * (fastRef.current ? 2.2 : 1) * dt);
        // arrivals: fuel and coal
        while (passed + 1 < path.length && s >= cellMid[passed + 1] - 1e-6 && passed + 1 <= sim.stopIndex) {
          passed++;
          setFuel(sim.fuelAt[passed]);
          const picked = sim.coalAt[passed];
          if (picked) { const pile = coalPiles.get(picked); if (pile) pile.visible = false; }
        }
        if (s >= endS - 1e-6) {
          finished = true;
          const collected = new Set(sim.coalAt.slice(0, sim.stopIndex + 1).filter((k): k is string => !!k));
          setResult(sim.outcome);
          propsRef.current.onFinish(sim.outcome, sim.stopIndex, collected);
        }
      }
      placeCars();
      const k = inTunnel(s);
      head.intensity = 14 * k + 0.6;
      const spin = moving ? -dt * SPEED * (fastRef.current ? 2.2 : 1) / 0.055 : 0;
      allWheels.forEach(w => { w.rotation.y += spin; });

      // Smoke: small puffs up close; bigger, longer trails in the overview so it reads from afar.
      const far = camModeRef.current === 'overview';
      puffTimer += dt;
      if (moving && puffTimer > (far ? 0.12 : 0.18) && k < 0.5) {
        puffTimer = 0;
        const shade = 0.9 + Math.random() * 0.08;
        const m = new THREE.Mesh(puffGeo, new THREE.MeshStandardMaterial({
          color: new THREE.Color(shade, shade, shade), transparent: true, opacity: far ? 0.8 : 0.7, depthWrite: false,
        }));
        chimney.getWorldPosition(m.position); m.position.y += 0.06;
        const { tan } = sample(s);
        m.userData = {
          age: 0,
          life: far ? 2.6 : 1,
          base: far ? 2.8 : 1,
          // drift backwards along the track plus a light breeze
          vel: new THREE.Vector3(-tan.x * 0.1 + 0.05, far ? 0.5 : 0.3, -tan.z * 0.1 + 0.03),
        };
        scene.add(m); puffs.push(m);
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const m = puffs[i]; const u = m.userData;
        u.age += dt;
        m.position.addScaledVector(u.vel, dt);
        const t = u.age / u.life;
        m.scale.setScalar(u.base * (1 + t * 2.2));
        (m.material as THREE.MeshStandardMaterial).opacity = Math.max(0, (u.base > 1 ? 0.8 : 0.7) * (1 - t * t));
        if (t >= 1) { scene.remove(m); (m.material as THREE.Material).dispose(); puffs.splice(i, 1); }
      }

      if (intro >= 1) {
        desiredCamera();
        if (target.cab !== wasCab) {
          camPos.copy(target.pos); camLook.copy(target.look); wasCab = target.cab;
        } else {
          const a = target.cab ? 1 : 1 - Math.exp(-dt * (camModeRef.current === 'follow' ? 5 : 2.5));
          camPos.lerp(target.pos, a); camLook.lerp(target.look, a);
        }
      }
      camera.position.copy(camPos); camera.lookAt(camLook);
      // keep the board clear of fog at any zoom
      const fog = scene.fog as THREE.Fog, dc = camPos.length();
      fog.near = dc + N * 0.3; fog.far = dc + N * 2 + 12;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      scene.traverse(o => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mm = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mm)) mm.forEach(x => x.dispose()); else mm?.dispose();
      });
      renderer.dispose();
    };
  }, []);

  const btn = 'font-game font-bold rounded-xl shadow-lg px-4 h-12 text-base';
  return (
    <div className="fixed inset-0 z-50 bg-[#9fd7f5] select-none">
      <canvas ref={canvasRef} className="block w-full h-full" style={{ touchAction: 'none' }} />

      {/* Top bar */}
      <div
        className="absolute left-0 right-0 top-0 flex items-start gap-2 px-3"
        style={{ paddingTop: 'max(env(safe-area-inset-top), var(--safe-area-inset-top, 0px), 0.75rem)' }}
      >
        {props.hard && (
          <div className="flex-1 flex items-center gap-2 bg-white/85 rounded-full px-3 py-1.5 shadow">
            <span className="text-lg">⛽</span>
            <div className="flex-1 h-3 bg-muted rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-200 ${fuel / props.initialFuel > 0.5 ? 'bg-green-500' : fuel / props.initialFuel > 0.25 ? 'bg-yellow-500' : 'bg-red-500'}`}
                style={{ width: `${(fuel / props.initialFuel) * 100}%` }}
              />
            </div>
            <span className="font-game font-bold text-sm w-9 text-right">{fuel}/{props.initialFuel}</span>
          </div>
        )}
      </div>

      {/* Result banner */}
      {result && (
        <div className="absolute left-1/2 -translate-x-1/2 animate-bounce-in" style={{ top: 'calc(max(env(safe-area-inset-top), var(--safe-area-inset-top, 0px), 0.75rem) + 3.5rem)' }}>
          <div className={`font-game font-bold text-xl px-5 py-3 rounded-2xl shadow-lg bg-white whitespace-nowrap ${result === 'success' ? 'text-primary' : 'text-destructive'}`}>
            {result === 'success' ? '🎉 ¡El tren llegó a su destino!' : '⛽ ¡Sin combustible!'}
          </div>
        </div>
      )}

      {/* Bottom controls */}
      <div
        className="absolute left-0 right-0 bottom-0 flex flex-wrap justify-center gap-2 px-3"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom), var(--safe-area-inset-bottom, 0px), 0.75rem)' }}
      >
        {!result ? (
          <>
            <button
              className={`${btn} bg-white text-foreground`}
              onClick={() => { const m = camMode === 'follow' ? 'overview' : 'follow'; camModeRef.current = m; setCamMode(m); }}
            >
              {camMode === 'follow' ? '🗺️ Vista general' : '🎥 Seguir tren'}
            </button>
            <button
              className={`${btn} ${fast ? 'bg-primary text-primary-foreground' : 'bg-white text-foreground'}`}
              onClick={() => { fastRef.current = !fast; setFast(!fast); }}
            >
              ⏩ Rápido
            </button>
          </>
        ) : (
          <>
            <button className={`${btn} bg-primary text-primary-foreground basis-full`} onClick={props.onReplay}>🎬 Ver otra vez</button>
            <button className={`${btn} bg-white text-foreground`} onClick={props.onClose}>🗺️ Ver tablero</button>
            <button className={`${btn} bg-white text-foreground`} onClick={props.onRetry}>🔄 Reintentar</button>
            <button className={`${btn} bg-white text-foreground`} onClick={props.onNewBoard}>🎲 Nuevo tablero</button>
          </>
        )}
      </div>
    </div>
  );
}
