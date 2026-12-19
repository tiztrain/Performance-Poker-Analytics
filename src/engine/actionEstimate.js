// ---------- Estimated equity at Hero's calls and folds, for the flags ----------
// The cheap-fold flag asks "did this fold give up more equity than the call needed?" and the
// call-below-price flag asks "did this call have the equity it needed?". Answering needs the range
// model (engine/rangeModel.js), whose preflop charts load in the background, so the page installs
// an estimator once they are ready (render/rangeEquity.js). Until then, and in tests that don't
// install one, estimatedEquity returns undefined and those flags fall back to the price alone (or
// don't fire). Results are remembered per hand and action, since the estimate is the same every time.

let estimator = null;
const memo = new Map();

// fn(hand, street, index) -> Hero's equity (0..1) or null when it can't be estimated.
export function setEquityEstimator(fn) {
  estimator = fn;
  memo.clear();
}

export function estimatedEquity(hand, street, index) {
  if (!estimator) return undefined;
  const key = hand.id + ':' + street + ':' + index;
  if (!memo.has(key)) memo.set(key, estimator(hand, street, index));
  return memo.get(key);
}
