// ---------- Ranges tab: table positions, then view and edit the range model's preflop charts ----------
// A picture of the table at the chosen number of players names every seat; clicking a seat shows its
// open chart below. Pick a chart (e.g. "Open: UTG"), paint cells on the 13×13 grid (tap or drag), and
// save. Saved charts replace the defaults everywhere the range model is used; Reset brings back the
// default.

import { ALL_CELLS, cellName } from '../engine/rangeGrid.js';
import { RANGE_SPECS, rangeShare, buildRanges, openKeyFor, playersBehind } from '../engine/rangeModel.js';
import { POSITION_INFO, tableSeats } from '../engine/positions.js';
import { equityTable, invalidateRanges, rangeStore } from './rangeEquity.js';

// The table size shown is remembered in this browser only (a viewing choice, so it isn't synced).
const SIZE_KEY = 'rangeTableSize.v1';
function loadSize() {
  try {
    const n = Number(window.localStorage.getItem(SIZE_KEY));
    return n >= 2 && n <= 10 ? n : 7;
  } catch {
    return 7;
  }
}
function saveSize(n) {
  try {
    window.localStorage.setItem(SIZE_KEY, String(n));
  } catch {
    // storage blocked: keep it for this visit only
  }
}

// Seats on an oval around the table, the button at the bottom, going clockwise.
function tableSvg(seats, selected) {
  const W = 420;
  const H = 280;
  const cx = W / 2;
  const cy = H / 2;
  const n = seats.length;
  let h =
    '<svg class="pos-table" viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" role="group" aria-label="Poker table with ' +
    n +
    ' players"><ellipse class="pos-felt" cx="' +
    cx +
    '" cy="' +
    cy +
    '" rx="138" ry="74"/><text class="pos-center" x="' +
    cx +
    '" y="' +
    (cy - 4) +
    '">' +
    n +
    ' players</text><text class="pos-center-sub" x="' +
    cx +
    '" y="' +
    (cy + 14) +
    '">numbers: order of action before the flop</text>';
  seats.forEach((seat, k) => {
    const angle = Math.PI / 2 + (k * 2 * Math.PI) / n;
    const x = cx + 176 * Math.cos(angle);
    const y = cy + 104 * Math.sin(angle);
    const group =
      seat.label === 'SB' || seat.label === 'BB'
        ? 'blind'
        : seat.label === 'BTN' || seat.label === 'CO'
          ? 'late'
          : seat.label === 'HJ' || seat.label.startsWith('MP')
            ? 'middle'
            : 'early';
    h +=
      '<g class="pos-seat pos-' +
      group +
      (seat.label === selected ? ' selected' : '') +
      '" data-seat="' +
      seat.label +
      '" tabindex="0" role="button" aria-pressed="' +
      (seat.label === selected) +
      '" aria-label="' +
      seat.label +
      ', ' +
      POSITION_INFO[seat.label].name +
      ', acts ' +
      seat.actsPreflop +
      ' before the flop"><circle cx="' +
      x.toFixed(1) +
      '" cy="' +
      y.toFixed(1) +
      '" r="31"/><text class="pos-label" x="' +
      x.toFixed(1) +
      '" y="' +
      (y - 1).toFixed(1) +
      '">' +
      seat.label +
      '</text><text class="pos-order" x="' +
      x.toFixed(1) +
      '" y="' +
      (y + 16).toFixed(1) +
      '">' +
      seat.actsPreflop +
      '</text></g>';
    if (seat.label === 'BTN') {
      // The dealer button, nudged toward the middle of the table.
      const dx = cx + 112 * Math.cos(angle) + 40;
      const dy = cy + 58 * Math.sin(angle);
      h +=
        '<circle class="pos-dealer" cx="' +
        dx.toFixed(1) +
        '" cy="' +
        dy.toFixed(1) +
        '" r="10"/><text class="pos-dealer-text" x="' +
        dx.toFixed(1) +
        '" y="' +
        (dy + 4).toFixed(1) +
        '">D</text>';
    }
  });
  return h + '</svg>';
}

