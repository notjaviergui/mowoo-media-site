import React, { useEffect, useRef, useState } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";
import { average, chartChange, formatChange, formatValue, splitAt } from "../../lib/caseStudyMath.mjs";

// Months with Moowo in the accent green, months before in grey (emphasis form).
const WITH = "#3f6b2a";
const BEFORE = "#878c7a";
const ease = [.22, 1, .36, 1];

// Round axis ticks: 0 to a clean top value in four or five steps.
function niceScale(max) {
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(multiple => multiple * power).find(candidate => candidate >= raw);
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let value = 0; value <= top + step / 2; value += step) ticks.push(Number(value.toFixed(6)));
  const decimals = (String(Number(step.toFixed(6))).split(".")[1] || "").length;
  return { top, ticks, decimals };
}

function columnPath(x, y, width, base) {
  const r = Math.min(4, width / 2, base - y);
  return `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${base} Z`;
}

const linePath = points => points.map(([x, y], index) => `${index ? "L" : "M"}${x},${y}`).join(" ");

export default function CaseChart({ chart }) {
  const { kind, title, note, points, startIndex, format } = chart;
  const wrap = useRef(null);
  const plot = useRef(null);
  const reduced = useReducedMotion();
  const inView = useInView(wrap, { once: true, amount: .35 });
  const drawn = reduced || inView;
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(wrap.current);
    return () => observer.disconnect();
  }, []);

  const values = points.map(point => point.value);
  const { before, after } = splitAt(values, startIndex);
  const averages = { before: average(before), after: average(after) };
  const change = formatChange(chartChange(chart));
  const { top, ticks, decimals } = niceScale(Math.max(...values) * 1.06);
  const tickText = value => (value === 0 ? "0" : formatValue(value, { ...format, decimals }));
  const valueText = value => formatValue(value, format);

  const height = width && width < 520 ? 240 : 300;
  const longestTick = Math.max(...ticks.map(value => tickText(value).length));
  const margin = { top: 34, right: kind === "line" ? 58 : 12, bottom: 34, left: longestTick * 7.4 + 14 };
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = height - margin.top - margin.bottom;
  const base = margin.top + innerHeight;
  const y = value => margin.top + innerHeight * (1 - value / top);
  const step = innerWidth / points.length;
  const x = index => kind === "line"
    ? margin.left + (points.length > 1 ? (innerWidth * index) / (points.length - 1) : innerWidth / 2)
    : margin.left + step * (index + .5);
  const boundary = (x(startIndex - 1) + x(startIndex)) / 2;
  const barWidth = Math.min(24, step * .62);
  const everyOther = innerWidth / points.length < 30;
  const isAfter = index => index >= startIndex;

  function indexAt(clientX) {
    const box = plot.current.getBoundingClientRect();
    const px = clientX - box.left;
    const raw = kind === "line" ? Math.round(((px - margin.left) / innerWidth) * (points.length - 1)) : Math.floor((px - margin.left) / step);
    return Math.min(points.length - 1, Math.max(0, raw));
  }

  function onKeyDown(event) {
    const moves = { ArrowRight: 1, ArrowLeft: -1 };
    if (event.key in moves) setActive(current => Math.min(points.length - 1, Math.max(0, (current ?? points.length - 1) + moves[event.key])));
    else if (event.key === "Home") setActive(0);
    else if (event.key === "End") setActive(points.length - 1);
    else return;
    event.preventDefault();
  }

  // Each average is labelled at the start of its period, or at the end when a column there
  // reaches up into the label (as when a cost falls, so the first months sit above the average).
  const periods = {
    before: { from: 0, to: startIndex, x1: margin.left + 4, x2: boundary - 6 },
    after: { from: startIndex, to: points.length, x1: boundary + 6, x2: width - margin.right - 4 },
  };
  const averageText = period => `Avg ${valueText(averages[period])}`;
  function labelBlocked(period, atEnd) {
    const { from, to, x1, x2 } = periods[period];
    const labelWidth = averageText(period).length * 6.6;
    const left = atEnd ? x2 - 2 - labelWidth : x1 + 2;
    return values.some((value, index) => index >= from && index < to
      && x(index) + barWidth / 2 > left && x(index) - barWidth / 2 < left + labelWidth
      && y(value) < y(averages[period]) - 4);
  }
  const labelAtEnd = Object.fromEntries(Object.keys(periods).map(period => [period, labelBlocked(period, false) && !labelBlocked(period, true)]));

  const coords = points.map((point, index) => [x(index), y(point.value)]);
  // The line changes colour, and the wash begins, exactly at the "Moowo starts" marker.
  const handover = [boundary, (coords[startIndex - 1][1] + coords[startIndex][1]) / 2];
  const beforeLine = linePath([...coords.slice(0, startIndex), handover]);
  const afterCoords = [handover, ...coords.slice(startIndex)];
  const afterLine = linePath(afterCoords);
  const afterArea = `${afterLine} L${afterCoords.at(-1)[0]},${base} L${afterCoords[0][0]},${base} Z`;
  const last = coords.at(-1);
  const activePoint = active === null ? null : points[active];
  const tooltipLeft = active === null ? 0 : Math.min(width - 78, Math.max(78, x(active)));

  return (
    <figure className="cs-chart">
      <div className="cs-chart-head">
        <div>
          <h3>{title}</h3>
          <p>{note}</p>
        </div>
        <p className="cs-chart-change"><strong>{change}</strong><span>average month with Moowo</span></p>
      </div>
      <ul className="cs-chart-legend">
        <li><span className={`cs-key cs-key-${kind}`} style={{ "--key": BEFORE }} aria-hidden="true" />Before Moowo</li>
        <li><span className={`cs-key cs-key-${kind}`} style={{ "--key": WITH }} aria-hidden="true" />With Moowo</li>
      </ul>
      <div
        ref={wrap}
        className="cs-chart-plot"
        style={{ height }}
        tabIndex={0}
        role="group"
        aria-label={`${title}, ${note.toLowerCase()}. ${change} on the average month before Moowo. Use the arrow keys to read each month.`}
        onKeyDown={onKeyDown}
        onFocus={() => setActive(current => current ?? points.length - 1)}
        onBlur={() => setActive(null)}
      >
        {width > 0 && (
          <svg
            ref={plot}
            width={width}
            height={height}
            aria-hidden="true"
            onPointerMove={event => setActive(indexAt(event.clientX))}
            onPointerLeave={() => setActive(null)}
          >
            {ticks.map(tick => (
              <g key={tick}>
                <line className={tick === 0 ? "cs-axis" : "cs-grid"} x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} />
                <text className="cs-tick" x={margin.left - 10} y={y(tick) + 4} textAnchor="end">{tickText(tick)}</text>
              </g>
            ))}
            {points.map((point, index) => (everyOther && (points.length - 1 - index) % 2 ? null : (
              <text key={point.full} className="cs-tick" x={x(index)} y={height - 10} textAnchor="middle">{point.label}</text>
            )))}

            <line className="cs-start" x1={boundary} x2={boundary} y1={margin.top - 14} y2={base} />
            <text className="cs-start-label" x={boundary + 7} y={margin.top - 4}>Moowo starts</text>

            {kind === "columns" && points.map((point, index) => (
              <motion.path
                key={point.full}
                d={columnPath(x(index) - barWidth / 2, y(point.value), barWidth, base)}
                fill={isAfter(index) ? WITH : BEFORE}
                opacity={active === null || active === index ? 1 : .45}
                style={{ transformBox: "fill-box", originY: 1 }}
                initial={reduced ? false : { scaleY: 0 }}
                animate={{ scaleY: drawn ? 1 : 0 }}
                transition={{ duration: .7, delay: index * .04, ease }}
              />
            ))}
            {kind === "columns" && Object.entries(periods).map(([period, { x1, x2 }]) => (
              <motion.g key={period} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: drawn ? 1 : 0 }} transition={{ duration: .5, delay: .75 }}>
                <line className="cs-average" x1={x1} x2={x2} y1={y(averages[period])} y2={y(averages[period])} />
                <text className="cs-average-label" x={labelAtEnd[period] ? x2 - 2 : x1 + 2} y={y(averages[period]) - 7} textAnchor={labelAtEnd[period] ? "end" : "start"}>{averageText(period)}</text>
              </motion.g>
            ))}
            {/* The latest value, unless the average label has moved over that column. */}
            {kind === "columns" && !labelAtEnd.after && (
              <motion.text className="cs-value" x={x(points.length - 1)} y={y(values.at(-1)) - 8} textAnchor="middle" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: drawn ? 1 : 0 }} transition={{ delay: 1 }}>{valueText(values.at(-1))}</motion.text>
            )}

            {kind === "line" && (
              <>
                <motion.path d={afterArea} fill={WITH} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: drawn ? .1 : 0 }} transition={{ duration: .6, delay: .9 }} />
                <motion.path d={beforeLine} className="cs-line" stroke={BEFORE} initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: drawn ? 1 : 0 }} transition={{ duration: .7, ease }} />
                <motion.path d={afterLine} className="cs-line" stroke={WITH} initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: drawn ? 1 : 0 }} transition={{ duration: .8, delay: .6, ease }} />
                <motion.g initial={reduced ? false : { opacity: 0 }} animate={{ opacity: drawn ? 1 : 0 }} transition={{ delay: 1.3 }}>
                  <circle className="cs-dot" cx={last[0]} cy={last[1]} r="4" fill={WITH} />
                  <text className="cs-value" x={last[0] + 10} y={last[1] + 4}>{valueText(values.at(-1))}</text>
                </motion.g>
              </>
            )}

            {active !== null && (
              <g className="cs-hover">
                {kind === "line" && <line className="cs-crosshair" x1={x(active)} x2={x(active)} y1={margin.top} y2={base} />}
                {kind === "line" && <circle className="cs-dot" cx={coords[active][0]} cy={coords[active][1]} r="5" fill={isAfter(active) ? WITH : BEFORE} />}
              </g>
            )}
          </svg>
        )}
        {activePoint && (
          <div className="cs-tooltip" style={{ left: tooltipLeft, top: Math.max(0, y(activePoint.value) - 74) }} aria-live="polite">
            <strong>{valueText(activePoint.value)}</strong>
            <span><i style={{ background: isAfter(active) ? WITH : BEFORE }} aria-hidden="true" />{activePoint.full} · {isAfter(active) ? "With Moowo" : "Before Moowo"}</span>
          </div>
        )}
      </div>
      <details className="cs-chart-data">
        <summary>View data</summary>
        <table>
          <caption className="sr-only">{title}, {note.toLowerCase()}</caption>
          <thead><tr><th scope="col">Month</th><th scope="col">{note}</th><th scope="col">Period</th></tr></thead>
          <tbody>
            {points.map((point, index) => <tr key={point.full}><th scope="row">{point.full}</th><td>{valueText(point.value)}</td><td>{isAfter(index) ? "With Moowo" : "Before Moowo"}</td></tr>)}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
