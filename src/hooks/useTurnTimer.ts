import { useEffect, useReducer } from 'react';
import { isOnlineMode } from '../online/onlineMode'; // ONLINE-PATCH
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch, RootState } from '../state/store';
import type { TPlayerColour } from '../types';
import { endGameByTimeout, setGraceStartedAt, setTurnStartedAt } from '../state/slices/playersSlice';

const HIDDEN_GRACE = 10;
const TURN_DURATION = 180;
const WARNING_THRESHOLD = 120;

export const useTurnTimer = (colour: TPlayerColour) => {
  const dispatch = useDispatch<AppDispatch>();
  const { currentPlayerColour, isGameEnded, players, isAnyTokenMoving, graceStartedAt, turnStartedAt } =
    useSelector((s: RootState) => s.players);
  const isPlaceholderShowing = useSelector(
    (s: RootState) => s.dice.dice.find((d) => d.colour === colour)?.isPlaceholderShowing ?? false
  );

  const player = players.find((p) => p.colour === colour);
  const isHuman = player ? !player.isBot : false;
  const isActive = currentPlayerColour === colour && isHuman && !isGameEnded && !isOnlineMode(); // ONLINE-PATCH

  const [, force] = useReducer((x) => x + 1, 0);

  // إعادة ضبط عند بداية الدور
  useEffect(() => {
    if (!isActive) return;
    dispatch(setGraceStartedAt(Date.now()));
    dispatch(setTurnStartedAt(0));
  }, [isActive, currentPlayerColour, dispatch]);

  // إعادة ضبط عند كل إجراء (رمي/تحريك)
  useEffect(() => {
    if (!isActive) return;
    if (isPlaceholderShowing || isAnyTokenMoving) {
      dispatch(setGraceStartedAt(Date.now()));
      dispatch(setTurnStartedAt(0));
    }
  }, [isPlaceholderShowing, isAnyTokenMoving, isActive, dispatch]);

  // إعادة رسم كل 500ms
  useEffect(() => {
    if (!isActive) return;
    const id = setInterval(force, 500);
    return () => clearInterval(id);
  }, [isActive]);

  // حساب الوقت
  const now = Date.now();
  const graceElapsed = graceStartedAt > 0 ? Math.floor((now - graceStartedAt) / 1000) : 0;
  const graceLeft = isActive ? Math.max(0, HIDDEN_GRACE - graceElapsed) : HIDDEN_GRACE;
  const isVisible = isActive && graceLeft === 0;

  // بدء المؤقت
  useEffect(() => {
    if (isActive && graceLeft === 0 && turnStartedAt === 0 && graceStartedAt > 0) {
      dispatch(setTurnStartedAt(graceStartedAt + HIDDEN_GRACE * 1000));
    }
  }, [isActive, graceLeft, turnStartedAt, graceStartedAt, dispatch]);

  let timeLeft = TURN_DURATION;
  if (isVisible && turnStartedAt > 0) {
    timeLeft = Math.max(0, TURN_DURATION - Math.floor((now - turnStartedAt) / 1000));
  }

  // إنهاء اللعبة
  useEffect(() => {
    if (isVisible && timeLeft <= 0 && !isGameEnded) {
      dispatch(endGameByTimeout(colour));
    }
  }, [isVisible, timeLeft, isGameEnded, dispatch, colour]);

  return {
    timeLeft,
    isActive: isVisible,
    showWarning: isVisible && timeLeft <= WARNING_THRESHOLD,
  };
};