import { useCallback, useEffect, useRef, useState } from 'react';
import type { MetaFunction } from 'react-router';
import { HUB_URL, NO_INDEX, SITE_NAME } from '../../siteConfig';
import {
  ALL_COLOURS,
  COLOUR_INFO,
  beep,
  isError,
  isTransient,
  onlineApi,
  unlockAudio,
  type TChatMsg,
  type TInviteInfo,
  type TLobby,
  type TLobbyRoom,
  type TRoomView,
} from '../../online/api';
import tokenBlue from '../../assets/token-blue.svg';
import tokenRed from '../../assets/token-red.svg';
import tokenGreen from '../../assets/token-green.svg';
import tokenYellow from '../../assets/token-yellow.svg';
import { gw } from '../../online/gender';
import { usePolling } from '../../online/usePolling';
import { useRealtime, useSerial } from '../../online/useRealtime';
import Match, { type TLastRoll } from './Match';
import OnlineGame, { type TBus } from './OnlineGame';
import { unlockAllSounds } from '../../utils/sounds';
import styles from './Online.module.css';

const BIRDS: Record<string, string> = {
  blue: tokenBlue,
  red: tokenRed,
  green: tokenGreen,
  yellow: tokenYellow,
};

let soundsUnlockedOnce = false;

// عمولة الموقع (للعرض فقط، والحساب الحقيقي يتم في الخادم)
const COMMISSION_PCT = 10;

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

function winAmount(bet: number, seats: number): number {
  const losers = bet * (seats - 1);
  return bet + (losers - Math.floor((losers * COMMISSION_PCT) / 100));
}

// ==========================================================================
// الغرف الخاصة: رابط دعوة قصير (?g=رمز من 8 خانات)
// ==========================================================================
const INVITE_KEY = 'ld_invite';
const INVITE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const INVITE_RE = /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/;

function clearInvite(): void {
  try {
    window.localStorage.removeItem(INVITE_KEY);
  } catch {
    /* لا شيء */
  }
}

// يقرأ الرمز من الرابط (ويحفظه 24 ساعة ليبقى بعد تسجيل الدخول) ثم يزيله من شريط العنوان
function captureInvite(): string | null {
  try {
    const url = new URL(window.location.href);
    const g = (url.searchParams.get('g') ?? '').trim().toUpperCase();
    if (g !== '') {
      url.searchParams.delete('g');
      window.history.replaceState(window.history.state, '', url.pathname + (url.search ? url.search : '') + url.hash);
      if (INVITE_RE.test(g)) {
        window.localStorage.setItem(INVITE_KEY, JSON.stringify({ c: g, t: Date.now() }));
        return g;
      }
    }
    const raw = window.localStorage.getItem(INVITE_KEY);
    if (!raw) return null;
    const o = JSON.parse(raw) as { c?: string; t?: number };
    if (o && typeof o.c === 'string' && INVITE_RE.test(o.c) && typeof o.t === 'number' && Date.now() - o.t < INVITE_MAX_AGE_MS) {
      return o.c;
    }
    window.localStorage.removeItem(INVITE_KEY);
  } catch {
    /* لا شيء */
  }
  return null;
}

function inviteUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}?g=${code}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* نجرّب الطريقة القديمة */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

// مشاركة الرابط: قائمة المشاركة في الهاتف إن وُجدت، وإلا نسخ الرابط
async function shareRoom(code: string, seats: number, bet: number, notify: TNotify): Promise<void> {
  const url = inviteUrl(code);
  const text = `تعال نلعب لودو معاً على ${SITE_NAME}! غرفة خاصة: ${seats} لاعبين، الرهان ${fmt(bet)} نقطة.`;
  try {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title: SITE_NAME, text, url });
      return;
    }
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') return; // أغلق المستخدم القائمة
  }
  const ok = await copyText(`${text}\n${url}`);
  if (ok) notify('success', 'تم نسخ الرابط', 'الصقه في رسالة لصديقك.', 5000);
  else window.prompt('انسخ هذا الرابط وأرسله لصديقك:', url);
}

async function copyInvite(code: string, notify: TNotify): Promise<void> {
  const url = inviteUrl(code);
  const ok = await copyText(url);
  if (ok) notify('success', 'تم نسخ الرابط', 'الصقه في رسالة لصديقك.', 5000);
  else window.prompt('انسخ هذا الرابط وأرسله لصديقك:', url);
}

function Bird({ colour, size = 42 }: { colour: string; size?: number }) {
  return <img src={BIRDS[colour]} alt="" width={size} height={size} className={styles.bird} />;
}

// صورة اللاعب في غرفة الانتظار؛ إن تعذر تحميلها يظهر الطائر
function Avatar({ url, colour }: { url: string; colour: string }) {
  const [bad, setBad] = useState(false);
  if (bad) return <Bird colour={colour} />;
  return (
    <img
      src={url}
      alt=""
      width={46}
      height={46}
      className={styles.bird}
      style={{ borderRadius: '50%', objectFit: 'cover', border: '2px solid ' + (COLOUR_INFO[colour]?.hex ?? '#fff') }}
      onError={() => setBad(true)}
    />
  );
}

// ==========================================================================
// إشعارات داخل الصفحة (بديل احترافي عن الرسائل المنبثقة)
// ==========================================================================
type TNoticeKind = 'info' | 'warn' | 'success' | 'error';
type TNotice = { id: number; kind: TNoticeKind; title: string; text: string; ms: number };
type TNotify = (kind: TNoticeKind, title: string, text: string, ms?: number) => void;

const NOTICE_ICON: Record<TNoticeKind, string> = { info: '👋', warn: '⚠️', success: '✅', error: '⛔' };

