# Campaign Tracker

One system for the DP pages' campaigns. Slack and WhatsApp messages come in, the Smart tracker drafts, the portal check adds the
portal cards, and the Claude check writes the final rows on the dashboard ("Instagram Posting Data", tab Requests), which the websites show.

- `apps-script/Code.gs` – the bot in the sheet "DP Campaign Tracker – Slack log": saves messages, drafts every 10 minutes, sends doubts. Takes new code from `main` every hour.
- `apps-script/RULEBOOK.md` – the rules (same text as the Claude Doc "Campaign tracking rulebook").
- `src/index.js` – Cloudflare Worker: Slack events, `/ctrack`, and the website's Backfill and Upload.
- `checks/claude-check.md`, `checks/portal-check.md` – instructions of the two scheduled checks. `checks/proof.py` – no live link without proof.
- `slack-manifest.json` – Slack app manifest.

The bot only reads the campaign channels; it never posts in them.

**Paused (user, 25 Dec 2026):** nothing runs by itself (`PRODUCTION_PAUSED = true` in `Code.gs`; both scheduled checks are off). By hand: backfill on the website or in Slack; one Smart tracker run = DM the bot `tracker`.
