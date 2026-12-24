# Testing notes – campaign tracker (branch `testing`)

**Read this first in a new chat.** This branch is for testing only. The live bot updates only from `main`
(Apps Script `updateFromGitHub` reads `main`; the Worker's production deploy is `main`). Nothing here goes live.

## Rules while testing (user)
- Scope: **TIM (theindianmemes) + Slack only**, until the user says otherwise.
- **Do not push to `main`** and **do not touch the dashboard** until the user says "push".
- The user tests everything thoroughly before anything goes live.

## The agreed flow ("two tables + matching") – ON HOLD, not in the real tracker yet
1. **Table 1 – Links:** every Instagram link (post / reel / story) posted by **Shivalika, Ritik or Pradheeksha**
   (Pradheeksha judged smartly). Links from anyone else are never live links (assets, references, insights).
   Creator-portal links are ignored.
2. **Table 2 – Requests:** found with the **rulebook** (`apps-script/RULEBOOK.md`, "What counts as a request"):
   - every message **and every reply** is checked; a reply that asks something is judged against its thread
     (same request / extra deliverable = new row in the same group / another page named / new request);
   - insight requests ("insight" or creator-portal link) are never requests, but give the **campaign name**;
   - chasers, chatter, bots are not requests; page-team messages with a link are never requests;
   - split messages: same person's neighbouring messages (one has the ask, the other the brief/asset) = one request;
   - follow-up rule: an announcement with no asset + the same person's later plain "take it live" = one request
     (never swallows a story / extra deliverable);
   - post + story in one thread = separate rows, same group.
3. **Matching:** same thread first (nearest request above) → request just above, same person → page check
   (link's page = channel / page named) → brand check if the request is > 1 day older → **if unsure, open the
   Instagram link: caption, slide captions, OCR, image check** vs the brief → only then **Claude**.
4. **Status:** only the requester's side (rulebook). A page-team question changes nothing. A later "take live"
   lifts a hold.
5. **A page named in another page's thread** (e.g. sarcaxmic in TIM): look in that page's channel first; if it
   was asked there, it is counted there (once). Channel not backfilled → "check that channel", no row.
6. **Campaign name:** insight request with the same link → the insight thread the request is in → brief title line
   in capitals → "Campaign:" / "Brand -" line → first hashtag → brand account to tag. Otherwise the portal card.
7. **Paid / FOC + DMS:** from the Ops Assistant bot's question and the requester's answer
   (Slack is never FOC – except when the requester answers "FOC" to the bot).

## Results so far – TIM Slack, December (1–24 Dec)
- Bot's Slack log for TIM December is complete: 67/67 main messages, 269/269 replies; names, times, threads right.
- **Output 1 (code, `testing/two_tables_test.py`) = Output 2 (Claude reading every thread):** 38 requests,
  26/26 live links matched, all statuses the same, names the same (10 live rows still "Not named" – no brief or
  insight in Slack; their names come from portal cards).
- Caveat: the logic was tuned on December → the real proof is data it has not seen (November 1–10, January).
- Found on the dashboard (NOT changed – user said don't touch): Mahindra has 2 rows (should be 1 by the rulebook's
  follow-up rule), Netflix – Unaccustomed Earth has 2 rows (same Slack message).

## On this branch (not in `main`)
- `apps-script/Code.gs`: the Slack log keeps a link's own title ("PHURR Music Video Amplification… (url)").
  Existing log rows keep the bare link; a one-time rewrite of December rows is possible after it goes live.
- `testing/two_tables_test.py` + `testing/other_channel_sample.json` (sarcaxmic 16–18 Dec messages standing in for
  that channel's backfill).

## How to rerun the test
1. Read the bot sheet "DP Campaign Tracker – Slack log" (ID `1IlPhDDjnxtJ9ZIjPXeVMtq7m14sfTg9lbFCU-QJFGDQ`),
   range `'Slack log'!A1:N3000`, save the JSON result to a file.
2. `python3 testing/two_tables_test.py <that file> testing/other_channel_sample.json`

## Open next steps (user decides)
- Backfill TIM Slack **1–10 Nov** (only 11–30 Nov is in the log now), then run the same test on November
  (Output 1 vs Output 2) – unseen data.
- Other channels are not backfilled (their December history is missing) – needed for cross-page checks.
- Pending ideas from the December review: dashboard duplicates (Mahindra, Netflix) – only with the user's OK.
