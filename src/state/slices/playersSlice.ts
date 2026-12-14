import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { genLockedTokens } from '../../game/tokens/factory';
import { ERRORS } from '../../utils/errors';
import { TOKEN_START_COORDINATES } from '../../game/tokens/constants';
import { getAvailableSteps, isTokenMovable } from '../../game/tokens/logic';
import type {
  TPlayer,
  TPlayerColour,
  TPlayerNameAndColour,
  TCoordinate,
  TPlayerCount,
  TTokenDirection,
} from '../../types';
import type { TToken, TTokenColourAndId, TTokenAlignmentData } from '../../types';
import { playerSequences } from '../../game/players/constants';

type TPlayerState = {
  players: TPlayer[];
  currentPlayerColour: TPlayerColour;
  playerSequence: TPlayerColour[];
  isAnyTokenMoving: boolean;
  isGameEnded: boolean;
  playerFinishOrder: TPlayerNameAndColour[];
  graceStartedAt: number;
  turnStartedAt: number;
};

export const initialState: TPlayerState = {
  players: [],
  currentPlayerColour: 'blue',
  playerSequence: [],
  isAnyTokenMoving: false,
  isGameEnded: false,
  playerFinishOrder: [],
  graceStartedAt: 0,
  turnStartedAt: 0,
};

export function getPlayer(state: TPlayerState, colour: TPlayerColour) {
  const playerIndex = state.players.findIndex((p) => p.colour === colour);
  const player = state.players[playerIndex];
  if (!player) throw new Error(ERRORS.playerDoesNotExist(colour));
  return player;
}

export function getToken(state: TPlayerState, colour: TPlayerColour, id: number): TToken {
  const player = getPlayer(state, colour);
  const token = player.tokens.find((t) => t.id === id);
  if (!token) throw new Error(ERRORS.tokenDoesNotExist(player.colour, id));
  return token;
}

