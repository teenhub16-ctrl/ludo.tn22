import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './Dice.module.css';

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

// مستطيل اسم اللاعب: حجمه ثابت دائماً. الخط بأكبر حجم (الحجم المعتاد) للأسماء القصيرة،
// ويصغر تلقائياً كلما زاد طول الاسم حتى يظهر كاملاً داخل المستطيل. لا حد أدنى ولا نقاط.
export default function FitName({ name }: { name: string }) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(1);

  useIsoLayoutEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (!box || !text) return;

    const measure = () => {
      // نقيس الاسم بالحجم الكامل ثم نحسب النسبة التي تجعله يتسع في العرض المتاح
      const prev = box.style.getPropertyValue('--name-scale');
      box.style.setProperty('--name-scale', '1');
      const cs = window.getComputedStyle(box);
      const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const avail = box.clientWidth - pad;
      const natural = text.getBoundingClientRect().width;
      box.style.setProperty('--name-scale', prev || '1');
      if (avail <= 0 || natural <= 0) return;
      const next = Math.min(1, Math.floor((avail / natural) * 100) / 100);
      setScale((old) => (old === next ? old : next));
    };

    measure();
    // نعيد القياس عند تغيّر عرض المستطيل (تدوير الشاشة أو تغيير حجم النافذة) وعند وصول الخطوط
    let cancelled = false;
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
    if (fonts && fonts.ready) {
      void fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(box);
    }
    return () => {
      cancelled = true;
      if (ro) ro.disconnect();
    };
  }, [name]);

  return (
    <span ref={boxRef} className={styles.playerName} style={{ '--name-scale': String(scale) } as React.CSSProperties} title={name}>
      <span ref={textRef} className={styles.playerNameText}>
        {name}
      </span>
    </span>
  );
}
