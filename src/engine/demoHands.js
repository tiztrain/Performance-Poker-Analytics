// ---------- Demo hand histories ----------
// Builds a made-up history (about two thousand hands over a dozen tournaments) for people trying
// the site without their own hands. It is a small poker simulator, not a copy of real hands: each
// tournament seats Hero at a 7-max table of made-up opponents, shuffles real decks, raises the blinds
// on a schedule, and plays every hand out to the end, chip for chip, with simple rule-based players
// (tight, solid, loose-aggressive and "fish" styles). Its output is the same text as a CoinPoker
// export, so it goes through the normal parser and every view works on it.
//
// Hero plays a mostly solid style with a few deliberate leaks (re-raises too rarely before the
// flop, folds to flop bets too often, calls too much with weak pairs and high cards, and calls 3-bets with weak offsuit aces and kings), so the targets, flags and
// review views have something to show. Everything comes from a seeded random number generator
// (the same seed gives the same hands), so tests are repeatable.
import { bestHand, compareEval, parseCard } from './cards.js';
import { hasFlushDraw, hasOpenEndedStraightDraw } from './handCategories.js';
import { isDominatedOffsuit } from './stats.js';

// mulberry32: a tiny, fast seeded random number generator (not for security, just repeatable dice).
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RANKS = '23456789TJQKA';
const SUITS = 'hdcs';

// ---------- Preflop hand strength ----------
// The Chen formula (a quick hand-strength score by Bill Chen) for each of the 169 starting-hand
// types, turned into a percentile: 0 is aces, 1 is the worst hand, and 0.2 means "top 20% of hands".
function chenScore(hi, lo, suited) {
  const points = r => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  if (hi === lo) return Math.max(5, points(hi) * 2);
  let s = points(hi) + (suited ? 2 : 0);
  const gap = hi - lo - 1;
  s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && hi < 12) s += 1;
  return Math.ceil(s);
}
const PERCENTILE = (() => {
  const types = [];
  for (let hi = 2; hi <= 14; hi++) {
    for (let lo = 2; lo <= hi; lo++) {
      if (hi === lo) types.push({ key: hi + '-' + lo + 'p', score: chenScore(hi, lo), combos: 6, hi });
      else {
        types.push({ key: hi + '-' + lo + 's', score: chenScore(hi, lo, true), combos: 4, hi });
        types.push({ key: hi + '-' + lo + 'o', score: chenScore(hi, lo, false), combos: 12, hi });
      }
    }
  }
  types.sort((a, b) => b.score - a.score || b.hi - a.hi);
  const out = {};
  let seen = 0;
  types.forEach(t => {
    out[t.key] = (seen + t.combos / 2) / 1326;
    seen += t.combos;
  });
  return out;
})();
function preflopPercentile(cards) {
  const [a, b] = cards.map(parseCard);
  const hi = Math.max(a.rank, b.rank);
  const lo = Math.min(a.rank, b.rank);
  return PERCENTILE[hi + '-' + lo + (hi === lo ? 'p' : a.suit === b.suit ? 's' : 'o')];
}

