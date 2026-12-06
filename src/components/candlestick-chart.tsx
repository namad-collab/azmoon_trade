"use client";

type CandlePoint = {
  time: string;
  open: string;
  high: string;
  low: string;
  close: string;
};

type TradeOverlay = {
  id: string;
  side: "LONG" | "SHORT";
  entryPrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
};

export default function CandlestickChart({
  candles,
  trades = [],
}: {
  candles: CandlePoint[];
  trades?: TradeOverlay[];
}) {
  if (candles.length === 0) {
    return <div style={{ color: "#91a1bb", background: "#0b1324", borderRadius: 12, padding: 18 }}>پس از دریافت کندل‌ها، نمودار در این بخش نمایش داده می‌شود.</div>;
  }

  const levels = trades.flatMap((trade) => [
    Number(trade.entryPrice),
    ...(trade.stopLoss ? [Number(trade.stopLoss)] : []),
    ...(trade.takeProfit ? [Number(trade.takeProfit)] : []),
  ]).filter(Number.isFinite);
  const values = [...candles.flatMap((candle) => [Number(candle.high), Number(candle.low)]), ...levels];
  const maximum = Math.max(...values);
  const minimum = Math.min(...values);
  const padding = (maximum - minimum || 1) * 0.06;
  const upper = maximum + padding;
  const lower = Math.max(Number.MIN_VALUE, minimum - padding);
  const range = upper - lower || 1;
  const width = 1000;
  const height = 430;
  const left = 18;
  const right = 104;
  const top = 18;
  const bottom = 38;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const step = plotWidth / Math.max(candles.length, 1);
  const bodyWidth = Math.max(2, Math.min(13, step * 0.62));
  const y = (price: number) => top + ((upper - price) / range) * plotHeight;
  const ticks = Array.from({ length: 6 }, (_, index) => upper - (range * index) / 5);
  const formatPrice = (value: number) => value.toFixed(5);

  return (
    <div style={{ background: "#0b1324", border: "1px solid #263650", borderRadius: 12, padding: 8, overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", color: "#91a1bb", fontSize: 11, padding: "5px 8px 10px" }}>
        <span>Replay · کندل‌های قابل مشاهده: {candles.length}</span>
        <span>قیمت ورود: بسته‌شدن آخرین کندل قابل مشاهده</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="نمودار کندل‌های تاریخی همراه با خطوط ورود، حد ضرر و حد سود"
        style={{ display: "block", width: "100%", height: "auto", background: "#0b1324" }}
      >
        {ticks.map((tick, index) => (
          <g key={index}>
            <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke="#263650" strokeDasharray="3 6" />
            <text x={width - right + 8} y={y(tick) + 4} fill="#9aabc5" fontSize="12">{formatPrice(tick)}</text>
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
          return (
            <g key={candle.time + index}>
              <line x1={x} x2={x} y1={y(high)} y2={y(low)} stroke={color} strokeWidth="1.4" />
              <rect x={x - bodyWidth / 2} y={bodyTop} width={bodyWidth} height={Math.max(1.5, bodyBottom - bodyTop)} rx="1" fill={color} />
            </g>
          );
        })}
        {trades.map((trade) => {
          const drawLevel = (value: string | null, color: string, label: string, dash: string) => {
            if (!value) return null;
            const price = Number(value);
            if (!Number.isFinite(price) || price < lower || price > upper) return null;
            const lineY = y(price);
            return (
              <g key={trade.id + label}>
                <line x1={left} x2={width - right} y1={lineY} y2={lineY} stroke={color} strokeWidth="1.5" strokeDasharray={dash} />
                <rect x={width - right + 2} y={lineY - 10} width={right - 5} height={20} rx="3" fill={color} />
                <text x={width - right + 7} y={lineY + 4} fill="#07111f" fontSize="11" fontWeight="700">{label} {formatPrice(price)}</text>
              </g>
            );
          };
          return (
            <g key={trade.id}>
              {drawLevel(trade.entryPrice, "#6da8ff", trade.side === "LONG" ? "LONG" : "SHORT", "5 4")}
              {drawLevel(trade.stopLoss, "#ef6878", "SL", "4 3")}
              {drawLevel(trade.takeProfit, "#24c79a", "TP", "4 3")}
            </g>
          );
        })}
        {[0, Math.floor((candles.length - 1) / 2), candles.length - 1]
          .filter((value, index, all) => all.indexOf(value) === index)
          .map((index) => {
            const label = new Date(candles[index].time).toLocaleString("fa-IR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
            const x = left + step * index + step / 2;
            return <text key={index} x={x} y={height - 10} fill="#9aabc5" fontSize="11" textAnchor="middle">{label}</text>;
          })}
      </svg>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", justifyContent: "center", color: "#9aabc5", fontSize: 11, padding: "7px 0 3px" }}>
        <span><span style={{ color: "#20b88a" }}>●</span> کندل صعودی</span>
        <span><span style={{ color: "#e45d6d" }}>●</span> کندل نزولی</span>
        {trades.length > 0 && <span><span style={{ color: "#6da8ff" }}>━</span> ورود</span>}
        {trades.some((trade) => trade.stopLoss) && <span><span style={{ color: "#ef6878" }}>┄</span> حد ضرر</span>}
        {trades.some((trade) => trade.takeProfit) && <span><span style={{ color: "#24c79a" }}>┄</span> حد سود</span>}
      </div>
    </div>
  );
}
