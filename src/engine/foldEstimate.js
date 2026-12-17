// ---------- Estimated equity at Hero's folds, for the cheap-fold flag ----------
// The cheap-fold flag asks "did this fold give up more equity than the call needed?". Answering
// needs the range model (engine/rangeModel.js), whose preflop charts load in the background, so the
// page installs an estimator once they are ready (render/rangeEquity.js). Until then, and in tests
// that don't install one, foldEquity returns undefined and the flag falls back to the price alone.
// Results are remembered per hand and action, since the estimate is the same every time.

let estimator = null;
const memo = new Map();

// fn(hand, street, index) -> Hero's equity (0..1) or null when it can't be estimated.
export function setFoldEstimator(fn) {
  estimator = fn;
  memo.clear();
}

export function foldEquity(hand, street, index) {
  if (!estimator) return undefined;
  const key = hand.id + ':' + street + ':' + index;
  if (!memo.has(key)) memo.set(key, estimator(hand, street, index));
  return memo.get(key);
}
