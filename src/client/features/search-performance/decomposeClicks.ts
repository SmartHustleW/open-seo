type Period = { clicks: number; impressions: number };

/**
 * Clicks = impressions × CTR. Split the interaction equally between the
 * two factors by averaging both orders of changing them. Always use the
 * report's counts, since GSC can omit rows from a dimension breakdown.
 */
export function clickBreakdown(current: Period, previous: Period) {
  if (current.impressions <= 0 || previous.impressions <= 0) return null;

  const net = current.clicks - previous.clicks;
  const meanRate =
    (current.clicks / current.impressions +
      previous.clicks / previous.impressions) /
    2;
  const volume = (current.impressions - previous.impressions) * meanRate;
  // Round once, symmetrically, so displayed estimates add up even at half a click.
  const impressions = Math.sign(volume) * Math.round(Math.abs(volume)) || 0;
  return { net, impressions, ctr: net - impressions };
}
