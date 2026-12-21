// ---------- Stats aggregation (Hero-focused) ----------
import { parseCard, bestHand } from './cards.js';
import { detectPreflopRace } from './races.js';
import { moreFlags } from './moreFlags.js';
import { hasFlushDraw, hasOpenEndedStraightDraw, riverCompletedDraws } from './handCategories.js';

export { riverCompletedDraws };
import { computeHandPositions, hasPositionOn } from './positions.js';
import { estimatedEquity } from './actionEstimate.js';

// Hands worth flagging when Hero only called an open: strong value 3-bets (99+, AK, AQ, AJs, ATs,
// KQs, KJs) and the usual 3-bet bluffs (A5s-A2s: they block aces and make wheels; K9s, KTs).
// Other hands, like T6s, are calls or folds, so calling isn't a missed 3-bet. A judgement call,
// recorded in docs/ROADMAP.md section 9.
const THREE_BET_HANDS = new Set('99 TT JJ QQ KK AA AKs AKo AQs AQo AJs ATs KQs KJs A5s A4s A3s A2s KTs K9s'.split(' '));

// The grid name of two hole cards, e.g. ['Ts', '6s'] -> 'T6s'.
function handCell(cards) {
  const [a, b] = cards.map(parseCard).sort((x, y) => y.rank - x.rank);
  const name = r => 'AKQJT98765432'[14 - r];
  if (a.rank === b.rank) return name(a.rank) + name(b.rank);
  return name(a.rank) + name(b.rank) + (a.suit === b.suit ? 's' : 'o');
}

// Offsuit hands that a 3-bet range often dominates (shares a card with and out-kicks): ace with a
// nine or lower, king or queen with a ten or lower. Calling a 3-bet with them tends to win small
// pots and lose big ones, so they belong in the folding part of a fold-to-3-bet range.
export function isDominatedOffsuit(cards) {
  if (!cards) return false;
  const [a, b] = cards.map(parseCard).sort((x, y) => y.rank - x.rank);
  if (a.rank === b.rank || a.suit === b.suit) return false;
  if (a.rank === 14) return b.rank <= 9;
  if (a.rank === 13 || a.rank === 12) return b.rank <= 10;
  return false;
}

export function isThreeBetCandidate(cards) {
  return !!cards && THREE_BET_HANDS.has(handCell(cards));
}

// A rough count of the cards that would improve Hero (outs), for the weak-call check:
// - a pair made with one hole card: 5 (2 for trips, 3 for two pair); a pocket pair below the
//   board: 2 (a set); otherwise 3 for each hole card above the board (it would make top pair);
// - plus 9 for a flush draw and 8 for an open-ended straight draw, capped at 15.
export function roughOuts(heroCards, board, ev) {
  const hole = heroCards.map(parseCard);
  const cards = board.map(parseCard);
  const top = Math.max(...cards.map(c => c.rank));
  let outs;
  if (ev.category === 1 && hole[0].rank === hole[1].rank) outs = 2;
  else if (ev.category === 1 && hole.some(c => c.rank === ev.tiebreak[0])) outs = 5;
  else outs = 3 * hole.filter(c => c.rank > top).length;
  if (board.length < 5) {
    if (hasFlushDraw(hole, cards)) outs += 9;
    if (hasOpenEndedStraightDraw(hole, cards)) outs += 8;
  }
  return Math.min(outs, 15);
}

// Top pair with a weak kicker that can easily be beaten: one hole card pairs the board's top card,
// the other is below a ten, and either two or more opponents are still in, the board has three or
// more cards of a suit Hero doesn't hold, or Hero is out of position (`oop`: acts before the
// bettor, so has to guess on every later street). Returns the details, or null.
export function dominatedTopPair(heroCards, board, opponents, oop = false) {
  const ev = bestHand(heroCards, board);
  if (!ev || ev.category !== 1) return null;
  const hole = heroCards.map(parseCard);
  const cards = board.map(parseCard);
  const top = Math.max(...cards.map(c => c.rank));
  if (hole[0].rank === hole[1].rank || ev.tiebreak[0] !== top) return null;
  const kicker = hole.find(c => c.rank !== top);
  if (!kicker || kicker.rank >= 10 || !hole.some(c => c.rank === top)) return null;
  const counts = {};
  cards.forEach(c => (counts[c.suit] = (counts[c.suit] || 0) + 1));
  const suit = Object.keys(counts).find(x => counts[x] >= 3);
  const offSuit = !!suit && !hole.some(c => c.suit === suit);
  if (opponents < 2 && !offSuit && !oop) return null;
  return { kicker: kicker.rank, multiway: opponents >= 2, offSuit, oop };
}

