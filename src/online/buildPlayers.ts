// تحويل حالة المباراة القادمة من الخادم إلى حالة لعبتك الأصلية (دالة صرفة بلا أي اعتماد على المتصفح)
import type { TPlayer, TPlayerColour, TToken, TCoordinate } from '../types';
import { TOKEN_LOCKED_COORDINATES } from '../game/tokens/constants';
import { tokenPaths } from '../game/tokens/paths';
import { defaultTokenAlignmentData, getTokenAlignmentData } from '../game/tokens/alignment';
import type { TGame, TRoomPlayer } from './api';

export const HOME = 56;
export const GONE = -9;

function key(c: TCoordinate): string {
  return c.x + ',' + c.y;
}

export function buildOnlinePlayers(game: TGame, roster: TRoomPlayer[]): TPlayer[] {
  const players: TPlayer[] = game.seq.map((c) => {
    const colour = c as TPlayerColour;
    const info = roster.find((r) => r.colour === colour);
    const positions = game.tokens[colour] ?? [-1, -1, -1, -1];
    const withdrawn = !!game.out[colour];
    const tokens: TToken[] = withdrawn
      ? []
      : positions.map((pos, id) => {
          const yard = TOKEN_LOCKED_COORDINATES[colour][id];
          if (pos < 0) {
            return {
              id,
              colour,
              coordinates: yard,
              initialCoords: yard,
              tokenAlignmentData: defaultTokenAlignmentData,
              isLocked: true,
              isActive: false,
              hasTokenReachedHome: false,
              direction: null,
            };
          }
          const cell = tokenPaths[colour][Math.min(pos, HOME)];
          return {
            id,
            colour,
            coordinates: cell,
            initialCoords: yard,
            tokenAlignmentData: defaultTokenAlignmentData,
            isLocked: pos === HOME,
            isActive: false,
            hasTokenReachedHome: pos === HOME,
            direction: null,
          };
        });
    return {
      name: info ? info.name : colour,
      colour,
      isBot: false,
      numberOfConsecutiveSix: 0,
      playerFinishTime: -1,
      tokens,
    };
  });

  // القطع المتجاورة في خانة واحدة تُصغَّر وتُوزَّع كما تفعل لعبتك الأصلية
  const groups: Record<string, TToken[]> = {};
  players.forEach((p) =>
    p.tokens.forEach((t) => {
      const onBoard = t.coordinates !== t.initialCoords && (t.hasTokenReachedHome || !t.isLocked);
      if (!onBoard) return;
      const k = key(t.coordinates);
      (groups[k] = groups[k] || []).push(t);
    })
  );
  Object.keys(groups).forEach((k) => {
    const list = groups[k];
    if (list.length < 2) return;
    const data = getTokenAlignmentData(list.length);
    list.forEach((t, i) => {
      t.tokenAlignmentData = data[i];
    });
  });
  return players;
}

// الموضع الذي تراه لعبتك المحلية لقطعة ما، بنفس ترقيم الخادم (للمقارنة)
export function localPosition(t: TToken): number {
  if (t.hasTokenReachedHome) return HOME;
  if (t.isLocked) return -1;
  return tokenPaths[t.colour].findIndex((c) => c.x === t.coordinates.x && c.y === t.coordinates.y);
}
