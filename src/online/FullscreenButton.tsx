import { useEffect, useState } from 'react';

type FsDoc = Document & { webkitFullscreenElement?: Element | null };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };

// زر صغير لملء الشاشة (يظهر فقط في المتصفحات التي تدعمه، كأندرويد؛ لا يظهر في الآيفون ولا في التطبيق)
export default function FullscreenButton() {
  const [on, setOn] = useState(false);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    const d = document as FsDoc;
    const el = document.documentElement as FsEl;
    const standalone = window.matchMedia && window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
    setSupported(!standalone && !!(document.fullscreenEnabled || el.webkitRequestFullscreen));
    const sync = () => setOn(!!(d.fullscreenElement || d.webkitFullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    sync();
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);

  if (!supported) return null;

  const toggle = () => {
    try {
      const el = document.documentElement as FsEl;
      if (document.fullscreenElement || (document as FsDoc).webkitFullscreenElement) {
        void document.exitFullscreen?.();
      } else if (el.requestFullscreen) {
        void el.requestFullscreen().catch(() => undefined);
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } catch {
      /* لا شيء: الزر اختياري */
    }
  };

  return (
    <button
      type="button"
      aria-label="ملء الشاشة"
      title="ملء الشاشة"
      onClick={toggle}
      style={{
        position: 'absolute',
        top: 0,
        right: 'calc(var(--board-tile-size) * 0.6 + 3cm)',
        height: 'calc(var(--board-tile-size) * 0.85)',
        aspectRatio: '1 / 1',
        padding: 0,
        border: 'none',
        background: 'rgba(0,0,0,0.45)',
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        zIndex: 5,
      }}
    >
      <svg viewBox="0 0 24 24" width="70%" height="70%" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {on ? (
          <path d="M9 3v4a2 2 0 0 1-2 2H3M15 3v4a2 2 0 0 0 2 2h4M9 21v-4a2 2 0 0 0-2-2H3M15 21v-4a2 2 0 0 1 2-2h4" />
        ) : (
          <path d="M3 9V5a2 2 0 0 1 2-2h4M21 9V5a2 2 0 0 0-2-2h-4M3 15v4a2 2 0 0 0 2 2h4M21 15v4a2 2 0 0 1-2 2h-4" />
        )}
      </svg>
    </button>
  );
}
