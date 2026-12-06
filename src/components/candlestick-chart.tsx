"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

type CandlePoint = { time: string; open: string; high: string; low: string; close: string; volume?: string | null };
type TradeOverlay = { id: string; side: "LONG" | "SHORT"; entryPrice: string; stopLoss: string | null; takeProfit: string | null; quantity?: string };
type DrawTool = "cursor" | "sl" | "tp" | "risk-reward";

const colors = { bg: "#0b1324", grid: "#23334c", text: "#91a1bb", up: "#20b88a", down: "#e45d6d", entry: "#6da8ff", sl: "#ef6878", tp: "#24c79a" };

export default function CandlestickChart({
  candles, trades = [], side = "LONG", stopLoss = "", takeProfit = "",
  onSetStopLoss, onSetTakeProfit, onUpdateTradeProtection,
}: {
  candles: CandlePoint[];
  trades?: TradeOverlay[];
  side?: "LONG" | "SHORT";
  stopLoss?: string;
  takeProfit?: string;
  onSetStopLoss?: (value: string) => void;
  onSetTakeProfit?: (value: string) => void;
  onUpdateTradeProtection?: (tradeId: string, stopLoss: string | null, takeProfit: string | null) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<DrawTool>("cursor");
  const [visibleCount, setVisibleCount] = useState(60);
  const [offset, setOffset] = useState(0);
  const [crosshair, setCrosshair] = useState<{ x: number; y: number } | null>(null);
  const [rrFirst, setRrFirst] = useState<number | null>(null);
  const [draggedTradeLevel, setDraggedTradeLevel] = useState<{ tradeId: string; level: "sl" | "tp"; price: string } | null>(null);
  const [size, setSize] = useState({ width: 900, height: 460 });
  const drag = useRef<
    | { kind: "pan"; x: number; offset: number }
    | { kind: "level"; level: "sl" | "tp" }
    | { kind: "trade-level"; tradeId: string; level: "sl" | "tp"; stopLoss: string | null; takeProfit: string | null; price: string }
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
    const left = 12, right = 92, top = 18, bottom = 54, volumeH = 64;
    const plotRight = w - right, plotBottom = h - bottom - volumeH;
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
    let min = Math.min(...values), max = Math.max(...values);
    const pad = (max - min || max * 0.002 || 1) * 0.08;
    min = Math.max(Number.MIN_VALUE, min - pad); max += pad;
    const range = max - min || 1;
    const y = (price: number) => top + (max - price) / range * plotH;
    const slot = plotW / Math.max(visible.length, 1);
    const bodyW = Math.max(2, Math.min(14, slot * 0.68));

    ctx.font = "11px sans-serif"; ctx.textAlign = "left"; ctx.fillStyle = colors.text;
    for (let i = 0; i <= 5; i++) {
      const price = max - range * i / 5, py = y(price);
      ctx.strokeStyle = colors.grid; ctx.setLineDash([3, 5]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(plotRight, py); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillText(price.toFixed(5), plotRight + 8, py + 4);
    }

    const maxVolume = Math.max(1, ...visible.map(c => Number(c.volume ?? 0)));
    visible.forEach((c, i) => {
      const x = left + slot * (i + 0.5), o = Number(c.open), cl = Number(c.close), hi = Number(c.high), lo = Number(c.low);
      const up = cl >= o, color = up ? colors.up : colors.down;
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(x, y(hi)); ctx.lineTo(x, y(lo)); ctx.stroke();
      const by = y(Math.max(o, cl)), bh = Math.max(1.5, Math.abs(y(o) - y(cl)));
      ctx.fillRect(x - bodyW / 2, by, bodyW, bh);
      const vh = Number(c.volume ?? 0) / maxVolume * (volumeH - 12);
      ctx.globalAlpha = 0.42; ctx.fillRect(x - bodyW / 2, h - bottom + 7 + (volumeH - 12 - vh), bodyW, vh); ctx.globalAlpha = 1;
    });

    const line = (price: number, color: string, label: string, dashed = true) => {
      if (!Number.isFinite(price) || price < min || price > max) return;
      const py = y(price);
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.setLineDash(dashed ? [6, 4] : []);
      ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(plotRight, py); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = color; ctx.fillRect(plotRight + 2, py - 10, right - 5, 20);
      ctx.fillStyle = "#07111f"; ctx.font = "bold 10px sans-serif"; ctx.fillText(label + " " + price.toFixed(5), plotRight + 6, py + 3);
    };
    renderedTrades.forEach(t => {
      line(Number(t.entryPrice), colors.entry, t.side);
      if (t.stopLoss) line(Number(t.stopLoss), colors.sl, "SL");
      if (t.takeProfit) line(Number(t.takeProfit), colors.tp, "TP");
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
    ctx.textAlign = "left"; ctx.fillText("VOL", left, h - bottom + 10);
    if (crosshair && crosshair.x >= left && crosshair.x <= plotRight && crosshair.y >= top && crosshair.y <= plotBottom) {
      ctx.strokeStyle = "#a9b8d0"; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(crosshair.x, top); ctx.lineTo(crosshair.x, plotBottom); ctx.moveTo(left, crosshair.y); ctx.lineTo(plotRight, crosshair.y); ctx.stroke(); ctx.setLineDash([]);
      const price = max - ((crosshair.y - top) / plotH) * range;
      ctx.fillStyle = "#dce7f8"; ctx.fillText(price.toFixed(5), plotRight + 8, crosshair.y - 5);
    }
  }, [visible, renderedTrades, size, stopLoss, takeProfit, side, entry, crosshair]);

  function priceAt(clientY: number) {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || !visible.length) return null;
    const top = 18, bottom = 54, volumeH = 64, plotBottom = size.height - bottom - volumeH;
    const values = visible.flatMap(c => [Number(c.high), Number(c.low)]);
    const overlays = trades.flatMap(t => [Number(t.entryPrice), t.stopLoss ? Number(t.stopLoss) : NaN, t.takeProfit ? Number(t.takeProfit) : NaN]);
    const preview = [Number(stopLoss), Number(takeProfit)].filter(v => Number.isFinite(v) && v > 0);
    const all = [...values, ...overlays, ...preview].filter(v => Number.isFinite(v) && v > 0);
    let min = Math.min(...all), max = Math.max(...all); const pad = (max - min || max * 0.002 || 1) * 0.08;
    min = Math.max(Number.MIN_VALUE, min - pad); max += pad;
    const y = (clientY - rect.top) * (size.height / rect.height);
    if (y < top || y > plotBottom) return null;
    return max - ((y - top) / (plotBottom - top)) * (max - min);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (tool === "cursor") {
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
    setCrosshair({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    if (drag.current?.kind === "pan") {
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
    <div ref={wrapRef} style={{ background: colors.bg, border: "1px solid #263650", borderRadius: 12, padding: 8, overflow: "hidden" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "5px 5px 10px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {([
            ["cursor", "نشانگر"],
            ["sl", "رسم حد ضرر"],
            ["tp", "رسم حد سود"],
            ["risk-reward", "ریسک/بازده"],
          ] as [DrawTool, string][]).map(([value, label]) => (
            <button key={value} type="button" onClick={() => { setTool(value); setRrFirst(null); }} style={{ background: tool === value ? "#28518b" : "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "6px 9px", cursor: "pointer", fontSize: 11 }}>{label}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button type="button" onClick={() => setVisibleCount(v => Math.min(250, v + 10))} style={{ background: "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "5px 9px" }}>−</button>
          <span style={{ color: colors.text, fontSize: 11 }}>{visible.length} کندل</span>
          <button type="button" onClick={() => setVisibleCount(v => Math.max(12, v - 10))} style={{ background: "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "5px 9px" }}>+</button>
          <button type="button" onClick={() => { setOffset(0); setVisibleCount(60); }} style={{ background: "#17243a", color: "#dce7f8", border: "1px solid #344863", borderRadius: 7, padding: "5px 9px", fontSize: 11 }}>آخرین قیمت</button>
        </div>
      </div>
      {tool !== "cursor" && <div style={{ color: "#e6c27b", fontSize: 11, padding: "0 6px 6px" }}>{tool === "risk-reward" ? rrFirst === null ? "روی نمودار قیمت حد ضرر را انتخاب کنید؛ سپس قیمت حد سود را انتخاب کنید." : "اکنون قیمت حد سود را انتخاب کنید." : "روی نمودار کلیک کنید تا سطح انتخاب‌شده ثبت شود."}</div>}
      <canvas ref={canvasRef} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerLeave={() => { setCrosshair(null); }} onWheel={(event) => { event.preventDefault(); setVisibleCount(v => Math.max(12, Math.min(250, v + (event.deltaY > 0 ? 5 : -5)))); }} style={{ display: "block", maxWidth: "100%", cursor: tool === "cursor" ? "crosshair" : "copy", touchAction: "none" }} aria-label="نمودار کندل تعاملی با ابزارهای رسم حد ضرر و حد سود" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "center", color: colors.text, fontSize: 11, padding: "7px 0 3px" }}>
        <span style={{ color: colors.up }}>● صعودی</span><span style={{ color: colors.down }}>● نزولی</span><span style={{ color: colors.entry }}>━ ورود</span><span style={{ color: colors.sl }}>━ حد ضرر</span><span style={{ color: colors.tp }}>━ حد سود</span>
      </div>
      <div style={{ color: "#71839f", fontSize: 10, textAlign: "center", paddingTop: 4 }}>خطوط SL/TP موقعیت‌های باز و خطوط پیش‌نمایش را می‌توانید با ماوس جابه‌جا کنید؛ تغییر موقعیت باز پس از رهاکردن خط در سرور ذخیره می‌شود.</div>
    </div>
  );
}