// ---------- Postflop hand strength ----------
// A rough 0–1 score of how good a hand is on this board (1 is the nuts), counting only what the
// player's own cards add, plus a bonus for flush and straight draws before the river.
function postflopStrength(cards, board) {
  const ev = bestHand(cards, board);
  const hole = cards.map(parseCard);
  const brd = board.map(parseCard);
  const hr = hole.map(c => c.rank);
  const boardDesc = [...new Set(brd.map(c => c.rank))].sort((x, y) => y - x);
  const boardOnly = board.length === 5 ? bestHand([], board) : null;
  const playsBoard = boardOnly && compareEval(boardOnly, ev) === 0;
  let s;
  const pairScore = r => {
    if (hr[0] === r && hr[1] === r) return r > boardDesc[0] ? 0.66 + (r - 10) * 0.01 : 0.33;
    const i = boardDesc.indexOf(r);
    const kicker = hr[0] === r ? hr[1] : hr[0];
    return i === 0 ? 0.55 + (kicker >= 12 ? 0.07 : 0) : i === 1 ? 0.42 : 0.32;
  };
  const highCard = () => 0.08 + ((Math.max(...hr) - 2) / 12) * 0.12;
  if (playsBoard) s = 0.25;
  else if (ev.category >= 4) s = Math.min(0.99, 0.88 + (ev.category - 4) * 0.025);
  else if (ev.category === 3) {
    const r = ev.tiebreak[0];
    s = hr[0] === r && hr[1] === r ? 0.88 : hr.includes(r) ? 0.8 : highCard() + 0.1;
  } else if (ev.category === 2) {
    const pairs = ev.tiebreak.slice(0, 2);
    const used = pairs.filter(r => hr.includes(r));
    if (used.length === 2 && hr[0] !== hr[1]) s = 0.75;
    else if (hr[0] === hr[1]) s = pairScore(hr[0]);
    else if (used.length === 1) s = pairScore(used[0]);
    else s = highCard();
  } else if (ev.category === 1) {
    const r = ev.tiebreak[0];
    s = hr.includes(r) ? pairScore(r) : highCard();
  } else s = highCard();
  if (board.length < 5) {
    let draw = 0;
    if (hasFlushDraw(hole, brd)) draw += 0.22;
    if (hasOpenEndedStraightDraw(hole, brd)) draw += 0.16;
    if (draw) s = Math.max(s, Math.min(0.6, s + draw));
  }
  return s;
}

// ---------- Player styles ----------
// open: share of hands opened from the middle seats (wider later, tighter earlier); limp: extra
// share a fish just calls with; threeBet and call: shares that re-raise or call an open;
// cbet: chance of betting the flop after raising preflop; fold: how readily they fold to a bet;
// aggr: how often they bet or raise their good hands; bluff: how often they bet with nothing;
// sticky: how much they call down with too little; curious (Hero only): the chance of calling a
// bet with a weak pair or high card "to see it", the kind of call the weak-call flag finds;
// stubborn (Hero only): the chance of calling a 3-bet with an often-dominated offsuit hand (A9o,
// KTo and worse), the fold-to-3-bet leak; mini3b (Hero only): the chance a 3-bet is only about
// twice the open, the small 3-bet leak; overplay (Hero only): the chance of betting a medium hand big
// on the river, or min-raising a small flop or turn bet with one, the opposite of the passive leaks.
const STYLES = {
  nit: { open: 0.13, limp: 0, threeBet: 0.035, call: 0.06, cbet: 0.55, fold: 0.6, aggr: 0.35, bluff: 0.04, sticky: 0 },
  solid: { open: 0.21, limp: 0, threeBet: 0.07, call: 0.1, cbet: 0.65, fold: 0.48, aggr: 0.5, bluff: 0.1, sticky: 0 },
  loose: {
    open: 0.3,
    limp: 0,
    threeBet: 0.11,
    call: 0.12,
    cbet: 0.75,
    fold: 0.4,
    aggr: 0.65,
    bluff: 0.18,
    sticky: 0.04,
  },
  fish: {
    open: 0.12,
    limp: 0.22,
    threeBet: 0.025,
    call: 0.25,
    cbet: 0.4,
    fold: 0.3,
    aggr: 0.3,
    bluff: 0.06,
    sticky: 0.2,
  },
};
const STYLE_MIX = ['nit', 'solid', 'solid', 'solid', 'loose', 'loose', 'fish', 'fish'];
const HERO_STYLE = {
  open: 0.24,
  limp: 0,
  threeBet: 0.075,
  call: 0.09,
  cbet: 0.85,
  fold: 0.5,
  aggr: 0.5,
  bluff: 0.09,
  sticky: 0.1,
  curious: 0.5,
  stubborn: 0.5,
  mini3b: 0.3,
  overplay: 0.3,
};

