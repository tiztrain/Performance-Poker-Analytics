import { computeStats } from '../engine/stats.js';
import { classifyFormat, FORMAT_LABELS, FORMAT_ORDER } from '../engine/format.js';
import { computeHandPositions } from '../engine/positions.js';
import { handSortKey } from '../engine/grouping.js';
import { flagReasonsForHand, handToClaudeText } from '../engine/handSummary.js';
import { displayMode } from '../state.js';
import {
  fmt,
  amountLabel,
  fmtChips,
  fmtSigned,
  fmtStack,
  sumNetStr,
  cardsToIconStr,
  stackChangeStyle,
  streetPotHtml,
} from './format.js';
import { renderImpactChart } from './chart.js';
import { bindCopyButton } from './clipboard.js';
import { bindChatButton, chatButtonHtml } from './chatPanel.js';
import { fillRangeEquity, fillVillainRange } from './rangeEquity.js';
import { bindTargetEditors, statGridHtml } from './statGrid.js';
import { requiredEquity } from '../engine/moreFlags.js';
import { handFlags } from '../engine/handFlags.js';

// Hand-table rows drawn at a time. Thousands of rows at once made every redraw take seconds.
const PAGE = 200;

const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// A flag shown under the action it refers to: its label, then why it was flagged.
function flagNoteHtml(f) {
  return '<div class="flag-note-line"><span class="tag ' + f.tone + '">⚑ ' + f.tag + '</span> ' + f.why + '</div>';
}

export function chartAndTableSkeletonHtml(showChart) {
  // The chart's bar heights always stay bb-normalized (a fair "impact" comparison across
  // rising blind levels) even in chips mode - only the hover value switches unit, noted below.
  const chartUnitNote =
    displayMode === 'chips'
      ? 'Bars stay bb-normalized (so early and late hands compare fairly despite rising blinds) - hover values show chips.'
      : 'Green = won bb, red = lost bb (folds included, sized by actual bb lost).';
  const chartHtml =
    showChart === false
      ? ''
      : '<div class="panel"><h2>Stack impact by hand (bb won/lost)</h2><div class="chart-scroll"><svg id="impact-chart" style="display:block;"></svg></div><div style="font-size:11px;color:var(--text-faint);margin-top:6px;">Hover a bar for the hand, click to jump to it below. ' +
        chartUnitNote +
        '</div></div>';
  return (
    chartHtml +
    '<div class="panel"><h2>Hands</h2><div class="filter-row">' +
    '<button class="filter-btn active" data-filter="all">All</button>' +
    '<button class="filter-btn" data-filter="showdown">Went to showdown</button>' +
    '<button class="filter-btn" data-filter="flagged">Flagged calls</button>' +
    '<button class="filter-btn" data-filter="weak">Possibly should\'ve folded</button>' +
    '<button class="filter-btn" data-filter="belowprice">Calls below price</button>' +
    '<button class="filter-btn" data-filter="weaktop">Weak top pair</button>' +
    '<button class="filter-btn" data-filter="cheapfold">Flagged folds</button>' +
    '<button class="filter-btn" data-filter="missed3b">Missed 3-bet spots</button>' +
    '<button class="filter-btn" data-filter="dom3b">Called 3-bets</button>' +
    '<button class="filter-btn" data-filter="sbflat">Small blind flat calls</button>' +
    '<button class="filter-btn" data-filter="isosize">Small iso raises</button>' +
    '<button class="filter-btn" data-filter="race">Coin flips / races</button>' +
    '<button class="filter-btn" data-filter="missedvalue">Missed value</button>' +
    '<button class="filter-btn" data-filter="raisefold">Raise-fold</button>' +
    '<button class="filter-btn" data-filter="committed">Close folds, big pots</button>' +
    '<button class="filter-btn" data-filter="small3b">Small 3-bets</button>' +
    '<button class="filter-btn" data-filter="spr1">Calls leaving SPR under 1</button>' +
    '<button class="filter-btn" data-filter="bigthin">Big bets, thin hands</button>' +
    '<button class="filter-btn" data-filter="raisethin">Raised a medium pair</button>' +
    '<button class="filter-btn" data-filter="sizing">Unusual bet sizes</button>' +
    '<button class="filter-btn" data-filter="checktp">Checked top pair</button>' +
    '<button class="filter-btn" data-filter="protect">Small bets with a pair</button>' +
    '<button class="filter-btn" data-filter="downgrade">River downgrades</button>' +
    '<button class="filter-btn" data-filter="thinvalue">Thin value</button>' +
    '</div><div id="filter-desc" style="font-size:12px;color:var(--text-muted);margin-bottom:10px;display:none;"></div>' +
    // .table-scroll lets the table scroll sideways inside its panel on narrow phones,
    // instead of making the whole page scroll.
    '<div class="table-scroll"><table class="hand-table"><thead><tr><th>Hand</th><th>Hero cards</th><th>Board</th><th>Stack (' +
    amountLabel() +
    ')</th><th>Result (' +
    amountLabel() +
    ')</th></tr></thead><tbody class="hand-tbody"></tbody></table></div></div>'
  );
}