// Rough equity from outs: about 2.2% per out with one card to come (turn), 4% with two (flop),
// none on the river.
const PER_OUT = { flop: 0.04, turn: 0.022, river: 0 };
// Showdown value and rounding: a weak call is flagged only when the rough equity plus this
// margin is still below what the call needs. Out of position the margin is smaller: acting first,
// Hero gets to see a showdown cheaply less often.
export const WEAK_CALL_MARGIN = 0.05;
export const WEAK_CALL_MARGIN_OOP = 0.02;

// Isolation raises over limpers smaller than this are flagged: 3bb over one limper, 1bb more for
// each extra limper, and 1bb more when Hero will be out of position after the flop.
export function isoRaiseTarget(limpers, oop) {
  return 3 + (limpers - 1) + (oop ? 1 : 0);
}
// A cheap fold is flagged only when Hero's estimated equity beat the price by at least this much.
// A fold with about the equity the call needed is a close decision, not a mistake.
export const CHEAP_FOLD_MARGIN = 0.05;
// An expensive call (one needing over 40% equity) is flagged unless Hero's estimated equity beat the
// price by at least this much: a call that clearly had the equity it needed isn't worth reviewing.
export const EXPENSIVE_CALL_MARGIN = 0.05;
const EXPENSIVE_CALL_NEED = 0.4;

// A Hero call at (street, index) that needed over 40% equity, before the estimate is checked.
export function isExpensiveCall(h, street, index) {
  const a = h.streets[street][index];
  return !!a && a.player === 'Hero' && a.action === 'call' && a.amount / (a.potBefore + a.amount) > EXPENSIVE_CALL_NEED;
}

// Calling a 3-bet with less than this many big blinds leaves too little behind to play the hand.
export const SHORT_3BET_CALL_BB = 50;
// The often-dominated 3-bet call is flagged only at a real price: a re-raise of at least 2.5× the
// raise before it, or a call needing over 25% equity. Against a min-3-bet (about 6-to-1, needing
// around 13%) even a dominated hand has enough equity, and position helps it, so calling is fine.
export const DOM3B_MIN_RATIO = 2.5;
export const DOM3B_MIN_NEED = 0.25;

// The last bet or raise by an opponent before action `index` on `street` (null if none).
function lastAggressor(h, street, index) {
  const a = [...h.streets[street].slice(0, index)]
    .reverse()
    .find(x => x.player !== 'Hero' && (x.action === 'raise' || x.action === 'bet'));
  return a ? a.player : null;
}
// A call that closes the action (nobody left to raise behind) and needs no more than this is too
// cheap to flag.
export const CHEAP_CLOSE = 0.2;

// Opponents who haven't folded before action `index` on `street`.
function opponentsLeft(h, street, index) {
  const folded = new Set();
  for (const st of ['preflop', 'flop', 'turn', 'river']) {
    const acts = h.streets[st];
    const upto = st === street ? index : acts.length;
    for (let i = 0; i < upto; i++) if (acts[i].action === 'fold') folded.add(acts[i].player);
    if (st === street) break;
  }
  return (h.seats || []).filter(x => x.name !== 'Hero' && !folded.has(x.name)).length;
}
const riverBoard = h => [...h.board.flop, h.board.turn, h.board.river];

