// ==========================================================================
// الاتصال بالخادم لوضع الأونلاين (كل المنطق والقرارات عند الخادم، هنا إرسال وعرض فقط)
// ==========================================================================
import { API_BASE_URL, API_LITE_URL } from '../siteConfig';

export type TColour = 'blue' | 'red' | 'green' | 'yellow';

// network = لم يصل الطلب | overload = الخادم مشغول أو متوقف مؤقتاً | missing = البوابة الخفيفة غير موجودة
export type TApiError = {
  ok: false;
  error: string;
  code: string;
  room_id?: string;
};

export type TLobbyRoom = {
  id: string;
  seats: number;
  bet: number;
  taken: string[];
  count: number;
  inside: boolean;
  players?: { colour: string; name: string; avatar: string }[];
};

export type TMyWaiting = { room_id: string; colour: string; seats: number; bet: number; code?: string | null };

// معلومات دعوة غرفة خاصة لمن فتح الرابط (قراءة فقط)
export type TInviteInfo =
  | { ok: true; inside: true; room_id: string }
  | { ok: true; inside: false; seats: number; bet: number; taken: string[]; count: number; owner: string; balance: number };

export type TLobby = {
  ok: true;
  now: number;
  rooms: TLobbyRoom[];
  waiting: TMyWaiting[];
  active: string | null;
  bets: number[];
  seats: number[];
  balance: number;
};

export type TLiteLobby = { ok: true; now: number; rooms: TLobbyRoom[] };

export type TWaitEvent = {
  n: number;
  t: 'join' | 'leave' | 'start';
  c?: string;
  name?: string;
  g?: string;
  why?: string;
};

export type TRoomPlayer = { colour: string; name: string; me: boolean; status: string; avatar?: string; g?: string };

// رسالة خاصة بين لاعبين: f = لون المرسل، to = لون المستلم، t = النص
export type TChatMsg = { n: number; f: string; to: string; t: string };

export type TRoomView = {
  ok: true;
  now: number;
  room: { id: string; seats: number; bet: number; status: string; code?: string | null };
  me: string;
  players: TRoomPlayer[];
  wlog: TWaitEvent[];
  wn: number;
  free?: string[];
  needs_sync?: boolean;
  chat?: TChatMsg[];
  cn?: number;
  ptoken?: string;
  game?: TGame;
  result?: TResult;
};

export type TGameEvent = {
  n: number;
  t: 'roll' | 'pass' | 'unlock' | 'move' | 'withdraw' | 'end';
  c?: string;
  i?: number;
  d?: number;
  auto?: boolean;
  from?: number;
  to?: number;
  cap?: { c: string; i: number }[];
  home?: boolean;
  why?: string;
  winner?: string;
};

export type TGame = {
  status: 'playing' | 'finished';
  seq: string[];
  turn: string;
  dice: number | null;
  tokens: Record<string, number[]>;
  out: Record<string, string>;
  winner: string | null;
  deadline: number;
  bank?: Record<string, number>;
  acted?: number;
  free?: number;
  n: number;
  events: TGameEvent[];
};

export type TResult = {
  winner: string | null;
  i_won: boolean;
  payout: number;
  commission: number;
  settled: boolean;
};

export type TJoinResult = { ok: true; room_id: string; colour: string; started: boolean; code?: string };

type TQuery = Record<string, string | number>;

const NETWORK_ERROR: TApiError = {
  ok: false,
  error: 'تعذر الاتصال بالخادم.',
  code: 'network',
};

async function request<T>(
  url: string,
  method: 'GET' | 'POST',
  body?: unknown
): Promise<T | TApiError> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    return NETWORK_ERROR;
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // الرد ليس JSON: صفحة خطأ من الاستضافة (مثل 500 أو 508) أو ملف غير موجود
    if (res.status === 404) return { ok: false, error: 'غير موجود', code: 'missing' };
    if (res.status >= 500 || res.status === 429) {
      return { ok: false, error: 'الخادم مشغول مؤقتاً.', code: 'overload' };
    }
    return NETWORK_ERROR;
  }
  if (typeof data === 'object' && data !== null && (data as { ok?: boolean }).ok === true) {
    return data as T;
  }
  const d = (data ?? {}) as Partial<TApiError>;
  // رفض من الخادم: كود 503 من البوابة الخفيفة يعني أنها لا تعمل، أما غيره فهو رد مقصود
  const code = res.status === 429 ? 'overload' : d.code ?? (res.status >= 500 ? 'overload' : 'other');
  return { ok: false, error: d.error ?? 'خطأ غير متوقع', code, room_id: d.room_id };
}

