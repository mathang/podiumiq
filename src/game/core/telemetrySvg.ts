export interface BarTelemetryItem {
  readonly label: string;
  readonly valueNorm: number; // 0..1
  readonly colour: string;
}

export function buildBarChartSvg(title: string, items: readonly BarTelemetryItem[]): string {
  const count = Math.max(1, items.length);
  const w = 224;
  const h = 108;
  const padX = 12;
  const slot = (w - padX * 2) / count;
  const barW = Math.max(10, Math.min(26, slot * 0.68));

  const bars = items
    .map((item, idx) => {
      const barH = Math.max(10, Math.round(Math.min(1, Math.max(0, item.valueNorm)) * 64));
      const x = padX + idx * slot + (slot - barW) * 0.5;
      const y = 84 - barH;
      return `
        <rect x="${x.toFixed(1)}" y="${y}" width="${barW.toFixed(1)}" height="${barH}" rx="3" fill="${item.colour}"/>
        <text x="${(x + barW * 0.5).toFixed(1)}" y="98" text-anchor="middle" fill="#cbd5e1" font-size="8.5">${item.label}</text>
      `;
    })
    .join('');

  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-label="${title}">
    <rect x="0" y="0" width="${w}" height="${h}" rx="10" fill="#09111f"/>
    <text x="12" y="15" fill="#94a3b8" font-size="9">${title}</text>
    ${bars}
  </svg>`;
}

export function buildLineChartSvg(
  title: string,
  points: ReadonlyArray<{ xNorm: number; yNorm: number; colour?: string }>,
  strokeColour = '#22d3ee'
): string {
  const w = 224;
  const h = 108;
  const path = points
    .map((pt, i) => {
      const x = 14 + Math.min(1, Math.max(0, pt.xNorm)) * 196;
      const y = 86 - Math.min(1, Math.max(0, pt.yNorm)) * 60;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const dots = points
    .map((pt) => {
      const x = 14 + Math.min(1, Math.max(0, pt.xNorm)) * 196;
      const y = 86 - Math.min(1, Math.max(0, pt.yNorm)) * 60;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" fill="${pt.colour ?? strokeColour}" stroke="#ffffff" stroke-width="0.9"/>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-label="${title}">
    <rect x="0" y="0" width="${w}" height="${h}" rx="10" fill="#09111f"/>
    <text x="12" y="15" fill="#94a3b8" font-size="9">${title}</text>
    <line x1="14" y1="86" x2="210" y2="86" stroke="rgba(148,163,184,0.28)" stroke-width="1"/>
    ${points.length > 1 ? `<path d="${path}" fill="none" stroke="${strokeColour}" stroke-width="2.2"/>` : ''}
    ${dots}
  </svg>`;
}
