// Plain-language descriptions of each stat on the stat cards, shown when a card is clicked.
// Each one says what the letters stand for, exactly how this app counts it (matching engine/stats.js),
// and how to read a high or low number. Keep them in step with stats.js if a definition changes.

export const STAT_INFO = {
  vpip: {
    name: 'VPIP (Voluntarily Put money In Pot)',
    counts:
      'Of all your hands, the share where you chose to call or raise before the flop. Posting a blind does not count; ' +
      'calling or raising from the blind does.',
    reading:
      'How many hands you play. High means loose (many hands), low means tight. Compare it with PFR: a big gap ' +
      'between the two means you call a lot instead of raising.',
  },
  pfr: {
    name: 'PFR (Pre-Flop Raise)',
    counts: 'Of all your hands, the share where you raised before the flop at least once.',
    reading:
      'How often you play hands aggressively. It is always at or below VPIP. PFR close to VPIP is usually a good sign: ' +
      'you come in raising rather than calling.',
  },
  threeBet: {
    name: '3-bet (re-raise before the flop)',
    counts:
      'Of the times someone else raised first before the flop and it was your turn facing that one raise, with ' +
      'enough chips to re-raise, the share where you re-raised. Hands you folded before the raise, spots where a ' +
      'second raise came first, and opens you could only call all-in do not count. (The blinds are the first bet, ' +
      'the open raise the second, so a re-raise is the third: a 3-bet.)',
    reading:
      'Too low and opponents can open freely against you; too high and you are putting chips in with weak hands. ' +
      'Short stacks usually 3-bet by going all-in.',
  },
  foldToThreeBet: {
    name: 'Fold to 3-bet',
    counts: 'Of the times you raised first, someone re-raised you and it was your turn, the share where you folded.',
    reading:
      'High means opponents can re-raise you off your opens too easily; low means you may be continuing with hands ' +
      'that are not strong enough.',
  },
  cbet: {
    name: 'C-bet (continuation bet)',
    counts:
      'Of the times you made the last raise before the flop, still had chips, and the flop was checked to you (or ' +
      'you acted first), the share where you bet, continuing the aggression.',
    reading:
      'A c-bet often wins the pot because most flops miss most hands. Too low gives free cards; too high means ' +
      'betting boards that hit your opponent.',
  },
  foldToCbet: {
    name: 'Fold to c-bet (fold to a continuation bet)',
    counts:
      'Of the times someone else made the last raise before the flop, you saw the flop with chips behind, and that ' +
      'raiser made the first flop bet with no raise before your turn, the share where you folded.',
    reading: 'High means you give up too easily after calling; low means you may be chasing with weak hands.',
  },
  checkRaise: {
    name: 'Check-raise',
    counts:
      'On the flop, turn and river: of the times you checked, someone bet and it came back to you, the share where ' +
      'you raised.',
    reading:
      'A strong, aggressive play used with good hands and some bluffs. Near zero makes your checks easy to bet ' +
      'into; very high is usually too loose.',
  },
  wtsd: {
    name: 'WTSD (Went To ShowDown)',
    counts:
      'Of the hands where you saw the flop, the share where you went all the way to showdown (cards turned over at ' +
      'the end).',
    reading:
      'High means you call down a lot and may be paying off strong hands; low means you may be folding too often ' +
      'after the flop. Read it together with W$SD.',
  },
  wsd: {
    name: 'W$SD (Won money at ShowDown)',
    counts:
      'Of the hands where you saw the flop and reached showdown, the share where you finished the hand ahead (won more ' +
      'than you put in).',
    reading:
      'High means you get to showdown mostly with good hands. A high WTSD with a low W$SD usually means calling ' +
      'down too light.',
  },
  aggressionFactor: {
    name: 'Aggression factor',
    counts:
      'After the flop only: your bets and raises divided by your calls. "∞" means you bet or raised but never ' +
      'called; "n/a" means neither happened.',
    reading:
      'Above 1 means you bet and raise more than you call. Around 2 to 3 is common for a solid player; well below 1 ' +
      'is passive. It has no target here.',
  },
};

// The description for a stat key, or null for an unknown key.
export function statInfo(key) {
  return STAT_INFO[key] || null;
}
