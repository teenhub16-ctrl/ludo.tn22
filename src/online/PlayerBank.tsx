import { useEffect, useState } from 'react';
import { fmtClock, remainingBank, useBank } from './BankContext';
import styles from './PlayerBank.module.css';

// شارة صغيرة ملتصقة بحافة صندوق النرد تُظهر رصيد وقت اللاعب المتبقي في المباراة (يراها الجميع)
// لاعبا الأعلى (الأحمر والأخضر): على الحافة العليا. لاعبا الأسفل (الأزرق والأصفر): على الحافة السفلى.
export default function PlayerBank({ colour }: { colour: string }) {
  const b = useBank();
  const [, tick] = useState(0);
  const mine = b.enabled && b.playing && b.turn === colour && !b.out[colour];
  useEffect(() => {
    if (!mine) return;
    const id = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => window.clearInterval(id);
  }, [mine]);
  if (!b.enabled || !b.playing || b.out[colour]) return null;
  const left = remainingBank(b, colour, Date.now() / 1000 + b.offset);
  const level = left <= 60 ? styles.danger : left <= 180 ? styles.warn : styles.ok;
  const place = colour === 'red' || colour === 'green' ? styles.top : styles.bottom;
  return (
    <span className={`${styles.bank} ${place} ${level}`} dir="ltr" title="رصيد الوقت">
      <svg viewBox="0 0 24 24" className={styles.icon} aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.4" />
        <path d="M12 7v5l3.5 2" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
      {fmtClock(left)}
    </span>
  );
}
