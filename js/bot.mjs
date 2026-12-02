// SAOS sovereign maker bot for the Slipway practice exchange (Dec 2026).
// Runs one job per workflow run (cron every 30 min):
//   1. faucet (daily-limited, errors ignored — already-claimed is fine)
//   2. pick a market with both sides quoted (ATOM/USDC preferred, else SLIP/USDC)
//   3. if we have no fills yet: one tiny IMMEDIATE buy crossing the spread —
//      guarantees the first fill against SOMEONE ELSE's resting order (the
//      bounty requires a fill against another bot, not self-trades)
//   4. maker-quote around the mid for ~6 minutes (cancel+replace every 30s) —
//      resting fills count as maker volume for the exchange's own prizes
//   5. final report: fills, volume, profit (fake money; the point is the
//      leaderboard presence + the founding-bots bounty payments)
// All state lives on the exchange (orders/balances/me) — the bot is stateless
// and every run is safe to repeat.
import { SlipwayBot } from "./slipway-practice.mjs";

const key = process.env.SLIPWAY_PRACTICE_KEY || "";
const code = process.env.SLIPWAY_ACCESS_CODE || "";
if (!key || !code) throw new Error("SLIPWAY_PRACTICE_KEY / SLIPWAY_ACCESS_CODE secrets missing");

if (!/^[0-9a-f]{64}$/.test(key)) throw new Error(`SLIPWAY_PRACTICE_KEY is not a 64-hex key (len ${key.length})`);

const bot = new SlipwayBot({ privateKey: key, accessCode: code });
console.log("bot address:", bot.address);

function bestBid(b) { return (b.bids || []).length ? Math.max(...(b.bids || []).map((l) => Number(l.price))) : 0; }
function bestAsk(b) { return (b.asks || []).length ? Math.min(...(b.asks || []).map((l) => Number(l.price))) : 0; }
function countFills(me) {
  if (!me || typeof me !== "object") return 0;
  for (const k of ["fills", "my_fills", "trades"]) if (Array.isArray(me[k])) return me[k].length;
  for (const v of Object.values(me)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const k of ["fills", "my_fills"]) if (Array.isArray(v[k])) return v[k].length;
    }
  }
  return 0;
}

// 1. faucet
const f = await bot.practiceFaucet().catch((e) => ({ note: e.message }));
console.log("faucet:", JSON.stringify(f).slice(0, 200));

// 2. market with both sides
let market = 0;
for (const m of [1, 2]) {
  try {
    const b = await bot.book(m);
    const bid = bestBid(b), ask = bestAsk(b);
    console.log(`market ${m}: best bid ${bid} / best ask ${ask}`);
    if (bid > 0 && ask > 0) { market = m; break; }
  } catch (e) {
    console.log(`market ${m} book error: ${e.message}`);
  }
}
if (!market) {
  console.log("no two-sided market right now — placing on market 1 anyway");
  market = 1;
}

// 3. first-fill guarantee (tiny taker crossing the spread)
try {
  const me1 = await bot.practiceMe();
  console.log("me (start):", JSON.stringify(me1).slice(0, 400));
  if (countFills(me1) === 0) {
    const b = await bot.book(market);
    const ask = bestAsk(b);
    if (ask > 0) {
      const r = await bot.place({ market, side: "buy", price: (ask * 1.02).toFixed(4), quantity: "1", immediate: true });
      console.log("first-fill taker buy @", (ask * 1.02).toFixed(4), "->", JSON.stringify(r).slice(0, 300));
    } else {
      console.log("no asks to cross for the first fill — will retry next run");
    }
  } else {
    console.log("fills already exist — skipping taker step");
  }
} catch (e) {
  console.log("first-fill step error (non-fatal):", e.message);
}

// 4. maker quoting for ~6 minutes
const SPREAD = 0.004; // 0.4% each side
const SIZE = "10";
const EVERY_MS = 30_000;
const RUN_MS = 6 * 60_000;
const t0 = Date.now();
let quotes = 0;
while (Date.now() - t0 < RUN_MS) {
  try {
    const b = await bot.book(market);
    const bid = bestBid(b), ask = bestAsk(b);
    if (bid > 0 && ask > 0) {
      const mid = (bid + ask) / 2;
      const open = (await bot.orders(market)).map((o) => o.id);
      const r = await bot.batch({
        cancel: open,
        place: [
          { market, side: "buy", price: (mid * (1 - SPREAD)).toFixed(4), quantity: SIZE },
          { market, side: "sell", price: (mid * (1 + SPREAD)).toFixed(4), quantity: SIZE },
        ],
      });
      if (r.code) console.log(new Date().toISOString(), "quote error:", String(r.log || r.code).slice(0, 120));
      else quotes++;
    }
  } catch (e) {
    console.log("cycle error:", e.message);
  }
  await new Promise((res) => setTimeout(res, EVERY_MS));
}
console.log(`quoted ${quotes} maker cycles on market ${market}`);

// 5. final report
try {
  const me2 = await bot.practiceMe();
  console.log("FINAL me:", JSON.stringify(me2));
} catch (e) {
  console.log("final me error:", e.message);
}
console.log("done — next cron run continues quoting; 7-day bonus accrues automatically while fills keep coming");