function api<T>(action: string, method: 'GET' | 'POST', query: TQuery = {}, body?: unknown) {
  const params = new URLSearchParams({ action });
  Object.keys(query).forEach((k) => params.set(k, String(query[k])));
  return request<T>(`${API_BASE_URL}?${params.toString()}`, method, body);
}

function lite<T>(query: TQuery) {
  const params = new URLSearchParams();
  Object.keys(query).forEach((k) => params.set(k, String(query[k])));
  return request<T>(`${API_LITE_URL}?${params.toString()}`, 'GET');
}

// الرمي والتحريك عبر البوابة الخفيفة (أسرع بكثير)، وإن لم تتوفر نعود تلقائياً إلى الطريق الكامل.
// أخطاء قواعد اللعبة (ليس دورك، حركة غير مسموحة...) تُعاد للاعب كما هي ولا نكررها.
const LITE_FALLBACK = ['network', 'overload', 'missing', 'unavailable', 'method', 'forbidden', 'unknown', 'not_found', 'other', 'bad_params'];

async function viaLite(
  ptoken: string,
  body: Record<string, unknown>,
  full: () => Promise<TRoomView | TApiError>
): Promise<TRoomView | TApiError> {
  if (!ptoken) return full();
  const r = await request<TRoomView>(API_LITE_URL, 'POST', { ...body, t: ptoken });
  if (isError(r) && LITE_FALLBACK.indexOf(r.code) >= 0) return full();
  return r;
}

export const onlineApi = {
  // ----- طلبات كاملة (بهوية الموقع): نادرة -----
  lobby: () => api<TLobby>('online_lobby', 'GET'),
  room: (id: string, sinceWait: number, sinceGame: number, sinceChat = 0) =>
    api<TRoomView>('online_room', 'GET', { id, sw: sinceWait, sg: sinceGame, sc: sinceChat }),
  join: (seats: number, bet: number, color: string, roomId: string | null) =>
    api<TJoinResult>(
      'online_join',
      'POST',
      {},
      { seats, bet, color, room_id: roomId ?? '', device: getDeviceId() }
    ),
  // غرفة خاصة جديدة: يُنشئ الخادم رمزاً قصيراً سرياً ويدخلك أول لاعب فيها
  createPrivate: (seats: number, bet: number, color: string) =>
    api<TJoinResult>('online_create_private', 'POST', {}, { seats, bet, color, device: getDeviceId() }),
  // معلومات الدعوة (لا تخصم شيئاً)
  invite: (code: string) => api<TInviteInfo>('online_invite', 'GET', { code }),
  // الدخول إلى غرفة خاصة برمز الدعوة: إعدادات الغرفة تؤخذ من الخادم لا من هنا
  joinByCode: (code: string, color: string) =>
    api<TJoinResult>('online_join', 'POST', {}, { code, color, device: getDeviceId() }),
  leave: (roomId: string) => api<{ left: true }>('online_leave', 'POST', {}, { room_id: roomId }),
  roll: (roomId: string, sinceGame: number, sinceChat = 0, ptoken = '') =>
    viaLite(ptoken, { a: 'roll', id: roomId, sg: sinceGame, sc: sinceChat }, () =>
      api<TRoomView>('online_roll', 'POST', {}, { room_id: roomId, sg: sinceGame, sc: sinceChat })
    ),
  move: (roomId: string, token: number, sinceGame: number, sinceChat = 0, ptoken = '') =>
    viaLite(ptoken, { a: 'move', id: roomId, token, sg: sinceGame, sc: sinceChat }, () =>
      api<TRoomView>('online_move', 'POST', {}, { room_id: roomId, token, sg: sinceGame, sc: sinceChat })
    ),
  resign: (roomId: string, sinceGame: number, sinceChat = 0) =>
    api<TRoomView>('online_resign', 'POST', {}, { room_id: roomId, sg: sinceGame, sc: sinceChat }),
  chat: (roomId: string, to: string, text: string) =>
    api<{ sent: true; n: number }>('online_chat', 'POST', {}, { room_id: roomId, to, text }),

  // ----- طلبات خفيفة جداً (قراءة فقط، لا تحمّل ووردبريس): للاستطلاع المتكرر -----
  liteLobby: () => lite<TLiteLobby>({ a: 'lobby' }),
  liteRoom: (id: string, ptoken: string, sinceWait: number, sinceGame: number, sinceChat = 0) =>
    lite<TRoomView>({ a: 'room', id, t: ptoken, sw: sinceWait, sg: sinceGame, sc: sinceChat }),
};

