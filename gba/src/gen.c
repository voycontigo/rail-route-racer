/* Board generator, ported from the web version (src/pages/Index.tsx):
   a guaranteed route through 1-2 inner waypoints (right/down runs only, so it never
   reuses a cell), tunnels preferring central straight stretches, obstacles that never
   touch the route, and on hard coal stops every 5 cells along it. */
#include "game.h"

static u32 rng_state = 0x12345678;
void rnd_seed(u32 s) { rng_state = s ? s : 0x9E3779B9; }
u32 rnd(void) {
  u32 x = rng_state;
  x ^= x << 13; x ^= x >> 17; x ^= x << 5;
  return rng_state = x;
}
static int rnd_n(int n) { return (int)(rnd() % (u32)n); }

int connections(int cell) {
  switch (cell) {
    case C_SV: case C_TV: return D_TOP | D_BOTTOM;
    case C_SH: case C_TH: return D_LEFT | D_RIGHT;
    case C_BR: return D_BOTTOM | D_RIGHT;
    case C_BL: return D_BOTTOM | D_LEFT;
    case C_TR: return D_TOP | D_RIGHT;
    case C_TL: return D_TOP | D_LEFT;
    case C_START: return D_RIGHT | D_BOTTOM;
    case C_END: return D_LEFT | D_TOP;
  }
  return 0;
}

static int edge_dist(int r, int c, int n) {
  int d = r;
  if (c < d) d = c;
  if (n - 1 - r < d) d = n - 1 - r;
  if (n - 1 - c < d) d = n - 1 - c;
  return d;
}

/* Appends a right/down walk made of runs of 1-3 cells from (r,c) to (tr,tc). */
static void monotone(Board* b, int r, int c, int tr, int tc) {
  int rights = tc - c, downs = tr - r, last = -1; /* 0 = right, 1 = down */
  while (rights > 0 || downs > 0) {
    int dir;
    if (rights == 0) dir = 1;
    else if (downs == 0) dir = 0;
    else if (last >= 0 && rnd_n(100) < 35) dir = !last;
    else dir = last >= 0 ? last : rnd_n(2);
    int avail = dir ? downs : rights;
    int run = 1 + rnd_n(3);
    if (run > avail) run = avail;
    for (int i = 0; i < run; i++) {
      if (dir) r++; else c++;
      b->route[b->routeLen][0] = r; b->route[b->routeLen][1] = c; b->routeLen++;
    }
    if (dir) downs -= run; else rights -= run;
    last = dir;
  }
}

