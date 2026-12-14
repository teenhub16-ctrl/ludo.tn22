import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import type { RootState } from '../../../../state/store';
import type { TPlayerNameAndColour } from '../../../../types';
import Confetti from 'react-confetti';
import { AnimatePresence, motion } from 'framer-motion';
import styles from './GameFinishedScreen.module.css';
import { useWindowDimensions } from '../../../../hooks/useWindowDimensions';
import { playSound } from '../../../../utils/sounds';
import { useOnline } from '../../../../online/OnlineContext'; // ONLINE-PATCH
import { useChat } from '../../../../online/ChatContext'; // ONLINE-PATCH
import { gw } from '../../../../online/gender'; // ONLINE-PATCH

/* ==========================================================================
   جدول التعديل: ألوان وأحجام وخطوط نافذتَي الفوز والخسارة
   --------------------------------------------------------------------------
   غيّري ما بين علامتَي الاقتباس فقط، ولا تغيّري الكلمة التي قبل النقطتين.
   - الألوان تُكتب هكذا: '#ff0000' (أحمر) أو '#ffffff' (أبيض) أو '#000000' (أسود)
   - الأحجام تُكتب هكذا: '1.4rem' أو '20px' (كلما زاد الرقم كبر الخط)
   - إن كتبتِ '' (فارغاً) في خانة الحجم يبقى الحجم الأصلي للموقع
   ========================================================================== */
const THEME = {
  // ----- النافذة نفسها (الفوز والخسارة معاً) -----
  backdropColor: '#0a1929',                    // لون الخلفية المظلمة التي تغطي الصفحة خلف النافذة
  windowBgTop: '#0000ff',                      // لون خلفية النافذة من الأعلى
  windowBgBottom: '#ff0000',                   // لون خلفية النافذة من الأسفل (يتدرج مع لون الأعلى)
  windowBorderColor: '#Fce10f',                // لون إطار النافذة
  windowBorderWidth: '6px',                    // سمك إطار النافذة
  windowGlowColor: 'rgba(255, 215, 0, 0.4)',   // لون التوهج حول النافذة
  fontFamily: 'Amiri, serif',                  // نوع الخط في النافذتين

  // ----- نافذة الفوز -----
  winTextColor: '#ffffff',                     // لون جملة "مبروك، فزت بالمباراة"
  winTextSize: '',                             // حجم جملة "مبروك، فزت بالمباراة" (فارغ = الحجم الأصلي)
  winTextGlow: 'rgba(255, 215, 0, 0.6)',       // لون التوهج حول جملة الفوز
  amountTextColor: '#9c1a15',                  // لون خط جملة "ربحت ... نقطة"
  amountBgColor: '#ffffff',                    // لون الخلفية خلف جملة "ربحت ... نقطة"
  amountTextSize: '1.6rem',                    // حجم خط جملة "ربحت ... نقطة"
  amountPadding: '6px 15px',                   // المسافة داخل مربع المبلغ (أعلى/أسفل ثم يمين/يسار)
  amountRadius: '14px',                        // استدارة زوايا مربع المبلغ

  // ----- نافذة الخسارة -----
  loseTextColor: '#ffffff',                    // لون جملة "للأسف، خسرت المباراة"
  loseTextSize: '',                            // حجم جملة "للأسف، خسرت المباراة" (فارغ = الحجم الأصلي)
  winnerNameColor: '#1bc727',                  // لون سطر "الفائز: ..." (اسم الفائز)
  winnerNameSize: '1.6rem',                    // حجم سطر "الفائز: ..."

  // ----- زر "العب مرة أخرى" (في النافذتين) -----
  buttonBgColor: '#0000ff',                    // لون خلفية الزر
  buttonTextColor: '#FFFFFF',                  // لون كلمات الزر
  buttonBorderColor: '#FFD700',                // لون إطار الزر
  buttonShadowColor: '#0000A0',                // لون الظل أسفل الزر
  buttonTextSize: '1.2rem',                    // حجم كلمات الزر
};
/* ===================== نهاية جدول التعديل ===================== */

type Props = {
  playerFinishOrder: TPlayerNameAndColour[];
};

