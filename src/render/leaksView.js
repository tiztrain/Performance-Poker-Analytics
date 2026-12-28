// ---------- Leaks tab ----------
// A plain list of the leak tracker's measured detectors (engine/leaks) over every loaded hand of
// one format: how many spots, how many won and lost, and the "Measured cost vs folding" in bb.
// "See the hands" opens the hands behind a leak in the usual hand table, biggest loss first and
// wins included. Costs are not yet adjusted for all-in luck; ranking and confidence come later.
// Amounts are always in bb (big blinds), whatever the bb/chips toggle says, since a total across
// hands at different blind levels only makes sense in bb.

import { findLeaks } from '../engine/leaks/leaks.js';
import { classifyFormat, FORMAT_ORDER } from '../engine/format.js';
import { bindChartAndTable, chartAndTableSkeletonHtml } from './table.js';

const signed = (x, digits = 1) => (x === null ? '–' : (x > 0 ? '+' : '') + x.toFixed(digits) + 'bb');
const FORMAT_NAMES = { regular: 'Regular', turbo: 'Turbo', hyper: 'Hyper', satellite: 'Satellite' };

export function createLeaksController(allHands) {
  const byFormat = new Map(FORMAT_ORDER.map(f => [f, []]));
  allHands.forEach(h => byFormat.get(classifyFormat(h.tourney)).push(h));
  const present = FORMAT_ORDER.filter(f => byFormat.get(f).length);
  // Default to the format with the most hands: stats are never blended across formats unless
  // the user picks the labelled "All formats" view.
  let format = present.slice().sort((a, b) => byFormat.get(b).length - byFormat.get(a).length)[0] || 'all';
  let openLeak = null;
  const cache = new Map();

  function leaksFor(f) {
    if (!cache.has(f)) cache.set(f, findLeaks(f === 'all' ? allHands : byFormat.get(f)));
    return cache.get(f);
  }

  function formatButtons() {
    const btn = (f, label) =>
      '<button class="filter-btn' +
      (format === f ? ' active' : '') +
      '" data-leak-format="' +
      f +
      '">' +
      label +
      '</button>';
    return (
      '<div class="filter-row">' +
      present.map(f => btn(f, FORMAT_NAMES[f] + ' (' + byFormat.get(f).length + ')')).join('') +
      (present.length > 1 ? btn('all', 'All formats (blended)') : '') +
      '</div>'
    );
  }

  function listHtml(leaks, handCount) {
    const rows = leaks
      .map(
        l =>
          '<tr><td><b>' +
          l.detector.title +
          '</b></td><td class="mono">' +
          l.n +
          '</td><td class="mono">' +
          l.wins +
          ' / ' +
          l.losses +
          '</td><td class="mono">' +
          signed(l.totalBB) +
          '</td><td class="mono">' +
          signed(l.meanBB, 2) +
          '</td><td class="mono">' +
          (l.costPer100 === null ? '–' : l.costPer100.toFixed(1)) +
          '</td><td>' +
          (l.n
            ? '<button class="filter-btn' +
              (openLeak === l.detector.id ? ' active' : '') +
              '" data-leak-open="' +
              l.detector.id +
              '">See the hands</button>'
            : '') +
          '</td></tr>',
      )
      .join('');
    return (
      '<div class="table-scroll"><table class="hand-table"><thead><tr><th>Leak</th><th>Spots</th><th>Won / lost</th>' +
      '<th>Measured cost vs folding</th><th>Per spot</th><th>bb lost per 100 hands (negative: won)</th><th></th></tr></thead><tbody>' +
      rows +
      '</tbody></table></div><div class="quiz-intro" style="margin-top:8px;">' +
      handCount +
      ' hands. Positive amounts made money compared with folding; negative ones lost it.</div>'
    );
  }

  function render(mount) {
    const hands = format === 'all' ? allHands : byFormat.get(format);
    const leaks = leaksFor(format);
    mount.innerHTML =
      '<div class="panel"><h2>Leaks</h2><div class="quiz-intro">Spots where a common mistake may be costing you, ' +
      'across all your saved hands. Each figure is the <b>Measured cost vs folding</b>: what you got back at the end ' +
      'of the hand minus what you put in from that decision on. <b>Not yet luck-adjusted:</b> all-in results are ' +
      'still the actual ones. Compared with folding does not prove the play was best (raising might have been better). ' +
      'A hand can show up under two leaks, so do not add the figures together. Amounts are in bb, with no ICM.' +
      (format === 'all' ? ' <b>All formats are blended in this view.</b>' : '') +
      '</div>' +
      formatButtons() +
      listHtml(leaks, hands.length) +
      '</div><div id="leak-hands"></div>';

    mount.querySelectorAll('[data-leak-format]').forEach(b =>
      b.addEventListener('click', () => {
        format = b.dataset.leakFormat;
        openLeak = null;
        render(mount);
      }),
    );
    mount.querySelectorAll('[data-leak-open]').forEach(b =>
      b.addEventListener('click', () => {
        openLeak = openLeak === b.dataset.leakOpen ? null : b.dataset.leakOpen;
        render(mount);
        const el = mount.querySelector('#leak-hands');
        if (openLeak && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }),
    );

    const leak = leaks.find(l => l.detector.id === openLeak);
    if (!leak) return;
    const handsMount = mount.querySelector('#leak-hands');
    handsMount.innerHTML =
      '<div class="panel"><h2>' +
      leak.detector.title +
      '</h2><div class="quiz-intro"><b>Fix:</b> ' +
      leak.detector.advice +
      ' Biggest loss first; wins are listed too. Click a hand to open it.</div></div>' +
      chartAndTableSkeletonHtml(false);
    const spotById = new Map(leak.spots.map(s => [s.handId, s]));
    bindChartAndTable(
      leak.spots.map(s => s.hand),
      handsMount,
      {
        rowNote: h => {
          const s = spotById.get(h.id);
          return (
            '<br><span class="tag ' +
            (s.costBB >= 0 ? 'win' : 'lose') +
            '" title="Measured cost vs folding, not yet luck-adjusted">' +
            s.street +
            ' ' +
            s.action +
            ': ' +
            signed(s.costBB, 2) +
            ' vs folding</span>'
          );
        },
      },
    );
  }

  return { render };
}