export function isError(r: unknown): r is TApiError {
  return typeof r === 'object' && r !== null && (r as { ok?: boolean }).ok === false;
}

// أخطاء الشبكة والضغط مؤقتة: نعيد المحاولة بهدوء ولا نُخيف اللاعب
export function isTransient(r: TApiError): boolean {
  return r.code === 'network' || r.code === 'overload';
}

// ==========================================================================
// معرّف الجهاز (يمنع دخول لاعبين من جهاز واحد إلى نفس الغرفة)
// ==========================================================================
const DEVICE_KEY = 'ludo_device';

function randomHex(len: number): string {
  const bytes = new Uint8Array(len / 2);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getDeviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved && /^[a-f0-9]{16,64}$/.test(saved)) return saved;
  } catch {
    /* التخزين محجوب */
  }
  const fromCookie = document.cookie.match(/(?:^|; )ludo_device=([a-f0-9]{16,64})/);
  const id = fromCookie ? fromCookie[1] : randomHex(32);
  try {
    localStorage.setItem(DEVICE_KEY, id);
  } catch {
    /* التخزين محجوب */
  }
  document.cookie = `ludo_device=${id}; path=/; max-age=31536000; SameSite=Lax`;
  return id;
}

// ==========================================================================
// الألوان وأسماؤها
// ==========================================================================
export const COLOUR_INFO: Record<string, { name: string; hex: string }> = {
  blue: { name: 'الأزرق', hex: '#1295e7' },
  red: { name: 'الأحمر', hex: '#ff0002' },
  green: { name: 'الأخضر', hex: '#049645' },
  yellow: { name: 'الأصفر', hex: '#ffde15' },
};
export const ALL_COLOURS: TColour[] = ['blue', 'red', 'green', 'yellow'];

// ==========================================================================
// تنبيه صوتي واضح بلا ملفات (يحتاج أن يكون المتصفح قد سمح بالصوت بلمسة سابقة)
// ==========================================================================
let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    return audioCtx;
  } catch {
    return null;
  }
}

// تُستدعى عند أي ضغطة للمستخدم حتى يسمح المتصفح بالصوت لاحقاً
export function unlockAudio(): void {
  const ctx = getCtx();
  if (ctx && ctx.state === 'suspended') void ctx.resume();
}

function tone(ctx: AudioContext, freq: number, start: number, dur: number, vol: number, type: OscillatorType) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.value = 0.0001;
  osc.connect(gain);
  gain.connect(ctx.destination);
  const t0 = ctx.currentTime + start;
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

export function beep(kind: 'leave' | 'join' | 'turn' | 'win' = 'leave'): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') void ctx.resume();
    if (kind === 'leave') {
      // تحذير: نغمتان هابطتان تتكرران مرتين (حوالي ثلاث ثوان)
      [0, 1.5].forEach((base) => {
        tone(ctx, 740, base, 0.55, 0.5, 'triangle');
        tone(ctx, 554, base + 0.45, 0.55, 0.5, 'triangle');
        tone(ctx, 415, base + 0.9, 0.6, 0.5, 'triangle');
      });
    } else if (kind === 'turn') {
      // دورك: نغمتان قصيرتان واضحتان
      tone(ctx, 880, 0, 0.25, 0.45, 'sine');
      tone(ctx, 1175, 0.25, 0.4, 0.45, 'sine');
    } else if (kind === 'win') {
      [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(ctx, f, i * 0.2, 0.4, 0.45, 'triangle'));
    } else {
      // ترحيب: أربع نغمات صاعدة بلطف (حوالي ثانيتين)
      [523, 659, 784, 1047].forEach((f, i) => tone(ctx, f, i * 0.28, 0.9 - i * 0.1, 0.4, 'sine'));
    }
  } catch {
    /* لا شيء */
  }
}
