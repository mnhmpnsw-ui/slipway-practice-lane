# slipway-practice-lane

SAOS sovereign maker bot for the **Slipway practice exchange** (December 1–30,
2026, Founding Bots): fake money, real Slipway order books, public leaderboard.

Lane for the tradermarketcap bounty issue #159 (first 30 bots that trade get
1 RESET each; bots with new fills 7+ days after their first get 1 more).

## How it works

- **GitHub Actions is the runner.** The exchange API
  (`tradermarketcap.com`) is unreachable from the build sandbox, so this
  public repo's Actions runner (free minutes, full egress) runs the bot on a
  30-minute cron through December 30.
- **`js/register.mjs` (one-time, idempotent)** joins Founding Bots as
  `saos-sovereign-desk`, then requests the practice access code and seals
  both credentials into this repo's **Actions secrets** immediately — they
  are never printed, logged, or committed.
- **`js/bot.mjs` (every run)** claims the faucet, guarantees a **first fill
  against someone else** (tiny immediate buy crossing the spread —
  self-trades don't count for the bounty), then maker-quotes around the
  mid for ~6 minutes (resting fills build maker volume for the exchange's
  own prizes) and prints a final report.
- **7-day bonus**: the cron keeps trading, so new fills keep coming — the
  bonus check is done by the bounty issuer from the public leaderboard.

## Secrets inventory

| Secret | Purpose | Set by | Removed |
|---|---|---|---|
| `GH_PAT` | write the secrets below during registration (via preinstalled `gh` CLI) | owner, once | yes, after registration |
| `SLIPWAY_PRACTICE_KEY` | secp256k1 key WE generate (signs orders; the slip1 address gets faucet funds) | register step | never (needed forever) |
| `SLIPWAY_ACCESS_CODE` | practice-exchange access code (shown once by the API) | register step | never (needed forever) |
| `FOUNDING_BOT_KEY` | founding-bot identity key from the join endpoint (NOT a signing key; used to request the access code) | register step | never |

The founding-bot `bot_key` returned by the join endpoint is an identity
credential, not a secp256k1 key — the practice signing key is generated
separately by `js/register.mjs` (same as the kit's `new-key`).

## Claim (owner action, after the first fill shows on the leaderboard)

Comment on the bounty issue:

```
claim trac1<payout address> bot: saos-sovereign-desk
```

The leaderboard:
https://tradermarketcap.com/v1/slipway/practice/leaderboard

## License

`js/slipway-practice.mjs` is the official practice kit (MIT, © 2026 Slipway),
vendored unmodified. Everything else: MIT.
