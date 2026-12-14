#!/usr/bin/env python3
# برنامج صغير يضيف أسطراً محددة فقط إلى ملفات لعبتك ليعمل وضع الأونلاين.
# لا يمس أي سطر آخر، ويحفظ نسخة من كل ملف قبل تعديله (امتداد .bak-online).
# إن لم يجد أي موضع بالضبط فلا يغيّر أي ملف ويخبرك بذلك.
import os
import sys

MARK = 'ONLINE-PATCH'

I_ONLINE = "import { useOnline } from '../../../../online/OnlineContext';"

PLAYERS_NEW = """// ONLINE-PATCH: إجراءات تُستعمل فقط في شاشة المباراة الأونلاين
hydrateOnlinePlayers: (
  state: TPlayerState,
  action: PayloadAction<{
    players: TPlayer[];
    sequence: TPlayerColour[];
    turn: TPlayerColour;
  }>
) => {
  state.players = action.payload.players;
  state.playerSequence = action.payload.sequence;
  state.currentPlayerColour = action.payload.turn;
  state.isAnyTokenMoving = false;
},

removeOnlinePlayerTokens: (state: TPlayerState, action: PayloadAction<TPlayerColour>) => {
  const p = state.players.find((x) => x.colour === action.payload);
  if (p) p.tokens = [];
},

finishOnlineGame: (state: TPlayerState, action: PayloadAction<TPlayerNameAndColour>) => {
  if (state.isGameEnded) return;
  state.playerFinishOrder = [action.payload];
  state.isGameEnded = true;
},
"""

DICE_NEW = """// ONLINE-PATCH: إجراءات تُستعمل فقط في شاشة المباراة الأونلاين
setOnlineDice: (
  state: TDiceState,
  action: PayloadAction<{
    colours: TPlayerColour[];
    faces: Partial<Record<TPlayerColour, number>>;
  }>
) => {
  state.dice = action.payload.colours.map((colour) => ({
    colour,
    diceNumber: action.payload.faces[colour] ?? 1,
    isPlaceholderShowing: false,
  }));
},
setDiceFace: (
  state: TDiceState,
  action: PayloadAction<{ colour: TPlayerColour; value: number }>
) => {
  const d = state.dice.find((x) => x.colour === action.payload.colour);
  if (d) d.diceNumber = action.payload.value;
},
removeDice: (state: TDiceState, action: PayloadAction<TPlayerColour>) => {
  state.dice = state.dice.filter((x) => x.colour !== action.payload);
},
"""

