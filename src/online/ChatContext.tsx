import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COLOUR_INFO, type TChatMsg } from './api';
import { gw } from './gender';
import styles from './Chat.module.css';

// ==========================================================================
// الدردشة الخاصة داخل المباراة: كل محادثة بين لاعبين اثنين فقط، ولا يراها غيرهما
// الخادم هو الذي يقرر من يرى الرسالة، والواجهة هنا للإرسال والعرض فقط
// تبقى المحادثة ظاهرة عند فتحها إلى أن تنتهي المباراة
// ==========================================================================
export type TChatPlayer = { colour: string; name: string; avatar: string; me: boolean; active: boolean; gender: string };

export type TChatCtx = {
  enabled: boolean;
  players: TChatPlayer[];
  me: string;
  canChat: boolean;
  unread: Record<string, number>; // عدد الرسائل غير المقروءة من كل لاعب
  totalUnread: number;
  openChat: (target: string | null) => void;
};

const OFF: TChatCtx = { enabled: false, players: [], me: '', canChat: false, unread: {}, totalUnread: 0, openChat: () => undefined };
const Ctx = createContext<TChatCtx>(OFF);
export function useChat(): TChatCtx {
  return useContext(Ctx);
}

export const CHAT_MAX_CHARS = 30;
const EMOJIS = ['😀', '😂', '😍', '👏', '👍', '😢', '😡', '🔥', '🙏', '😎'];

function cap(text: string): string {
  const a = Array.from(text);
  return a.length > CHAT_MAX_CHARS ? a.slice(0, CHAT_MAX_CHARS).join('') : text;
}

function Face({ p, size }: { p: TChatPlayer | undefined; size: number }) {
  const [bad, setBad] = useState(false);
  const hex = (p && COLOUR_INFO[p.colour]?.hex) || '#fff';
  const box = { width: size, height: size, borderColor: hex };
  if (p && p.avatar && !bad) {
    return <img src={p.avatar} alt="" className={styles.face} style={box} onError={() => setBad(true)} />;
  }
  return (
    <span className={styles.faceLetter} style={box}>
      {p ? Array.from(p.name)[0] ?? '?' : '?'}
    </span>
  );
}