// Preflop flags that depend on position: a 3-bet called with an often-dominated offsuit hand, an
// isolation raise over limpers that is too small, and a flat call of an open from the small blind
// (out of position all hand, with the big blind still able to squeeze: re-raise or fold instead).
function preflopPositionFlags(h, s) {
  const acts = h.streets.preflop;
  const bb = h.bb || 0;
  if (!h.heroCards || !bb) return;
  const folded = new Set();
  let raisesSoFar = 0;
  let limpers = [];
  const heroSeat = computeHandPositions(h).get('Hero');
  acts.forEach((a, index) => {
    if (a.player === 'Hero' && a.action === 'call' && raisesSoFar === 1 && heroSeat === 'SB' && !a.allin) {
      const raiseIdx = acts.findIndex(x => x.action === 'raise');
      const raise = acts[raiseIdx];
      if (raise && !raise.allin) {
        const actedSince = new Set(acts.slice(raiseIdx + 1, index).map(x => x.player));
        const behind = (h.seats || [])
          .map(x => x.name)
          .filter(n => n !== 'Hero' && n !== raise.player && !folded.has(n) && !actedSince.has(n));
        const callers = acts.slice(raiseIdx + 1, index).filter(x => x.action === 'call').length;
        s.sbFlats.push({
          handId: h.id,
          street: 'preflop',
          index,
          squeezeBehind: behind.length,
          callers,
          worth3bet: isThreeBetCandidate(h.heroCards),
          callAmount: a.amount,
        });
      }
    }
    if (a.player === 'Hero' && a.action === 'call' && raisesSoFar >= 2) {
      const raise = [...acts.slice(0, index)].reverse().find(x => x.action === 'raise');
      const priorRaise = raise && [...acts.slice(0, acts.indexOf(raise))].reverse().find(x => x.action === 'raise');
      const ratio = raise && priorRaise ? raise.to / priorRaise.to : null;
      const need = a.amount / (a.potBefore + a.amount);
      const realPrice = need > DOM3B_MIN_NEED || ratio === null || ratio >= DOM3B_MIN_RATIO;
      if (raise && raise.player !== 'Hero' && !raise.allin && isDominatedOffsuit(h.heroCards) && realPrice) {
        const stackBB = (h.heroStartStack || 0) / bb;
        const raiseIdx = acts.indexOf(raise);
        // Still to act after Hero: players in the hand, other than the raiser, who haven't acted
        // since the raise.
        const actedSince = new Set(acts.slice(raiseIdx + 1, index).map(x => x.player));
        const behind = (h.seats || [])
          .map(x => x.name)
          .filter(n => n !== 'Hero' && n !== raise.player && !folded.has(n) && !actedSince.has(n));
        s.calledThreeBets.push({
          handId: h.id,
          street: 'preflop',
          index,
          raiser: raise.player,
          stackBB: Math.round(stackBB),
          short: stackBB < SHORT_3BET_CALL_BB,
          squeezeBehind: behind.length,
          oop: hasPositionOn(h, 'Hero', [raise.player]) === false,
          equityNeeded: (need * 100).toFixed(1),
          ratio: ratio === null ? null : +ratio.toFixed(1),
          callAmount: a.amount,
        });
      }
    }
    if (a.player === 'Hero' && a.action === 'raise' && raisesSoFar === 0 && limpers.length && !a.allin) {
      const oop = hasPositionOn(h, 'Hero', limpers) === false;
      const target = isoRaiseTarget(limpers.length, oop);
      if (a.to / bb < target - 0.01) {
        s.smallIsoRaises.push({
          handId: h.id,
          street: 'preflop',
          index,
          sizeBB: +(a.to / bb).toFixed(1),
          targetBB: target,
          limpers: limpers.length,
          oop,
        });
      }
    }
    if (a.action === 'fold') folded.add(a.player);
    if (a.action === 'raise') raisesSoFar++;
    if (a.action === 'call' && raisesSoFar === 0 && a.player !== 'Hero') limpers.push(a.player);
  });
}

// The bet or raise a Hero call at (street, index) answered, when that call gets the call-below-price
// check: Hero's cards are known, and it is after the flop or the call of an all-in. Otherwise null.
export function priceCheckedFacing(h, street, index) {
  if (!h.heroCards) return null;
  const a = h.streets[street][index];
  if (!a || a.player !== 'Hero' || a.action !== 'call') return null;
  const facing = [...h.streets[street].slice(0, index)]
    .reverse()
    .find(x => x.player !== 'Hero' && (x.action === 'bet' || x.action === 'raise'));
  if (!facing || (street === 'preflop' && !facing.allin)) return null;
  return facing;
}

// A Hero fold at (street, index) that needed under 20% equity to call, before the estimate is
// checked. Left out: river folds once a flush or straight draw Hero doesn't hold came in, and
// before the flop, folds that faced no raise (folding the small blind when nobody raised, where
// completing looks cheap, isn't folding to a bet).
export function isCheapFold(h, street, index) {
  const a = h.streets[street][index];
  if (!a || a.player !== 'Hero' || a.action !== 'fold' || !(a.toCall > 0)) return false;
  if (a.toCall / (a.potBefore + a.toCall) >= 0.2) return false;
  if (street === 'river' && h.heroCards && riverCompletedDraws(h.heroCards, riverBoard(h))) return false;
  return street !== 'preflop' || h.streets.preflop.slice(0, index).some(x => x.action === 'raise');
}

