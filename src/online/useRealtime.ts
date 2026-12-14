import { useCallback, useEffect, useRef, useState } from 'react';

// ==========================================================================
// الاتصال الدائم بخدمة التزامن اللحظي
//  - عند وصول إشارة «حدث تغيير» نستدعي onPing فوراً (فيسأل الجهاز الخادم في اللحظة نفسها)
//  - الإشارة لا تحمل أي بيانات؛ الحالة الحقيقية تأتي دائماً من الخادم عبر الاستطلاع الموجود
//  - إن انقطع الاتصال أو لم تعمل الخدمة تستمر اللعبة بالاستطلاع العادي، ويُعاد الاتصال تلقائياً
// ==========================================================================

type TRealtimeOpts = {
  url: string;
  channel: string; // 'lobby' أو معرّف الغرفة
  token: string; // رمز اللاعب (لا يلزم للصالة)
  onPing: () => void;
  onState: (connected: boolean) => void;
  watchdogMs?: number; // إن لم تصل أي رسالة (ولا نبض) خلال هذه المدة نعتبر الاتصال ميتاً
};

export function connectRealtime(o: TRealtimeOpts): () => void {
  let stopped = false;
  let ws: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let fails = 0;
  let last = Date.now();
  const watchdogMs = o.watchdogMs ?? 70000;

  function schedule() {
    if (stopped || retry) return;
    fails = Math.min(fails + 1, 6);
    const delay = Math.min(1000 * Math.pow(2, fails - 1), 30000) + Math.random() * 500;
    retry = setTimeout(() => {
      retry = null;
      open();
    }, delay);
  }

  function open() {
    if (stopped) return;
    let sock: WebSocket;
    try {
      sock = new WebSocket(o.url);
    } catch {
      schedule();
      return;
    }
    ws = sock;
    last = Date.now();
    sock.onopen = () => {
      try {
        sock.send(
          JSON.stringify(o.channel === 'lobby' ? { t: 'sub', ch: 'lobby' } : { t: 'sub', ch: o.channel, tok: o.token })
        );
      } catch {
        /* لا شيء */
      }
    };
    sock.onmessage = (e: MessageEvent) => {
      if (stopped || ws !== sock) return;
      last = Date.now();
      const d = String(e.data);
      if (d === '{"t":"ok"}') {
        // اشتراك ناجح: نسأل الخادم فوراً لنلحق بأي شيء فاتنا أثناء الانقطاع
        fails = 0;
        o.onState(true);
        o.onPing();
      } else if (d === '{"t":"u"}') {
        o.onPing();
      }
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      o.onState(false);
      schedule();
    };
    sock.onerror = () => {
      /* onclose يتولى إعادة المحاولة */
    };
  }

  // كشف الانقطاع الصامت (مثل تبديل الشبكة على الهاتف)
  const dog = setInterval(() => {
    if (ws && Date.now() - last > watchdogMs) {
      const dead = ws;
      ws = null;
      o.onState(false);
      try {
        dead.close();
      } catch {
        /* لا شيء */
      }
      schedule();
    }
  }, Math.max(250, Math.min(15000, Math.floor(watchdogMs / 4))));

  // عند عودة الصفحة للظهور أو عودة الإنترنت: نتصل فوراً بدل انتظار المهلة
  const wake = () => {
    if (stopped || ws) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (retry) {
      clearTimeout(retry);
      retry = null;
    }
    fails = 0;
    open();
  };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', wake);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', wake);

  open();

  return () => {
    stopped = true;
    clearInterval(dog);
    if (retry) clearTimeout(retry);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', wake);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('online', wake);
    const s = ws;
    ws = null;
    if (s) {
      s.onclose = null;
      s.onmessage = null;
      try {
        s.close();
      } catch {
        /* لا شيء */
      }
    }
  };
}

// يرجع true عندما يكون الاتصال اللحظي يعمل (فنُبطئ الاستطلاع الاحتياطي)
export function useRealtime(channel: string | null, token: string, onPing: () => void, enabled = true): boolean {
  const [connected, setConnected] = useState(false);
  const pingRef = useRef(onPing);
  pingRef.current = onPing;

  useEffect(() => {
    if (!enabled || !channel || (channel !== 'lobby' && !token) || typeof WebSocket === 'undefined') {
      setConnected(false);
      return;
    }
    const url = (window.location.protocol === 'https:' ? 'wss://' : 'ws://') + window.location.host + '/ludo-ws';
    const stop = connectRealtime({
      url,
      channel,
      token,
      onPing: () => pingRef.current(),
      onState: setConnected,
    });
    return () => {
      stop();
      setConnected(false);
    };
  }, [channel, token, enabled]);

  return connected;
}

// يجعل الاستدعاءات متسلسلة: لا يبدأ طلب جديد قبل انتهاء السابق، وإن وصلت إشارة أثناء طلب جارٍ
// نعيد الطلب مرة واحدة بعده. هذا يمنع أن تصل ردود قديمة بعد الجديدة فتُرجع الشاشة إلى الوراء.
export function useSerial(task: () => Promise<boolean>): () => Promise<boolean> {
  const taskRef = useRef(task);
  taskRef.current = task;
  const st = useRef({ running: false, again: false });
  return useCallback(async () => {
    const s = st.current;
    if (s.running) {
      s.again = true;
      return true;
    }
    s.running = true;
    let ok = true;
    try {
      do {
        s.again = false;
        ok = await taskRef.current();
      } while (s.again);
    } finally {
      s.running = false;
    }
    return ok;
  }, []);
}
