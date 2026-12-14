import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { TPlayerColour } from '../../types';
import { ERRORS } from '../../utils/errors';
import type { TDice } from '../../types';

export type TDiceState = {
  dice: TDice[];
  rollBag: Record<TPlayerColour, number[]>;
};

export const initialState: TDiceState = {
  dice: [],
  rollBag: { blue: [], red: [], green: [], yellow: [] },
};

export function getDice(state: TDiceState, colour: TPlayerColour): TDice {
  const dice = state.dice.find((d) => d.colour === colour);
  if (!dice) throw new Error(ERRORS.diceDoesNotExist(colour));
  return dice;
}

export function generateRollBag(): number[] {
  const counts: Record<number, number> = {
    1: 5,
    2: 5,
    3: 5,
    4: 6,
    5: 7,
    6: 8,
  };
  const diceNumbers: number[] = [];
  for (const num of [1, 2, 3, 4, 5, 6]) {
    for (let i = 0; i < counts[num]; i++) diceNumbers.push(num);
  }
  return diceNumbers;
}

const reducers = {
  registerDice: (state: TDiceState, action: PayloadAction<TPlayerColour>) => {
    state.dice.push({
      colour: action.payload,
      diceNumber: 1,
      isPlaceholderShowing: false,
    });
    state.rollBag[action.payload] = generateRollBag();
  },
  setIsPlaceholderShowing: (
    state: TDiceState,
    action: PayloadAction<{ colour: TPlayerColour; isPlaceholderShowing: boolean }>
  ) => {
    const dice = getDice(state, action.payload.colour);
    dice.isPlaceholderShowing = action.payload.isPlaceholderShowing;
  },
  setDiceNumber: (
    state: TDiceState,
    action: PayloadAction<{ colour: TPlayerColour; randomIndex: number }>
  ) => {
    const dice = getDice(state, action.payload.colour);
    dice.diceNumber = state.rollBag[action.payload.colour][action.payload.randomIndex];
    state.rollBag[action.payload.colour] = state.rollBag[action.payload.colour].filter(
      (_, i) => i !== action.payload.randomIndex
    );
  },
  renewRollBag: (state: TDiceState, action: PayloadAction<TPlayerColour>) => {
    state.rollBag[action.payload] = generateRollBag();
  },
  // ONLINE-PATCH: إجراءات تُستعمل فقط في شاشة المباراة الأونلاين
  setOnlineDice: (
    state: TDiceState,
    action: PayloadAction<{
      colours: TPlayerColour[];
      faces: Partial<Record<TPlayerColour, number>>;
    }>
  ) => {
    state.dice = action.payload.colours.map((colour) => ({
      colour,
      diceNumber: action.payload.faces[colour] ?? 1,
      isPlaceholderShowing: false,
    }));
  },
  setDiceFace: (
    state: TDiceState,
    action: PayloadAction<{ colour: TPlayerColour; value: number }>
  ) => {
    const d = state.dice.find((x) => x.colour === action.payload.colour);
    if (d) d.diceNumber = action.payload.value;
  },
  removeDice: (state: TDiceState, action: PayloadAction<TPlayerColour>) => {
    state.dice = state.dice.filter((x) => x.colour !== action.payload);
  },

  clearDiceState: () => initialState,
};

const diceSlice = createSlice({
  name: 'dice',
  initialState,
  reducers,
});

export const {
  registerDice,
  setDiceNumber,
  setIsPlaceholderShowing,
  renewRollBag,
  setOnlineDice,
  setDiceFace,
  removeDice,
  clearDiceState,
} = diceSlice.actions;

export default diceSlice.reducer;
