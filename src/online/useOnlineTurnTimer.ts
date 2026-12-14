import { useEffect, useReducer } from 'react';
import { useSelector } from 'react-redux';
import type { RootState } from '../state/store';
import type { TPlayerColour } from '../types';
import { useOnline } from './OnlineContext';

const TURN_DURATION = 180; // الظاهر للاعب؛ والعشر ثوان الأولى مخفية كما في لعبتك
const WARNING_THRESHOLD = 120;

// مؤقت الدور في الأونلاين: يُحسب من وقت انتهاء الدور الذي يحدده الخادم (لا من جهازك)
export function useOnlineTurnTimer(colour: TPlayerColour) {
  const online = useOnline();
  const { currentPlayerColour, isGameEnded } = useSelector((s: RootState) => s.players);
  const [, force] = useReducer((x: number) => x + 1, 0);

  useEffect(() => {
    if (!online.enabled) return;
    const id = setInterval(force, 500);
    return () => clearInterval(id);
  }, [online.enabled]);

  const active =
    online.enabled && currentPlayerColour === colour && !isGameEnded && online.deadline > 0;
  const remaining = online.deadline - (Date.now() / 1000 + online.offset);
  const timeLeft = Math.max(0, Math.min(TURN_DURATION, Math.floor(remaining)));
  const isVisible = active && remaining <= TURN_DURATION;
  return { timeLeft, isActive: isVisible, showWarning: isVisible && timeLeft <= WARNING_THRESHOLD };
}
