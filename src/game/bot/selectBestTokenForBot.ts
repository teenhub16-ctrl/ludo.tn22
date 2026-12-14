import type { TCoordinate, TPlayerColour, TToken } from '../../types';
import {
  areCoordsEqual,
  getFinalCoord,
  getHomeCoordForColour,
  isCoordASafeSpot,
  isCoordInHomeEntryPathForColour,
  isTokenAhead,
  getDistanceBetweenTokens,
  getDistanceInTokenPath,
} from '../coords/logic';
import { tokenPaths, expandedGeneralTokenPath } from '../tokens/paths';
import { isTokenMovable } from '../tokens/logic';
import { SMART_WEIGHTS, SMART_LOGIC_CONFIG, ORIGINAL_WEIGHTS, ORIGINAL_LOGIC_CONFIG } from './constants';

type TMove = {
  token: TToken;
  fromIndex: number;
  destIndex: number;
  dest: TCoordinate;
  fromSafe: boolean;
  destSafe: boolean;
  attackersNow: number;
  attackersAfter: number;
  reachesHome: boolean;
  capturedHumanProgress: number;
  capturesTeammate: boolean;
  abandonsHunt: boolean;
};

// ==========================================================
// 1. العقل الأصلي (الذي أرسلته من جهازك) - يعمل في الوضع المجاني
// ==========================================================
function selectBestTokenWithWeights(
  botPlayerColour: TPlayerColour,
  diceNumber: number,
  allTokens: TToken[]
): TToken | null {
  const botTokens = allTokens.filter((t) => t.colour === botPlayerColour);
  const movableBotTokens = botTokens.filter((t) => isTokenMovable(t, diceNumber));
  const botTokenHomeCoord = getHomeCoordForColour(botPlayerColour);
  const botTokenStartCoord = tokenPaths[botPlayerColour][0];
  const activeOpponentTokens = allTokens.filter(
    (t) =>
      t.colour !== botPlayerColour &&
      isTokenMovable(t) &&
      expandedGeneralTokenPath.find((c) => areCoordsEqual(t.coordinates, c))
  );

  const tokenScores = botTokens.map<{ token: TToken; feasibilityScore: number }>((token) => {
    let feasibilityScore = 0;
    let finalCoord: TCoordinate | null = null;

    const isUnlockable =
      token.isLocked && !token.hasTokenReachedHome && diceNumber === ORIGINAL_LOGIC_CONFIG.UNLOCK_DICE_VALUE;
    if (isUnlockable) {
      feasibilityScore += ORIGINAL_WEIGHTS.UNLOCK_BONUS;
      finalCoord = tokenPaths[token.colour][0];
    } else {
      finalCoord = getFinalCoord(token, diceNumber);
      if (!isTokenMovable(token, diceNumber))
        return { token, feasibilityScore: Number.NEGATIVE_INFINITY };
    }

    if (!finalCoord) return { token, feasibilityScore: Number.NEGATIVE_INFINITY };

    const isFinalCoordSafe = isCoordASafeSpot(finalCoord, token.colour);
    const isCurrentCoordSafe = isCoordASafeSpot(token.coordinates, token.colour);
    const botTokensAtHome = botTokens.filter((t) => t.hasTokenReachedHome).length;

    const endgameMultiplier =
      botTokensAtHome >= ORIGINAL_LOGIC_CONFIG.ENDGAME_TOKEN_COUNT
        ? ORIGINAL_LOGIC_CONFIG.ENDGAME_SCORE_MULTIPLIER
        : ORIGINAL_LOGIC_CONFIG.DEFAULT_MULTIPLIER;

    const safetyMultiplier =
      botTokensAtHome > ORIGINAL_LOGIC_CONFIG.SAFETY_TOKEN_COUNT
        ? ORIGINAL_LOGIC_CONFIG.SAFETY_SCORE_MULTIPLIER
        : ORIGINAL_LOGIC_CONFIG.DEFAULT_MULTIPLIER;

    const capturableTokens = allTokens.filter(
      (t) =>
        t.colour !== botPlayerColour &&
        areCoordsEqual(finalCoord, t.coordinates) &&
        !isCoordASafeSpot(t.coordinates, t.colour)
    );
    capturableTokens.forEach((t) => {
      const distToEnd = getDistanceInTokenPath(
        t.colour,
        t.coordinates,
        getHomeCoordForColour(t.colour)
      );
      const distTraveled = tokenPaths[t.colour].length - distToEnd;

      feasibilityScore +=
        ORIGINAL_WEIGHTS.CAPTURE_BASE + distTraveled * ORIGINAL_WEIGHTS.OPPONENT_PROGRESS_MULTIPLIER;
    });

    if (isFinalCoordSafe) feasibilityScore += ORIGINAL_WEIGHTS.SAFE_POSITION_BONUS;

    const isTokenAlreadyInHomeEntryPath = isCoordInHomeEntryPathForColour(token.coordinates, token.colour);
    const willTokenBeInHomeEntryPath = isCoordInHomeEntryPathForColour(finalCoord, token.colour);

    if (willTokenBeInHomeEntryPath && !isTokenAlreadyInHomeEntryPath)
      feasibilityScore += ORIGINAL_WEIGHTS.HOME_ENTRY_BONUS;

    if (isTokenAlreadyInHomeEntryPath) feasibilityScore -= ORIGINAL_WEIGHTS.SAFE_TOKEN_MOVE_PENALTY;

    if (token.isLocked) return { token, feasibilityScore };

    const distFromHome = getDistanceInTokenPath(token.colour, token.coordinates, botTokenHomeCoord);
    const distFromStart = getDistanceInTokenPath(token.colour, token.coordinates, botTokenStartCoord);
    
    const botTokensInCurrentCoord = movableBotTokens.filter((t) =>
      areCoordsEqual(t.coordinates, token.coordinates)
    ).length;

    const canTokenReachHome = distFromHome === diceNumber;
    if (canTokenReachHome) feasibilityScore += ORIGINAL_WEIGHTS.GOAL_COMPLETION_BONUS;

    feasibilityScore -= distFromHome * ORIGINAL_WEIGHTS.BASE_DISTANCE_PENALTY * endgameMultiplier;

    const oppTokensAtCurrentCoord = activeOpponentTokens.filter((oppToken) =>
      areCoordsEqual(oppToken.coordinates, token.coordinates)
    ).length;

    const isCrowdedSafeSpotAndRolled6 =
      diceNumber === ORIGINAL_LOGIC_CONFIG.UNLOCK_DICE_VALUE &&
      isCurrentCoordSafe &&
      oppTokensAtCurrentCoord > 0;
    if (isCrowdedSafeSpotAndRolled6) feasibilityScore += ORIGINAL_WEIGHTS.CROWDED_EXIT_BONUS;

    const botTokensInFinalCoord = movableBotTokens.filter((t) =>
      areCoordsEqual(t.coordinates, finalCoord)
    ).length;
    if (botTokensInFinalCoord > 0 && !isFinalCoordSafe) {
      feasibilityScore -= ORIGINAL_WEIGHTS.UNSAFE_STACKING_PENALTY;
    }

    let isSafeLaunchHunter = false;
    let hasRefundedDistance = false;

    for (let i = 0; i < activeOpponentTokens.length; i++) {
      const oppToken = activeOpponentTokens[i];
      const isBotTokenAheadOfOppTokenInFuture = isTokenAhead(
        { ...token, coordinates: finalCoord },
        oppToken
      );
      const futureDist = getDistanceBetweenTokens({ ...token, coordinates: finalCoord }, oppToken);
      const isBotTokenAheadOfOppTokenCurrently = isTokenAhead(token, oppToken);
      const currentDist = getDistanceBetweenTokens(token, oppToken);

      if (
        currentDist >= 1 &&
        currentDist <= ORIGINAL_LOGIC_CONFIG.MAX_CHASE_LOOKAHEAD &&
        !isBotTokenAheadOfOppTokenCurrently
      ) {
        const isThreatenedFromBehind = activeOpponentTokens.some((t) => {
          const dist = getDistanceBetweenTokens(token, t);
          const isOpponentBehind = isTokenAhead(token, t);
          return isOpponentBehind && dist >= 1 && dist <= ORIGINAL_LOGIC_CONFIG.MAX_THREAT_LOOKAHEAD;
        });

        if (!isThreatenedFromBehind || isFinalCoordSafe) {
          if (currentDist <= ORIGINAL_LOGIC_CONFIG.CRITICAL_COMBAT_RANGE)
            feasibilityScore += ORIGINAL_WEIGHTS.SAFE_HUNT_CRITICAL_RANGE_BONUS;
          feasibilityScore += ORIGINAL_WEIGHTS.SAFE_CHASE_BASE_BONUS;
          if (!isThreatenedFromBehind) isSafeLaunchHunter = true;
        }
        else if (currentDist <= ORIGINAL_LOGIC_CONFIG.RISKY_HUNT_RANGE) {
          feasibilityScore += ORIGINAL_WEIGHTS.RISKY_CHASE_BASE_BONUS;
          if (currentDist <= ORIGINAL_LOGIC_CONFIG.CRITICAL_COMBAT_RANGE)
            feasibilityScore += ORIGINAL_WEIGHTS.RISKY_HUNT_CRITICAL_RANGE_BONUS;
        }
      }

      if (
        currentDist >= 1 &&
        currentDist <= ORIGINAL_LOGIC_CONFIG.MAX_THREAT_LOOKAHEAD &&
        isBotTokenAheadOfOppTokenCurrently &&
        !isCurrentCoordSafe
      ) {
        const distFromStart = tokenPaths[token.colour].length - distFromHome;
        if (distFromStart > ORIGINAL_LOGIC_CONFIG.HIGH_INVESTMENT_DIST) {
          feasibilityScore += ORIGINAL_WEIGHTS.HIGH_INVESTMENT_ESCAPE_PRIORITY;
        } else {
          feasibilityScore += ORIGINAL_WEIGHTS.LOW_INVESTMENT_ESCAPE_PRIORITY;
        }
      }

      if (
        futureDist >= 1 &&
        futureDist <= ORIGINAL_LOGIC_CONFIG.MAX_THREAT_LOOKAHEAD &&
        isBotTokenAheadOfOppTokenInFuture
      ) {
        const threats = activeOpponentTokens.filter((t) => {
          const dist = getDistanceBetweenTokens({ ...token, coordinates: finalCoord }, t);
          const isOpponentBehind = isTokenAhead({ ...token, coordinates: finalCoord }, t);
          return isOpponentBehind && dist >= 1 && dist <= ORIGINAL_LOGIC_CONFIG.DANGER_ZONE_RANGE;
        });
        const isGoingIntoDanger =
          isBotTokenAheadOfOppTokenInFuture &&
          !isBotTokenAheadOfOppTokenCurrently &&
          !isFinalCoordSafe &&
          threats.length > 0;

        if (isGoingIntoDanger)
          feasibilityScore -=
            ORIGINAL_WEIGHTS.IMMINENT_CAPTURE_PENALTY * threats.length * Math.max(1, distFromStart / 2);

        const isEscaping =
          isBotTokenAheadOfOppTokenCurrently && futureDist > currentDist && !isCurrentCoordSafe;

        if (
          isEscaping ||
          (isFinalCoordSafe && isBotTokenAheadOfOppTokenCurrently && !isCurrentCoordSafe)
        ) {
          if (isEscaping) {
            feasibilityScore += (futureDist - currentDist) * ORIGINAL_WEIGHTS.ESCAPE_DISTANCE_MULTIPLIER;
          }
          if (currentDist <= ORIGINAL_LOGIC_CONFIG.CRITICAL_COMBAT_RANGE) {
            if (isEscaping) feasibilityScore += ORIGINAL_WEIGHTS.CRITICAL_ESCAPE_BONUS;
            if (!hasRefundedDistance) {
              feasibilityScore += distFromHome * ORIGINAL_WEIGHTS.BASE_DISTANCE_PENALTY * endgameMultiplier;
              hasRefundedDistance = true;
            }
          }
          if (isFinalCoordSafe) feasibilityScore += ORIGINAL_WEIGHTS.SAFE_HAVEN_BONUS;
          else if (isEscaping) feasibilityScore -= ORIGINAL_WEIGHTS.UNSAFE_ESCAPE_PENALTY;
        } else {
          const isProtected = isFinalCoordSafe || willTokenBeInHomeEntryPath;
          if (!isProtected && isCurrentCoordSafe && !isGoingIntoDanger)
            feasibilityScore -= ORIGINAL_WEIGHTS.SAFE_SPOT_ABANDONMENT_PENALTY * safetyMultiplier;
        }
      }
    }

    if (isCurrentCoordSafe && !isSafeLaunchHunter && !isCrowdedSafeSpotAndRolled6) {
      feasibilityScore -= ORIGINAL_WEIGHTS.SAFE_SPOT_EXIT_PENALTY;
    }
    else if (botTokensInCurrentCoord > 1) {
      feasibilityScore += botTokensInCurrentCoord * ORIGINAL_WEIGHTS.STACK_SPLIT_BONUS;
    }

    return { token, feasibilityScore };
  });
  
  if (tokenScores.length === 0) return null;
  const maxScore = Math.max(...tokenScores.map((e) => e.feasibilityScore));
  const tokensWithMaxFeasibilityScore = tokenScores
    .filter((e) => e.feasibilityScore === maxScore)
    .map((e) => e.token);

  return (
    tokensWithMaxFeasibilityScore[
      Math.floor(Math.random() * tokensWithMaxFeasibilityScore.length)
    ] || null
  );
}