// ---------- Tournaments ----------
// [small blind, big blind, ante] per level.
const LEVELS = [
  [100, 200, 25],
  [150, 300, 40],
  [200, 400, 50],
  [250, 500, 60],
  [300, 600, 75],
  [400, 800, 100],
  [500, 1000, 125],
  [600, 1200, 150],
  [800, 1600, 200],
  [1000, 2000, 250],
  [1250, 2500, 300],
  [1500, 3000, 400],
  [2000, 4000, 500],
  [2500, 5000, 600],
  [3000, 6000, 750],
  [4000, 8000, 1000],
  [5000, 10000, 1250],
  [6000, 12000, 1500],
  [8000, 16000, 2000],
  [10000, 20000, 2500],
];
// Made-up tournament names; the words "Turbo", "Hyper" and "Seats to" set the format the app
// classifies them as. handsPerLevel is how fast the blinds go up.
const EVENTS = [
  { name: 'Daily Deepstack ₮5.50', stack: 20000, handsPerLevel: 14, maxHands: 260 },
  { name: 'Evening Classic ₮3.30', stack: 20000, handsPerLevel: 12, maxHands: 230 },
  { name: 'Turbo Hourly ₮2.20', stack: 15000, handsPerLevel: 8, maxHands: 170 },
  { name: 'Hyper Sprint ₮1.10', stack: 10000, handsPerLevel: 4, maxHands: 90 },
  { name: 'Seats to Sunday Major ₮1.10', stack: 15000, handsPerLevel: 8, maxHands: 150 },
];
// Which events each playing day has, cycling: mostly one or two, sometimes three at once.
const DAY_PLANS = [[0, 2], [1], [3, 2], [0], [2, 3, 1], [4, 0], [1, 3], [0, 2]];

const MAX_SEATS = 7;

const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const pad = n => String(n).padStart(2, '0');
function stamp(ms) {
  const d = new Date(ms);
  return (
    d.getUTCFullYear() +
    '/' +
    pad(d.getUTCMonth() + 1) +
    '/' +
    pad(d.getUTCDate()) +
    ' ' +
    pad(d.getUTCHours()) +
    ':' +
    pad(d.getUTCMinutes()) +
    ':' +
    pad(d.getUTCSeconds())
  );
}

// The demo history as CoinPoker-format text. `endDate` ('YYYY-MM-DD') is the last playing day;
// days with play run back from there, skipping some days as a real player would.
export function demoHistoryText({ seed = 7, endDate = '2026-12-01', days = 14 } = {}) {
  const rand = seededRandom(seed);
  const [y, m, d] = endDate.split('-').map(Number);
  const end = Date.UTC(y, m - 1, d);
  const blocks = [];
  let handId = 900000000001;
  let tourneyId = 990001;
  // Days back from endDate with play on them (about one day in three off), oldest first so hand IDs
  // rise over time like real ones.
  const dayOffsets = [];
  for (let back = 0; dayOffsets.length < days; back++) {
    if (back > 0 && rand() < 0.3) continue;
    dayOffsets.push(back);
  }
  dayOffsets.reverse().forEach((back, i) => {
    const plan = DAY_PLANS[i % DAY_PLANS.length];
    let start = end - back * 86400000 + (19 * 60 + Math.floor(rand() * 90)) * 60000;
    plan.forEach(eventIndex => {
      const result = playTournament(EVENTS[eventIndex], { rand, start, handId, tourneyId: tourneyId++ });
      blocks.push(...result.hands);
      handId = result.nextHandId;
      start += (5 + Math.floor(rand() * 40)) * 60000; // the next one starts while this runs
    });
  });
  return blocks.join('\n\n') + '\n';
}

function randomName(rand) {
  let s = '';
  for (let i = 0; i < 8; i++) s += '0123456789abcdef'[Math.floor(rand() * 16)];
  return s;
}

function newPlayer(rand, stack) {
  return { name: randomName(rand), stack, style: STYLES[STYLE_MIX[Math.floor(rand() * STYLE_MIX.length)]] };
}

