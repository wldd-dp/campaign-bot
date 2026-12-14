# Campaign Tracker (Slack logger)

Read-only Slack bot for the DP campaign channels. Every message and thread reply in the channels it is
added to goes into the **Slack log** tab of the "Instagram Posting Data" sheet. It never posts in channels.

- `src/index.js` – Cloudflare Worker: receives Slack events and `/ctrack`, checks Slack's signature, forwards to the sheet.
- `apps-script/Code.gs` – Apps Script inside the sheet: writes rows to the Slack log tab and runs the one-time backfill.
- `slack-manifest.json` – Slack app manifest.

Commands (reply only to the person who typed them):
- `/ctrack backfill 01-10-2026` – load old messages and all thread replies from that date
- `/ctrack status` – backfill progress
