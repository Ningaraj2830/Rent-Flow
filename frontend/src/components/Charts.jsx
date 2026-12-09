import { formatMoney } from "../lib/format";

export function IncomeExpenseChart({ trends = [], currency = "INR" }) {
  if (!trends.length) {
    return (
      <div className="rf-empty">No monthly trend data available yet.</div>
    );
  }

  const maxVal = Math.max(
    100,
    ...trends.flatMap((t) => [t.billed, t.collected, t.expenses])
  );

  const width = 560;
  const height = 210;
  const padLeft = 16;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const groupW = chartW / trends.length;
  const barW = Math.min(18, Math.max(8, groupW / 4.5));

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="Monthly income and expenses chart"
      >
        {[0, 0.5, 1].map((pct) => {
          const y = padTop + chartH * (1 - pct);
          return (
            <line
              key={pct}
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
          );
        })}

        {trends.map((t, idx) => {
          const cx = padLeft + groupW * idx + groupW / 2;
          const hCol = (t.collected / maxVal) * chartH;
          const hExp = (t.expenses / maxVal) * chartH;
          const hBil = (t.billed / maxVal) * chartH;

          return (
            <g key={t.month}>
              <rect
                x={cx - barW * 1.5 - 2}
                y={padTop + chartH - hBil}
                width={barW}
                height={Math.max(2, hBil)}
                rx={3}
                fill="var(--border-strong)"
              >
                <title>{`${t.month} Billed: ${formatMoney(t.billed, currency)}`}</title>
              </rect>
              <rect
                x={cx - barW * 0.5}
                y={padTop + chartH - hCol}
                width={barW}
                height={Math.max(2, hCol)}
                rx={3}
                fill="var(--accent)"
              >
                <title>{`${t.month} Collected: ${formatMoney(t.collected, currency)}`}</title>
              </rect>
              <rect
                x={cx + barW * 0.5 + 2}
                y={padTop + chartH - hExp}
                width={barW}
                height={Math.max(2, hExp)}
                rx={3}
                fill="var(--warning)"
              >
                <title>{`${t.month} Expenses: ${formatMoney(t.expenses, currency)}`}</title>
              </rect>
              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                fontSize="11"
                fill="var(--text-muted)"
              >
                {t.month.slice(2)}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="rf-inline" style={{ marginTop: 8, fontSize: 12, color: "var(--text-muted)" }}>
        <span className="rf-inline">
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--border-strong)", display: "inline-block" }} />
          Billed
        </span>
        <span className="rf-inline">
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--accent)", display: "inline-block" }} />
          Collected
        </span>
        <span className="rf-inline">
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--warning)", display: "inline-block" }} />
          Expenses
        </span>
      </div>
    </div>
  );
}

export function CollectionTrendChart({ trends = [], currency = "INR" }) {
  if (!trends.length) return null;

  const vals = trends.map((t) => t.netIncome);
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(100, ...vals);
  const span = Math.max(1, maxVal - minVal);

  const width = 560;
  const height = 210;
  const padX = 28;
  const padTop = 18;
  const padBottom = 34;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const points = trends.map((t, i) => {
    const x =
      trends.length === 1
        ? padX + chartW / 2
        : padX + (chartW * i) / (trends.length - 1);
    const y = padTop + chartH - ((t.netIncome - minVal) / span) * chartH;
    return { x, y, ...t };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(" ");
  const zeroY = padTop + chartH - ((0 - minVal) / span) * chartH;

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="Net cash flow trend chart"
      >
        <line
          x1={padX}
          y1={zeroY}
          x2={width - padX}
          y2={zeroY}
          stroke="var(--border-strong)"
          strokeDasharray="4 4"
        />
        <polyline
          fill="none"
          stroke="var(--success)"
          strokeWidth="2.5"
          points={polyline}
        />
        {points.map((p) => (
          <g key={p.month}>
            <circle cx={p.x} cy={p.y} r="4.5" fill="var(--success)">
              <title>{`${p.month} Net Income: ${formatMoney(p.netIncome, currency)}`}</title>
            </circle>
            <text
              x={p.x}
              y={height - 10}
              textAnchor="middle"
              fontSize="11"
              fill="var(--text-muted)"
            >
              {p.month.slice(2)}
            </text>
          </g>
        ))}
      </svg>
      <div style={{ marginTop: 8, fontSize: 12, color: "var(--text-muted)" }}>
        Net cash flow = Payments collected minus expenses per month.
      </div>
    </div>
  );
}
