"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

type CandlePoint = { time: string; open: string; high: string; low: string; close: string; volume?: string | null };
type TradeOverlay = { id: string; side: "LONG" | "SHORT"; entryPrice: string; stopLoss: string | null; takeProfit: string | null; quantity?: string; unrealizedPnl?: string | null; openedAt?: string };
type DrawTool = "cursor" | "sl" | "tp" | "risk-reward" | "trendline" | "horizontal-line" | "measure";
type ChartDrawing = { id: string; kind: "trendline" | "horizontal-line"; start: { time: string; price: number }; end: { time: string; price: number } };

const colors = { bg: "#0b1324", grid: "#23334c", text: "#91a1bb", up: "#20b88a", down: "#e45d6d", entry: "#6da8ff", sl: "#ef6878", tp: "#24c79a" };

function getPriceBounds(values: number[], zoom: number) {
  const valid = values.filter((value) => Number.isFinite(value) && value > 0);
  if (!valid.length) return { min: 0, max: 1 };
  let min = Math.min(...valid), max = Math.max(...valid);
  const padding = (max - min || max * 0.002 || 1) * 0.08;
  min = Math.max(Number.MIN_VALUE, min - padding);
  max += padding;
  const center = (min + max) / 2;
  const halfRange = (max - min) / (2 * Math.max(0.25, Math.min(8, zoom)));
  return { min: Math.max(Number.MIN_VALUE, center - halfRange), max: center + halfRange };
}

