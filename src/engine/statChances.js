// ---------- Stat chances: when a hand counts toward 3-bet, c-bet and fold to c-bet ----------
// Each check returns null when the hand isn't a chance at all, or { took, index } when it is:
// `took` says whether Hero made the play the stat measures, `index` is Hero's deciding action on
// that street. Kept apart from computeStats so the rules can be tested and explained one by one.

// Chips Hero put in on one street up to (not including) `upTo`: blinds and calls add their
// amount, a bet its amount, a raise sets the street total to its "to" figure.
function heroStreetContrib(acts, upTo) {
  let total = 0;
  for (let i = 0; i < upTo; i++) {
    const a = acts[i];
    if (a.player !== 'Hero') continue;
    if (a.action === 'raise') total = a.to;
    else if (a.amount > 0) total += a.amount;
  }
  return total;
}

// Hero's chips still behind (not yet in the pot) just before action `index` on `street`.
// Null when the seat list didn't give Hero's starting stack.
export function heroChipsBehind(h, street, index) {
  if (!(h.heroStartStack > 0)) return null;
  const order = ['preflop', 'flop', 'turn', 'river'];
  let spent = (h.antes && h.antes.Hero) || 0;
  for (const st of order) {
    const acts = h.streets[st] || [];
    if (st === street) {
      spent += heroStreetContrib(acts, index);
      break;
    }
    spent += heroStreetContrib(acts, acts.length);
  }
  return h.heroStartStack - spent;
}

// True when Hero is all-in by the end of the preflop betting: an all-in action, or no chips left.
export function heroAllInPreflop(h) {
  const pre = h.streets.preflop;
  if (pre.some(a => a.player === 'Hero' && a.allin)) return true;
  const behind = heroChipsBehind(h, 'flop', 0);
  return behind !== null && behind <= 0;
}

// 3-bet chance: someone else made the first raise and Hero's next action came while facing that
// one raise only, with enough chips to re-raise. Not a chance when Hero had already folded, when a
// second raise came before Hero acted (that is a 4-bet spot), when the open was all-in, or when
// calling the open would already put Hero all-in. A limp followed by a re-raise still counts.
export function threeBetChance(h) {
  const pre = h.streets.preflop;
  const openIdx = pre.findIndex(a => a.action === 'raise');
  if (openIdx === -1) return null;
  const open = pre[openIdx];
  if (open.player === 'Hero' || open.allin) return null;
  if (pre.slice(0, openIdx).some(a => a.player === 'Hero' && a.action === 'fold')) return null;
  const heroIdx = pre.findIndex((a, i) => i > openIdx && a.player === 'Hero');
  if (heroIdx === -1) return null;
  if (pre.slice(openIdx + 1, heroIdx).some(a => a.action === 'raise')) return null;
  const behind = heroChipsBehind(h, 'preflop', heroIdx);
  const alreadyIn = heroStreetContrib(pre, heroIdx);
  if (behind !== null && behind + alreadyIn <= open.to) return null;
  return { took: pre[heroIdx].action === 'raise', index: heroIdx };
}

// C-bet chance: Hero made the last raise before the flop, wasn't all-in, and the flop was checked
// to Hero (nobody bet before Hero's first flop action).
export function cbetChance(h) {
  const pre = h.streets.preflop;
  const raises = pre.filter(a => a.action === 'raise');
  const last = raises[raises.length - 1];
  if (!last || last.player !== 'Hero') return null;
  if (!h.board.flop.length || h.heroFoldedOnStreet === 'preflop') return null;
  if (heroAllInPreflop(h)) return null;
  const flop = h.streets.flop;
  const heroIdx = flop.findIndex(a => a.player === 'Hero');
  if (heroIdx === -1) return null;
  if (flop.slice(0, heroIdx).some(a => a.action === 'bet' || a.action === 'raise')) return null;
  return { took: flop[heroIdx].action === 'bet', index: heroIdx };
}

// Fold to c-bet chance: someone else made the last raise before the flop, Hero saw the flop with
// chips behind, the first flop bet came from that raiser, and nobody raised it before Hero acted.
export function foldToCbetChance(h) {
  const pre = h.streets.preflop;
  const raises = pre.filter(a => a.action === 'raise');
  const last = raises[raises.length - 1];
  if (!last || last.player === 'Hero') return null;
  if (!h.board.flop.length || h.heroFoldedOnStreet === 'preflop') return null;
  if (heroAllInPreflop(h)) return null;
  const flop = h.streets.flop;
  const betIdx = flop.findIndex(a => a.action === 'bet');
  if (betIdx === -1 || flop[betIdx].player !== last.player) return null;
  const heroIdx = flop.findIndex((a, i) => i > betIdx && a.player === 'Hero');
  if (heroIdx === -1) return null;
  if (flop.slice(betIdx + 1, heroIdx).some(a => a.action === 'raise')) return null;
  return { took: flop[heroIdx].action === 'fold', index: heroIdx };
}
