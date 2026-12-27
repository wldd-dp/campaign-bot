# Campaign Tracker

One system for the DP pages' campaigns. Slack and WhatsApp messages come in, the Smart tracker drafts, the portal check adds the
portal cards, and the Claude check writes the final rows on the dashboard ("Instagram Posting Data", tab Requests), which the websites show.

- `apps-script/Code.gs` – the bot in the sheet "DP Campaign Tracker – Slack log": saves messages, drafts 30 minutes after a new message, sends doubts. Takes new code from `main` every hour.
- `apps-script/RULEBOOK.md` – the rules (same text as the Claude Doc "Campaign tracking rulebook").
- `src/index.js` – Cloudflare Worker: Slack events, `/ctrack`, and the website's Backfill and Upload.
- `checks/claude-check.md`, `checks/portal-check.md` – instructions of the two scheduled checks. `checks/proof.py` – no live link without proof.
- `slack-manifest.json` – Slack app manifest.

The bot only reads the campaign channels; it never posts in them.

**Paused (user, 25 Dec 2026):** nothing runs by itself (`PRODUCTION_PAUSED = true` in `Code.gs`; both scheduled checks are off). By hand: backfill on the website or in Slack; one Smart tracker run = DM the bot `tracker`.

## Safety net (27 Dec 2026)
- **Tests**: `node tests/sheet.test.js` and `node tests/worker.test.mjs` (made-up data only, this repo is public). They run on every push; if one fails on `main`, the push is undone by itself.
- **Fixing a tracker mistake**: `node tests/replay.js` runs the tracker on a private copy of a chat, before and after the change (steps: `checks/claude-check.md`, step 7B).
- **New sheet code** is used only after its tests passed (`testsOf_` in `apps-script/Code.gs`).
- **Limits** per visitor and minute: reading 240, saving 30, starting a backfill 20 (`wrangler.toml`). Slack messages are never limited.
- **Logs**: Cloudflare → Workers → campaign-bot → Logs, and the sheet's tab "Logs". The same ID in both = one website visit.
- **Backup**: every day both sheets as Excel files in the Drive folder "Campaign bot backups", 30 days are kept.
