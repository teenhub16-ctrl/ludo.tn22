import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import type { AppDispatch, RootState } from '../../state/store';
import Board from '../Play/components/Board/Board';
import GameFinishedScreen from '../Play/components/GameFinishedScreen/GameFinishedScreen';
import FullscreenButton from '../../online/FullscreenButton';
import styles from '../Play/components/Game/Game.module.css';
import bg from '../../assets/bg.jpg';
import { HUB_URL } from '../../siteConfig';
import type { TChatMsg, TGameEvent, TRoomView } from '../../online/api';
import { ChatProvider } from '../../online/ChatContext';
import { BankProvider, type TBankCtx } from '../../online/BankContext';
import ResignControl from '../../online/ResignControl';
import { OnlineProvider, type TOnlineCtx } from '../../online/OnlineContext';
import { setOnlineMode } from '../../online/onlineMode';
import { buildOnlinePlayers, localPosition } from '../../online/buildPlayers';
import { useCleanup } from '../../hooks/useCleanup';
import { useMoveAndCaptureToken } from '../../hooks/useMoveAndCaptureToken';
import { useUnlockAndAlignTokens } from '../../hooks/useUnlockAndAlignTokens';
import { useCoordsToPosition } from '../../hooks/useCoordsToPosition';
import {
  activateTokens,
  changeTurn,
  deactivateAllTokens,
  finishOnlineGame,
  getToken,
  hydrateOnlinePlayers,
  removeOnlinePlayerTokens,
  setIsAnyTokenMoving,
} from '../../state/slices/playersSlice';
import {
  removeDice,
  setDiceFace,
  setIsPlaceholderShowing,
  setOnlineDice,
} from '../../state/slices/diceSlice';
import { setGameStartTime } from '../../state/slices/sessionSlice';
import { tokenMotionRegistry } from '../../game/movement/tokenMotionRegistry';
import { getGloballyUniqueTokenId } from '../../game/tokens/logic';
import { transitionStates } from '../../game/tokens/constants';
import { playSound } from '../../utils/sounds';
import { sleep } from '../../utils/sleep';
import type { TPlayerColour } from '../../types';

// أحداث المباراة الجديدة القادمة من الخادم تنتظر هنا ليعرضها الجهاز واحداً بعد الآخر
export type TBus = { queue: TGameEvent[]; wake: (() => void) | null };

const DICE_DELAY_MS = 1400; // مدة دوران النرد كما في لعبتك
// عند المتفرج: الإشارة تصله بعد لحظة من ضغط الرامي، فنقصّر الدوران قليلاً ليظهر الرقم عند الاثنين في الوقت نفسه تقريباً
const DICE_OBSERVER_MS = 1000;

type Props = {
  view: TRoomView;
  offset: number;
  bus: TBus;
  onRoll: () => Promise<boolean>;
  onMove: (id: number) => Promise<boolean>;
  chatLog: TChatMsg[];
  onSendChat: (to: string, text: string) => Promise<string>;
  onResign: () => Promise<string>;
};


