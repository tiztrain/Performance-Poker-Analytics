// ---------- More review flags ----------
// Heuristic prompts for review, like the other flags: they point at hands worth a second look,
// not verdicts. Thresholds agreed with the owner, or recorded in docs/ROADMAP.md section 9.
// - Missed value: on the river, Hero held two pair or better using their own cards, and either
//   nobody bet (Hero checked it down) or Hero bet under 33% of the pot.
// - Raise-fold: Hero raised on a street, then folded to a re-raise on the same street, after
//   putting in 20% or more of their starting stack.
// - Big-pot fold (key "committed"): Hero folded facing a bet with a third or more of their starting
//   stack already in, and the estimated equity was at least the price minus 5 points. The chips
//   already in don't make calling right (they are spent either way); only the price against the
//   equity does.
// - Small 3-bet: a re-raise to under 2.5 times the open.
// - Call leaves SPR under 1: a flop or turn call after which less than a pot is left to bet.
// - Big bet, thin hand: a river bet of 60% of the pot or more with second pair or worse.
// - Raised a medium pair: a flop or turn raise of a small bet with second pair or worse.
// - Sizing for raises is a multiple of the bet raised: under 2.5× is small.
// - Sizing: a postflop bet or raise (not all-in) under 25% or over 150% of the pot.
// - Small protection bet: a flop or turn bet of 25-50% of the pot with one pair, on a wet board
//   (two-tone or connected), where draws get a cheap price. The note adds the SPR (stack-to-pot
//   ratio: Hero's chips behind compared with the pot) when it is under 5. Not on a turn that made
//   Hero's hand worse (an overcard to top pair) or completed a flush or straight: a small bet is a
//   sensible size there, so "bet bigger" would be the wrong advice.
// - Checked top pair: on the flop, the preflop raiser checked top pair with a ten-or-better kicker
//   (or an overpair) on a wet board, giving draws a free card and losing a street of value.
// - River downgrade: Hero had top pair (or an overpair) on the turn, the river put an overcard on
//   the board or completed a flush or straight draw, and Hero bet one pair anyway.
// - Thin value: a river bet with one pair after an opponent called on both the flop and the turn of
//   a wet board (and the hand wasn't downgraded, which has its own flag).

import { boardTexture, lastCardCompletedDraws, postflopCategory, riverCompletedDraws } from './handCategories.js';
import { bestHand, parseCard } from './cards.js';
import { estimatedEquity } from './actionEstimate.js';

const STREETS = ['preflop', 'flop', 'turn', 'river'];

function streetInvestment(hand, street, uptoIndex, player = 'Hero') {
  let put = 0;
  hand.streets[street].slice(0, uptoIndex).forEach(a => {
    if (a.player !== player) return;
    if (a.action === 'raise') put = a.to;
    else if (a.amount) put += a.amount;
  });
  return put;
}

function investedBefore(hand, street, index, player = 'Hero') {
  let total = (hand.antes && hand.antes[player]) || 0;
  for (const st of STREETS) {
    if (st === street) return total + streetInvestment(hand, st, index, player);
    total += streetInvestment(hand, st, hand.streets[st].length, player);
  }
  return total;
}

// A player's chips behind just before the action at (street, index).
function behindBefore(hand, street, index, player) {
  const seat = hand.seats.find(x => x.name === player);
  return seat ? seat.stack - investedBefore(hand, street, index, player) : null;
}

// A big-pot fold is flagged only when Hero's estimated equity was at least the price minus this
// much (a close decision or better). What is already in the pot doesn't count: only the price.
export const BIG_POT_FOLD_MARGIN = 0.05;

// A Hero fold facing a bet with a third or more of the starting stack already in: the folds where
// the most is at stake. Whether it is flagged then depends on the price against the estimate.
export function isBigPotFold(hand, street, index) {
  const a = hand.streets[street][index];
  if (!a || a.player !== 'Hero' || a.action !== 'fold' || !(a.toCall > 0) || !hand.heroStartStack) return false;
  return investedBefore(hand, street, index) >= hand.heroStartStack / 3;
}

// A raise after the flop to under this many times the bet counts as small (a min-raise is 2×).
export const SMALL_RAISE_RATIO = 2.5;

