// ---------- Push/fold results, worked out once per visit ----------
// Each push/fold spot needs its own chart solved (about 50 ms each), and both the Push/fold tab and
// the Review queue need the same answers. They come from here, so the work is done once and the
// second tab opens straight away. Results are kept for this visit only, by hand ID.

import { createPushFoldChecker } from '../engine/pushFoldSpots.js';
import { equityLookup } from '../engine/pushFold.js';
import { sliced } from './loading.js';

const results = new Map(); // hand ID -> checker result
let lookupPromise = null;
let checker = null;

// The preflop equity table is a separate file, loaded only when push/fold is first needed.
export function pushFoldLookup() {
  if (!lookupPromise) {
    lookupPromise = import('../engine/preflopEquity.json').then(m => {
      const eq = equityLookup(m.default);
      checker = createPushFoldChecker(eq);
      return eq;
    });
  }
  return lookupPromise;
}

// Results for these hands (each must have a push/fold spot), in the same order.
// onProgress(done, total) reports how many are worked out.
export async function pushFoldResults(hands, onProgress) {
  await pushFoldLookup();
  const todo = hands.filter(h => !results.has(h.id));
  const already = hands.length - todo.length;
  await sliced(
    todo,
    h => results.set(h.id, checker(h)),
    onProgress && ((done, total) => onProgress(already + done, already + total)),
  );
  return hands.map(h => results.get(h.id));
}
