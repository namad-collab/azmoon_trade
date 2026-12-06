"use client";

import { useEffect, useState, type FormEvent } from "react";
import ManagementPanel from "@/components/management-panel";
import CandlestickChart from "@/components/candlestick-chart";

type User = { id: string; email: string; displayName: string; role: string; organizerApprovedAt?: string | null };
type Challenge = {
  id: string;
  title: string;
  description: string;
  startingBalance: string;
  maxOpenPositions: number | null;
  startsAt: string;
  endsAt: string;
  profitTargetPct: string;
  dailyLossLimitPct: string;
  totalLossLimitPct: string;
  allowedTimeframes: string[];
};
type Account = {
  id: string;
  challengeId?: string | null;
  challengeTitle?: string;
  status: string;
  balance: string;
  equity: string;
  initialBalance?: string;
  replayCursor: number;
  replayTimeframe?: string | null;
};
type Trade = {
  id: string;
  side: "LONG" | "SHORT";
  quantity: string;
  entryPrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
  exitPrice: string | null;
  status: "OPEN" | "CLOSED" | "CANCELLED";
  realizedPnl: string | null;
  unrealizedPnl: string | null;
  openedAt: string;
  closedAt: string | null;
  symbol?: string | null;
  timeframe?: string | null;
  openedCandleTime?: string | null;
};
type Candle = {
  time: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string | null;
};
type Risk = {
  status: string;
  breachedRules: string[];
  metrics: Record<string, string | boolean>;
};
type LeaderboardEntry = {
  rank: number;
  label: string;
  status: string;
  returnPct: string;
};

async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data.error === "string" ? data.error : "درخواست انجام نشد.");
  }
  return data as T;
}

const panelStyle = {
  background: "#121b30",
  border: "1px solid #25324b",
  borderRadius: 16,
  padding: 20,
} as const;

const buttonStyle = {
  background: "#2764d8",
  color: "#fff",
  border: 0,
  borderRadius: 9,
  padding: "10px 15px",
  cursor: "pointer",
  fontWeight: 700,
} as const;

const inputStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  background: "#0b1324",
  color: "#eef3ff",
  border: "1px solid #34435e",
  borderRadius: 9,
  padding: "11px 12px",
  marginTop: 6,
};

