#pragma once
#include "gba.h"

#define MAXN 10

enum {
  C_EMPTY, C_ROCK, C_START, C_END,
  C_SV, C_SH, C_BR, C_BL, C_TR, C_TL,   /* placeable track pieces */
  C_TH, C_TV,                           /* tunnels */
};
enum { D_TOP = 1, D_RIGHT = 2, D_BOTTOM = 4, D_LEFT = 8 };
enum { DIFF_EASY, DIFF_MEDIUM, DIFF_HARD };

#define INITIAL_FUEL 8
#define FUEL_PER_COAL 6

typedef struct {
  int n, diff;
  u8 cell[MAXN][MAXN];
  u8 coal[MAXN][MAXN];
  u8 route[MAXN * MAXN][2];   /* guaranteed solution, used to verify the board */
  int routeLen;
} Board;

u32 rnd(void);
void rnd_seed(u32 s);
int connections(int cell);
void generate_board(Board* b, int n, int diff);
/* Validates the player's tracks. Returns 0 ok, 1 not connected, 2 tunnel unused.
   On success fills path/pathLen. */
int find_player_path(const Board* b, u8 path[][2], int* pathLen);