// شريط تشخيص يظهر فقط عند فتح الرابط بالعلامة debug=1: يُظهر أين القطع وما حجمها
function DebugBox() {
  const store = useStore<RootState>();
  const [txt, setTxt] = useState('');
  useEffect(() => {
    const id = window.setInterval(() => {
      try {
        const s = store.getState();
        const b = s.board;
        const lines: string[] = [
          `board side=${Math.round(b.boardSideLength)} tile=${b.boardTileSize.toFixed(1)} tokW=${b.tokenWidth.toFixed(1)} tokH=${b.tokenHeight.toFixed(1)}`,
          `players=${s.players.players.map((p) => p.colour + ':' + p.tokens.length).join(' ')} win=${window.innerWidth}x${window.innerHeight}`,
        ];
        for (const p of s.players.players) {
          const t = p.tokens[0];
          if (!t) continue;
          const el = document.getElementById(getGloballyUniqueTokenId(p.colour, t.id));
          if (!el) {
            lines.push(`${p.colour}0: لا عنصر`);
            continue;
          }
          const r = el.getBoundingClientRect();
          const cs = window.getComputedStyle(el);
          const svg = el.querySelector('svg');
          const sr = svg ? svg.getBoundingClientRect() : null;
          lines.push(
            `${p.colour}0 rect=${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}x${Math.round(r.height)} op=${cs.opacity} vis=${cs.visibility} disp=${cs.display} svg=${svg ? Math.round(sr!.width) + 'x' + Math.round(sr!.height) : 'لا'} tf=${cs.transform.slice(0, 40)}`
          );
        }
        setTxt(lines.join('\n'));
      } catch (e) {
        setTxt(String(e));
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [store]);
  return (
    <pre
      style={{
        position: 'fixed',
        left: 0,
        bottom: 0,
        zIndex: 9999,
        margin: 0,
        padding: 4,
        fontSize: 9,
        lineHeight: 1.2,
        color: '#0f0',
        background: 'rgba(0,0,0,0.8)',
        maxWidth: '100vw',
        whiteSpace: 'pre-wrap',
        direction: 'ltr',
        pointerEvents: 'none',
      }}
    >
      {txt}
    </pre>
  );
}

export default function OnlineGame({ view, offset, bus, onRoll, onMove, chatLog, onSendChat, onResign }: Props) {
  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<RootState>();
  const cleanup = useCleanup();
  const moveAndCapture = useMoveAndCaptureToken();
  const unlockAndAlign = useUnlockAndAlignTokens();
  const getPosition = useCoordsToPosition();
  const boardTileSize = useSelector((s: RootState) => s.board.boardTileSize);
  const isGameEnded = useSelector((s: RootState) => s.players.isGameEnded);
  const playerFinishOrder = useSelector((s: RootState) => s.players.playerFinishOrder);

  const game = view.game;
  const me = view.me;
  const viewRef = useRef(view);
  viewRef.current = view;
  const runningRef = useRef(false);
  const readyRef = useRef(false);
  const rollStartRef = useRef<{ colour: string; t: number } | null>(null);
  const lockRef = useRef(false);
  const onRollRef = useRef(onRoll);
  onRollRef.current = onRoll;
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  // تفعيل وضع الأونلاين ومسح حالة اللعبة عند الخروج
  useEffect(() => {
    setOnlineMode(true);
    return () => {
      setOnlineMode(false);
      cleanup();
    };
  }, [cleanup]);

  // وضع اللعبة المحلية يطابق ما عند الخادم تماماً
  const syncFromServer = useCallback(() => {
    const v = viewRef.current;
    const g = v.game;
    if (!g) return;
    const faces: Partial<Record<TPlayerColour, number>> = {};
    if (g.dice !== null) faces[g.turn as TPlayerColour] = g.dice;
    dispatch(
      setOnlineDice({ colours: g.seq.filter((c) => !g.out[c]) as TPlayerColour[], faces })
    );
    dispatch(
      hydrateOnlinePlayers({
        players: buildOnlinePlayers(g, v.players),
        sequence: g.seq as TPlayerColour[],
        turn: g.turn as TPlayerColour,
      })
    );
  }, [dispatch]);

  // تطابق الحالة المحلية مع الخادم، ثم ضبط الدور وتفعيل القطع التي يمكنني تحريكها
  const reconcile = useCallback(() => {
    const v = viewRef.current;
    const g = v.game;
    if (!g || !readyRef.current) return;
    const players = store.getState().players.players;
    let same = true;
    for (const c of g.seq) {
      const p = players.find((x) => x.colour === c);
      if (g.out[c]) {
        if (p && p.tokens.length !== 0) same = false;
        continue;
      }
      if (!p || p.tokens.length !== 4) {
        same = false;
        break;
      }
      const server = g.tokens[c] ?? [];
      for (let i = 0; i < 4; i++) {
        const t = p.tokens.find((x) => x.id === i);
        if (!t || localPosition(t) !== server[i]) same = false;
      }
    }
    if (!same) syncFromServer();

    if (store.getState().players.currentPlayerColour !== g.turn) {
      dispatch(changeTurn(g.turn as TPlayerColour));
    }
    dispatch(deactivateAllTokens(me as TPlayerColour));
    if (g.status === 'finished') {
      const w = v.players.find((x) => x.colour === g.winner);
      if (g.winner) dispatch(finishOnlineGame({ name: w ? w.name : String(g.winner), colour: g.winner as TPlayerColour }));
    } else if (g.turn === me && g.dice !== null && !g.out[me]) {
      dispatch(activateTokens({ all: g.dice === 6, colour: me as TPlayerColour, diceNumber: g.dice }));
    }
  }, [dispatch, me, store, syncFromServer]);

  // دوران النرد ثم إظهار الرقم (يبدأ فور ضغطي أنا، أو فور وصول رمية الخصم)
  const showRoll = useCallback(
    async (colour: string, face: number) => {
      const c = colour as TPlayerColour;
      if (!store.getState().dice.dice.some((d) => d.colour === c)) return;
      let t0: number;
      if (rollStartRef.current && rollStartRef.current.colour === colour) {
        t0 = rollStartRef.current.t;
      } else {
        playSound('diceRoll');
        dispatch(setIsPlaceholderShowing({ colour: c, isPlaceholderShowing: true }));
        t0 = Date.now();
      }
      const mine = !!rollStartRef.current && rollStartRef.current.colour === colour;
      const wait = (mine ? DICE_DELAY_MS : DICE_OBSERVER_MS) - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
      dispatch(setDiceFace({ colour: c, value: face }));
      dispatch(setIsPlaceholderShowing({ colour: c, isPlaceholderShowing: false }));
      rollStartRef.current = null;
    },
    [dispatch, store]
  );

  const animateUnlock = useCallback(
    async (colour: string, id: number) => {
      const c = colour as TPlayerColour;
      playSound('tokenExit');
      dispatch(setIsAnyTokenMoving(true));
      unlockAndAlign({ colour: c, id });
      const t = getToken(store.getState().players, c, id);
      const { x, y } = getPosition(t.coordinates, t.tokenAlignmentData);
      const entry = tokenMotionRegistry.get(getGloballyUniqueTokenId(c, id));
      if (entry) {
        entry.setExternallyAnimating(true);
        await entry.animateTo(x, y, {
          duration: transitionStates.forward.durationMs / 1000,
          ease: transitionStates.forward.timingFn,
        });
        entry.setExternallyAnimating(false);
      }
      dispatch(setIsAnyTokenMoving(false));
    },
    [dispatch, getPosition, store, unlockAndAlign]
  );

  // عرض حدث واحد بنفس حركات لعبتك وأصواتها
  const playEvent = useCallback(
    async (e: TGameEvent): Promise<boolean> => {
      const players = store.getState().players.players;
      if (e.t === 'roll' && e.c && typeof e.d === 'number') {
        await showRoll(e.c, e.d);
      } else if (e.t === 'pass') {
        await sleep(700);
      } else if (e.t === 'unlock' && e.c && typeof e.i === 'number') {
        const p = players.find((x) => x.colour === e.c);
        const t = p ? p.tokens.find((x) => x.id === e.i) : undefined;
        if (!t || !t.isLocked) return false;
        await animateUnlock(e.c, e.i);
      } else if (e.t === 'move' && e.c && typeof e.i === 'number' && typeof e.d === 'number') {
        const p = players.find((x) => x.colour === e.c);
        const t = p ? p.tokens.find((x) => x.id === e.i) : undefined;
        if (!t || localPosition(t) !== e.from) return false;
        const res = await moveAndCapture(t, e.d);
        if (!res) return false;
      } else if (e.t === 'withdraw' && e.c) {
        dispatch(removeOnlinePlayerTokens(e.c as TPlayerColour));
        dispatch(removeDice(e.c as TPlayerColour));
      }
      return true;
    },
    [animateUnlock, dispatch, moveAndCapture, showRoll, store]
  );

  const drain = useCallback(async () => {
    if (runningRef.current || !readyRef.current) return;
    runningRef.current = true;
    try {
      while (bus.queue.length > 0) {
        const e = bus.queue.shift() as TGameEvent;
        let ok = true;
        try {
          ok = await playEvent(e);
        } catch {
          ok = false;
        }
        if (!ok) {
          // الجهاز اختلف عن الخادم: نتجاهل ما تبقى ونعتمد حالة الخادم
          bus.queue.length = 0;
          dispatch(setIsAnyTokenMoving(false));
          syncFromServer();
        }
      }
    } finally {
      runningRef.current = false;
    }
    if (!rollStartRef.current) reconcile();
  }, [bus, dispatch, playEvent, reconcile, syncFromServer]);

  useEffect(() => {
    bus.wake = () => void drain();
    return () => {
      bus.wake = null;
    };
  }, [bus, drain]);

  // أول مرة: نبني اللعبة من حالة الخادم دون أي حركة
  useEffect(() => {
    // ننتظر حتى تقيس الرقعة حجمها، وإلا حُسبت مواضع القطع بقياس صفر فلا تظهر
    if (readyRef.current || !game || boardTileSize <= 0) return;
    syncFromServer();
    dispatch(setGameStartTime(Date.now()));
    readyRef.current = true;
    playSound('gameStart');
    reconcile();
  }, [dispatch, game, boardTileSize, reconcile, syncFromServer]);

  // كل رد جديد من الخادم: نعرض ما وصل ثم نطابق الحالة
  useEffect(() => {
    if (!readyRef.current) return;
    if (bus.queue.length > 0) void drain();
    else if (!runningRef.current && !rollStartRef.current) reconcile();
  }, [view, bus, drain, reconcile]);

  const ctx: TOnlineCtx = useMemo(() => {
    const res = view.result;
    return {
      enabled: true,
      me,
      deadline: game ? game.deadline : 0,
      offset,
      iWon: !!(res && res.i_won),
      payout: res ? res.payout : 0,
      onRoll: () => {
        if (lockRef.current || rollStartRef.current) return;
        lockRef.current = true;
        playSound('diceRoll');
        dispatch(setIsPlaceholderShowing({ colour: me as TPlayerColour, isPlaceholderShowing: true }));
        rollStartRef.current = { colour: me, t: Date.now() };
        void onRollRef.current().then((ok) => {
          lockRef.current = false;
          if (!ok) {
            // فشل الطلب: نُلغي دوران النرد ليعيد اللاعب المحاولة
            rollStartRef.current = null;
            dispatch(setIsPlaceholderShowing({ colour: me as TPlayerColour, isPlaceholderShowing: false }));
          }
        });
      },
      onMove: (id: number) => {
        if (lockRef.current) return;
        lockRef.current = true;
        dispatch(deactivateAllTokens(me as TPlayerColour));
        void onMoveRef.current(id).then((ok) => {
          lockRef.current = false;
          if (!ok) reconcile();
        });
      },
    };
  }, [dispatch, game, me, offset, reconcile, view.result]);

  const chatPlayers = useMemo(
    () =>
      view.players.map((p) => ({
        colour: p.colour,
        name: p.me ? 'أنت' : p.name,
        avatar: p.avatar ?? '',
        me: p.me,
        active: !(game && game.out[p.colour]),
        gender: p.g ?? '',
      })),
    [view.players, game]
  );

  const bankCtx: TBankCtx = useMemo(
    () => ({
      enabled: !!game,
      bank: (game && game.bank) || {},
      acted: (game && game.acted) || 0,
      free: (game && game.free) || 10,
      turn: game ? game.turn : '',
      playing: !!game && game.status === 'playing',
      out: (game && game.out) || {},
      offset,
      total: 600,
    }),
    [game, offset]
  );
  const myGender = view.players.find((p) => p.me)?.g ?? '';
  const iAmIn = !!game && game.status === 'playing' && !game.out[me];

  return (
    <OnlineProvider value={ctx}>
      <BankProvider value={bankCtx}>
      <ChatProvider
        players={chatPlayers}
        me={me}
        canChat={!!game && game.status === 'playing'}
        log={chatLog}
        send={onSendChat}
      >
      <div
        className={styles.game}
        style={
          {
            direction: 'ltr', // لعبتك الأصلية تُرسم من اليسار؛ صفحة الموقع من اليمين فكانت القطع والنرد تنزاح إلى اليمين
            position: 'fixed',
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            // تملأ المساحة المرئية فقط (بدون الجزء الذي يغطيه شريط المتصفح)
            width: 'auto',
            height: 'auto',
            zIndex: 40,
            '--board-tile-size': `${boardTileSize}px`,
            backgroundImage: `url(${bg})`,
            // الصورة تغطي الشاشة كلها دائماً بلا تكرار وبلا تشويه، مهما كان حجم الهاتف أو كان المتصفح أو التطبيق
            backgroundSize: 'cover',
            backgroundRepeat: 'no-repeat',
            backgroundPosition: 'center center',
          } as React.CSSProperties
        }
      >
        <Board />
        <button
          type="button"
          aria-label="Exit button"
          className={styles.exitBtn}
          onClick={() => {
            window.location.href = HUB_URL;
          }}
        >
          &times;
        </button>
        <FullscreenButton />
        <ResignControl bet={view.room.bet} gender={myGender} visible={iAmIn && !isGameEnded} onResign={onResign} />
        {isGameEnded && <GameFinishedScreen playerFinishOrder={playerFinishOrder} />}
        {/debug=1/.test(window.location.search) && <DebugBox />}
      </div>
      </ChatProvider>
      </BankProvider>
    </OnlineProvider>
  );
}
