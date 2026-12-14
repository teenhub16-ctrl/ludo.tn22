import { useEffect, useMemo, useRef, useState } from 'react';
import PlayerInput from './components/PlayerInput/PlayerInput';
import { Link, useNavigate, useSearchParams, type MetaFunction } from 'react-router';
import type { TPlayerInitData } from '../../types';
import { ToastContainer, toast } from 'react-toastify';
import { useCleanup } from '../../hooks/useCleanup';
import { playerCountToWord } from '../../game/players/logic';
import { playerSequences } from '../../game/players/constants';
import HomeIcon from '../../assets/icons/home.svg?react';
import styles from './PlayerSetup.module.css';
import { Tooltip } from 'react-tooltip';
import { validateStoredState } from '../../game/storage/validator';
import { deleteSaveFromStorage, retrieveSaveFromStorage, saveExists } from '../../game/storage/storage';
import GitHubLogo from '../../assets/icons/github-mark-white.svg?react';
import { SAVE_VERSION } from '../../game/storage/constants';
import { logError } from '../../utils/logError';
import {
  API_START_URL,
  DEPOSIT_URL,
  HUB_URL,
  NO_INDEX,
  SITE_NAME,
} from '../../siteConfig';

// ==========================================================================
// أدوات مساعدة
// ==========================================================================

// قراءة وكتابة آمنة لتخزين المتصفح (لا تنهار الصفحة إن كان محجوباً)
function lsSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* لا شيء */
  }
}
function lsRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* لا شيء */
  }
}
// مسح كل بيانات المباراة المرهونة السابقة، حتى لا تُربط نتيجة لعبة بمباراة قديمة
function clearPaidMatchData() {
  lsRemove('ludo_match_id');
  lsRemove('ludo_token');
  lsRemove('ludo_bet');
  lsRemove('ludo_mode');
  lsRemove('my_ludo_color');
}
function setFreeMode(value: boolean) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).__LUDO_FREE_MODE__ = value;
}

const VALID_COLOURS = ['blue', 'red', 'green', 'yellow'];
const SEQUENCES: Record<number, string[]> = {
  2: ['blue', 'green'],
  3: ['blue', 'red', 'green'],
  4: ['blue', 'red', 'green', 'yellow'],
};

type TPaidError = {
  kind: 'login' | 'balance' | 'busy' | 'network' | 'other';
  message: string;
};

const toastIds = {
  allBotPlayer: 'all-bot-player',
  playerNameEmpty: 'player-name-empty',
  corruptedSave: 'corrupted-save',
  incompatibleSave: 'incompatible-save',
} as const satisfies Record<string, string>;

const DEFAULT_PLAYER_DATA: TPlayerInitData[] = [
  { name: 'Player 1', isBot: false },
  { name: 'Player 2', isBot: false },
  { name: 'Player 3', isBot: false },
  { name: 'Player 4', isBot: false },
];