export default function Home() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [selectedTimeframes, setSelectedTimeframes] = useState<Record<string, string>>({});
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState("");
  const [account, setAccount] = useState<Account | null>(null);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [risk, setRisk] = useState<Risk | null>(null);
  const [display, setDisplay] = useState<{ symbol: string | null; timeframe: string | null; priceScaleHidden?: boolean } | null>(null);
  const [side, setSide] = useState<"LONG" | "SHORT">("LONG");
  const [quantity, setQuantity] = useState("1");
  const [riskPercent, setRiskPercent] = useState("1");
  const [useRiskSizing, setUseRiskSizing] = useState(true);
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [protectionDrafts, setProtectionDrafts] = useState<Record<string, { stopLoss: string; takeProfit: string }>>({});
  const [closeConfirmTradeId, setCloseConfirmTradeId] = useState<string | null>(null);
  const [tradeHistoryFilter, setTradeHistoryFilter] = useState<"ALL" | "OPEN" | "CLOSED">("ALL");
  const [isPlaying, setIsPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1000);
  const [leaderboardId, setLeaderboardId] = useState("");
  const [leaderboardTitle, setLeaderboardTitle] = useState("");
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);

  async function refreshDashboard() {
    const [challengeData, accountData] = await Promise.all([
      api<{ challenges: Challenge[] }>("/api/challenges"),
      api<{ accounts: Account[] }>("/api/accounts"),
    ]);
    setChallenges(challengeData.challenges);
    setAccounts(accountData.accounts);
    if (!accountId && accountData.accounts.length > 0) {
      setAccountId(accountData.accounts[0].id);
    }
  }

  async function refreshTrades(id = accountId) {
    if (!id) return;
    const data = await api<{ account: Account; trades: Trade[] }>(`/api/accounts/${id}/trades`);
    setAccount(data.account);
    setTrades(data.trades);
  }

  async function loadLeaderboard(challengeId: string, title: string) {
    if (leaderboardId === challengeId) {
      setLeaderboardId("");
      setLeaderboardTitle("");
      setLeaderboardEntries([]);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await api<{ challenge: { id: string; title: string; status: string }; entries: LeaderboardEntry[] }>(
        `/api/challenges/${challengeId}/leaderboard`,
      );
      setLeaderboardId(challengeId);
      setLeaderboardTitle(data.challenge.title || title);
      setLeaderboardEntries(data.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "دریافت جدول رتبه‌بندی انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    api<{ user: User }>("/api/auth/me")
      .then((data) => {
        if (active) setUser(data.user);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setReady(true);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.all([
      api<{ challenges: Challenge[] }>("/api/challenges"),
      api<{ accounts: Account[] }>("/api/accounts"),
    ]).then(([challengeData, accountData]) => {
      if (!active) return;
      setChallenges(challengeData.challenges);
      setAccounts(accountData.accounts);
      if (!accountId && accountData.accounts.length > 0) setAccountId(accountData.accounts[0].id);
    }).catch((err: Error) => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    setIsPlaying(false);
    if (!accountId) {
      setAccount(null);
      setCloseConfirmTradeId(null);
      setTrades([]);
      setCandles([]);
      setRisk(null);
      setDisplay(null);
      return;
    }
    let active = true;
    setCandles([]);
    setRisk(null);
    setDisplay(null);
    Promise.all([
      api<{ account: Account; trades: Trade[] }>(`/api/accounts/${accountId}/trades`),
      api<{ candles: Candle[]; display: { symbol: string | null; timeframe: string | null; priceScaleHidden?: boolean } }>(`/api/accounts/${accountId}/replay/history`),
    ]).then(([tradeData, historyData]) => {
      if (!active) return;
      setAccount(tradeData.account);
      setTrades(tradeData.trades);
      setCandles(historyData.candles);
      setDisplay(historyData.display);
    }).catch((err: Error) => {
      if (active) setError(err.message);
    });
    return () => { active = false; };
  }, [accountId]);

  useEffect(() => {
    if (!isPlaying || !accountId || account?.status !== "ACTIVE" || busy) return;
    const timer = window.setTimeout(() => { void advanceReplay(); }, replaySpeed);
    return () => window.clearTimeout(timer);
  }, [isPlaying, accountId, account?.status, busy, candles.length, replaySpeed]);

  useEffect(() => {
    function handleReplayKeys(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable ||
        target.closest("input, textarea, select, button, [role='button']")
      )) return;
      if (event.code === "Space" && account?.status === "ACTIVE") {
        event.preventDefault();
        setIsPlaying((current) => !current);
      } else if (event.code === "ArrowRight" && account?.status === "ACTIVE" && !isPlaying && !busy) {
        event.preventDefault();
        void advanceReplay();
      }
    }
    window.addEventListener("keydown", handleReplayKeys);
    return () => window.removeEventListener("keydown", handleReplayKeys);
  }, [account?.status, isPlaying, busy, accountId]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload = authMode === "login"
        ? { email, password }
        : { email, password, displayName };
      const data = await api<{ user: User }>(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setUser(data.user);
      setPassword("");
      setNotice("ورود به حساب با موفقیت انجام شد.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطا در احراز هویت.");
    } finally {
      setBusy(false);
    }
  }

  async function joinChallenge(challengeId: string, timeframe: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await api<{ account: Account }>("/api/challenges/" + challengeId + "/join", {
        method: "POST",
        body: JSON.stringify({ timeframe }),
      });
      setAccountId(data.account.id);
      setAccount(data.account);
      setCandles([]);
      setTrades([]);
      setRisk(null);
      setNotice("حساب آزمون ساخته شد. برای شروع، کندل اول را دریافت کنید.");
      const refreshed = await api<{ accounts: Account[] }>("/api/accounts");
      setAccounts(refreshed.accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ثبت‌نام در آزمون انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function advanceReplay() {
    const requestedAccountId = accountId;
    if (!requestedAccountId) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<{
        candle: Candle;
        account: Account;
        risk: Risk;
        display: { symbol: string | null; timeframe: string | null; priceScaleHidden?: boolean };
        triggeredOrders: Array<{ tradeId: string; reason: "STOP_LOSS" | "TAKE_PROFIT"; exitPrice: string; realizedPnl: string }>;
      }>(`/api/accounts/${requestedAccountId}/replay/step`, { method: "POST", body: "{}" });
      if (accountId !== requestedAccountId) return;
      const tradeData = await api<{ account: Account; trades: Trade[] }>(`/api/accounts/${requestedAccountId}/trades`);
      if (accountId !== requestedAccountId) return;
      setCandles((current) => [...current, data.candle].slice(-1000));
      setAccount(tradeData.account);
      setTrades(tradeData.trades);
      setRisk(data.risk);
      setDisplay(data.display);
      if (data.triggeredOrders.length > 0) {
        setNotice(data.triggeredOrders.map((item) => (item.reason === "STOP_LOSS" ? "حد ضرر" : "حد سود") + " فعال شد؛ خروج " + item.exitPrice + "، نتیجه " + item.realizedPnl).join(" | "));
      }
    } catch (err) {
      if (accountId === requestedAccountId) {
        setIsPlaying(false);
        setError(err instanceof Error ? err.message : "دریافت کندل انجام نشد.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function openTrade(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!accountId) return;
    setBusy(true);
    setError("");
    try {
      const entry = Number(candles[candles.length - 1]?.close);
      let resolvedStop = stopLoss.trim();
      let resolvedTarget = takeProfit.trim();
      if (!resolvedStop && candles.length) {
        const last = candles[candles.length - 1];
        const candidate = Number(side === "LONG" ? last.low : last.high);
        const distance = Math.abs(entry - candidate);
        const fallbackDistance = Math.abs(Number(last.high) - Number(last.low));
        resolvedStop = (distance > 0 ? candidate : entry + (side === "LONG" ? -1 : 1) * fallbackDistance).toFixed(5);
      }
      if (!resolvedTarget && resolvedStop && Number.isFinite(entry)) {
        const distance = Math.abs(entry - Number(resolvedStop));
        if (distance > 0) resolvedTarget = (entry + (side === "LONG" ? 2 : -2) * distance).toFixed(5);
      }
      if (!resolvedStop || !resolvedTarget) throw new Error("برای ایجاد ابزار ریسک به ریوارد، حد ضرر و حد سود معتبر لازم است.");
      setStopLoss(resolvedStop);
      setTakeProfit(resolvedTarget);
      const volumeForRequest = useRiskSizing ? (Number(account?.equity ?? 0) * Number(riskPercent) / 100 / Math.abs(entry - Number(resolvedStop))).toFixed(6) : quantity;
      await api(`/api/accounts/${accountId}/trades/open`, {
        method: "POST",
        body: JSON.stringify({ side, quantity: volumeForRequest, riskPercent: useRiskSizing ? riskPercent : null, stopLoss: resolvedStop, takeProfit: resolvedTarget }),
      });
      await refreshTrades();
      setStopLoss("");
      setTakeProfit("");
      setNotice("موقعیت شبیه‌سازی‌شده در قیمت بسته‌شدن آخرین کندل قابل مشاهده ثبت شد.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ثبت موقعیت انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function changeReplayTimeframe(timeframe: string) {
    if (!accountId || !timeframe || timeframe === (account?.replayTimeframe ?? display?.timeframe)) return;
    setBusy(true);
    setIsPlaying(false);
    setError("");
    try {
      await api(`/api/accounts/${accountId}/replay/timeframe`, { method: "PATCH", body: JSON.stringify({ timeframe }) });
      const [tradeData, historyData] = await Promise.all([
        api<{ account: Account; trades: Trade[] }>(`/api/accounts/${accountId}/trades`),
        api<{ candles: Candle[]; display: { symbol: string | null; timeframe: string | null; priceScaleHidden?: boolean } }>(`/api/accounts/${accountId}/replay/history`),
      ]);
      setAccount(tradeData.account);
      setTrades(tradeData.trades);
      setCandles(historyData.candles);
      setDisplay(historyData.display);
      setNotice("تایم‌فریم تغییر کرد؛ پیشرفت Replay تا نزدیک‌ترین زمان متناظر حفظ شد. ابزارهای ترسیمی هر تایم‌فریم جداگانه نگهداری می‌شوند.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "تغییر تایم‌فریم انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function closeTrade(tradeId: string) {
    if (!accountId) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/accounts/${accountId}/trades/${tradeId}/close`, {
        method: "POST",
        body: "{}",
      });
      await refreshTrades();
      setCloseConfirmTradeId(null);
      setNotice("موقعیت شبیه‌سازی‌شده در قیمت آخرین کندل آشکارشده بسته شد.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "بستن موقعیت انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function updateTradeProtection(tradeId: string, nextStopLoss: string | null, nextTakeProfit: string | null) {
    if (!accountId) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/accounts/${accountId}/trades/${tradeId}/protection`, {
        method: "PATCH",
        body: JSON.stringify({ stopLoss: nextStopLoss, takeProfit: nextTakeProfit }),
      });
      await refreshTrades();
      setProtectionDrafts((current) => { const next = { ...current }; delete next[tradeId]; return next; });
      setNotice("سطوح حفاظتی موقعیت از روی نمودار ذخیره شد.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ذخیره تغییرات موقعیت انجام نشد.");
      await refreshTrades();
    } finally {
      setBusy(false);
    }
  }

  async function saveTradeProtection(trade: Trade) {
    if (!accountId) return;
    const draft = protectionDrafts[trade.id] ?? { stopLoss: trade.stopLoss ?? "", takeProfit: trade.takeProfit ?? "" };
    setBusy(true);
    setError("");
    try {
      await api(`/api/accounts/${accountId}/trades/${trade.id}/protection`, {
        method: "PATCH",
        body: JSON.stringify({ stopLoss: draft.stopLoss.trim() || null, takeProfit: draft.takeProfit.trim() || null }),
      });
      await refreshTrades();
      setProtectionDrafts((current) => { const next = { ...current }; delete next[trade.id]; return next; });
      setNotice("حد ضرر و حد سود موقعیت به‌روزرسانی شد.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "به‌روزرسانی سطوح حفاظتی انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function finalizeAccount() {
    if (!accountId) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<{ account: Account; risk: Risk }>(`/api/accounts/${accountId}/finalize`, {
        method: "POST",
        body: "{}",
      });
      setAccount(data.account);
      setRisk(data.risk);
      await refreshTrades();
      setNotice("حساب آزمون نهایی شد.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "نهایی‌سازی حساب انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await api("/api/auth/logout", { method: "POST", body: "{}" });
      setUser(null);
      setAccounts([]);
      setChallenges([]);
      setAccountId("");
      setAccount(null);
      setCloseConfirmTradeId(null);
      setTrades([]);
      setCandles([]);
      setRisk(null);
      setLeaderboardId("");
      setLeaderboardTitle("");
      setLeaderboardEntries([]);
      setNotice("از حساب خارج شدید.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "خروج انجام نشد.");
    } finally {
      setBusy(false);
    }
  }

  const joinedChallengeIds = new Set(accounts.map((item) => item.challengeId).filter(Boolean));
  const entryPreview = candles.length ? Number(candles[candles.length - 1].close) : null;
  const quantityPreview = Number(quantity);
  const sizingEntry = candles.length ? Number(candles[candles.length - 1].close) : 0;
  const sizingStop = stopLoss.trim() ? Number(stopLoss) : candles.length ? Number(side === "LONG" ? candles[candles.length - 1].low : candles[candles.length - 1].high) : 0;
  const estimatedQuantity = useRiskSizing && account && Number(riskPercent) > 0 && Math.abs(sizingEntry - sizingStop) > 0
    ? (Number(account.equity) * Number(riskPercent) / 100 / Math.abs(sizingEntry - sizingStop)).toFixed(6)
    : quantity;
  const displayedQuantity = estimatedQuantity;
  const stopDistance = stopLoss.trim() && entryPreview !== null ? Math.abs(entryPreview - Number(stopLoss)) : null;
  const targetDistance = takeProfit.trim() && entryPreview !== null ? Math.abs(Number(takeProfit) - entryPreview) : null;
  const riskRewardPreview = stopDistance && targetDistance ? targetDistance / stopDistance : null;
  const cashRiskPreview = stopDistance !== null ? stopDistance * quantityPreview : null;

  const closedTrades = trades.filter((trade) => trade.status === "CLOSED" && trade.realizedPnl !== null);
  const sortedClosedTrades = [...closedTrades].sort((left, right) => new Date(left.closedAt ?? left.openedAt).getTime() - new Date(right.closedAt ?? right.openedAt).getTime());
  const pnlValues = sortedClosedTrades.map((trade) => Number(trade.realizedPnl ?? 0)).filter(Number.isFinite);
  const grossProfit = pnlValues.filter((value) => value > 0).reduce((sum, value) => sum + value, 0);
  const grossLoss = Math.abs(pnlValues.filter((value) => value < 0).reduce((sum, value) => sum + value, 0));
  const netRealizedPnl = pnlValues.reduce((sum, value) => sum + value, 0);
  const winningTrades = pnlValues.filter((value) => value > 0).length;
  const losingTrades = pnlValues.filter((value) => value < 0).length;
  const winRate = pnlValues.length ? winningTrades / pnlValues.length * 100 : 0;
  const averagePnl = pnlValues.length ? netRealizedPnl / pnlValues.length : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
  const startingBalance = Number(account?.initialBalance ?? account?.balance ?? 0);
  let runningEquity = startingBalance;
  let peakEquity = startingBalance;
  let maxDrawdown = 0;
  const equityPoints = [startingBalance, ...pnlValues.map((value) => {
    runningEquity += value;
    peakEquity = Math.max(peakEquity, runningEquity);
    maxDrawdown = Math.max(maxDrawdown, peakEquity - runningEquity);
    return runningEquity;
  })];
  const maxDrawdownPct = peakEquity > 0 ? maxDrawdown / peakEquity * 100 : 0;
  const equityMin = Math.min(...equityPoints);
  const equityMax = Math.max(...equityPoints);
  const equityRange = equityMax - equityMin || 1;
  const equityPath = equityPoints.map((value, index) => {
    const x = equityPoints.length <= 1 ? 0 : index / (equityPoints.length - 1) * 100;
    const y = 54 - (value - equityMin) / equityRange * 48;
    return (index === 0 ? "M" : "L") + x.toFixed(2) + "," + y.toFixed(2);
  }).join(" ");

  return (
    <main style={{ maxWidth: 1180, margin: "0 auto", padding: "30px 18px 70px" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, marginBottom: 28 }}>
        <div>
          <div style={{ color: "#62d6b0", fontWeight: 800, letterSpacing: 2, fontSize: 12 }}>AZMOON TRADE</div>
          <h1 style={{ margin: "8px 0 0", fontSize: 28 }}>سامانه آزمون و شبیه‌سازی معاملات</h1>
        </div>
        {user && (
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ color: "#b7c5dd", fontSize: 14 }}>{user.displayName}</span>
            <button onClick={logout} disabled={busy} style={{ ...buttonStyle, background: "#293750" }}>خروج</button>
          </div>
        )}
      </header>

      {error && <div role="alert" style={{ ...panelStyle, borderColor: "#8c3d4b", color: "#ffb9c1", marginBottom: 16 }}>{error}</div>}
      {notice && <div role="status" style={{ ...panelStyle, borderColor: "#276b59", color: "#8de3c5", marginBottom: 16 }}>{notice}</div>}

      {!ready ? (
        <section style={panelStyle}>در حال بررسی نشست کاربری...</section>
      ) : !user ? (
        <section style={{ ...panelStyle, maxWidth: 460, margin: "50px auto" }}>
          <h2 style={{ marginTop: 0 }}>{authMode === "login" ? "ورود به حساب" : "ساخت حساب کاربری"}</h2>
          <form onSubmit={submitAuth} style={{ display: "grid", gap: 14 }}>
            {authMode === "register" && (
              <label>نام نمایشی
                <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required minLength={2} maxLength={60} style={inputStyle} />
              </label>
            )}
            <label>ایمیل
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} style={inputStyle} />
            </label>
            <label>رمز عبور
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={authMode === "register" ? 12 : 1} maxLength={128} style={inputStyle} />
            </label>
            <button type="submit" disabled={busy} style={buttonStyle}>{busy ? "در حال انجام..." : authMode === "login" ? "ورود" : "ثبت‌نام"}</button>
          </form>
          <button
            onClick={() => { setAuthMode(authMode === "login" ? "register" : "login"); setError(""); }}
            style={{ background: "transparent", border: 0, color: "#8fb5ff", cursor: "pointer", marginTop: 18 }}
          >
            {authMode === "login" ? "حساب ندارید؟ ثبت‌نام کنید" : "قبلاً حساب ساخته‌اید؟ وارد شوید"}
          </button>
          <p style={{ color: "#8191ac", fontSize: 12, lineHeight: 1.9, marginBottom: 0 }}>
            این سامانه برای تمرین و ارزیابی آموزشی است. معاملات واقعی و اتصال به کارگزاری در این نسخه وجود ندارد.
          </p>
        </section>
      ) : (
        <div style={{ display: "grid", gap: 20 }}>
          <section style={panelStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <div>
                <h2 style={{ margin: "0 0 6px" }}>آزمون‌های منتشرشده</h2>
                <p style={{ color: "#91a1bb", margin: 0, fontSize: 13 }}>برای شرکت در آزمون، حساب شبیه‌سازی مستقل ایجاد کنید.</p>
              </div>
              <span style={{ color: "#91a1bb", fontSize: 12 }}>{challenges.length} آزمون</span>
            </div>
            {challenges.length === 0 ? (
              <p style={{ color: "#91a1bb" }}>در حال حاضر آزمون منتشرشده‌ای وجود ندارد.</p>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 12, marginTop: 16 }}>
                {challenges.map((challenge) => {
                  const joined = joinedChallengeIds.has(challenge.id);
                  const ended = new Date(challenge.endsAt).getTime() <= Date.now();
                  return (
                    <article key={challenge.id} style={{ background: "#0b1324", border: "1px solid #293953", borderRadius: 12, padding: 15 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <h3 style={{ margin: "0 0 8px" }}>{challenge.title}</h3>
                        {ended && <span style={{ color: "#e6c27b", background: "#3b3020", borderRadius: 6, padding: "3px 7px", fontSize: 11, whiteSpace: "nowrap" }}>پایان‌یافته</span>}
                      </div>
                      <p style={{ color: "#9aabc5", fontSize: 13, minHeight: 38, lineHeight: 1.8 }}>{challenge.description || "آزمون شبیه‌سازی معاملات"}</p>
                      <div style={{ color: "#c4d1e7", fontSize: 12, lineHeight: 2 }}>
                        <div>موجودی آغازین: {String(challenge.startingBalance)}</div>
                        <div>هدف سود: {String(challenge.profitTargetPct)}٪</div>
                        <div>حد زیان روزانه: {String(challenge.dailyLossLimitPct)}٪</div>
                        <div>پایان: {new Date(challenge.endsAt).toLocaleString("fa-IR")}</div>
                      </div>
                      <label style={{ display: "block", color: "#c4d1e7", fontSize: 12, marginTop: 10 }}>
                        تایم‌فریم داده
                        <select value={selectedTimeframes[challenge.id] ?? challenge.allowedTimeframes[0] ?? ""}
                          onChange={(event) => setSelectedTimeframes((current) => ({ ...current, [challenge.id]: event.target.value }))}
                          disabled={busy || joined || ended || challenge.allowedTimeframes.length === 0} style={inputStyle}>
                          {challenge.allowedTimeframes.map((timeframe) => <option key={timeframe} value={timeframe}>{timeframe}</option>)}
                        </select>
                      </label>
                      <button
                        disabled={busy || joined || ended || challenge.allowedTimeframes.length === 0}
                        onClick={() => joinChallenge(challenge.id, selectedTimeframes[challenge.id] ?? challenge.allowedTimeframes[0])}
                        style={{ ...buttonStyle, width: "100%", marginTop: 12, background: joined ? "#293750" : "#2764d8" }}
                      >
                        {joined ? "حساب این آزمون را دارید" : ended ? "مهلت آزمون به پایان رسیده" : "شرکت در آزمون"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => loadLeaderboard(challenge.id, challenge.title)}
                        style={{ ...buttonStyle, width: "100%", marginTop: 8, background: "#293750" }}
                      >
                        {leaderboardId === challenge.id ? "بستن جدول رتبه‌بندی" : "مشاهده جدول رتبه‌بندی"}
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
            {leaderboardId && (
              <div style={{ marginTop: 18, background: "#0b1324", border: "1px solid #293953", borderRadius: 12, padding: 15 }}>
                <h3 style={{ margin: "0 0 12px" }}>جدول رتبه‌بندی — {leaderboardTitle}</h3>
                {leaderboardEntries.length === 0 ? (
                  <p style={{ color: "#91a1bb", fontSize: 13 }}>هنوز نتیجه‌ای برای نمایش وجود ندارد.</p>
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 420 }}>
                      <thead>
                        <tr>
                          {["رتبه", "شرکت‌کننده", "وضعیت", "بازده نهایی/فعلی"].map((label) => (
                            <th key={label} style={{ textAlign: "right", padding: 9, color: "#91a1bb", borderBottom: "1px solid #293953" }}>{label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {leaderboardEntries.map((entry, index) => (
                          <tr key={index}>
                            <td style={{ padding: 9, borderBottom: "1px solid #1d2a40" }}>{entry.rank}</td>
                            <td style={{ padding: 9 }}>{entry.label}</td>
                            <td style={{ padding: 9 }}>{entry.status}</td>
                            <td style={{ padding: 9 }}>{entry.returnPct}٪</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p style={{ color: "#71839f", fontSize: 11, marginBottom: 0 }}>نام‌ها به‌صورت ناشناس نمایش داده می‌شوند؛ این جدول حداکثر ۱۰۰ نفر نخست را نشان می‌دهد.</p>
              </div>
            )}
          </section>

          <ManagementPanel
            user={user}
            onNotice={setNotice}
            onError={setError}
            onUserUpdate={(update) => setUser((current) => current ? { ...current, ...update } : current)}
          />

          <section style={panelStyle}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0 }}>حساب شبیه‌سازی</h2>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                style={{ ...inputStyle, width: "auto", minWidth: 220, marginTop: 0 }}
              >
                <option value="">انتخاب حساب</option>
                {accounts.map((item) => <option key={item.id} value={item.id}>{item.challengeTitle} — {item.status}</option>)}
              </select>
            </div>

            {!accountId ? (
              <p style={{ color: "#91a1bb" }}>برای شروع، از بخش آزمون‌ها در یک آزمون شرکت کنید.</p>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginTop: 16 }}>
                  <div style={{ background: "#0b1324", borderRadius: 10, padding: 13 }}>
                    <small style={{ color: "#91a1bb" }}>موجودی</small>
                    <div style={{ fontSize: 20, fontWeight: 800, marginTop: 5 }}>{account?.balance ?? "—"}</div>
                  </div>
                  <div style={{ background: "#0b1324", borderRadius: 10, padding: 13 }}>
                    <small style={{ color: "#91a1bb" }}>اکوییتی</small>
                    <div style={{ fontSize: 20, fontWeight: 800, marginTop: 5 }}>{account?.equity ?? "—"}</div>
                  </div>
                  <div style={{ background: "#0b1324", borderRadius: 10, padding: 13 }}>
                    <small style={{ color: "#91a1bb" }}>وضعیت</small>
                    <div style={{ fontSize: 20, fontWeight: 800, marginTop: 5 }}>{account?.status ?? "—"}</div>
                  </div>
                  <div style={{ background: "#0b1324", borderRadius: 10, padding: 13 }}>
                    <small style={{ color: "#91a1bb" }}>کندل‌های دریافت‌شده</small>
                    <div style={{ fontSize: 20, fontWeight: 800, marginTop: 5 }}>{account?.replayCursor ?? 0}</div>
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 16 }}>
                  <span style={{ color: "#91a1bb", fontSize: 12, background: "#0b1324", border: "1px solid #293b56", borderRadius: 8, padding: "8px 10px" }}>
                    {candles.length ? "زمان کندل جاری: " + new Date(candles[candles.length - 1].time).toLocaleString("fa-IR") : "Replay هنوز شروع نشده"}
                  </span>
                  <span style={{ color: isPlaying ? "#69d9b2" : "#91a1bb", fontSize: 12 }}>
                    {isPlaying ? "● در حال پخش" : "Ⅱ متوقف"}
                  </span>
                  <label style={{ color: "#a9b8d0", fontSize: 12 }}>سرعت
                    <select value={replaySpeed} onChange={(event) => setReplaySpeed(Number(event.target.value))} style={{ ...inputStyle, width: 110, marginTop: 0, marginRight: 6 }}>
                      <option value={250}>4x</option>
                      <option value={500}>2x</option>
                      <option value={1000}>1x</option>
                      <option value={2000}>0.5x</option>
                      <option value={4000}>0.25x</option>
                    </select>
                  </label>
                  <button onClick={finalizeAccount} disabled={busy || account?.status !== "ACTIVE"} style={{ ...buttonStyle, background: "#72512a" }}>نهایی‌سازی آزمون</button>
                  <span style={{ color: "#71839f", fontSize: 11 }}>میانبرها: Space پخش/توقف · → یک کندل جلو</span>
                  {display && <span style={{ color: "#91a1bb", alignSelf: "center", fontSize: 13 }}>{display.symbol ?? "نماد مخفی"} / {display.timeframe ?? "تایم‌فریم مخفی"}{display.priceScaleHidden ? " / شاخص نسبی قیمت (مبنا ۱۰۰)" : ""}</span>}
                </div>

                {risk && (
                  <div style={{ background: "#0b1324", borderRadius: 10, padding: 14, marginTop: 16 }}>
                    <strong>ارزیابی ریسک: {risk.status}</strong>
                    <div style={{ display: "flex", gap: 18, flexWrap: "wrap", color: "#b8c7df", fontSize: 13, marginTop: 8 }}>
                      {Object.entries(risk.metrics).map(([key, value]) => <span key={key}>{key}: {String(value)}</span>)}
                    </div>
                    {risk.breachedRules.length > 0 && <p style={{ color: "#ff9da8" }}>قوانین نقض‌شده: {risk.breachedRules.join("، ")}</p>}
                  </div>
                )}

                <div style={{ marginTop: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 8 }}>
                    <h3 style={{ margin: 0 }}>نمودار کندل</h3>
                  </div>
                  <CandlestickChart candles={candles} drawingScope={account?.id && account.challengeId ? `${account.id}:${account.challengeId}` : undefined} trades={trades.filter((trade) => trade.status === "OPEN").map((trade) => ({ ...trade, openedAt: trade.openedCandleTime ?? undefined }))} side={side} stopLoss={stopLoss} takeProfit={takeProfit} onSetStopLoss={setStopLoss} onSetTakeProfit={setTakeProfit} onUpdateTradeProtection={updateTradeProtection} priceScaleHidden={Boolean(display?.priceScaleHidden)} replayDisabled={busy || account?.status !== "ACTIVE" || !account?.replayCursor} isPlaying={isPlaying} onReplayStep={() => void advanceReplay()} onReplayToggle={() => setIsPlaying((value) => !value)} onOpenPosition={() => void openTrade()} positionControls={<><label style={{ color: "#b8c9df", fontSize: 10, display: "grid", gap: 3 }}>تایم‌فریم<select aria-label="تایم‌فریم نمودار" value={account?.replayTimeframe ?? display?.timeframe ?? ""} onChange={(event) => void changeReplayTimeframe(event.target.value)} disabled={busy || account?.status !== "ACTIVE"} style={{ background: "#0b1324", color: "#eef3ff", border: "1px solid #344863", borderRadius: 6, padding: "6px 7px", maxWidth: 90 }}>{(challenges.find((item) => item.id === account?.challengeId)?.allowedTimeframes ?? []).map((tf) => <option key={tf} value={tf}>{tf}</option>)}</select></label><button type="button" onClick={() => setUseRiskSizing((value) => !value)} style={{ background: useRiskSizing ? "#28518b" : "#34435e", color: "#fff", border: 0, borderRadius: 6, padding: "7px 9px", fontSize: 10 }}>{useRiskSizing ? "درصد اکوییتی" : "حجم دستی"}</button><label style={{ color: "#b8c9df", fontSize: 10, display: "grid", gap: 3 }}>جهت<select value={side} onChange={(event) => setSide(event.target.value as "LONG" | "SHORT")} style={{ background: "#0b1324", color: "#eef3ff", border: "1px solid #344863", borderRadius: 6, padding: "6px 7px", maxWidth: 105 }}><option value="LONG">خرید</option><option value="SHORT">فروش</option></select></label>{useRiskSizing && <label style={{ color: "#b8c9df", fontSize: 10, display: "grid", gap: 3 }}>ریسک اکوییتی %<input aria-label="درصد ریسک اکوییتی" value={riskPercent} onChange={(event) => setRiskPercent(event.target.value)} inputMode="decimal" style={{ background: "#0b1324", color: "#eef3ff", border: "1px solid #344863", borderRadius: 6, padding: "6px 7px", width: 82 }} /></label>}<label style={{ color: "#b8c9df", fontSize: 10, display: "grid", gap: 3 }}>حجم {useRiskSizing ? "(محاسبه)" : "(دستی)"}<input aria-label="حجم معامله" value={displayedQuantity} onChange={(event) => { setQuantity(event.target.value); setUseRiskSizing(false); }} inputMode="decimal" style={{ background: "#0b1324", color: "#eef3ff", border: "1px solid #344863", borderRadius: 6, padding: "6px 7px", width: 105 }} /></label></>} />
                  <details style={{ marginTop: 12, background: "#0b1324", border: "1px solid #293953", borderRadius: 10, padding: 12 }}>
                    <summary style={{ cursor: "pointer", color: "#c4d1e7", fontWeight: 700 }}>جدول کندل‌های اخیر ({candles.length.toLocaleString("fa-IR")})</summary>
                    {candles.length === 0 ? <p style={{ color: "#91a1bb" }}>برای مشاهدهٔ داده‌ها، کندل بعدی را دریافت کنید.</p> : (
                    <div style={{ overflowX: "auto", marginTop: 10 }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 520 }}>
                        <thead><tr>{["زمان","بازشدن","بیشینه","کمینه","بسته‌شدن"].map((label) => <th key={label} style={{ textAlign: "right", padding: 9, color: "#91a1bb", borderBottom: "1px solid #293953" }}>{label}</th>)}</tr></thead>
                        <tbody>
                          {candles.slice(-100).reverse().map((candle, index) => (
                            <tr key={candle.time + index}>
                              <td style={{ padding: 9, borderBottom: "1px solid #1d2a40" }}>{new Date(candle.time).toLocaleString("fa-IR")}</td>
                              <td style={{ padding: 9 }}>{candle.open}</td>
                              <td style={{ padding: 9 }}>{candle.high}</td>
                              <td style={{ padding: 9 }}>{candle.low}</td>
                              <td style={{ padding: 9 }}>{candle.close}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    )}
                  </details>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 18, marginTop: 22 }}>
                  <form id="open-trade-form" onSubmit={openTrade} style={{ background: "#0b1324", borderRadius: 12, padding: 15 }}>
                    <h3 style={{ marginTop: 0 }}>ثبت موقعیت شبیه‌سازی</h3>
                    <label>جهت موقعیت
                      <select value={side} onChange={(e) => setSide(e.target.value as "LONG" | "SHORT")} style={inputStyle}>
                        <option value="LONG">خرید (LONG)</option>
                        <option value="SHORT">فروش (SHORT)</option>
                      </select>
                    </label>
                    <div style={{ display: "flex", gap: 7, marginTop: 12 }}>
                      <button type="button" onClick={() => setUseRiskSizing(true)} style={{ ...buttonStyle, flex: 1, background: useRiskSizing ? "#28518b" : "#293750" }}>درصد اکوییتی</button>
                      <button type="button" onClick={() => setUseRiskSizing(false)} style={{ ...buttonStyle, flex: 1, background: !useRiskSizing ? "#28518b" : "#293750" }}>حجم دستی</button>
                    </div>
                    {useRiskSizing && <label style={{ display: "block", marginTop: 10 }}>ریسک از اکوییتی (%)
                      <input value={riskPercent} onChange={(e) => setRiskPercent(e.target.value)} required inputMode="decimal" min="0.01" max="100" style={inputStyle} />
                    </label>}
                    <label style={{ display: "block", marginTop: 12 }}>حجم {useRiskSizing ? "(محاسبه‌شده؛ برای ویرایش روی حجم دستی بزنید)" : "(قابل ویرایش)"}
                      <input value={displayedQuantity} onChange={(e) => { setQuantity(e.target.value); setUseRiskSizing(false); }} required inputMode="decimal" style={inputStyle} />
                    </label>
                    <label style={{ display: "block", marginTop: 12 }}>حد ضرر (اختیاری)
                      <input value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} inputMode="decimal" placeholder="قیمت SL" style={inputStyle} />
                    </label>
                    <label style={{ display: "block", marginTop: 12 }}>حد سود (اختیاری)
                      <input value={takeProfit} onChange={(e) => setTakeProfit(e.target.value)} inputMode="decimal" placeholder="قیمت TP" style={inputStyle} />
                    </label>
                    {entryPreview !== null && (
                      <div style={{ color: "#a9b8d0", background: "#121b30", borderRadius: 8, padding: 10, marginTop: 12, fontSize: 12, lineHeight: 1.9 }}>
                        <div>قیمت ورود مرجع: {entryPreview}</div>
                        {useRiskSizing ? <div>ریسک هدف از اکوییتی: {(Number(account?.equity ?? 0) * Number(riskPercent) / 100).toFixed(2)}</div> : cashRiskPreview !== null && <div>ریسک تقریبی بر اساس حجم: {cashRiskPreview.toFixed(2)}</div>}
                        <div>حجم محاسبه‌شده/انتخابی: {displayedQuantity}</div>
                        {riskRewardPreview !== null && Number.isFinite(riskRewardPreview) && <div>نسبت ریسک به بازده: 1 : {riskRewardPreview.toFixed(2)}</div>}
                      </div>
                    )}
                    <button type="submit" disabled={busy || account?.status !== "ACTIVE" || !account?.replayCursor} style={{ ...buttonStyle, width: "100%", marginTop: 14 }}>بازکردن موقعیت</button>
                    <p style={{ color: "#7f91ad", fontSize: 11, lineHeight: 1.8 }}>قیمت ورود دقیقاً برابر بسته‌شدن آخرین کندل قابل مشاهده است. SL و TP با محدودهٔ High/Low کندل‌های بعدی بررسی می‌شوند؛ اگر هر دو در یک کندل لمس شوند، حد ضرر اولویت دارد.</p>
                  </form>

                  <div style={{ background: "#0b1324", border: "1px solid #293953", borderRadius: 12, padding: 15, marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                      <h3 style={{ margin: 0 }}>گزارش عملکرد حساب</h3>
                      <span style={{ color: "#91a1bb", fontSize: 11 }}>بر اساس  معاملات بسته‌شدهٔ دریافت‌شده</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))", gap: 9, marginTop: 13 }}>
                      {[
                        ["سود/زیان خالص", netRealizedPnl.toFixed(2), netRealizedPnl >= 0 ? "#8de3c5" : "#ff9da8"],
                        ["Win Rate", winRate.toFixed(1) + "%", "#dce7ff"],
                        ["Profit Factor", Number.isFinite(profitFactor) ? profitFactor.toFixed(2) : "∞", "#dce7ff"],
                        ["معاملات بسته", String(pnlValues.length), "#dce7ff"],
                        ["سودده / زیان‌ده", winningTrades + " / " + losingTrades, "#dce7ff"],
                        ["میانگین هر معامله", averagePnl.toFixed(2), averagePnl >= 0 ? "#8de3c5" : "#ff9da8"],
                        ["Max Drawdown", maxDrawdown.toFixed(2), "#ffbdc5"],
                        ["افت سرمایه", maxDrawdownPct.toFixed(2) + "%", "#ffbdc5"],
                      ].map(([label, value, color]) => (
                        <div key={label} style={{ background: "#121d32", borderRadius: 9, padding: 10 }}>
                          <div style={{ color: "#91a1bb", fontSize: 11 }}>{label}</div>
                          <strong style={{ display: "block", color, fontSize: 17, marginTop: 5, direction: "ltr", textAlign: "right" }}>{value}</strong>
                        </div>
                      ))}
                    </div>
                    <div style={{ marginTop: 14 }}>
                      <div style={{ color: "#a9b8d0", fontSize: 12, marginBottom: 7 }}>منحنی رشد موجودی بر پایهٔ سود و زیان معاملات بسته‌شده</div>
                      {pnlValues.length === 0 ? <p style={{ color: "#91a1bb", fontSize: 12 }}>برای رسم منحنی، ابتدا باید معامله‌ای بسته شود.</p> : (
                        <svg viewBox="0 0 100 60" preserveAspectRatio="none" role="img" aria-label="منحنی رشد موجودی" style={{ display: "block", width: "100%", height: 120, background: "#121d32", borderRadius: 8 }}>
                          <path d={equityPath} fill="none" stroke="#62d6b0" strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
                        </svg>
                      )}
                    </div>
                    <p style={{ color: "#71839f", fontSize: 10, lineHeight: 1.7, marginBottom: 0 }}>محاسبات فقط از حداکثر ۱۰۰۰ معاملهٔ اخیر API انجام می‌شوند. کارمزد و لغزش قیمت در این شبیه‌ساز لحاظ نشده‌اند؛ بنابراین نتایج صرفاً آموزشی‌اند.</p>
                  </div>
                  <div style={{ background: "#0b1324", borderRadius: 12, padding: 15 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                      <h3 style={{ margin: 0 }}>تاریخچه معاملات</h3>
                      <span style={{ color: "#91a1bb", fontSize: 11 }}>آخرین {trades.length} معاملهٔ دریافت‌شده</span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 7, margin: "13px 0" }}>
                      {([
                        ["ALL", "همه", trades.length],
                        ["OPEN", "باز", trades.filter((item) => item.status === "OPEN").length],
                        ["CLOSED", "بسته‌شده", trades.filter((item) => item.status !== "OPEN").length],
                      ] as const).map(([value, label, count]) => (
                        <button key={value} type="button" onClick={() => setTradeHistoryFilter(value)} style={{ ...buttonStyle, padding: "7px 11px", background: tradeHistoryFilter === value ? "#2764d8" : "#293750", border: tradeHistoryFilter === value ? "1px solid #78a5ff" : "1px solid #34435e" }}>
                          {label} ({count})
                        </button>
                      ))}
                    </div>
                    {trades.length === 0 ? <p style={{ color: "#91a1bb", fontSize: 13 }}>هنوز معامله‌ای ثبت نشده است.</p> : (() => {
                      const visibleTrades = trades.filter((item) => tradeHistoryFilter === "ALL" || (tradeHistoryFilter === "OPEN" ? item.status === "OPEN" : item.status !== "OPEN"));
                      return visibleTrades.length === 0 ? <p style={{ color: "#91a1bb", fontSize: 13 }}>در این دسته معامله‌ای وجود ندارد.</p> : (
                        <div style={{ display: "grid", gap: 12 }}>
                          {visibleTrades.map((trade) => (
                            <div key={trade.id} style={{ border: "1px solid #293953", borderRadius: 10, padding: 12 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                                <strong>{trade.side === "LONG" ? "خرید (LONG)" : "فروش (SHORT)"} — {trade.quantity}</strong>
                                <span style={{ color: trade.status === "OPEN" ? "#e6c27b" : trade.status === "CLOSED" ? "#8de3c5" : "#91a1bb" }}>{trade.status === "OPEN" ? "باز" : trade.status === "CLOSED" ? "بسته‌شده" : "لغوشده"}</span>
                              </div>
                              <div style={{ color: "#91a1bb", fontSize: 11, marginTop: 5 }}>
                                {trade.symbol ?? "نماد مخفی"}{trade.timeframe ? " · " + trade.timeframe : ""}
                              </div>
                              <div style={{ color: "#a9b8d0", fontSize: 12, marginTop: 7 }}>ورود: {trade.entryPrice} · خروج: {trade.exitPrice ?? "—"}</div>
                              <div style={{ color: "#a9b8d0", fontSize: 12, marginTop: 4 }}>SL: {trade.stopLoss ?? "—"} · TP: {trade.takeProfit ?? "—"}</div>
                              <div style={{ color: "#a9b8d0", fontSize: 12, marginTop: 4 }}>زمان ورود: {new Date(trade.openedAt).toLocaleString("fa-IR")}</div>
                              {trade.closedAt && <div style={{ color: "#a9b8d0", fontSize: 12, marginTop: 4 }}>زمان خروج: {new Date(trade.closedAt).toLocaleString("fa-IR")}</div>}
                              <div style={{ color: "#a9b8d0", fontSize: 12, marginTop: 5 }}>
                                {trade.status === "OPEN" ? "سود/زیان شناور: " : "سود/زیان نهایی: "}
                                <strong style={{ color: Number(trade.status === "OPEN" ? trade.unrealizedPnl : trade.realizedPnl) >= 0 ? "#8de3c5" : "#ff9da8" }}>{trade.status === "OPEN" ? trade.unrealizedPnl ?? "—" : trade.realizedPnl ?? "—"}</strong>
                              </div>
                              {trade.status === "OPEN" && (
                                <div style={{ display: "grid", gap: 8, marginTop: 9 }}>
                                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                                    <label style={{ color: "#a9b8d0", fontSize: 11 }}>حد ضرر
                                      <input inputMode="decimal" value={(protectionDrafts[trade.id]?.stopLoss ?? trade.stopLoss ?? "")} onChange={(event) => setProtectionDrafts((current) => ({ ...current, [trade.id]: { stopLoss: event.target.value, takeProfit: current[trade.id]?.takeProfit ?? trade.takeProfit ?? "" } }))} style={{ ...inputStyle, padding: "8px 9px" }} />
                                    </label>
                                    <label style={{ color: "#a9b8d0", fontSize: 11 }}>حد سود
                                      <input inputMode="decimal" value={(protectionDrafts[trade.id]?.takeProfit ?? trade.takeProfit ?? "")} onChange={(event) => setProtectionDrafts((current) => ({ ...current, [trade.id]: { stopLoss: current[trade.id]?.stopLoss ?? trade.stopLoss ?? "", takeProfit: event.target.value } }))} style={{ ...inputStyle, padding: "8px 9px" }} />
                                    </label>
                                  </div>
                                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                    <button type="button" onClick={() => saveTradeProtection(trade)} disabled={busy || account?.status !== "ACTIVE"} style={{ ...buttonStyle, background: "#28518b", padding: "7px 11px" }}>ذخیره SL/TP</button>
                                    {closeConfirmTradeId === trade.id ? (
                                      <>
                                        <span style={{ color: "#ffb4bd", fontSize: 11, alignSelf: "center" }}>خروج در قیمت بسته‌شدن آخرین کندل آشکارشده ثبت می‌شود. تأیید می‌کنید؟</span>
                                        <button type="button" onClick={() => closeTrade(trade.id)} disabled={busy || account?.status !== "ACTIVE"} style={{ ...buttonStyle, background: "#a52f43", padding: "7px 11px" }}>تأیید بستن</button>
                                        <button type="button" onClick={() => setCloseConfirmTradeId(null)} disabled={busy} style={{ ...buttonStyle, background: "#34435e", padding: "7px 11px" }}>انصراف</button>
                                      </>
                                    ) : (
                                      <button type="button" onClick={() => setCloseConfirmTradeId(trade.id)} disabled={busy || account?.status !== "ACTIVE"} style={{ ...buttonStyle, background: "#8b3947", padding: "7px 11px" }}>بستن موقعیت</button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </>
            )}
          </section>
          <p style={{ color: "#71839f", fontSize: 12, lineHeight: 1.9 }}>
            تمام عملیات این صفحه آموزشی و شبیه‌سازی‌شده‌اند. داده‌ها از مجموعهٔ تاریخی آزمون خوانده می‌شوند و هیچ سفارشی به بازار یا کارگزاری ارسال نمی‌شود.
          </p>
        </div>
      )}
    </main>
  );
}
