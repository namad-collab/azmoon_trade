"use client";

import { useEffect, useMemo, useState } from "react";

type Participant = {
  participantId: string; rank: number; displayName: string; email: string;
  participantStatus: string; accountStatus: string; returnPct: string;
  netRealizedPnl: string; maxDrawdown: string; maxDrawdownPct: string;
  closedTrades: number; winRatePct: string; violationCount: number;
  violationSummary: string; violations: Array<{ rule: string; at: string }>;
  equityCurve: Array<{ at: string; equity: string; drawdown: string }>;
};
type ChallengeReport = {
  challenge: { id: string; title: string; status: string };
  participants: Participant[];
};
type Trade = {
  id: string; symbol: string; timeframe: string; side: string; status: string;
  quantity: string; entryPrice: string; stopLoss: string | null; takeProfit: string | null;
  exitPrice: string | null; realizedPnl: string | null; unrealizedPnl: string | null;
  openedAt: string; closedAt: string | null;
  events: Array<{ id: string; eventType: string; payload: unknown; createdAt: string }>;
};
type TradeReport = {
  participant: { id: string; displayName: string; email: string };
  mark: { price: string; at: string; sequence: number } | null;
  trades: Trade[];
};
const panel: React.CSSProperties = { background: "#121b30", border: "1px solid #25324b", borderRadius: 14, padding: 16 };
const control: React.CSSProperties = { background: "#0b1324", color: "#eef3ff", border: "1px solid #34435e", borderRadius: 8, padding: 9 };
async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "دریافت اطلاعات انجام نشد.");
  return data as T;
}
const fmt = (value: string | number) => Number(value).toLocaleString("fa-IR", { maximumFractionDigits: 2 });
const dateFmt = (value: string) => new Date(value).toLocaleString("fa-IR");