export function ChatProvider({
  players,
  me,
  canChat,
  log,
  send,
  children,
}: {
  players: TChatPlayer[];
  me: string;
  canChat: boolean;
  log: TChatMsg[]; // كل رسائلي ورسائل الآخرين إليّ
  send: (to: string, text: string) => Promise<string>;
  children: ReactNode;
}) {
  const [dlg, setDlg] = useState<{ open: boolean; target: string | null }>({ open: false, target: null });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // آخر رسالة قرأتها من كل لاعب. ما كان موجوداً حين دخلت الشاشة يُعتبر مقروءاً.
  const [readUpTo, setReadUpTo] = useState<Record<string, number>>(() => {
    const o: Record<string, number> = {};
    for (const m of log) if (m.to === me && m.n > (o[m.f] ?? 0)) o[m.f] = m.n;
    return o;
  });
  const listRef = useRef<HTMLDivElement | null>(null);

  const myG = players.find((p) => p.me)?.gender;
  const myActive = players.some((p) => p.me && p.active);
  const others = useMemo(() => players.filter((p) => !p.me), [players]);
  const othersActive = useMemo(() => others.filter((p) => p.active), [others]);

  const unread = useMemo(() => {
    const o: Record<string, number> = {};
    for (const m of log) {
      if (m.to !== me) continue;
      if (dlg.open && dlg.target === m.f) continue; // المحادثة مفتوحة الآن فهي مقروءة
      if (m.n > (readUpTo[m.f] ?? 0)) o[m.f] = (o[m.f] ?? 0) + 1;
    }
    return o;
  }, [log, me, readUpTo, dlg]);
  const totalUnread = useMemo(() => Object.values(unread).reduce((a, b) => a + b, 0), [unread]);

  // عند فتح محادثة أو وصول رسالة فيها: نعلّمها مقروءة وننزل لآخرها
  useEffect(() => {
    if (!dlg.open || !dlg.target) return;
    const t = dlg.target;
    let top = 0;
    for (const m of log) if (m.to === me && m.f === t && m.n > top) top = m.n;
    setReadUpTo((old) => (top > (old[t] ?? 0) ? { ...old, [t]: top } : old));
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [dlg, log, me]);

  const openChat = useCallback(
    (target: string | null) => {
      if (!myActive) return;
      setErr('');
      setText('');
      const pick = target ?? (othersActive.length === 1 ? othersActive[0].colour : null);
      setDlg({ open: true, target: pick });
    },
    [myActive, othersActive]
  );
  const close = () => setDlg({ open: false, target: null });

  // إن انتهت المباراة أو انسحب اللاعب نغلق النافذة
  useEffect(() => {
    if (dlg.open && (!canChat || !myActive)) setDlg({ open: false, target: null });
  }, [canChat, myActive, dlg.open]);

  const ctx: TChatCtx = useMemo(
    () => ({ enabled: true, players, me, canChat, unread, totalUnread, openChat }),
    [players, me, canChat, unread, totalUnread, openChat]
  );

  const target = dlg.target ? players.find((p) => p.colour === dlg.target) : undefined;
  const thread = useMemo(
    () => (dlg.target ? log.filter((m) => (m.f === me && m.to === dlg.target) || (m.f === dlg.target && m.to === me)) : []),
    [log, me, dlg.target]
  );

  const doSend = async () => {
    const t = text.trim();
    if (!target || !target.active || t === '' || busy) return;
    // نغلق النافذة فوراً ونُرسل في الخلفية؛ وإن فشل الإرسال نعيد فتحها مع الرسالة وسبب الخطأ
    const to = target.colour;
    setBusy(true);
    setErr('');
    setText('');
    setDlg({ open: false, target: null });
    const e = await send(to, t);
    setBusy(false);
    if (e) {
      setText(t);
      setErr(e);
      setDlg({ open: true, target: to });
    }
  };

  return (
    <Ctx.Provider value={ctx}>
      {children}

      {dlg.open && (
        <div className={styles.backdrop} onClick={close}>
          <div className={styles.dialog} dir="rtl" onClick={(e) => e.stopPropagation()}>
            {!target ? (
              <>
                <h3 className={styles.title}>{gw(myG, 'أرسل', 'أرسلي')} رسالة إلى</h3>
                <div className={styles.choices}>
                  {others.map((p) => (
                    <button
                      key={p.colour}
                      type="button"
                      className={styles.choice}
                      style={{ borderColor: COLOUR_INFO[p.colour]?.hex }}
                      disabled={!p.active && !log.some((m) => m.f === p.colour || m.to === p.colour)}
                      onClick={() => setDlg({ open: true, target: p.colour })}
                    >
                      <Face p={p} size={34} />
                      <span className={styles.choiceName}>{p.name}</span>
                      {(unread[p.colour] ?? 0) > 0 && <span className={styles.redDot}>{unread[p.colour]}</span>}
                    </button>
                  ))}
                </div>
                <button type="button" className={styles.cancel} onClick={close}>
                  إغلاق
                </button>
              </>
            ) : (
              <>
                <div className={styles.head}>
                  <Face p={target} size={36} />
                  <h3 className={styles.title}>
                    محادثة خاصة مع <b style={{ color: COLOUR_INFO[target.colour]?.hex }}>{target.name}</b>
                  </h3>
                </div>
                <div className={styles.thread} ref={listRef}>
                  {thread.length === 0 && <p className={styles.empty}>لا توجد رسائل بعد.</p>}
                  {thread.map((m) => (
                    <div key={m.n} className={m.f === me ? styles.mine : styles.theirs}>
                      {m.t}
                    </div>
                  ))}
                </div>
                {target.active ? (
                  <>
                    <textarea
                      className={styles.input}
                      value={text}
                      rows={2}
                      autoFocus
                      maxLength={CHAT_MAX_CHARS * 2}
                      placeholder={gw(myG, 'اكتب رسالتك هنا...', 'اكتبي رسالتك هنا...')}
                      onChange={(e) => setText(cap(e.target.value))}
                    />
                    <div className={styles.count}>
                      {Array.from(text).length} / {CHAT_MAX_CHARS}
                    </div>
                    <div className={styles.emojis}>
                      {EMOJIS.map((em) => (
                        <button key={em} type="button" className={styles.emoji} onClick={() => setText((t) => cap(t + em))}>
                          {em}
                        </button>
                      ))}
                    </div>
                    <p className={styles.note}>
                      {othersActive.length > 1
                        ? `ستظهر هذه الرسائل لـ ${target.name} ${gw(target.gender, 'وحده', 'وحدها')}، ولن يتمكن بقية اللاعبين من رؤيتها ولا من معرفة أنك ${gw(target.gender, 'راسلته', 'راسلتها')}.`
                        : `ستظهر هذه الرسائل لـ ${target.name} ${gw(target.gender, 'وحده', 'وحدها')}.`}
                    </p>
                  </>
                ) : (
                  <p className={styles.note}>{gw(target.gender, 'هذا اللاعب خرج من المباراة ولا يمكنه', 'هذه اللاعبة خرجت من المباراة ولا يمكنها')} استقبال رسائل جديدة.</p>
                )}
                {err && <p className={styles.err}>{err}</p>}
                <div className={styles.actions}>
                  {target.active && (
                    <button type="button" className={styles.send} disabled={busy || text.trim() === ''} onClick={() => void doSend()}>
                      {busy ? '...' : 'إرسال'}
                    </button>
                  )}
                  {othersActive.length > 1 && (
                    <button type="button" className={styles.cancel} onClick={() => setDlg({ open: true, target: null })}>
                      تغيير المستلم
                    </button>
                  )}
                  <button type="button" className={styles.cancel} onClick={close}>
                    إغلاق
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}