function playTournament(event, { rand, start, handId, tourneyId }) {
  const seats = Array.from({ length: MAX_SEATS }, () => newPlayer(rand, event.stack));
  const heroSeat = Math.floor(rand() * MAX_SEATS);
  seats[heroSeat] = { name: 'Hero', stack: event.stack, style: HERO_STYLE };
  let button = Math.floor(rand() * MAX_SEATS);
  let time = start;
  const hands = [];
  for (let n = 0; n < event.maxHands; n++) {
    const level = LEVELS[Math.min(LEVELS.length - 1, Math.floor(n / event.handsPerLevel))];
    do button = (button + 1) % MAX_SEATS;
    while (!seats[button]);
    const text = playHand({
      rand,
      seats,
      button,
      level,
      id: handId++,
      tourney: event.name,
      tourneyId,
      time: stamp(time),
    });
    hands.push(text);
    time += (35 + Math.floor(rand() * 45)) * 1000;
    if (seats[heroSeat].stack <= 0) break; // Hero is out
    // Busted players leave; early on, new players arrive from broken tables.
    const live = seats.filter(Boolean);
    const average = live.reduce((t, p) => t + p.stack, 0) / live.length;
    seats.forEach((p, i) => {
      if (p && p.stack <= 0) {
        seats[i] =
          n < event.maxHands * 0.75 && rand() < 0.85
            ? newPlayer(rand, Math.round((average * (0.4 + rand())) / 5) * 5)
            : null;
      }
    });
    if (seats.filter(Boolean).length < 2) break; // Hero won the table
  }
  return { hands, nextHandId: handId };
}