export default function PlayerSetup() {
  const [playerCount, setPlayerCount] = useState(2);
  const [btnsDisabled, setBtnsDisabled] = useState(false);
  const [playersData, setPlayersData] = useState<TPlayerInitData[]>(DEFAULT_PLAYER_DATA);
  const navigate = useNavigate();
  // نحتفظ بدالة التنقل في مرجع حتى لا يُعاد تشغيل التأثير بسببها
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const [searchParams] = useSearchParams();
  
  const autoMode = searchParams.get('mode');
  const autoColor = searchParams.get('color');
  const autoBet = searchParams.get('bet');
  const autoLocal = searchParams.get('local');
  const autoFree = searchParams.get('free');

  const isLocal = !!autoLocal;
  const isFree = autoFree === '1' && !!autoMode && !!autoColor;
  const isPoints = !!autoMode && !!autoColor && !!autoBet && !isFree && !isLocal;

  const cleanup = useCleanup();
  const playerSequence = useMemo(() => playerSequences[playerCountToWord(playerCount)], [playerCount]);

  useEffect(() => {
    cleanup();
  }, [cleanup]);

  // ----- المباراة المرهونة: لا تبدأ أبداً من تلقاء نفسها، بل بعد ضغط اللاعب على زر التأكيد -----
  const paidMode = isPoints ? parseInt(autoMode as string) : 0;
  const paidBet = isPoints ? parseInt(autoBet as string) : 0;
  const paidColour = isPoints ? (autoColor as string) : '';
  const paidValid =
    isPoints &&
    paidMode >= 2 &&
    paidMode <= 4 &&
    Number.isInteger(paidBet) &&
    paidBet > 0 &&
    VALID_COLOURS.includes(paidColour);
  const [paidBusy, setPaidBusy] = useState(false);
  const [paidError, setPaidError] = useState<TPaidError | null>(null);

  // عند فتح أي صفحة إعداد نمسح أي مباراة مرهونة قديمة عالقة في المتصفح
  useEffect(() => {
    lsRemove('ludo_match_id');
    lsRemove('ludo_token');
  }, []);

  // ----- اللعب المحلي والمجاني: يبدآن مباشرة (لا يخصمان نقاطاً) -----
  useEffect(() => {
    if (!isLocal && !isFree) return;

    const playerCountVal = isLocal ? parseInt(autoLocal as string) : parseInt(autoMode as string);
    const color = isLocal ? 'blue' : (autoColor as string);
    if (!(playerCountVal >= 2 && playerCountVal <= 4)) return;

    const seq = SEQUENCES[playerCountVal];
    let myIndex = seq.indexOf(color);
    if (myIndex === -1) myIndex = 0;

    const newPlayers: TPlayerInitData[] = seq.map((_, i) => ({
      name: isLocal ? `Player ${i + 1}` : i === myIndex ? 'أنت' : 'Bot ' + (i + 1),
      isBot: isLocal ? false : i !== myIndex,
    }));

    setPlayerCount(playerCountVal);
    setPlayersData(newPlayers);
    deleteSaveFromStorage();
    clearPaidMatchData(); // مهم: لا يبقى أي رقم مباراة مرهونة قديم

    if (isFree) {
      lsSet('my_ludo_color', color);
      setFreeMode(true);
    } else {
      setFreeMode(false);
    }

    const timer = setTimeout(() => {
      navigateRef.current('/play', { state: { initData: newPlayers } });
    }, 150);
    return () => clearTimeout(timer);
  }, [isLocal, isFree, autoLocal, autoMode, autoColor]);

  // بدء المباراة المرهونة بعد تأكيد اللاعب
  const startPaidMatch = async () => {
    if (paidBusy || !paidValid) return;
    setPaidBusy(true);
    setPaidError(null);

    const seq = SEQUENCES[paidMode];
    let myIndex = seq.indexOf(paidColour);
    if (myIndex === -1) myIndex = 0;
    const newPlayers: TPlayerInitData[] = seq.map((_, i) => ({
      name: i === myIndex ? 'أنت' : 'Bot ' + (i + 1),
      isBot: i !== myIndex,
    }));

    try {
      deleteSaveFromStorage();
      clearPaidMatchData();
      setFreeMode(false);

      const res = await fetch(API_START_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: paidMode, bet: paidBet, color: paidColour }),
        credentials: 'same-origin',
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      if (res.ok && data && data.ok && typeof data.match_id === 'string' && typeof data.token === 'string') {
        lsSet('my_ludo_color', paidColour);
        lsSet('ludo_bet', String(paidBet));
        lsSet('ludo_mode', String(paidMode));
        lsSet('ludo_match_id', data.match_id);
        lsSet('ludo_token', data.token);
        setPlayerCount(paidMode);
        setPlayersData(newPlayers);
        navigate('/play', { state: { initData: newPlayers } });
        return;
      }

      const serverMsg = data && typeof data.error === 'string' ? data.error : '';
      if (res.status === 401) {
        setPaidError({ kind: 'login', message: 'يجب تسجيل الدخول أولاً لبدء مباراة مرهونة.' });
      } else if (serverMsg.includes('رصيدك غير كافي')) {
        setPaidError({ kind: 'balance', message: 'رصيدك غير كافٍ لهذا الرهان.' });
      } else if (res.status === 429) {
        setPaidError({ kind: 'busy', message: 'الخادم مشغول الآن. انتظر لحظات ثم أعد المحاولة.' });
      } else {
        setPaidError({ kind: 'other', message: 'تعذّر بدء المباراة. لم يبدأ اللعب. أعد المحاولة بعد قليل.' });
      }
    } catch (e) {
      logError('PlayerSetup.startPaidMatch')(e);
      setPaidError({
        kind: 'network',
        message: 'تعذّر الاتصال بالخادم. راجع رصيدك أولاً ثم أعد المحاولة.',
      });
    }
    setPaidBusy(false);
  };

  if (isPoints) {
    const botCount = paidMode - 1;
    const winTotal = paidBet + Math.floor(paidBet * botCount * 0.9);
    const box: React.CSSProperties = {
      background: 'linear-gradient(160deg, #0000ff 0%, #ff00ff 100%)',
      border: '5px solid #FFD700',
      borderRadius: '18px',
      padding: '22px 20px',
      width: 'min(92vw, 380px)',
      textAlign: 'center',
      direction: 'rtl',
      color: '#000000',
      boxShadow: '0 0 40px rgba(255, 215, 0, 0.35)',
    };
    const goldBtn: React.CSSProperties = {
      background: '#ffe508', color: '#52260b', border: 0, borderRadius: '14px', padding: '12px 22px',
      fontFamily: 'inherit', fontWeight: 900, fontSize: '1.1rem', cursor: 'pointer', width: '100%',
    };
    const grayBtn: React.CSSProperties = {
      background: '#ed9277', color: '#333', border: 0, borderRadius: '12px', padding: '10px 22px',
      fontFamily: 'inherit', fontWeight: 700, fontSize: '1rem', cursor: 'pointer', width: '100%', marginTop: '10px',
    };
    return (
      <div style={{ position: 'fixed', inset: 0, background: '#0A1929', zIndex: 9999, display: 'flex', justifyContent: 'center', alignItems: 'center', fontFamily: 'Cairo, sans-serif' }}>
        <div style={box}>
          {!paidValid ? (
            <>
              <h2 style={{ margin: '0 0 12px' }}>رابط غير صالح</h2>
              <p style={{ margin: '0 0 16px' }}>تعذّر فهم بيانات المباراة. ارجع إلى الواجهة الرئيسية وابدأ من جديد.</p>
              <button type="button" style={goldBtn} onClick={() => { window.location.href = HUB_URL; }}>
                العودة للواجهة الرئيسية
              </button>
            </>
          ) : (
            <>
              <h2 style={{ margin: '0 0 14px', color: '#166866' }}>تفاصيل المباراة</h2>
              <div style={{ background: '#FFF3E0', borderRadius: '12px', padding: '10px', marginBottom: '14px', lineHeight: 1.9 }}>
                <div>الرهان: <b>{paidBet.toLocaleString()}</b> نقطة</div>
                <div>الخصوم: <b>{botCount}</b> {botCount === 1 ? 'بوت' : 'بوتات'}</div>
                <div>ستحصل عند الفوز على : <b style={{ color: '#1a1a1a' }}>{winTotal.toLocaleString()}</b> نقطة</div>
              </div>
              <p style={{ margin: '0 0 14px', fontSize: '0.95rem' }}>
                سيُخصم الرهان من رصيدك فور الضغط على «ابدأ المباراة».
              </p>
              {paidError && (
                <div style={{ background: '#FDECEA', color: '#8A1F11', borderRadius: '10px', padding: '8px 10px', margin: '0 0 12px', fontWeight: 700 }}>
                  {paidError.message}
                </div>
              )}
              {paidError?.kind === 'balance' ? (
                <button type="button" style={goldBtn} onClick={() => { window.location.href = DEPOSIT_URL; }}>
                  إيداع نقاط
                </button>
              ) : paidError?.kind === 'login' ? null : (
                <button type="button" style={{ ...goldBtn, opacity: paidBusy ? 0.6 : 1 }} disabled={paidBusy} onClick={startPaidMatch}>
                  {paidBusy ? 'جارٍ البدء...' : paidError ? 'إعادة المحاولة' : 'ابدأ المباراة'}
                </button>
              )}
              <button type="button" style={grayBtn} disabled={paidBusy} onClick={() => { window.location.href = HUB_URL; }}>
         إلغاء   
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (isLocal || isFree) {
    return (
      <div style={{ position: 'fixed', inset: 0, background: '#0A1929', zIndex: 9999, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', color: '#FFD700', fontFamily: 'Cairo, sans-serif' }}>
        <div style={{ border: '4px solid #166866', borderTop: '4px solid #FFD700', borderRadius: '50%', width: '50px', height: '50px', animation: 'spin 1s linear infinite', marginBottom: '20px' }}></div>
        <h2 style={{ margin: 0, fontSize: '1.5rem' }}>جاري تجهيز اللعبة...</h2>
        <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  const handlePlayBtnClick = (e: React.MouseEvent<HTMLAnchorElement, MouseEvent>) => {
    try {
      e.preventDefault();
      if (btnsDisabled) return;
      setBtnsDisabled(true);
      if (saveExists()) {
        const res = confirm('Start a new game? Your current save will be lost');
        if (!res) return setBtnsDisabled(false);
      }
      deleteSaveFromStorage();
      const playerInitData = playersData.slice(0, playerCount);
      const areAllPlayersBot = playerInitData.every((d) => d.isBot);
      const isAnyNameEmpty = playerInitData.some((d) => d.name === '' || [...d.name].every((c) => c === ' '));

      if (isAnyNameEmpty) {
        toast('Player name must not be empty', { type: 'error', toastId: toastIds.playerNameEmpty });
      } else if (areAllPlayersBot) {
        toast('There must be at least one human player', { type: 'error', toastId: toastIds.allBotPlayer });
      } else {
        return void navigate('/play', { state: { initData: playerInitData } });
      }
      setBtnsDisabled(false);
    } catch (e) {
      logError('PlayerSetup.handlePlayBtnClick')(e);
      setBtnsDisabled(false);
    }
  };

  const handleLoadLinkClick = (e: React.MouseEvent<HTMLAnchorElement, MouseEvent>) => {
    try {
      e.preventDefault();
      if (btnsDisabled) return;
      setBtnsDisabled(true);
      const { success, data } = validateStoredState(retrieveSaveFromStorage());
      if (!success) {
        toast("Save file does not exist or it's corrupted", { type: 'error', toastId: toastIds.corruptedSave });
      } else if (data.version !== SAVE_VERSION) {
        toast(`Incompatible save: v${data.version} (requires v${SAVE_VERSION})`, { type: 'error', toastId: toastIds.incompatibleSave });
      } else {
        return void navigate('/play');
      }
      setBtnsDisabled(false);
    } catch (e) {
      logError('PlayerSetup.handleLoadLinkClick')(e);
      setBtnsDisabled(false);
    }
  };

  return (
    <div className={styles.playerSetup}>
      <main className={styles.playerSetupDialog} style={{ '--player-count': playerCount } as React.CSSProperties}>
        <div className={styles.playerCountSelector}>
          {[2, 3, 4].map((n) => (
            <button className={styles.playerCount} key={n} onClick={() => setPlayerCount(n)}>
              {n}
            </button>
          ))}
        </div>
        <div className={styles.playerInputs}>
          {playerSequence.map((c, index) => (
            <PlayerInput
              colour={c}
              name={playersData[index].name}
              isBot={playersData[index].isBot}
              onBotStatusChange={(isBot) => setPlayersData(playersData.map((d, i) => (i === index ? { ...d, isBot } : d)))}
              onNameChange={(name) => setPlayersData(playersData.map((d, i) => (i === index ? { ...d, name } : d)))}
              key={index}
            />
          ))}
        </div>
        <Link className={styles.playBtn} to="/play" onClick={handlePlayBtnClick} aria-disabled={btnsDisabled}>
          PLAY
        </Link>
        <Link className={styles.loadGame} to="/play" title="Load last game" onClick={handleLoadLinkClick} aria-disabled={btnsDisabled}>
          or, load last game
        </Link>
        <small className={styles.version}>v{__Ludotn_VERSION__}</small>
      </main>
      <Link to="/" className={styles.goToHome}>
        <HomeIcon />
      </Link>
      <a href="https://github.com/priyanshurav" rel="noopener noreferrer" target="_blank" className={styles.ghFollowBtn} aria-label="Follow @priyanshurav on GitHub">
        <GitHubLogo aria-hidden="true" />
        Follow&nbsp;@priyanshurav
      </a>
      <ToastContainer position="top-center" />
      <Tooltip id="bot-status-tooltip" className="tooltip" openEvents={{ focus: false, mouseover: true }} place="bottom-start" />
    </div>
  );
}

export const meta: MetaFunction = () => [{ title: `${SITE_NAME} - Player Setup` }, NO_INDEX];