export default function ParticipantDetail({ challengeId, participantId }: { challengeId: string; participantId: string }) {
  const [report, setReport] = useState<ChallengeReport | null>(null);
  const [trades, setTrades] = useState<TradeReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [eventOpen, setEventOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      getJson<ChallengeReport>("/api/organizer/challenges/" + challengeId + "/report"),
      getJson<TradeReport>("/api/organizer/challenges/" + challengeId + "/participants/" + participantId + "/trades"),
    ]).then(([r, t]) => {
      if (!active) return;
      setReport(r); setTrades(t);
    }).catch((e: Error) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [challengeId, participantId]);

  const participant = report?.participants.find((p) => p.participantId === participantId);
  const filteredTrades = useMemo(() => (trades?.trades ?? []).filter((trade) => {
    if (statusFilter !== "ALL" && trade.status !== statusFilter) return false;
    const timestamp = new Date(trade.openedAt).getTime();
    if (from && timestamp < new Date(from + "T00:00:00").getTime()) return false;
    if (to && timestamp > new Date(to + "T23:59:59.999").getTime()) return false;
    return true;
  }), [trades, statusFilter, from, to]);
  const points = participant?.equityCurve ?? [];
  const values = points.map((p) => Number(p.equity));
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const range = max - min || 1;
  const line = values.map((v, i) => (i / Math.max(1, values.length - 1) * 800) + "," + (180 - (v - min) / range * 150)).join(" ");

  if (loading) return <main style={{ padding: 24, color: "#e8eef9" }}>در حال بارگذاری پرونده شرکت‌کننده…</main>;
  if (error || !report || !trades || !participant) return <main style={{ padding: 24, color: "#ff9da8" }}><p>{error || "اطلاعات شرکت‌کننده پیدا نشد یا دسترسی کافی نیست."}</p><a href="/" style={{ color: "#8db8ff" }}>بازگشت به صفحه اصلی</a></main>;

  return (
    <main className="participant-print" style={{ maxWidth: 1440, margin: "0 auto", padding: 20, color: "#e8eef9", display: "grid", gap: 14 }}>
      <style>{`@media print { body { background:#fff !important; color:#111 !important; } .participant-print { max-width:none !important; padding:0 !important; color:#111 !important; } .no-print { display:none !important; } .print-panel { background:#fff !important; color:#111 !important; border:1px solid #bbb !important; break-inside:avoid; } .print-muted { color:#444 !important; } table { color:#111 !important; } th,td { border-color:#bbb !important; } }`}</style>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div><a className="no-print" href="/" style={{ color: "#8db8ff", fontSize: 12 }}>← بازگشت</a><h1 style={{ margin: "8px 0" }}>پرونده عملکرد شرکت‌کننده</h1><div className="print-muted" style={{ color: "#91a1bb", fontSize: 12 }}>{report.challenge.title}</div></div>
        <button className="no-print" onClick={() => window.print()} style={{ ...control, cursor: "pointer" }}>چاپ / ذخیره PDF</button>
      </header>
      <section className="print-panel" style={panel}>
        <h2 style={{ marginTop: 0 }}>{trades.participant.displayName}</h2>
        <div className="print-muted" style={{ color: "#91a1bb", fontSize: 12 }}>{trades.participant.email} · وضعیت شرکت‌کننده: {participant.participantStatus} · وضعیت حساب: {participant.accountStatus}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 10, marginTop: 16 }}>
          {[
            ["رتبه", participant.rank], ["بازده", fmt(participant.returnPct) + "%"],
            ["سود/زیان تحقق‌یافته", fmt(participant.netRealizedPnl)], ["افت سرمایه", fmt(participant.maxDrawdown)],
            ["افت سرمایه٪", fmt(participant.maxDrawdownPct) + "%"], ["معاملات بسته", participant.closedTrades],
            ["نرخ برد", fmt(participant.winRatePct) + "%"], ["تخلفات ثبت‌شده", participant.violationCount],
          ].map(([label, value]) => <div key={String(label)} style={{ background: "#0b1324", borderRadius: 9, padding: 12 }}><div className="print-muted" style={{ color: "#91a1bb", fontSize: 11 }}>{label}</div><strong style={{ fontSize: 19 }}>{value}</strong></div>)}
        </div>
      </section>
      <section className="print-panel" style={panel}>
        <h3 style={{ marginTop: 0 }}>منحنی Equity و افت سرمایه</h3>
        {points.length > 0 ? <><svg viewBox="0 0 800 200" role="img" aria-label="منحنی سرمایه" style={{ width: "100%", height: "auto" }}><line x1="0" y1="180" x2="800" y2="180" stroke="#667085" /><polyline points={line} fill="none" stroke="#55a6ff" strokeWidth="3" /></svg><div className="print-muted" style={{ color: "#91a1bb", fontSize: 11 }}>نقاط بر اساس معاملات بسته‌شده و زمان ثبت آن‌ها ساخته شده‌اند.</div></> : <p className="print-muted" style={{ color: "#91a1bb" }}>داده‌ای برای رسم منحنی موجود نیست.</p>}
      </section>
      <section className="print-panel" style={panel}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <h3 style={{ margin: 0 }}>تاریخچه معاملات ({filteredTrades.length.toLocaleString("fa-IR")})</h3>
          <a className="no-print" href={"/api/organizer/challenges/" + challengeId + "/participants/" + participantId + "/trades?format=csv"} style={{ color: "#8db8ff" }}>دریافت CSV کامل معاملات</a>
        </div>
        <div className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0" }}>
          <select aria-label="وضعیت معامله" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={control}><option value="ALL">همه وضعیت‌ها</option><option value="OPEN">باز</option><option value="CLOSED">بسته‌شده</option><option value="CANCELLED">لغوشده</option></select>
          <label style={{ fontSize: 11 }}>از <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={control} /></label>
          <label style={{ fontSize: 11 }}>تا <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={control} /></label>
          <button onClick={() => { setFrom(""); setTo(""); setStatusFilter("ALL"); }} style={control}>پاک‌کردن فیلتر</button>
        </div>
        {trades.mark && <p className="print-muted" style={{ color: "#91a1bb", fontSize: 11 }}>مبنای PnL شناور: {trades.mark.price} · کندل {trades.mark.sequence} · {dateFmt(trades.mark.at)}</p>}
        <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11, minWidth: 900 }}><thead><tr>{["نماد","TF","جهت","وضعیت","حجم","ورود","SL","TP","خروج","PnL بسته","PnL شناور","زمان ورود","زمان خروج"].map((h) => <th key={h} style={{ textAlign: "right", padding: 8, borderBottom: "1px solid #34435e", whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead><tbody>
          {filteredTrades.map((t) => <tr key={t.id}>{[t.symbol,t.timeframe,t.side === "LONG" ? "خرید" : "فروش",t.status,t.quantity,t.entryPrice,t.stopLoss ?? "—",t.takeProfit ?? "—",t.exitPrice ?? "—",t.realizedPnl ?? "—",t.unrealizedPnl ?? "—",dateFmt(t.openedAt),t.closedAt ? dateFmt(t.closedAt) : "—"].map((v,i) => <td key={i} style={{ padding: 8, borderBottom: "1px solid #25324b", whiteSpace: "nowrap" }}>{v}</td>)}</tr>)}
        </tbody></table></div>
        {filteredTrades.length === 0 && <p className="print-muted" style={{ color: "#91a1bb" }}>معامله‌ای با این فیلترها پیدا نشد.</p>}
      </section>
      <section className="print-panel" style={panel}>
        <h3 style={{ marginTop: 0 }}>تخلفات ثبت‌شده در لاگ‌ها</h3>
        {participant.violations.length ? participant.violations.map((v,i) => <div key={i} style={{ padding: 9, borderBottom: "1px solid #34435e", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}><span>{v.rule}</span><span className="print-muted" style={{ color: "#91a1bb", fontSize: 11 }}>{dateFmt(v.at)}</span></div>) : <p className="print-muted" style={{ color: "#91a1bb" }}>تخلف ثبت‌شده‌ای در لاگ‌های موجود یافت نشد؛ این به معنی تضمین نبود تخلف نیست.</p>}
      </section>
      <section className="print-panel" style={panel}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><h3 style={{ margin: 0 }}>رویدادهای معاملات</h3><button className="no-print" onClick={() => setEventOpen(!eventOpen)} style={control}>{eventOpen ? "بستن" : "نمایش رویدادها"}</button></div>
        {eventOpen && trades.trades.flatMap((t) => t.events.map((e) => <details key={e.id} style={{ padding: 8, borderBottom: "1px solid #34435e" }}><summary>{t.symbol} · {e.eventType} · {dateFmt(e.createdAt)}</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 11 }}>{JSON.stringify(e.payload, null, 2)}</pre></details>))}
        {!eventOpen && <p className="no-print print-muted" style={{ color: "#91a1bb", fontSize: 11 }}>برای مشاهده جزئیات، دکمه نمایش رویدادها را بزنید.</p>}
      </section>
      <footer className="print-muted" style={{ color: "#91a1bb", fontSize: 10 }}>گزارش بر اساس داده‌های ثبت‌شده سامانه تهیه شده است. حداکثر ۲۰۰۰ معامله و ۱۰۰ رویداد برای هر معامله در دسترس است.</footer>
    </main>
  );
}
