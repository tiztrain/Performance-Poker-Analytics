// ---------- Day journal tab ----------
// Rate each day (how you played, how your cards ran) and tick habit tags; below, your ratings and
// tags are compared with play quality, all-in luck and key stats (engine/journal.js). Play quality
// is shared with its own tab and Trends, so it's only worked out once.

import {
  allTags,
  createJournalStore,
  daysFromGroups,
  journalReport,
  RATING_LABELS,
  RATINGS,
  THIN_DAYS,
} from '../engine/journal.js';
import { formatDateLabel, groupByTournament, groupStartDate } from '../engine/grouping.js';
import { FORMAT_LABELS, FORMAT_ORDER } from '../engine/format.js';
import { createTargetStore, effectiveTargets, rangeLabel, TARGET_STATS } from '../engine/targets.js';
import { loadingHtml, updateLoading } from './loading.js';

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const f1 = v => (v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toFixed(1));
const signed = v => (v === null || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : '') + v.toFixed(1));
const pctOf = v => (v === null ? '–' : Math.round(v * 100) + '%');
const SHOWN_DAYS = 14;

export function createJournalController(allHands, { quality, allIns }) {
  const store = createJournalStore(browserStorage());
  const targetStore = createTargetStore(browserStorage());
  const groups = groupByTournament(allHands);
  groups.forEach(g => (g.startDate = groupStartDate(g)));
  const days = daysFromGroups(groups);
  const formats = FORMAT_ORDER.filter(f => groups.some(g => g.format === f));
  let format = formats[0] || null;
  let split = 'play'; // key stats split by play rating, or by a tag (with / without)
  let openDate = null; // the day whose tag editor is open
  let showAll = false;
  let luckByHand = null;

  // null until the All-in EV maths has run (it starts when the journal is first shown).
  function luck() {
    if (!luckByHand && allIns.results()) luckByHand = new Map(allIns.results().map(r => [r.hand.id, r.luck / r.bb]));
    return luckByHand;
  }

  function ratingButtons(date, field, value) {
    return RATINGS.map(
      r =>
        '<button class="filter-btn' +
        (value === r ? ' active' : '') +
        '" data-rate="' +
        field +
        '" data-date="' +
        date +
        '" data-value="' +
        r +
        '">' +
        RATING_LABELS[r] +
        '</button>',
    ).join('');
  }

  function daysPanel(entries) {
    const list = days.slice().reverse();
    const shown = showAll ? list : list.slice(0, SHOWN_DAYS);
    const tags = allTags(entries);
    let h =
      '<div class="panel"><h2>Rate your days</h2><div class="quiz-intro">After each session, rate how you think you ' +
      'played and how your cards ran, and tick what was going on that day. Days are grouped by when each tournament ' +
      'started. Ratings are saved in this browser.</div><div class="table-scroll"><table class="hand-table journal-table">' +
      '<thead><tr><th>Day</th><th>Hands</th><th>How I played</th><th>How my cards ran</th><th>Habits</th></tr></thead><tbody>';
    shown.forEach(d => {
      const e = entries[d.date] || { tags: [] };
      h +=
        '<tr class="' +
        (entries[d.date] ? '' : 'journal-unrated') +
        '"><td>' +
        formatDateLabel(d.date) +
        '</td><td class="mono">' +
        d.hands.length +
        '</td><td><div class="filter-row">' +
        ratingButtons(d.date, 'play', e.play) +
        '</div></td><td><div class="filter-row">' +
        ratingButtons(d.date, 'cards', e.cards) +
        '</div></td><td>' +
        (e.tags.length ? e.tags.map(t => '<span class="journal-tag">' + esc(t) + '</span>').join('') : '') +
        '<button class="filter-btn" data-tags-open="' +
        d.date +
        '">' +
        (openDate === d.date ? 'Done' : e.tags.length ? 'Edit' : 'Add tags') +
        '</button></td></tr>';
      if (openDate === d.date) {
        h +=
          '<tr class="pf-detail"><td colspan="5"><div class="pf-detail-inner"><div class="filter-row">' +
          tags
            .map(
              t =>
                '<button class="filter-btn' +
                (e.tags.includes(t) ? ' active' : '') +
                '" data-tag="' +
                encodeURIComponent(t) +
                '">' +
                esc(t) +
                '</button>',
            )
            .join('') +
          '</div><div class="journal-add"><input type="text" maxlength="40" placeholder="Your own tag, e.g. Gym" ' +
          'aria-label="New tag"><button class="filter-btn" data-tag-add>Add</button></div></div></td></tr>';
      }
    });
    h += '</tbody></table></div>';
    if (list.length > SHOWN_DAYS) {
      h +=
        '<button class="filter-btn" data-days-all>' +
        (showAll ? 'Show the last ' + SHOWN_DAYS + ' days' : 'Show all ' + list.length + ' days') +
        '</button>';
    }
    return h + '</div>';
  }

  const daysCell = m =>
    m.days +
    (m.days && m.thin ? ' <span class="journal-thin" title="Fewer than ' + THIN_DAYS + ' days">few</span>' : '');

  function playPanel(r, working) {
    const rows = RATINGS.map(
      k =>
        '<tr><td>' +
        RATING_LABELS[k] +
        '</td><td class="mono">' +
        daysCell(r.byPlay[k]) +
        '</td><td class="mono">' +
        r.byPlay[k].hands +
        '</td><td class="mono">' +
        (working ? '…' : f1(r.byPlay[k].qualityBB100)) +
        '</td></tr>',
    ).join('');
    const g = r.byPlay.good.qualityBB100;
    const p = r.byPlay.poor.qualityBB100;
    let verdict = '';
    if (!working && g !== null && p !== null) {
      if (r.byPlay.good.thin || r.byPlay.poor.thin) {
        verdict =
          'Rate at least ' +
          THIN_DAYS +
          ' Good and ' +
          THIN_DAYS +
          ' Poor days before reading much into the difference.';
      } else {
        verdict =
          g < p
            ? 'Your feel matches the numbers: you made fewer costly mistakes on days you rated Good.'
            : 'Your feel doesn’t match the numbers: days you rated Good had as many or more costly mistakes as Poor ' +
              'ones. Worth looking at what you count as playing well.';
      }
    }
    return (
      '<div class="panel"><h2>How you felt you played vs play quality</h2><div class="quiz-intro">Play quality, the ' +
      'Estimated mistake cost, is the big blinds lost to mistakes per 100 hands (lower is better), pooled over the days with each rating.' +
      '</div>' +
      (working
        ? '<div data-journal-quality>' +
          loadingHtml('Estimating the cost of your decisions…', {
            done: quality.progress(),
            total: allHands.length,
            compact: true,
          }) +
          '</div>'
        : '') +
      '<div class="table-scroll"><table class="hand-table"><thead><tr><th>You rated</th><th>Days</th><th>Hands</th>' +
      '<th>bb lost / 100</th></tr></thead><tbody>' +
      rows +
      '</tbody></table></div>' +
      (verdict ? '<div class="caveat">' + verdict + '</div>' : '') +
      '</div>'
    );
  }

  function cardsPanel(r, luckWorking) {
    if (luckWorking) {
      const [done, total] = allIns.progress();
      return (
        '<div class="panel"><h2>How you felt your cards ran vs all-in luck</h2><div data-journal-luck>' +
        loadingHtml('Working out your equity in each all-in…', { done, total, compact: true }) +
        '</div></div>'
      );
    }
    const rows = RATINGS.map(
      k =>
        '<tr><td>' +
        RATING_LABELS[k] +
        '</td><td class="mono">' +
        daysCell(r.byCards[k]) +
        '</td><td class="mono">' +
        r.byCards[k].allIns +
        '</td><td class="mono">' +
        (r.byCards[k].allIns ? signed(r.byCards[k].luckBB) : '–') +
        '</td></tr>',
    ).join('');
    return (
      '<div class="panel"><h2>How you felt your cards ran vs all-in luck</h2><div class="quiz-intro">All-in luck is ' +
      'what your all-ins won minus what they were expected to win, in big blinds (from the All-in EV tab). It only ' +
      'covers all-ins where every hand was shown, so it misses being card-dead or missing flops.</div>' +
      '<div class="table-scroll"><table class="hand-table"><thead><tr><th>You rated</th><th>Days</th><th>All-ins</th>' +
      '<th>Luck (bb)</th></tr></thead><tbody>' +
      rows +
      '</tbody></table></div></div>'
    );
  }

  function tagsPanel(r, working) {
    if (!r.tags.length) return '';
    const rows = r.tags
      .map(
        t =>
          '<tr><td>' +
          esc(t.tag) +
          '</td><td class="mono">' +
          daysCell(t.with) +
          ' / ' +
          daysCell(t.without) +
          '</td><td class="mono">' +
          (working ? '…' : f1(t.with.qualityBB100) + ' / ' + f1(t.without.qualityBB100)) +
          '</td><td class="mono">' +
          pctOf(t.with.goodPlayShare) +
          ' / ' +
          pctOf(t.without.goodPlayShare) +
          '</td><td class="mono">' +
          pctOf(t.with.poorPlayShare) +
          ' / ' +
          pctOf(t.without.poorPlayShare) +
          '</td></tr>',
      )
      .join('');
    return (
      '<div class="panel"><h2>Habits</h2><div class="quiz-intro">Each tag: days with it / days without it. Look for ' +
      'tags whose days have clearly fewer mistakes (bb lost / 100) or more Good ratings, and repeat them; and the ' +
      'reverse. Differences over a few days are often chance.</div><div class="table-scroll"><table class="hand-table">' +
      '<thead><tr><th>Tag</th><th>Days</th><th>bb lost / 100</th><th>Rated Good</th><th>Rated Poor</th></tr></thead>' +
      '<tbody>' +
      rows +
      '</tbody></table></div></div>'
    );
  }

  function statsPanel(r, entries) {
    if (!format) return '';
    const targets = effectiveTargets(format, targetStore.load());
    const tagOpts = r.tags.map(t => t.tag);
    if (split !== 'play' && !tagOpts.includes(split)) split = 'play';
    let cols;
    if (split === 'play') {
      cols = RATINGS.map(k => ({ label: 'Played ' + RATING_LABELS[k].toLowerCase(), m: r.byPlay[k] }));
    } else {
      const t = r.tags.find(x => x.tag === split);
      cols = [
        { label: 'With “' + esc(split) + '”', m: t.with },
        { label: 'Without', m: t.without },
      ];
    }
    const picker = (attr, items, current) =>
      '<div class="filter-row">' +
      items
        .map(
          ([v, label]) =>
            '<button class="filter-btn' +
            (v === current ? ' active' : '') +
            '" ' +
            attr +
            '="' +
            encodeURIComponent(v) +
            '">' +
            label +
            '</button>',
        )
        .join('') +
      '</div>';
    let h =
      '<div class="panel"><h2>Key stats by day type</h2><div class="quiz-intro">Your stats pooled over the days in each ' +
      'group, for one format at a time (formats are never mixed). For example: do you play looser on days you rate ' +
      'Poor, or when tired?</div>' +
      (formats.length > 1
        ? picker(
            'data-journal-format',
            formats.map(f => [f, FORMAT_LABELS[f]]),
            format,
          )
        : '') +
      picker('data-journal-split', [['play', 'By how I played'], ...tagOpts.map(t => [t, esc(t)])], split) +
      '<div class="table-scroll"><table class="hand-table"><thead><tr><th>Stat</th><th>Target</th>' +
      cols
        .map(c => '<th>' + c.label + '<br><span class="journal-sub">' + c.m.formatHands + ' hands</span></th>')
        .join('') +
      '</tr></thead><tbody>';
    TARGET_STATS.forEach(({ key, label }) => {
      const t = targets[key];
      h +=
        '<tr><td>' +
        label +
        '</td><td class="mono">' +
        (t ? rangeLabel(t) : '–') +
        '</td>' +
        cols
          .map(c => {
            const v = c.m.stats ? c.m.stats[key] : null;
            const off = t && v !== null && (v < t.min || v > t.max);
            return '<td class="mono' + (off ? ' leak' : '') + '">' + (v === null ? '–' : v.toFixed(1) + '%') + '</td>';
          })
          .join('') +
        '</tr>';
    });
    return (
      h +
      '</tbody></table></div><div class="caveat">Red: outside your target range. Rated days only' +
      (Object.keys(entries).length ? '' : ' (none yet)') +
      '.</div></div>'
    );
  }

  function render(mount) {
    const entries = store.load();
    const mistakes = quality.mistakes();
    const working = !mistakes;
    // While working, only the progress bars move, so a tag being typed isn't wiped by a redraw.
    if (working) {
      quality.compute(() => {
        if (!mount.isConnected) return;
        if (quality.mistakes()) render(mount);
        else updateLoading(mount.querySelector('[data-journal-quality]'), quality.progress(), allHands.length);
      }, 'journal');
    }
    const luckWorking = !luck();
    if (luckWorking) {
      allIns
        .whenReady((done, total) => updateLoading(mount.querySelector('[data-journal-luck]'), done, total))
        .then(() => mount.isConnected && render(mount));
    }
    const report = journalReport(days, entries, { mistakesById: mistakes, luckByHand: luck(), format });
    let h = daysPanel(entries);
    if (!report.ratedDays) {
      h +=
        '<div class="panel"><div class="quiz-intro">Rate a few days above and the comparisons with play quality, ' +
        'all-in luck and your stats appear here.</div></div>';
    } else {
      h +=
        playPanel(report, working) +
        cardsPanel(report, luckWorking) +
        tagsPanel(report, working) +
        statsPanel(report, entries);
    }
    mount.innerHTML = h;
    bind(mount);
  }

  function bind(mount) {
    const redraw = () => render(mount);
    const all = (sel, fn) => mount.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b)));
    all('[data-rate]', b => {
      const e = store.load()[b.dataset.date] || {};
      const field = b.dataset.rate;
      // Clicking the chosen rating again clears it.
      store.update(b.dataset.date, { [field]: e[field] === b.dataset.value ? null : b.dataset.value });
      redraw();
    });
    all('[data-tags-open]', b => {
      openDate = openDate === b.dataset.tagsOpen ? null : b.dataset.tagsOpen;
      redraw();
    });
    const toggleTag = tag => {
      const e = store.load()[openDate] || { tags: [] };
      const tags = e.tags.includes(tag) ? e.tags.filter(t => t !== tag) : [...e.tags, tag];
      store.update(openDate, { tags });
      redraw();
    };
    all('[data-tag]', b => toggleTag(decodeURIComponent(b.dataset.tag)));
    const input = mount.querySelector('.journal-add input');
    const add = () => {
      const tag = input.value.trim().replace(/\s+/g, ' ');
      if (!tag) return;
      const e = store.load()[openDate] || { tags: [] };
      if (!e.tags.includes(tag)) toggleTag(tag);
    };
    if (input) {
      mount.querySelector('[data-tag-add]').addEventListener('click', add);
      input.addEventListener('keydown', ev => ev.key === 'Enter' && add());
    }
    all('[data-days-all]', () => {
      showAll = !showAll;
      redraw();
    });
    all('[data-journal-format]', b => {
      format = decodeURIComponent(b.dataset.journalFormat);
      redraw();
    });
    all('[data-journal-split]', b => {
      split = decodeURIComponent(b.dataset.journalSplit);
      redraw();
    });
  }

  return { render, dayCount: days.length };
}