// Big bet, thin hand: a river bet of 60% of the pot or more holding a weak pair (second pair or
// worse, made with Hero's own cards). Worse hands mostly fold and better ones call, so the bet turns
// a hand that could win at showdown into a bluff.
export const BIG_THIN_BET_PCT = 60;
function bigThinBetFlag(hand, flags) {
  if (!hand.board.river) return;
  const board = boardThrough(hand, 'river');
  hand.streets.river.forEach((a, i) => {
    if (a.player !== 'Hero' || a.action !== 'bet' || !(a.potBefore > 0)) return;
    const pct = (100 * a.amount) / a.potBefore;
    if (pct < BIG_THIN_BET_PCT || postflopCategory(hand.heroCards, board) !== 'weakPair') return;
    flags.bigThinBets.push({ handId: hand.id, street: 'river', index: i, pct: Math.round(pct), allin: !!a.allin });
  });
}

// Players still in the hand (not folded) just before the action at (street, index), Hero included.
function playersIn(hand, street, index) {
  const folded = new Set();
  const seen = new Set();
  for (const st of STREETS) {
    const acts = st === street ? hand.streets[st].slice(0, index) : hand.streets[st];
    acts.forEach(x => {
      seen.add(x.player);
      if (x.action === 'fold') folded.add(x.player);
    });
    if (st === street) break;
  }
  return [...seen].filter(p => !folded.has(p));
}

// Raised a medium pair: on the flop or turn, Hero raised a single small bet (under half the pot)
// holding a weak pair. Calling keeps the bettor's bluffs in and the pot small; a raise folds out the
// hands Hero beats and is called by the ones that beat Hero. The note adds players still to act.
function thinRaiseFlag(hand, flags) {
  ['flop', 'turn'].forEach(street => {
    const acts = hand.streets[street];
    acts.forEach((a, i) => {
      if (a.player !== 'Hero' || a.action !== 'raise') return;
      const before = acts.slice(0, i).filter(x => x.action === 'bet' || x.action === 'raise');
      if (before.length !== 1 || before[0].action !== 'bet' || !(before[0].potBefore > 0)) return;
      const bet = before[0];
      const betPct = (100 * bet.amount) / bet.potBefore;
      if (betPct >= 50) return;
      if (postflopCategory(hand.heroCards, boardThrough(hand, street)) !== 'weakPair') return;
      const betIdx = acts.indexOf(bet);
      const actedSinceBet = new Set(acts.slice(betIdx, i).map(x => x.player));
      const behind = playersIn(hand, street, i).filter(p => p !== 'Hero' && !actedSinceBet.has(p)).length;
      flags.thinRaises.push({
        handId: hand.id,
        street,
        index: i,
        betPct: Math.round(betPct),
        ratio: +(a.to / bet.amount).toFixed(1),
        behind,
      });
    });
  });
}

// A 3-bet smaller than this many times the open gives the opener a cheap call.
export const SMALL_3BET_RATIO = 2.5;

// Small 3-bet: Hero re-raised a single open (not all-in) to under 2.5 times its size, without going
// all-in. The note says when Hero had under 40bb, where shoving all-in is often best.
function smallThreeBetFlag(hand, flags) {
  const pre = hand.streets.preflop;
  pre.forEach((a, i) => {
    if (a.player !== 'Hero' || a.action !== 'raise' || a.allin) return;
    const raises = pre.slice(0, i).filter(x => x.action === 'raise');
    if (raises.length !== 1 || raises[0].player === 'Hero' || raises[0].allin) return;
    const ratio = a.to / raises[0].to;
    if (!(ratio < SMALL_3BET_RATIO)) return;
    flags.smallThreeBets.push({
      handId: hand.id,
      street: 'preflop',
      index: i,
      ratio: +ratio.toFixed(1),
      toBB: hand.bb > 0 ? +(a.to / hand.bb).toFixed(1) : null,
      openBB: hand.bb > 0 ? +(raises[0].to / hand.bb).toFixed(1) : null,
      stackBB: hand.heroStartBB !== null ? Math.round(hand.heroStartBB) : null,
    });
  });
}

