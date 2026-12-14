import { useEffect, useState } from 'react';
import { gw } from '../../online/gender';
import { COLOUR_INFO, type TRoomView } from '../../online/api';
import { movableTokens, placeTokens } from '../../online/boardData';
import boardUrl from '../../assets/board.svg';
import tokenBlue from '../../assets/token-blue.svg';
import tokenRed from '../../assets/token-red.svg';
import tokenGreen from '../../assets/token-green.svg';
import tokenYellow from '../../assets/token-yellow.svg';
import dice1 from '../../assets/dice/1.svg';
import dice2 from '../../assets/dice/2.svg';
import dice3 from '../../assets/dice/3.svg';
import dice4 from '../../assets/dice/4.svg';
import dice5 from '../../assets/dice/5.svg';
import dice6 from '../../assets/dice/6.svg';
import styles from './Match.module.css';

const BIRDS: Record<string, string> = { blue: tokenBlue, red: tokenRed, green: tokenGreen, yellow: tokenYellow };
const DICE = [dice1, dice1, dice2, dice3, dice4, dice5, dice6];


function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

function mmss(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ':' + (r < 10 ? '0' : '') + r;
}

export type TLastRoll = { c: string; d: number } | null;

type Props = {
  view: TRoomView;
  offset: number; // فرق التوقيت بين الخادم وجهازك بالثواني
  lastRoll: TLastRoll;
  busy: boolean;
  onRoll: () => void;
  onMove: (id: number) => void;
  onBack: () => void;
};

export default function Match({ view, offset, lastRoll, busy, onRoll, onMove, onBack }: Props) {
  const game = view.game;
  const [left, setLeft] = useState(0);
  const deadline = game ? game.deadline : 0;

  useEffect(() => {
    const tick = () => setLeft(deadline - (Date.now() / 1000 + offset));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [deadline, offset]);

  if (!game) return <div className={styles.box}>جارٍ تحميل المباراة...</div>;

  const me = view.me;
  const nameOf = (c: string) => {
    const p = view.players.find((x) => x.colour === c);
    return p ? (p.me ? 'أنت' : p.name) : COLOUR_INFO[c]?.name ?? c;
  };
  const playing = game.status === 'playing';
  const myTurn = playing && game.turn === me && !game.out[me];
  const canRoll = myTurn && game.dice === null;
  const movable = myTurn && game.dice !== null ? movableTokens(game.tokens[me] ?? [], game.dice) : [];
  const placed = placeTokens(game.tokens);
  const shownDice = game.dice !== null && game.turn === lastRoll?.c ? game.dice : lastRoll ? lastRoll.d : 0;
  const iForfeited = !!game.out[me];
  const myG = view.players.find((x) => x.me)?.g;

  let status: string;
  if (!playing) status = 'انتهت المباراة';
  else if (iForfeited) status = gw(myG, 'انسحبتَ من المباراة', 'انسحبتِ من المباراة');
  else if (myTurn && canRoll) status = 'دورك: ارمِ النرد';
  else if (myTurn) status = 'دورك: اختر القطعة التي تحركها';
  else status = 'دور ' + nameOf(game.turn);

  const res = view.result;

  return (
    <div className={styles.wrap}>
      <div className={styles.players}>
        {game.seq.map((c) => (
          <div
            key={c}
            className={
              game.out[c] ? styles.pOut : playing && game.turn === c ? styles.pActive : styles.p
            }
            style={{ borderColor: COLOUR_INFO[c]?.hex }}
          >
            <img src={BIRDS[c]} alt="" width={26} height={26} className={styles.pBird} />
            <span className={styles.pName}>{nameOf(c)}</span>
            {game.out[c] && <span className={styles.pTag}>منسحب</span>}
          </div>
        ))}
      </div>

      <div className={styles.board}>
        <img src={boardUrl} alt="" className={styles.boardImg} draggable={false} />
        {placed.map((t) => {
          const isMine = t.colour === me;
          const can = isMine && movable.indexOf(t.id) >= 0 && !busy;
          return (
            <button
              key={t.key}
              type="button"
              className={can ? styles.tokenMovable : styles.token}
              style={{
                left: t.left + '%',
                top: t.top + '%',
                transform: 'translate(-50%, -50%) scale(' + t.scale + ')',
              }}
              disabled={!can}
              onClick={() => onMove(t.id)}
              aria-label={COLOUR_INFO[t.colour]?.name}
            >
              <img src={BIRDS[t.colour]} alt="" className={styles.tokenImg} draggable={false} />
            </button>
          );
        })}
      </div>

      <div className={styles.panel}>
        <div className={myTurn ? styles.statusMine : styles.status}>{status}</div>
        <div className={styles.row}>
          <div className={styles.diceBox}>
            {shownDice > 0 ? (
              <img src={DICE[shownDice]} alt={String(shownDice)} className={styles.dice} />
            ) : (
              <span className={styles.diceEmpty}>؟</span>
            )}
            {lastRoll && <span className={styles.diceWho}>{nameOf(lastRoll.c)}</span>}
          </div>
          <div className={styles.timerBox}>
            <span className={styles.timerLabel}>الوقت المتبقي للدور</span>
            <span className={playing && left < 30 ? styles.timerLow : styles.timer}>
              {playing ? mmss(left) : '--'}
            </span>
          </div>
        </div>
        {canRoll && (
          <button type="button" className={styles.btnRoll} disabled={busy} onClick={onRoll}>
            {busy ? '...' : 'ارمِ النرد'}
          </button>
        )}
        {playing && !iForfeited && (
          <p className={styles.note}>
            من لا يتحرك في دوره خلال 3 دقائق و10 ثوان يُعتبر منسحباً وتُحذف قطعه.
          </p>
        )}
        {playing && left <= 0 && <p className={styles.note}>انتهى وقت الدور، جارٍ التحقق من الخادم...</p>}
      </div>

      {!playing && (
        <div className={styles.overlay}>
          <div className={styles.result}>
            {res && res.i_won ? (
              <>
                <h2 className={styles.win}>🎉 {`مبروك، ${gw(myG, 'فزتَ', 'فزتِ')} بالمباراة!`}</h2>
                <p className={styles.resText}>
                  أُضيف <b>{fmt(res.payout)}</b> نقطة إلى رصيدك.
                </p>
              </>
            ) : (
              <>
                <h2 className={styles.lose}>انتهت المباراة</h2>
                <p className={styles.resText}>
                  {gw(view.players.find((x) => x.colour === game.winner)?.g, 'الفائز', 'الفائزة')}: <b>{game.winner ? nameOf(game.winner) : '-'}</b>.{' '}
                  {iForfeited ? (game.out[me] === 'timeout' ? gw(myG, 'انتهى وقت دورك فاعتُبرتَ منسحباً.', 'انتهى وقت دورك فاعتُبرتِ منسحبة.') : gw(myG, 'انسحبتَ من المباراة.', 'انسحبتِ من المباراة.')) : 'حظاً أوفر في المرة القادمة.'}
                </p>
              </>
            )}
            {res && !res.settled && <p className={styles.resSmall}>جارٍ تسوية النقاط، لحظات...</p>}
            <button type="button" className={styles.btnBack} onClick={onBack}>
              العودة إلى القائمة
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
