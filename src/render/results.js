import {
  groupByTournament,
  groupStartDate,
  distinctGroupDates,
  formatDateLabel,
  handSortKey,
} from '../engine/grouping.js';
import { FORMAT_ORDER, FORMAT_LABELS } from '../engine/format.js';
import { setCurrentRerender } from '../state.js';
import { renderStatsAndTable, renderCombined } from './table.js';
import { dayFormatFilterHtml, dayDateFilterHtml, dayComparisonHtml } from './dayCompare.js';
import { createQuizController } from './quiz.js';
import { createAllInController } from './allInEvView.js';
import { createPushFoldController } from './pushFoldView.js';
import { createReviewQueueController } from './reviewQueueView.js';
import { createRangesController } from './rangesView.js';
import { createBluffsController } from './bluffsView.js';
import { createQualityController } from './qualityView.js';
import { createTrendsController } from './trendsView.js';
import { createJournalController } from './journalView.js';
import { createLeaksController } from './leaksView.js';
import { bindTargetEditors, targetsPageHtml } from './statGrid.js';

export function renderResults(allHands) {
  const container = document.getElementById('results');
  const allGroups = groupByTournament(allHands);
  allGroups.forEach(g => {
    g.startDate = groupStartDate(g);
  });
  const allDates = distinctGroupDates(allGroups);
  // Created once per load, so redraws (e.g. the BB/chips toggle) keep your place in the quiz.
  const quiz = createQuizController(allHands);
  const allIns = createAllInController(allHands);
  const pushFold = createPushFoldController(allHands);
  const reviewQueue = createReviewQueueController(allHands);
  const rangesView = createRangesController();
  const bluffs = createBluffsController(allHands);
  const quality = createQualityController(allHands);
  const trends = createTrendsController(allHands, { quality, allIns });
  const journal = createJournalController(allHands, { quality, allIns });
  const leaks = createLeaksController(allHands);

  // Tournament selection persists by the group's unique key (name+tournamentId, not
  // name alone - recurring tournaments reuse the same display name every occurrence)
  // so it survives the date filter narrowing which tournaments are in view.
  // The page opens with no dates and no tournaments selected (the owner's choice), so you pick the
  // day you want to review first. With a single date there is nothing to choose, so it starts selected.
  let selectedDates = new Set(allDates.length === 1 ? allDates : []);
  let selectedTourneys = new Set();
  // Last-N-hands window for the stats view: 0 means every hand.
  let handWindow = 0;
  const sortedAll = allHands
    .slice()
    .sort((a, b) => (handSortKey(a) < handSortKey(b) ? -1 : handSortKey(a) > handSortKey(b) ? 1 : 0));
  let windowCache = { n: 0, groups: allGroups };
  // 'filter': the usual date + tournament selector driving the stats/table below.
  // 'daycompare': a single standalone table comparing every date, independent of selection.
  // 'quiz': the hand-reading quiz over every loaded showdown hand.
  // 'allin': all-in EV (expected value) for every measurable all-in in the loaded hands.
  let activeView = 'filter';
  // Which formats count toward the day-by-day comparison (independent of the tournament
  // selection in the "Filter by date" view) - defaults to everything.
  let selectedDayFormats = new Set(FORMAT_ORDER);
  // Which tournament-start dates count toward the day-by-day comparison - independent of
  // selectedDates above (that one drives the "Filter by date" view's own selection state).
  // Uses the same tournament-start-date grouping as the main filter, so a tournament that runs
  // past midnight stays together under the day it started rather than splitting across dates.
  let selectedDayDates = new Set(allDates);

  // Views are grouped into three sections; each remembers the view last used in it.
  const GROUPS = [
    { id: 'results', label: 'Results' },
    { id: 'study', label: 'Study' },
    { id: 'settings', label: 'Settings' },
  ];
  const lastInGroup = { results: 'filter', study: 'review', settings: 'ranges' };
  function viewsInGroup(group) {
    const multiDay = allDates.length > 1;
    if (group === 'results') {
      return [
        ['filter', multiDay ? 'Filter by date' : 'Stats and hands'],
        ...(multiDay ? [['daycompare', 'Day comparison']] : []),
        ['allin', 'All-in EV (' + allIns.spotCount + ')'],
        ['quality', 'Play quality'],
        ['trends', 'Trends'],
        ['journal', 'Day journal'],
      ];
    }
    if (group === 'study') {
      return [
        ['review', 'Review queue'],
        ['leaks', 'Leaks'],
        ['quiz', 'Hand-reading quiz (' + quiz.itemCount + ')'],
        ['bluffs', 'Bluffs'],
        ['pushfold', 'Push/fold (' + pushFold.spotCount + ')'],
      ];
    }
    return [
      ['ranges', 'Ranges'],
      ['targets', 'Targets'],
    ];
  }
  const groupOf = view => GROUPS.find(g => viewsInGroup(g.id).some(([v]) => v === view)).id;

  function viewToggleHtml() {
    const current = groupOf(activeView);
    lastInGroup[current] = activeView;
    const tab = ([view, label]) =>
      '<button class="filter-btn view-tab' +
      (activeView === view ? ' active' : '') +
      '" data-view="' +
      view +
      '">' +
      label +
      '</button>';
    return (
      '<div class="panel"><nav class="nav-groups" aria-label="Sections">' +
      GROUPS.map(
        g =>
          '<button class="nav-group' +
          (g.id === current ? ' active' : '') +
          '" data-group="' +
          g.id +
          '">' +
          g.label +
          '</button>',
      ).join('') +
      '</nav><div class="filter-row">' +
      viewsInGroup(current).map(tab).join('') +
      '</div></div>'
    );
  }

  function windowGroups() {
    if (!handWindow || handWindow >= allHands.length) return allGroups;
    if (windowCache.n !== handWindow) {
      const ids = new Set(sortedAll.slice(-handWindow).map(h => h.id));
      windowCache = {
        n: handWindow,
        groups: allGroups.map(g => ({ ...g, hands: g.hands.filter(h => ids.has(h.id)) })).filter(g => g.hands.length),
      };
    }
    return windowCache.groups;
  }

  function dateFilteredGroups() {
    if (allDates.length <= 1) return windowGroups();
    return windowGroups().filter(g => !g.startDate || selectedDates.has(g.startDate));
  }

  // Only offered once there are enough hands for a window to matter.
  function windowBarHtml() {
    if (allHands.length <= 1000) return '';
    const options = [[0, 'All ' + allHands.length.toLocaleString() + ' hands']];
    if (allHands.length > 5000) options.push([5000, 'Last 5,000']);
    options.push([1000, 'Last 1,000']);
    return (
      '<div class="panel"><h2>Hands to include</h2><div class="filter-row">' +
      options
        .map(
          ([n, label]) =>
            '<button class="filter-btn window-tab' +
            (handWindow === n ? ' active' : '') +
            '" data-window="' +
            n +
            '">' +
            label +
            '</button>',
        )
        .join('') +
      '</div><div class="caveat">Your most recent hands by time, so you can see whether recent play differs from ' +
      'your long-run numbers. Date and tournament filters below apply within this window.</div></div>'
    );
  }

  function dateBarHtml() {
    if (allDates.length <= 1) return '';
    let h =
      '<div class="panel"><h2>' +
      allDates.length +
      ' dates detected — filter which days to include</h2><div class="filter-row">';
    h += '<button class="filter-btn all-btn" data-all-dates="1">All dates</button>';
    h += '<button class="filter-btn clear-btn" data-clear-dates="1">Clear dates</button>';
    allDates.forEach(d => {
      h +=
        '<button class="filter-btn date-tab' +
        (selectedDates.has(d) ? ' active' : '') +
        '" data-date="' +
        d +
        '">' +
        formatDateLabel(d) +
        '</button>';
    });
    h +=
      '</div><div class="caveat">A tournament is counted on the day it started, so one that runs past midnight stays together in a single day rather than being split.</div></div>';
    return h;
  }

  function tourneyBarHtml(groups) {
    if (groups.length <= 1) return '';
    const visibleKeys = groups.map(g => g.key);
    const allSelected = visibleKeys.length > 0 && visibleKeys.every(k => selectedTourneys.has(k));
    const presentFormats = FORMAT_ORDER.filter(f => groups.some(g => g.format === f));
    // Recurring tournaments (e.g. a nightly event) reuse the same display name every
    // occurrence - disambiguate those with their start date so they're distinguishable
    // in the list instead of looking like duplicates of the same entry.
    const nameCounts = {};
    groups.forEach(g => {
      nameCounts[g.name] = (nameCounts[g.name] || 0) + 1;
    });
    let h =
      '<div class="panel"><h2>' +
      groups.length +
      ' tournament' +
      (groups.length === 1 ? '' : 's') +
      ' in the current view — select one or more to combine</h2><div class="filter-row">';
    h +=
      '<button class="filter-btn all-btn' +
      (allSelected ? ' active' : '') +
      '" data-all-tourneys="1">All tournaments</button>';
    h += '<button class="filter-btn clear-btn" data-clear-tourneys="1">Clear</button>';
    if (presentFormats.length > 1) {
      presentFormats.forEach(f => {
        const keysInFormat = groups.filter(g => g.format === f).map(g => g.key);
        const formatAllSelected = keysInFormat.every(k => selectedTourneys.has(k));
        const label = f.charAt(0).toUpperCase() + f.slice(1);
        h +=
          '<button class="filter-btn all-btn fmt-toggle-' +
          f +
          (formatAllSelected ? ' active' : '') +
          '" data-all-format="' +
          f +
          '">All <span class="' +
          (formatAllSelected ? '' : 'fmt-' + f) +
          '">' +
          label +
          '</span></button>';
      });
    }
    groups.forEach(g => {
      // Truncate the name portion only, so the disambiguating date (the part that
      // actually distinguishes same-named recurring tournaments) never gets clipped.
      const disambig = nameCounts[g.name] > 1 && g.startDate ? ' · ' + formatDateLabel(g.startDate) : '';
      const maxNameLen = Math.max(10, 40 - disambig.length);
      const shortName = (g.name.length > maxNameLen ? g.name.slice(0, maxNameLen) + '…' : g.name) + disambig;
      const isActive = selectedTourneys.has(g.key);
      const fmtSuffix =
        g.format !== 'regular'
          ? ', <span class="' + (isActive ? '' : 'fmt-' + g.format) + '">' + FORMAT_LABELS[g.format] + '</span>'
          : '';
      h +=
        '<button class="filter-btn tourney-tab' +
        (isActive ? ' active' : '') +
        '" data-key="' +
        encodeURIComponent(g.key) +
        '">' +
        shortName +
        ' (' +
        g.hands.length +
        fmtSuffix +
        ')</button>';
    });
    h +=
      '</div><div class="caveat">Click to toggle tournaments in or out of the combined view below, or use "All tournaments" (or a format\'s "All" button) for everything currently in view. Each format (regular, turbo, hyper, satellite) always gets its own stats panel and they\'re never blended into one frequency number — the hand table does combine everything selected, since that\'s just your actual bb results, not a derived stat.</div></div>';
    return h;
  }

  function rerender() {
    if (activeView === 'targets') {
      container.innerHTML = viewToggleHtml() + '<div id="targets-mount">' + targetsPageHtml() + '</div>';
      bindTargetEditors(document.getElementById('targets-mount'));
      bindBars();
      return;
    }
    if (activeView === 'journal') {
      container.innerHTML = viewToggleHtml() + '<div id="journal-mount"></div>';
      journal.render(document.getElementById('journal-mount'));
      bindBars();
      return;
    }
    if (activeView === 'trends') {
      container.innerHTML = viewToggleHtml() + '<div id="trends-mount"></div>';
      trends.render(document.getElementById('trends-mount'));
      bindBars();
      return;
    }
    if (activeView === 'quality') {
      container.innerHTML = viewToggleHtml() + '<div id="quality-mount"></div>';
      quality.render(document.getElementById('quality-mount'));
      bindBars();
      return;
    }
    if (activeView === 'leaks') {
      container.innerHTML = viewToggleHtml() + '<div id="leaks-mount"></div>';
      leaks.render(document.getElementById('leaks-mount'));
      bindBars();
      return;
    }
    if (activeView === 'bluffs') {
      container.innerHTML = viewToggleHtml() + '<div id="bluffs-mount"></div>';
      bluffs.render(document.getElementById('bluffs-mount'));
      bindBars();
      return;
    }
    if (activeView === 'ranges') {
      container.innerHTML = viewToggleHtml() + '<div id="ranges-mount"></div>';
      rangesView.render(document.getElementById('ranges-mount'));
      bindBars();
      return;
    }
    if (activeView === 'review') {
      container.innerHTML = viewToggleHtml() + '<div id="rq-mount"></div>';
      reviewQueue.render(document.getElementById('rq-mount'));
      bindBars();
      return;
    }
    if (activeView === 'pushfold') {
      container.innerHTML = viewToggleHtml() + '<div id="pf-mount"></div>';
      pushFold.render(document.getElementById('pf-mount'));
      bindBars();
      return;
    }
    if (activeView === 'allin') {
      container.innerHTML = viewToggleHtml() + '<div id="allin-mount"></div>';
      allIns.render(document.getElementById('allin-mount'));
      bindBars();
      return;
    }
    if (activeView === 'quiz') {
      container.innerHTML = viewToggleHtml() + '<div id="quiz-mount"></div>';
      quiz.render(document.getElementById('quiz-mount'));
      bindBars();
      return;
    }
    if (activeView === 'daycompare') {
      const bodyHtml =
        viewToggleHtml() +
        dayFormatFilterHtml(allGroups, selectedDayFormats) +
        dayDateFilterHtml(allGroups, selectedDayDates) +
        dayComparisonHtml(allGroups, selectedDayFormats, selectedDayDates);
      container.innerHTML = bodyHtml;
      bindBars();
      return;
    }

    const groups = dateFilteredGroups();
    const visibleKeys = groups.map(g => g.key);

    let bodyHtml = viewToggleHtml();
    bodyHtml += windowBarHtml();
    bodyHtml += dateBarHtml();

    if (allDates.length > 1 && selectedDates.size === 0) {
      bodyHtml +=
        '<div class="panel"><div class="empty-state" style="padding:30px 20px;">Pick a date above (or All dates) to see its tournaments.</div></div>';
      container.innerHTML = bodyHtml;
      bindBars();
      return;
    }

    if (groups.length === 0) {
      bodyHtml +=
        '<div class="panel"><div class="empty-state" style="padding:30px 20px;">No hands in the current view.</div></div>';
      container.innerHTML = bodyHtml;
      bindBars();
      return;
    }

    if (groups.length === 1) {
      // Only one tournament visible - no tournament selector needed.
      bodyHtml += '<div id="tourney-mount"></div>';
      container.innerHTML = bodyHtml;
      bindBars();
      renderStatsAndTable(groups[0].hands, document.getElementById('tourney-mount'), groups[0].format);
      return;
    }

    bodyHtml += tourneyBarHtml(groups);
    bodyHtml += '<div id="tourney-mount"></div>';
    container.innerHTML = bodyHtml;

    const activeKeys = new Set([...selectedTourneys].filter(k => visibleKeys.includes(k)));
    const mount = document.getElementById('tourney-mount');
    if (activeKeys.size === 0) {
      mount.innerHTML =
        '<div class="panel"><div class="empty-state" style="padding:30px 20px;">Pick a tournament above (or All tournaments) to see its stats.</div></div>';
      bindBars();
      return;
    }
    const selectedHands = [];
    groups.forEach(g => {
      if (activeKeys.has(g.key)) selectedHands.push(...g.hands);
    });
    renderCombined(selectedHands, mount, activeKeys.size);
    bindBars();
  }

  function bindBars() {
    container.querySelectorAll('.nav-group').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = lastInGroup[btn.dataset.group];
        if (target === activeView) return;
        activeView = target;
        rerender();
      });
    });
    container.querySelectorAll('.window-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        handWindow = Number(btn.dataset.window);
        rerender();
      });
    });
    container.querySelectorAll('.view-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.view === activeView) return;
        activeView = btn.dataset.view;
        rerender();
      });
    });

    container.querySelectorAll('[data-day-format]').forEach(btn => {
      btn.addEventListener('click', () => {
        const f = btn.dataset.dayFormat;
        if (selectedDayFormats.has(f)) selectedDayFormats.delete(f);
        else selectedDayFormats.add(f);
        rerender();
      });
    });
    const clearDayFormatBtn = container.querySelector('[data-day-format-clear]');
    if (clearDayFormatBtn) {
      clearDayFormatBtn.addEventListener('click', () => {
        selectedDayFormats = new Set();
        rerender();
      });
    }

    const allDayDatesBtn = container.querySelector('[data-day-date-all]');
    if (allDayDatesBtn) {
      allDayDatesBtn.addEventListener('click', () => {
        selectedDayDates = new Set(allDates);
        rerender();
      });
    }
    const clearDayDatesBtn = container.querySelector('[data-day-date-clear]');
    if (clearDayDatesBtn) {
      clearDayDatesBtn.addEventListener('click', () => {
        selectedDayDates = new Set();
        rerender();
      });
    }
    container.querySelectorAll('[data-day-date]').forEach(btn => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.dayDate;
        if (selectedDayDates.has(d)) selectedDayDates.delete(d);
        else selectedDayDates.add(d);
        rerender();
      });
    });

    const allDatesBtn = container.querySelector('[data-all-dates]');
    if (allDatesBtn) {
      allDatesBtn.addEventListener('click', () => {
        selectedDates = selectedDates.size === allDates.length ? new Set() : new Set(allDates);
        rerender();
      });
    }
    const clearDatesBtn = container.querySelector('[data-clear-dates]');
    if (clearDatesBtn) {
      clearDatesBtn.addEventListener('click', () => {
        selectedDates = new Set();
        rerender();
      });
    }
    container.querySelectorAll('.date-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.date;
        if (selectedDates.has(d)) selectedDates.delete(d);
        else selectedDates.add(d);
        rerender();
      });
    });

    const allTourneysBtn = container.querySelector('[data-all-tourneys]');
    if (allTourneysBtn) {
      allTourneysBtn.addEventListener('click', () => {
        const groups = dateFilteredGroups();
        const visibleKeys = groups.map(g => g.key);
        const allSelected = visibleKeys.length > 0 && visibleKeys.every(k => selectedTourneys.has(k));
        selectedTourneys = allSelected ? new Set() : new Set(visibleKeys);
        rerender();
      });
    }
    const clearTourneysBtn = container.querySelector('[data-clear-tourneys]');
    if (clearTourneysBtn) {
      clearTourneysBtn.addEventListener('click', () => {
        selectedTourneys = new Set();
        rerender();
      });
    }
    container.querySelectorAll('[data-all-format]').forEach(btn => {
      btn.addEventListener('click', () => {
        const format = btn.dataset.allFormat;
        const groups = dateFilteredGroups();
        const keysInFormat = groups.filter(g => g.format === format).map(g => g.key);
        const formatAllSelected = keysInFormat.length > 0 && keysInFormat.every(k => selectedTourneys.has(k));
        if (formatAllSelected) {
          keysInFormat.forEach(k => selectedTourneys.delete(k));
        } else {
          keysInFormat.forEach(k => selectedTourneys.add(k));
        }
        rerender();
      });
    });
    container.querySelectorAll('.tourney-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = decodeURIComponent(btn.dataset.key);
        if (selectedTourneys.has(key)) selectedTourneys.delete(key);
        else selectedTourneys.add(key);
        rerender();
      });
    });
  }

  setCurrentRerender(rerender);
  rerender();
}