// Plays one hand to the end and returns its text. Updates each seat's stack.
function playHand({ rand, seats, button, level, id, tourney, tourneyId, time }) {
  const [sb, bb, ante] = level;
  const lines = [
    `CoinPoker Hand #${id}: NLH (${fmt(sb)}/${fmt(bb)}/${fmt(ante)}) ${time} AEST`,
    `Tournament '${tourney}' '${tourneyId}' ${MAX_SEATS}-max Seat #${button + 1} is the button`,
  ];
  // Players in seat order, starting after the button (so the button is last).
  const order = [];
  for (let k = 1; k <= MAX_SEATS; k++) {
    const i = (button + k) % MAX_SEATS;
    if (seats[i]) order.push(i);
  }
  const players = order.map((seatIndex, k) => ({
    seat: seatIndex,
    ref: seats[seatIndex],
    name: seats[seatIndex].name,
    style: seats[seatIndex].style,
    stack: seats[seatIndex].stack,
    street: 0,
    total: 0,
    inHand: true,
    allIn: false,
    fromButton: order.length - 1 - k, // 0 = button, 1 = cutoff, ...
  }));
  const bySeat = [...players].sort((a, b) => a.seat - b.seat);
  bySeat.forEach(p => lines.push(`Seat ${p.seat + 1}: ${p.name} (${fmt(p.stack)} in chips)`));

  const put = (p, amount) => {
    const a = Math.min(amount, p.stack);
    p.stack -= a;
    p.total += a;
    if (p.stack === 0) p.allIn = true;
    return a;
  };
  bySeat.forEach(p => {
    const a = put(p, ante);
    if (a > 0) lines.push(`${p.name}: posts ante ${fmt(a)}`);
  });
  // Heads-up the button posts the small blind and acts first preflop.
  const headsUp = players.length === 2;
  const sbPlayer = headsUp ? players[1] : players[0];
  const bbPlayer = headsUp ? players[0] : players[1];
  for (const [p, amount, word] of [
    [sbPlayer, sb, 'small'],
    [bbPlayer, bb, 'big'],
  ]) {
    if (p.allIn) continue;
    const a = put(p, amount);
    p.street = a;
    lines.push(`${p.name}: posts ${word} blind ${fmt(a)}`);
  }

  // Deal.
  const deck = [];
  for (const r of RANKS) for (const s of SUITS) deck.push(r + s);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  players.forEach(p => (p.cards = [deck.pop(), deck.pop()]));
  lines.push('*** HOLE CARDS ***');
  const hero = players.find(p => p.name === 'Hero');
  if (hero) lines.push(`Dealt to Hero [${hero.cards.join(' ')}]`);

  const board = [];
  const potTotal = () => players.reduce((t, p) => t + p.total, 0);
  const inHand = () => players.filter(p => p.inHand);
  let lastPreflopRaiser = null;

  // One betting round. `first` is the index (in `players`) of the first to act.
  function bettingRound(streetName, first) {
    let currentBet = Math.max(...players.map(p => p.street));
    let minRaise = bb;
    let raises = 0; // raises this street (preflop, the blinds don't count)
    let lastBettor = null;
    let pending = [];
    for (let k = 0; k < players.length; k++) pending.push(players[(first + k) % players.length]);
    while (pending.length) {
      const p = pending.shift();
      if (!p.inHand || p.allIn) continue;
      if (inHand().length === 1) break;
      const toCall = currentBet - p.street;
      const othersCanAct = players.some(o => o !== p && o.inHand && !o.allIn);
      if (!othersCanAct && toCall <= 0) continue;
      const ctx = {
        streetName,
        toCall,
        currentBet,
        minRaise,
        raises,
        pot: potTotal(),
        board,
        bb,
        opponents: inHand().length - 1,
        seated: players.length,
        aggressor: streetName === 'flop' && lastPreflopRaiser === p,
        facingCbet: streetName === 'flop' && lastBettor && lastBettor === lastPreflopRaiser && raises === 1,
        othersCanAct,
        rand,
      };
      const act = streetName === 'preflop' ? decidePreflop(p, ctx) : decidePostflop(p, ctx);
      if (act.type === 'fold' && toCall <= 0) act.type = 'check';
      if (act.type === 'raise' && !othersCanAct) act.type = 'call';
      if (act.type === 'fold') {
        p.inHand = false;
        lines.push(`${p.name}: folds`);
      } else if (act.type === 'check') {
        lines.push(`${p.name}: checks`);
      } else if (act.type === 'call') {
        const a = put(p, toCall);
        p.street += a;
        lines.push(p.allIn ? `${p.name}: ALLIN ${fmt(a)}` : `${p.name}: calls ${fmt(a)}`);
      } else {
        // bet or raise to act.to (a street total)
        let to = Math.max(Math.round(act.to), currentBet + minRaise);
        if (to - p.street >= p.stack * 0.85) to = p.street + p.stack; // close to all-in: just shove
        const a = put(p, to - p.street);
        p.street += a;
        if (p.street <= currentBet) {
          lines.push(`${p.name}: ALLIN ${fmt(a)}`); // all-in for no more than a call
          continue;
        }
        if (p.allIn) lines.push(`${p.name}: ALLIN ${fmt(a)}`);
        else if (currentBet === 0) lines.push(`${p.name}: bets ${fmt(a)}`);
        else lines.push(`${p.name}: raises ${fmt(p.street - currentBet)} to ${fmt(p.street)}`);
        minRaise = Math.max(minRaise, p.street - currentBet);
        currentBet = p.street;
        raises++;
        lastBettor = p;
        if (streetName === 'preflop') lastPreflopRaiser = p;
        const at = players.indexOf(p);
        pending = [];
        for (let k = 1; k < players.length; k++) pending.push(players[(at + k) % players.length]);
      }
    }
    // An uncalled bet goes back to whoever made it.
    const sorted = [...players].sort((a, b) => b.street - a.street);
    const excess = sorted[0].street - (sorted[1] ? sorted[1].street : 0);
    if (excess > 0) {
      const p = sorted[0];
      p.street -= excess;
      p.total -= excess;
      p.stack += excess;
      if (p.stack > 0) p.allIn = false;
      lines.push(`${p.name}: RETURN ${fmt(excess)}`);
    }
    players.forEach(p => (p.street = 0));
  }

  const preflopFirst = headsUp ? 1 : 2 % players.length;
  bettingRound('preflop', preflopFirst);
  const streets = [
    ['flop', 3],
    ['turn', 1],
    ['river', 1],
  ];
  let ranOut = false;
  for (const [name, count] of streets) {
    if (inHand().length < 2) break;
    const before = board.join(' ');
    for (let i = 0; i < count; i++) board.push(deck.pop());
    if (name === 'flop') lines.push(`*** FLOP *** [${board.join(' ')}]`);
    else lines.push(`*** ${name.toUpperCase()} *** [${before}] [${board[board.length - 1]}]`);
    const canAct = inHand().filter(p => !p.allIn).length;
    if (canAct >= 2) bettingRound(name, 0);
    else ranOut = true;
  }

  // Showdown and pots.
  lines.push('*** SHOWDOWN ***');
  const live = inHand();
  const pot = potTotal();
  if (live.length === 1) {
    live[0].stack += pot;
    lines.push(`${live[0].name} collected ${fmt(pot)} from pot`);
  } else {
    const evals = new Map(live.map(p => [p, bestHand(p.cards, board)]));
    // Main pot and side pots, by how much each remaining player put in.
    const levels = [...new Set(live.map(p => p.total))].sort((a, b) => a - b);
    const pots = [];
    let prev = 0;
    levels.forEach((lvl, i) => {
      let amount = players.reduce((t, p) => t + Math.min(p.total, lvl) - Math.min(p.total, prev), 0);
      if (i === levels.length - 1) amount += players.reduce((t, p) => t + Math.max(0, p.total - lvl), 0);
      pots.push({ amount, eligible: live.filter(p => p.total >= lvl) });
      prev = lvl;
    });
    const winners = new Set();
    const collected = []; // [player, amount, pot label]
    pots.forEach(({ amount, eligible }, k) => {
      let best = [];
      eligible.forEach(p => {
        const c = best.length ? compareEval(evals.get(p), evals.get(best[0])) : 1;
        if (c > 0) best = [p];
        else if (c === 0) best.push(p);
      });
      const share = Math.floor(amount / best.length);
      best.forEach((p, j) => {
        const won = share + (j === 0 ? amount - share * best.length : 0); // any odd chip to the first winner
        collected.push([p, won, pots.length === 1 ? 'pot' : k === 0 ? 'main pot' : 'side pot']);
        p.stack += won;
        winners.add(p);
      });
    });
    const mucked = [];
    live.forEach(p => {
      if (winners.has(p) || ranOut || rand() < 0.5)
        lines.push(`${p.name}: shows [${p.cards.join(' ')}] (${evals.get(p).name})`);
      else mucked.push(p);
    });
    collected.forEach(([p, won, label]) => lines.push(`${p.name} collected ${fmt(won)} from ${label}`));
    mucked.forEach(p => lines.push(`${p.name}: mucks hand`));
  }
  lines.push('*** SUMMARY ***', `Total pot ${fmt(pot)}`, `Board [ ${board.join(' ')} ]`);
  players.forEach(p => (p.ref.stack = p.stack));
  return lines.join('\n');
}

