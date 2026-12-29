// ---------- Leak tracker: leaks written as rules ----------
// The "Analyse biggest areas for improvement" button asks Claude for possible leaks. Each one
// comes back as a rule in the small format below, which the app checks on every saved hand the
// same way as the built-in detectors, so its cost and confidence come from your hands, not from
// the model. A suggestion that can't be written as a rule is kept as an idea to study.
//
// A rule describes one decision of Hero's and the action that may be the mistake:
//   {
//     title, advice, why                      short text (shown escaped, never as HTML)
//     street: 'preflop' | 'flop' | 'turn' | 'river' | 'postflop' (any of the three)
//     action: 'call' | 'raise' | 'bet' | 'continue' (call, bet or raise)
//     // all of these are optional; a rule matches when every one it gives holds
//     positions: ['BTN', 'CO', ...]           Hero's seat (labels from engine/positions.js)
//     raisesBefore: { min, max }              preflop only: raises before this action of Hero's, Hero's
//                                             own included (0 = unopened, 1 = facing an open, 2 = facing
//                                             a 3-bet, whether Hero opened or not)
//     facingBet: true | false                 postflop only: someone bet or raised before Hero
//     cards: { pair, suited, minHigh, maxHigh, minLow, maxLow }   hole cards, ranks 2-14
//     made: ['noPair', 'topPair', 'otherPair', 'twoPairPlus']     postflop only: Hero's made hand
//     betShare: { min, max }                  the bet faced, as a share of the pot before it
//     toCallBB: { min, max }                  chips Hero must call, in big blinds
//     stackBB: { min, max }                   Hero's stack at the start of the hand, in big blinds
//     players: 'headsUp' | 'multiway'         players still in when Hero acts
//     heroRaisedPreflop: true | false         postflop only: Hero made the last preflop raise
//     heroBetFirst: true | false              Hero bet or raised earlier on this street, so the bet faced
//                                             is a raise of Hero's (preflop: Hero opened or 3-bet)
//     heroBetShare: { min, max }              postflop only: that bet of Hero's, as a share of the pot
//   }
//
// The cost is "Measured cost vs folding", so a rule must be about a decision where folding was
// the other choice: before the flop, any action; after it, only when facing a bet.

import { HAND_NAMES, bestHand } from '../cards.js';
import { computeHandPositions } from '../positions.js';
import { boardOn, heroFacingBet, heroHoleCards, heroPairClass, heroToCall } from './spots.js';

