// علم بسيط: هل شاشة الأونلاين مفتوحة الآن؟ (يمنع حفظ المباراة الأونلاين في ذاكرة المتصفح كأنها مباراة بوتات)
let active = false;
export const setOnlineMode = (v: boolean): void => {
  active = v;
};
export const isOnlineMode = (): boolean => active;