// ---------- Decisions ----------
// Preflop seat factor: later seats open wider, as real players do.
function seatFactor(p, ctx) {
  const d = p.fromButton;
  if (d === 0) return 1.7;
  if (d === 1) return 1.3;
  if (d === 2) return 1.05;
  if (d === 3) return 0.85;
  if (d >= ctx.seated - 2) return 1.3; // the blinds (only the small blind ever opens)
  return 0.7;
}

function decidePreflop(p, ctx) {
  const { rand, toCall, currentBet, bb, raises, pot } = ctx;
  const s = preflopPercentile(p.cards) + (rand() - 0.5) * 0.04;
  const st = p.style;
  const stackBB = (p.stack + p.street) / bb;
  const callIsAllIn = toCall >= p.stack;
  const odds = toCall / (pot + toCall);
  // Facing a bet that would put this player all-in (or nearly): call with a range that widens
  // with better pot odds.
  if (toCall > 0 && (callIsAllIn || toCall > p.stack * 0.5)) {
    const base = raises >= 2 ? 0.06 : 0.12;
    const widen = odds > 0.4 ? 2.5 : odds > 0.3 ? 1.5 : 1;
    return s < base * widen + st.sticky * 0.3 ? { type: 'call' } : { type: 'fold' };
  }
  // Short stacks push or fold.
  if (stackBB <= 12) {
    const pushPct = (stackBB <= 5 ? 0.55 : stackBB <= 8 ? 0.35 : 0.22) * seatFactor(p, ctx);
    if (raises === 0 && s < pushPct) return { type: 'raise', to: p.street + p.stack };
    if (raises >= 1 && s < 0.07) return { type: 'raise', to: p.street + p.stack };
    return toCall === 0 ? { type: 'check' } : { type: 'fold' };
  }
  if (raises === 0) {
    const openPct = st.open * seatFactor(p, ctx);
    if (s < openPct)
      return { type: 'raise', to: Math.max(currentBet * 2, Math.round(bb * (2 + rand() * 0.5))) + pot / 8 };
    if (toCall === 0) return { type: 'check' };
    if (s < openPct + st.limp) return { type: 'call' };
    return { type: 'fold' };
  }
  if (raises === 1) {
    const bluff = s > 0.3 && s < 0.55 && rand() < st.threeBet * 0.25;
    if (s < st.threeBet || bluff) {
      const mini = st.mini3b && rand() < st.mini3b;
      return { type: 'raise', to: currentBet * (mini ? 2 : p.fromButton <= 1 ? 3 : 3.6) };
    }
    const bigBlindBonus = p.fromButton === ctx.seated - 2 ? 0.08 : 0; // closing the action, already half in
    if (s < st.threeBet + st.call + bigBlindBonus + st.sticky * 0.2) return { type: 'call' };
    return { type: 'fold' };
  }
  if (raises === 2) {
    if (st.stubborn && isDominatedOffsuit(p.cards) && rand() < st.stubborn) return { type: 'call' };
    if (s < 0.025) return { type: 'raise', to: currentBet * 2.3 };
    if (s < 0.025 + 0.07 * (1.4 - st.fold) + st.sticky * 0.1) return { type: 'call' };
    return { type: 'fold' };
  }
  if (s < 0.02) return { type: 'raise', to: p.street + p.stack };
  return s < 0.035 ? { type: 'call' } : { type: 'fold' };
}

