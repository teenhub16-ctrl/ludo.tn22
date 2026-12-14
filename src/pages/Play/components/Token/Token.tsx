import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  deactivateAllTokens,
  getToken,
  setIsAnyTokenMoving,
} from '../../../../state/slices/playersSlice';
import { type TPlayer, type TPlayerColour, type TTokenClickData } from '../../../../types';
import { type TToken } from '../../../../types';
import { useDispatch, useSelector, useStore } from 'react-redux';
import type { AppDispatch, RootState } from '../../../../state/store';
import TokenRed from '../../../../assets/token-red.svg?react';
import TokenGreen from '../../../../assets/token-green.svg?react';
import TokenYellow from '../../../../assets/token-yellow.svg?react';
import TokenBlue from '../../../../assets/token-blue.svg?react';
import { useCoordsToPosition } from '../../../../hooks/useCoordsToPosition';
import { useMoveAndCaptureToken } from '../../../../hooks/useMoveAndCaptureToken';
import { playerColours } from '../../../../game/players/constants';
import { transitionStates } from '../../../../game/tokens/constants';
import styles from './Token.module.css';
import clsx from 'clsx';
import { getGloballyUniqueTokenId } from '../../../../game/tokens/logic';
import { useChangeTurn } from '../../../../hooks/useChangeTurn';
import { useUnlockAndAlignTokens } from '../../../../hooks/useUnlockAndAlignTokens';
import { saveState } from '../../../../game/storage/saveState';
import { animate, motion, useMotionValue } from 'framer-motion';
import { tokenMotionRegistry } from '../../../../game/movement/tokenMotionRegistry';
import { logError } from '../../../../utils/logError';
import { playSound } from '../../../../utils/sounds';
import { useOnline } from '../../../../online/OnlineContext'; // ONLINE-PATCH

type Props = {
  colour: TPlayerColour;
  id: number;
  tokenClickData: TTokenClickData | null;
};

// ارتفاع القفزة كنسبة من حجم الطائر: 0.22 = قفزة خفيفة. زد الرقم لقفزة أعلى (مثلاً 0.35) أو قلله لقفزة أقصر (مثلاً 0.12)
const HOP_RATIO = 0.22;
// مدة بقاء الأثر المتلاشي خلف الطائر بالثواني
const TRAIL_SECONDS = 0.5;