// عدد المحاولات بعد الأولى عند انقطاع الاتصال، والانتظار قبل كل واحدة (بالمللي ثانية)
const RETRY_DELAYS = [1500, 3500, 7000];

// قراءة وحذف آمنان: لا تنهار الصفحة إن كان تخزين المتصفح محجوباً
function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}
function storageRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch (e) {
    /* لا شيء */
  }
}
function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export default function GameFinishedScreen({ playerFinishOrder }: Props) {
  const { width, height } = useWindowDimensions();
  const online = useOnline(); // ONLINE-PATCH
  const winner = playerFinishOrder[0];
  const chatInfo = useChat(); // ONLINE-PATCH: أجناس اللاعبين لصياغة الرسائل
  const myGender = chatInfo.players.find((p) => p.me)?.gender;
  const winnerGender = chatInfo.players.find((p) => p.colour === winner?.colour)?.gender;

  // لعب الأصدقاء على جهاز واحد: لا بوتات ولا مباراة أونلاين، والجميع ينظر إلى الشاشة نفسها،
  // فلا معنى لعبارتي «فزت» و«خسرت»، ونكتفي بإعلان انتهاء المباراة واسم الفائز
  const players = useSelector((s: RootState) => s.players.players);
  const isLocalFriends = !online.enabled && players.length > 0 && players.every((p) => !p.isBot);

  const myColor = storageGet('my_ludo_color');
  const isUserWinner = isLocalFriends ? false : online.enabled ? winner?.colour === online.me : myColor ? winner?.colour === myColor : false; // ONLINE-PATCH

  const [wonAmount, setWonAmount] = useState(0);

  // نغمة نهاية المباراة (للفائز والخاسر معاً، كما كانت)
  useEffect(() => {
    try {
      playSound('victory');
    } catch (e) {
      console.log('Sound error:', e);
    }
  }, []);

  // حساب مبلغ الربح للعرض: رهانك كاملاً + 90% من رهان كل بوت (الطريقة نفسها المعتمدة في الخادم)
  useEffect(() => {
    if (!isUserWinner) return;
    if (online.enabled) { // ONLINE-PATCH: المبلغ يأتي من الخادم
      setWonAmount(online.payout);
      return;
    }
    const betStr = storageGet('ludo_bet');
    const modeStr = storageGet('ludo_mode');
    if (betStr && modeStr) {
      const bet = parseInt(betStr);
      const mode = parseInt(modeStr);
      const botCount = mode - 1;
      const winnings = Math.floor(bet * botCount * 0.9);
      const totalReturn = bet + winnings;
      setWonAmount(totalReturn);
    }
  }, [isUserWinner, online.enabled, online.payout]); // ONLINE-PATCH

  // إرسال النتيجة للخادم: يعيد المحاولة بصمت إن انقطع الاتصال،
  // ولا يمسح بيانات المباراة من المتصفح إلا بعد أن يردّ الخادم فعلاً
  useEffect(() => {
    if (online.enabled || isLocalFriends) return; // ONLINE-PATCH: لا نتيجة تُرسل للخادم في الأونلاين ولا في لعب الأصدقاء
    const matchId = storageGet('ludo_match_id');
    const token = storageGet('ludo_token');
    if (!matchId || !token || !winner) return;

    let cancelled = false;
    const endMatch = async () => {
      for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
        if (cancelled) return;
        try {
          const res = await fetch('/ludo-api/?action=end', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              match_id: matchId,
              token: token,
              status: isUserWinner ? 'win' : 'lose'
            }),
            credentials: 'same-origin'
          });
          // ازدحام أو عطل مؤقت في الخادم: نعيد المحاولة
          if ((res.status === 429 || res.status >= 500) && attempt < RETRY_DELAYS.length) {
            await wait(RETRY_DELAYS[attempt]);
            continue;
          }
          // جواب نهائي (نجاح أو رفض): ننتهي ونمسح بيانات المباراة
          if (res.status !== 429 && res.status < 500) {
            storageRemove('ludo_match_id');
            storageRemove('ludo_token');
          }
          return;
        } catch (e) {
          // انقطاع الإنترنت: نعيد المحاولة، وعند فشلها كلها نترك بيانات المباراة كما هي
          if (attempt < RETRY_DELAYS.length) {
            await wait(RETRY_DELAYS[attempt]);
            continue;
          }
          console.error('Error ending match', e);
        }
      }
    };

    endMatch();
    return () => {
      cancelled = true;
    };
    // يُنفَّذ مرة واحدة عند ظهور الشاشة
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AnimatePresence>
      <motion.div className={styles.gameFinishedScreen}>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.8 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className={styles.gameFinishedBackdrop}
          style={{ backgroundColor: THEME.backdropColor }}
        />
        {(isUserWinner || isLocalFriends) && <Confetti width={width} height={height} style={{ zIndex: 20 }} />}

        <motion.div
          className={styles.gameFinishedDialog}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ scale: 0.9, opacity: 0 }}
          transition={{ duration: 0.2 }}
          style={{
            background: `linear-gradient(160deg, ${THEME.windowBgTop} 0%, ${THEME.windowBgBottom} 100%)`,
            border: `${THEME.windowBorderWidth} solid ${THEME.windowBorderColor}`,
            boxShadow: `0 0 40px ${THEME.windowGlowColor}`,
            fontFamily: THEME.fontFamily,
            direction: 'rtl'
          }}
        >
          {isLocalFriends ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
              <span
                className={styles.gameFinishedText}
                style={{
                  color: THEME.winTextColor,
                  fontSize: THEME.winTextSize || undefined,
                  fontWeight: 900,
                  textShadow: `0 0 10px ${THEME.winTextGlow}`
                }}
              >
                🏁 لقد انتهت المباراة
              </span>
              {winner && (
                <span
                  style={{
                    fontSize: THEME.winnerNameSize,
                    color: THEME.winnerNameColor,
                    fontWeight: 900
                  }}
                >
                  {`الفائز هو: ${winner.name}`}
                </span>
              )}
            </div>
          ) : isUserWinner ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
              <span
                className={styles.gameFinishedText}
                style={{
                  color: THEME.winTextColor,
                  fontSize: THEME.winTextSize || undefined,
                  fontWeight: 900,
                  textShadow: `0 0 10px ${THEME.winTextGlow}`
                }}
              >
              {`مبروك، ${gw(myGender, 'فزتَ', 'فزتِ')} بالمباراة`}
              </span>
              {wonAmount > 0 && (
                <span style={{
                  fontSize: THEME.amountTextSize,
                  color: THEME.amountTextColor,
                  fontWeight: 900,
                  background: THEME.amountBgColor,
                  padding: THEME.amountPadding,
                  borderRadius: THEME.amountRadius
                }}>
                  💰 ربحت {wonAmount.toLocaleString()} نقطة
                </span>
              )}
            </div>
          ) : (
            <span
              className={styles.gameFinishedText}
              style={{
                color: THEME.loseTextColor,
                fontSize: THEME.loseTextSize || undefined,
                fontWeight: 900
              }}
            >
              {`😔 للأسف، ${gw(myGender, 'خسرتَ', 'خسرتِ')} المباراة`}
            </span>
          )}

          <section className={styles.gameResult} style={{ marginTop: '20px', textAlign: 'center' }}>
            {!isUserWinner && !isLocalFriends && winner && (
               <div style={{
                 fontSize: THEME.winnerNameSize,
                 color: THEME.winnerNameColor,
                 marginBottom: '15px'
               }}>
                 {`${gw(winnerGender, 'الفائز', 'الفائزة')}: ${winner.name}`}
               </div>
            )}
          </section>

          <a
            className={styles.playAgainBtn}
            href={online.enabled ? '/ludo/online/' : '/ludo-hub/'} // ONLINE-PATCH
            style={{
              background: THEME.buttonBgColor,
              color: THEME.buttonTextColor,
              border: `2px solid ${THEME.buttonBorderColor}`,
              borderRadius: '12px',
              fontFamily: THEME.fontFamily,
              fontWeight: 900,
              fontSize: THEME.buttonTextSize,
              boxShadow: `0 4px 0 ${THEME.buttonShadowColor}`,
              marginTop: '20px',
              textDecoration: 'none',
              display: 'inline-block',
              padding: '10px 24px'
            }}
          >
            العب مرة أخرى
          </a>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}