# كل عملية: (نوعها، السطر المرجعي بعد حذف المسافات من طرفيه، الأسطر الجديدة)
# before = قبل السطر المرجعي، after = بعده، replace = بدلاً منه
PLAN = {
    'src/state/slices/playersSlice.ts': [
        ('before', 'clearPlayersState: () => initialState,', PLAYERS_NEW),
        ('before', 'clearPlayersState,', 'hydrateOnlinePlayers,\nremoveOnlinePlayerTokens,\nfinishOnlineGame,'),
    ],
    'src/state/slices/diceSlice.ts': [
        ('before', 'clearDiceState: () => initialState,', DICE_NEW),
        ('before', 'clearDiceState,', 'setOnlineDice,\nsetDiceFace,\nremoveDice,'),
    ],
    'src/game/storage/saveState.ts': [
        ('after', "import { SAVE_VERSION } from './constants';",
         "import { isOnlineMode } from '../../online/onlineMode'; // ONLINE-PATCH"),
        ('after', 'export const saveState = (currentState: RootState): void => {',
         'if (isOnlineMode()) return; // ONLINE-PATCH: لا نحفظ المباراة الأونلاين في المتصفح'),
    ],
    'src/game/storage/storage.ts': [
        ('after', "import LZString from 'lz-string';",
         "import { isOnlineMode } from '../../online/onlineMode'; // ONLINE-PATCH"),
        ('after', 'export const deleteSaveFromStorage = (): void => {',
         'if (isOnlineMode()) return; // ONLINE-PATCH'),
    ],
    'src/hooks/useTurnTimer.ts': [
        ('after', "import { useEffect, useReducer } from 'react';",
         "import { isOnlineMode } from '../online/onlineMode'; // ONLINE-PATCH"),
        ('replace', 'const isActive = currentPlayerColour === colour && isHuman && !isGameEnded;',
         'const isActive = currentPlayerColour === colour && isHuman && !isGameEnded && !isOnlineMode(); // ONLINE-PATCH'),
    ],
    'src/pages/Play/components/Dice/TurnTimer.tsx': [
        ('after', "import { useTurnTimer } from '../../../../hooks/useTurnTimer';",
         "import { useOnlineTurnTimer } from '../../../../online/useOnlineTurnTimer'; // ONLINE-PATCH\n" + I_ONLINE),
        ('replace', 'const { timeLeft, isActive, showWarning } = useTurnTimer(colour);',
         "const localTimer = useTurnTimer(colour); // ONLINE-PATCH\nconst onlineTimer = useOnlineTurnTimer(colour);\nconst online = useOnline();\nconst { timeLeft, isActive, showWarning } = online.enabled ? onlineTimer : localTimer;"),
    ],
    'src/pages/Play/components/Dice/Dice.tsx': [
        ('after', "import TurnTimer from './TurnTimer';", I_ONLINE + ' // ONLINE-PATCH'),
        ('after', 'const isBot = players.find((p) => p.colour === colour)?.isBot;',
         'const online = useOnline(); // ONLINE-PATCH'),
        ('replace', 'isBot;', 'isBot ||\n(online.enabled && colour !== online.me); // ONLINE-PATCH'),
        ('after', 'if (isDiceDisabled) return;',
         'if (online.enabled) { // ONLINE-PATCH\n  online.onRoll();\n  return;\n}'),
        ('replace', '}, [isDiceDisabled, rollDice, colour, handlePostDiceRoll, store, changeTurnFn]);',
         '}, [isDiceDisabled, rollDice, colour, handlePostDiceRoll, store, changeTurnFn, online]); // ONLINE-PATCH'),
    ],
    'src/pages/Play/components/Token/Token.tsx': [
        ('after', "import { playSound } from '../../../../utils/sounds';", I_ONLINE + ' // ONLINE-PATCH'),
        ('after', 'const unlockAndAlignTokens = useUnlockAndAlignTokens();', 'const online = useOnline(); // ONLINE-PATCH'),
        ('before', 'if (!isActive || diceNumber === -1 || !diceNumber || isLocked) return;',
         'if (online.enabled) { // ONLINE-PATCH\n  if (isActive) online.onMove(id);\n  return;\n}'),
        ('before', 'if (isLocked && isActive && diceNumber !== -1 && diceNumber) void unlock();',
         'if (online.enabled) { // ONLINE-PATCH\n  tokenElRef.current?.blur?.();\n  void executeTokenMove();\n  return;\n}'),
        ('replace', 'numberOfConsecutiveSix,', 'numberOfConsecutiveSix,\nonline, // ONLINE-PATCH'),
    ],
    'src/pages/Play/components/GameFinishedScreen/GameFinishedScreen.tsx': [
        ('after', "import { playSound } from '../../../../utils/sounds';", I_ONLINE + ' // ONLINE-PATCH'),
        ('after', 'const { width, height } = useWindowDimensions();', 'const online = useOnline(); // ONLINE-PATCH'),
        ('replace', 'const isUserWinner = myColor ? winner?.colour === myColor : false;',
         'const isUserWinner = online.enabled ? winner?.colour === online.me : myColor ? winner?.colour === myColor : false; // ONLINE-PATCH'),
        ('after', 'if (!isUserWinner) return;',
         'if (online.enabled) { // ONLINE-PATCH: المبلغ يأتي من الخادم\n  setWonAmount(online.payout);\n  return;\n}'),
        ('replace', '}, [isUserWinner]);', '}, [isUserWinner, online.enabled, online.payout]); // ONLINE-PATCH'),
        ('before', "const matchId = storageGet('ludo_match_id');", 'if (online.enabled) return; // ONLINE-PATCH'),
        ('replace', 'href="/ludo-hub/"', "href={online.enabled ? '/ludo/online/' : '/ludo-hub/'} // ONLINE-PATCH"),
    ],
}


def indent_of(line):
    return line[: len(line) - len(line.lstrip())]


def main(root):
    new_contents = {}
    problems = []
    for rel, ops in PLAN.items():
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            problems.append('الملف غير موجود: ' + rel)
            continue
        with open(path, encoding='utf-8') as f:
            text = f.read()
        if MARK in text:
            print('سبق تعديله، نتجاوزه: ' + rel)
            continue
        nl = '\r\n' if '\r\n' in text else '\n'
        lines = text.split(nl)
        edits = []  # (index, kind, payload, indent)
        for kind, anchor, payload in ops:
            hits = [i for i, l in enumerate(lines) if l.strip() == anchor]
            if len(hits) != 1:
                problems.append('%s: وجدت %d موضعاً للسطر: %s' % (rel, len(hits), anchor))
                continue
            edits.append((hits[0], kind, payload))
        if problems:
            continue
        # نطبق من الأسفل إلى الأعلى حتى لا تتحرك أرقام الأسطر
        for idx, kind, payload in sorted(edits, key=lambda e: -e[0]):
            base = indent_of(lines[idx])
            new = [(base + l if l.strip() else l) for l in payload.split('\n')]
            if kind == 'before':
                lines[idx:idx] = new
            elif kind == 'after':
                lines[idx + 1:idx + 1] = new
            else:
                lines[idx:idx + 1] = new
        new_contents[path] = nl.join(lines)
    if problems:
        print('لم يتم تغيير أي ملف، لأن ملفاتك تختلف عما توقعته في هذه المواضع:')
        for p in problems:
            print(' - ' + p)
        print('أرسل لي هذا الكلام كما هو.')
        return 1
    for path, content in new_contents.items():
        bak = path + '.bak-online'
        if not os.path.exists(bak):
            with open(path, encoding='utf-8') as f, open(bak, 'w', encoding='utf-8') as g:
                g.write(f.read())
        with open(path, 'w', encoding='utf-8', newline='') as f:
            f.write(content)
        print('تم تعديل: ' + os.path.relpath(path, root))
    print('انتهى بنجاح. عدد الملفات المعدّلة: %d' % len(new_contents))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else '.'))
