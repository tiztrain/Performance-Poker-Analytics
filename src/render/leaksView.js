// ---------- Leaks tab ----------
// The leak tracker (engine/leaks) over every loaded hand of one format: up to three priority
// leaks at the top, ranked by recent luck-adjusted cost times confidence, then every leak in a
// table with its Actual and Luck-adjusted "Measured cost vs folding" side by side. "See the hands"
// opens the hands behind a leak in the usual hand table, biggest luck-adjusted loss first, wins
// included. Amounts are always in bb (big blinds), whatever the bb/chips toggle says, since a
// total across hands at different blind levels only makes sense in bb.
//
// All-in luck needs equity sums (engine/allInEv.js), so it is worked out once per visit, in
// slices with a progress bar, only for hands that some detector picks out.
//
// "Analyse biggest areas for improvement" (shown when the chat backend is set up) sends the leak
// table, stats and a sample of hands to Claude through our own API, which holds the key. Each
// suggestion comes back as a rule (engine/leaks/rules.js) that is measured here on every hand; the
// user picks which to track, and tracked ones join the ranking, the tables and the chart.

import { DETECTORS, findLeaks } from '../engine/leaks/leaks.js';
import { analysisContext, createAiLeakStore, readSuggestions, ruleId } from '../engine/leaks/analyse.js';
import { describeRule, ruleDetector } from '../engine/leaks/rules.js';
import { chatEnabled, requestAnalysis } from './chatPanel.js';
import { accessToken, authEnabled, login } from '../auth/session.js';
import { allInLuck } from '../engine/leaks/luck.js';
import { CONFIDENCE_LABELS, CONFIDENCE_SHOWN_AS } from '../engine/leaks/confidence.js';
import { LEAK_CONFIG } from '../engine/leaks/config.js';
import { classifyFormat, FORMAT_ORDER } from '../engine/format.js';
import { createTargetStore, effectiveTargets } from '../engine/targets.js';
import { createFocusStore, focusReport, handsSince, latestSession } from '../engine/leaks/focus.js';
import { formatDateLabel } from '../engine/grouping.js';
import { handDays, leakProgress } from '../engine/leaks/progress.js';
import { bindLineCharts, lineChartHtml } from './trendChart.js';
import { bindChartAndTable, chartAndTableSkeletonHtml } from './table.js';
import { afterPaint, loadingPanelHtml, sliced, updateLoading } from './loading.js';

const signed = (x, digits = 1) => (x === null ? '–' : (x > 0 ? '+' : '') + x.toFixed(digits) + 'bb');
const FORMAT_NAMES = { regular: 'Regular', turbo: 'Turbo', hyper: 'Hyper', satellite: 'Satellite' };
const NO_LUCK = { chips: 0, adjusted: false };
const TREND_WORDS = { improving: 'Improving', worse: 'Getting worse', noChange: 'No clear change' };
// No trend either because every hand is in the recent window (nothing earlier to compare with) or
// because one of the two windows has too few spots.
const trendText = l =>
  l.trend ? TREND_WORDS[l.trend] : l.beforeCostPer100 === null ? 'No earlier hands' : 'Too few to compare';
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
// One colour per measured leak, fixed by its place in the detector list, so a leak keeps its colour
// whichever lines are shown. The dataviz categorical palette's dark steps, checked with its
// validator against the panel colour (#0f2419): all checks pass.
const LEAK_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const MEASURED = DETECTORS.filter(d => d.costType === 'measured');
// Tracked AI suggestions come after the built-in leaks, in the order they were tracked.
const leakColor = id => {
  const ids = [...MEASURED.map(d => d.id), ...aiStore.load().tracked.map(t => t.id)];
  return LEAK_COLORS[Math.max(0, ids.indexOf(id)) % LEAK_COLORS.length];
};
const escapeHtml = s =>
  String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// A detector from a rule the model wrote: its text is shown escaped, never as HTML.
const aiDetector = (id, rule) => {
  const d = ruleDetector(id, rule);
  return { ...d, title: escapeHtml(d.title), advice: escapeHtml(d.advice) };
};

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const targetStore = createTargetStore(browserStorage());
const focusStore = createFocusStore(browserStorage());
const aiStore = createAiLeakStore(browserStorage());

