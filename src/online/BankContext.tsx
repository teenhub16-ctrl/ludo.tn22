import { createContext, useContext } from 'react';

// رصيد الوقت الإجمالي لكل لاعب (يحسبه الخادم ونعرضه فقط)
export type TBankCtx = {
  enabled: boolean;
  bank: Record<string, number>; // الرصيد عند وقت آخر إجراء
  acted: number; // وقت آخر إجراء (ثوانٍ، بتوقيت الخادم)
  free: number; // الثواني المجانية في كل إجراء
  turn: string;
  playing: boolean;
  out: Record<string, string>;
  offset: number; // فرق التوقيت بين الخادم وهذا الجهاز
  total: number; // الرصيد الابتدائي
};

const OFF: TBankCtx = { enabled: false, bank: {}, acted: 0, free: 10, turn: '', playing: false, out: {}, offset: 0, total: 600 };
const Ctx = createContext<TBankCtx>(OFF);
export const BankProvider = Ctx.Provider;
export function useBank(): TBankCtx {
  return useContext(Ctx);
}

// الرصيد المتبقي الآن للون معيّن (للاعب صاحب الدور يتناقص مباشرة بعد الثواني المجانية)
export function remainingBank(b: TBankCtx, colour: string, nowServer: number): number {
  const stored = typeof b.bank[colour] === 'number' ? b.bank[colour] : b.total;
  if (b.playing && b.turn === colour) {
    const extra = Math.max(0, nowServer - b.acted - b.free);
    return Math.max(0, stored - extra);
  }
  return Math.max(0, stored);
}

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ':' + (r < 10 ? '0' : '') + r;
}
