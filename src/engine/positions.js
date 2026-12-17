export function isHyperName(name) {
  return /\[hyper\]/i.test(name || '');
}

// ---------- Table position (UTG/HJ/CO/BTN/SB/BB) ----------
// Standard tracker-style labels by number of players ACTUALLY seated in a given hand
// (a table can lose players to elimination mid-tournament, so this is per-hand, not
// per-maxSeats), listed starting from the seat right after the button and wrapping
// around to the button itself last: [..., BTN].
export const POSITION_LABELS_BY_SIZE = {
  1: ['BTN'],
  2: ['BB', 'BTN'],
  3: ['SB', 'BB', 'BTN'],
  4: ['SB', 'BB', 'CO', 'BTN'],
  5: ['SB', 'BB', 'UTG', 'CO', 'BTN'],
  6: ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN'],
  7: ['SB', 'BB', 'UTG', 'UTG+1', 'HJ', 'CO', 'BTN'],
  8: ['SB', 'BB', 'UTG', 'UTG+1', 'MP', 'HJ', 'CO', 'BTN'],
  9: ['SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'HJ', 'CO', 'BTN'],
  10: ['SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'MP+1', 'HJ', 'CO', 'BTN'],
};
export function positionLabelsForSize(n) {
  if (POSITION_LABELS_BY_SIZE[n]) return POSITION_LABELS_BY_SIZE[n];
  // Beyond 10-max (rare): pad extra early seats as further UTG+k rather than guessing new names.
  const base = POSITION_LABELS_BY_SIZE[10].slice();
  let k = 3;
  while (base.length < n) {
    base.splice(2, 0, 'UTG+' + k);
    k++;
  }
  return base;
}
// Returns a Map<playerName, positionLabel> for the players actually seated in this hand.
export function computeHandPositions(hand) {
  const positions = new Map();
  if (!hand.seats.length || hand.buttonSeat === null) return positions;
  const sorted = hand.seats.slice().sort((a, b) => a.num - b.num);
  const n = sorted.length;
  const btnIdx = sorted.findIndex(s => s.num === hand.buttonSeat);
  if (btnIdx === -1) return positions;
  const labels = positionLabelsForSize(n);
  for (let i = 0; i < n; i++) {
    const seat = sorted[(btnIdx + 1 + i) % n];
    positions.set(seat.name, labels[i]);
  }
  return positions;
}

// Order of action after the flop: Map<name, index>, 0 acts first. It starts with the seat after the
// button and ends with the button (heads-up, the big blind acts first and the button last).
export function postflopOrder(hand) {
  const order = new Map();
  if (!hand.seats || !hand.seats.length || hand.buttonSeat === null || hand.buttonSeat === undefined) return order;
  const sorted = hand.seats.slice().sort((a, b) => a.num - b.num);
  const btnIdx = sorted.findIndex(s => s.num === hand.buttonSeat);
  if (btnIdx === -1) return order;
  for (let i = 0; i < sorted.length; i++) order.set(sorted[(btnIdx + 1 + i) % sorted.length].name, i);
  return order;
}

// True when `player` acts after every one of `others` after the flop (has position on them), false
// when any of them acts later, null when the seats aren't known.
export function hasPositionOn(hand, player, others) {
  const order = postflopOrder(hand);
  if (!order.has(player) || !others.length || others.some(o => !order.has(o))) return null;
  return others.every(o => order.get(o) < order.get(player));
}

// ---------- Seat names explained (Settings > Ranges table picture) ----------
// Full name and a plain-language note for each position label.
export const POSITION_INFO = {
  UTG: {
    name: 'Under the Gun',
    note: 'First to act before the flop, with everyone else still to act behind you, so it is the tightest seat to open from.',
  },
  'UTG+1': { name: 'one seat after Under the Gun', note: 'An early seat: many players still to act, so open tight.' },
  'UTG+2': { name: 'two seats after Under the Gun', note: 'An early seat: many players still to act, so open tight.' },
  MP: { name: 'Middle Position', note: 'The middle of the table: open a little wider than the early seats.' },
  'MP+1': {
    name: 'one seat after Middle Position',
    note: 'The middle of the table: open a little wider than the early seats.',
  },
  HJ: {
    name: 'Hijack',
    note: 'Two seats before the button. Raising first here "hijacks" the pot from the late seats; open fairly wide.',
  },
  CO: {
    name: 'Cutoff',
    note: 'One seat before the button. Raising first "cuts off" the button; a late seat, so open wide.',
  },
  BTN: {
    name: 'Button (the dealer)',
    note: 'Acts last on every street after the flop, the best seat at the table, so it opens the widest.',
  },
  SB: {
    name: 'Small Blind',
    note: 'Puts in half a blind before the deal. Acts just before the big blind before the flop, but first on every later street, which makes it the hardest seat to play.',
  },
  BB: {
    name: 'Big Blind',
    note: 'Puts in a full blind before the deal and acts last before the flop. It never opens; it defends against raises with many hands because it already has chips in.',
  },
};

// The seats of a table of `seated` players going clockwise from the button, each with its label
// and when it acts before the flop (1 = first). Before the flop action starts left of the big blind
// and ends with the blinds; heads-up, the button acts first.
export function tableSeats(seated) {
  const labels = positionLabelsForSize(seated); // SB, BB, ..., BTN
  const clockwise = [labels[labels.length - 1], ...labels.slice(0, -1)];
  const preflopOrder = seated === 2 ? ['BTN', 'BB'] : [...labels.slice(2), 'SB', 'BB'];
  return clockwise.map(label => ({ label, actsPreflop: preflopOrder.indexOf(label) + 1 }));
}