function NoticeItem({ n, onClose }: { n: TNotice; onClose: (id: number) => void }) {
  useEffect(() => {
    const id = setTimeout(() => onClose(n.id), n.ms);
    return () => clearTimeout(id);
  }, [n.id, n.ms, onClose]);
  const cls =
    n.kind === 'warn' ? styles.noticeWarn : n.kind === 'success' ? styles.noticeOk : n.kind === 'error' ? styles.noticeErr : styles.noticeInfo;
  return (
    <div className={cls} role="status" onClick={() => onClose(n.id)}>
      <span className={styles.noticeIcon}>{NOTICE_ICON[n.kind]}</span>
      <span className={styles.noticeBody}>
        <span className={styles.noticeTitle}>{n.title}</span>
        <span className={styles.noticeText}>{n.text}</span>
      </span>
    </div>
  );
}

function NoticeStack({ items, onClose }: { items: TNotice[]; onClose: (id: number) => void }) {
  return (
    <div className={styles.noticeStack}>
      {items.map((n) => (
        <NoticeItem key={n.id} n={n} onClose={onClose} />
      ))}
    </div>
  );
}

// مؤشر اتصال هادئ: لا يظهر إلا بعد فشل متكرر
function ConnNote({ show }: { show: boolean }) {
  if (!show) return null;
  return <div className={styles.conn}>الاتصال بطيء قليلاً، نعيد المحاولة تلقائياً... لا تغلق الصفحة.</div>;
}