export const RULE_STREETS = ['preflop', 'flop', 'turn', 'river', 'postflop'];
export const RULE_ACTIONS = ['call', 'raise', 'bet', 'continue'];
export const MADE_HANDS = ['noPair', 'topPair', 'otherPair', 'twoPairPlus'];
export const POSITIONS = ['SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'MP+1', 'HJ', 'CO', 'BTN'];
const TWO_PAIR = HAND_NAMES.indexOf('Two Pair');
const TEXT_LIMITS = { title: 80, advice: 300, why: 500 };
const RANGES = {
  raisesBefore: [0, 10],
  betShare: [0, 20],
  heroBetShare: [0, 20],
  toCallBB: [0, 1000],
  stackBB: [0, 10000],
};
const KEYS = new Set([
  'title',
  'advice',
  'why',
  'street',
  'action',
  'positions',
  'raisesBefore',
  'facingBet',
  'cards',
  'made',
  'betShare',
  'toCallBB',
  'stackBB',
  'players',
  'heroRaisedPreflop',
  'heroBetFirst',
  'heroBetShare',
]);
const CARD_KEYS = new Set(['pair', 'suited', 'minHigh', 'maxHigh', 'minLow', 'maxLow']);

const isRank = v => Number.isInteger(v) && v >= 2 && v <= 14;

function checkRange(name, v, errors) {
  if (v === undefined) return;
  const [lo, hi] = RANGES[name];
  if (!v || typeof v !== 'object' || Array.isArray(v)) return void errors.push(name + ' must be { min, max }.');
  Object.keys(v).forEach(k => k !== 'min' && k !== 'max' && errors.push(name + ' has an unknown field ' + k + '.'));
  ['min', 'max'].forEach(k => {
    if (v[k] !== undefined && !(typeof v[k] === 'number' && Number.isFinite(v[k]) && v[k] >= lo && v[k] <= hi)) {
      errors.push(name + '.' + k + ' must be a number from ' + lo + ' to ' + hi + '.');
    }
  });
  if (v.min !== undefined && v.max !== undefined && v.min > v.max) errors.push(name + ': min is above max.');
}

// Returns { rule, errors }: rule is a clean copy (only known fields) when errors is empty.
// Anything the model sends is checked here before the app runs it.
export function validateRule(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { rule: null, errors: ['Not a rule.'] };
  Object.keys(raw).forEach(k => !KEYS.has(k) && errors.push('Unknown field ' + k + '.'));
  Object.entries(TEXT_LIMITS).forEach(([k, max]) => {
    const v = raw[k];
    if (k !== 'why' && (typeof v !== 'string' || !v.trim())) errors.push(k + ' is required.');
    else if (v !== undefined && (typeof v !== 'string' || v.length > max))
      errors.push(k + ' must be text up to ' + max + ' characters.');
  });
  if (!RULE_STREETS.includes(raw.street)) errors.push('street must be one of ' + RULE_STREETS.join(', ') + '.');
  if (!RULE_ACTIONS.includes(raw.action)) errors.push('action must be one of ' + RULE_ACTIONS.join(', ') + '.');
  const preflop = raw.street === 'preflop';
  if (raw.positions !== undefined) {
    if (!Array.isArray(raw.positions) || !raw.positions.length || raw.positions.some(p => !POSITIONS.includes(p))) {
      errors.push('positions must be a list from ' + POSITIONS.join(', ') + '.');
    }
  }
  checkRange('raisesBefore', raw.raisesBefore, errors);
  checkRange('betShare', raw.betShare, errors);
  checkRange('heroBetShare', raw.heroBetShare, errors);
  if (raw.heroBetShare !== undefined && preflop) errors.push('heroBetShare is for postflop rules.');
  checkRange('toCallBB', raw.toCallBB, errors);
  checkRange('stackBB', raw.stackBB, errors);
  if (raw.raisesBefore !== undefined && !preflop) errors.push('raisesBefore is for preflop rules.');
  ['facingBet', 'heroRaisedPreflop', 'heroBetFirst'].forEach(k => {
    if (raw[k] === undefined) return;
    if (typeof raw[k] !== 'boolean') errors.push(k + ' must be true or false.');
    if (preflop && k !== 'heroBetFirst') errors.push(k + ' is for postflop rules.');
  });
  if (raw.made !== undefined) {
    if (!Array.isArray(raw.made) || !raw.made.length || raw.made.some(m => !MADE_HANDS.includes(m))) {
      errors.push('made must be a list from ' + MADE_HANDS.join(', ') + '.');
    }
    if (preflop) errors.push('made is for postflop rules.');
  }
  if (raw.players !== undefined && raw.players !== 'headsUp' && raw.players !== 'multiway') {
    errors.push('players must be headsUp or multiway.');
  }
  if (raw.cards !== undefined) {
    const c = raw.cards;
    if (!c || typeof c !== 'object' || Array.isArray(c)) errors.push('cards must be an object.');
    else {
      Object.keys(c).forEach(k => !CARD_KEYS.has(k) && errors.push('cards has an unknown field ' + k + '.'));
      ['pair', 'suited'].forEach(
        k => c[k] !== undefined && typeof c[k] !== 'boolean' && errors.push('cards.' + k + ' must be true or false.'),
      );
      ['minHigh', 'maxHigh', 'minLow', 'maxLow'].forEach(
        k => c[k] !== undefined && !isRank(c[k]) && errors.push('cards.' + k + ' must be a rank from 2 to 14.'),
      );
    }
  }
  // Cost vs folding only means something when folding was a choice.
  if (!preflop && raw.facingBet !== true && RULE_STREETS.includes(raw.street)) {
    errors.push('A postflop rule must set facingBet: true, since its cost is measured against folding.');
  }
  if (!preflop && raw.action === 'bet') errors.push('Facing a bet, the action is call, raise or continue, not bet.');
  if (errors.length) return { rule: null, errors };
  const rule = {};
  KEYS.forEach(k => {
    if (raw[k] !== undefined) rule[k] = typeof raw[k] === 'string' ? raw[k].trim() : JSON.parse(JSON.stringify(raw[k]));
  });
  return { rule, errors };
}

// Hero's made hand on a postflop street, in the rule format's words.
export function madeHand(hand, street) {
  const board = boardOn(hand, street).filter(Boolean);
  if (!hand.heroCards || hand.heroCards.length !== 2 || board.length < 3) return null;
  const best = bestHand(hand.heroCards, board);
  if (best && best.category >= TWO_PAIR) return 'twoPairPlus';
  const pair = heroPairClass(hand, street);
  if (pair === 'topPair') return 'topPair';
  if (pair === 'onePair') return 'otherPair';
  return 'noPair';
}

// Players who hadn't folded before action `index` on `street` (Hero included).
function playersIn(hand, street, index) {
  const folded = new Set();
  for (const st of ['preflop', 'flop', 'turn', 'river']) {
    const acts = hand.streets[st] || [];
    const end = st === street ? index : acts.length;
    for (let i = 0; i < end; i++) if (acts[i].action === 'fold') folded.add(acts[i].player);
    if (st === street) break;
  }
  return hand.seats.filter(s => !folded.has(s.name)).length;
}

// The bet Hero faces at `index`, as a share of the pot before it: the last bet or raise by
// someone else on this street.
function betShareFaced(hand, street, index) {
  const acts = hand.streets[street];
  const contrib = {};
  let share = null;
  for (let i = 0; i < index; i++) {
    const a = acts[i];
    const before = contrib[a.player] || 0;
    if (a.action === 'raise') contrib[a.player] = a.to;
    else if (a.amount > 0) contrib[a.player] = before + a.amount;
    if ((a.action === 'bet' || a.action === 'raise') && a.player !== 'Hero') {
      share = a.potBefore > 0 ? (contrib[a.player] - before) / a.potBefore : 0;
    }
  }
  return share;
}

// Hero's last bet or raise on this street before `index`, as a share of the pot before it, or
// null when Hero hadn't bet or raised on this street.
function heroBetShareBefore(hand, street, index) {
  const acts = hand.streets[street];
  const contrib = {};
  let share = null;
  for (let i = 0; i < index; i++) {
    const a = acts[i];
    const before = contrib[a.player] || 0;
    if (a.action === 'raise') contrib[a.player] = a.to;
    else if (a.amount > 0) contrib[a.player] = before + a.amount;
    if ((a.action === 'bet' || a.action === 'raise') && a.player === 'Hero') {
      share = a.potBefore > 0 ? (contrib.Hero - before) / a.potBefore : 0;
    }
  }
  return share;
}

function lastPreflopRaiser(hand) {
  const raises = hand.streets.preflop.filter(a => a.action === 'raise');
  return raises.length ? raises[raises.length - 1].player : null;
}

const inRange = (v, r) =>
  !r || (v !== null && (r.min === undefined || v >= r.min) && (r.max === undefined || v <= r.max));

// True when the situation at Hero's action `index` on `street` matches the rule, whatever Hero did.
function situationMatches(rule, hand, street, index) {
  if (rule.positions && !rule.positions.includes(computeHandPositions(hand).get('Hero'))) return false;
  if (rule.cards) {
    const c = heroHoleCards(hand);
    if (!c) return false;
    const k = rule.cards;
    if (k.pair !== undefined && c.pair !== k.pair) return false;
    if (k.suited !== undefined && c.suited !== k.suited) return false;
    if (!inRange(c.high, { min: k.minHigh, max: k.maxHigh })) return false;
    if (!inRange(c.low, { min: k.minLow, max: k.maxLow })) return false;
  }
  if (!inRange(hand.heroStartBB, rule.stackBB)) return false;
  const acts = hand.streets[street];
  if (street === 'preflop') {
    // Any of Hero's preflop decisions, not only the first, so "opened, then called a 3-bet" counts.
    const raises = acts.slice(0, index).filter(a => a.action === 'raise').length;
    if (!inRange(raises, rule.raisesBefore)) return false;
  } else {
    if (rule.facingBet !== undefined && heroFacingBet(hand, street, index) !== rule.facingBet) return false;
    if (rule.made && !rule.made.includes(madeHand(hand, street))) return false;
    if (rule.heroRaisedPreflop !== undefined && (lastPreflopRaiser(hand) === 'Hero') !== rule.heroRaisedPreflop) {
      return false;
    }
  }
  if (rule.heroBetFirst !== undefined || rule.heroBetShare) {
    const mine = heroBetShareBefore(hand, street, index);
    if (rule.heroBetFirst !== undefined && (mine !== null) !== rule.heroBetFirst) return false;
    if (rule.heroBetShare && !inRange(mine, rule.heroBetShare)) return false;
  }
  if (rule.betShare && !inRange(betShareFaced(hand, street, index), rule.betShare)) return false;
  if (rule.toCallBB && !inRange(hand.bb > 0 ? heroToCall(hand, street, index) / hand.bb : null, rule.toCallBB)) {
    return false;
  }
  if (rule.players) {
    const n = playersIn(hand, street, index);
    if ((rule.players === 'headsUp') !== (n === 2)) return false;
  }
  return true;
}

const actionMatches = (rule, a) =>
  rule.action === 'continue'
    ? a.action === 'call' || a.action === 'raise' || a.action === 'bet'
    : a.action === rule.action;

// The first Hero action on the rule's streets where `test(street, index, action)` holds.
function firstHeroSpot(rule, hand, test) {
  const streets = rule.street === 'postflop' ? ['flop', 'turn', 'river'] : [rule.street];
  for (const street of streets) {
    const acts = hand.streets[street] || [];
    for (let index = 0; index < acts.length; index++) {
      const a = acts[index];
      if (a.player === 'Hero' && a.action !== 'post' && test(street, index, a)) return { street, index };
    }
  }
  return null;
}

// A detector built from a checked rule, the same shape as the files in detectors/, so
// findLeaks ranks it with the rest. `id` should be stable (it is saved with the user's picks).
export function ruleDetector(id, rule) {
  return {
    id,
    title: rule.title,
    advice: rule.advice,
    costType: 'measured',
    fromRule: true,
    rule,
    chance(hand) {
      return firstHeroSpot(rule, hand, (street, index) => situationMatches(rule, hand, street, index));
    },
    find(hand) {
      return firstHeroSpot(
        rule,
        hand,
        (street, index, a) => actionMatches(rule, a) && situationMatches(rule, hand, street, index),
      );
    },
  };
}

const RANK_NAMES = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J', 10: 'T' };
const rankName = r => RANK_NAMES[r] || String(r);
const MADE_NAMES = {
  noPair: 'no pair',
  topPair: 'top pair',
  otherPair: 'a smaller pair',
  twoPairPlus: 'two pair or better',
};
const rangeText = (r, unit = '') =>
  r.min !== undefined && r.max !== undefined
    ? r.min === r.max
      ? r.min + unit
      : r.min + unit + ' to ' + r.max + unit
    : r.min !== undefined
      ? 'at least ' + r.min + unit
      : 'at most ' + r.max + unit;

// What a rule checks, in plain words, so the user can see what was measured.
export function describeRule(rule) {
  const action = {
    call: 'Calling',
    raise: 'Raising',
    bet: 'Betting or raising first in',
    continue: 'Calling or raising',
  }[rule.action];
  const where = { preflop: ' before the flop', postflop: ' after the flop' }[rule.street] || ' on the ' + rule.street;
  const parts = [action + where];
  if (rule.raisesBefore) {
    const r = rule.raisesBefore;
    const one = { 0: 'when no one has raised', 1: 'facing one raise', 2: 'facing a 3-bet' };
    if (r.min === r.max && one[r.min]) parts.push(one[r.min]);
    else if (r.max === 0) parts.push(one[0]);
    else parts.push('with ' + rangeText(r) + ' raises before you');
  }
  if (rule.facingBet) parts.push('facing a bet');
  if (rule.betShare) parts.push('of ' + rangeText({ min: rule.betShare.min, max: rule.betShare.max }) + '× the pot');
  if (rule.positions) parts.push('from ' + rule.positions.join(', '));
  if (rule.cards) {
    const c = rule.cards;
    const bits = [];
    if (c.pair !== undefined) bits.push(c.pair ? 'a pocket pair' : 'no pocket pair');
    if (c.suited !== undefined) bits.push(c.suited ? 'suited' : 'offsuit');
    if (c.minHigh !== undefined || c.maxHigh !== undefined)
      bits.push(
        'high card ' + rangeText({ min: c.minHigh && rankName(c.minHigh), max: c.maxHigh && rankName(c.maxHigh) }),
      );
    if (c.minLow !== undefined || c.maxLow !== undefined)
      bits.push('low card ' + rangeText({ min: c.minLow && rankName(c.minLow), max: c.maxLow && rankName(c.maxLow) }));
    parts.push('with ' + bits.join(', '));
  }
  if (rule.made) parts.push('holding ' + rule.made.map(m => MADE_NAMES[m]).join(' or '));
  if (rule.toCallBB) parts.push('with ' + rangeText(rule.toCallBB, 'bb') + ' to call');
  if (rule.stackBB) parts.push('with a starting stack of ' + rangeText(rule.stackBB, 'bb'));
  if (rule.players) parts.push(rule.players === 'headsUp' ? 'heads-up' : 'multiway');
  if (rule.street === 'preflop' && rule.heroBetFirst !== undefined) {
    parts.push(rule.heroBetFirst ? 'after you raised first' : 'when you hadn’t raised yet');
  } else if (rule.heroBetFirst === true || rule.heroBetShare) {
    parts.push(
      'after you bet' + (rule.heroBetShare ? ' ' + rangeText(rule.heroBetShare) + '× the pot' : '') + ' on that street',
    );
  }
  if (rule.street !== 'preflop' && rule.heroBetFirst === false) parts.push('when you hadn’t bet on that street');
  if (rule.heroRaisedPreflop !== undefined)
    parts.push(rule.heroRaisedPreflop ? 'after you raised preflop' : 'when you didn’t make the last preflop raise');
  return parts.join(', ') + '.';
}