function decidePostflop(p, ctx) {
  const { rand, toCall, currentBet, pot, board, bb, opponents, streetName } = ctx;
  const st = p.style;
  const s = postflopStrength(p.cards, board) + (rand() - 0.5) * 0.08;
  const multiway = opponents > 1 ? 0.6 : 1;
  const sizing = (lo, hi) => Math.max(bb, Math.round((pot * (lo + rand() * (hi - lo))) / 5) * 5);
  const medium = s >= 0.3 && s < 0.5;
  if (st.overplay && medium && rand() < st.overplay) {
    if (toCall === 0 && streetName === 'river') return { type: 'raise', to: sizing(0.65, 0.9) };
    if (toCall > 0 && streetName !== 'river' && ctx.raises === 1 && toCall < 0.5 * (pot - toCall))
      return { type: 'raise', to: currentBet * 2 };
  }
  if (toCall === 0) {
    let bet;
    if (s >= 0.7) bet = 0.55 + 0.35 * st.aggr;
    else if (ctx.aggressor) bet = st.cbet * (s >= 0.4 ? 1.1 : 0.85);
    else if (s >= 0.45) bet = 0.7 * st.aggr;
    else bet = st.bluff * (streetName === 'flop' ? 1.5 : 2.2);
    return rand() < bet * multiway ? { type: 'raise', to: sizing(0.33, 0.75) } : { type: 'check' };
  }
  const odds = toCall / (pot + toCall);
  if (ctx.raises <= 2 && ctx.othersCanAct) {
    if (s >= 0.74 && rand() < 0.3 + 0.35 * st.aggr) return { type: 'raise', to: currentBet * (2.6 + rand() * 0.6) };
    if (s < 0.3 && ctx.raises === 1 && rand() < st.bluff * 0.6) return { type: 'raise', to: currentBet * 3 };
  }
  if (st.curious && s >= 0.18 && s < 0.45 && odds > 0.2 && rand() < st.curious) {
    return { type: 'call' };
  }
  const riverSticky = streetName === 'river' ? st.sticky : st.sticky * 0.4;
  let threshold =
    (streetName === 'flop' ? 0.24 : streetName === 'turn' ? 0.32 : 0.38) +
    odds * 0.8 +
    (st.fold - 0.45) * 0.7 -
    riverSticky;
  if (ctx.facingCbet) threshold += (st.fold - 0.48) * 0.3;
  if (toCall >= p.stack) threshold += 0.08;
  return s > threshold ? { type: 'call' } : { type: 'fold' };
}
