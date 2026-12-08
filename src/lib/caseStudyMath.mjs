// Small helpers that keep the case study tiles and charts telling the same story.

export function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

// Percentage change from one value to another, e.g. 121 → 152.5 is 26.03.
export function percentChange(before, after) {
  if (!before) return 0;
  return ((after - before) / before) * 100;
}

// "+26%", "−12%", "0%" (a true minus sign, rounded to a whole percent).
export function formatChange(change) {
  const rounded = Math.round(change);
  if (rounded > 0) return `+${rounded}%`;
  if (rounded < 0) return `−${Math.abs(rounded)}%`;
  return "0%";
}

// Points before Moowo started, and from the month we started.
export function splitAt(points, startIndex) {
  return { before: points.slice(0, startIndex), after: points.slice(startIndex) };
}

// The change a chart shows: the average month with Moowo against the average month before.
export function chartChange(chart) {
  const { before, after } = splitAt(chart.points, chart.startIndex);
  return percentChange(average(before.map(point => point.value)), average(after.map(point => point.value)));
}

// Value text for axes, labels, tooltips and tables, from a chart's `format`.
export function formatValue(value, { decimals = 0, prefix = "", suffix = "" } = {}) {
  const number = value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${prefix}${number}${suffix}`;
}
