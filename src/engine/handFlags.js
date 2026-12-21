// ---------- What each flag on a hand refers to ----------
// The review flags (computeStats' raw lists and engine/moreFlags.js) say a hand is worth a look.
// This says which of Hero's actions each flag is about (street and its place in that street's
// actions) and why, in a sentence, so the hand table and the hand's detail can show the flag next
// to the action itself. Like every flag, these are review prompts, not verdicts.

import { computeStats } from './stats.js';
import { bestHand } from './cards.js';
import { textureWords } from './handCategories.js';

const STREET_WORD = { preflop: 'before the flop', flop: 'on the flop', turn: 'on the turn', river: 'on the river' };

function boardOn(hand, street) {
  if (street === 'flop') return hand.board.flop;
  if (street === 'turn') return [...hand.board.flop, hand.board.turn];
  if (street === 'river') return [...hand.board.flop, hand.board.turn, hand.board.river];
  return [];
}

function madeHand(hand, street) {
  const ev = hand.heroCards ? bestHand(hand.heroCards, boardOn(hand, street)) : null;
  return ev ? ev.name.toLowerCase() : 'a strong hand';
}

// The preflop action that put Hero's stack in: their last raise or call before the flop, or the blind
// they posted if that alone put them all-in.
function commitIndex(hand) {
  const acts = hand.streets.preflop;
  for (let i = acts.length - 1; i >= 0; i--) {
    if (acts[i].player === 'Hero' && (acts[i].action === 'raise' || acts[i].action === 'call')) return i;
  }
  // All in just by posting a blind: point at the post.
  const post = acts.findIndex(a => a.player === 'Hero' && a.action === 'post');
  return post === -1 ? null : post;
}