// ==========================================================================
// غرفة الانتظار
// ==========================================================================
function WaitingRoom({
  roomId,
  onBack,
  notify,
}: {
  roomId: string;
  onBack: () => void;
  notify: TNotify;
}) {
  const [view, setView] = useState<TRoomView | null>(null);
  const [err, setErr] = useState('');
  const [slow, setSlow] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const seenRef = useRef(0); // أكبر رقم حدث تمت معالجته (يمنع التكرار)
  const gameSeenRef = useRef(0); // أكبر رقم حدث مباراة تمت معالجته
  const prevTurnRef = useRef('');
  const endedRef = useRef(false);
  const busRef = useRef<TBus>({ queue: [], wake: null });
  const [offset, setOffset] = useState(0);
  const clockRef = useRef<{ o: number; rtt: number }[]>([]); // عينات معايرة ساعة الخادم
  const stampRef = useRef(0); // وقت إرسال آخر استطلاع (بالثواني)
  const [chatLog, setChatLog] = useState<TChatMsg[]>([]); // كل رسائل محادثاتي (المرسلة والواردة) حتى نهاية المباراة
  const chatSeenRef = useRef(0);
  const [wsTok, setWsTok] = useState(''); // رمز اللاعب للاشتراك في القناة اللحظية
  const [lastRoll, setLastRoll] = useState<TLastRoll>(null);
  const [acting, setActing] = useState(false);
  const firstRef = useRef(true);
  const tokenRef = useRef('');
  const liteOkRef = useRef(true);
  const failsRef = useRef(0);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  // دمج رسائل المحادثة بحسب رقمها دون تكرار
  const mergeChat = (add: TChatMsg[]) => {
    setChatLog((old) => {
      const seen = new Set(old.map((m) => m.n));
      const extra = add.filter((m) => !seen.has(m.n));
      if (extra.length === 0) return old;
      return old.concat(extra).sort((x, y) => x.n - y.n).slice(-150);
    });
  };

  const apply = (r: TRoomView) => {
    if (r.ptoken) {
      tokenRef.current = r.ptoken;
      setWsTok(r.ptoken);
    }
    if (firstRef.current) {
      // أول قراءة: نضبط المؤشر فقط ولا ننبّه بأحداث قديمة
      firstRef.current = false;
    } else {
      r.wlog.forEach((e) => {
        if (e.n <= seenRef.current) return;
        if (e.c && e.c === r.me) return;
        const colourName = e.c && COLOUR_INFO[e.c] ? COLOUR_INFO[e.c].name : '';
        if (e.t === 'leave') {
          beep('leave');
          notifyRef.current(
            'warn',
            'انسحاب من الغرفة',
            `${e.name ?? 'لاعب'} (اللون ${colourName}) ${gw(e.g, 'غادر', 'غادرت')} الغرفة، وعاد لونه إلى القائمة.`,
            9000
          );
        } else if (e.t === 'join') {
          beep('join');
          notifyRef.current('info', 'انضمام إلى الغرفة', `${e.name ?? 'لاعب'} (اللون ${colourName}) ${gw(e.g, 'دخل', 'دخلت')} الغرفة.`, 6000);
        }
      });
    }
    if (r.wn > seenRef.current) seenRef.current = r.wn;
    if (Array.isArray(r.chat)) {
      // أول قراءة: نضبط المؤشر فقط ولا نعرض رسائل قديمة
      const fresh = r.chat.filter((m) => m.n > chatSeenRef.current);
      if (fresh.length > 0) {
        chatSeenRef.current = Math.max(chatSeenRef.current, ...fresh.map((m) => m.n));
        mergeChat(fresh);
      }
    }
    if (typeof r.now === 'number' && stampRef.current > 0) {
      // نقدّر فرق الساعة من منتصف زمن الرحلة (لا من لحظة الوصول)، ونأخذ متوسط أسرع العينات لأن الخادم يرسل الثواني الصحيحة فقط
      const t1 = Date.now() / 1000;
      const t0 = stampRef.current;
      stampRef.current = 0;
      const arr = clockRef.current;
      arr.push({ o: r.now + 0.5 - (t0 + t1) / 2, rtt: Math.max(0, t1 - t0) });
      if (arr.length > 12) arr.shift();
      const best = Math.min(...arr.map((x) => x.rtt));
      const good = arr.filter((x) => x.rtt <= best * 1.5 + 0.15);
      setOffset(good.reduce((a, x) => a + x.o, 0) / good.length);
    } else if (typeof r.now === 'number' && clockRef.current.length === 0) {
      setOffset(r.now + 0.5 - Date.now() / 1000); // تقدير أولي حتى تصل أول عينة معايرة
    }
    if (r.game) applyGame(r);
    setErr('');
    setView(r);
  };

  const applyGame = (r: TRoomView) => {
    const g = r.game;
    if (!g) return;
    const first = gameSeenRef.current === 0 && prevTurnRef.current === '';
    g.events.forEach((e) => {
      if (e.n <= gameSeenRef.current) return;
      if (!first) busRef.current.queue.push(e);
      if (e.t === 'roll' && e.c && typeof e.d === 'number') setLastRoll({ c: e.c, d: e.d });
      if (first) return;
      if (e.t === 'withdraw' && e.c) {
        // إن أنهى الانسحاب المباراة فلا نكتب «تستمر المباراة»
        const ends = g.events.some((x) => x.t === 'end' && x.n > gameSeenRef.current);
        const goOn = ends ? '' : ' تستمر المباراة.';
        const who = r.players.find((p) => p.colour === e.c);
        const resign = e.why === 'resign';
        const wg = who?.g;
        const nm = who ? who.name : 'لاعب';
        const title = who && who.me ? (resign ? 'تم انسحابك' : 'نفد وقتك') : 'انسحاب لاعب';
        const text =
          who && who.me
            ? resign
              ? gw(wg, 'انسحبتَ من المباراة وحُذفت قطعك.', 'انسحبتِ من المباراة وحُذفت قطعك.')
              : gw(wg, 'نفد وقتك فاعتُبرتَ منسحباً وحُذفت قطعك.', 'نفد وقتك فاعتُبرتِ منسحبة وحُذفت قطعك.')
            : resign
              ? `${gw(wg, 'انسحب', 'انسحبت')} ${nm} من المباراة، وحُذفت ${gw(wg, 'قطعه', 'قطعها')}.${goOn}`
              : `${gw(wg, 'انسحب', 'انسحبت')} ${nm} لنفاد ${gw(wg, 'وقته', 'وقتها')}، وحُذفت ${gw(wg, 'قطعه', 'قطعها')}.${goOn}`;
        notifyRef.current('warn', title, text, 9000);
      }
    });
    if (g.n > gameSeenRef.current) gameSeenRef.current = g.n;
    if (g.status === 'playing' && g.turn === r.me && prevTurnRef.current !== r.me && prevTurnRef.current !== '') {
      beep('turn');
    }
    prevTurnRef.current = g.status === 'playing' ? g.turn : 'end';
    if (g.status === 'finished' && !endedRef.current) {
      endedRef.current = true;
      if (!first && r.result && r.result.i_won) beep('win');
    }
  };

  // انسحاب صريح من مباراة جارية. يرجع نص الخطأ، أو نصاً فارغاً عند النجاح
  const resignReq = async (): Promise<string> => {
    const res = await onlineApi.resign(roomId, gameSeenRef.current, chatSeenRef.current);
    if (isError(res)) return res.code === 'network' ? offlineText() : res.error;
    apply(res);
    return '';
  };

  // رسالة واضحة عند انقطاع الإنترنت، بصيغة تناسب جنس اللاعب
  const offlineText = (): string => {
    const g = view ? view.players.find((p) => p.me)?.g : '';
    return gw(g, 'أنت غير متصل بالإنترنت حالياً. تأكد من اتصالك ثم أعد المحاولة.', 'أنتِ غير متصلة بالإنترنت حالياً. تأكدي من اتصالكِ ثم أعيدي المحاولة.');
  };

  // طلبات لعبتك الأصلية: الرمي والتحريك يمرّان عبر الخادم، ثم تُعرض الأحداث الراجعة بحركات لعبتك
  const rollReq = async (): Promise<boolean> => {
    const res = await onlineApi.roll(roomId, gameSeenRef.current, chatSeenRef.current, tokenRef.current);
    if (isError(res)) {
      if (res.code === 'network') notifyRef.current('warn', 'لا يوجد اتصال', offlineText(), 5000);
      else notifyRef.current('warn', 'لم تتم الحركة', res.error, 4000);
      return false;
    }
    apply(res);
    return true;
  };
  const moveReq = async (id: number): Promise<boolean> => {
    const res = await onlineApi.move(roomId, id, gameSeenRef.current, chatSeenRef.current, tokenRef.current);
    if (isError(res)) {
      if (res.code === 'network') notifyRef.current('warn', 'لا يوجد اتصال', offlineText(), 5000);
      else notifyRef.current('warn', 'لم تتم الحركة', res.error, 4000);
      return false;
    }
    apply(res);
    return true;
  };

  // إرسال رسالة خاصة إلى لاعب واحد. يرجع نص الخطأ، أو نصاً فارغاً عند النجاح
  const sendChat = async (to: string, text: string): Promise<string> => {
    const res = await onlineApi.chat(roomId, to, text);
    if (isError(res)) return res.code === 'network' ? offlineText() : isTransient(res) ? 'تعذر الإرسال، حاول مرة أخرى.' : res.error;
    // نضيف رسالتي فوراً إلى المحادثة (ويمنع الرقم تكرارها حين تصل من الخادم)
    mergeChat([{ n: res.n, f: view ? view.me : '', to, t: Array.from(text.trim()).slice(0, 30).join('') }]);
    return '';
  };

  const act = async (kind: 'roll' | 'move', id: number) => {
    if (acting) return;
    setActing(true);
    const res =
      kind === 'roll'
        ? await onlineApi.roll(roomId, gameSeenRef.current, chatSeenRef.current, tokenRef.current)
        : await onlineApi.move(roomId, id, gameSeenRef.current, chatSeenRef.current, tokenRef.current);
    setActing(false);
    if (isError(res)) {
      if (!isTransient(res)) notifyRef.current('error', 'تعذر تنفيذ الحركة', res.error, 5000);
      return;
    }
    apply(res);
  };

  const poll = useCallback(async (): Promise<boolean> => {
    let r;
    stampRef.current = Date.now() / 1000;
    const needFull = !tokenRef.current || !liteOkRef.current;
    if (needFull) {
      r = await onlineApi.room(roomId, seenRef.current, gameSeenRef.current, chatSeenRef.current);
    } else {
      r = await onlineApi.liteRoom(roomId, tokenRef.current, seenRef.current, gameSeenRef.current, chatSeenRef.current);
      if (isError(r) && !isTransient(r)) {
        // البوابة الخفيفة لا تعمل أو الرمز لم يعد صالحاً: نجرب الطريق الكامل
        liteOkRef.current = false;
        r = await onlineApi.room(roomId, seenRef.current, gameSeenRef.current, chatSeenRef.current);
      }
    }
    if (isError(r)) {
      if (r.code === 'not_found') {
        notifyRef.current('info', 'لم تعد في هذه الغرفة', 'عادت نقاطك إلى رصيدك.', 6000);
        onBackRef.current();
        return true;
      }
      failsRef.current += 1;
      if (failsRef.current >= 3) setSlow(true);
      if (!isTransient(r)) setErr(r.error);
      return false;
    }
    failsRef.current = 0;
    setSlow(false);
    if (r.needs_sync) {
      // هناك مهلة أو تسوية تحتاج معالجة من الخادم الكامل
      const full = await onlineApi.room(roomId, seenRef.current, gameSeenRef.current, chatSeenRef.current);
      if (!isError(full)) {
        apply(full);
        return true;
      }
      return false;
    }
    apply(r);
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // كل استطلاع يمرّ من هنا: متسلسل (لا يتداخل طلبان) سواء جاء من المؤقت أو من إشارة التزامن اللحظي
  const pollNow = useSerial(poll);

  // الاتصال اللحظي: عندما يحدث أي شيء في الغرفة تصل إشارة فنسأل الخادم في اللحظة نفسها
  const live = useRealtime(roomId, wsTok, pollNow);

  // مع الاتصال اللحظي يصبح الاستطلاع مجرد احتياط بطيء. وبدونه نعود للسرعة السابقة:
  // سؤال كل ثانية عندما ينتظر اللاعب خصمه، وأبطأ عندما يكون الدور دوره
  const pollMs = live
    ? 8000
    : view && view.game && view.game.status === 'playing'
      ? view.game.turn === view.me
        ? 4000
        : 1000
      : 3000;
  usePolling(pollNow, pollMs);

  // عند انتهاء مهلة الدور نسأل الخادم فوراً (ثم كل ثانية) بدل انتظار الدورة البطيئة، فتظهر النتيجة دون تأخير
  const deadlineKey = view && view.game && view.game.status === 'playing' ? view.game.deadline : 0;
  useEffect(() => {
    if (!deadlineKey) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const fire = async () => {
      if (stopped) return;
      try {
        await pollNow();
      } catch {
        /* نعيد المحاولة */
      }
      if (!stopped) timer = setTimeout(() => void fire(), 1000);
    };
    const wait = Math.max(0, (deadlineKey - (Date.now() / 1000 + offset)) * 1000) + 250;
    timer = setTimeout(() => void fire(), wait);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadlineKey, pollNow]);

  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    const r = await onlineApi.leave(roomId);
    setLeaving(false);
    if (isError(r)) {
      notify('error', 'تعذر الانسحاب', r.error);
      return;
    }
    notify('success', 'تم الانسحاب', 'عادت نقاطك إلى رصيدك.', 6000);
    onBack();
  };

  if (!view) {
    return (
      <div className={styles.card}>
        {err ? err : 'جارٍ التحميل...'}
        <ConnNote show={slow} />
      </div>
    );
  }

  const { room } = view;
  const started = room.status !== 'waiting';
  if (started && view.game) {
    const simple =
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('simple') === '1';
    if (simple) {
      return (
        <>
          <ConnNote show={slow} />
          <Match
            view={view}
            offset={offset}
            lastRoll={lastRoll}
            busy={acting}
            onRoll={() => void act('roll', 0)}
            onMove={(id) => void act('move', id)}
            onBack={onBack}
          />
        </>
      );
    }
    return (
      <>
        <ConnNote show={slow} />
        <OnlineGame
          view={view}
          offset={offset}
          bus={busRef.current}
          onRoll={rollReq}
          onMove={moveReq}
          chatLog={chatLog}
          onSendChat={sendChat}
          onResign={resignReq}
        />
      </>
    );
  }

  const slots = Array.from({ length: room.seats }, (_, i) => view.players[i] ?? null);

  return (
    <div className={styles.card}>
      <h2 className={styles.h2}>{started ? 'بدأت المباراة' : room.code ? 'غرفة الانتظار الخاصة' : 'غرفة الانتظار'}</h2>
      <p className={styles.sub}>
        {room.seats} لاعبين · الرهان {fmt(room.bet)} نقطة · الفائز يحصل على {fmt(winAmount(room.bet, room.seats))} نقطة
      </p>

      <div className={styles.slots}>
        {slots.map((p, i) => (
          <div key={i} className={p ? styles.slotFull : styles.slotEmpty}>
            {p ? (
              <>
                {p.avatar ? <Avatar url={p.avatar} colour={p.colour} /> : <Bird colour={p.colour} />}
                <span className={styles.slotName}>{p.me ? 'أنت' : p.name}</span>
                <span className={styles.slotColour}>{COLOUR_INFO[p.colour]?.name}</span>
              </>
            ) : (
              <span className={styles.slotName}>في انتظار لاعب...</span>
            )}
          </div>
        ))}
      </div>

      <ConnNote show={slow} />

      {!started && room.code && (
        <div className={styles.shareBox}>
          <div className={styles.shareTitle}>🔒 غرفة خاصة: لا يدخلها إلا من يملك رابطها</div>
          <div className={styles.shareLink} dir="ltr">
            {inviteUrl(room.code)}
          </div>
          <div className={styles.row}>
            <button type="button" className={styles.btnGold} onClick={() => void shareRoom(room.code as string, room.seats, room.bet, notify)}>
              شارك الرابط
            </button>
            <button type="button" className={styles.btnGhost} onClick={() => void copyInvite(room.code as string, notify)}>
              انسخ الرابط
            </button>
          </div>
        </div>
      )}

      {!started && view.free && view.free.length > 0 && (
        <p className={styles.hint}>
          الألوان المتاحة للقادمين: {view.free.map((c) => COLOUR_INFO[c]?.name).join(' · ')}
        </p>
      )}

      {started ? (
        <>
          <p className={styles.warn}>
            اكتملت الغرفة وبدأت المباراة، جارٍ تحميل الشاشة... ومن لا يتحرك في دوره خلال 3 دقائق و10 ثوان يُعتبر منسحباً.
          </p>
          <button type="button" className={styles.btnGhost} onClick={onBack}>
            رجوع
          </button>
        </>
      ) : (
        <>
          <p className={styles.hint}>
            لا يوجد حد زمني للانتظار. يمكنك الانسحاب في أي وقت قبل بدء المباراة وتعود نقاطك فوراً.
          </p>
          {err && <p className={styles.warn}>{err}</p>}
          <div className={styles.row}>
            <button type="button" className={styles.btnDanger} onClick={() => void leave()} disabled={leaving}>
              {leaving ? '...' : 'انسحاب من الغرفة'}
            </button>
            <button type="button" className={styles.btnGhost} onClick={onBack}>
              البقاء والعودة للقائمة
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ==========================================================================
// نافذة دعوة غرفة خاصة: تعرض إعدادات الغرفة ويقرر الصديق القبول أو الرفض
// ==========================================================================
function InviteDialog({
  info,
  busy,
  onAccept,
  onDecline,
}: {
  info: Extract<TInviteInfo, { inside: false }>;
  busy: boolean;
  onAccept: (colour: string) => void;
  onDecline: () => void;
}) {
  const OPP: Record<string, string> = { blue: 'green', green: 'blue', red: 'yellow', yellow: 'red' };
  const onlyOpp = info.seats === 2 && info.taken.length === 1 ? OPP[info.taken[0]] : '';
  const allowed = ALL_COLOURS.filter((c) => !info.taken.includes(c) && (!onlyOpp || c === onlyOpp));
  const [pick, setPick] = useState<string>(allowed.length === 1 ? allowed[0] : '');
  const enough = info.balance >= info.bet;
  return (
    <div className={styles.overlay} dir="rtl" role="dialog" aria-modal="true">
      <div className={styles.dialog}>
        <h2 className={styles.dialogTitle}>🔒 دعوة إلى غرفة خاصة</h2>
        <p className={styles.sub}>
          دعاك <b>{info.owner || 'صديقك'}</b> للعب لودو في غرفة خاصة.
        </p>
        <div className={styles.dialogRows}>
          <div className={styles.dialogRow}><span>عدد اللاعبين</span><b>{info.seats}</b></div>
          <div className={styles.dialogRow}><span>الرهان</span><b>{fmt(info.bet)} نقطة</b></div>
          <div className={styles.dialogRow}><span>الفائز يحصل على</span><b>{fmt(winAmount(info.bet, info.seats))} نقطة</b></div>
          <div className={styles.dialogRow}><span>اللاعبون الآن</span><b>{info.count} / {info.seats}</b></div>
          <div className={styles.dialogRow}><span>رصيدك</span><b>{fmt(info.balance)} نقطة</b></div>
        </div>
        {!enough && <p className={styles.warn}>رصيدك لا يكفي للدخول بهذا الرهان.</p>}
        <p className={styles.hint}>اختر لونك. عند القبول يُخصم الرهان من رصيدك، ويعود إليك فوراً إن انسحبت قبل بدء المباراة.</p>
        <div className={styles.colours}>
          {ALL_COLOURS.map((c) => {
            const ok = allowed.includes(c);
            return (
              <button
                key={c}
                type="button"
                disabled={busy || !ok}
                className={!ok ? styles.colourTaken : pick === c ? styles.colourPicked : styles.colourBtn}
                onClick={() => setPick(c)}
                title={COLOUR_INFO[c].name}
              >
                <Bird colour={c} size={40} />
                <span>{!ok ? 'غير متاح' : COLOUR_INFO[c].name}</span>
              </button>
            );
          })}
        </div>
        <div className={styles.row}>
          <button type="button" className={styles.btnGold} disabled={busy || !pick || !enough} onClick={() => onAccept(pick)}>
            {busy ? '...' : 'قبول والدخول'}
          </button>
          <button type="button" className={styles.btnGhost} disabled={busy} onClick={onDecline}>
            رفض
          </button>
        </div>
      </div>
    </div>
  );
}

// ==========================================================================
// بطاقة غرفة مفتوحة (اختيار اللون من الألوان المتبقية)
// ==========================================================================
// صورة اللاعب المنتظر في الغرفة (أو أول حرف من اسمه إن لم تكن له صورة)
function SeatAvatar({ name, avatar, colour }: { name: string; avatar: string; colour: string }) {
  const [bad, setBad] = useState(false);
  const hex = COLOUR_INFO[colour]?.hex ?? '#fff';
  return avatar && !bad ? (
    <img src={avatar} alt="" className={styles.seatImg} style={{ borderColor: hex }} draggable={false} onError={() => setBad(true)} />
  ) : (
    <span className={styles.seatImg} style={{ borderColor: hex }}>
      {Array.from(name)[0] ?? '?'}
    </span>
  );
}

function RoomCard({
  room,
  seatsLabel,
  disabled,
  onPick,
  onEnter,
  title,
}: {
  room: TLobbyRoom | null; // null = غرفة جديدة / بحث تلقائي
  title?: string; // عنوان بديل (للغرفة الخاصة)
  seatsLabel: string;
  disabled: boolean;
  onPick: (colour: string, roomId: string | null) => void;
  onEnter: (roomId: string) => void;
}) {
  const taken = room ? room.taken : [];
  // مباراة بين لاعبين فقط: بعد أن يختار الأول لوناً لا يبقى إلا اللون المقابل له (أزرق↔أخضر، أحمر↔أصفر)
  const OPP: Record<string, string> = { blue: 'green', green: 'blue', red: 'yellow', yellow: 'red' };
  const onlyOpp = room && room.seats === 2 && taken.length === 1 ? OPP[taken[0]] : '';
  const players = room && room.players ? room.players : [];
  const names = players.map((p) => p.name).filter((n) => n);
  const namesText =
    names.length <= 1 ? names.join('') : names.slice(0, -1).join('، ') + ' و' + names[names.length - 1];
  return (
    <div className={styles.roomCard}>
      <div className={styles.roomHead}>
        {room ? `غرفة ${room.count}/${room.seats} ${seatsLabel}` : title ?? 'غرفة جديدة أو أقرب غرفة متاحة'}
        {room && !room.inside && namesText && (
          <>
            {' · '}
            <b className={styles.roomWaiting}>ينتظرك: {namesText}</b>
          </>
        )}
      </div>
      {room && room.inside ? (
        <button type="button" className={styles.btnGold} onClick={() => onEnter(room.id)}>
          أنت داخل هذه الغرفة، ادخل
        </button>
      ) : (
        <div className={styles.colours}>
          {ALL_COLOURS.filter((c) => !onlyOpp || c === onlyOpp || taken.includes(c)).map((c) => {
            const isTaken = taken.includes(c);
            const who = players.find((p) => p.colour === c);
            if (isTaken && who) {
              return (
                <button key={c} type="button" disabled className={styles.colourSeat} title={who.name}>
                  <SeatAvatar name={who.name} avatar={who.avatar} colour={c} />
                  <span className={styles.seatName}>{who.name}</span>
                  <span className={styles.seatColour}>{COLOUR_INFO[c].name}</span>
                </button>
              );
            }
            return (
              <button
                key={c}
                type="button"
                disabled={disabled || isTaken}
                className={isTaken ? styles.colourTaken : styles.colourBtn}
                onClick={() => onPick(c, room ? room.id : null)}
                title={COLOUR_INFO[c].name}
              >
                <Bird colour={c} size={40} />
                <span>{isTaken ? 'محجوز' : COLOUR_INFO[c].name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ==========================================================================
// الصفحة
// ==========================================================================
export default function Online() {
  const [lobby, setLobby] = useState<TLobby | null>(null);
  const lobbyRef = useRef<TLobby | null>(null);
  const [loadError, setLoadError] = useState('');
  const [slow, setSlow] = useState(false);
  const [seats, setSeats] = useState(2);
  const [bet, setBet] = useState(1000);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notices, setNotices] = useState<TNotice[]>([]);
  const [privOpen, setPrivOpen] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<Extract<TInviteInfo, { inside: false }> | null>(null);
  const [inviteLogin, setInviteLogin] = useState(false);
  const inviteTried = useRef('');
  const [retryTick, setRetryTick] = useState(0);
  const noticeId = useRef(0);
  const failsRef = useRef(0);
  const liteOkRef = useRef(true);
  const tickRef = useRef(0);

  const notify: TNotify = useCallback((kind, title, text, ms = 6000) => {
    noticeId.current += 1;
    const id = noticeId.current;
    setNotices((prev) => prev.slice(-3).concat({ id, kind, title, text, ms }));
  }, []);
  const closeNotice = useCallback((id: number) => {
    setNotices((prev) => prev.filter((n) => n.id !== id));
  }, []);

  // تحديث كامل (الرصيد وغرفي): بعد كل إجراء وكل ~30 ثانية
  const refreshLobby = useCallback(async (): Promise<boolean> => {
    const r = await onlineApi.lobby();
    if (isError(r)) {
      failsRef.current += 1;
      if (failsRef.current >= 3) setSlow(true);
      if (!isTransient(r)) setLoadError(r.error);
      return false;
    }
    failsRef.current = 0;
    setSlow(false);
    setLoadError('');
    lobbyRef.current = r;
    setLobby(r);
    return true;
  }, []);

  // استطلاع الغرف المفتوحة بطلب خفيف، مع تحديث كامل كل ست دورات
  const pollLobby = useCallback(async (): Promise<boolean> => {
    tickRef.current += 1;
    const needFull = !liteOkRef.current || tickRef.current % 6 === 1;
    if (needFull) return refreshLobby();
    const r = await onlineApi.liteLobby();
    if (isError(r)) {
      if (!isTransient(r)) {
        liteOkRef.current = false;
        return refreshLobby();
      }
      failsRef.current += 1;
      if (failsRef.current >= 3) setSlow(true);
      return false;
    }
    failsRef.current = 0;
    setSlow(false);
    // الطلب الخفيف لا يحمل أسماء المنتظرين: نحتفظ بما وصلنا سابقاً، وإن تغيّر لاعبو غرفة نطلب التحديث الكامل فوراً
    const prev = lobbyRef.current;
    if (!prev) return true;
    let needNames = false;
    const mine = prev.waiting.map((w) => w.room_id);
    const old = new Map(prev.rooms.map((x) => [x.id, x]));
    const rooms = r.rooms.map((x) => {
      const o = old.get(x.id);
      const known = o && o.players ? o.players : undefined;
      const same = !!known && known.length === x.count && x.taken.every((c) => known.some((p) => p.colour === c));
      if (!same && x.count > 0) needNames = true;
      return { ...x, players: same ? known : undefined, inside: mine.indexOf(x.id) >= 0 };
    });
    const next = { ...prev, now: r.now, rooms };
    lobbyRef.current = next;
    setLobby(next);
    if (needNames) void refreshLobby();
    return true;
  }, [refreshLobby]);

  // الصالة: عند أي تغيير في الغرف تصل إشارة فورية، والاستطلاع احتياط أبطأ
  const pollLobbyNow = useSerial(pollLobby);
  const lobbyLive = useRealtime(roomId ? null : 'lobby', '', pollLobbyNow);
  usePolling(pollLobbyNow, lobbyLive ? 15000 : 5000, !roomId);

  const backToLobby = useCallback(() => {
    setRoomId(null);
    void refreshLobby();
  }, [refreshLobby]);

  const join = async (colour: string, target: string | null) => {
    if (busy) return;
    setBusy(true);
    const r = await onlineApi.join(seats, bet, colour, target);
    setBusy(false);
    if (isError(r)) {
      notify('error', 'تعذر الدخول', r.error);
      if (r.code === 'already_in_room' && r.room_id) setRoomId(r.room_id);
      void refreshLobby();
      return;
    }
    if (!r.started) notify('success', 'تم الدخول', `خُصم ${fmt(bet)} نقطة من رصيدك وتعود إليك إن انسحبت قبل البدء.`, 7000);
    void refreshLobby();
    setRoomId(r.room_id);
  };

  const leaveFromList = async (id: string) => {
    if (busy) return;
    setBusy(true);
    const r = await onlineApi.leave(id);
    setBusy(false);
    if (isError(r)) {
      notify('error', 'تعذر الانسحاب', r.error);
    } else {
      notify('success', 'تم الانسحاب', 'عادت نقاطك إلى رصيدك.', 6000);
    }
    void refreshLobby();
  };

  // إنشاء غرفة خاصة بالإعدادات المختارة (يدخل صاحبها أول لاعب فيها ويختار لونه)
  const createPrivate = async (colour: string) => {
    if (busy) return;
    setBusy(true);
    const r = await onlineApi.createPrivate(seats, bet, colour);
    setBusy(false);
    if (isError(r)) {
      notify('error', 'تعذر إنشاء الغرفة', r.error);
      if (r.code === 'already_in_room' && r.room_id) setRoomId(r.room_id);
      void refreshLobby();
      return;
    }
    notify('success', 'تم إنشاء الغرفة الخاصة', `خُصم ${fmt(bet)} نقطة من رصيدك. شارك الرابط مع أصدقائك الآن.`, 8000);
    setPrivOpen(false);
    void refreshLobby();
    setRoomId(r.room_id);
  };

  // دعوة واردة: نقرأ الرمز من الرابط (أو من المحفوظ بعد تسجيل الدخول)
  useEffect(() => {
    setInviteCode(captureInvite());
  }, []);

  // نتحقق من الدعوة فور وصول الرمز (لا ننتظر تحميل الصالة). إن كان الطلب مرفوضاً مؤقتاً (ازدحام أو بطء) نعيده تلقائياً.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (!inviteCode || roomId) return;
    if (inviteTried.current === inviteCode) return;
    inviteTried.current = inviteCode;
    const code = inviteCode;
    void (async () => {
      let r = await onlineApi.invite(code);
      for (let k = 0; k < 4 && isError(r) && isTransient(r) && aliveRef.current; k++) {
        await new Promise((res) => setTimeout(res, 1600));
        if (!aliveRef.current) return;
        r = await onlineApi.invite(code);
      }
      if (!aliveRef.current) return;
      if (isError(r)) {
        if (r.error.indexOf('تسجيل الدخول') >= 0) {
          setInviteLogin(true);
          inviteTried.current = '';
          return;
        }
        if (r.code === 'room_unavailable' || r.code === 'room_full' || r.code === 'not_found') {
          notify('error', 'الدعوة غير صالحة', 'هذه الغرفة لم تعد متاحة: امتلأت أو بدأت المباراة أو أُلغيت.', 9000);
          clearInvite();
          setInviteCode(null);
        } else {
          inviteTried.current = '';
          notify('warn', 'تعذر التحقق من الدعوة', 'حدّث الصفحة وحاول مرة أخرى.', 8000);
        }
        return;
      }
      setInviteLogin(false);
      if (r.inside) {
        clearInvite();
        setInviteCode(null);
        setRoomId(r.room_id);
        return;
      }
      setInviteInfo(r);
    })();
  }, [inviteCode, roomId, notify, retryTick]);

  // عند العودة إلى الصفحة من تطبيق آخر (واتساب مثلاً) نعيد المحاولة إن لم تظهر النافذة بعد
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible' && inviteCode && !inviteInfo && !inviteLogin && !roomId) {
        inviteTried.current = '';
        setRetryTick((x) => x + 1);
      }
    };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [inviteCode, inviteInfo, inviteLogin, roomId]);

  const declineInvite = () => {
    clearInvite();
    setInviteCode(null);
    setInviteInfo(null);
  };

  const acceptInvite = async (colour: string) => {
    if (busy || !inviteCode) return;
    setBusy(true);
    const r = await onlineApi.joinByCode(inviteCode, colour);
    setBusy(false);
    if (isError(r)) {
      notify('error', 'تعذر الدخول', r.error);
      if (r.code === 'room_unavailable' || r.code === 'room_full') {
        declineInvite();
      } else if (r.code === 'already_in_room' && r.room_id) {
        declineInvite();
        setRoomId(r.room_id);
      }
      void refreshLobby();
      return;
    }
    clearInvite();
    setInviteCode(null);
    setInviteInfo(null);
    if (!r.started) notify('success', 'تم الدخول', 'خُصم الرهان من رصيدك ويعود إليك إن انسحبت قبل البدء.', 7000);
    void refreshLobby();
    setRoomId(r.room_id);
  };

  const rooms = lobby ? lobby.rooms.filter((r) => r.seats === seats && r.bet === bet) : [];
  const myHere = lobby ? lobby.waiting.find((w) => w.seats === seats && w.bet === bet) : undefined;

  return (
    <div className={styles.page} dir="rtl" onPointerDown={() => {
        unlockAudio();
        if (!soundsUnlockedOnce) {
          soundsUnlockedOnce = true;
          void unlockAllSounds();
        }
      }}>
        <NoticeStack items={notices} onClose={closeNotice} />
        {inviteInfo && !roomId && (
          <InviteDialog info={inviteInfo} busy={busy} onAccept={(c) => void acceptInvite(c)} onDecline={declineInvite} />
        )}
      <div className={styles.wrap}>
        <div className={styles.top}>
          <a className={styles.back} href={HUB_URL}>
            ← رجوع
          </a>
          <div className={styles.balance}>
            رصيدك: <b>{lobby ? fmt(lobby.balance) : '...'}</b> نقطة
          </div>
        </div>
        <h1 className={styles.h1}>{SITE_NAME} · اللعب أونلاين</h1>

        {roomId ? (
          <WaitingRoom roomId={roomId} onBack={backToLobby} notify={notify} />
        ) : (
          <>
            {inviteCode && inviteLogin && (
              <div className={styles.shareBox}>
                <div className={styles.shareTitle}>🔒 دُعيت إلى غرفة لعب خاصة</div>
                <p className={styles.hint}>
                  سجّل الدخول (أو أنشئ حساباً جديداً) ثم افتح رابط الدعوة من جديد، وستظهر لك تفاصيل الغرفة لتقبل أو ترفض.
                </p>
                <div className={styles.row}>
                  <a className={styles.btnGold} href="/login/" style={{ textAlign: 'center', textDecoration: 'none' }}>
                    تسجيل الدخول
                  </a>
                  <a className={styles.btnGhost} href="/registration/" style={{ textAlign: 'center', textDecoration: 'none' }}>
                    إنشاء حساب
                  </a>
                </div>
              </div>
            )}
            {loadError && <div className={styles.warn}>{loadError}</div>}
            <ConnNote show={slow} />

            {lobby && lobby.active && (
              <div className={styles.banner}>
                عندك مباراة جارية الآن.
                <button type="button" className={styles.btnGold} onClick={() => setRoomId(lobby.active)}>
                  ادخل المباراة
                </button>
              </div>
            )}

            {lobby && lobby.waiting.length > 0 && (
              <div className={styles.card}>
                <h2 className={styles.h2}>غرف الانتظار التي أنت فيها</h2>
                {lobby.waiting.map((w) => (
                  <div key={w.room_id} className={styles.mine}>
                    <Bird colour={w.colour} size={34} />
                    <span className={styles.mineText}>
                      {w.code ? '🔒 خاصة · ' : ''}
                      {w.seats} لاعبين · {fmt(w.bet)} نقطة · لونك {COLOUR_INFO[w.colour]?.name}
                    </span>
                    {w.code && (
                      <button type="button" className={styles.btnSmall} onClick={() => void shareRoom(w.code as string, w.seats, w.bet, notify)}>
                        شارك
                      </button>
                    )}
                    <button type="button" className={styles.btnSmall} onClick={() => setRoomId(w.room_id)}>
                      دخول
                    </button>
                    <button
                      type="button"
                      className={styles.btnSmallDanger}
                      disabled={busy}
                      onClick={() => void leaveFromList(w.room_id)}
                    >
                      انسحاب
                    </button>
                  </div>
                ))}
                <p className={styles.hint}>
                  عند بدء أي مباراة تكون طرفاً فيها، تخرج تلقائياً من بقية الغرف وتعود نقاطها إليك.
                </p>
              </div>
            )}

            <div className={styles.card}>
              <h2 className={styles.h2}>عدد اللاعبين</h2>
              <div className={styles.chips}>
                {(lobby ? lobby.seats : [2, 3, 4]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={s === seats ? styles.chipOn : styles.chip}
                    onClick={() => setSeats(s)}
                  >
                    {s} لاعبين
                  </button>
                ))}
              </div>

              <h2 className={styles.h2}>مبلغ الرهان</h2>
              <div className={styles.chips}>
                {(lobby ? lobby.bets : [500, 1000, 2000, 4000, 7000, 10000]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={b === bet ? styles.chipOn : styles.chip}
                    onClick={() => setBet(b)}
                  >
                    {fmt(b)}
                  </button>
                ))}
              </div>

              <div className={styles.win}>
                إذا فزت تحصل على: <b>{fmt(winAmount(bet, seats))}</b> نقطة
              </div>
              <p className={styles.hint}>
                يُخصم الرهان بمجرد دخولك الغرفة، ويعود إليك فوراً إن انسحبت قبل بدء المباراة.
              </p>
            </div>

            <div className={styles.card}>
              <h2 className={styles.h2}>اختر لونك للدخول</h2>
              {myHere ? (
                <div className={styles.mine}>
                  <Bird colour={myHere.colour} size={34} />
                  <span className={styles.mineText}>أنت موجود بالفعل في غرفة بهذه الإعدادات.</span>
                  <button type="button" className={styles.btnSmall} onClick={() => setRoomId(myHere.room_id)}>
                    دخول
                  </button>
                </div>
              ) : (
                <>
                  {rooms.map((r) => (
                    <RoomCard
                      key={r.id}
                      room={r}
                      seatsLabel="لاعبين"
                      disabled={busy}
                      onPick={(c, id) => void join(c, id)}
                      onEnter={(id) => setRoomId(id)}
                    />
                  ))}
                  {rooms.length === 0 && (
                    <RoomCard
                      room={null}
                      title="لا أحد ينتظر الآن، كن أول من يدخل"
                      seatsLabel="لاعبين"
                      disabled={busy}
                      onPick={(c, id) => void join(c, id)}
                      onEnter={(id) => setRoomId(id)}
                    />
                  )}
                </>
              )}
            </div>

            <div className={styles.card}>
              <h2 className={styles.h2}>🔒 غرفة خاصة مع أصدقائك</h2>
              <p className={styles.hint}>
                اختر عدد اللاعبين ومبلغ الرهان من الأعلى، ثم اضغط الزر لإنشاء غرفتك الخاصة بهذه الإعدادات (الحالية: {seats} لاعبين · {fmt(bet)} نقطة). ستحصل على رابط قصير ترسله لأصدقائك، ولا يدخل الغرفة إلا من يملك الرابط ويوافق على شروطها.
              </p>
              {myHere ? (
                <p className={styles.warn}>أنت موجود بالفعل في غرفة بهذه الإعدادات. انسحب منها أولاً أو غيّر العدد أو المبلغ.</p>
              ) : !privOpen ? (
                <button type="button" className={styles.btnGold} onClick={() => setPrivOpen(true)}>
                  أنشئ غرفة خاصة وشارك رابطها مع أصدقائك
                </button>
              ) : (
                <>
                  <RoomCard
                    room={null}
                    title="اختر لونك لإنشاء الغرفة الخاصة (يُخصم الرهان عند الإنشاء)"
                    seatsLabel="لاعبين"
                    disabled={busy}
                    onPick={(c) => void createPrivate(c)}
                    onEnter={(id) => setRoomId(id)}
                  />
                  <button type="button" className={styles.btnGhost} style={{ width: '100%' }} onClick={() => setPrivOpen(false)}>
                    إلغاء
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export const meta: MetaFunction = () => [{ title: `${SITE_NAME} - أونلاين` }, NO_INDEX];
