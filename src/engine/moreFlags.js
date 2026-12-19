// ---------- More review flags ----------
// Heuristic prompts for review, like the other flags: they point at hands worth a second look,
// not verdicts. Thresholds agreed with the owner, or recorded in docs/ROADMAP.md section 9.
// - Missed value: on the river, Hero held two pair or better using their own cards, and either
//   nobody bet (Hero checked it down) or Hero bet under 33% of the pot.
// - Raise-fold: Hero raised on a street, then folded to a re-raise on the same street, after
//   putting in 20% or more of their starting stack.
// - Committed fold: Hero folded after already putting in a third or more of their starting stack.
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

const STREETS = ['preflop', 'flop', 'turn', 'river'];

function streetInvestment(hand, street, uptoIndex) {
  let put = 0;
  hand.streets[street].slice(0, uptoIndex).forEach(a => {
    if (a.player !== 'Hero') return;
    if (a.action === 'raise') put = a.to;
    else if (a.amount) put += a.amount;
  });
  return put;
}

function investedBefore(hand, street, index) {
  let total = (hand.antes && hand.antes.Hero) || 0;
  for (const st of STREETS) {
    if (st === street) return total + streetInvestment(hand, st, index);
    total += streetInvestment(hand, st, hand.streets[st].length);
  }
  return total;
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
        const total = investedBefore(hand, street, i);
        if (total >= stack / 3) {
          flags.committedFolds.push({
            handId: hand.id,
            street,
            index: i,
            invested: total,
            pctStack: Math.round((100 * total) / stack),
          });
        }
      }

      // Unusual bet sizes after the flop.
      if (street !== 'preflop' && (a.action === 'bet' || a.action === 'raise') && !a.allin && a.potBefore > 0) {
        const size = a.action === 'bet' ? a.amount : a.raiseBy;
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