// ==========================================================
// 2. عقلك المخصص (القواعد) - يعمل في الوضع المدفوع
// ==========================================================
function selectBestTokenWithRules(
  botPlayerColour: TPlayerColour,
  diceNumber: number,
  allTokens: TToken[],
  teamColours: TPlayerColour[]
): TToken | null {
  const myTokens = allTokens.filter(
    (t) => t.colour === botPlayerColour && !t.hasTokenReachedHome
  );
  if (myTokens.length === 0) return null;

  const humanTokens = allTokens.filter(
    (t) =>
      t.colour !== botPlayerColour &&
      !teamColours.includes(t.colour) &&
      !t.hasTokenReachedHome &&
      !t.isLocked
  );

  const teammateTokens = allTokens.filter(
    (t) =>
      t.colour !== botPlayerColour &&
      teamColours.includes(t.colour) &&
      !t.hasTokenReachedHome &&
      !t.isLocked
  );

  const indexOnPath = (colour: TPlayerColour, coord: TCoordinate): number =>
    tokenPaths[colour].findIndex((c) => areCoordsEqual(c, coord));

  const threatTokens = [...humanTokens, ...teammateTokens];

  const attackersAt = (coord: TCoordinate): number => {
    if (isCoordASafeSpot(coord, botPlayerColour)) return 0;
    let count = 0;
    for (const threat of threatTokens) {
      const path = tokenPaths[threat.colour];
      const index = indexOnPath(threat.colour, threat.coordinates);
      if (index < 0) continue;
      for (let dice = 1; dice <= 6; dice++) {
        const target = path[index + dice];
        if (!target) break;
        if (areCoordsEqual(target, coord)) {
          count++;
          break;
        }
      }
    }
    return count;
  };

  const huntedIndexes = (fromIndex: number): number[] => {
    const result: number[] = [];
    for (const human of humanTokens) {
      if (isCoordASafeSpot(human.coordinates)) continue;
      const humanIndex = indexOnPath(botPlayerColour, human.coordinates);
      const distance = humanIndex - fromIndex;
      if (humanIndex >= 0 && distance >= 1 && distance <= 6) result.push(humanIndex);
    }
    return result;
  };

  const moves: TMove[] = [];
  let lockedOption: TToken | null = null;

  for (const token of myTokens) {
    if (token.isLocked) {
      if (diceNumber === 6 && lockedOption === null) lockedOption = token;
      continue;
    }

    const dest = getFinalCoord(token, diceNumber);
    if (!dest) continue;

    const fromIndex = indexOnPath(botPlayerColour, token.coordinates);
    const destIndex = indexOnPath(botPlayerColour, dest);
    if (fromIndex < 0 || destIndex < 0) continue;

    const fromSafe = isCoordASafeSpot(token.coordinates, botPlayerColour);
    const destSafe = isCoordASafeSpot(dest, botPlayerColour);
    const attackersNow = fromSafe ? 0 : attackersAt(token.coordinates);
    const attackersAfter = destSafe ? 0 : attackersAt(dest);

    const captureAllowed = !isCoordASafeSpot(dest);

    let capturedHumanProgress = -1;
    if (captureAllowed) {
      for (const human of humanTokens) {
        if (!areCoordsEqual(human.coordinates, dest)) continue;
        const progress = indexOnPath(human.colour, human.coordinates);
        if (progress > capturedHumanProgress) capturedHumanProgress = progress;
      }
    }

    const capturesTeammate =
      captureAllowed && teammateTokens.some((t) => areCoordsEqual(t.coordinates, dest));

    let abandonsHunt = false;
    if (attackersNow === 0 && !destSafe) {
      const hunted = huntedIndexes(fromIndex);
      abandonsHunt = hunted.some((humanIndex) => destIndex > humanIndex);
    }

    moves.push({
      token,
      fromIndex,
      destIndex,
      dest,
      fromSafe,
      destSafe,
      attackersNow,
      attackersAfter,
      reachesHome: areCoordsEqual(dest, getHomeCoordForColour(botPlayerColour)),
      capturedHumanProgress,
      capturesTeammate,
      abandonsHunt,
    });
  }

  const pick = (list: TMove[], keyOf: (m: TMove) => number[]): TMove => {
    let winner = list[0];
    let winnerKey = keyOf(winner);
    for (let i = 1; i < list.length; i++) {
      const key = keyOf(list[i]);
      for (let k = 0; k < key.length; k++) {
        if (key[k] === winnerKey[k]) continue;
        if (key[k] > winnerKey[k]) {
          winner = list[i];
          winnerKey = key;
        }
        break;
      }
    }
    return winner;
  };

  const humanCaptures = moves.filter((m) => m.capturedHumanProgress >= 0);
  if (humanCaptures.length > 0) {
    return pick(humanCaptures, (m) => [m.capturedHumanProgress, -m.attackersAfter]).token;
  }

  if (lockedOption) return lockedOption;

  if (moves.length === 0) return null;

  const rescueToStar = moves.filter((m) => m.attackersNow > 0 && m.destSafe);
  if (rescueToStar.length > 0) {
    return pick(rescueToStar, (m) => [m.fromIndex]).token;
  }

  const rescueToQuiet = moves.filter(
    (m) => m.attackersNow > 0 && !m.destSafe && m.attackersAfter < m.attackersNow
  );
  if (rescueToQuiet.length > 0) {
    return pick(rescueToQuiet, (m) => [-m.attackersAfter, m.fromIndex]).token;
  }

  const teammateCaptures = moves.filter((m) => m.capturesTeammate);
  if (teammateCaptures.length > 0) {
    return pick(teammateCaptures, (m) => [-m.attackersAfter, -m.fromIndex]).token;
  }

  const keepHunt = moves.filter((m) => !m.abandonsHunt);
  const pool = keepHunt.length > 0 ? keepHunt : moves;

  const homeMoves = pool.filter((m) => m.reachesHome);
  if (homeMoves.length > 0) {
    return pick(homeMoves, (m) => [m.fromIndex]).token;
  }

  const calmFromPlain = pool.filter((m) => !m.fromSafe && m.attackersAfter === 0);
  if (calmFromPlain.length > 0) {
    return pick(calmFromPlain, (m) => [m.destSafe ? 1 : 0, -m.fromIndex]).token;
  }

  const calmFromStar = pool.filter((m) => m.fromSafe && m.attackersAfter === 0);
  if (calmFromStar.length > 0) {
    return pick(calmFromStar, (m) => [m.destSafe ? 1 : 0, -m.fromIndex]).token;
  }

  return pick(pool, (m) => [m.attackersNow > 0 ? 1 : 0, -m.fromIndex, -m.attackersAfter]).token;
}

// ==========================================================
// 3. الحارس (المفتاح) - يقرر أي عقل سيتم استخدامه
// ==========================================================
export function selectBestTokenForBot(
  botPlayerColour: TPlayerColour,
  diceNumber: number,
  allTokens: TToken[],
  teamColours: TPlayerColour[],
  _othersTargeted: Set<string>
): TToken | null {
  
  const isFreeMode = typeof window !== 'undefined' && (window as any).__LUDO_FREE_MODE__ === true;

  if (isFreeMode) {
    return selectBestTokenWithWeights(botPlayerColour, diceNumber, allTokens);
  } else {
    return selectBestTokenWithRules(botPlayerColour, diceNumber, allTokens, teamColours);
  }
}