"use client";

type CandlePoint = {
  time: string;
  open: string;
  high: string;
  low: string;
  close: string;
};

export default function CandlestickChart({ candles }: { candles: CandlePoint[] }) {
  if (candles.length === 0) {
    return <div style={{ color: "#91a1bb", background: "#0b1324", borderRadius: 12, padding: 18 }}>پس از دریافت کندل‌ها، نمودار در این بخش نمایش داده می‌شود.</div>;
  }

  const values = candles.flatMap((candle) => [Number(candle.high), Number(candle.low)]);
  const maximum = Math.max(...values);
  const minimum = Math.min(...values);
  const range = maximum - minimum || 1;
  const width = 820;
  const height = 300;
  const left = 72;
  const right = 18;
  const top = 18;
  const bottom = 38;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const step = plotWidth / candles.length;
  const bodyWidth = Math.max(3, Math.min(13, step * 0.58));
  const y = (price: number) => top + ((maximum - price) / range) * plotHeight;
  const ticks = [maximum, (maximum + minimum) / 2, minimum];

  return (
    <div style={{ background: "#0b1324", border: "1px solid #263650", borderRadius: 12, padding: 10, overflowX: "auto" }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="نمودار کندل‌های تاریخی آزمون"
        style={{ display: "block", width: "100%", minWidth: 560, height: "auto" }}
      >
        {ticks.map((tick, index) => (
          <g key={index}>
            <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke="#263650" strokeDasharray="4 5" />
            <text x={left - 9} y={y(tick) + 4} fill="#9aabc5" fontSize="11" textAnchor="end">{tick.toFixed(5)}</text>
          </g>
        ))}
        {candles.map((candle, index) => {
          const open = Number(candle.open);
          const close = Number(candle.close);
          const high = Number(candle.high);
          const low = Number(candle.low);
          const bullish = close >= open;
          const color = bullish ? "#20b88a" : "#e45d6d";
          const x = left + step * index + step / 2;
          const bodyTop = y(Math.max(open, close));
          const bodyBottom = y(Math.min(open, close));
          const bodyHeight = Math.max(2, bodyBottom - bodyTop);
          return (
            <g key={candle.time + index}>
              <line x1={x} x2={x} y1={y(high)} y2={y(low)} stroke={color} strokeWidth="1.5" />
              <rect
                x={x - bodyWidth / 2}
                y={bodyTop}
                width={bodyWidth}
                height={bodyHeight}
                rx="1"
                fill={color}
              />
            </g>
          );
        })}
        {[0, Math.floor((candles.length - 1) / 2), candles.length - 1]
          .filter((value, index, all) => all.indexOf(value) === index)
          .map((index) => {
            const label = new Date(candles[index].time).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" });
            const x = left + step * index + step / 2;
            return <text key={index} x={x} y={height - 10} fill="#9aabc5" fontSize="10" textAnchor="middle">{label}</text>;
          })}
      </svg>
      <div style={{ display: "flex", gap: 16, justifyContent: "center", color: "#9aabc5", fontSize: 11, padding: "2px 0 5px" }}>
        <span><span style={{ color: "#20b88a" }}>●</span> کندل صعودی</span>
        <span><span style={{ color: "#e45d6d" }}>●</span> کندل نزولی</span>
      </div>
    </div>
  );
}
