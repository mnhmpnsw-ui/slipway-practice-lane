// Registration for the Slipway practice exchange — idempotent, dependency-free.
//
// TWO credentials exist and must not be confused:
//   1. FOUNDING_BOT_KEY — the key returned by the founding-bots join. It is an
//      IDENTITY credential for tradermarketcap (used to request the practice
//      access code). It is NOT a secp256k1 signing key.
//   2. SLIPWAY_PRACTICE_KEY — the secp256k1 key WE generate (same format as
//      the kit's `new-key`). It signs practice-exchange transactions; its
//      slip1 address receives faucet funds.
//   3. SLIPWAY_ACCESS_CODE — shown once by the practice-code endpoint; sealed
//      immediately.
//
// All values are sealed into Actions secrets via the preinstalled `gh` CLI
// and never printed. The only public output is the practice key's address.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { newKey, addressOf } from "./slipway-practice.mjs";

const REPO = "mnhmpnsw-ui/slipway-practice-lane";
const BOT_NAME = process.env.BOT_NAME || "saos-sovereign-desk";
const GH_TOKEN = process.env.GH_TOKEN || process.env.GH_PAT || "";
// After first registration the GH_PAT secret is deleted from the repo (by
// design). Without it we cannot check/write secrets — assume registration is
// complete and let the trade step's own secret validation be the gate.
if (!GH_TOKEN) {
  console.log("no GH_TOKEN — assuming registration already done (it is removed after first success by design)");
  process.exit(0);
}
const API = "https://api.github.com";
const H = { Authorization: `token ${GH_TOKEN}`, accept: "application/vnd.github+json" };

async function secretExists(name) {
  const r = await fetch(`${API}/repos/${REPO}/actions/secrets/${name}`, { headers: H });
  return r.status === 200;
}

async function setSecret(name, value) {
  let lastErr = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      execFileSync("gh", ["secret", "set", name, "--repo", REPO], {
        input: value,
        env: { ...process.env, GH_TOKEN },
        stdio: ["pipe", "ignore", "ignore"],
      });
      return true;
    } catch (e) {
      lastErr = e.message;
      await new Promise((res) => setTimeout(res, 1500 * attempt));
    }
  }
  throw new Error(`setSecret(${name}) failed after 3 attempts: ${lastErr}`);
}

async function main() {
  // 1. practice signing key (we generate it — needed by every trade run)
  if (await secretExists("SLIPWAY_PRACTICE_KEY")) {
    console.log("SLIPWAY_PRACTICE_KEY already present");
  } else {
    const pk = newKey();
    if (!(await setSecret("SLIPWAY_PRACTICE_KEY", pk))) throw new Error("could not store SLIPWAY_PRACTICE_KEY");
    console.log("practice signing key generated and sealed — address:", addressOf(pk));
  }

  // 2. founding-bot identity + access code (first-run only)
  if (await secretExists("SLIPWAY_ACCESS_CODE")) {
    console.log("SLIPWAY_ACCESS_CODE already present — registration fully done");
    return;
  }
  let botKey = "";
  if (await secretExists("FOUNDING_BOT_KEY")) {
    console.log("FOUNDING_BOT_KEY present but ACCESS_CODE missing — cannot re-request: founding key is write-only");
    throw new Error("access code lost (practice-code is shown once) — re-register with a new bot name");
  }
  const r = await fetch("https://tradermarketcap.com/v1/slipway/founding-bots", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: BOT_NAME }),
    signal: AbortSignal.timeout(30000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.bot_key) throw new Error(`founding-bots join failed: HTTP ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
  botKey = String(j.bot_key);
  if (!(await setSecret("FOUNDING_BOT_KEY", botKey))) throw new Error("could not store FOUNDING_BOT_KEY");
  console.log(`founding bot "${BOT_NAME}" registered — identity key sealed`);

  const r2 = await fetch("https://tradermarketcap.com/v1/slipway/practice-code", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: BOT_NAME, bot_key: botKey }),
    signal: AbortSignal.timeout(30000),
  });
  const j2 = await r2.json().catch(() => ({}));
  const code = j2.code || j2.access_code || j2.practice_code || "";
  if (!r2.ok || !code) throw new Error(`practice-code failed: HTTP ${r2.status} ${JSON.stringify(j2).slice(0, 200)}`);
  if (!(await setSecret("SLIPWAY_ACCESS_CODE", String(code)))) throw new Error("could not store SLIPWAY_ACCESS_CODE (shown once — LOST)");
  console.log("practice access code captured and sealed (never printed)");
  console.log("registration complete — GH_PAT secret can be deleted from this repo now");
}

main().catch((e) => { console.error("REGISTER FAILED:", e.message); process.exit(1); });