static void build_route(Board* b, int tunnelCount) {
  int n = b->n;
  int wr[2], wc[2], wp = (n >= 7 && rnd_n(100) < 60) ? 2 : 1;
  int margin = n >= 7 ? 2 : 1;
  for (int i = 0; i < wp; i++) {
    if (n <= 3) { wr[i] = 1; wc[i] = 1; }
    else { wr[i] = margin + rnd_n(n - 2 * margin); wc[i] = margin + rnd_n(n - 2 * margin); }
  }
  if (wp == 2) {
    if (wr[1] + wc[1] < wr[0] + wc[0]) { int t = wr[0]; wr[0] = wr[1]; wr[1] = t; t = wc[0]; wc[0] = wc[1]; wc[1] = t; }
    if (wr[1] < wr[0]) wr[1] = wr[0];
    if (wc[1] < wc[0]) wc[1] = wc[0];
  }
  b->routeLen = 1; b->route[0][0] = 0; b->route[0][1] = 0;
  int r = 0, c = 0;
  for (int i = 0; i < wp; i++) { monotone(b, r, c, wr[i], wc[i]); r = wr[i]; c = wc[i]; }
  monotone(b, r, c, n - 1, n - 1);

  /* tunnel candidates: straight cells of the route, weighted towards the centre */
  int idx[MAXN * 2 + 2], type[MAXN * 2 + 2], key[MAXN * 2 + 2], cnt = 0;
  for (int i = 1; i < b->routeLen - 1; i++) {
    int pr = b->route[i - 1][0], pc = b->route[i - 1][1];
    int cr = b->route[i][0], cc = b->route[i][1];
    int nr = b->route[i + 1][0], nc = b->route[i + 1][1];
    int t = -1;
    if (pr == cr && cr == nr) t = C_TH;
    else if (pc == cc && cc == nc) t = C_TV;
    if (t < 0) continue;
    idx[cnt] = i; type[cnt] = t;
    key[cnt] = rnd_n(1000) * (1 + 2 * edge_dist(cr, cc, n));
    cnt++;
  }
  for (int i = 1; i < cnt; i++)   /* sort by key, descending */
    for (int j = i; j > 0 && key[j] > key[j - 1]; j--) {
      int t;
      t = key[j]; key[j] = key[j - 1]; key[j - 1] = t;
      t = idx[j]; idx[j] = idx[j - 1]; idx[j - 1] = t;
      t = type[j]; type[j] = type[j - 1]; type[j - 1] = t;
    }
  int chosen[8], nch = 0;
  for (int i = 0; i < cnt && nch < tunnelCount; i++) {
    int ok = 1;
    for (int k = 0; k < nch; k++) { int d = idx[i] - chosen[k]; if (d < 0) d = -d; if (d <= 1) ok = 0; }
    if (!ok) continue;
    chosen[nch++] = idx[i];
    b->cell[b->route[idx[i]][0]][b->route[idx[i]][1]] = type[i];
  }
}

/* Checks the guaranteed route the way the player has to build it: one piece per cell,
   tunnels along their axis, all tunnels used, and on hard enough fuel. */
static int route_valid(const Board* b) {
  int n = b->n, fuel = INITIAL_FUEL;
  static u8 seen[MAXN][MAXN];
  for (int r = 0; r < n; r++) for (int c = 0; c < n; c++) seen[r][c] = 0;
  for (int i = 0; i < b->routeLen; i++) {
    int r = b->route[i][0], c = b->route[i][1];
    if (seen[r][c]) return 0;
    seen[r][c] = 1;
    int cell = b->cell[r][c];
    if (cell == C_ROCK) return 0;
    if (i > 0 && b->diff == DIFF_HARD) {
      fuel--;
      if (fuel < 0) return 0;
      if (b->coal[r][c]) { fuel += FUEL_PER_COAL; if (fuel > INITIAL_FUEL) fuel = INITIAL_FUEL; }
      if (fuel <= 0 && i < b->routeLen - 1) return 0;
    }
    if (cell == C_TH || cell == C_TV) {
      if (i == 0 || i == b->routeLen - 1) return 0;
      int horiz = b->route[i - 1][0] == r && b->route[i + 1][0] == r;
      int vert = b->route[i - 1][1] == c && b->route[i + 1][1] == c;
      if ((cell == C_TH && !horiz) || (cell == C_TV && !vert)) return 0;
    }
  }
  for (int r = 0; r < n; r++) for (int c = 0; c < n; c++)
    if ((b->cell[r][c] == C_TH || b->cell[r][c] == C_TV) && !seen[r][c]) return 0;
  return 1;
}

