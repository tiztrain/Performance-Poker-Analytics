// ---------- Leak tracker: "Analyse biggest areas for improvement" ----------
// Builds what is sent to Claude (the leak table, stats and a sample of hands, opponents shown as
// Villain), reads the suggestions that come back, and keeps the ones the user chose to track.
// Claude only suggests: each rule is checked by validateRule and measured on every hand by the
// same code as the built-in detectors, so the cost and confidence shown are the app's own.

import { handToClaudeText } from '../handSummary.js';
import { handSortKey } from '../grouping.js';
import { computeStats } from '../stats.js';
import { CONFIDENCE_SHOWN_AS } from './confidence.js';
import { ruleDetector, validateRule } from './rules.js';

export const ANALYSIS_CONFIG = { maxChars: 60000, lossHands: 20, otherHands: 10 };
const SAMPLE_NOTE =
  'Hands are a sample, weighted to losses: the biggest losses where Hero put chips in, plus some spread over time.';

const pctText = v => (v === null || v === undefined ? 'n/a' : Number(v).toFixed(1) + '%');
const bbText = v => (v > 0 ? '+' : '') + v.toFixed(1) + 'bb';

// Hands for the sample: the biggest losses where Hero put chips in voluntarily, then hands spread
// evenly over time. Oldest first, so Claude reads them in order.
export function sampleHands(hands, config = ANALYSIS_CONFIG) {
  const played = hands.filter(
    h =>
      h.heroNetBB !== null &&
      h.streets.preflop.some(a => a.player === 'Hero' && a.action !== 'post' && a.action !== 'fold'),
  );
  const losses = played
    .filter(h => h.heroNetBB < 0)
    .sort((a, b) => a.heroNetBB - b.heroNetBB)
    .slice(0, config.lossHands);
  const taken = new Set(losses.map(h => h.id));
  const rest = played.filter(h => !taken.has(h.id)).sort((a, b) => (handSortKey(a) < handSortKey(b) ? -1 : 1));
  const step = rest.length / Math.max(1, config.otherHands);
  const spread = [];
  for (let i = 0; i < config.otherHands && i * step < rest.length; i++) spread.push(rest[Math.floor(i * step)]);
  return [...losses, ...spread].sort((a, b) => (handSortKey(a) < handSortKey(b) ? -1 : 1));
}

// The text sent to Claude. `leaks` is a findLeaks result for `hands`; `formatName` labels them.
export function analysisContext(leaks, hands, { formatName = 'All formats', config = ANALYSIS_CONFIG } = {}) {
  const s = computeStats(hands);
  const lines = [
    `Player's saved hands: ${hands.length.toLocaleString('en')} tournament hands, format: ${formatName}.`,
    '',
    'Stats: ' +
      [
        ['VPIP', s.vpip],
        ['PFR', s.pfr],
        ['3-bet', s.threeBet],
        ['Fold to 3-bet', s.foldToThreeBet],
        ['C-bet', s.cbet],
        ['Fold to c-bet', s.foldToCbet],
        ['Check-raise', s.checkRaise],
        ['WTSD', s.wtsd],
        ['W$SD', s.wsd],
      ]
        .map(([k, v]) => k + ' ' + pctText(v))
        .join(', ') +
      (s.aggressionFactor ? ', aggression factor ' + s.aggressionFactor : '') +
      '.',
    '',
    'Leaks the app already tracks (luck-adjusted result compared with folding, over all these hands):',
  ];
  leaks.all.forEach(l => {
    lines.push(
      `- ${l.detector.title}: ${l.n} ${l.n === 1 ? 'spot' : 'spots'}, ${bbText(l.adjustedBB)} in total` +
        (l.costPer100 === null ? '' : `, ${bbText(-l.costPer100)} per 100 hands`) +
        `, ${CONFIDENCE_SHOWN_AS[l.confidence.level].toLowerCase()}.`,
    );
  });
  leaks.frequency.forEach(f =>
    f.rows.forEach(r => lines.push(`- ${f.detector.title}, ${r.label}: ${r.chances} chances, ${pctText(r.pct)}.`)),
  );
  lines.push('', SAMPLE_NOTE, '');
  let text = lines.join('\n');
  for (const h of sampleHands(hands, config)) {
    const one = '---\n' + handToClaudeText(h, [], { instruction: '' }).trim() + '\n';
    if (text.length + one.length > config.maxChars) break;
    text += one;
  }
  return text;
}

// The model's suggestions, each checked. A suggestion with a rule that passes is measurable;
// one without a rule, or whose rule fails the checks, is an idea to study.
export function readSuggestions(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .filter(s => s && typeof s === 'object' && typeof s.title === 'string' && s.title.trim())
    .slice(0, 10)
    .map(s => {
      const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
      const base = { title: text(s.title, 80), why: text(s.why, 500), advice: text(s.advice, 300) };
      if (!s.rule || typeof s.rule !== 'object') return { ...base, kind: 'idea', errors: [] };
      const { rule, errors } = validateRule({
        ...s.rule,
        title: base.title,
        advice: base.advice || base.title,
        why: base.why,
      });
      return rule ? { ...base, kind: 'rule', rule, errors } : { ...base, kind: 'idea', errors };
    });
}

// A stable ID for a rule, from its contents, so the same suggestion tracked twice is one leak.
export function ruleId(rule) {
  const key = JSON.stringify(rule, Object.keys(rule).sort());
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  return 'ai-' + (h >>> 0).toString(36);
}

// Saved in localStorage under 'aiLeaks.v1' (synced when signed in):
//   { tracked: [{ id, rule, at }], last: { at, format, suggestions } }
// `last` keeps the latest analysis so a reload doesn't lose what was paid for.
export function createAiLeakStore(storage) {
  const KEY = 'aiLeaks.v1';
  const load = () => {
    try {
      const v = JSON.parse(storage.getItem(KEY) || '{}');
      return { tracked: Array.isArray(v.tracked) ? v.tracked : [], last: v.last || null };
    } catch {
      return { tracked: [], last: null };
    }
  };
  const save = v => storage.setItem(KEY, JSON.stringify(v));
  return {
    load,
    // Detectors for the tracked rules; any that no longer pass the checks are skipped.
    detectors() {
      return load()
        .tracked.map(t => ({ t, checked: validateRule(t.rule) }))
        .filter(x => x.checked.rule)
        .map(x => ruleDetector(x.t.id, x.checked.rule));
    },
    isTracked: id => load().tracked.some(t => t.id === id),
    track(rule, now = new Date()) {
      const v = load();
      const id = ruleId(rule);
      if (!v.tracked.some(t => t.id === id)) v.tracked.push({ id, rule, at: now.toISOString().slice(0, 10) });
      save(v);
      return id;
    },
    untrack(id) {
      const v = load();
      v.tracked = v.tracked.filter(t => t.id !== id);
      save(v);
    },
    saveLast(format, suggestions, now = new Date()) {
      const v = load();
      v.last = { at: now.toISOString(), format, suggestions };
      save(v);
    },
  };
}