// Every flag on this hand, in the order its actions happened. Each is
// { key, street, index, label, tag, tone, why }: key matches the hand table's filter of the same flag,
// index is the action's position in hand.streets[street] (null if it isn't one action), label is
// the short name for the hand table's row (e.g. "missed value?"), tag adds the street for the hand's
// detail ("missed value? · river"), tone is the tag's colour (flag, win or info), why is the sentence.
const RANK_WORD = { 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9' };
const HIGH_RANK_WORD = { 10: 'ten', 11: 'jack', 12: 'queen', 13: 'king', 14: 'ace' };

export function handFlags(hand) {
  const raw = computeStats([hand]).raw;
  const out = [];
  const add = (key, f, tag, tone, why) =>
    out.push({ key, street: f.street, index: f.index ?? null, label: tag, tag: tag + ' · ' + f.street, tone, why });

  raw.bigCalls.forEach(f =>
    add(
      'flagged',
      f,
      'expensive call',
      'flag',
      'You called ' +
        STREET_WORD[f.street] +
        ' at a price that needed ' +
        f.equityNeeded +
        '% equity to break even' +
        (f.equity !== null && f.equity !== undefined
          ? ', and had about ' +
            f.equity +
            '% against their estimated range: close to the price, or below it. Was the call worth it?'
          : '. Did your hand have that much against what they were likely to hold?'),
    ),
  );
  raw.weakContinues.forEach(f =>
    add(
      'weak',
      f,
      'weak call',
      'flag',
      'You called ' +
        STREET_WORD[f.street] +
        ' holding ' +
        f.handClass.toLowerCase() +
        ', below the second-highest board card, at a price needing ' +
        f.equityNeeded +
        '% that your ' +
        f.outs +
        ' rough outs don’t cover' +
        (f.oop ? ', out of position (acting first on later streets makes the call harder to realise)' : '') +
        '. Worth checking whether a fold was better.',
    ),
  );
  raw.belowPrice.forEach(f =>
    add(
      'belowprice',
      f,
      'call below price',
      'flag',
      'You called ' +
        STREET_WORD[f.street] +
        (f.vsAllIn ? ' against an all-in' : '') +
        ' needing ' +
        f.equityNeeded +
        '% equity, and had about ' +
        f.equity +
        '% against their estimated range (an estimate from the range charts, not their actual cards). ' +
        'Was folding better?',
    ),
  );
  raw.weakTopPairs.forEach(f =>
    add(
      'weaktop',
      f,
      'weak top pair',
      'flag',
      'You called ' +
        STREET_WORD[f.street] +
        ' with top pair and a weak kicker (' +
        RANK_WORD[f.kicker] +
        ')' +
        ', ' +
        [
          f.multiway ? 'against ' + f.opponents + ' opponents' : '',
          f.offSuit ? 'on a board with three or more of a suit you don’t hold' : '',
          f.oop ? 'out of position' : '',
        ]
          .filter(Boolean)
          .join(', ') +
        '. Players who bet here often have a better kicker, a flush or more. Was folding better?',
    ),
  );
  raw.calledThreeBets.forEach(f =>
    add(
      'dom3b',
      f,
      'called 3-bet',
      'flag',
      'You called a re-raise with an offsuit hand that a re-raising range often dominates (it shares your high card ' +
        'with a better kicker)' +
        [
          f.short ? ', with only ' + f.stackBB + 'bb' : '',
          f.squeezeBehind
            ? ', with ' + f.squeezeBehind + ' player' + (f.squeezeBehind > 1 ? 's' : '') + ' still to act behind'
            : '',
          f.oop ? ', out of position' : '',
        ].join('') +
        '. Hands like this usually belong in the folding part of your range against a 3-bet.',
    ),
  );
  raw.smallIsoRaises.forEach(f =>
    add(
      'isosize',
      f,
      'small iso raise',
      'flag',
      'You raised to ' +
        f.sizeBB +
        'bb over ' +
        (f.limpers === 1 ? 'a limper' : f.limpers + ' limpers') +
        (f.oop ? ', and will be out of position after the flop' : '') +
        '. About ' +
        f.targetBB +
        'bb or more wins the pot more often straight away and keeps it heads-up.',
    ),
  );
  raw.cheapFolds.forEach(f =>
    add(
      'cheapfold',
      f,
      'cheap fold',
      'win',
      'You folded ' +
        STREET_WORD[f.street] +
        ' when calling needed only ' +
        f.equityNeeded +
        '% equity' +
        (f.equity !== null && f.equity !== undefined
          ? ', and your estimated equity against their range was about ' + f.equity + '%. Was the fold too tight?'
          : f.street === 'river'
            ? '. Could they have been bluffing often enough to make a call pay?'
            : '. Did you have enough outs to continue?'),
    ),
  );
  raw.sbFlats.forEach(f =>
    add(
      'sbflat',
      f,
      'SB flat call',
      'flag',
      'You called an open from the small blind. You’ll be out of position for the whole hand' +
        (f.squeezeBehind ? ', and the big blind can still re-raise behind you' : '') +
        (f.callers ? ', in a pot that’s already multiway' : '') +
        '. From the small blind, re-raising or folding is usually better than calling' +
        (f.worth3bet ? ', and this hand is worth a re-raise.' : '.'),
    ),
  );
  raw.threeBetOppsMissed.forEach(f =>
    add(
      'missed3b',
      f,
      '3-bet spot?',
      'win',
      'You called an open raise with a hand that often re-raises here, as value or as a bluff. A prompt, not a verdict.',
    ),
  );
  raw.preflopRaces.forEach(r =>
    r.matchups.forEach(m =>
      add(
        'race',
        { street: 'preflop', index: commitIndex(hand) },
        m.type === 'flip' ? 'coin flip' : 'pair vs bigger pair',
        'info',
        m.type === 'flip'
          ? 'Your stack went in before the flop as a coin flip (about 50/50) against ' +
              m.villain +
              '. Was the flip needed at this stack depth?'
          : 'Your stack went in before the flop with a pair against ' +
              m.villain +
              '’s bigger pair (about 20% to win). Was getting it in here needed?',
      ),
    ),
  );
  raw.missedValue.forEach(f =>
    add(
      'missedvalue',
      f,
      'missed value?',
      'flag',
      f.kind === 'checked'
        ? 'You checked the river holding ' + madeHand(hand, 'river') + '. A bet could have been called by worse hands.'
        : 'You bet only ' +
            f.pct +
            '% of the pot on the river holding ' +
            madeHand(hand, 'river') +
            '. A bigger bet could have won more.',
    ),
  );
  raw.protection.forEach(f =>
    add(
      'protect',
      f,
      'small bet, pair',
      'flag',
      'You bet ' +
        f.pct +
        '% of the pot ' +
        STREET_WORD[f.street] +
        ' with one pair on a ' +
        textureWords(f) +
        ' board' +
        (f.spr < 5 ? ', with an SPR of ' + f.spr + ' (your stack is under 5 pots)' : '') +
        '. Draws and worse pairs call cheaply. A bet of 55–75% charges them and builds the pot. Was a bigger bet better?',
    ),
  );
  (raw.checkedTopPairs || []).forEach(f =>
    add(
      'checktp',
      f,
      'checked top pair',
      'flag',
      'You raised before the flop, then checked ' +
        (f.overpair
          ? 'an overpair'
          : 'top pair with ' + (f.kicker === 14 ? 'an ' : 'a ') + HIGH_RANK_WORD[f.kicker] + ' kicker') +
        ' on a ' +
        textureWords(f) +
        ' flop' +
        (f.opponents > 1 ? ' against ' + f.opponents + ' opponents' : '') +
        (f.spr !== null && f.spr < 5 ? ', with an SPR of ' + f.spr + ' (your stack is under 5 pots)' : '') +
        '. Checking gives every draw a free card and skips a street of value from worse pairs. ' +
        'A bet of about 33–50% of the pot charges them' +
        (f.spr !== null && f.spr < 5 ? ' and sets up getting all-in by the river' : '') +
        '. Was betting better?',
    ),
  );
  raw.riverDowngrades.forEach(f =>
    add(
      'downgrade',
      f,
      'hand got worse',
      'flag',
      'Your top pair on the turn got worse on the river (' +
        [f.overcard ? 'an overcard landed' : '', f.drawsIn ? 'a flush or straight draw got there' : '']
          .filter(Boolean)
          .join(', and ') +
        '), and you still bet ' +
        f.pct +
        '% of the pot. Worse hands mostly fold and better ones call. Would checking have been better?',
    ),
  );
  raw.thinValue.forEach(f =>
    add(
      'thinvalue',
      f,
      'thin value',
      'flag',
      'You bet one pair on the river after an opponent called the flop and the turn of a draw-heavy board. ' +
        'Hands that call three streets there often beat one pair. Did enough worse hands call?',
    ),
  );
  raw.raiseFolds.forEach(f =>
    add(
      'raisefold',
      f,
      'raise-fold',
      'flag',
      'You raised ' +
        STREET_WORD[f.street] +
        ', then folded to a re-raise with ' +
        f.pctStack +
        '% of your stack in on that street. Was the raise or the fold the mistake?',
    ),
  );
  raw.committedFolds.forEach(f =>
    add(
      'committed',
      f,
      'close fold, big pot',
      'flag',
      'You folded ' +
        STREET_WORD[f.street] +
        ' in a big pot, where calling needed ' +
        f.equityNeeded +
        '% equity' +
        (f.equity !== null && f.equity !== undefined
          ? ' and you had about ' + f.equity + '% against their estimated range'
          : '') +
        '. The chips already in don’t count; only the price against your equity does. ' +
        'Check whether their range had enough draws and bluffs to make calling better.',
    ),
  );
  (raw.smallThreeBets || []).forEach(f =>
    add(
      'small3b',
      f,
      'small 3-bet',
      'flag',
      'You re-raised to ' +
        f.toBB +
        'bb, only ' +
        f.ratio +
        '× the ' +
        f.openBB +
        'bb open. That gives them a cheap call with almost any hand and leaves awkward stacks after the flop. ' +
        (f.stackBB !== null && f.stackBB < 40
          ? 'With ' +
            f.stackBB +
            'bb, shoving all-in is often best; otherwise re-raise to about 2.5–3× the open (more out of position) and plan to call a shove.'
          : 'A re-raise of about 3× the open (more out of position) is usual.'),
    ),
  );
  (raw.lowSprCalls || []).forEach(f =>
    add(
      'spr1',
      f,
      'call leaves SPR under 1',
      'flag',
      'After this call ' +
        f.behindBB +
        'bb was left to bet into a ' +
        f.potBB +
        'bb pot (an SPR of ' +
        f.spr +
        '), so any later bet gives you a price you can’t fold to. Decide here whether you are all-in or folding' +
        (f.foldedLater
          ? '. You called, then folded later: the costliest of the three ways to play it.'
          : '; calling is really choosing all-in.'),
    ),
  );
  raw.sizing.forEach(f =>
    f.ratio !== undefined
      ? add(
          'sizing',
          f,
          f.minRaise ? 'min-raise' : 'raise ' + f.ratio + '×',
          'info',
          (f.minRaise ? 'You min-raised (2× the bet) ' : 'You raised to ' + f.ratio + '× the bet ') +
            STREET_WORD[f.street] +
            (f.kind === 'small'
              ? '. That gives the bettor about 3-to-1 or better to call, so every draw continues. A raise of about 3× the bet is usual, if raising at all.'
              : ', an unusually large raise (' + f.pct + '% of the pot on top of the bet). Was it on purpose?'),
        )
      : add(
          'sizing',
          f,
          'sizing ' + f.pct + '%',
          'info',
          'You bet ' +
            f.pct +
            '% of the pot ' +
            STREET_WORD[f.street] +
            ', an unusually ' +
            (f.kind === 'small' ? 'small' : 'large') +
            ' size. Was it on purpose?',
        ),
  );
  (raw.bigThinBets || []).forEach(f =>
    add(
      'bigthin',
      f,
      'big bet, thin hand',
      'flag',
      'You bet ' +
        f.pct +
        '% of the pot ' +
        STREET_WORD[f.street] +
        ' with second pair or worse. Which worse hands call that? Weaker pairs and missed draws mostly fold, and better hands call, so the bet turns a hand that could win at showdown into a bluff. Checking, or a bet of about 25–33% if weaker pairs will call, is usually better.',
    ),
  );
  (raw.thinRaises || []).forEach(f =>
    add(
      'raisethin',
      f,
      'raised a medium pair',
      'flag',
      'You raised a ' +
        f.betPct +
        '% pot bet ' +
        STREET_WORD[f.street] +
        ' with second pair or worse' +
        (f.behind > 0
          ? ', with ' + (f.behind === 1 ? 'a player' : f.behind + ' players') + ' still to act behind you'
          : '') +
        '. A raise folds out the bluffs and weak draws you beat and gets called by the hands that beat you or have good draws. Calling keeps their bluffs in and the pot small. Was calling better?',
    ),
  );

  const order = { preflop: 0, flop: 1, turn: 2, river: 3 };
  return out.sort((a, b) => order[a.street] - order[b.street] || (a.index ?? 99) - (b.index ?? 99));
}
