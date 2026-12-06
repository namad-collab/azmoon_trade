import { moneyToCents } from "./simulation-engine.js";

/**
 * Build a deterministic competition ranking from account equity.
 * All accounts in one challenge share the same initial balance, so equity
 * ordering is equivalent to return-percentage ordering. Ties use competition
 * ranking (1, 1, 3). Input order is not trusted.
 */
export function rankLeaderboardEntries(entries) {
  if (!Array.isArray(entries)) throw new TypeError("entries must be an array");

  const normalized = entries.map((entry) => {
    if (!entry || typeof entry.accountId !== "string" ||
        typeof entry.equity !== "string" ||
        typeof entry.initialBalance !== "string" ||
        typeof entry.status !== "string" ||
        typeof entry.registeredAt !== "string") {
      throw new TypeError("leaderboard entry is malformed");
    }
    return {
      ...entry,
      equityCents: moneyToCents(entry.equity, "equity"),
    };
  });

  normalized.sort((a, b) => {
    if (a.equityCents > b.equityCents) return -1;
    if (a.equityCents < b.equityCents) return 1;
    return a.registeredAt.localeCompare(b.registeredAt);
  });

  let previousEquity = null;
  let currentRank = 0;
  return normalized.map((entry, index) => {
    if (previousEquity === null || entry.equityCents !== previousEquity) {
      currentRank = index + 1;
    }
    previousEquity = entry.equityCents;
    const { equityCents, ...publicEntry } = entry;
    return { ...publicEntry, rank: currentRank };
  });
}
