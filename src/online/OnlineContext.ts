import { createContext, useContext } from 'react';

// ما تحتاجه مكونات لعبتك الأصلية لتعمل في الأونلاين (في وضع البوتات تبقى القيم الافتراضية فلا يتغير شيء)
export type TOnlineCtx = {
  enabled: boolean;
  me: string; // لوني
  deadline: number; // وقت انتهاء الدور حسب الخادم (ثواني)
  offset: number; // فرق التوقيت بين الخادم وجهازي (ثواني)
  iWon: boolean;
  payout: number; // مبلغ الربح كما حسبه الخادم
  onRoll: () => void;
  onMove: (id: number) => void;
};

export const defaultOnline: TOnlineCtx = {
  enabled: false,
  me: '',
  deadline: 0,
  offset: 0,
  iWon: false,
  payout: 0,
  onRoll: () => {},
  onMove: () => {},
};

const Ctx = createContext<TOnlineCtx>(defaultOnline);
export const OnlineProvider = Ctx.Provider;
export const useOnline = (): TOnlineCtx => useContext(Ctx);