// Call leaves SPR under 1: a flop or turn call (not all-in) after which the chips that can still be
// bet (the smaller of Hero's and the bettor's stacks) are less than the pot. Any later bet then gets
// a price Hero can't fold to, so the call is really a decision to go all-in, or the fold should come
// now. The note says when Hero folded later in the hand, the costliest way to play it.
function lowSprCallFlag(hand, flags) {
  ['flop', 'turn'].forEach(street => {
    hand.streets[street].forEach((a, i) => {
      if (a.player !== 'Hero' || a.action !== 'call' || a.allin) return;
      const bettor = [...hand.streets[street].slice(0, i)]
        .reverse()
        .find(x => x.player !== 'Hero' && (x.action === 'bet' || x.action === 'raise'));
      if (!bettor || bettor.allin) return;
      const heroBehind = behindBefore(hand, street, i, 'Hero') - a.amount;
      const theirBehind = behindBefore(hand, street, i, bettor.player);
      if (heroBehind === null || theirBehind === null) return;
      const effective = Math.min(heroBehind, theirBehind);
      const pot = a.potBefore + a.amount;
      if (!(effective > 0) || !(pot > 0) || effective >= pot) return;
      const later = STREETS.slice(STREETS.indexOf(street));
      const foldedLater = later.some((st, k) =>
        hand.streets[st].some((x, j) => (k > 0 || j > i) && x.player === 'Hero' && x.action === 'fold'),
      );
      flags.lowSprCalls.push({
        handId: hand.id,
        street,
        index: i,
        spr: +(effective / pot).toFixed(2),
        behindBB: hand.bb > 0 ? +(effective / hand.bb).toFixed(1) : null,
        potBB: hand.bb > 0 ? +(pot / hand.bb).toFixed(1) : null,
        foldedLater,
      });
    });
  });
}

// The rank of Hero's pair when Hero holds exactly one pair made with their own cards (a pocket pair
// or a hole card pairing the board), else null.
function heroPairRank(heroCards, board) {
  const ev = bestHand(heroCards, board);
  if (!ev || ev.category !== 1) return null;
  const pair = ev.tiebreak[0];
  return heroCards.some(c => parseCard(c).rank === pair) ? pair : null;
}

const topRank = board => Math.max(...board.map(c => parseCard(c).rank));

// Order of the hand categories, weakest first, to tell when a new card made Hero's hand worse.
const CATEGORY_RANK = { nothing: 0, draw: 1, weakPair: 2, topPair: 3, strong: 4 };

const boardThrough = (hand, street) =>
  street === 'flop'
    ? hand.board.flop
    : street === 'turn'
      ? [...hand.board.flop, hand.board.turn]
      : [...hand.board.flop, hand.board.turn, hand.board.river];

// The flop and turn-river flags about betting one pair on draw-heavy boards.
function pairBetFlags(hand, flags, stack) {
  ['flop', 'turn', 'river'].forEach(street => {
    const acts = hand.streets[street];
    acts.forEach((a, i) => {
      if (a.player !== 'Hero' || (a.action !== 'bet' && a.action !== 'raise') || !(a.potBefore > 0)) return;
      const board = boardThrough(hand, street);
      if (!board.every(Boolean)) return;
      const pair = heroPairRank(hand.heroCards, board);
      if (pair === null) return;
      const size = a.action === 'bet' ? a.amount : a.raiseBy;
      const pct = (100 * size) / a.potBefore;
      if (street !== 'river') {
        const texture = boardTexture(board);
        // A turn that weakened Hero's hand or completed a draw makes a small bet the right size.
        const worse =
          street === 'turn' &&
          (CATEGORY_RANK[postflopCategory(hand.heroCards, board)] <
            CATEGORY_RANK[postflopCategory(hand.heroCards, hand.board.flop)] ||
            lastCardCompletedDraws(hand.heroCards, board));
        if (!a.allin && pct >= 25 && pct < 50 && texture.wet && !worse) {
          const behind = stack - investedBefore(hand, street, i);
          flags.protection.push({
            handId: hand.id,
            street,
            index: i,
            pct: Math.round(pct),
            spr: +(behind / a.potBefore).toFixed(1),
            twoTone: texture.twoTone,
            connected: texture.connected,
            flushPossible: texture.flushPossible,
          });
        }
        return;
      }
      const turnBoard = boardThrough(hand, 'turn');
      const turnPair = heroPairRank(hand.heroCards, turnBoard);
      const wasTop = turnPair !== null && turnPair >= topRank(turnBoard);
      const overcard = pair < topRank(board);
      const drawsIn = riverCompletedDraws(hand.heroCards, board);
      if (wasTop && turnPair === pair && (overcard || drawsIn)) {
        flags.riverDowngrades.push({ handId: hand.id, street, index: i, pct: Math.round(pct), overcard, drawsIn });
        return;
      }
      const calledBoth = new Set(
        hand.streets.flop.filter(x => x.player !== 'Hero' && x.action === 'call').map(x => x.player),
      );
      const caller = hand.streets.turn.find(x => x.action === 'call' && calledBoth.has(x.player));
      if (caller && boardTexture(hand.board.flop).wet) {
        flags.thinValue.push({ handId: hand.id, street, index: i, pct: Math.round(pct), caller: caller.player });
      }
    });
  });
}

