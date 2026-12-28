// ---------- Leak tracker: what one decision cost ----------
// "Measured cost vs folding": the bb Hero collected at the end of the hand, minus the bb Hero put
// in from this decision onward (net of any uncalled bet handed back). Folding at that moment is
// always worth 0 from there on, so a negative figure means the choice lost money compared with
// folding, and a positive one means it made money.
//
// This deliberately ignores the hand's net result. Money Hero put in before the decision was
// already spent whatever Hero chose, so counting it would blame the decision for earlier ones.
// It does not prove the choice was best (raising might have beaten calling), and it is not yet
// adjusted for all-in luck: that comes in a later step.

const STREETS = ['preflop', 'flop', 'turn', 'river'];

// Chips each of Hero's actions added to the pot, in hand order, as
// [{ street, index, chips }]. A raise's "to" figure is a street total, so only the increase
// over what Hero already had in on that street counts.
function heroContributions(hand) {
  const out = [];
  for (const street of STREETS) {
    let streetTotal = 0;
    (hand.streets[street] || []).forEach((a, index) => {
      if (a.player !== 'Hero') return;
      let chips = 0;
      if (a.action === 'raise') {
        chips = a.to - streetTotal;
        streetTotal = a.to;
      } else if (a.amount > 0) {
        chips = a.amount;
        streetTotal += a.amount;
      }
      if (chips > 0) out.push({ street, index, chips });
    });
  }
  return out;
}

function isAtOrAfter(c, street, index) {
  const s = STREETS.indexOf(c.street);
  const d = STREETS.indexOf(street);
  return s > d || (s === d && c.index >= index);
}

// Chips handed back to Hero (CoinPoker's "Hero: RETURN x" lines). The parser takes them off
// heroInvested, so they are what's left after the antes and actions are added up.
function heroReturned(hand, contributions) {
  const ante = (hand.antes && hand.antes.Hero) || 0;
  const putIn = ante + contributions.reduce((sum, c) => sum + c.chips, 0);
  return Math.max(0, putIn - hand.heroInvested);
}

// The cost of Hero's action at hand.streets[street][index], in chips and bb.
// Returns null when that action isn't Hero's or the hand has no big blind to measure in.
//
// Returned chips always belong to Hero's last bet or raise, which is never earlier than the
// decision being measured, so all of them come off the "put in from here" figure.
export function decisionCost(hand, street, index) {
  const action = hand.streets[street] && hand.streets[street][index];
  if (!action || action.player !== 'Hero' || !(hand.bb > 0)) return null;
  const contributions = heroContributions(hand);
  const fromHere = contributions.filter(c => isAtOrAfter(c, street, index)).reduce((sum, c) => sum + c.chips, 0);
  const putInFromHere = Math.max(0, fromHere - heroReturned(hand, contributions));
  const collected = hand.summary.heroResult;
  const chips = collected - putInFromHere;
  return { chips, bb: chips / hand.bb, collectedBB: collected / hand.bb, putInBB: putInFromHere / hand.bb };
}

// Cost reported as a rate so periods of different length compare: positive means bb lost per
// 100 hands. `totalBB` is the summed decision results (negative when they lost), `hands` every
// hand played in the period, not just the spots.
export function costPer100(totalBB, hands) {
  if (!(hands > 0)) return null;
  return (-100 * totalBB) / hands;
}