export function createRangesController() {
  let key = RANGE_SPECS[0].key;
  let size = loadSize();
  let seat = 'UTG'; // the seat picked on the table picture
  key = openKeyFor(seat, size) || key;
  let cells = null; // the chart being edited, as a Set of cell names
  let defaults = null;

  async function load(onReady) {
    defaults = buildRanges(await equityTable(), {});
    onReady();
  }

  function currentFromStore() {
    const saved = rangeStore.load()[key];
    if (Array.isArray(saved)) return new Set(saved);
    return new Set(ALL_CELLS.filter((_, i) => defaults[key][i]));
  }

  const share = set => rangeShare(Float64Array.from(ALL_CELLS, c => (set.has(c) ? 1 : 0)));

  function render(mount) {
    if (!defaults) {
      mount.innerHTML =
        '<div class="panel"><h2>Ranges</h2><div class="quiz-intro">Loading the range charts…</div></div>';
      load(() => mount.isConnected && render(mount));
      return;
    }
    if (!cells) cells = currentFromStore();
    const custom = Array.isArray(rangeStore.load()[key]);
    let h =
      positionsPanelHtml() +
      '<div class="panel"><h2>Ranges</h2><div class="quiz-intro">The range model estimates what villains hold from ' +
      'these preflop charts, then narrows them by what they did after the flop. It’s used for the “you had ~X% vs ' +
      'their estimated range” figures next to your calls. Defaults are standard-looking tournament charts built from ' +
      'hand strength; paint your own and save. Tap cells, or press and drag.</div>' +
      '<div class="quiz-actions"><select class="range-select" aria-label="Chart">' +
      RANGE_SPECS.map(
        s => '<option value="' + s.key + '"' + (s.key === key ? ' selected' : '') + '>' + chartLabel(s) + '</option>',
      ).join('') +
      '</select><span class="range-share" data-share="1">' +
      (share(cells) * 100).toFixed(1) +
      '% of hands' +
      (custom ? ' · yours' : ' · default') +
      '</span></div><div class="range-grid ranges-editor" data-grid="1">';
    for (let r = 0; r < 13; r++) {
      for (let c = 0; c < 13; c++) {
        const name = cellName(r, c);
        h +=
          '<button class="range-cell ' +
          (r === c ? 'pair' : r < c ? 'suited' : 'offsuit') +
          (cells.has(name) ? ' painted' : '') +
          '" data-cell="' +
          name +
          '">' +
          name +
          '</button>';
      }
    }
    h +=
      '</div><div class="quiz-actions"><button class="primary quiz-submit" data-save="1">Save chart</button>' +
      '<button class="filter-btn" data-reset="1"' +
      (custom ? '' : ' disabled') +
      '>Reset to default</button><span class="range-saved"></span></div></div>';
    mount.innerHTML = h;
    bind(mount);
  }

  // Open charts are named for this table size: which seats use them and how many act behind.
  function chartLabel(spec) {
    if (!spec.behind) return spec.label;
    const here = tableSeats(size)
      .map(s => s.label)
      .filter(label => openKeyFor(label, size) === spec.key);
    return here.length
      ? 'Open: ' + here.join(', ') + ' · ' + spec.behind + ' still to act'
      : 'Open: ' + spec.behind + ' still to act (bigger tables only)';
  }

  function positionsPanelHtml() {
    const seats = tableSeats(size);
    const info = POSITION_INFO[seat];
    const behind = playersBehind(seat, size);
    const chart = openKeyFor(seat, size);
    let h =
      '<div class="panel"><h2>Table positions</h2><div class="quiz-intro">Where you sit decides when you act, and ' +
      'that decides which hands are worth playing. Pick the number of players at the table, then tap a seat.</div>' +
      '<div class="filter-row pos-sizes" role="group" aria-label="Players at the table">';
    for (let n = 2; n <= 10; n++) {
      h +=
        '<button class="filter-btn' +
        (n === size ? ' active' : '') +
        '" data-size="' +
        n +
        '" aria-pressed="' +
        (n === size) +
        '">' +
        n +
        '</button>';
    }
    h +=
      '</div><div class="pos-layout">' +
      tableSvg(seats, seat) +
      '<div class="pos-detail"><div class="pos-detail-name">' +
      seat +
      ': ' +
      info.name +
      '</div><p>' +
      info.note +
      '</p>';
    if (size === 2) {
      h +=
        '<p>Heads-up (two players), the button also posts the small blind, acts first before the flop and last ' +
        'after it.</p>';
    }
    if (chart) {
      h +=
        '<p>Before the flop, ' +
        behind +
        (behind === 1 ? ' player still acts' : ' players still act') +
        ' after this seat. Its opening range is the chart below: <b>' +
        (rangeShare(defaultsOrSaved(chart)) * 100).toFixed(0) +
        '% of hands</b>.' +
        (RANGE_SPECS.find(s => s.key === chart).label !== 'Open: ' + seat
          ? ' Fewer players behind means a wider range, so the same seat name opens more hands at a smaller table. ' +
            'Any seat, at any table size, with ' +
            behind +
            ' still to act uses this same chart.'
          : '') +
        '</p>';
    } else {
      h += '<p>The big blind has no opening range; see “Big blind call vs an open” in the charts below.</p>';
    }
    h +=
      '<div class="pos-key"><span class="pos-swatch pos-early"></span>early <span class="pos-swatch pos-middle">' +
      '</span>middle <span class="pos-swatch pos-late"></span>late <span class="pos-swatch pos-blind"></span>blinds' +
      '</div></div></div></div>';
    return h;
  }

  function defaultsOrSaved(chartKey) {
    const saved = rangeStore.load()[chartKey];
    if (Array.isArray(saved)) return Float64Array.from(ALL_CELLS, c => (saved.includes(c) ? 1 : 0));
    return defaults[chartKey];
  }

  function bind(mount) {
    const pickSeat = (label, focus = '[data-seat="' + CSS.escape(label) + '"]') => {
      seat = label;
      const chart = openKeyFor(label, size);
      if (chart) key = chart;
      else if (label === 'BB') key = 'bbDefend';
      cells = null;
      render(mount);
      const again = mount.querySelector(focus);
      if (again) again.focus();
    };
    mount.querySelectorAll('[data-size]').forEach(btn =>
      btn.addEventListener('click', () => {
        size = Number(btn.dataset.size);
        saveSize(size);
        if (!tableSeats(size).some(s => s.label === seat)) seat = 'BTN';
        pickSeat(seat, '[data-size="' + size + '"]');
      }),
    );
    mount.querySelectorAll('[data-seat]').forEach(g => {
      g.addEventListener('click', () => pickSeat(g.dataset.seat));
      g.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pickSeat(g.dataset.seat);
        }
      });
    });
    mount.querySelector('.range-select').addEventListener('change', e => {
      key = e.target.value;
      cells = null;
      render(mount);
    });
    mount.querySelector('[data-save]').addEventListener('click', () => {
      rangeStore.set(key, [...cells]);
      invalidateRanges();
      render(mount);
      mount.querySelector('.range-saved').textContent = 'Saved.';
    });
    mount.querySelector('[data-reset]').addEventListener('click', () => {
      rangeStore.reset(key);
      invalidateRanges();
      cells = null;
      render(mount);
    });
    // Painting updates cells in place so a drag isn't interrupted.
    const grid = mount.querySelector('[data-grid]');
    const shareEl = mount.querySelector('[data-share]');
    let painting = null;
    const stop = () => (painting = null);
    const apply = btn => {
      const name = btn.dataset.cell;
      if (painting) cells.add(name);
      else cells.delete(name);
      btn.classList.toggle('painted', painting);
      shareEl.textContent = (share(cells) * 100).toFixed(1) + '% of hands · unsaved';
    };
    grid.addEventListener('pointerdown', e => {
      const btn = e.target.closest('[data-cell]');
      if (!btn) return;
      e.preventDefault();
      painting = !cells.has(btn.dataset.cell);
      apply(btn);
      window.addEventListener('pointerup', stop, { once: true });
    });
    grid.addEventListener('pointermove', e => {
      if (painting === null) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const btn = el && el.closest('[data-cell]');
      if (btn && grid.contains(btn) && cells.has(btn.dataset.cell) !== painting) apply(btn);
    });
  }

  return { render };
}