// Checked top pair: Hero made the last raise before the flop, then checked the flop (with no bet in
// front) holding top pair with a ten-or-better kicker, or an overpair, on a wet board.
function checkedTopPairFlag(hand, flags, stack) {
  const flop = hand.board.flop;
  if (!flop || flop.length !== 3 || !flop.every(Boolean)) return;
  const lastRaise = hand.streets.preflop.filter(a => a.action === 'raise').at(-1);
  if (!lastRaise || lastRaise.player !== 'Hero') return;
  const i = hand.streets.flop.findIndex(a => a.player === 'Hero');
  const a = hand.streets.flop[i];
  if (!a || a.action !== 'check') return;
  if (hand.streets.flop.slice(0, i).some(x => x.action === 'bet' || x.action === 'raise')) return;
  const pair = heroPairRank(hand.heroCards, flop);
  const top = topRank(flop);
  if (pair === null || pair < top) return;
  const holeRanks = hand.heroCards.map(c => parseCard(c).rank);
  const overpair = holeRanks[0] === holeRanks[1];
  const kicker = overpair ? null : (holeRanks.find(r => r !== pair) ?? pair);
  if (!overpair && kicker < 10) return;
  const texture = boardTexture(flop);
  if (!texture.wet) return;
  const pot = a.potBefore;
  const opponents = new Set(hand.streets.flop.filter(x => x.player !== 'Hero').map(x => x.player)).size;
  flags.checkedTopPairs.push({
    handId: hand.id,
    street: 'flop',
    index: i,
    overpair,
    kicker,
    spr: pot > 0 ? +((stack - investedBefore(hand, 'flop', i)) / pot).toFixed(1) : null,
    twoTone: texture.twoTone,
    connected: texture.connected,
    flushPossible: texture.flushPossible,
    opponents,
  });
}