export default function Token({ colour, id, tokenClickData }: Props) {
  const dispatch = useDispatch<AppDispatch>();
  const { tokenHeight, tokenWidth } = useSelector((state: RootState) => state.board);
  const { players } = useSelector((state: RootState) => state.players);
  const tokenClickDataRef = useRef(tokenClickData);
  const [isCurrentlyFocused, setIsCurrentlyFocused] = useState(false);
  const tokenElRef = useRef<HTMLButtonElement | null>(null);
  const changeTurnFn = useChangeTurn();
  const unlockAndAlignTokens = useUnlockAndAlignTokens();
  const online = useOnline(); // ONLINE-PATCH
  const store = useStore<RootState>();
  const isExternallyAnimating = useRef(false);
  const { numberOfConsecutiveSix, tokens: playerTokens } = useMemo(
    () => players.find((v) => v.colour === colour),
    [players, colour]
  ) as TPlayer;
  const token = useMemo(() => playerTokens.find((t) => t.id === id), [playerTokens, id]) as TToken;

  const { coordinates, isActive, isLocked, tokenAlignmentData, direction } = token;

  const { scaleFactor } = tokenAlignmentData;
  const getPosition = useCoordsToPosition();
  const { x, y } = getPosition(coordinates, tokenAlignmentData);
  const diceNumber = useSelector((state: RootState) =>
    state.dice.dice.find((d) => d.colour === colour)
  )?.diceNumber;
  const moveAndCapture = useMoveAndCaptureToken();
  const motionX = useMotionValue<number>(x);
  const motionY = useMotionValue<number>(y);

  useEffect(() => {
    if (isExternallyAnimating.current) return;
    Promise.all([
      animate(motionX, x, {
        duration: direction ? transitionStates[direction].durationMs / 1000 : 0,
        ease: direction ? transitionStates[direction].timingFn : undefined,
      }),
      animate(motionY, y, {
        duration: direction ? transitionStates[direction].durationMs / 1000 : 0,
        ease: direction ? transitionStates[direction].timingFn : undefined,
      }),
    ]).catch(logError('Token.animate'));
  }, [direction, motionX, motionY, x, y]);
  const [trails, setTrails] = useState<{ x: number; y: number; key: number }[]>([]);
  const trailKeyRef = useRef(0);
  const sizeRef = useRef({ h: tokenHeight });
  useEffect(() => {
    sizeRef.current = { h: tokenHeight };
  }, [tokenHeight]);
  const spawnTrail = useCallback((x: number, y: number) => {
    const key = ++trailKeyRef.current;
    setTrails((prev) => [...prev, { x, y, key }]);
    window.setTimeout(() => {
      setTrails((prev) => prev.filter((t) => t.key !== key));
    }, TRAIL_SECONDS * 1000 + 60);
  }, []);

  useEffect(() => {
    tokenMotionRegistry.set(getGloballyUniqueTokenId(colour, id), {
      x: motionX,
      y: motionY,
      setExternallyAnimating: (v) => {
        isExternallyAnimating.current = v;
      },
      animateTo: (targetX, targetY, transition) => {
        const startX = motionX.get();
        const startY = motionY.get();
        // الحركات السريعة جداً (مثل رجوع الطائر المأسور) بدون قفزة ولا أثر
        if (transition.duration < 0.1) {
          return Promise.all([
            animate(motionX, targetX, transition),
            animate(motionY, targetY, transition),
          ]).then(() => {});
        }
        spawnTrail(startX, startY);
        const hopHeight = -sizeRef.current.h * HOP_RATIO;
        return Promise.all([
          animate(motionX, targetX, transition),
          animate(motionY, [startY, (startY + targetY) / 2 + hopHeight, targetY], {
            ...transition,
            times: [0, 0.5, 1],
          }),
        ]).then(() => {});
      },
    });
    return () => {
      tokenMotionRegistry.delete(getGloballyUniqueTokenId(colour, id));
    };
  }, [colour, id, motionX, motionY, spawnTrail]);

  const unlock = async () => {
    try {
       playSound('tokenExit');
      dispatch(setIsAnyTokenMoving(true));
      unlockAndAlignTokens({ colour, id });
      dispatch(deactivateAllTokens(colour));
      const updatedToken = getToken(store.getState().players, colour, id);
      const { x: targetX, y: targetY } = getPosition(
        updatedToken.coordinates,
        updatedToken.tokenAlignmentData
      );
      const entry = tokenMotionRegistry.get(getGloballyUniqueTokenId(colour, id));
      if (!entry) return;
      entry.setExternallyAnimating(true);
      await entry.animateTo(targetX, targetY, {
        duration: transitionStates.forward.durationMs / 1000,
        ease: transitionStates.forward.timingFn,
      });
      entry.setExternallyAnimating(false);
      dispatch(setIsAnyTokenMoving(false));
      saveState(store.getState());
    } catch (e) {
      logError('Token.unlock')(e);
    }
  };

  const executeTokenMove = useCallback(async () => {
    try {
      if (online.enabled) { // ONLINE-PATCH
        if (isActive) online.onMove(id);
        return;
      }
      if (!isActive || diceNumber === -1 || !diceNumber || isLocked) return;
      const moveData = await moveAndCapture(token, diceNumber);
      if (!moveData) return;
      const { hasTokenReachedHome, isCaptured, hasPlayerWon } = moveData;
      if (hasPlayerWon) return changeTurnFn();
       if (diceNumber !== 6 && !isCaptured && !hasTokenReachedHome) {
        return changeTurnFn();
      }
      saveState(store.getState());
    } catch (e) {
      logError('Token.executeTokenMove')(e);
    }
  }, [
    changeTurnFn,
    diceNumber,
    isActive,
    isLocked,
    moveAndCapture,
    numberOfConsecutiveSix,
    online, // ONLINE-PATCH
    store,
    token,
  ]);

  useEffect(() => {
    const prevClickData = tokenClickDataRef.current;
    const newTokenClickData = tokenClickData;

    if (!newTokenClickData || prevClickData?.timestamp === newTokenClickData.timestamp) return;
    tokenClickDataRef.current = newTokenClickData;

    if (newTokenClickData.colour === colour && newTokenClickData.id === id) void executeTokenMove();
  }, [colour, executeTokenMove, id, tokenClickData]);

  const handleTokenClick: React.MouseEventHandler<HTMLButtonElement> = (e) => {
    if (e.detail === 0) e.stopPropagation();
    if (online.enabled) { // ONLINE-PATCH
      tokenElRef.current?.blur?.();
      void executeTokenMove();
      return;
    }
    if (isLocked && isActive && diceNumber !== -1 && diceNumber) void unlock();
    tokenElRef.current?.blur?.();
    void executeTokenMove();
  };

   return (
    <>
      {trails.map((t) => (
        <motion.div
          key={t.key}
          initial={{ opacity: 0.5, scale: 1 }}
          animate={{ opacity: 0, scale: 0.3 }}
          transition={{ duration: TRAIL_SECONDS, ease: 'easeOut' }}
          style={{
            position: 'absolute',
            left: t.x,
            top: t.y,
            width: tokenWidth,
            height: tokenHeight,
            pointerEvents: 'none',
            zIndex: 5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: '90%',
              height: '60%',
              borderRadius: '50%',
              background: playerColours[colour],
              boxShadow: `0 0 26px 8px ${playerColours[colour]}`,
            }}
          />
        </motion.div>
      ))}
      <motion.button
        id={getGloballyUniqueTokenId(colour, id)}
      className={styles.token}
      tabIndex={isActive ? undefined : -1}
      onFocus={() => setIsCurrentlyFocused(true)}
      onBlur={() => setIsCurrentlyFocused(false)}
      disabled={!isActive}
      onClick={handleTokenClick}
      ref={tokenElRef}
      animate={{ scale: scaleFactor }}
      transition={{
        duration: direction ? transitionStates[direction].durationMs / 1000 : 0,
        ease: direction ? transitionStates[direction].timingFn : undefined,
      }}
      style={{
        height: tokenHeight,
        width: tokenWidth,
        x: motionX,
        y: motionY,
      }}
    >
      <span
  className={clsx(styles.bouncer, { [styles.active]: isActive && !isCurrentlyFocused })}
  style={{ '--glow-colour': playerColours[colour] } as React.CSSProperties}
>
       {colour === 'red' && <TokenRed className={styles.svg} aria-hidden="true" />}
{colour === 'green' && <TokenGreen className={styles.svg} aria-hidden="true" />}
{colour === 'yellow' && <TokenYellow className={styles.svg} aria-hidden="true" />}
{colour === 'blue' && <TokenBlue className={styles.svg} aria-hidden="true" />}
      </span>
         </motion.button>
    </>
  );
}