export function computeStats(hands) {
  const s = {
    hands: hands.length,
    vpip: 0,
    pfr: 0,
    threeBetOpps: 0,
    threeBets: 0,
    facedThreeBetOpps: 0,
    foldedToThreeBet: 0,
    cbetOpps: 0,
    cbets: 0,
    facedCbetOpps: 0,
    foldedToCbet: 0,
    checkRaiseOpps: 0,
    checkRaises: 0,
    sawFlop: 0,
    reachedShowdownOfFlopsSeen: 0,
    wonAtShowdown: 0,
    postflopBets: 0,
    postflopCalls: 0,
    bigCalls: [],
    cheapFolds: [],
    threeBetOppsMissed: [],
    weakContinues: [],
    weakTopPairs: [],
    belowPrice: [],
    calledThreeBets: [],
    sbFlats: [],
    smallIsoRaises: [],
    preflopRaces: [],
  };

  hands.forEach(h => {
    const race = detectPreflopRace(h);
    if (race) s.preflopRaces.push({ handId: h.id, matchups: race });

    const heroActs = h.streets.preflop.filter(
      a => a.player === 'Hero' && (a.action === 'call' || a.action === 'raise'),
    );
    if (heroActs.length) s.vpip++;
    if (h.streets.preflop.some(a => a.player === 'Hero' && a.action === 'raise')) s.pfr++;

    const raises = h.streets.preflop.filter(a => a.action === 'raise');
    preflopPositionFlags(h, s);

    // An all-in open can only be called or folded, so it isn't a chance to 3-bet.
    if (raises.length >= 1 && raises[0].player !== 'Hero' && !raises[0].allin) {
      const openIdx = h.streets.preflop.indexOf(raises[0]);
      const heroRaiseAfterOpen = h.streets.preflop.find(
        (a, i) => a.player === 'Hero' && a.action === 'raise' && i > openIdx,
      );
      const heroCallAfterOpen = h.streets.preflop.find(
        (a, i) => a.player === 'Hero' && a.action === 'call' && i > openIdx,
      );
      s.threeBetOpps++;
      if (heroRaiseAfterOpen) s.threeBets++;
      else if (heroCallAfterOpen && isThreeBetCandidate(h.heroCards))
        s.threeBetOppsMissed.push({
          handId: h.id,
          street: 'preflop',
          index: h.streets.preflop.indexOf(heroCallAfterOpen),
        });
    }

    if (raises.length >= 1 && raises[0].player === 'Hero') {
      const secondRaise = raises[1];
      if (secondRaise) {
        s.facedThreeBetOpps++;
        const heroResponseIdx = h.streets.preflop.findIndex(
          (a, i) => a.player === 'Hero' && i > h.streets.preflop.indexOf(secondRaise),
        );
        const heroResponse = h.streets.preflop[heroResponseIdx];
        if (heroResponse && heroResponse.action === 'fold') s.foldedToThreeBet++;
      }
    }

    const lastRaise = raises[raises.length - 1];
    const heroWasAggressor = lastRaise && lastRaise.player === 'Hero';
    const heroSawFlop = h.board.flop.length > 0 && h.heroFoldedOnStreet !== 'preflop';
    const heroWasCaller =
      !heroWasAggressor && h.streets.preflop.some(a => a.player === 'Hero' && a.action === 'call') && heroSawFlop;

    if (heroSawFlop) s.sawFlop++;
    if (h.board.flop.length && h.reachedShowdown) {
      s.reachedShowdownOfFlopsSeen++;
      if (h.summary.heroResult > 0) s.wonAtShowdown++;
    }

    if (heroSawFlop) {
      const flopActs = h.streets.flop;
      if (heroWasAggressor) {
        s.cbetOpps++;
        const heroFlopFirstAct = flopActs.find(a => a.player === 'Hero');
        if (heroFlopFirstAct && heroFlopFirstAct.action === 'bet') s.cbets++;
      } else if (heroWasCaller && lastRaise) {
        const aggressor = lastRaise.player;
        const aggressorBetIdx = flopActs.findIndex(a => a.player === aggressor && a.action === 'bet');
        if (aggressorBetIdx !== -1) {
          s.facedCbetOpps++;
          const heroRespIdx = flopActs.findIndex((a, i) => a.player === 'Hero' && i > aggressorBetIdx);
          if (flopActs[heroRespIdx] && flopActs[heroRespIdx].action === 'fold') s.foldedToCbet++;
        }
      }

      ['flop', 'turn', 'river'].forEach(street => {
        const acts = h.streets[street];
        acts.forEach(a => {
          if (a.player === 'Hero' && (a.action === 'bet' || a.action === 'raise')) s.postflopBets++;
          if (a.player === 'Hero' && a.action === 'call') s.postflopCalls++;
        });
        const heroCheckIdx = acts.findIndex(a => a.player === 'Hero' && a.action === 'check');
        if (heroCheckIdx !== -1) {
          const betAfter = acts.findIndex((a, i) => i > heroCheckIdx && a.action === 'bet');
          if (betAfter !== -1) {
            s.checkRaiseOpps++;
            const heroRaiseAfter = acts.findIndex(
              (a, i) => i > betAfter && a.player === 'Hero' && a.action === 'raise',
            );
            if (heroRaiseAfter !== -1) s.checkRaises++;
          }
        }
      });
    }

    ['preflop', 'flop', 'turn', 'river'].forEach(street => {
      h.streets[street].forEach((a, index) => {
        if (a.player === 'Hero' && a.action === 'call') {
          const potAfterCall = a.potBefore + a.amount;
          const equityNeeded = a.amount / potAfterCall;
          // Expensive call: needed over 40%, unless the estimated equity (once the range charts have
          // loaded) beat that by 5 points or more. Without an estimate, the price alone decides.
          if (isExpensiveCall(h, street, index)) {
            const had = h.heroCards ? estimatedEquity(h, street, index) : undefined;
            const clearlyEnough = typeof had === 'number' && had >= equityNeeded + EXPENSIVE_CALL_MARGIN;
            if (!clearlyEnough)
              s.bigCalls.push({
                handId: h.id,
                street,
                index,
                callAmount: a.amount,
                potBefore: a.potBefore,
                equityNeeded: (equityNeeded * 100).toFixed(1),
                equity: typeof had === 'number' ? (had * 100).toFixed(0) : null,
              });
          }

          // Call below price: the estimated equity against everyone still in (the range model, once
          // loaded) was less than the call needed, whatever the hand. After the flop every call is
          // checked; before it only calls of an all-in, since other preflop calls also buy position
          // and later streets that raw equity doesn't count.
          const facing = priceCheckedFacing(h, street, index);
          if (facing) {
            const had = estimatedEquity(h, street, index);
            if (typeof had === 'number' && had < equityNeeded) {
              s.belowPrice.push({
                handId: h.id,
                street,
                index,
                equityNeeded: (equityNeeded * 100).toFixed(1),
                equity: (had * 100).toFixed(0),
                vsAllIn: !!facing.allin,
                callAmount: a.amount,
                potBefore: a.potBefore,
              });
            }
          }

          // Heuristic-only "possibly should have folded" flag: hero's OWN hand strength
          // relative to the board, at the moment of this call. No range/solver knowledge involved -
          // this says nothing about villain's actual hand. A single pair only counts as "weak"
          // when it's below the board's SECOND-highest distinct rank, not just below the very top
          // card - so pairing the second-highest board card (e.g. Kings on a board with an
          // unpaired Ace) reads as a normal top-two-ish holding, not a weak one; only a pair
          // that's third-best-or-worse on the board (closer to bottom pair) gets flagged.
          if (street !== 'preflop' && h.heroCards) {
            const boardSoFar =
              street === 'flop'
                ? h.board.flop
                : street === 'turn'
                  ? [...h.board.flop, h.board.turn]
                  : [...h.board.flop, h.board.turn, h.board.river];
            const ev = bestHand(h.heroCards, boardSoFar);
            if (ev) {
              const distinctBoardRanks = [...new Set(boardSoFar.map(c => parseCard(c).rank))].sort((x, y) => y - x);
              const secondBoardRank = distinctBoardRanks.length > 1 ? distinctBoardRanks[1] : distinctBoardRanks[0];
              const isWeak = ev.category === 0 || (ev.category === 1 && ev.tiebreak[0] < secondBoardRank);
              // Not a mistake if the price was right: stay quiet when the call closes the action
              // cheaply, or when the cards that would improve the hand cover the price.
              const closesAction = h.streets[street]
                .slice(index + 1)
                .every(x => x.action === 'fold' || x.action === 'call');
              const cheapClose = closesAction && equityNeeded <= CHEAP_CLOSE;
              const outs = roughOuts(h.heroCards, boardSoFar, ev);
              const bettor = lastAggressor(h, street, index);
              const oop = !!bettor && hasPositionOn(h, 'Hero', [bettor]) === false;
              const margin = oop ? WEAK_CALL_MARGIN_OOP : WEAK_CALL_MARGIN;
              const priced = outs * PER_OUT[street] + margin >= equityNeeded;
              const opponents = opponentsLeft(h, street, index);
              const dominated = dominatedTopPair(h.heroCards, boardSoFar, opponents, oop);
              if (dominated) {
                s.weakTopPairs.push({
                  handId: h.id,
                  street,
                  index,
                  ...dominated,
                  opponents,
                  equityNeeded: (equityNeeded * 100).toFixed(1),
                  callAmount: a.amount,
                  potBefore: a.potBefore,
                });
              }
              if (isWeak && !cheapClose && !priced) {
                s.weakContinues.push({
                  handId: h.id,
                  street,
                  index,
                  handClass: ev.name,
                  equityNeeded: (equityNeeded * 100).toFixed(1),
                  outs,
                  oop,
                  callAmount: a.amount,
                  potBefore: a.potBefore,
                });
              }
            }
          }
        }
        if (a.player === 'Hero' && a.action === 'fold' && a.toCall > 0) {
          const equityNeeded = a.toCall / (a.potBefore + a.toCall);
          const cheap = isCheapFold(h, street, index);
          const had = cheap ? estimatedEquity(h, street, index) : undefined;
          const closeCall = typeof had === 'number' && had < equityNeeded + CHEAP_FOLD_MARGIN;
          if (cheap && !closeCall)
            s.cheapFolds.push({
              equity: typeof had === 'number' ? (had * 100).toFixed(0) : null,
              handId: h.id,
              street,
              index,
              toCall: a.toCall,
              potBefore: a.potBefore,
              equityNeeded: (equityNeeded * 100).toFixed(1),
            });
        }
      });
    });
  });

  // Missed value, raise-fold, committed folds and sizing (engine/moreFlags.js).
  Object.assign(s, moreFlags(hands));

  function pct(n, d) {
    return d > 0 ? ((n / d) * 100).toFixed(1) : null;
  }

  return {
    hands: s.hands,
    vpip: pct(s.vpip, s.hands),
    pfr: pct(s.pfr, s.hands),
    threeBet: pct(s.threeBets, s.threeBetOpps),
    foldToThreeBet: pct(s.foldedToThreeBet, s.facedThreeBetOpps),
    cbet: pct(s.cbets, s.cbetOpps),
    foldToCbet: pct(s.foldedToCbet, s.facedCbetOpps),
    checkRaise: pct(s.checkRaises, s.checkRaiseOpps),
    wtsd: pct(s.reachedShowdownOfFlopsSeen, s.sawFlop),
    wsd: pct(s.wonAtShowdown, s.reachedShowdownOfFlopsSeen),
    aggressionFactor:
      s.postflopCalls > 0 ? (s.postflopBets / s.postflopCalls).toFixed(2) : s.postflopBets > 0 ? '∞' : null,
    // [times it happened, chances] for each percentage stat, so the UI can show sample sizes and
    // confidence ranges (see engine/confidence.js).
    counts: {
      vpip: [s.vpip, s.hands],
      pfr: [s.pfr, s.hands],
      threeBet: [s.threeBets, s.threeBetOpps],
      foldToThreeBet: [s.foldedToThreeBet, s.facedThreeBetOpps],
      cbet: [s.cbets, s.cbetOpps],
      foldToCbet: [s.foldedToCbet, s.facedCbetOpps],
      checkRaise: [s.checkRaises, s.checkRaiseOpps],
      wtsd: [s.reachedShowdownOfFlopsSeen, s.sawFlop],
      wsd: [s.wonAtShowdown, s.reachedShowdownOfFlopsSeen],
    },
    raw: s,
  };
}
