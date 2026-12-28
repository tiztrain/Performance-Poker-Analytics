// ---------- Leak tracker: thresholds in one place ----------
// Every number the Leaks page uses to judge a leak. Change them here, not in the code that uses
// them. See docs/LEAK_TRACKER_SPEC.md section 5.

export const LEAK_CONFIG = {
  // Under this many spots a leak is "Collecting": not enough hands yet, never ranked.
  minSpots: 20,
  // Confidence uses every hand; cost for ranking uses only the most recent this many hands, so a
  // fixed leak drops down the list. The page lets the user change it.
  recentHands: 2500,
  recentChoices: [1000, 2500, 5000],
  // A leak's priority is its recent cost per 100 hands times this weight for its confidence.
  weights: { unproven: 0.25, possible: 0.6, likely: 1.0 },
  // The number of top leaks shown as priorities.
  maxPriorities: 3,
  // The progress charts' rolling window: each day's point covers the last this many hands.
  progressWindow: 1000,
  // How many leaks "Biggest cost" lists: ranked by recent bb lost alone, whatever the confidence.
  maxBiggest: 3,
  // How many leaks the user can pin to focus on.
  maxFocus: 2,
  // Fixed: was Possible or Likely in the hands before the recent window, and the recent window has
  // at least this many spots with an average of break-even or better.
  fixedMinRecentSpots: 10,
  // Trend: compare cost per 100 hands in the recent window with the hands before it. Needs this
  // many spots in each, and a change of more than this share of the earlier figure.
  trendMinSpots: 10,
  trendChange: 0.25,
};