export function createLeaksController(allHands) {
  const byFormat = new Map(FORMAT_ORDER.map(f => [f, []]));
  allHands.forEach(h => byFormat.get(classifyFormat(h.tourney)).push(h));
  const present = FORMAT_ORDER.filter(f => byFormat.get(f).length);
  // Default to the format with the most hands: stats are never blended across formats unless
  // the user picks the labelled "All formats" view.
  let format = present.slice().sort((a, b) => byFormat.get(b).length - byFormat.get(a).length)[0] || 'all';
  let recentHands = LEAK_CONFIG.recentHands;
  const formatHands = () => (format === 'all' ? allHands : byFormat.get(format));
  // The recent window in use: a window at least as big as this format's hands is all of them.
  const effectiveRecent = () => (recentHands >= formatHands().length ? 0 : recentHands);
  let openLeak = null;
  let luckById = null; // hand ID -> all-in luck, once worked out
  let working = false;
  let liveMount = null;
  let analysing = false;
  let analyseStatus = '';
  let shownLines = null; // leak IDs drawn on the progress chart; null = the default set
  const cache = new Map();
  const progressCache = new Map();

  async function computeLuck() {
    if (working) return;
    working = true;
    await afterPaint();
    const measured = DETECTORS.filter(d => d.costType === 'measured');
    const candidates = allHands.filter(h => measured.some(d => d.find(h)));
    const map = new Map();
    await sliced(
      candidates,
      h => map.set(h.id, allInLuck(h)),
      n => updateLoading(liveMount, n, candidates.length),
    );
    luckById = map;
    working = false;
    if (liveMount) render(liveMount);
  }

  // Luck for a hand no built-in detector picked out (one an AI rule found) is worked out when
  // first needed; those are few.
  function luckFor(h) {
    if (!luckById.has(h.id)) luckById.set(h.id, h.streets ? allInLuck(h) : NO_LUCK);
    return luckById.get(h.id) || NO_LUCK;
  }
  function trackedDetectors() {
    return aiStore.detectors().map(d => aiDetector(d.id, d.rule));
  }
  function allDetectors() {
    return [...DETECTORS, ...trackedDetectors()];
  }

  function leaksFor() {
    // Targets only make sense for one format; the blended view has none. They are part of the
    // key, so editing them on the Targets tab shows here.
    const targets = format === 'all' ? {} : effectiveTargets(format, targetStore.load());
    const key =
      format +
      ':' +
      effectiveRecent() +
      ':' +
      JSON.stringify(targets) +
      ':' +
      trackedDetectors()
        .map(d => d.id)
        .join(',');
    if (!cache.has(key)) {
      const hands = format === 'all' ? allHands : byFormat.get(format);
      cache.set(
        key,
        findLeaks(hands, { recentHands: effectiveRecent(), targets, detectors: allDetectors(), luck: luckFor }),
      );
    }
    return cache.get(key);
  }

  function filterButtons() {
    const btn = (attr, value, label, active) =>
      '<button class="filter-btn' + (active ? ' active' : '') + '" ' + attr + '="' + value + '">' + label + '</button>';
    return (
      '<div class="filter-row">' +
      present
        .map(f => btn('data-leak-format', f, FORMAT_NAMES[f] + ' (' + byFormat.get(f).length + ')', format === f))
        .join('') +
      (present.length > 1 ? btn('data-leak-format', 'all', 'All formats (blended)', format === 'all') : '') +
      '</div><div class="filter-row"><span class="quiz-intro" style="margin:0 6px 0 0;">Recent cost from the last</span>' +
      // A window as big as the format's hands is the same as "All hands", which leaves nothing
      // earlier to compare with, so those choices are left out.
      LEAK_CONFIG.recentChoices
        .filter(n => n < formatHands().length)
        .map(n => btn('data-leak-recent', n, n.toLocaleString() + ' hands', effectiveRecent() === n))
        .join('') +
      btn('data-leak-recent', 0, 'All hands', effectiveRecent() === 0) +
      '</div>'
    );
  }

  function seeButton(l) {
    const see = l.n
      ? '<button class="filter-btn' +
        (openLeak === l.detector.id ? ' active' : '') +
        '" data-leak-open="' +
        l.detector.id +
        '">See the hands</button>'
      : '';
    const untrack = l.detector.fromRule
      ? ' <button class="filter-btn" data-leak-untrack="' + l.detector.id + '">Stop tracking</button>'
      : '';
    return see + pinButton(l.detector.id) + untrack;
  }

  // Pin a leak to the Focus panel (at most LEAK_CONFIG.maxFocus), or unpin it.
  function pinButton(id) {
    if (focusStore.isPinned(id))
      return ' <button class="filter-btn active" data-leak-unpin="' + id + '">Unpin</button>';
    if (!focusStore.canPin()) return '';
    return ' <button class="filter-btn" data-leak-pin="' + id + '">Focus on this</button>';
  }

  // How the pinned leaks went in the latest session and since each was pinned.
  function focusHtml(hands) {
    const detectors = allDetectors();
    const pins = focusStore.pins().filter(p => detectors.some(d => d.id === p.id && d.costType === 'measured'));
    if (!pins.length) {
      return (
        '<div class="panel"><h2>Focus</h2><div class="quiz-intro">Pick up to ' +
        LEAK_CONFIG.maxFocus +
        ' leaks to work on with <b>Focus on this</b>. After each session you load, this shows how often the spot ' +
        'came up and how often you followed the plan.</div></div>'
      );
    }
    const session = latestSession(hands);
    const line = (label, r) =>
      label +
      ': ' +
      (r.chances
        ? plural(r.chances, 'chance') + ', followed the plan ' + plural(r.followed, 'time') + '.'
        : 'the spot didn’t come up.');
    return (
      '<div class="panel"><h2>Focus</h2>' +
      pins
        .map(p => {
          const d = detectors.find(x => x.id === p.id);
          const since = handsSince(hands, p.at);
          return (
            '<div class="quiz-intro" style="margin-bottom:12px;"><b>' +
            d.title +
            '</b> ' +
            pinButton(d.id) +
            '<br><i>Plan:</i> ' +
            d.advice +
            '<br>' +
            line(
              'Latest session' + (session.date ? ' (' + formatDateLabel(session.date) + ')' : ''),
              focusReport(d, session.hands),
            ) +
            '<br>' +
            line(
              'Since you picked it (' + formatDateLabel(p.at.slice(0, 10).replace(/-/g, '/')) + ')',
              focusReport(d, since),
            ) +
            '</div>'
          );
        })
        .join('') +
      '<div class="caveat">A chance is a hand where the spot came up; you followed the plan when the leak’s mistake ' +
      'wasn’t made in that hand. The latest session is the last day you played (by tournament start).</div></div>'
    );
  }

  function priorityCards(leaks) {
    if (!leaks.priorities.length) {
      return (
        '<div class="panel"><h2>What to work on first</h2><div class="quiz-intro">No leak is losing over your ' +
        'recent hands with enough spots to judge yet.</div></div>'
      );
    }
    return (
      '<div class="panel"><h2>What to work on first</h2>' +
      leaks.priorities
        .map(
          (l, i) =>
            '<div class="quiz-intro" style="margin-bottom:14px;"><b>' +
            (i + 1) +
            '. ' +
            l.detector.title +
            '</b><br>Costing about ' +
            l.recentCostPer100.toFixed(1) +
            'bb per 100 hands over the last ' +
            leaks.recentHands.toLocaleString() +
            ' hands (luck-adjusted). ' +
            CONFIDENCE_SHOWN_AS[l.confidence.level] +
            ', ' +
            l.n +
            ' ' +
            (l.n === 1 ? 'spot' : 'spots') +
            '. ' +
            trendText(l) +
            '.<br><i>Fix:</i> ' +
            l.detector.advice +
            '<br>' +
            seeButton(l) +
            '</div>',
        )
        .join('') +
      '<div class="caveat">Ranked by recent cost per 100 hands times confidence (low 0.25, medium 0.6, high 1). ' +
      'Several leaks are tested at once, so some false alarms are expected: high confidence is not proof.</div></div>'
    );
  }

  // A suggestion's rule measured on this format's hands, the same way as the built-in leaks.
  const measureCache = new Map();
  function measure(rule, hands) {
    const id = ruleId(rule);
    const key = format + ':' + effectiveRecent() + ':' + id;
    if (!measureCache.has(key)) {
      const r = findLeaks(hands, { recentHands: effectiveRecent(), detectors: [aiDetector(id, rule)], luck: luckFor });
      measureCache.set(key, r.all[0]);
    }
    return measureCache.get(key);
  }

  function verdict(l) {
    if (l.n < LEAK_CONFIG.minSpots) {
      return { holds: false, text: 'Not enough spots yet: ' + plural(l.n, 'spot') + ' in your hands.' };
    }
    const cost = l.costPer100 === null ? '' : signed(-l.costPer100) + ' per 100 hands';
    if (l.costPer100 > 0 && (l.confidence.level === 'likely' || l.confidence.level === 'possible')) {
      return {
        holds: true,
        text:
          'Holds up: ' +
          cost +
          ' over ' +
          plural(l.n, 'spot') +
          ', ' +
          CONFIDENCE_SHOWN_AS[l.confidence.level].toLowerCase() +
          '.',
      };
    }
    if (l.costPer100 > 0)
      return { holds: false, text: 'Not proven: ' + cost + ' over ' + plural(l.n, 'spot') + ', could be chance.' };
    return {
      holds: false,
      text: 'Doesn’t hold up: ' + cost + ' over ' + plural(l.n, 'spot') + ', break-even or better.',
    };
  }

  // "Analyse biggest areas for improvement": the button, then the latest suggestions.
  function analyseHtml(hands) {
    if (!chatEnabled) return '';
    const last = aiStore.load().last;
    const suggestions = last ? readSuggestions(last.suggestions) : [];
    const button =
      '<button class="filter-btn active" data-leak-analyse' +
      (analysing ? ' disabled' : '') +
      '>' +
      (analysing ? 'Analysing…' : 'Analyse biggest areas for improvement') +
      '</button>' +
      (analyseStatus
        ? ' <span class="quiz-intro" style="margin:0 0 0 8px;">' + escapeHtml(analyseStatus) + '</span>'
        : '');
    const rows = suggestions
      .map(s => {
        const head = '<b>' + escapeHtml(s.title) + '</b><br>' + (s.why ? escapeHtml(s.why) + '<br>' : '');
        if (s.kind === 'idea') {
          return (
            '<div class="quiz-intro" style="margin-bottom:14px;opacity:.85">' +
            head +
            '<i>Idea to study:</i> the app can’t measure this one, so it isn’t a proven leak.' +
            (s.advice ? ' ' + escapeHtml(s.advice) : '') +
            '</div>'
          );
        }
        const l = measure(s.rule, hands);
        const v = verdict(l);
        const id = ruleId(s.rule);
        const tracked = aiStore.isTracked(id);
        return (
          '<div class="quiz-intro" style="margin-bottom:14px;' +
          (v.holds ? '' : 'opacity:.75') +
          '">' +
          head +
          '<i>Checks:</i> ' +
          escapeHtml(describeRule(s.rule)) +
          '<br><b>' +
          escapeHtml(v.text) +
          '</b><br>' +
          (tracked
            ? '<button class="filter-btn active" data-leak-untrack="' + id + '">Stop tracking</button>'
            : '<button class="filter-btn" data-leak-track="' + suggestions.indexOf(s) + '">Track this leak</button>') +
          '</div>'
        );
      })
      .join('');
    return (
      '<div class="panel"><h2>Find new leaks with Claude</h2><div class="quiz-intro">Sends your leak table, stats and ' +
      'a sample of hands (opponents shown as Villain) to Claude, which suggests possible leaks. The app then checks ' +
      'each one on <b>all</b> your hands in this format and works out its cost and confidence, the same way as the ' +
      'leaks above. Track the ones that hold up: they join the ranking, the tables and the chart. Each analysis ' +
      'costs money on the app’s Claude account, so it has a small daily limit.</div>' +
      button +
      (last
        ? '<div class="quiz-intro" style="margin-top:14px;">Latest analysis: ' +
          formatDateLabel(last.at.slice(0, 10).replace(/-/g, '/')) +
          (last.format !== format
            ? ' (asked about ' +
              escapeHtml(FORMAT_NAMES[last.format] || 'all formats') +
              ' hands; measured here on this format)'
            : '') +
          '.</div>' +
          rows
        : '') +
      '<div class="caveat">Claude only suggests; the figures are the app’s own measurement. Several ideas are tested ' +
      'at once, so expect some to look like leaks by chance.</div></div>'
    );
  }

  // The top leaks by recent bb lost alone, beside the ranking that also weighs confidence.
  function biggestCostHtml(leaks) {
    const body = leaks.biggestCost.length
      ? leaks.biggestCost
          .map(
            (l, i) =>
              '<div class="quiz-intro" style="margin-bottom:14px;"><b>' +
              (i + 1) +
              '. ' +
              l.detector.title +
              '</b><br>' +
              signed(-l.recentCostPer100) +
              ' per 100 hands (' +
              signed(l.recentAdjustedBB) +
              ' over ' +
              plural(l.recentSpots, 'spot') +
              ' in the last ' +
              leaks.recentHands.toLocaleString() +
              ' hands). ' +
              CONFIDENCE_SHOWN_AS[l.confidence.level] +
              '.<br>' +
              seeButton(l) +
              '</div>',
          )
          .join('')
      : '<div class="quiz-intro">Nothing is losing over your recent hands.</div>';
    return (
      '<div class="panel"><h2>Biggest cost right now</h2>' +
      body +
      '<div class="caveat">Ranked by luck-adjusted bb lost per 100 hands over your recent hands, ignoring ' +
      'confidence. A leak here with low confidence may just be a bad run: check its hands before changing ' +
      'your game.</div></div>'
    );
  }

  // Each leak's cost per 100 hands over time, one line per leak.
  function progressFor(leaks) {
    if (!progressCache.has(leaks)) {
      const hands = format === 'all' ? allHands : byFormat.get(format);
      const days = handDays(hands);
      const lines = leaks.all.map(l => ({ leak: l, points: leakProgress(l.spots, hands, { days }) }));
      progressCache.set(leaks, lines);
    }
    return progressCache.get(leaks);
  }

  function progressHtml(leaks, width) {
    const windowHands = LEAK_CONFIG.progressWindow.toLocaleString();
    const lines = progressFor(leaks).filter(p => p.points.length);
    const intro =
      '<div class="quiz-intro">Each point is one day you played: the luck-adjusted result per 100 hands over ' +
      'your last ' +
      windowHands +
      ' hands up to that day. Losses are below zero; a line climbing toward zero is a leak getting smaller. ' +
      'A leak that comes up rarely moves in steps, so the tooltip and table show how many spots each point ' +
      'is based on. Dashed lines mark when you pinned a leak.</div>';
    if (!lines.length) {
      return (
        '<div class="panel"><h2>Leaks over time</h2>' +
        intro +
        '<div class="quiz-intro">Needs at least ' +
        windowHands +
        ' hands in this format.</div></div>'
      );
    }
    const defaults = new Set([
      ...leaks.priorities.map(l => l.detector.id),
      ...leaks.biggestCost.map(l => l.detector.id),
      ...focusStore.pins().map(p => p.id),
    ]);
    const shown = new Set(
      lines.map(p => p.leak.detector.id).filter(id => (shownLines ? shownLines.has(id) : defaults.has(id))),
    );
    const toggles =
      '<div class="filter-row">' +
      lines
        .map(
          p =>
            '<button class="filter-btn' +
            (shown.has(p.leak.detector.id) ? ' active' : '') +
            '" data-leak-line="' +
            p.leak.detector.id +
            '"><i style="display:inline-block;width:12px;height:2px;vertical-align:middle;margin-right:6px;' +
            'background:' +
            leakColor(p.leak.detector.id) +
            '"></i>' +
            p.leak.detector.title +
            '</button>',
        )
        .join('') +
      '</div>';
    const drawn = lines.filter(p => shown.has(p.leak.detector.id));
    if (!drawn.length) {
      return (
        '<div class="panel"><h2>Leaks over time</h2>' +
        intro +
        toggles +
        '<div class="quiz-intro">Pick a leak above to draw its line.</div></div>'
      );
    }
    // Every line has a point on the same days (once the window fills), so they share one x-axis.
    const dates = drawn[0].points.map(pt => pt.date);
    const pointOn = drawn.map(p => new Map(p.points.map(pt => [pt.date, pt])));
    const markers = focusStore
      .pins()
      .filter(pin => drawn.some(p => p.leak.detector.id === pin.id))
      .map(pin => ({ pin, index: dates.findIndex(d => d.replace(/\//g, '-') >= pin.at) }))
      .filter(m => m.index >= 0)
      .map(m => ({ index: m.index, label: 'Pinned', color: leakColor(m.pin.id) }));
    const cell = (map, d) => {
      const pt = map.get(d);
      return pt ? signed(pt.costPer100) + ' (' + plural(pt.spots, 'spot') + ')' : '–';
    };
    return (
      '<div class="panel"><h2>Leaks over time</h2>' +
      intro +
      toggles +
      lineChartHtml({
        width,
        id: 'leak-progress',
        xLabels: dates.map(formatDateLabel),
        series: drawn.map((p, i) => ({
          name: p.leak.detector.title,
          color: leakColor(p.leak.detector.id),
          kind: 'line',
          values: dates.map(d => (pointOn[i].get(d) ? pointOn[i].get(d).costPer100 : null)),
        })),
        zero: true,
        markers,
        yFmt: v => String(v),
        tooltip: j =>
          '<b>' +
          formatDateLabel(dates[j]) +
          '</b><br>Last ' +
          windowHands +
          ' hands' +
          drawn.map((p, i) => '<br>' + p.leak.detector.title + ': ' + cell(pointOn[i], dates[j])).join(''),
        table: {
          headers: ['Date', ...drawn.map(p => p.leak.detector.title + ' (bb/100)')],
          rows: dates.map(d => [formatDateLabel(d), ...drawn.map((p, i) => cell(pointOn[i], d))]),
        },
      }) +
      '</div>'
    );
  }

  function tableHtml(title, rows, note) {
    if (!rows.length) return '';
    return (
      '<div class="quiz-intro" style="margin-top:16px;"><b>' +
      title +
      '</b></div>' +
      (note ? '<div class="quiz-intro">' + note + '</div>' : '') +
      '<div class="table-scroll"><table class="hand-table"><thead><tr><th>Leak</th><th>Confidence</th><th>Spots</th>' +
      '<th>Actual</th><th>Luck-adjusted</th><th>Per spot (± se)</th><th>Cost per 100 hands</th><th>Trend</th><th></th></tr>' +
      '</thead><tbody>' +
      rows
        .map(
          l =>
            '<tr' +
            (l.confidence.level === 'unproven' || l.confidence.level === 'collecting' ? ' style="opacity:.6"' : '') +
            '><td><b>' +
            l.detector.title +
            '</b>' +
            (l.detector.fromRule
              ? ' <span class="tag" title="Suggested by Claude, measured by the app">AI</span>'
              : '') +
            '</td><td>' +
            CONFIDENCE_LABELS[l.confidence.level] +
            '</td><td class="mono">' +
            l.n +
            '</td><td class="mono">' +
            signed(l.actualBB) +
            '</td><td class="mono">' +
            signed(l.adjustedBB) +
            '</td><td class="mono">' +
            signed(l.confidence.mean, 2) +
            (l.confidence.se === null ? '' : ' ± ' + l.confidence.se.toFixed(2)) +
            '</td><td class="mono">' +
            (l.costPer100 === null ? '–' : signed(-l.costPer100)) +
            '</td><td>' +
            trendText(l) +
            '</td><td>' +
            seeButton(l) +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></div>'
    );
  }

  function allLeaksHtml(leaks, handCount) {
    return (
      '<div class="panel"><h2>Every leak</h2><div class="quiz-intro">Both figures are the <b>Measured cost vs ' +
      'folding</b> over all ' +
      handCount.toLocaleString() +
      ' hands: what you got back at the end of the hand minus what you put in from that decision on. ' +
      '<b>Luck-adjusted</b> replaces an all-in’s result with its expected value when every hand was shown; ' +
      'confidence and ranking use it. Positive amounts made money compared with folding; losses are negative.</div>' +
      tableHtml('Priorities', leaks.priorities) +
      tableHtml('Other losing spots', leaks.others, 'Losing overall, but not among the top three over recent hands.') +
      tableHtml(
        'Fixed',
        leaks.fixed,
        'Losing before your recent hands, break-even or better in them. A leak that starts losing again leaves this list by itself.',
      ) +
      tableHtml('Not a problem', leaks.notALeak, 'Break-even or better on average.') +
      tableHtml(
        'Collecting',
        leaks.collecting,
        'Not enough hands yet: fewer than ' + LEAK_CONFIG.minSpots + ' spots, so never ranked.',
      ) +
      '<div class="caveat">Compared with folding does not prove the play was best (raising might have been ' +
      'better). A hand can show up under two leaks, so do not add the figures together. Amounts are in bb, with ' +
      'no ICM (prize-money effects).</div></div>'
    );
  }

  // Frequency leaks: mistakes of not doing something, so results can't show their cost. Shown
  // with the gap to target and kept apart from the measured leaks.
  function frequencyHtml(leaks) {
    if (!leaks.frequency.length) return '';
    const pct = x => (x === null ? '–' : x.toFixed(1) + '%');
    const rows = leaks.frequency.flatMap(f =>
      f.rows.map(
        (row, i) =>
          '<tr><td>' +
          (i === 0 ? '<b>' + f.detector.title + '</b><br>' : '') +
          row.label +
          '</td><td class="mono">' +
          pct(row.pct) +
          ' (' +
          row.hits +
          '/' +
          row.chances +
          ')</td><td class="mono">' +
          (row.target ? row.target.min + '–' + row.target.max + '%' : '–') +
          '</td><td class="mono">' +
          (row.gap === null || row.gap === undefined
            ? '–'
            : row.gap === 0
              ? 'In range'
              : (row.gap > 0 ? '+' : '') + row.gap.toFixed(1) + ' points') +
          '</td></tr>',
      ),
    );
    return (
      '<div class="panel"><h2>Frequency leaks</h2><div class="quiz-intro">How often you take a line, against ' +
      'your target where there is one. <b>Cost not measurable:</b> these are mistakes of not doing something, so ' +
      'past results can’t show what they cost, and they aren’t ranked with the leaks above.</div>' +
      '<div class="table-scroll"><table class="hand-table"><thead><tr><th>Spot</th><th>You</th><th>Target</th>' +
      '<th>Gap</th></tr></thead><tbody>' +
      rows.join('') +
      '</tbody></table></div><div class="caveat">' +
      leaks.frequency.map(f => '<b>' + f.detector.title + ':</b> ' + f.detector.advice).join('<br>') +
      '</div></div>'
    );
  }

  function render(mount) {
    liveMount = mount;
    if (!luckById) {
      mount.innerHTML = loadingPanelHtml('Leaks', 'Taking the luck out of all-ins…');
      computeLuck();
      return;
    }
    const hands = format === 'all' ? allHands : byFormat.get(format);
    const leaks = leaksFor();
    mount.innerHTML =
      '<div class="panel"><h2>Leaks</h2><div class="quiz-intro">Spots where a common mistake may be costing you, ' +
      'across your saved hands.' +
      (format === 'all' ? ' <b>All formats are blended in this view.</b>' : '') +
      '</div>' +
      filterButtons() +
      '</div>' +
      focusHtml(hands) +
      '<div class="leak-tops">' +
      priorityCards(leaks) +
      biggestCostHtml(leaks) +
      '</div>' +
      progressHtml(leaks, Math.max(300, Math.min(1100, (mount.clientWidth || 960) - 40))) +
      analyseHtml(hands) +
      allLeaksHtml(leaks, hands.length) +
      frequencyHtml(leaks) +
      '<div id="leak-hands"></div>';

    mount.querySelectorAll('[data-leak-format]').forEach(b =>
      b.addEventListener('click', () => {
        format = b.dataset.leakFormat;
        openLeak = null;
        render(mount);
      }),
    );
    mount.querySelectorAll('[data-leak-recent]').forEach(b =>
      b.addEventListener('click', () => {
        recentHands = Number(b.dataset.leakRecent);
        render(mount);
      }),
    );
    bindLineCharts(mount);
    mount.querySelectorAll('[data-leak-line]').forEach(b =>
      b.addEventListener('click', () => {
        const id = b.dataset.leakLine;
        if (!shownLines)
          shownLines = new Set([...mount.querySelectorAll('[data-leak-line].active')].map(x => x.dataset.leakLine));
        if (shownLines.has(id)) shownLines.delete(id);
        else shownLines.add(id);
        render(mount);
      }),
    );
    const analyseBtn = mount.querySelector('[data-leak-analyse]');
    if (analyseBtn) {
      analyseBtn.addEventListener('click', async () => {
        if (analysing) return;
        if (authEnabled && !accessToken()) return login();
        analysing = true;
        analyseStatus = 'Claude is reading your hands. This takes up to half a minute.';
        render(mount);
        const formatName = format === 'all' ? 'All formats (blended)' : FORMAT_NAMES[format];
        const res = await requestAnalysis(analysisContext(leaks, hands, { formatName }));
        analysing = false;
        if (res.error) analyseStatus = res.error;
        else {
          aiStore.saveLast(format, readSuggestions(res.suggestions));
          analyseStatus =
            res.remainingToday === undefined
              ? ''
              : res.remainingToday + (res.remainingToday === 1 ? ' analysis' : ' analyses') + ' left today.';
        }
        if (liveMount) render(liveMount);
      });
    }
    mount.querySelectorAll('[data-leak-track]').forEach(b =>
      b.addEventListener('click', () => {
        const s = readSuggestions(aiStore.load().last.suggestions)[Number(b.dataset.leakTrack)];
        if (s && s.rule) aiStore.track(s.rule);
        render(mount);
      }),
    );
    mount.querySelectorAll('[data-leak-untrack]').forEach(b =>
      b.addEventListener('click', () => {
        aiStore.untrack(b.dataset.leakUntrack);
        if (focusStore.isPinned(b.dataset.leakUntrack)) focusStore.unpin(b.dataset.leakUntrack);
        render(mount);
      }),
    );
    mount.querySelectorAll('[data-leak-pin]').forEach(b =>
      b.addEventListener('click', () => {
        focusStore.pin(b.dataset.leakPin);
        render(mount);
      }),
    );
    mount.querySelectorAll('[data-leak-unpin]').forEach(b =>
      b.addEventListener('click', () => {
        focusStore.unpin(b.dataset.leakUnpin);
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

    const leak = leaks.all.find(l => l.detector.id === openLeak);
    if (!leak) return;
    const handsMount = mount.querySelector('#leak-hands');
    handsMount.innerHTML =
      '<div class="panel"><h2>' +
      leak.detector.title +
      '</h2><div class="quiz-intro"><b>Fix:</b> ' +
      leak.detector.advice +
      ' Biggest luck-adjusted loss first; wins are listed too. Click a hand to open it.</div></div>' +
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
            (s.adjustedBB >= 0 ? 'win' : 'lose') +
            '" title="Measured cost vs folding">' +
            s.street +
            ' ' +
            s.action +
            ': ' +
            signed(s.adjustedBB, 2) +
            (s.luckAdjusted ? ' luck-adjusted, ' + signed(s.actualBB, 2) + ' actual' : '') +
            ' vs folding</span>'
          );
        },
      },
    );
  }

  return { render };
}
