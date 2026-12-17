// ---------- Background worker: play quality ----------
// Runs on its own thread, so the page stays responsive while thousands of hands are scored.
// It receives the hands' original text (not the parsed objects, which are larger to copy across)
// and the player's range settings, parses each hand itself, and sends results back in batches:
//   in:  { records: [{ id, raw }], rangeSettings }
//   out: { type: 'batch', results: [[id, mistakes], ...] } ... then { type: 'done' }
//        or { type: 'error', message } if something fails (the page then works on its own).

import table from '../engine/preflopEquity.json';
import { equityLookup } from '../engine/pushFold.js';
import { parseHand } from '../engine/parser.js';
import { createQualityScorer } from '../engine/quality.js';

const BATCH = 25;

self.onmessage = e => {
  try {
    const { records, rangeSettings } = e.data;
    const score = createQualityScorer(equityLookup(table), rangeSettings);
    let results = [];
    records.forEach(r => {
      results.push([r.id, score(parseHand(r.raw))]);
      if (results.length >= BATCH) {
        self.postMessage({ type: 'batch', results });
        results = [];
      }
    });
    self.postMessage({ type: 'batch', results });
    self.postMessage({ type: 'done' });
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.message) || err) });
  }
};