// `rowNote(hand)`, if given, returns extra HTML for the Hand cell (the Leaks tab uses it to show
// a decision's measured cost).
export function bindChartAndTable(hands, mountEl, { rowNote } = {}) {
  const stats = computeStats(hands);
  const s = stats;
  const flaggedMap = new Map(s.raw.bigCalls.map(b => [b.handId, b]));
  // Group by hand, not overwrite-by-hand: the same hand can have more than one weak continue
  // (e.g. a weak call on the flop AND another on the turn), and the tag should reflect all of them.
  const weakMap = new Map();
  s.raw.weakContinues.forEach(b => {
    if (!weakMap.has(b.handId)) weakMap.set(b.handId, []);
    weakMap.get(b.handId).push(b);
  });
  const sbFlatMap = new Map(s.raw.sbFlats.map(b => [b.handId, b]));
  const dom3bMap = new Map(s.raw.calledThreeBets.map(b => [b.handId, b]));
  const isoMap = new Map(s.raw.smallIsoRaises.map(b => [b.handId, b]));
  const belowPriceMap = new Map(s.raw.belowPrice.map(b => [b.handId, b]));
  const weakTopMap = new Map(s.raw.weakTopPairs.map(b => [b.handId, b]));
  const cheapFoldMap = new Map(s.raw.cheapFolds.map(b => [b.handId, b]));
  const missed3bMap = new Map(s.raw.threeBetOppsMissed.map(b => [b.handId, b]));
  const raceMap = new Map(s.raw.preflopRaces.map(b => [b.handId, b]));
  const missedValueMap = new Map(s.raw.missedValue.map(b => [b.handId, b]));
  const raiseFoldMap = new Map(s.raw.raiseFolds.map(b => [b.handId, b]));
  const committedMap = new Map(s.raw.committedFolds.map(b => [b.handId, b]));
  const small3bMap = new Map((s.raw.smallThreeBets || []).map(b => [b.handId, b]));
  const spr1Map = new Map((s.raw.lowSprCalls || []).map(b => [b.handId, b]));
  const checkTpMap = new Map((s.raw.checkedTopPairs || []).map(b => [b.handId, b]));
  const protectMap = new Map(s.raw.protection.map(b => [b.handId, b]));
  const downgradeMap = new Map(s.raw.riverDowngrades.map(b => [b.handId, b]));
  const thinValueMap = new Map(s.raw.thinValue.map(b => [b.handId, b]));
  const bigThinMap = new Map((s.raw.bigThinBets || []).map(b => [b.handId, b]));
  const raiseThinMap = new Map((s.raw.thinRaises || []).map(b => [b.handId, b]));
  const sizingMap = new Map();
  s.raw.sizing.forEach(b => {
    if (!sizingMap.has(b.handId)) sizingMap.set(b.handId, []);
    sizingMap.get(b.handId).push(b);
  });
  const tbody = mountEl.querySelector('.hand-tbody');
  const filterDescEl = mountEl.querySelector('#filter-desc');

  const filterDescriptions = {
    flagged:
      'Calls where the pot odds required more than 40% equity to break even — not a verdict, just worth checking whether the hand actually had that much equity against what was likely out there. Once the range charts have loaded, calls whose estimated equity beat the price by 5 points or more are left out.',
    weak: "Calls where your own hand was no pair at all, or a pair below the board's second-highest card (so worse than pairing the top two board ranks) — heuristic only, this doesn’t know villain’s actual range.",
    sbflat:
      'Opens you called from the small blind. You’re out of position for the whole hand and the big blind can still re-raise behind you, so re-raising or folding is usually better than calling.',
    dom3b:
      'Re-raises (at least 2.5× the raise before, or needing over 25% equity) you called with an offsuit hand a re-raising range often dominates (A9o, KTo, QTo and worse), noting when you were under 50bb, a player behind could still squeeze, or you were out of position. These usually belong in the folding part of your fold-to-3-bet range.',
    isosize:
      'Raises over limpers smaller than 3bb, plus 1bb for each extra limper and 1bb more if you will be out of position after the flop. A bigger raise wins the pot more often straight away and keeps it heads-up.',
    belowprice:
      'Calls where your estimated equity against everyone still in was less than the call needed, whatever your hand. The estimate uses the range charts, narrowed by how each player acted (an all-in narrows most), so it is a guide, not their actual cards. Preflop calls are only checked against an all-in. Shows once the range charts have loaded.',
    weaktop:
      'Calls with top pair and a kicker below a ten, against two or more opponents, on a board with three or more of a suit you don’t hold, or out of position. Players betting there often have a better kicker, a flush or more.',
    cheapfold:
      'Folds where you only needed under 20% equity to continue — worth checking if the hand had enough outs or blockers to be worth a look instead of an automatic fold. River folds are left out when the river completed a flush or straight draw you don’t have, since few bluffs are left then, and so is any fold where your estimated equity against their range was within 5 points of what the call needed (a close decision).',
    missed3b:
      'Hands where you called an opening raise instead of re-raising — a frequency flag on your 3-bet rate, not a judgment that 3-betting was correct here.',
    race: 'Hands where you committed most of your stack preflop with no further decisions, and it showed down as either a genuine ~50/50 coinflip (pair vs. two live overcards) or your pair running into a bigger shown pair (~80/20, not really a flip but the same "was this needed" question) — flagged regardless of whether you won or lost it, since the point is reviewing the decision to get stacks in, not the result.',
    showdown: "Hands that reached a genuine showdown (didn't end by everyone else folding).",
    missedvalue:
      'River spots where you held two pair or better with your own cards and either checked it down or bet under a third of the pot. Sometimes checking is right (a scary board, a very passive opponent), so these are prompts to review.',
    raisefold:
      'You raised, then folded to a re-raise on the same street, after putting in 20% or more of your starting stack. Worth checking whether the first raise or the fold was the mistake.',
    committed:
      'Folds facing a bet in a big pot (a third or more of your stack in), where your estimated equity was close to the price or above it. The chips already in don’t count, only the price against your equity: check whether their range had enough draws and bluffs.',
    small3b:
      'Re-raises to under 2.5× the open (not all-in). They give the opener a cheap call with almost anything. Under 40bb, shoving all-in is often best.',
    spr1: 'Flop and turn calls after which less than a pot was left to bet (SPR under 1), so any later bet can’t be folded to. Those spots are an all-in-or-fold decision on the street you called.',
    checktp:
      'Flops where you made the last raise before the flop, then checked top pair with a ten-or-better kicker, or an overpair, on a two-tone or connected board. Checking gives draws a free card and loses a street of value. The SPR (stack-to-pot ratio) is noted when it is under 5.',
    protect:
      'Flop and turn bets of 25–50% of the pot with one pair on a two-tone or connected board, where draws and worse pairs get a cheap price. The SPR (stack-to-pot ratio) is noted when it is under 5. Left out on a turn that made your hand worse (an overcard to your top pair) or completed a flush or straight, where a small bet is a sensible size.',
    downgrade:
      'River bets with one pair after your top pair on the turn got worse: an overcard landed, or a flush or straight draw got there. Worse hands mostly fold and better ones call.',
    thinvalue: 'River bets with one pair after an opponent called both the flop and the turn of a draw-heavy board.',
    bigthin:
      'River bets of 60% of the pot or more with second pair or worse. Worse hands mostly fold and better ones call, so the bet turns showdown value into a bluff. Check, or bet small (25–33%) for thin value.',
    raisethin:
      'Flop and turn raises of a small bet (under half the pot) with second pair or worse, noting players still to act behind you. Calling usually keeps their bluffs in and controls the pot.',
    sizing:
      'Bets after the flop under 25% or over 150% of the pot, and raises under 2.5× the bet (a min-raise is 2×) or over 150% of the pot on top of it (all-ins excluded). Unusual sizes can be right, but are worth a look.',
  };

  function goToHand(handId) {
    mountEl.querySelectorAll('.filter-btn[data-filter]').forEach(b => b.classList.remove('active'));
    const allBtn = mountEl.querySelector('.filter-btn[data-filter="all"]');
    if (allBtn) allBtn.classList.add('active');
    // Show every row up to the hand, in case it's past the first page.
    const idx = hands.findIndex(x => x.id === handId);
    renderRows('all', Math.max(PAGE, idx + 1));
    requestAnimationFrame(() => {
      const row = tbody.querySelector('tr[data-hand-id="' + handId + '"]');
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.style.outline = '2px solid var(--accent-gold)';
        setTimeout(() => {
          row.style.outline = '';
        }, 1600);
        toggleDetail(row, hands[idx], true);
      }
    });
  }

  const chartEl = mountEl.querySelector('#impact-chart');
  if (chartEl) renderImpactChart(hands, chartEl, goToHand);

  // A hand's detail (actions by street, equities, copy buttons) is built the first time its row is
  // opened, not for every hand up front: with thousands of hands that was most of the page.
  function buildDetail(row, h) {
    const detail = document.createElement('tr');
    detail.className = 'detail';
    const bbSize = h.bb;
    function toBB(chips) {
      return fmtChips(chips, bbSize);
    }
    const positions = computeHandPositions(h);
    function posTag(player) {
      return positions.has(player) ? ' <span class="pos-label">(' + positions.get(player) + ')</span>' : '';
    }
    const flags = handFlags(h);
    let detailHtml = '<td colspan="5"><div class="detail-inner">';
    if (flags.length) {
      detailHtml +=
        '<div class="flag-summary">⚑ ' +
        flags.length +
        ' flag' +
        (flags.length === 1 ? '' : 's') +
        ' on this hand, shown next to the action ' +
        (flags.length === 1 ? 'it is' : 'each one is') +
        ' about. They are prompts to review, not verdicts.</div>';
      flags.filter(f => f.index === null).forEach(f => (detailHtml += flagNoteHtml(f)));
    }
    detailHtml +=
      '<div style="font-size:11px;color:var(--text-faint);margin-bottom:10px;font-family:var(--mono);">Blinds this hand: ' +
      fmt(h.sb) +
      '/' +
      fmt(h.bb) +
      (h.ante ? '/' + fmt(h.ante) + ' ante' : '') +
      ' (1bb = ' +
      fmt(h.bb) +
      ' chips)</div>';
    ['preflop', 'flop', 'turn', 'river'].forEach(street => {
      const acts = h.streets[street];
      // Board can run out (flop/turn/river dealt) with zero recorded actions when
      // everyone is already all-in - still show the board line in that case.
      const hasBoard =
        street === 'flop'
          ? h.board.flop.length > 0
          : street === 'turn'
            ? !!h.board.turn
            : street === 'river'
              ? !!h.board.river
              : false;
      if (!acts.length && !hasBoard) return;
      detailHtml +=
        '<div class="street-block"><div class="street-name">' + street + streetPotHtml(h, street) + '</div>';
      if (street === 'flop' && h.board.flop.length)
        detailHtml += '<div class="board-line">' + cardsToIconStr(h.board.flop) + '</div>';
      if (street === 'turn' && h.board.turn)
        detailHtml += '<div class="board-line">' + cardsToIconStr([...h.board.flop, h.board.turn]) + '</div>';
      if (street === 'river' && h.board.river)
        detailHtml +=
          '<div class="board-line">' + cardsToIconStr([...h.board.flop, h.board.turn, h.board.river]) + '</div>';
      acts.forEach((a, i) => {
        let line = '<span class="actor">' + a.player + '</span>' + posTag(a.player) + ': ' + a.action;
        if (a.action === 'call' || a.action === 'bet') line += ' ' + toBB(a.amount);
        if (a.action === 'raise') line += ' to ' + toBB(a.to);
        if (a.allin) line += ' (all-in)';
        // The equity each Hero call needed, and what each Hero fold facing a bet passed up.
        if (a.player === 'Hero' && (a.action === 'call' || (a.action === 'fold' && a.toCall > 0))) {
          const need = requiredEquity(a);
          if (need !== null) {
            line +=
              ' <span class="req-eq">' +
              (a.action === 'call' ? 'needed ' : 'calling needed ') +
              Math.round(need * 100) +
              '% equity</span>' +
              ' <span class="range-eq" data-street="' +
              street +
              '" data-index="' +
              h.streets[street].indexOf(a) +
              '"></span>';
          }
        }
        const here = flags.filter(f => f.street === street && f.index === i);
        detailHtml +=
          '<div class="action-line' +
          (here.length ? ' flagged' : '') +
          '">' +
          line +
          '</div>' +
          here.map(flagNoteHtml).join('');
      });
      detailHtml += '</div>';
    });

    // Result: who won, with what hand, plus any other hands shown at showdown -
    // so you can see what actually beat you without cross-referencing the raw text.
    const uniqueShows = [];
    const seenShowPlayers = new Set();
    h.shows.forEach(s => {
      if (!seenShowPlayers.has(s.player)) {
        seenShowPlayers.add(s.player);
        uniqueShows.push(s);
      }
    });
    const wonByPlayer = {};
    h.collections.forEach(c => {
      wonByPlayer[c.player] = (wonByPlayer[c.player] || 0) + c.amount;
    });
    const winnerNames = Object.keys(wonByPlayer);
    if (uniqueShows.length || winnerNames.length) {
      detailHtml +=
        '<div class="street-block"><div class="street-name">Result <span class="street-pot">final pot ' +
        toBB(h.pot) +
        '</span></div>';
      winnerNames.forEach(player => {
        const shown = uniqueShows.find(s => s.player === player);
        // handClass is null for pots won without a real 5-card hand to name (no flop was
        // ever seen - everyone folded before a board existed), so just show the hole cards.
        const classStr = shown
          ? (shown.handClass ? ' with ' + shown.handClass : '') + ' [' + cardsToIconStr(shown.cards) + ']'
          : ' (cards not shown)';
        detailHtml +=
          '<div class="action-line"><span class="actor">' +
          player +
          '</span>' +
          posTag(player) +
          ' won ' +
          toBB(wonByPlayer[player]) +
          classStr +
          '</div>';
      });
      uniqueShows
        .filter(s => !wonByPlayer[s.player])
        .forEach(s => {
          const classStr = s.handClass ? s.handClass + ' ' : '';
          detailHtml +=
            '<div class="action-line"><span class="actor">' +
            s.player +
            '</span>' +
            posTag(s.player) +
            ' showed ' +
            classStr +
            '[' +
            cardsToIconStr(s.cards) +
            ']</div>';
        });
      detailHtml += '</div>';
    }
    // Lazily filled when the hand is opened (needs the range model).
    if (h.heroCards && h.streets.preflop.some(a => a.player !== 'Hero' && a.action !== 'post' && a.action !== 'fold')) {
      detailHtml +=
        '<div class="street-block"><div class="street-name">Villain’s estimated range</div><div class="villain-range"></div></div>';
    }
    detailHtml +=
      '<div class="copy-row"><button class="copy-claude-btn" type="button">Copy for Claude</button>' +
      chatButtonHtml() +
      '<span class="copy-hint">Copies this hand as text to paste into a chat. Opponents are renamed Villain 1, 2…</span></div>';
    detailHtml += '</div></td>';
    detail.innerHTML = detailHtml;
    row.after(detail);
    const handText = () => handToClaudeText(h, flagReasonsForHand(s.raw, h.id));
    bindCopyButton(detail, handText);
    bindChatButton(detail, handText, 'Hand #' + h.id);
    return detail;
  }

  function toggleDetail(row, h, forceOpen = false) {
    let detail = row.nextElementSibling;
    if (!detail || !detail.classList.contains('detail')) detail = buildDetail(row, h);
    const open = forceOpen || !detail.classList.contains('open');
    detail.classList.toggle('open', open);
    if (open) {
      fillRangeEquity(detail, h);
      fillVillainRange(detail, h);
    }
    return detail;
  }

  // Rows are drawn a page at a time; "Show more" adds the next page.
  function matches(h, filter) {
    if (filter === 'showdown') return h.reachedShowdown;
    const maps = {
      flagged: flaggedMap,
      weak: weakMap,
      weaktop: weakTopMap,
      belowprice: belowPriceMap,
      dom3b: dom3bMap,
      sbflat: sbFlatMap,
      isosize: isoMap,
      cheapfold: cheapFoldMap,
      missed3b: missed3bMap,
      race: raceMap,
      missedvalue: missedValueMap,
      raisefold: raiseFoldMap,
      committed: committedMap,
      small3b: small3bMap,
      spr1: spr1Map,
      sizing: sizingMap,
      bigthin: bigThinMap,
      raisethin: raiseThinMap,
      checktp: checkTpMap,
      protect: protectMap,
      downgrade: downgradeMap,
      thinvalue: thinValueMap,
    };
    return !maps[filter] || maps[filter].has(h.id);
  }

  // `from` > 0 adds rows below the ones already drawn (Show more) instead of starting over.
  function renderRows(filter, limit = PAGE, from = 0) {
    if (filterDescriptions[filter]) {
      filterDescEl.textContent = filterDescriptions[filter];
      filterDescEl.style.display = 'block';
    } else {
      filterDescEl.style.display = 'none';
    }

    if (!from) tbody.innerHTML = '';
    const matching = hands.filter(h => matches(h, filter));
    matching.slice(from, limit).forEach(h => {
      const board = [...h.board.flop];
      if (h.board.turn) board.push(h.board.turn);
      if (h.board.river) board.push(h.board.river);

      const netBB = h.heroNetBB;
      const netBBStr = fmtSigned(h.heroNetChips, h.bb);
      const foldedNote = h.heroFoldedOnStreet
        ? ' <span style="color:var(--text-faint);font-size:11px;">(folded ' + h.heroFoldedOnStreet + ')</span>'
        : '';
      const resultTag =
        '<span class="tag ' +
        (netBB > 0 ? 'win' : netBB < 0 ? (h.heroFoldedOnStreet ? 'folded' : 'lose') : 'folded') +
        '">' +
        netBBStr +
        '</span>' +
        foldedNote;
      const stackBBStr = fmtStack(h.heroStartStack, h.bb);
      const stackStyle = stackChangeStyle(h.heroNetChips, h.heroStartStack);
      const hFormat = classifyFormat(h.tourney);
      const tourneyNote = h.tourney
        ? ' <span style="color:var(--text-faint);font-size:10.5px;">' +
          (h.tourney.length > 28 ? h.tourney.slice(0, 28) + '…' : h.tourney) +
          (hFormat !== 'regular' ? ' · <span class="fmt-' + hFormat + '">' + FORMAT_LABELS[hFormat] + '</span>' : '') +
          '</span>'
        : '';
      // Each flag names the street it's about; hover (or open the hand) for what it means.
      // One tag per kind of flag: the same flag on two streets shows once, as "×2".
      const byLabel = new Map();
      handFlags(h).forEach(f => {
        if (!byLabel.has(f.label)) byLabel.set(f.label, []);
        byLabel.get(f.label).push(f);
      });
      const flagTags = [...byLabel.values()]
        .map(
          fs =>
            ' <span class="tag ' +
            fs[0].tone +
            '" title="' +
            escAttr(fs.map(f => f.why).join(' ')) +
            '">' +
            fs[0].label +
            (fs.length > 1 ? ' ×' + fs.length : '') +
            '</span>',
        )
        .join('');

      // A preflop fold with nothing flagged on it is the least interesting row on the page -
      // dim it so the hands actually worth looking at (flags, showdowns, later-street folds) stand out.
      const isQuietPreflopFold = h.heroFoldedOnStreet === 'preflop' && !flagTags;
      const row = document.createElement('tr');
      row.className = 'hand-row' + (isQuietPreflopFold ? ' quiet-fold' : '');
      row.dataset.handId = h.id;
      row.innerHTML =
        '<td class="mono">#' +
        h.id +
        flagTags +
        (rowNote ? rowNote(h) : '') +
        (mountEl.dataset.multi === '1' ? '<br>' + tourneyNote : '') +
        '</td>' +
        '<td class="cards">' +
        cardsToIconStr(h.heroCards || []) +
        '</td>' +
        '<td class="cards">' +
        cardsToIconStr(board) +
        '</td>' +
        '<td class="mono" style="' +
        stackStyle +
        '">' +
        stackBBStr +
        '</td>' +
        '<td>' +
        resultTag +
        '</td>';
      tbody.appendChild(row);

      row.addEventListener('click', () => toggleDetail(row, h));
    });
    if (matching.length > limit) {
      const more = document.createElement('tr');
      more.className = 'more-row';
      more.innerHTML =
        '<td colspan="5"><button class="filter-btn" type="button">Show ' +
        Math.min(PAGE, matching.length - limit) +
        ' more (' +
        (matching.length - limit) +
        ' not shown)</button></td>';
      more.querySelector('button').addEventListener('click', () => {
        more.remove();
        renderRows(filter, limit + PAGE, limit);
      });
      tbody.appendChild(more);
    }
  }

  renderRows('all');
  mountEl.querySelectorAll('.filter-btn[data-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      mountEl.querySelectorAll('.filter-btn[data-filter]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderRows(btn.dataset.filter);
    });
  });
}

