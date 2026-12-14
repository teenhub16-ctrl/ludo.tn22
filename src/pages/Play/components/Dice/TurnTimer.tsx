import { useTurnTimer } from '../../../../hooks/useTurnTimer';
import { useOnlineTurnTimer } from '../../../../online/useOnlineTurnTimer'; // ONLINE-PATCH
import { useOnline } from '../../../../online/OnlineContext';
import { useBank } from '../../../../online/BankContext';
import type { TPlayerColour } from '../../../../types';
import styles from './TurnTimer.module.css';

type Props = {
  colour: TPlayerColour;
  // clock: المؤقت الصغير فقط، warning: عبارة التحذير فقط
  part: 'clock' | 'warning';
};

// مدة الدور بالثواني (للعرض فقط في شريط التقدم)
const TURN_DURATION = 180;
// إذا كان رصيد اللاعب (المؤقت الكبير) عند بدء دوره أقل من هذا لا يظهر المؤقت الصغير أبداً، ويعوّضه المؤقت الكبير
const BANK_ONLY_BELOW = 180;

export default function TurnTimer({ colour, part }: Props) {
  const localTimer = useTurnTimer(colour); // ONLINE-PATCH
  const onlineTimer = useOnlineTurnTimer(colour);
  const online = useOnline();
  const bank = useBank();
  const { timeLeft, isActive, showWarning } = online.enabled ? onlineTimer : localTimer;
  if (!isActive) return null;

  // الرصيد المخزّن لهذا اللاعب عند بدء دوره (لا يتغير أثناء الدور)
  const stored = typeof bank.bank[colour] === 'number' ? bank.bank[colour] : bank.total;
  const bankOnly = online.enabled && bank.enabled && stored < BANK_ONLY_BELOW;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const display = `${minutes}:${seconds.toString().padStart(2, '0')}`;
  const isUrgent = timeLeft <= 30;
  const isLow = timeLeft <= 60;
  const percent = Math.max(0, Math.min(100, (timeLeft / TURN_DURATION) * 100));

  if (part === 'warning') {
    return showWarning ? <span className={styles.warningText}>إذا انتهى الوقت دون أن تلعب ستُعتبر منسحبًا</span> : null;
  }
  if (bankOnly) return null;
  return (
    <div className={`${styles.timerDisplay} ${isLow ? styles.low : ''} ${isUrgent ? styles.urgent : ''}`}>
      <span className={styles.timerText}>{display}</span>
      <div className={styles.track}>
        <div className={styles.bar} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