export function moreFlagsForHand(hand) {
  const flags = {
    missedValue: [],
    raiseFolds: [],
    committedFolds: [],
    sizing: [],
    protection: [],
    riverDowngrades: [],
    thinValue: [],
    checkedTopPairs: [],
    smallThreeBets: [],
    lowSprCalls: [],
    bigThinBets: [],
    thinRaises: [],
  };
  if (!hand.heroCards || !hand.heroStartStack) return flags;
  const stack = hand.heroStartStack;

  // Missed value on the river.
  if (hand.board.river && hand.heroFoldedOnStreet === null) {
    const board = [...hand.board.flop, hand.board.turn, hand.board.river];
    if (postflopCategory(hand.heroCards, board) === 'strong') {
      const river = hand.streets.river;
      const anyBet = river.some(a => a.action === 'bet' || a.action === 'raise');
      const heroBet = river.find(a => a.player === 'Hero' && a.action === 'bet');
      const heroCheck = river.findIndex(a => a.player === 'Hero' && a.action === 'check');
      if (!anyBet && river.some(a => a.player === 'Hero')) {
        flags.missedValue.push({
          handId: hand.id,
          street: 'river',
          index: heroCheck,
          kind: 'checked',
          pot: river[0].potBefore,
        });
      } else if (heroBet && heroBet.amount < 0.33 * heroBet.potBefore) {
        flags.missedValue.push({
          handId: hand.id,
          street: 'river',
          index: river.indexOf(heroBet),
          kind: 'small',
          pot: heroBet.potBefore,
          pct: Math.round((100 * heroBet.amount) / heroBet.potBefore),
        });
      }
    }
  }

  pairBetFlags(hand, flags, stack);
  checkedTopPairFlag(hand, flags, stack);
  smallThreeBetFlag(hand, flags);
  lowSprCallFlag(hand, flags);
  bigThinBetFlag(hand, flags);
  thinRaiseFlag(hand, flags);

  STREETS.forEach(street => {
    const acts = hand.streets[street];
    acts.forEach((a, i) => {
      if (a.player !== 'Hero') return;

      // Raise, then fold to a re-raise on the same street.
      if (a.action === 'fold') {
        const firstRaise = acts.findIndex(x => x.player === 'Hero' && x.action === 'raise');
        const reRaised =
          firstRaise !== -1 &&
          firstRaise < i &&
          acts.slice(firstRaise + 1, i).some(x => x.player !== 'Hero' && x.action === 'raise');
        const onStreet = streetInvestment(hand, street, i);
        if (reRaised && onStreet >= 0.2 * stack) {
          flags.raiseFolds.push({
            handId: hand.id,
            street,
            index: i,
            invested: onStreet,
            pctStack: Math.round((100 * onStreet) / stack),
          });
        }
        // Big-pot fold: a third or more of the stack in, and the estimated equity at least the price
        // minus 5 points. Until the range charts load there is no estimate, and the price is shown alone.
        if (isBigPotFold(hand, street, i)) {
          const total = investedBefore(hand, street, i);
          const need = a.toCall / (a.potBefore + a.toCall);
          const had = estimatedEquity(hand, street, i);
          if (!(typeof had === 'number' && had < need - BIG_POT_FOLD_MARGIN))
            flags.committedFolds.push({
              handId: hand.id,
              street,
              index: i,
              invested: total,
              pctStack: Math.round((100 * total) / stack),
              equityNeeded: (need * 100).toFixed(1),
              equity: typeof had === 'number' ? (had * 100).toFixed(0) : null,
            });
        }
      }

      // Unusual bet sizes after the flop. A raise is measured against the bet it raised (a min-raise
      // is 2×), since that is how raises are sized; a raise under 2.5× is small.
      if (street === 'preflop' || a.allin || !(a.potBefore > 0)) return;
      if (a.action === 'raise') {
        const facing = [...acts.slice(0, i)].reverse().find(x => x.action === 'bet' || x.action === 'raise');
        const facingSize = facing && (facing.action === 'bet' ? facing.amount : facing.to);
        if (!(facingSize > 0)) return;
        const ratio = a.to / facingSize;
        const pct = (100 * a.raiseBy) / a.potBefore;
        if (ratio < SMALL_RAISE_RATIO || pct > 150) {
          flags.sizing.push({
            handId: hand.id,
            street,
            index: i,
            size: a.raiseBy,
            pct: Math.round(pct),
            ratio: +ratio.toFixed(1),
            minRaise: ratio <= 2.05,
            kind: ratio < SMALL_RAISE_RATIO ? 'small' : 'large',
          });
        }
        return;
      }
      if (a.action === 'bet') {
        const size = a.amount;
        const pct = (100 * size) / a.potBefore;
        if (pct < 25 || pct > 150) {
          flags.sizing.push({
            handId: hand.id,
            street,
            index: i,
            size,
            pct: Math.round(pct),
            kind: pct < 25 ? 'small' : 'large',
          });
        }
      }
    });
  });
  return flags;
}

export function moreFlags(hands) {
  const out = {
    missedValue: [],
    raiseFolds: [],
    committedFolds: [],
    sizing: [],
    protection: [],
    riverDowngrades: [],
    thinValue: [],
    checkedTopPairs: [],
    smallThreeBets: [],
    lowSprCalls: [],
    bigThinBets: [],
    thinRaises: [],
  };
  hands.forEach(h => {
    const f = moreFlagsForHand(h);
    Object.keys(out).forEach(k => out[k].push(...f[k]));
  });
  return out;
}

// What calling cost and the equity it needed, for a Hero call (or a fold facing a bet).
export function requiredEquity(action) {
  const toCall = action.action === 'call' ? action.amount : action.toCall;
  if (!toCall || typeof action.potBefore !== 'number') return null;
  return toCall / (action.potBefore + toCall);
}
