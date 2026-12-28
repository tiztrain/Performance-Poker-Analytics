// ---------- Leak tracker: how sure the app is that a leak is real ----------
// Each spot's luck-adjusted result is one sample. The mean is the average result per spot, and
// the standard error (se: standard deviation ÷ √n, roughly how far the mean could be off from
// the true figure by chance) says how much to trust it. A loss bigger than two standard errors
// is unlikely to be bad luck alone, but with several leaks tested at once some false alarms are
// expected, so "Likely" is not proof.

import { LEAK_CONFIG } from './config.js';

export const CONFIDENCE_LABELS = {
  collecting: 'Collecting',
  notALeak: 'Not a leak',
  unproven: 'Unproven',
  possible: 'Possible',
  likely: 'Likely',
};

// The page shows these words for each level.
export const CONFIDENCE_SHOWN_AS = {
  collecting: 'Not enough hands yet',
  notALeak: 'Not a problem',
  unproven: 'Low confidence',
  possible: 'Medium confidence',
  likely: 'High confidence',
};

export function meanAndSe(values) {
  const n = values.length;
  if (!n) return { n: 0, mean: null, se: null };
  const mean = values.reduce((s, v) => s + v, 0) / n;
  if (n < 2) return { n, mean, se: null };
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1);
  return { n, mean, se: Math.sqrt(variance) / Math.sqrt(n) };
}

// { n, mean, se, level } where level is one of the CONFIDENCE_LABELS keys.
export function confidenceOf(values, config = LEAK_CONFIG) {
  const s = meanAndSe(values);
  let level;
  if (s.n < config.minSpots) level = 'collecting';
  else if (s.mean >= 0) level = 'notALeak';
  else if (!(s.se > 0))
    level = 'likely'; // every spot lost the same amount
  else {
    const ses = -s.mean / s.se;
    level = ses < 1 ? 'unproven' : ses <= 2 ? 'possible' : 'likely';
  }
  return { ...s, level };
}
