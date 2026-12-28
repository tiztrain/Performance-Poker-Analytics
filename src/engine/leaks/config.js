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
};
