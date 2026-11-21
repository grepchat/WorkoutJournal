const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const dayLabel = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function bestPerDay(sets, repetitions) {
  const best = new Map();
  for (const entry of sets) {
    if (entry.reps !== repetitions) continue;
    const recorded = new Date(entry.recorded_at);
    const day = Date.UTC(recorded.getFullYear(), recorded.getMonth(), recorded.getDate());
    if (!best.has(day) || entry.weight > best.get(day)) best.set(day, entry.weight);
  }
  return [...best].sort(([first], [second]) => first - second).map(([day, weight]) => ({ day, weight }));
}

export function progressChart(points) {
  const first = points[0];
  const last = points.at(-1);
  const weights = points.map(point => point.weight);
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  const padding = Math.max(1, (max - min) * 0.15);
  const top = max + padding;
  const bottom = Math.max(0, min - padding);
  const x = day => first.day === last.day ? 195 : 46 + (day - first.day) / (last.day - first.day) * 298;
  const y = weight => 18 + (top - weight) / (top - bottom) * 100;
  const line = points.map(point => `${x(point.day)},${y(point.weight)}`).join(' ');
  const ticks = [top, (top + bottom) / 2, bottom];
  const dates = points.length === 1 ? [first] : [first, last];

  return `<svg class="progress-chart" viewBox="0 0 362 145" role="img" aria-label="Лучший вес в килограммах по дням">
    ${ticks.map(tick => `<line class="chart-grid" x1="46" x2="344" y1="${y(tick)}" y2="${y(tick)}"></line>
      <text x="38" y="${y(tick) + 4}" text-anchor="end">${number.format(tick)}</text>`).join('')}
    <polyline class="chart-line" points="${line}"></polyline>
    ${points.map(point => `<circle class="chart-point" cx="${x(point.day)}" cy="${y(point.weight)}" r="4">
      <title>${dayLabel.format(point.day)} · ${number.format(point.weight)} кг</title></circle>`).join('')}
    ${dates.map(point => `<text x="${x(point.day)}" y="139" text-anchor="${points.length === 1 ? 'middle' : point === first ? 'start' : 'end'}">${dayLabel.format(point.day)}</text>`).join('')}
  </svg>
  <details class="progress-values"><summary>Значения по дням</summary><ul class="set-list">
    ${[...points].reverse().map(point => `<li class="set-row"><time datetime="${new Date(point.day).toISOString().slice(0, 10)}">${dayLabel.format(point.day)}</time><strong>${number.format(point.weight)} кг</strong></li>`).join('')}
  </ul></details>`;
}
