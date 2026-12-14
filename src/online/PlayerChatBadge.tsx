import { useState } from 'react';
import { COLOUR_INFO } from './api';
import { useChat } from './ChatContext';
import styles from './PlayerChatBadge.module.css';

// أيقونة محادثة بسيطة (فقاعة كلام) تُرسم برمجياً فتظهر بوضوح على كل الأجهزة
function BubbleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true">
      <path
        d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H11l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"
        fill="#ffffff"
      />
      <circle cx="8" cy="10.5" r="1.3" fill="#1e3a8a" />
      <circle cx="12" cy="10.5" r="1.3" fill="#1e3a8a" />
      <circle cx="16" cy="10.5" r="1.3" fill="#1e3a8a" />
    </svg>
  );
}

// صورة اللاعب بجانب اسمه، وفوقها زر الدردشة. يظهر في الأونلاين فقط، وفي غيره لا يرسم شيئاً.
export default function PlayerChatBadge({ colour }: { colour: string }) {
  const chat = useChat();
  const [bad, setBad] = useState(false);
  if (!chat.enabled) return null;
  const p = chat.players.find((x) => x.colour === colour);
  if (!p) return null;
  const meActive = chat.players.some((x) => x.me && x.active);
  const hasTarget = chat.players.some((x) => !x.me && x.active);
  const canTalk = chat.canChat && meActive && hasTarget && p.active;
  const hex = COLOUR_INFO[colour]?.hex ?? '#fff';
  // على صورتي أنا: مجموع غير المقروء من الجميع. على صورة غيري: ما وصلني منه.
  const count = p.me ? chat.totalUnread : chat.unread[colour] ?? 0;

  return (
    <button
      type="button"
      className={p.active ? styles.badge : styles.badgeOut}
      style={{ borderColor: hex }}
      disabled={!canTalk}
      aria-label={p.me ? 'محادثاتي' : 'محادثة خاصة مع ' + p.name}
      onClick={() => chat.openChat(p.me ? null : colour)}
    >
      {p.avatar && !bad ? (
        <img src={p.avatar} alt="" className={styles.img} draggable={false} onError={() => setBad(true)} />
      ) : (
        <span className={styles.letter}>{Array.from(p.name)[0] ?? '?'}</span>
      )}
      {canTalk && (
        <span className={styles.chatIcon}>
          <span className={styles.iconInner}>
            <BubbleIcon />
          </span>
        </span>
      )}
      {canTalk && count > 0 && <span className={styles.unread}>{count > 9 ? '9+' : count}</span>}
    </button>
  );
}