const reducers = {
  registerNewPlayer: (
    state: TPlayerState,
    action: PayloadAction<{
      name: string;
      colour: TPlayerColour;
      isBot: boolean;
    }>
  ) => {
    const player = state.players.find((p) => p.colour === action.payload.colour);
    if (player) throw new Error(ERRORS.playerAlreadyExists(action.payload.colour));
    state.players.push({
      name: action.payload.name,
      colour: action.payload.colour,
      isBot: action.payload.isBot,
      tokens: genLockedTokens(action.payload.colour),
      numberOfConsecutiveSix: 0,
      playerFinishTime: -1,
    });
  },

  updateTokenCoordinatesAndDirection: (
    state: TPlayerState,
    action: PayloadAction<{
      colour: TPlayerColour;
      id: number;
      newCoords: TCoordinate;
      direction: TTokenDirection;
    }>
  ) => {
    const token = getToken(state, action.payload.colour, action.payload.id);

    token.coordinates = action.payload.newCoords;
    token.direction = action.payload.direction;
  },

  changeTurn: (state: TPlayerState, action: PayloadAction<TPlayerColour>) => {
    state.currentPlayerColour = action.payload;
  },

  setPlayerSequence: (
    state: TPlayerState,
    action: PayloadAction<{ playerCount: TPlayerCount }>
  ) => {
    state.playerSequence = playerSequences[action.payload.playerCount];
  },

  activateTokens: (
    state: TPlayerState,
    action: PayloadAction<{ all: boolean; colour: TPlayerColour; diceNumber: number }>
  ) => {
    const player = getPlayer(state, action.payload.colour);
    if (action.payload.all) {
      return player.tokens.forEach((t) => {
        if (
          (!t.hasTokenReachedHome && t.isLocked) ||
          (!t.isLocked && getAvailableSteps(t) >= action.payload.diceNumber)
        )
          t.isActive = true;
      });
    }
    player.tokens.forEach((t) => {
      if (isTokenMovable(t, action.payload.diceNumber)) t.isActive = true;
    });
  },

  deactivateAllTokens: (state: TPlayerState, action: PayloadAction<TPlayerColour>) => {
    const player = getPlayer(state, action.payload);
    player.tokens.forEach((t) => (t.isActive = false));
  },

  unlockToken: (state: TPlayerState, action: PayloadAction<TTokenColourAndId>) => {
    const token = getToken(state, action.payload.colour, action.payload.id);
    if (!token.isLocked)
      throw new Error(ERRORS.tokenAlreadyUnlocked(action.payload.colour, action.payload.id));
    token.isLocked = false;
    token.direction = 'forward';
    token.coordinates = TOKEN_START_COORDINATES[action.payload.colour];
  },

  lockToken: (state: TPlayerState, action: PayloadAction<TTokenColourAndId>) => {
    const token = getToken(state, action.payload.colour, action.payload.id);
    if (token.isLocked)
      throw new Error(ERRORS.tokenAlreadyLocked(action.payload.colour, action.payload.id));
    token.isLocked = true;
    token.direction = 'forward';
    token.coordinates = { ...token.initialCoords };
  },

  incrementNumberOfConsecutiveSix: (state: TPlayerState, action: PayloadAction<TPlayerColour>) => {
    const player = getPlayer(state, action.payload);
    player.numberOfConsecutiveSix++;
  },

  resetNumberOfConsecutiveSix: (state: TPlayerState, action: PayloadAction<TPlayerColour>) => {
    const player = getPlayer(state, action.payload);
    player.numberOfConsecutiveSix = 0;
  },

  setIsAnyTokenMoving: (state: TPlayerState, action: PayloadAction<boolean>) => {
    state.isAnyTokenMoving = action.payload;
  },

  markTokenAsReachedHome: (state: TPlayerState, action: PayloadAction<TTokenColourAndId>) => {
    if (state.isGameEnded) return;
    const token = getToken(state, action.payload.colour, action.payload.id);
    token.hasTokenReachedHome = true;
    token.isLocked = true;
    const player = getPlayer(state, action.payload.colour);
    const hasPlayerWon = player.tokens.every((t) => t.hasTokenReachedHome);
    if (!hasPlayerWon) return;
    player.playerFinishTime = Date.now();
    state.playerFinishOrder.push({ name: player.name, colour: action.payload.colour });
    state.isGameEnded = true;
  },

  endGameByTimeout: (state: TPlayerState, action: PayloadAction<TPlayerColour>) => {
    if (state.isGameEnded) return;
    const withdrawnPlayer = getPlayer(state, action.payload);
    withdrawnPlayer.playerFinishTime = Date.now();
    state.playerSequence.forEach((colour) => {
      if (colour !== action.payload) {
        const p = getPlayer(state, colour);
        if (!state.playerFinishOrder.some((f) => f.colour === colour)) {
          state.playerFinishOrder.push({ name: p.name, colour });
        }
      }
    });
    state.playerFinishOrder.push({
      name: withdrawnPlayer.name,
      colour: action.payload,
    });
    state.isGameEnded = true;
  },

  setTokenAlignmentData: (
    state: TPlayerState,
    action: PayloadAction<{
      colour: TPlayerColour;
      id: number;
      newAlignmentData: TTokenAlignmentData;
    }>
  ) => {
    const token = getToken(state, action.payload.colour, action.payload.id);
    token.tokenAlignmentData = action.payload.newAlignmentData;
  },

  setGraceStartedAt: (state: TPlayerState, action: PayloadAction<number>) => {
    state.graceStartedAt = action.payload;
  },

  setTurnStartedAt: (state: TPlayerState, action: PayloadAction<number>) => {
    state.turnStartedAt = action.payload;
  },

  // ONLINE-PATCH: إجراءات تُستعمل فقط في شاشة المباراة الأونلاين
  hydrateOnlinePlayers: (
    state: TPlayerState,
    action: PayloadAction<{
      players: TPlayer[];
      sequence: TPlayerColour[];
      turn: TPlayerColour;
    }>
  ) => {
    state.players = action.payload.players;
    state.playerSequence = action.payload.sequence;
    state.currentPlayerColour = action.payload.turn;
    state.isAnyTokenMoving = false;
  },

  removeOnlinePlayerTokens: (state: TPlayerState, action: PayloadAction<TPlayerColour>) => {
    const p = state.players.find((x) => x.colour === action.payload);
    if (p) p.tokens = [];
  },

  finishOnlineGame: (state: TPlayerState, action: PayloadAction<TPlayerNameAndColour>) => {
    if (state.isGameEnded) return;
    state.playerFinishOrder = [action.payload];
    state.isGameEnded = true;
  },

  clearPlayersState: () => initialState,
};

const playersSlice = createSlice({
  name: 'players',
  initialState,
  reducers,
});

export const {
  registerNewPlayer,
  updateTokenCoordinatesAndDirection,
  setPlayerSequence,
  changeTurn,
  activateTokens,
  deactivateAllTokens,
  unlockToken,
  lockToken,
  incrementNumberOfConsecutiveSix,
  resetNumberOfConsecutiveSix,
  setIsAnyTokenMoving,
  markTokenAsReachedHome,
  endGameByTimeout,
  setTokenAlignmentData,
  setGraceStartedAt,
  setTurnStartedAt,
  hydrateOnlinePlayers,
  removeOnlinePlayerTokens,
  finishOnlineGame,
  clearPlayersState,
} = playersSlice.actions;

export default playersSlice.reducer;