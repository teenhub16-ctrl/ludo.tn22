import { useEffect, useRef } from 'react';

// ==========================================================================
// استطلاع آمن على الاستضافة الضعيفة:
//  - لا يبدأ طلب جديد قبل انتهاء السابق (فلا تتراكم الطلبات ولا تتكرر الأحداث)
//  - عند الفشل يزيد الفاصل تدريجياً بدل إغراق الخادم
//  - عند إخفاء الصفحة (تبويب آخر أو قفل الشاشة) يبطئ كثيراً، وعند عودتها يتحدث فوراً
// ==========================================================================
export function usePolling(task: () => Promise<boolean>, baseMs: number, enabled = true): void {
  const taskRef = useRef(task);
  taskRef.current = task;

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let fails = 0;

    const schedule = () => {
      if (stopped) return;
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const base = hidden ? Math.max(baseMs * 4, 12000) : baseMs;
      const delay = Math.min(base * Math.pow(2, fails), 30000) + Math.random() * 400;
      timer = setTimeout(() => void run(), delay);
    };

    const run = async () => {
      if (stopped) return;
      let ok = false;
      try {
        ok = await taskRef.current();
      } catch {
        ok = false;
      }
      fails = ok ? 0 : Math.min(fails + 1, 3);
      schedule();
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible' || stopped) return;
      if (timer) clearTimeout(timer);
      void run();
    };

    document.addEventListener('visibilitychange', onVisible);
    void run();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [baseMs, enabled]);
}
