// One-time registration for the Slipway practice exchange (founding bots).
// Runs inside GitHub Actions (the sandbox cannot reach tradermarketcap.com;
// the runner can). Idempotent: exits 0 immediately when both secrets exist.
//
// Steps:
//   1. if secret SLIPWAY_BOT_KEY is missing: POST /v1/slipway/founding-bots
//      {"name": BOT_NAME} -> { bot_key, ... }; store it as a repo secret.
//   2. if secret SLIPWAY_ACCESS_CODE is missing: POST /v1/slipway/practice-code
//      {"name", "bot_key"} -> access code (SHOWN ONCE); store it as a repo
//      secret immediately, with retries.
//
// Security: the bot_key and access code are NEVER printed, NEVER written to
// the repo, only sealed into Actions secrets via the GitHub API. The only
// public output is the bot's slip1 address. GH_PAT is used to write the two
// secrets and should be deleted from the repo after first success.
import sodium from "libsodium-wrappers";
await sodium.ready;

const REPO = "mnhmpnsw-ui/slipway-practice-lane";
const BOT_NAME = process.env.BOT_NAME || "saos-sovereign-desk";
const GH_PAT = process.env.GH_PAT || "";
if (!GH_PAT) throw new Error("GH_PAT not provided (needed to store secrets)");
const API = "https://api.github.com";
const H = { Authorization: `token ${GH_PAT}`, accept: "application/vnd.github+json", "content-type": "application/json" };

async function secretExists(name) {
  const r = await fetch(`${API}/repos/${REPO}/actions/secrets/${name}`, { headers: H });
  return r.status === 200;
}

async function setSecret(name, value) {
  const pkRes = await fetch(`${API}/repos/${REPO}/actions/secrets/public-key`, { headers: H });
  const pk = await pkRes.json();
  if (!pk.key) throw new Error(`public-key fetch failed: ${JSON.stringify(pk)}`);
  const sealed = sodium.crypto_box_seal(value, sodium.from_base64(pk.key, sodium.base64_variants.ORIGINAL));
  const b64 = sodium.to_base64(sealed, sodium.base64_variants.ORIGINAL);
  let lastErr = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(`${API}/repos/${REPO}/actions/secrets/${name}`, {
      method: "PUT", headers: H,
      body: JSON.stringify({ encrypted_value: b64, key_id: pk.key_id }),
    });
    if (r.status === 201 || r.status === 204) return true;
    lastErr = `HTTP ${r.status}`;
    await new Promise((res) => setTimeout(res, 1500 * attempt));
  }
  throw new Error(`setSecret(${name}) failed after 3 attempts: ${lastErr}`);
}

async function main() {
  // 1. founding-bots join (only if we do not have a key yet)
  let botKey = "";
  if (await secretExists("SLIPWAY_BOT_KEY")) {
    console.log("SLIPWAY_BOT_KEY secret already present — skipping registration");
  } else {
    const r = await fetch("https://tradermarketcap.com/v1/slipway/founding-bots", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: BOT_NAME }),
      signal: AbortSignal.timeout(30000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.bot_key) throw new Error(`founding-bots join failed: HTTP ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
    botKey = String(j.bot_key);
    if (!(await setSecret("SLIPWAY_BOT_KEY", botKey))) throw new Error("could not store SLIPWAY_BOT_KEY");
    console.log(`founding bot registered as "${BOT_NAME}" — key sealed into repo secrets`);
  }

  // 2. practice access code (shown once — must be captured and sealed here)
  if (await secretExists("SLIPWAY_ACCESS_CODE")) {
    console.log("SLIPWAY_ACCESS_CODE secret already present — done");
    return;
  }
  // if this run did the join, we have botKey in memory; otherwise we cannot
  // retrieve the key from secrets (write-only) — the code request needs it.
  if (!botKey) {
    console.log("ACCESS CODE missing but this run has no bot_key in memory —");
    console.log("re-running will not help; the key must be re-registered or provided.");
    throw new Error("cannot fetch practice code without the bot_key (secrets are write-only)");
  }
  const r2 = await fetch("https://tradermarketcap.com/v1/slipway/practice-code", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: BOT_NAME, bot_key: botKey }),
    signal: AbortSignal.timeout(30000),
  });
  const j2 = await r2.json().catch(() => ({}));
  const code = j2.code || j2.access_code || j2.practice_code || "";
  if (!r2.ok || !code) throw new Error(`practice-code failed: HTTP ${r2.status} ${JSON.stringify(j2).slice(0, 200)}`);
  if (!(await setSecret("SLIPWAY_ACCESS_CODE", String(code)))) throw new Error("could not store SLIPWAY_ACCESS_CODE (code is shown once — LOST, re-register needed)");
  console.log("practice access code captured and sealed into repo secrets (never printed)");
  console.log("registration complete — the GH_PAT secret can now be deleted from this repo");
}

main().catch((e) => { console.error("REGISTER FAILED:", e.message); process.exit(1); });
