"use client";

import { useEffect, useState } from "react";

type ChallengeSummary = {
  id: string;
  title: string;
  status: string;
  startsAt: string;
  endsAt: string;
  participants: number;
};
type ReportParticipant = {
  rank: number;
  displayName: string;
  email: string;
  participantStatus: string;
  accountStatus: string;
  returnPct: string;
  netRealizedPnl: string;
  maxDrawdown: string;
  maxDrawdownPct: string;
  closedTrades: number;
  winRatePct: string;
  violationCount: number;
  violationSummary: string;
  violations: Array<{ rule: string; at: string }>;
  equityCurve: Array<{ at: string; equity: string; drawdown: string }>;
};
type Report = {
  challenge: { id: string; title: string; status: string };
  participants: ReportParticipant[];
  totals: { participants: number; passed: number; failed: number; disqualified: number; withViolations: number };
};

const panel = { background: "#121b30", border: "1px solid #25324b", borderRadius: 16, padding: 18 };
const button = { display: "inline-block", background: "#2764d8", color: "#fff", border: 0, borderRadius: 9, padding: "9px 13px", cursor: "pointer", fontWeight: 700, textDecoration: "none", fontSize: 12 };

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "دریافت گزارش انجام نشد.");
  return data as T;
}

export default function OrganizerReports() {
  const [challenges, setChallenges] = useState<ChallengeSummary[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [violationFilter, setViolationFilter] = useState<"ALL" | "WITH_VIOLATIONS">("ALL");
  const [equityParticipant, setEquityParticipant] = useState("");

  useEffect(() => {
    let active = true;
    getJson<{ challenges: ChallengeSummary[] }>("/api/organizer/challenges")
      .then((data) => { if (active) setChallenges(data.challenges); })
      .catch((err: Error) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);

  async function openReport(id: string) {
    setReport(null);
    setBusy(true);
    setError("");
    try {
      const data = await getJson<Report>("/api/organizer/challenges/" + id + "/report");
      setReport(data);
      setViolationFilter("ALL");
      setEquityParticipant(data.participants[0]?.email ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "دریافت گزارش انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={panel}>
      <h2 style={{ marginTop: 0 }}>گزارش و عملکرد شرکت‌کنندگان</h2>
      <p style={{ color: "#91a1bb", fontSize: 12, lineHeight: 1.8 }}>
        گزارش فقط برای آزمون‌های متعلق به برگزارکنندهٔ واردشده یا مدیر قابل مشاهده است. افت سرمایه بر اساس معاملات بسته‌شده محاسبه می‌شود.
      </p>
      {challenges.length === 0 ? <p style={{ color: "#91a1bb", fontSize: 13 }}>آزمونی برای گزارش وجود ندارد.</p> : (
        <div style={{ display: "grid", gap: 8 }}>
          {challenges.map((item) => (
            <div key={item.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", background: "#0b1324", borderRadius: 10, padding: 12 }}>
              <div>
                <strong>{item.title}</strong>
                <div style={{ color: "#91a1bb", fontSize: 11, marginTop: 4 }}>
                  {item.status} · {item.participants.toLocaleString("fa-IR")} شرکت‌کننده · {new Date(item.startsAt).toLocaleDateString("fa-IR")}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" disabled={busy} onClick={() => openReport(item.id)} style={button}>مشاهده گزارش</button>
                <a href={"/api/organizer/challenges/" + item.id + "/report?format=csv"} style={button}>خروجی CSV</a>
                <a href={"/api/organizer/challenges/" + item.id + "/report?format=xls"} style={{ ...button, background: "#28734a" }}>گزارش Excel چندبرگه‌ای</a>
                <a href={"/api/organizer/challenges/" + item.id + "/report?format=violations"} style={{ ...button, background: "#72512a" }}>گزارش تخلفات CSV</a>
              </div>
            </div>
          ))}
        </div>
      )}
      {error && <p role="alert" style={{ color: "#ff9da8", fontSize: 12 }}>{error}</p>}
      {busy && <p style={{ color: "#91a1bb", fontSize: 12 }}>در حال تهیه گزارش…</p>}
      {report && (
        <div style={{ marginTop: 16 }}>
          <h3 style={{ marginBottom: 10 }}>{report.challenge.title}</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(115px,1fr))", gap: 8, marginBottom: 14 }}>
            {[
              ["شرکت‌کنندگان", report.totals.participants],
              ["قبول‌شده", report.totals.passed],
              ["مردود", report.totals.failed],
              ["دارای تخلف ثبت‌شده", report.totals.withViolations],
            ].map(([label, value]) => (
              <div key={String(label)} style={{ background: "#0b1324", borderRadius: 9, padding: 10 }}>
                <div style={{ color: "#91a1bb", fontSize: 11 }}>{label}</div>
                <strong style={{ fontSize: 19 }}>{Number(value).toLocaleString("fa-IR")}</strong>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "12px 0" }}>
            <label style={{ color: "#c3d0e5", fontSize: 12 }}>نمایش:
              <select value={violationFilter} onChange={(event) => setViolationFilter(event.target.value as "ALL" | "WITH_VIOLATIONS")} style={{ marginInlineStart: 8, background: "#0b1324", color: "#eef3ff", border: "1px solid #34435e", borderRadius: 8, padding: 8 }}>
                <option value="ALL">همه شرکت‌کنندگان</option>
                <option value="WITH_VIOLATIONS">فقط دارای تخلف</option>
              </select>
            </label>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 850 }}>
              <thead><tr style={{ color: "#91a1bb", textAlign: "right" }}>
                {["رتبه","شرکت‌کننده","وضعیت","بازده٪","سود/زیان بسته","افت سرمایه","افت سرمایه٪","تعداد معاملات","نرخ برد٪","تخلف ثبت‌شده"].map((label) => <th key={label} style={{ padding: 9, borderBottom: "1px solid #34435e" }}>{label}</th>)}
              </tr></thead>
              <tbody>
                {report.participants.filter((item) => violationFilter === "ALL" || item.violationCount > 0).map((item) => (
                  <tr key={item.email} style={{ borderBottom: "1px solid #25324b" }}>
                    <td style={{ padding: 9 }}>{item.rank.toLocaleString("fa-IR")}</td>
                    <td style={{ padding: 9 }}>{item.displayName}<div style={{ color: "#91a1bb", fontSize: 10 }}>{item.email}</div></td>
                    <td style={{ padding: 9 }}>{item.participantStatus}</td>
                    <td style={{ padding: 9 }}>{Number(item.returnPct).toLocaleString("fa-IR",{maximumFractionDigits:2})}</td>
                    <td style={{ padding: 9 }}>{Number(item.netRealizedPnl).toLocaleString("fa-IR",{maximumFractionDigits:2})}</td>
                    <td style={{ padding: 9 }}>{Number(item.maxDrawdown).toLocaleString("fa-IR",{maximumFractionDigits:2})}</td>
                    <td style={{ padding: 9 }}>{Number(item.maxDrawdownPct).toLocaleString("fa-IR",{maximumFractionDigits:2})}</td>
                    <td style={{ padding: 9 }}>{item.closedTrades.toLocaleString("fa-IR")}</td>
                    <td style={{ padding: 9 }}>{Number(item.winRatePct).toLocaleString("fa-IR")}</td>
                    <td style={{ padding: 9 }} title={item.violationSummary}>{item.violationCount.toLocaleString("fa-IR")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 16, background: "#0b1324", borderRadius: 10, padding: 12 }}>
            <strong>منحنی Equity شرکت‌کننده</strong>
            <select value={equityParticipant} onChange={(event) => setEquityParticipant(event.target.value)} style={{ marginInlineStart: 10, background: "#121b30", color: "#eef3ff", padding: 7, borderRadius: 7 }}>
              {report.participants.map((item) => <option key={item.email} value={item.email}>{item.displayName}</option>)}
            </select>
            {(() => {
              const points = report.participants.find((item) => item.email === equityParticipant)?.equityCurve ?? [];
              const values = points.map((point) => Number(point.equity));
              const min = values.length ? Math.min(...values) : 0;
              const max = values.length ? Math.max(...values) : 1;
              const range = max - min || 1;
              const line = values.map((value, index) => ((index / Math.max(1, values.length - 1)) * 600) + "," + (150 - ((value - min) / range) * 125)).join(" ");
              const drawdowns = points.map((point) => Number(point.drawdown));
              const drawdownMax = Math.max(1, ...drawdowns);
              const drawdownLine = drawdowns.map((value, index) => ((index / Math.max(1, drawdowns.length - 1)) * 600) + "," + (20 + (value / drawdownMax) * 125)).join(" ");
              return points.length ? <><svg viewBox="0 0 600 170" style={{ width: "100%", height: "auto" }} role="img" aria-label="منحنی Equity"><line x1="0" y1="150" x2="600" y2="150" stroke="#34435e" /><polyline points={line} fill="none" stroke="#55a6ff" strokeWidth="2.5" /></svg><div style={{ color: "#91a1bb", fontSize: 11, marginTop: 10 }}>Drawdown (افت از قله)</div><svg viewBox="0 0 600 170" style={{ width: "100%", height: "auto" }} role="img" aria-label="نمودار افت سرمایه"><line x1="0" y1="20" x2="600" y2="20" stroke="#34435e" /><polyline points={drawdownLine} fill="none" stroke="#e3a34b" strokeWidth="2.5" /></svg></> : <p style={{ color: "#91a1bb", fontSize: 12 }}>هنوز معامله بسته‌شده‌ای وجود ندارد.</p>;
            })()}
          </div>
          <div style={{ marginTop: 12, background: "#0b1324", borderRadius: 10, padding: 12 }}>
            <strong>جزئیات تخلفات</strong>
            {report.participants.filter((item) => violationFilter === "ALL" || item.violationCount > 0).flatMap((item) => item.violations.map((violation, index) => <div key={item.email + index} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: 7, borderBottom: "1px solid #25324b", fontSize: 11 }}><span>{item.displayName} — {violation.rule}</span><span style={{ color: "#91a1bb" }}>{new Date(violation.at).toLocaleString("fa-IR")}</span></div>))}
          </div>
        </div>
      )}
    </section>
  );
}
