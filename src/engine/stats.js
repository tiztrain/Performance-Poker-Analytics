// ---------- Stats aggregation (Hero-focused) ----------
import { parseCard, bestHand } from './cards.js';
import { detectPreflopRace } from './races.js';
import { moreFlags } from './moreFlags.js';
import { hasFlushDraw, hasOpenEndedStraightDraw } from './handCategories.js';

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

// Rough equity from outs: about 2.2% per out with one card to come (turn), 4% with two (flop),
// none on the river.
const PER_OUT = { flop: 0.04, turn: 0.022, river: 0 };
// Showdown value and rounding: a weak call is flagged only when the rough equity plus this
// margin is still below what the call needs.
export const WEAK_CALL_MARGIN = 0.05;
// A call that closes the action (nobody left to raise behind) and needs no more than this is too
// cheap to flag.
export const CHEAP_CLOSE = 0.2;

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
          if (equityNeeded > 0.4)
            s.bigCalls.push({
              handId: h.id,
              street,
              index,
              callAmount: a.amount,
              potBefore: a.potBefore,
              equityNeeded: (equityNeeded * 100).toFixed(1),
            });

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
              const priced = outs * PER_OUT[street] + WEAK_CALL_MARGIN >= equityNeeded;
              if (isWeak && !cheapClose && !priced) {
                s.weakContinues.push({
                  handId: h.id,
                  street,
                  index,
                  handClass: ev.name,
                  equityNeeded: (equityNeeded * 100).toFixed(1),
                  outs,
                  callAmount: a.amount,
                  potBefore: a.potBefore,
                });
              }
            }
          }
        }
        if (a.player === 'Hero' && a.action === 'fold' && a.toCall > 0) {
          const potAfterCall = a.potBefore + a.toCall;
          const equityNeeded = a.toCall / potAfterCall;
          if (equityNeeded < 0.2)
            s.cheapFolds.push({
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
