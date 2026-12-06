"use client";

import { useEffect, useState, type FormEvent } from "react";
import OrganizerReports from "@/components/organizer-reports";

type ManagementUser = {
  role: string;
  organizerApprovedAt?: string | null;
};
type PendingOrganizer = {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
};
type PendingChallenge = {
  id: string;
  title: string;
  description: string;
  symbol: string;
  allowedTimeframes: string[];
  startingBalance: string;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  creator: { email: string; displayName: string };
  datasetCounts: Record<string, number>;
};

async function send<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "درخواست انجام نشد.");
  return data as T;
}

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  background: "#0b1324",
  color: "#eef3ff",
  border: "1px solid #34435e",
  borderRadius: 9,
  padding: "10px 11px",
  marginTop: 5,
};
const actionStyle = {
  background: "#2764d8",
  color: "#fff",
  border: 0,
  borderRadius: 9,
  padding: "9px 13px",
  cursor: "pointer",
  fontWeight: 700,
};

const TIMEFRAMES = ["M1", "M5", "M15", "M30", "H1", "H4", "D1"];

export default function ManagementPanel({
  user,
  onNotice,
  onError,
  onUserUpdate,
}: {
  user: ManagementUser;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  onUserUpdate: (update: Partial<ManagementUser>) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [timeZone, setTimeZone] = useState("UTC");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [symbol, setSymbol] = useState("EURUSD");
  const [timeframes, setTimeframes] = useState<string[]>(["M1"]);
  const [startingBalance, setStartingBalance] = useState("10000");
  const [maxPositions, setMaxPositions] = useState("3");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [profitTarget, setProfitTarget] = useState("10");
  const [dailyLoss, setDailyLoss] = useState("5");
  const [totalLoss, setTotalLoss] = useState("10");
  const [floatingLoss, setFloatingLoss] = useState("3");
  const [hideSymbol, setHideSymbol] = useState(false);
  const [hideTimeframe, setHideTimeframe] = useState(false);
  const [hidePriceScale, setHidePriceScale] = useState(false);

  const [organizers, setOrganizers] = useState<PendingOrganizer[]>([]);
  const [pendingChallenges, setPendingChallenges] = useState<PendingChallenge[]>([]);
  const [replayFiles, setReplayFiles] = useState<Record<string, File | null>>({});

  const canCreate = user.role === "ADMIN" || (user.role === "ORGANIZER" && Boolean(user.organizerApprovedAt));

  async function loadAdminQueues() {
    if (user.role !== "ADMIN") return;
    const [organizerData, challengeData] = await Promise.all([
      send<{ users: PendingOrganizer[] }>("/api/admin/organizers/pending"),
      send<{ challenges: PendingChallenge[] }>("/api/admin/challenges/pending"),
    ]);
    setOrganizers(organizerData.users);
    setPendingChallenges(challengeData.challenges);
  }

  useEffect(() => {
    if (user.role !== "ADMIN") return;
    let active = true;
    Promise.all([
      send<{ users: PendingOrganizer[] }>("/api/admin/organizers/pending"),
      send<{ challenges: PendingChallenge[] }>("/api/admin/challenges/pending"),
    ]).then(([organizerData, challengeData]) => {
      if (!active) return;
      setOrganizers(organizerData.users);
      setPendingChallenges(challengeData.challenges);
    }).catch((err: Error) => {
      if (active) onError(err.message);
    });
    return () => { active = false; };
  }, [user.role]);

  async function requestOrganizer() {
    setBusy(true);
    try {
      const data = await send<{ message: string }>("/api/organizer/request", {
        method: "POST",
        body: "{}",
      });
      onUserUpdate({ role: "ORGANIZER", organizerApprovedAt: null });
      onNotice(data.message);
    } catch (err) {
      onError(err instanceof Error ? err.message : "ثبت درخواست برگزارکنندگی انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  function toggleTimeframe(value: string) {
    setTimeframes((current) => current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value]);
  }

  async function createChallenge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        riskTimeZone: timeZone,
        title,
        description,
        symbol,
        allowedTimeframes: timeframes,
        startingBalance: Number(startingBalance),
        maxOpenPositions: maxPositions.trim() ? Number(maxPositions) : null,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        profitTargetPct: Number(profitTarget),
        dailyLossLimitPct: Number(dailyLoss),
        totalLossLimitPct: Number(totalLoss),
        floatingRiskLimitPct: floatingLoss.trim() ? Number(floatingLoss) : null,
        hideSymbol,
        hideTimeframe,
        hidePriceScale,
      };
      await send("/api/challenges", { method: "POST", body: JSON.stringify(payload) });
      onNotice("آزمون ایجاد شد و برای بررسی مدیر ارسال گردید. برای انتشار، ابتدا از بخش «دیتاست تاریخی» در صف بررسی مدیر، فایل CSV هر تایم‌فریم را بارگذاری کنید.");
      setTitle("");
      setDescription("");
      if (user.role === "ADMIN") await loadAdminQueues();
    } catch (err) {
      onError(err instanceof Error ? err.message : "ایجاد آزمون انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function approveOrganizer(id: string) {
    setBusy(true);
    try {
      await send("/api/admin/users/" + id + "/approve-organizer", { method: "POST", body: "{}" });
      await loadAdminQueues();
      onNotice("درخواست برگزارکنندگی تأیید شد.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "تأیید برگزارکننده انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadReplayDataset(challengeId: string, timeframe: string) {
    const key = challengeId + ":" + timeframe;
    const file = replayFiles[key];
    if (!file) {
      onError("ابتدا فایل CSV مربوط به این تایم‌فریم را انتخاب کنید.");
      return;
    }
    const challenge = pendingChallenges.find((item) => item.id === challengeId);
    const existingRows = challenge?.datasetCounts?.[timeframe] ?? 0;
    if (existingRows > 0 && !window.confirm(
      "دیتاست " + timeframe + " اکنون " + existingRows.toLocaleString("fa-IR") +
      " کندل دارد. با ادامه، فقط دیتاست همین تایم‌فریم جایگزین می‌شود. ادامه می‌دهید؟",
    )) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("challengeId", challengeId);
      form.set("timeframe", timeframe);
      form.set("file", file);
      const response = await fetch("/api/admin/challenges/replay-import", {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(typeof data.error === "string" ? data.error : "بارگذاری CSV انجام نشد.");
      }
      setReplayFiles((current) => ({ ...current, [key]: null }));
      await loadAdminQueues();
      onNotice(
        "دیتاست " + timeframe + " با موفقیت ثبت شد (" +
        data.rowCount.toLocaleString("fa-IR") + " کندل).",
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "بارگذاری CSV انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function reviewChallenge(id: string, decision: "approve" | "reject") {
    setBusy(true);
    try {
      await send("/api/admin/challenges/" + id + "/review", {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      await loadAdminQueues();
      onNotice(decision === "approve" ? "آزمون منتشر شد." : "آزمون رد شد.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "بررسی آزمون انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  if (user.role === "USER") {
    return (
      <section style={{ background: "#121b30", border: "1px solid #25324b", borderRadius: 16, padding: 18 }}>
        <h2 style={{ marginTop: 0 }}>پنل برگزارکننده</h2>
        <p style={{ color: "#9aabc5", lineHeight: 1.9, fontSize: 13 }}>برای ساخت و مدیریت آزمون‌های آموزشی، می‌توانید درخواست دسترسی برگزارکننده ارسال کنید.</p>
        <button onClick={requestOrganizer} disabled={busy} style={actionStyle}>درخواست دسترسی برگزارکننده</button>
      </section>
    );
  }

  if (user.role === "ORGANIZER" && !user.organizerApprovedAt) {
    return (
      <section style={{ background: "#121b30", border: "1px solid #72512a", borderRadius: 16, padding: 18 }}>
        <h2 style={{ marginTop: 0 }}>درخواست برگزارکنندگی در انتظار بررسی است</h2>
        <p style={{ color: "#c9b58f", marginBottom: 0 }}>پس از تأیید مدیر، امکان ساخت آزمون برای شما فعال می‌شود.</p>
      </section>
    );
  }

  if (!canCreate) return null;

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <OrganizerReports />
      <section style={{ background: "#121b30", border: "1px solid #25324b", borderRadius: 16, padding: 18 }}>
        <h2 style={{ marginTop: 0 }}>ساخت آزمون جدید</h2>
        <p style={{ color: "#91a1bb", fontSize: 12, lineHeight: 1.8 }}>آزمون پس از ساخت در وضعیت «در انتظار بررسی» قرار می‌گیرد. مدیر فقط پس از ورود دادهٔ تاریخی پیوسته می‌تواند آن را منتشر کند.</p>
        <form onSubmit={createChallenge} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(210px,1fr))", gap: 12 }}>
          <label>عنوان آزمون
            <input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={4} maxLength={100} style={inputStyle} />
          </label>
          <label>نماد داخلی داده
            <input value={symbol} onChange={(e) => setSymbol(e.target.value)} required minLength={3} maxLength={20} style={inputStyle} />
          </label>
          <label>موجودی آغازین
            <input type="number" value={startingBalance} onChange={(e) => setStartingBalance(e.target.value)} min="0.01" max="100000000" step="0.01" required style={inputStyle} />
          </label>
          <label>حداکثر موقعیت باز (خالی = بدون سقف)
            <input type="number" value={maxPositions} onChange={(e) => setMaxPositions(e.target.value)} min="1" step="1" style={inputStyle} />
          </label>
          <label>هدف سود درصدی
            <input type="number" value={profitTarget} onChange={(e) => setProfitTarget(e.target.value)} min="0.001" max="1000" step="0.001" required style={inputStyle} />
          </label>
          <label>حد زیان روزانه درصدی
            <input type="number" value={dailyLoss} onChange={(e) => setDailyLoss(e.target.value)} min="0.001" max="100" step="0.001" required style={inputStyle} />
          </label>
          <label>حد زیان کل درصدی
            <input type="number" value={totalLoss} onChange={(e) => setTotalLoss(e.target.value)} min="0.001" max="100" step="0.001" required style={inputStyle} />
          </label>
          <label>حد زیان شناور درصدی (خالی = غیرفعال)
            <input type="number" value={floatingLoss} onChange={(e) => setFloatingLoss(e.target.value)} min="0.001" max="100" step="0.001" style={inputStyle} />
          </label>
          <label>منطقه زمانی ریسک (IANA)
            <input value={timeZone} onChange={(e) => setTimeZone(e.target.value)} required placeholder="UTC یا Europe/Istanbul" style={inputStyle} />
          </label>
          <label>شروع آزمون
            <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required style={inputStyle} />
          </label>
          <label>پایان آزمون
            <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required style={inputStyle} />
          </label>
          <label style={{ gridColumn: "1 / -1" }}>توضیحات
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} style={inputStyle} />
          </label>
          <div style={{ gridColumn: "1 / -1" }}>
            <strong style={{ fontSize: 13 }}>تایم‌فریم‌های مجاز</strong>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 9 }}>
              {TIMEFRAMES.map((value) => (
                <label key={value} style={{ display: "flex", alignItems: "center", gap: 5, color: "#c3d0e5" }}>
                  <input type="checkbox" checked={timeframes.includes(value)} onChange={() => toggleTimeframe(value)} />
                  {value}
                </label>
              ))}
            </div>
          </div>
          <div style={{ gridColumn: "1 / -1", display: "flex", flexWrap: "wrap", gap: 16 }}>
            <label><input type="checkbox" checked={hideSymbol} onChange={(e) => setHideSymbol(e.target.checked)} /> مخفی‌کردن نام نماد</label>
            <label><input type="checkbox" checked={hideTimeframe} onChange={(e) => setHideTimeframe(e.target.checked)} /> مخفی‌کردن تایم‌فریم</label>
            <label><input type="checkbox" checked={hidePriceScale} onChange={(e) => setHidePriceScale(e.target.checked)} /> نمایش قیمت به‌صورت شاخص نسبی (مبنای کندل اول = ۱۰۰)</label>
          </div>
          <button type="submit" disabled={busy || timeframes.length === 0} style={{ ...actionStyle, gridColumn: "1 / -1" }}>ایجاد و ارسال برای بررسی</button>
        </form>
      </section>

      {user.role === "ADMIN" && (
        <section style={{ background: "#121b30", border: "1px solid #25324b", borderRadius: 16, padding: 18 }}>
          <h2 style={{ marginTop: 0 }}>درخواست‌های برگزارکنندگی</h2>
          {organizers.length === 0 ? <p style={{ color: "#91a1bb" }}>درخواستی در صف نیست.</p> : (
            <div style={{ display: "grid", gap: 10 }}>
              {organizers.map((item) => (
                <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", background: "#0b1324", borderRadius: 10, padding: 12 }}>
                  <div><strong>{item.displayName}</strong><div style={{ color: "#91a1bb", fontSize: 12 }}>{item.email}</div></div>
                  <button disabled={busy} onClick={() => approveOrganizer(item.id)} style={actionStyle}>تأیید برگزارکننده</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {user.role === "ADMIN" && (
        <section style={{ background: "#121b30", border: "1px solid #25324b", borderRadius: 16, padding: 18 }}>
          <h2 style={{ marginTop: 0 }}>آزمون‌های در انتظار بررسی</h2>
          {pendingChallenges.length === 0 ? <p style={{ color: "#91a1bb" }}>آزمونی در صف بررسی نیست.</p> : (
            <div style={{ display: "grid", gap: 12 }}>
              {pendingChallenges.map((item) => (
                <article key={item.id} style={{ background: "#0b1324", borderRadius: 10, padding: 14 }}>
                  <strong>{item.title}</strong>
                  <div style={{ color: "#91a1bb", fontSize: 12, lineHeight: 1.9, marginTop: 5 }}>
                    <div>برگزارکننده: {item.creator.displayName} ({item.creator.email})</div>
                    <div>نماد: {item.symbol} | تایم‌فریم‌ها: {item.allowedTimeframes.join("، ")}</div>
                    <div>موجودی آغازین: {item.startingBalance.toString()}</div>
                    <div>بازه: {new Date(item.startsAt).toLocaleString("fa-IR")} تا {new Date(item.endsAt).toLocaleString("fa-IR")}</div>
                  </div>
                  <div style={{ marginTop: 14, padding: 12, border: "1px solid #34435e", borderRadius: 10 }}>
                    <strong style={{ fontSize: 13 }}>دیتاست تاریخی آزمون</strong>
                    <p style={{ color: "#91a1bb", fontSize: 12, lineHeight: 1.8, margin: "5px 0 10px" }}>
                      برای هر تایم‌فریم یک فایل CSV جداگانه انتخاب کنید. فایل باید هدر استاندارد time,open,high,low,close,volume داشته باشد؛ حداکثر حجم ۲۰ مگابایت است.
                    </p>
                    <div style={{ display: "grid", gap: 10 }}>
                      {item.allowedTimeframes.map((timeframe) => {
                        const fileKey = item.id + ":" + timeframe;
                        const count = item.datasetCounts?.[timeframe] ?? 0;
                        return (
                          <div key={timeframe} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: 10, alignItems: "end" }}>
                            <label style={{ color: "#c3d0e5", fontSize: 12 }}>
                              {timeframe} — {count.toLocaleString("fa-IR")} کندل ثبت‌شده
                              <input
                                type="file"
                                accept=".csv,text/csv"
                                disabled={busy}
                                onChange={(event) => setReplayFiles((current) => ({
                                  ...current,
                                  [fileKey]: event.target.files?.[0] ?? null,
                                }))}
                                style={{ ...inputStyle, fontSize: 12 }}
                              />
                              {replayFiles[fileKey] && (
                                <span style={{ display: "block", color: "#91a1bb", marginTop: 4 }}>
                                  {replayFiles[fileKey]?.name}
                                </span>
                              )}
                            </label>
                            <button
                              type="button"
                              disabled={busy || !replayFiles[fileKey]}
                              onClick={() => uploadReplayDataset(item.id, timeframe)}
                              style={actionStyle}
                            >
                              بارگذاری {timeframe}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <button disabled={busy} onClick={() => reviewChallenge(item.id, "approve")} style={actionStyle}>تأیید و انتشار</button>
                    <button disabled={busy} onClick={() => reviewChallenge(item.id, "reject")} style={{ ...actionStyle, background: "#8b3947" }}>رد آزمون</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
