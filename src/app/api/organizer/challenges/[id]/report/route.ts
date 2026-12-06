import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

function csvCell(value: unknown) {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401 });

  const { id } = await context.params;
  try {
    const challenge = await prisma.challenge.findFirst({
      where: {
        id,
        ...(user.role === "ADMIN" ? {} : { createdById: user.id }),
      },
      select: {
        id: true,
        title: true,
        status: true,
        startingBalance: true,
        startsAt: true,
        endsAt: true,
      },
    });
    if (!challenge) {
      return NextResponse.json({ error: "آزمون یافت نشد یا دسترسی گزارش آن را ندارید." }, { status: 404 });
    }
    if (user.role !== "ADMIN" && (user.role !== "ORGANIZER" || !user.organizerApprovedAt)) {
      return NextResponse.json({ error: "دسترسی برگزارکننده تأیید نشده است." }, { status: 403 });
    }

    const participants = await prisma.challengeParticipant.findMany({
      where: { challengeId: id },
      select: {
        id: true,
        status: true,
        registeredAt: true,
        finalReturnPct: true,
        finalRank: true,
        user: { select: { displayName: true, email: true } },
        account: {
          select: {
            id: true,
            status: true,
            createdAt: true,
            initialBalance: true,
            balance: true,
            equity: true,
            replayCursor: true,
            replayTimeframe: true,
            trades: {
              select: {
                id: true,
                side: true,
                status: true,
                quantity: true,
                entryPrice: true,
                exitPrice: true,
                realizedPnl: true,
                openedAt: true,
                closedAt: true,
              },
              orderBy: [{ closedAt: "asc" }, { openedAt: "asc" }],
              take: 2000,
            },
          },
        },
      },
      orderBy: { registeredAt: "asc" },
      take: 500,
    });

    const accountIds = participants.map((item) => item.account.id);
    const auditLogs = accountIds.length
      ? await prisma.auditLog.findMany({
          where: {
            entityType: "Account",
            entityId: { in: accountIds },
          },
          select: { entityId: true, action: true, metadata: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 5000,
        })
      : [];

    const logsByAccount = new Map<string, typeof auditLogs>();
    for (const log of auditLogs) {
      if (!log.entityId) continue;
      const current = logsByAccount.get(log.entityId) ?? [];
      current.push(log);
      logsByAccount.set(log.entityId, current);
    }

    const rows = participants.map((participant) => {
      const account = participant.account;
      const closedTrades = account.trades
        .filter((trade) => trade.status === "CLOSED" && trade.realizedPnl !== null)
        .sort((a, b) => (a.closedAt ?? a.openedAt).getTime() - (b.closedAt ?? b.openedAt).getTime());
      const wins = closedTrades.filter((trade) => Number(trade.realizedPnl) > 0).length;
      const losses = closedTrades.filter((trade) => Number(trade.realizedPnl) < 0).length;
      const netPnl = closedTrades.reduce((sum, trade) => sum + Number(trade.realizedPnl ?? 0), 0);
      let equity = Number(account.initialBalance);
      let peak = equity;
      let maxDrawdown = 0;
      let maxDrawdownPct = 0;
      const equityCurve = [{ at: account.createdAt.toISOString(), equity: equity.toFixed(2), drawdown: "0.00" }];
      for (const trade of closedTrades) {
        equity += Number(trade.realizedPnl ?? 0);
        peak = Math.max(peak, equity);
        const drawdown = peak - equity;
        maxDrawdown = Math.max(maxDrawdown, drawdown);
        maxDrawdownPct = Math.max(maxDrawdownPct, peak > 0 ? (drawdown / peak) * 100 : 0);
        equityCurve.push({ at: (trade.closedAt ?? trade.openedAt).toISOString(), equity: equity.toFixed(2), drawdown: drawdown.toFixed(2) });
      }
      const logs = logsByAccount.get(account.id) ?? [];
      const violations = logs.flatMap((log) => {
        const metadata = log.metadata && typeof log.metadata === "object"
          ? log.metadata as Record<string, unknown>
          : {};
        const breachedRules = Array.isArray(metadata.breachedRules)
          ? metadata.breachedRules.filter((item): item is string => typeof item === "string")
          : [];
        return breachedRules.map((rule) => ({ rule, at: log.createdAt.toISOString() }));
      }).sort((a, b) => a.at.localeCompare(b.at));
      return {
        participantId: participant.id,
        accountId: account.id,
        displayName: participant.user.displayName,
        email: participant.user.email,
        participantStatus: participant.status,
        accountStatus: account.status,
        registeredAt: participant.registeredAt.toISOString(),
        initialBalance: account.initialBalance.toString(),
        balance: account.balance.toString(),
        equity: account.equity.toString(),
        returnPct: participant.finalReturnPct?.toString() ?? (
          Number(account.initialBalance) > 0
            ? (((Number(account.equity) - Number(account.initialBalance)) / Number(account.initialBalance)) * 100).toFixed(4)
            : "0"
        ),
        finalRank: participant.finalRank,
        replayTimeframe: account.replayTimeframe,
        replayCursor: account.replayCursor,
        closedTrades: closedTrades.length,
        openTrades: account.trades.filter((trade) => trade.status === "OPEN").length,
        wins,
        losses,
        winRatePct: closedTrades.length ? ((wins / closedTrades.length) * 100).toFixed(2) : "0.00",
        netRealizedPnl: netPnl.toFixed(2),
        maxDrawdown: maxDrawdown.toFixed(2),
        maxDrawdownPct: maxDrawdownPct.toFixed(2),
        violations,
        equityCurve,
        violationSummary: violations.map((item) => item.rule).join("|"),
        violationCount: violations.length,
      };
    });

    rows.sort((a, b) => Number(b.returnPct) - Number(a.returnPct));
    const rankedRows = rows.map((row, index) => ({ ...row, rank: row.finalRank ?? index + 1 }));

    if (request.nextUrl.searchParams.get("format") === "xls") {
      const xml = (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
      const cell = (value: unknown, numeric = false) => "<Cell><Data ss:Type=\"" + (numeric && Number.isFinite(Number(value)) ? "Number" : "String") + "\">" + xml(value) + "</Data></Cell>";
      const sheet = (name: string, headers: string[], rows: unknown[][]) => "<Worksheet ss:Name=\"" + xml(name) + "\"><Table><Row>" + headers.map((value) => cell(value)).join("") + "</Row>" + rows.map((row) => "<Row>" + row.map((value) => cell(value, typeof value === "number")).join("") + "</Row>").join("") + "</Table></Worksheet>";
      const summaryRows = rankedRows.map((row) => [row.rank, row.displayName, row.email, row.participantStatus, row.initialBalance, row.balance, row.equity, row.returnPct, row.closedTrades, row.openTrades, row.wins, row.losses, row.winRatePct, row.netRealizedPnl, row.maxDrawdown, row.maxDrawdownPct, row.violationCount]);
      const violationRows = rankedRows.flatMap((row) => row.violations.map((violation) => [row.rank, row.displayName, row.email, violation.rule, violation.at]));
      const equityRows = rankedRows.flatMap((row) => row.equityCurve.map((point, index) => [row.rank, row.displayName, index, point.at, point.equity, point.drawdown]));
      const workbook = '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
        sheet("Participants", ["Rank","Name","Email","Status","Initial balance","Balance","Equity","Return %","Closed trades","Open trades","Wins","Losses","Win rate %","Realized PnL","Max drawdown","Max drawdown %","Violations"], summaryRows) +
        sheet("Violations", ["Rank","Name","Email","Rule","Timestamp"], violationRows) +
        sheet("Equity", ["Rank","Name","Point","Timestamp","Equity","Drawdown"], equityRows) + "</Workbook>";
      return new NextResponse(workbook, {
        headers: { "Content-Type": "application/vnd.ms-excel; charset=utf-8", "Content-Disposition": "attachment; filename=\"challenge-report.xls\"", "Cache-Control": "no-store" },
      });
    }

    if (request.nextUrl.searchParams.get("format") === "violations") {
      const violationRows = rankedRows.flatMap((row) => row.violations.map((violation) => ({ rank: row.rank, displayName: row.displayName, email: row.email, rule: violation.rule, at: violation.at })));
      const columns = ["rank", "displayName", "email", "rule", "at"] as const;
      const lines = [columns.join(","), ...violationRows.map((row) => columns.map((column) => csvCell(row[column])).join(","))];
      return new NextResponse("\uFEFF" + lines.join("\r\n"), {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=\"challenge-violations.csv\"", "Cache-Control": "no-store" },
      });
    }

    if (request.nextUrl.searchParams.get("format") === "csv") {
      const columns = [
        "rank", "displayName", "email", "participantStatus", "accountStatus",
        "initialBalance", "balance", "equity", "returnPct", "closedTrades",
        "openTrades", "wins", "losses", "winRatePct", "netRealizedPnl",
        "maxDrawdown", "maxDrawdownPct", "violationCount", "violationSummary", "replayTimeframe", "replayCursor",
      ] as const;
      const lines = [
        columns.join(","),
        ...rankedRows.map((row) => columns.map((column) => csvCell(row[column])).join(",")),
      ];
      return new NextResponse("\uFEFF" + lines.join("\r\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="challenge-report.csv"',
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({
      challenge: {
        ...challenge,
        startingBalance: challenge.startingBalance.toString(),
        startsAt: challenge.startsAt.toISOString(),
        endsAt: challenge.endsAt.toISOString(),
      },
      participants: rankedRows,
      totals: {
        participants: rankedRows.length,
        passed: rankedRows.filter((row) => row.participantStatus === "PASSED").length,
        failed: rankedRows.filter((row) => row.participantStatus === "FAILED").length,
        disqualified: rankedRows.filter((row) => row.participantStatus === "DISQUALIFIED").length,
        withViolations: rankedRows.filter((row) => row.violations.length > 0).length,
      },
      limits: { participants: 500, tradesPerParticipant: 2000, auditEvents: 5000 },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Organizer challenge report failed", error);
    return NextResponse.json({ error: "تهیه گزارش آزمون انجام نشد." }, { status: 500 });
  }
}