static void generate_once(Board* b) {
  int n = b->n;
  for (int r = 0; r < n; r++) for (int c = 0; c < n; c++) { b->cell[r][c] = C_EMPTY; b->coal[r][c] = 0; }
  b->cell[0][0] = C_START;
  b->cell[n - 1][n - 1] = C_END;
  int tunnels = b->diff == DIFF_EASY ? 0 : n <= 4 ? 1 : n <= 6 ? 2 : 3;
  build_route(b, tunnels);

  static u8 prot[MAXN][MAXN];
  for (int r = 0; r < n; r++) for (int c = 0; c < n; c++) prot[r][c] = 0;
  for (int i = 0; i < b->routeLen; i++) prot[b->route[i][0]][b->route[i][1]] = 1;

  int maxObs = n * n * 15 / 100; if (maxObs < 1) maxObs = 1;
  for (int placed = 0, tries = 0; placed < maxObs && tries < 500; tries++) {
    int r = rnd_n(n), c = rnd_n(n);
    if (b->cell[r][c] == C_EMPTY && !prot[r][c]) { b->cell[r][c] = C_ROCK; placed++; }
  }

  if (b->diff == DIFF_HARD) {
    int want = n * 7 / 10; if (want < 2) want = 2;
    int have = 0;
    for (int t = 5; t < b->routeLen - 1; t += 5) {
      for (int i = t; i > 0; i--) {
        int r = b->route[i][0], c = b->route[i][1];
        if (b->cell[r][c] == C_EMPTY) { if (!b->coal[r][c]) { b->coal[r][c] = 1; have++; } break; }
      }
    }
    for (int tries = 0; have < want && tries < 400; tries++) {
      int r = rnd_n(n), c = rnd_n(n);
      if (b->cell[r][c] == C_EMPTY && !b->coal[r][c]) { b->coal[r][c] = 1; have++; }
    }
  }
}

void generate_board(Board* b, int n, int diff) {
  b->n = n; b->diff = diff;
  do { generate_once(b); } while (!route_valid(b));
}

int find_player_path(const Board* b, u8 path[][2], int* pathLen) {
  static const s8 DR[4] = { -1, 0, 1, 0 }, DC[4] = { 0, 1, 0, -1 };
  static u8 seen[MAXN][MAXN];
  static s8 par[MAXN][MAXN][2];
  static u8 q[MAXN * MAXN][2];
  int n = b->n, head = 0, tail = 0;
  for (int r = 0; r < n; r++) for (int c = 0; c < n; c++) seen[r][c] = 0;
  q[tail][0] = 0; q[tail][1] = 0; tail++; seen[0][0] = 1; par[0][0][0] = -1;
  int found = 0;
  while (head < tail) {
    int r = q[head][0], c = q[head][1]; head++;
    if (r == n - 1 && c == n - 1) { found = 1; break; }
    int cn = connections(b->cell[r][c]);
    for (int d = 0; d < 4; d++) {
      if (!(cn & (1 << d))) continue;
      int nr = r + DR[d], nc = c + DC[d];
      if (nr < 0 || nr >= n || nc < 0 || nc >= n || seen[nr][nc]) continue;
      int nn = connections(b->cell[nr][nc]);
      if (!(nn & (1 << ((d + 2) & 3)))) continue;
      seen[nr][nc] = 1; par[nr][nc][0] = r; par[nr][nc][1] = c;
      q[tail][0] = nr; q[tail][1] = nc; tail++;
    }
  }
  if (!found) return 1;
  /* walk back from the end */
  int len = 0, r = n - 1, c = n - 1;
  static u8 tmp[MAXN * MAXN][2];
  while (1) {
    tmp[len][0] = r; tmp[len][1] = c; len++;
    if (r == 0 && c == 0) break;
    int pr = par[r][c][0], pc = par[r][c][1]; r = pr; c = pc;
  }
  for (int i = 0; i < len; i++) { path[i][0] = tmp[len - 1 - i][0]; path[i][1] = tmp[len - 1 - i][1]; }
  *pathLen = len;
  /* every tunnel must be on the path */
  static u8 on[MAXN][MAXN];
  for (int rr = 0; rr < n; rr++) for (int cc = 0; cc < n; cc++) on[rr][cc] = 0;
  for (int i = 0; i < len; i++) on[path[i][0]][path[i][1]] = 1;
  for (int rr = 0; rr < n; rr++) for (int cc = 0; cc < n; cc++)
    if ((b->cell[rr][cc] == C_TH || b->cell[rr][cc] == C_TV) && !on[rr][cc]) return 2;
  return 0;
}