// Single-tournament (or single-group) view: one stat panel + shared chart/table
export function renderStatsAndTable(hands, mountEl, format) {
  mountEl.innerHTML = statGridHtml(hands, format, false) + chartAndTableSkeletonHtml(true);
  bindTargetEditors(mountEl);
  bindChartAndTable(hands, mountEl);
}

// Combined view for a multi-select of tournaments: a total-result banner,
// one stat panel per format present (regular/turbo/hyper/satellite are never
// merged into one frequency number), and one shared hand-table across everything
// selected. The stack-impact chart is shown only when exactly one tournament is
// selected — combined across several it isn't a meaningful read and can run very wide.
export function renderCombined(hands, mountEl, selectedCount) {
  const sorted = hands
    .slice()
    .sort((a, b) => (handSortKey(a) < handSortKey(b) ? -1 : handSortKey(a) > handSortKey(b) ? 1 : 0));
  const { str: netStr, cls: netClass } = sumNetStr(sorted);

  const buckets = { regular: [], turbo: [], hyper: [], satellite: [] };
  sorted.forEach(h => {
    buckets[classifyFormat(h.tourney)].push(h);
  });
  const presentFormats = FORMAT_ORDER.filter(f => buckets[f].length > 0);
  const forceLabel = presentFormats.length > 1;

  let html =
    '<div class="panel"><div class="summary-banner"><div class="summary-label">Combined result — ' +
    sorted.length +
    ' hand' +
    (sorted.length === 1 ? '' : 's') +
    ' across ' +
    selectedCount +
    ' tournament' +
    (selectedCount === 1 ? '' : 's') +
    '</div><div class="summary-value ' +
    netClass +
    '">' +
    netStr +
    '</div></div></div>';

  presentFormats.forEach(f => {
    html += statGridHtml(buckets[f], f, forceLabel);
  });

  html += chartAndTableSkeletonHtml(selectedCount === 1);
  mountEl.innerHTML = html;
  mountEl.dataset.multi = selectedCount > 1 ? '1' : '0';
  bindTargetEditors(mountEl);
  bindChartAndTable(sorted, mountEl);
}