export default function CandlestickChart({
  candles, trades = [], side = "LONG", stopLoss = "", takeProfit = "",
  onSetStopLoss, onSetTakeProfit, onUpdateTradeProtection, drawingScope, priceScaleHidden = false,
  replayDisabled = false, isPlaying = false, onReplayStep, onReplayToggle, onOpenPosition, positionControls,
}: {
  candles: CandlePoint[];
  trades?: TradeOverlay[];
  side?: "LONG" | "SHORT";
  stopLoss?: string;
  takeProfit?: string;
  onSetStopLoss?: (value: string) => void;
  onSetTakeProfit?: (value: string) => void;
  onUpdateTradeProtection?: (tradeId: string, stopLoss: string | null, takeProfit: string | null) => void;
  drawingScope?: string;
  priceScaleHidden?: boolean;
  replayDisabled?: boolean;
  isPlaying?: boolean;
  onReplayStep?: () => void;
  onReplayToggle?: () => void;
  onOpenPosition?: () => void;
  positionControls?: ReactNode;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<DrawTool>("cursor");
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [drawingAnchor, setDrawingAnchor] = useState<{ time: string; price: number } | null>(null);
  const [measureAnchor, setMeasureAnchor] = useState<{ time: string; price: number } | null>(null);
  const [measurement, setMeasurement] = useState<{ start: { time: string; price: number }; end: { time: string; price: number } } | null>(null);
  const loadedDrawingScope = useRef<string | null>(null);
  const skipDrawingSave = useRef(false);
  const [visibleCount, setVisibleCount] = useState(60);
  const [priceZoom, setPriceZoom] = useState(1);
  const [priceShift, setPriceShift] = useState(0);
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const [crosshair, setCrosshair] = useState<{ x: number; y: number } | null>(null);
  const [hoveredCandleTime, setHoveredCandleTime] = useState<string | null>(null);
  const [rrFirst, setRrFirst] = useState<number | null>(null);
  const [draggedTradeLevel, setDraggedTradeLevel] = useState<{ tradeId: string; level: "sl" | "tp"; price: string } | null>(null);
  const [size, setSize] = useState({ width: 900, height: 460 });
  const drag = useRef<
    | { kind: "pan"; x: number; offset: number }
    | { kind: "price-axis"; y: number; shift: number; range: number; plotHeight: number }
    | { kind: "level"; level: "sl" | "tp" }
    | { kind: "trade-level"; tradeId: string; level: "sl" | "tp"; stopLoss: string | null; takeProfit: string | null; price: string }
    | { kind: "drawing"; drawingId: string; handle: "start" | "end" | "horizontal"; initialStart: ChartDrawing["start"]; initialEnd: ChartDrawing["end"] }
    | null
  >(null);
  const renderedTrades = useMemo(() => trades.map((trade) => {
    if (!draggedTradeLevel || draggedTradeLevel.tradeId !== trade.id) return trade;
    return draggedTradeLevel.level === "sl"
      ? { ...trade, stopLoss: draggedTradeLevel.price }
      : { ...trade, takeProfit: draggedTradeLevel.price };
  }), [trades, draggedTradeLevel]);

  const visible = useMemo(() => {
    const end = Math.max(0, candles.length - offset);
    const start = Math.max(0, end - visibleCount);
    return candles.slice(start, end);
  }, [candles, visibleCount, offset]);

  function nearestVisibleIndex(time: string) {
    if (!visible.length) return -1;
    const target = new Date(time).getTime();
    const first = new Date(visible[0].time).getTime();
    const last = new Date(visible[visible.length - 1].time).getTime();
    if (!Number.isFinite(target) || target < first || target > last) return -1;
    let bestIndex = -1, bestDistance = Infinity;
    visible.forEach((candle, index) => {
      const distance = Math.abs(new Date(candle.time).getTime() - target);
      if (distance < bestDistance) { bestDistance = distance; bestIndex = index; }
    });
    return bestIndex;
  }

  useEffect(() => {
    if (!wrapRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setSize({ width: Math.max(320, rect.width), height: 460 });
    });
    observer.observe(wrapRef.current);
    return () => observer.disconnect();
  }, []);

  const entry = candles.length ? Number(candles[candles.length - 1].close) : null;
  const hoveredCandle = visible.find((candle) => candle.time === hoveredCandleTime) ?? visible[visible.length - 1] ?? null;

  useEffect(() => {
    setOffset(0);
  }, [drawingScope]);

  useEffect(() => {
    if (!drawingScope) return;
    loadedDrawingScope.current = null;
    skipDrawingSave.current = true;
    try {
      const raw = window.localStorage.getItem("replay-chart-drawings:" + drawingScope);
      let parsed: unknown = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(parsed)) {
        const migrated: unknown[] = [];
        const legacyPrefix = "replay-chart-drawings:" + drawingScope + ":";
        for (let index = 0; index < window.localStorage.length; index += 1) {
          const key = window.localStorage.key(index);
          if (!key?.startsWith(legacyPrefix)) continue;
          try {
            const legacy = JSON.parse(window.localStorage.getItem(key) ?? "[]");
            if (Array.isArray(legacy)) migrated.push(...legacy);
          } catch { /* Ignore an unreadable legacy timeframe drawing set. */ }
        }
        parsed = migrated;
      }
      const valid = Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.id === "string" && (item.kind === "trendline" || item.kind === "horizontal-line") && item.start && item.end && typeof item.start.time === "string" && typeof item.end.time === "string" && Number.isFinite(item.start.price) && Number.isFinite(item.end.price)) : [];
      setDrawings(valid.filter((item, index, all) => all.findIndex((candidate) => candidate.id === item.id) === index));
    } catch { setDrawings([]); }
    loadedDrawingScope.current = drawingScope;
  }, [drawingScope]);

  useEffect(() => {
    if (!drawingScope || loadedDrawingScope.current !== drawingScope) return;
    if (skipDrawingSave.current) { skipDrawingSave.current = false; return; }
    try { window.localStorage.setItem("replay-chart-drawings:" + drawingScope, JSON.stringify(drawings)); } catch { /* Storage may be unavailable or full. */ }
  }, [drawings, drawingScope]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    canvas.style.width = size.width + "px";
    canvas.style.height = size.height + "px";
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const w = size.width, h = size.height;
    const left = 12, right = 92, top = 18, bottom = 40;
    const plotRight = w - right, plotBottom = h - bottom;
    const plotW = plotRight - left, plotH = plotBottom - top;
    ctx.fillStyle = colors.bg; ctx.fillRect(0, 0, w, h);
    if (!visible.length) {
      ctx.fillStyle = colors.text; ctx.font = "14px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("برای شروع Replay، یک کندل دریافت کنید", w / 2, h / 2);
      return;
    }
    const allPrices = visible.flatMap(c => [Number(c.high), Number(c.low)]);
    const overlays = renderedTrades.flatMap(t => [Number(t.entryPrice), t.stopLoss ? Number(t.stopLoss) : NaN, t.takeProfit ? Number(t.takeProfit) : NaN]);
    const preview = [Number(stopLoss), Number(takeProfit)].filter(v => Number.isFinite(v) && v > 0);
    const values = [...allPrices, ...overlays, ...preview].filter(v => Number.isFinite(v) && v > 0);
    const bounds = getPriceBounds(values, priceZoom);
    const min = bounds.min + priceShift, max = bounds.max + priceShift;
    const range = max - min || 1;
    const y = (price: number) => top + (max - price) / range * plotH;
    const slot = plotW / Math.max(visible.length + 6, 1);
    const bodyW = Math.max(2, Math.min(14, slot * 0.68));

    ctx.font = "11px sans-serif"; ctx.textAlign = "left"; ctx.fillStyle = colors.text;
    for (let i = 0; i <= 5; i++) {
      const price = max - range * i / 5, py = y(price);
      ctx.strokeStyle = colors.grid; ctx.setLineDash([3, 5]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(plotRight, py); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillText(price.toFixed(5), plotRight + 8, py + 4);
    }

    visible.forEach((c, i) => {
      const x = left + slot * (i + 0.5), o = Number(c.open), cl = Number(c.close), hi = Number(c.high), lo = Number(c.low);
      const up = cl >= o, color = up ? colors.up : colors.down;
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, y(hi)); ctx.lineTo(x, y(lo)); ctx.stroke();
      const by = y(Math.max(o, cl)), bh = Math.max(1.5, Math.abs(y(o) - y(cl)));
      ctx.fillRect(x - bodyW / 2, by, bodyW, bh);
    });

    const line = (price: number, color: string, label: string, dashed = true, xStart = left) => {
      if (!Number.isFinite(price) || price < min || price > max) return;
      const py = y(price);
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash(dashed ? [6, 4] : []);
      ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(plotRight, py); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = color; ctx.fillRect(plotRight + 2, py - 10, right - 5, 20);
      ctx.fillStyle = "#07111f"; ctx.font = "bold 10px sans-serif"; ctx.fillText(label + " " + price.toFixed(5), plotRight + 6, py + 3);
    };
    drawings.forEach((drawing) => {
      const startIndex = nearestVisibleIndex(drawing.start.time);
      const endIndex = nearestVisibleIndex(drawing.end.time);
      if (drawing.kind === "trendline" && startIndex >= 0 && endIndex >= 0) {
        const x1 = left + slot * (startIndex + 0.5), x2 = left + slot * (endIndex + 0.5);
        ctx.strokeStyle = drawing.id === selectedDrawingId ? "#ffffff" : "#e7bd65"; ctx.lineWidth = drawing.id === selectedDrawingId ? 3 : 1.8; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(x1, y(drawing.start.price)); ctx.lineTo(x2, y(drawing.end.price)); ctx.stroke();
        if (drawing.id === selectedDrawingId) { ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(x1, y(drawing.start.price), 5, 0, Math.PI * 2); ctx.arc(x2, y(drawing.end.price), 5, 0, Math.PI * 2); ctx.fill(); }
      } else if (drawing.kind === "horizontal-line" && drawing.start.price >= min && drawing.start.price <= max) {
        const py = y(drawing.start.price); ctx.strokeStyle = drawing.id === selectedDrawingId ? "#ffffff" : "#b79cff"; ctx.lineWidth = drawing.id === selectedDrawingId ? 3 : 1.5; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(plotRight, py); ctx.stroke(); ctx.setLineDash([]);
        if (drawing.id === selectedDrawingId) { ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(plotRight - 10, py, 5, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = "#b79cff"; ctx.font = "bold 10px sans-serif"; ctx.fillText("سطح " + drawing.start.price.toFixed(5), plotRight + 6, py - 4);
      }
    });

    if (measurement) {
      const a = nearestVisibleIndex(measurement.start.time);
      const b = nearestVisibleIndex(measurement.end.time);
      if (a >= 0 && b >= 0) {
        const x1 = left + slot * (a + 0.5), x2 = left + slot * (b + 0.5);
        const y1 = y(measurement.start.price), y2 = y(measurement.end.price);
        ctx.strokeStyle = "#f4d06f"; ctx.lineWidth = 1.8; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = "#f4d06f"; ctx.beginPath(); ctx.arc(x1, y1, 4, 0, Math.PI * 2); ctx.arc(x2, y2, 4, 0, Math.PI * 2); ctx.fill();
      }
    }

    renderedTrades.forEach(t => {
      const openedIndex = t.openedAt ? visible.findIndex((candle) => candle.time === t.openedAt) : -1;
      const xStart = openedIndex >= 0 ? left + slot * (openedIndex + 0.5) : left;
      line(Number(t.entryPrice), colors.entry, t.side, true, xStart);
      if (t.stopLoss) line(Number(t.stopLoss), colors.sl, "SL", true, xStart);
      if (t.takeProfit) line(Number(t.takeProfit), colors.tp, "TP", true, xStart);
      if (openedIndex >= 0 && t.stopLoss && t.takeProfit) {
        const yEntry = y(Number(t.entryPrice)), ySl = y(Number(t.stopLoss)), yTp = y(Number(t.takeProfit));
        ctx.globalAlpha = 0.13;
        ctx.fillStyle = colors.sl; ctx.fillRect(xStart, Math.min(yEntry, ySl), Math.max(0, plotRight - xStart), Math.abs(yEntry - ySl));
        ctx.fillStyle = colors.tp; ctx.fillRect(xStart, Math.min(yEntry, yTp), Math.max(0, plotRight - xStart), Math.abs(yEntry - yTp));
        ctx.globalAlpha = 1;
      }
    });

    if (entry !== null) {
      const sl = Number(stopLoss), tp = Number(takeProfit);
      if (stopLoss && Number.isFinite(sl) && sl > 0) line(sl, colors.sl, "SL پیش‌نمایش");
      if (takeProfit && Number.isFinite(tp) && tp > 0) line(tp, colors.tp, "TP پیش‌نمایش");
      if (stopLoss && takeProfit && sl > 0 && tp > 0 && entry > min && entry < max) {
        const yEntry = y(entry), ySl = y(sl), yTp = y(tp);
        ctx.globalAlpha = 0.12; ctx.fillStyle = side === "LONG" ? colors.sl : colors.tp;
        ctx.fillRect(left + 3, Math.min(yEntry, ySl), Math.max(8, plotW * 0.18), Math.abs(yEntry - ySl));
        ctx.fillStyle = side === "LONG" ? colors.tp : colors.sl;
        ctx.fillRect(left + 3, Math.min(yEntry, yTp), Math.max(8, plotW * 0.18), Math.abs(yEntry - yTp));
        ctx.globalAlpha = 1;
      }
    }

    ctx.fillStyle = colors.text; ctx.font = "10px sans-serif"; ctx.textAlign = "center";
    [0, Math.floor((visible.length - 1) / 2), visible.length - 1].filter((v, i, a) => a.indexOf(v) === i).forEach(i => {
      const label = new Date(visible[i].time).toLocaleString("fa-IR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      ctx.fillText(label, left + slot * (i + 0.5), h - 18);
    });
    if (crosshair && crosshair.x >= left && crosshair.x <= plotRight && crosshair.y >= top && crosshair.y <= plotBottom) {
      ctx.strokeStyle = "#a9b8d0"; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(crosshair.x, top); ctx.lineTo(crosshair.x, plotBottom); ctx.moveTo(left, crosshair.y); ctx.lineTo(plotRight, crosshair.y); ctx.stroke(); ctx.setLineDash([]);
      const price = max - ((crosshair.y - top) / plotH) * range;
      ctx.fillStyle = "#dce7f8"; ctx.fillText(price.toFixed(5), plotRight + 8, crosshair.y - 5);
    }
  }, [visible, renderedTrades, drawings, selectedDrawingId, measurement, size, stopLoss, takeProfit, side, entry, crosshair, priceZoom, priceShift]);

  function priceAt(clientY: number) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || !visible.length) return null;
    const top = 18, bottom = 40, plotBottom = size.height - bottom;
    const values = visible.flatMap(c => [Number(c.high), Number(c.low)]);
    const overlays = trades.flatMap(t => [Number(t.entryPrice), t.stopLoss ? Number(t.stopLoss) : NaN, t.takeProfit ? Number(t.takeProfit) : NaN]);
    const preview = [Number(stopLoss), Number(takeProfit)].filter(v => Number.isFinite(v) && v > 0);
    const all = [...values, ...overlays, ...preview].filter(v => Number.isFinite(v) && v > 0);
    const bounds = getPriceBounds(all, priceZoom);
    const min = bounds.min + priceShift, max = bounds.max + priceShift;
    const y = (clientY - rect.top) * (size.height / rect.height);
    if (y < top || y > plotBottom) return null;
    return max - ((y - top) / (plotBottom - top)) * (max - min);
  }

  function candleTimeAt(clientX: number) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || !visible.length) return null;
    const left = 12, plotRight = size.width - 92, slot = (plotRight - left) / (visible.length + 6);
    const x = (clientX - rect.left) * (size.width / rect.width);
    const index = Math.max(0, Math.min(visible.length - 1, Math.floor((x - left) / slot)));
    return visible[index]?.time ?? null;
  }

  function drawingAt(clientX: number, clientY: number): { id: string; handle: "start" | "end" | "horizontal" | "body" } | null {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || !visible.length || !drawings.length) return null;
    const left = 12, right = 92, top = 18, bottom = 40;
    const plotRight = size.width - right, plotBottom = size.height - bottom;
    const values = [
      ...visible.flatMap((c) => [Number(c.high), Number(c.low)]),
      ...renderedTrades.flatMap((t) => [Number(t.entryPrice), t.stopLoss ? Number(t.stopLoss) : NaN, t.takeProfit ? Number(t.takeProfit) : NaN]),
      Number(stopLoss), Number(takeProfit),
    ].filter((v) => Number.isFinite(v) && v > 0);
    if (!values.length) return null;
    const bounds = getPriceBounds(values, priceZoom);
    const min = bounds.min + priceShift, max = bounds.max + priceShift;
    const px = (clientX - rect.left) * (size.width / rect.width);
    const py = (clientY - rect.top) * (size.height / rect.height);
    if (px < left || px > plotRight || py < top || py > plotBottom) return null;
    const priceY = (price: number) => top + (max - price) / (max - min) * (plotBottom - top);
    const slot = (plotRight - left) / (visible.length + 6);
    const segmentDistance = (x:number,y:number,x1:number,y1:number,x2:number,y2:number) => {
      const dx=x2-x1,dy=y2-y1,l=dx*dx+dy*dy;
      const t=l?Math.max(0,Math.min(1,((x-x1)*dx+(y-y1)*dy)/l)):0;
      return Math.hypot(x-(x1+t*dx),y-(y1+t*dy));
    };
    let best: {id:string;handle:"start"|"end"|"horizontal"|"body";distance:number}|null=null;
    for (const drawing of drawings) {
      let distance=Infinity, handle:"start"|"end"|"horizontal"|"body"="horizontal";
      if (drawing.kind==="horizontal-line") distance=Math.abs(py-priceY(drawing.start.price));
      else {
        const a=nearestVisibleIndex(drawing.start.time);
        const b=nearestVisibleIndex(drawing.end.time);
        if(a>=0&&b>=0) {
          const x1=left+slot*(a+0.5), y1=priceY(drawing.start.price), x2=left+slot*(b+0.5), y2=priceY(drawing.end.price);
          const startDistance=Math.hypot(px-x1,py-y1), endDistance=Math.hypot(px-x2,py-y2);
          if(startDistance<=17||endDistance<=17) { distance=Math.min(startDistance,endDistance); handle=startDistance<=endDistance?"start":"end"; }
          else { distance=segmentDistance(px,py,x1,y1,x2,y2); handle="body"; }
        }
      }
      if(distance<=17&&(!best||distance<best.distance)) best={id:drawing.id,handle,distance};
    }
    return best ? {id:best.id,handle:best.handle} : null;
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button === 2) return;
    if (tool === "cursor") {
      const rect = event.currentTarget.getBoundingClientRect();
      const px = (event.clientX - rect.left) * (size.width / rect.width);
      const plotRight = size.width - 92;
      if (px > plotRight) {
        const prices = visible.flatMap((c) => [Number(c.high), Number(c.low)]);
        const bounds = getPriceBounds(prices, priceZoom);
        drag.current = { kind: "price-axis", y: event.clientY, shift: priceShift, range: bounds.max - bounds.min, plotHeight: size.height - 58 };
        event.currentTarget.setPointerCapture(event.pointerId);
        return;
      }
      const hitDrawing = drawingAt(event.clientX, event.clientY);
      setSelectedDrawingId(hitDrawing?.id ?? null);
      if (hitDrawing) {
        const drawing = drawings.find((item) => item.id === hitDrawing.id);
        if (drawing && hitDrawing.handle !== "body") drag.current = { kind: "drawing", drawingId: drawing.id, handle: hitDrawing.handle, initialStart: drawing.start, initialEnd: drawing.end };
        event.currentTarget.setPointerCapture(event.pointerId);
        return;
      }
      const currentPrice = priceAt(event.clientY);
      const nearbyPrice = priceAt(event.clientY + 10);
      const tolerance = currentPrice !== null && nearbyPrice !== null ? Math.abs(currentPrice - nearbyPrice) * 1.5 : 0;
      const tradeLevels = trades.flatMap((trade) => [
        ...(trade.stopLoss ? [{ tradeId: trade.id, level: "sl" as const, price: Number(trade.stopLoss), stopLoss: trade.stopLoss, takeProfit: trade.takeProfit }] : []),
        ...(trade.takeProfit ? [{ tradeId: trade.id, level: "tp" as const, price: Number(trade.takeProfit), stopLoss: trade.stopLoss, takeProfit: trade.takeProfit }] : []),
      ]);
      const hitTradeLevel = currentPrice === null ? null : tradeLevels
        .map((item) => ({ ...item, distance: Math.abs(currentPrice - item.price) }))
        .filter((item) => item.distance <= tolerance)
        .sort((a, b) => a.distance - b.distance)[0] ?? null;
      if (hitTradeLevel) {
        drag.current = { kind: "trade-level", tradeId: hitTradeLevel.tradeId, level: hitTradeLevel.level, stopLoss: hitTradeLevel.stopLoss, takeProfit: hitTradeLevel.takeProfit, price: String(hitTradeLevel.price) };
      }
      const sl = Number(stopLoss), tp = Number(takeProfit);
      const slHit = !hitTradeLevel && Boolean(stopLoss) && currentPrice !== null && Math.abs(currentPrice - sl) <= tolerance;
      const tpHit = !hitTradeLevel && Boolean(takeProfit) && currentPrice !== null && Math.abs(currentPrice - tp) <= tolerance;
      if (!hitTradeLevel && (slHit || tpHit)) {
        const level = slHit && tpHit
          ? Math.abs(currentPrice! - sl) <= Math.abs(currentPrice! - tp) ? "sl" : "tp"
          : slHit ? "sl" : "tp";
        drag.current = { kind: "level", level };
      } else if (!hitTradeLevel) {
        drag.current = { kind: "pan", x: event.clientX, offset };
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const price = priceAt(event.clientY);
    if (price === null || price <= 0) return;
    if (tool === "measure") {
      const time = candleTimeAt(event.clientX);
      if (!time) return;
      const point = { time, price };
      if (!measureAnchor) setMeasureAnchor(point);
      else { setMeasurement({ start: measureAnchor, end: point }); setMeasureAnchor(null); setTool("cursor"); }
      return;
    }
    if (tool === "trendline" || tool === "horizontal-line") {
      const time = candleTimeAt(event.clientX);
      if (!time) return;
      const point = { time, price };
      if (tool === "horizontal-line") {
        setDrawings((items) => [...items, { id: crypto.randomUUID(), kind: "horizontal-line", start: point, end: point }]);
        setTool("cursor");
      } else if (!drawingAnchor) {
        setDrawingAnchor(point);
      } else {
        setDrawings((items) => [...items, { id: crypto.randomUUID(), kind: "trendline", start: drawingAnchor, end: point }]);
        setDrawingAnchor(null);
        setTool("cursor");
      }
      return;
    }
    const value = price.toFixed(5);
    if (tool === "sl") { onSetStopLoss?.(value); setTool("cursor"); }
    else if (tool === "tp") { onSetTakeProfit?.(value); setTool("cursor"); }
    else if (tool === "risk-reward") {
      if (rrFirst === null) { setRrFirst(price); onSetStopLoss?.(value); }
      else { onSetTakeProfit?.(value); setRrFirst(null); setTool("cursor"); }
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const chartX = (event.clientX - rect.left) * (size.width / rect.width);
    const plotLeft = 12, plotRight = size.width - 92;
    if (chartX >= plotLeft && chartX <= plotRight && visible.length) {
      const slot = (plotRight - plotLeft) / (visible.length + 6);
      const index = Math.max(0, Math.min(visible.length - 1, Math.floor((chartX - plotLeft) / slot)));
      setHoveredCandleTime(visible[index]?.time ?? null);
    }
    setCrosshair({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    if (drag.current?.kind === "price-axis") {
      const active = drag.current;
      setPriceShift(active.shift + (event.clientY - active.y) * active.range / active.plotHeight);
    } else if (drag.current?.kind === "drawing") {
      const price = priceAt(event.clientY);
      const time = candleTimeAt(event.clientX);
      if (price !== null && price > 0) {
        const active = drag.current;
        setDrawings((items) => items.map((item) => {
          if (item.id !== active.drawingId) return item;
          if (active.handle === "horizontal") return { ...item, start: { ...item.start, price }, end: { ...item.end, price } };
          if (!time) return item;
          return active.handle === "start"
            ? { ...item, start: { time, price } }
            : { ...item, end: { time, price } };
        }));
      }
    } else if (drag.current?.kind === "pan") {
      const delta = Math.round((event.clientX - drag.current.x) / 9);
      setOffset(Math.max(0, Math.min(Math.max(0, candles.length - 1), drag.current.offset + delta)));
    } else if (drag.current?.kind === "level") {
      const price = priceAt(event.clientY);
      if (price !== null && price > 0) {
        if (drag.current.level === "sl") onSetStopLoss?.(price.toFixed(5));
        else onSetTakeProfit?.(price.toFixed(5));
      }
    } else if (drag.current?.kind === "trade-level") {
      const price = priceAt(event.clientY);
      if (price !== null && price > 0) {
        drag.current.price = price.toFixed(5);
        setDraggedTradeLevel({ tradeId: drag.current.tradeId, level: drag.current.level, price: drag.current.price });
      }
    }
  }

  function handlePointerUp() {
    if (drag.current?.kind === "trade-level" && draggedTradeLevel?.tradeId === drag.current.tradeId) {
      const nextStopLoss = drag.current.level === "sl" ? drag.current.price : drag.current.stopLoss;
      const nextTakeProfit = drag.current.level === "tp" ? drag.current.price : drag.current.takeProfit;
      onUpdateTradeProtection?.(drag.current.tradeId, nextStopLoss, nextTakeProfit);
    }
    drag.current = null;
    setDraggedTradeLevel(null);
  }

  return (
    <div ref={wrapRef} style={{ background: colors.bg, border: "1px solid #263650", borderRadius: 12, padding: 8, overflow: "hidden", position: "relative" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "5px 5px 10px" }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {positionControls}
          {onReplayStep && <button type="button" disabled={replayDisabled || isPlaying} onClick={onReplayStep} style={{ background: "#28518b", color: "#fff", border: 0, borderRadius: 7, padding: "7px 10px", cursor: "pointer", fontSize: 11 }}>＋ کندل بعدی</button>}
          {onReplayToggle && <button type="button" disabled={replayDisabled} onClick={onReplayToggle} style={{ background: isPlaying ? "#8b3947" : "#16866b", color: "#fff", border: 0, borderRadius: 7, padding: "7px 10px", cursor: "pointer", fontSize: 11 }}>{isPlaying ? "توقف Replay" : "پخش Replay"}</button>}
          {onOpenPosition && <button type="button" disabled={replayDisabled} onClick={onOpenPosition} style={{ background: "#2764d8", color: "#fff", border: 0, borderRadius: 7, padding: "7px 10px", cursor: "pointer", fontSize: 11 }}>بازکردن موقعیت</button>}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {([
            ["cursor", "نشانگر"],
            ["sl", "رسم حد ضرر"],
            ["tp", "رسم حد سود"],
            ["risk-reward", "ریسک/بازده"],
            ["trendline", "خط روند"],
            ["horizontal-line", "خط افقی"],
            ["measure", "اندازه‌گیری"],
          ] as [DrawTool, string][]).map(([value, label]) => (
            <button key={value} type="button" onClick={() => { setTool(value); setRrFirst(null); }} style={{ background: tool === value ? "#28518b" : "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "6px 9px", cursor: "pointer", fontSize: 11 }}>{label}</button>
          ))}
          <button type="button" disabled={!selectedDrawingId} onClick={() => { setDrawings((items) => items.filter((item) => item.id !== selectedDrawingId)); setSelectedDrawingId(null); }} style={{ background: selectedDrawingId ? "#3a2630" : "#202a38", color: selectedDrawingId ? "#ffd6dc" : "#71839f", border: "1px solid #69404c", borderRadius: 7, padding: "6px 9px", cursor: selectedDrawingId ? "pointer" : "not-allowed", fontSize: 11 }}>حذف رسم انتخاب‌شده</button>
          <button type="button" onClick={() => { setDrawings([]); setSelectedDrawingId(null); setDrawingAnchor(null); }} style={{ background: "#3a2630", color: "#ffd6dc", border: "1px solid #69404c", borderRadius: 7, padding: "6px 9px", cursor: "pointer", fontSize: 11 }}>پاک‌کردن رسم‌ها</button>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button type="button" onClick={() => setVisibleCount(v => Math.min(250, v + 10))} style={{ background: "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "5px 9px" }}>−</button>
          <span style={{ color: colors.text, fontSize: 11 }}>{visible.length} کندل</span>
          <button type="button" title="فشرده‌سازی مقیاس قیمت" onClick={() => setPriceZoom(v => Math.max(0.25, Number((v / 1.2).toFixed(3))))} style={{ background: "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "5px 8px" }}>− قیمت</button>
          <button type="button" title="بزرگ‌نمایی مقیاس قیمت" onClick={() => setPriceZoom(v => Math.min(8, Number((v * 1.2).toFixed(3))))} style={{ background: "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "5px 8px" }}>+ قیمت</button>
          <button type="button" onClick={() => setVisibleCount(v => Math.max(12, v - 10))} style={{ background: "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "5px 9px" }}>+</button>
          <button type="button" onClick={() => { setOffset(0); setVisibleCount(60); setPriceZoom(1); }} style={{ background: "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "5px 9px", fontSize: 11 }}>آخرین قیمت</button>
        </div>
      </div>
      {candles.length > visibleCount && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0 6px 8px", direction: "rtl" }}>
          <span style={{ color: colors.text, fontSize: 10, whiteSpace: "nowrap" }}>قدیمی‌تر</span>
          <input
            aria-label="جابجایی در تاریخچه کندل‌های آشکارشده"
            type="range"
            min={0}
            max={Math.max(0, candles.length - 1)}
            value={offset}
            onChange={(event) => setOffset(Number(event.target.value))}
            style={{ flex: 1, minWidth: 70, accentColor: "#6da8ff", cursor: "pointer" }}
          />
          <span style={{ color: colors.text, fontSize: 10, whiteSpace: "nowrap" }}>جدیدتر</span>
          <span style={{ color: "#b8c9df", fontSize: 10, minWidth: 74, textAlign: "left" }}>{offset === 0 ? "انتهای Replay" : `${offset} کندل عقب`}</span>
        </div>
      )}
      {tool !== "cursor" && <div style={{ color: "#e6c27b", fontSize: 11, padding: "0 6px 6px" }}>{tool === "risk-reward" ? rrFirst === null ? "روی نمودار قیمت حد ضرر را انتخاب کنید؛ سپس قیمت حد سود را انتخاب کنید." : "اکنون قیمت حد سود را انتخاب کنید." : tool === "measure" ? measureAnchor ? "نقطهٔ دوم اندازه‌گیری را انتخاب کنید." : "نقطهٔ شروع اندازه‌گیری را انتخاب کنید." : tool === "trendline" ? drawingAnchor ? "نقطهٔ دوم خط روند را انتخاب کنید." : "نقطهٔ اول خط روند را انتخاب کنید." : tool === "horizontal-line" ? "برای ثبت سطح افقی روی قیمت دلخواه کلیک کنید." : "روی نمودار کلیک کنید تا سطح انتخاب‌شده ثبت شود."}</div>}
      {hoveredCandle && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 14px", padding: "7px 8px", margin: "0 2px 7px", borderRadius: 7, background: "#111e32", color: "#b8c9df", direction: "rtl", fontSize: 11 }}>
          <strong style={{ color: "#e3ecfa" }}>{new Date(hoveredCandle.time).toLocaleString("fa-IR")}</strong>
          <span>بازشدن: <b>{hoveredCandle.open}</b></span>
          <span>بیشینه: <b style={{ color: colors.up }}>{hoveredCandle.high}</b></span>
          <span>کمینه: <b style={{ color: colors.down }}>{hoveredCandle.low}</b></span>
          <span>بسته‌شدن: <b>{hoveredCandle.close}</b></span>
        </div>
      )}
      {trades.length > 0 && (() => {
        const mark = candles.length ? Number(candles[candles.length - 1].close) : null;
        if (mark === null || !Number.isFinite(mark)) return null;
        return <div style={{ display: "grid", gap: 7, margin: "0 2px 9px", direction: "rtl" }}>
          {trades.map((trade) => {
            const slDistance = trade.stopLoss ? Math.abs(mark - Number(trade.stopLoss)) : null;
            const tpDistance = trade.takeProfit ? Math.abs(mark - Number(trade.takeProfit)) : null;
            const pnl = trade.unrealizedPnl == null ? null : Number(trade.unrealizedPnl);
            return <div key={trade.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 15px", padding: "9px 10px", borderRadius: 8, background: "#111e32", border: "1px solid #293b56", color: "#b8c9df", fontSize: 11 }}>
              <strong style={{ color: trade.side === "LONG" ? colors.up : colors.down }}>{trade.side === "LONG" ? "موقعیت خرید" : "موقعیت فروش"} · {trade.quantity ?? "—"}</strong>
              <span>قیمت مرجع: <b style={{ color: "#e3ecfa" }}>{mark.toFixed(5)}</b></span>
              <span>سود/زیان شناور: <b style={{ color: pnl === null ? "#b8c9df" : pnl >= 0 ? colors.up : colors.down }}>{pnl === null ? "—" : pnl.toFixed(2)}</b></span>
              <span>فاصله تا SL: <b style={{ color: colors.sl }}>{slDistance === null ? "تنظیم نشده" : slDistance.toFixed(5)}</b></span>
              <span>فاصله تا TP: <b style={{ color: colors.tp }}>{tpDistance === null ? "تنظیم نشده" : tpDistance.toFixed(5)}</b></span>
            </div>;
          })}
          <div style={{ color: "#71839f", fontSize: 10 }}>قیمت مرجع از آخرین کندل آشکارشدهٔ Replay است؛ جابه‌جایی در تاریخچهٔ نمودار آن را تغییر نمی‌دهد. سود/زیان از پاسخ سرور دریافت می‌شود.</div>
        </div>;
      })()}
      {entry !== null && stopLoss && takeProfit && (() => { const sl = Number(stopLoss), tp = Number(takeProfit); const risk = side === "LONG" ? entry - sl : sl - entry; const reward = side === "LONG" ? tp - entry : entry - tp; if (![sl, tp, risk, reward].every(Number.isFinite) || risk <= 0 || reward <= 0) return null; return <div style={{ color: "#b8c9df", fontSize: 11, padding: "0 6px 7px", direction: "rtl" }}>نسبت ریسک به بازده بر اساس بسته‌شدن آخرین کندل قابل مشاهده: <strong style={{ color: "#43d6a4" }}>1 : {(reward / risk).toFixed(2)}</strong> · ریسک قیمتی {risk.toFixed(5)} · بازده بالقوه {reward.toFixed(5)}</div>; })()}
      {measurement && (() => { const delta = measurement.end.price - measurement.start.price; const pct = measurement.start.price ? delta / measurement.start.price * 100 : 0; const a = new Date(measurement.start.time).getTime(), b = new Date(measurement.end.time).getTime(); const startIndex = candles.findIndex(c => c.time === measurement.start.time); const endIndex = candles.findIndex(c => c.time === measurement.end.time); const bars = startIndex >= 0 && endIndex >= 0 ? endIndex - startIndex : 0; return <div style={{ color: "#f4d06f", fontSize: 11, padding: "0 6px 6px", direction: "rtl" }}>اندازه‌گیری: تغییر {priceScaleHidden ? "شاخص نسبی" : "قیمت"} {delta >= 0 ? "+" : ""}{delta.toFixed(5)}{priceScaleHidden ? "" : ` (${pct >= 0 ? "+" : ""}{pct.toFixed(2)}٪)`} · اختلاف {Math.abs(bars)} کندل · فاصلهٔ زمانی {Math.abs(b - a) >= 3600000 ? (Math.abs(b - a) / 3600000).toFixed(2) + " ساعت" : (Math.abs(b - a) / 60000).toFixed(0) + " دقیقه"} <button type="button" onClick={() => setMeasurement(null)} style={{ marginInlineStart: 8, color: "#f4d06f", background: "transparent", border: 0, cursor: "pointer" }}>پاک‌کردن</button></div>; })()}
      <canvas ref={canvasRef} onContextMenu={(event) => { event.preventDefault(); const hit = drawingAt(event.clientX, event.clientY); if (hit) { setSelectedDrawingId(hit.id); const rect = wrapRef.current?.getBoundingClientRect(); if (rect) setContextMenu({ id: hit.id, x: event.clientX - rect.left, y: event.clientY - rect.top }); } else setContextMenu(null); }} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerLeave={() => { setCrosshair(null); setHoveredCandleTime(null); }} onWheel={(event) => { event.preventDefault(); if (event.shiftKey) setPriceZoom(v => Math.max(0.25, Math.min(8, Number((v * (event.deltaY > 0 ? 0.9 : 1.1)).toFixed(3))))); else setVisibleCount(v => Math.max(12, Math.min(250, v + (event.deltaY > 0 ? 5 : -5)))); }} style={{ display: "block", maxWidth: "100%", cursor: tool === "cursor" ? "crosshair" : "copy", touchAction: "none" }} aria-label="نمودار کندل تعاملی با ابزارهای رسم حد ضرر و حد سود" />
      {contextMenu && <div role="menu" style={{ position: "absolute", zIndex: 5, left: contextMenu.x, top: contextMenu.y, background: "#1c2a42", border: "1px solid #536783", borderRadius: 8, padding: 5, boxShadow: "0 8px 24px #0009" }}>
        <button type="button" role="menuitem" onClick={() => { setDrawings((items) => items.filter((item) => item.id !== contextMenu.id)); setSelectedDrawingId(null); setContextMenu(null); }} style={{ background: "#713343", color: "#fff", border: 0, borderRadius: 6, padding: "8px 14px", cursor: "pointer", whiteSpace: "nowrap" }}>حذف این آبجکت</button>
        <button type="button" onClick={() => setContextMenu(null)} style={{ display: "block", width: "100%", background: "transparent", color: "#dce7f8", border: 0, padding: "6px", cursor: "pointer" }}>انصراف</button>
      </div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "center", color: colors.text, fontSize: 11, padding: "7px 0 3px" }}>
        <span style={{ color: colors.up }}>● صعودی</span><span style={{ color: colors.down }}>● نزولی</span><span style={{ color: colors.entry }}>━ ورود</span><span style={{ color: colors.sl }}>━ حد ضرر</span><span style={{ color: colors.tp }}>━ حد سود</span>
      </div>
      <div style={{ color: "#71839f", fontSize: 10, textAlign: "center", paddingTop: 4 }}>برای حذف هر رسم کلیک راست کنید. برای جابه‌جایی مقیاس قیمت، محور قیمت سمت راست را عمودی بکشید؛ Shift+چرخ موس نیز بزرگ‌نمایی عمودی را تغییر می‌دهد. خطوط SL/TP موقعیت‌های باز پس از رهاکردن در سرور ذخیره می‌شوند.</div>
    </div>
  );
}
