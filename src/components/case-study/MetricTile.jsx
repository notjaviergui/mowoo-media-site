import React from "react";
import CountUp from "./CountUp";

// A frosted (light) or lime (accent) result tile: trend arrow, label, then the number.
export default function MetricTile({ label, value, tone = "light", size = "card", settle = false }) {
  const falling = value.startsWith("−") || value.startsWith("-");
  return (
    <div className={`metric-tile metric-tile-${tone} metric-tile-${size}`}>
      <svg className="metric-tile-icon" viewBox="0 0 48 32" aria-hidden="true" focusable="false">
        {falling
          ? <><polyline points="3,6 17,20 26,12 44,28" /><polyline points="32,28 44,28 44,16" /></>
          : <><polyline points="3,26 17,12 26,20 44,4" /><polyline points="32,4 44,4 44,16" /></>}
      </svg>
      <p className="metric-tile-text">
        <span className="metric-tile-label">{label}</span>
        <CountUp className="metric-tile-value" value={value} settle={settle} />
      </p>
    </div>
  );
}
