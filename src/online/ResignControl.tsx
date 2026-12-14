import { useState } from 'react';
import { gw } from './gender';
import styles from './Resign.module.css';

// زر انسحاب صريح بتأكيد: يخسر اللاعب رهانه ويخرج من المباراة فوراً وتستمر لبقية اللاعبين
export default function ResignControl({
  bet,
  gender,
  visible,
  onResign,
}: {
  bet: number;
  gender: string;
  visible: boolean;
  onResign: () => Promise<string>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!visible) return null;

  const go = async () => {
    if (busy) return;
    setBusy(true);
    setErr('');
    const e = await onResign();
    setBusy(false);
    if (e) setErr(e);
    else setOpen(false);
  };

  return (
    <>
      <button type="button" className={styles.btn} onClick={() => { setErr(''); setOpen(true); }}>
        انسحاب
      </button>
      {open && (
        <div className={styles.backdrop} onClick={() => !busy && setOpen(false)}>
          <div className={styles.dialog} dir="rtl" onClick={(e) => e.stopPropagation()}>
            <h3 className={styles.title}>{gw(gender, 'هل تريد الانسحاب من المباراة؟', 'هل تريدين الانسحاب من المباراة؟')}</h3>
            <p className={styles.text}>
              {gw(gender, 'ستخسر', 'ستخسرين')} رهانك ({bet.toLocaleString('en-US')} نقطة)، وتخرج من المباراة فوراً دون رجوع، وتستمر المباراة لبقية اللاعبين.
            </p>
            {err && <p className={styles.err}>{err}</p>}
            <div className={styles.actions}>
              <button type="button" className={styles.danger} disabled={busy} onClick={() => void go()}>
                {busy ? '...' : 'نعم، أنسحب'}
              </button>
              <button type="button" className={styles.cancel} disabled={busy} onClick={() => setOpen(false)}>
                {gw(gender, 'تراجع، أكمل اللعب', 'تراجعي، أكملي اللعب')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
