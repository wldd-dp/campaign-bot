# Testing notes – campaign tracker (branch `testing`)

**Read this first in a new chat.** This branch is for testing only. The live bot updates only from `main`
(Apps Script `updateFromGitHub` reads `main`; the Worker's production deploy is `main`). Nothing here goes live.

## Rules while testing (user)
- Scope: **TIM (theindianmemes) + Slack only**, until the user says otherwise.
- **Do not push to `main`** and **do not touch the dashboard** until the user says "push".
- The user tests everything thoroughly before anything goes live.

## The agreed flow ("two tables + matching") – built into the test copy, not live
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
7. **Type (user, 24 Dec, final for now):** FOC = everything in the WhatsApp groups DP (all pages) and DP Pages x Meme'd, and Slack requests where someone answers FOC to the Ops bot; nothing else (WLDD X DP Handles = Internal). No 15-day / portal-card rule. So far all 3 Ops bot answers in the log are Paid.

## Results so far – TIM Slack, December (1–24 Dec)
- Bot's Slack log for TIM December is complete: 67/67 main messages, 269/269 replies; names, times, threads right.
- **Output 1 (code, `testing/two_tables_test.py`) = Output 2 (Claude reading every thread):** 38 requests,
  26/26 live links matched, all statuses the same, names the same (10 live rows still "Not named" – no brief or
  insight in Slack; their names come from portal cards).
- Caveat: the logic was tuned on December → the real proof is data it has not seen (November 1–10, January).
- Found on the dashboard (NOT changed – user said don't touch): Mahindra has 2 rows (should be 1 by the rulebook's
  follow-up rule), Netflix – Unaccustomed Earth has 2 rows (same Slack message).

## Results – TIM Slack, November (unseen data, tested 24 Dec evening)
- Data: 11–30 Nov from the bot's log; **1–10 Nov read directly from Slack** (read-only, NOT backfilled, so not in the log).
  Hand answers were written before the code ran: `testing/expected_nov.json` (34 rows, 1 of them an October request that went live 2 Nov).
- **Blind run (December logic, unchanged): 29 of 34 right**, plus 2 rows that should not exist. December's 100% was partly tuning.
- **After the fixes below: 33 of 34**, all 31 links posted by the page team matched; the last one is flagged "To check" (user decides).
  December unchanged (38 requests, 26/26). These fixes were made on November, so November is no longer unseen: next proof = October or January.

| Mistake in the blind run | Why | Fix in `two_tables_test.py` |
| --- | --- | --- |
| Rahul 25 Nov "need one slot for today" became a row and took his **4 Dec** link; his two 29 Nov asks and Muskan's 14 Nov ask vanished | a bare slot question counted as an announcement, later asks were joined to it as "follow-ups" | slot question = request only with an asset (same thread, or same person within 10 min) |
| "new brief" + doc link joined to an older ask | follow-up rule did not look for a new brief | "new brief" / a Google doc link is never a follow-up |
| Gautami Rolling Loud (17 Nov) stayed Pending, link in her next thread | code only matched inside the thread | link in a thread with no ask → the only open request of the same person above it; over a day apart = To check |
| Neha 21 Nov "please don't take this live", re-sent 25 Nov with the same caption = 2 rows, first one Pending | stop words not known; re-ask not recognised | "don't take this live" = On hold; same person + same caption while the first has no link = one request |
| Names: "heading" (from a doc address), Sprite, BGMI, Roadies missing | hashtags read inside web addresses; joined messages not read for the name | fixed; "Premium Handles Brief" alone is now "Not named" |

**24 Dec, on the real backfill (TIM Oct + Nov now in the log; read from 12 Oct):** new mistake found by the user – Aditya's 18 Oct Maaza ask
("Pls post on TIM" · a tag-only message · caption + video) was already closed: Shivalika's link was in the video message's thread. The code only looked in the
thread of "Pls post on TIM", thought it was still open and joined 4 later asks to it (23, 25, 29 Oct, 2 Nov Mirzapur).
Fixed: tag-only messages are skipped when joining split messages, and **a request whose link is already posted, in the thread of any of its messages, is closed –
nothing later joins it**. November: 33 of 34 (Muskan flagged), December same.

**How to score (user, 24 Dec):** count only MISSED requests and MISSED links (a Pending / Cancelled row is not a mistake), against the dashboard's Slack rows.
November = 35 requests, 33 live links. Forest Essentials' link (Df6ygLCE7t4) was never in Slack: it came from the portal card, matched by page + date + brand.

**Notes column (user, 24 Dec):** the REASON behind a row, never its status (Pending / Cancelled is already in the status column). Empty when nothing is unusual.
Live: "Link found on portal, not on Slack", "Link found on Slack, not on portal", posted under a later message, late link, reposted, second post in one thread.
Pending: why, from the last thing said in the thread ("Approved, but no slot on 24 Dec", "Draft shared on 24 Dec, waiting for approval", "… asked on 21 Dec if it is still on, no reply yet").
Cancelled / on hold / rejected: the requester's own words, or "no reason given"; page moved: "Page changed: shifted to Newsline" + the page team's reason.
Code: `notes()` and `why_pending()` in the test; not in the dashboard yet (needs the user's OK).
**Portal links:** `--portal <dashboard Requests tab json>` (read only). A request with no link in Slack takes the portal card's link: same page, live within 20 days after
the ask, and brand words match, or the requester's own insight request has that link (within 3 days). November with portal: 35 of 35 requests, 33 of 33 links.

**Batching (user's rule, 24 Dec):** the same person's consecutive messages (nobody in between, each within 2 min of the last – was 10, user: far too long) are ONE request,
and all their threads are read together. Split only when two of them each got their own live link, or each is a full ask on its own. Insight requests never join.
Replaces the old "one message on each side" join; it also fixed Aayush 22 Sep. Same day: "karado / karwa do" added to the ask words (Mohit 19 Oct KTM was missed);
a second post in one thread = its own row, unless the first was taken down / revised (Rutvik 2 Oct, Rahul 26 Oct Gowardhan).
Sep–Dec: no row holds two links. November 33 of 34, December same. October not checked by hand yet: 1 story link (1 Oct) has no request.

**Open questions for the user**
1. Bare slot question with no asset and nothing after it (Muskan 12 Nov, Rahul 25 Nov): now NOT a row.
2. Link never posted in chat, only in the requester's own insight request (Muskan 14 Nov → DfuXOhHzez6, posted 7:25 PM, Shivalika had said "At 7:30"): now only flagged, because the agreed rule says insight links are never live links.
3. (answered 24 Dec) Neha 21 + 25 Nov = TWO rows: the stopped ask is Cancelled and keeps its row, the re-send is a new request. Same-caption merge removed.

## Results – TIM Slack, October (unseen data, 24 Dec 7:46 PM; code not changed for it)
- Hand answers written and committed BEFORE the run: `testing/expected_oct.json`. Run: `--from 1789065000 --report-from 1790793000 --to 1793471400 --portal <file>`.
- Output 1 missed 1 request + its link: Gautami 1 Oct, "please upload this on a story" (the words are not in the ask list) -> 3998303282573549586 has no request.
- Output 1 made 3 extra rows: Aakash 5 Oct 4:36 PM (reminder for the brief in his own thread), Muskan 14 Oct 5:13 PM ("pls dont take live after 8" read as a new ask and took the link),
  Aayush 23 Oct (same creative sent again, he said ignore).
- Output 1 found 3 stories asked inside threads, but gave them the first request's time / person (Advait 14 Oct, Manan 12 Oct, Maharsha 16 Oct).
- Output 2 (Claude, Slack only) missed 1 link: Rapid x Nora DeGub1FEwh8 (portal only). It made 1 extra row: Visa Episode 6 brief 12 Oct (follow-up rule: joins the 13 Oct asset).
- (answered 24 Dec) Gowardhan 23 + 24 Oct = TWO rows: stopped = Cancelled, asked again = new request, in the same thread too, same caption or not. In the code (`stopped`, `until`). October 62 requests, 57/57 links; November, December, September unchanged.
  "don't post it in any meme dump" is how to post, not a stop. "updated brief bhejta hu" is a promise, not the ask. The reason in Notes may be the stopper's very next message.
- **Fixed 24 Dec evening (user: finalize):** story wordings; "dont take live after 8" and "go through the brief" are no asks; same creative sent again = same request;
  a story asked again in a thread = its own row with its own time and person; "emotional story" in a long brief is no story post; an asset that names the brand of the person's open brief joins it.
  October now 61 requests, 57 of 57 links, no extra row; November and December unchanged. All three months have been used for fixing: only new data (January) is a blind test now.
- **Live tracker on the same data** (its own code from main, offline: without Tracker words, Instagram lookups, Gemini, Claude): requests at the right time / links found / extra rows
  Oct 56 of 61 / 55 of 57 / 5 · Nov 35 of 35 / 32 of 33 / 0 · Dec 37 of 38 / 26 of 26 / 0. The test logic BEFORE October fixes: Oct 55 of 61 / 56 of 57 / 3. So blind they are about equal.

## Insight-only links (user's rule, 24 Dec)
An Instagram link in a Slack insight request that is in no month's data (Slack, WhatsApp, portal, any page) gets its own row in the month it went LIVE (time read from
the link). Source = Portal when no Slack / WhatsApp request exists; Notes: "Added from the insight request of <who> (<date>); no request found on Slack or WhatsApp".
First it is tried on an open Slack request of the same person (Muskan 14 Nov, Rajdeep 21 Oct). Skipped: "wrong link" said in the thread, highlights links.
Run with `--portal <Requests tab json> --wa <WhatsApp log json>`. Result: Oct, Nov, Dec = 0 new rows (84 insight links, 71 posted live in Slack, the rest in the data, wrong links or September).
September = 4 (Dc59JAwpIig, Dc_UjjrJBAK, DdT-qupCUaD, DdwbSAZEw6n) – September is not in our data at all, and the Slack log starts 11 Sep.
2-minute limit: Gautami 22 Dec (Avengers) loses its name and note, her second message came 3.5 min later.

## The new build (24 Dec, night) – test copy only, nothing live
Process agreed with the user: draft every 10 min -> portal check (laptop) -> Claude check 11 AM / 3 PM / 7 PM / 11 PM -> dashboard. No separate Output 2.
- `apps-script/Code.gs`: module `SLACK2` = the rules of `two_tables_test.py` for all Slack channels, with Notes. `DRAFTS_TO_DASHBOARD = false`, `USE_GEMINI = false`,
  `SMART_EVERY_MIN = 10`. The tab "Portal cards" (bot sheet) gives new cards to the tracker. FOC rules of 24 Dec. The Slack log keeps a link's own title.
- `testing/prompts/claude-check.md` and `portal-check.md`: instructions for the two checks. The paused scheduled tasks still hold the OLD instructions.
- `dp-meme` repo (local commits, not pushed): FOC column back, "Last checked on" lines.
- Results: bot module vs test code 0 differences on 135 rows (Oct 62, Nov 35, Dec 38). Whole flow: 112 of 112 links right.
  Hard case, every link taken out of its thread: 26 right, 1 wrong and sure (30 Sep, words "amazon, great, festival"), 3 wrong but "To check", 82 left open for Claude.
- Added 24 Dec, 10 PM (user: "test copy should be the final one, put in what is important"):
  - Pictures sent with a Slack request are read in the next run, link or no link (`MEDIA.readNew`, at most 8 messages or 100 s a run, the rest a minute later).
  - "Same text" rule (`sameText_`): 5+ shared words and at least 60% of the picture's words are on the live slides, and only one request fits.
  - Nightly second reading of Slack (`nightlyReread_`, first hourly run after midnight): last 2 days + new replies in threads of 20 days. Quiet, no duplicates.
  - An edited message counts with its newest text. (All 21 edits in the log so far had the same text.)
  - Fixed: OCR decisions were kept in one script property (Google's limit 9 KB, about 45 links), so they would have been lost and read again; now in IG cache columns O and P.
  - Tested with fake Slack and Drive services; the old results did not change (0 differences, 112 of 112).
- WhatsApp (24 Dec, 10:30 PM): the user gave up on chat exports; a person fills the sheet "WhatsApp campaign requests – daily entry". `WAENTRY` in Code.gs reads it
  (dates and times in many forms, missing fields, two links, same link twice, FOC in the wrong group, link on another page, link from the portal). Old chat code stays, fed only if someone uploads an export.
  Tested with 16 made-up rows; the real sheet is still empty.
- Not tested: OCR on many real pictures (the live bot has read 5 Slack photos well; video covers came back empty), the entry sheet with real rows, a live run of the two checks.

## Before going live (only on the user's "push")
1. Whose link is live: CONFIRMED by the user (24 Dec, 10:16 PM): TIM = Shivalika, Ritik, Pradheeksha; every other page = that page's manager + Ritik + Pradheeksha (names in, see the end of this file).
   The user holds the Slack push: WhatsApp first, then everything is pushed together.
2. Bot sheet: tab "Portal cards". Dashboard: column T "Notes", Sync log rows "Check | claude" and "Check | portal", type change on 10 rows (5 FOC, 5 Internal).
3. Push both repos, `PRODUCTION_PAUSED = false`, new instructions in the scheduled tasks (Claude 4 a day; portal check separate, before each, needs the laptop), switch them on.
4. "Last checked on" on the Instagram Posting Dashboard page.

## How to rerun the test
1. Read the bot sheet "DP Campaign Tracker – Slack log" (ID `1IlPhDDjnxtJ9ZIjPXeVMtq7m14sfTg9lbFCU-QJFGDQ`),
   range `'Slack log'!A1:N3000`, save the JSON result to a file.
2. `python3 testing/two_tables_test.py <that file> testing/other_channel_sample.json`
   Another month: add `--from <first day to read> --report-from <month start> --to <month end>` (unix seconds, IST midnight).
   Always read 20 days before the month: without it December hid the slot-question mistake.

## WhatsApp test (24 Dec, late evening)
- The entry sheet is parked (user: "sheet ko chhodo abhi"). WhatsApp follows the Slack logic: links, requests, match. Report December only, read from 20 days before.
- Input: JSON of the Chrome extension "Chat Export for WhatsApp" (has replies; people are @numbers; no photos). Group 1: Rahul DP Campaign, 16 Oct - 24 Dec, 1288 messages.
- `testing/whatsapp_test.py` = Output 1. It is Python only, NOT in Code.gs yet. `whatsapp_dec_output2.json` = Claude's own reading, made before Output 1.
- December: 14 links in the chat, 6 on our pages + 1 found through the portal (Knorr, indiansavagetexts, confirmed by opening the post). Output 1 = Output 2 = 7 rows.
  First run, before fixes: 6 of 7 right and 2 wrong extra rows. So 7 of 7 is after tuning on December.
- November first run (rules not tuned on it): 3 links left without a request and several extra rows; after general fixes 14 of 14 as on the dashboard. October: owners of most links not looked up, not judged.
- Rules added for a chat: a reply = thread (the export gives the quoted text, the message is found by it); an answer without reply counts for the message just before; @number -> person learned from who answers;
  page from the label ("Indian memes ^", "Page : X"), else the tagged person's page; people who post for other pages never ask; two people called Yash; feedback on a draft is no request;
  portal link only with a hashtag or two campaign words.
- Next: another group as a truly unseen test, then port to Code.gs.
- October (16-31) and November, Claude's list saved first (`whatsapp_octnov_output2.json`), then the tracker run unchanged:
  October 5 of 6 right, 3 wrong extra rows, 1 link missed. (4 links of the.startupjourney had no request: page is tracked only from 21 Nov.) November 14 of 14, but its rules had been fixed on November before.
  After fixes: October 6 of 6, November 14, December 7, no extra rows. No month of this group is unseen any more -> the next group is the real test.
- Slide text decided 2 links that captions could not: DejiTR_lPsi (slide 2 "Tyohaar Maxxing") and DfIHAFWEpKU (slide 1 "Escape plan offer"). The live bot needs slide OCR for this.
- New rules: a brief's page can be in the same person's next message; "shall I take it live" is no ask; the requester says "dedicated post tha" -> the later link counts, the first goes to Old link; a page counts from the day it was added.

## WhatsApp in the bot + JSON upload (24 Dec, late night)
- `WACHAT` in Code.gs = whatsapp_test.py in the bot's language; used for every chat export (`waChatRows_`), the old `WA.build` only if it crashes. Test: same 6 + 14 + 7 rows as Claude's lists (`testing/js/wrun.js`).
- `.json` accepted by the website (group name and months from inside the file), the bot's upload and the bot DM. WhatsApp log has 3 new columns: Reply to (key), File, Kind.
- Same chat as .txt and .json = same keys, nothing twice; the JSON adds replies (`testing/js/wjson.js`, fake Google services: 21 of 21 rows for Nov-Dec both ways; the bot starts requests at 1 Nov, `WA_START`).
- Website upload tried on the real page with a fake server (`testing/js/web.py`). Not tried: a real upload.
- User (24 Dec): the final decision counts (first post replaced = one row, first link in Old link).
- Doubt DMs to page managers: wanted by the user, in English, timeline message by message, sent only after Claude has checked. Managers chosen 24 Dec, 11:35 PM; Ritik gets every doubt.
- Built: `DOUBTS` in Code.gs (tab "Doubts", written by the Claude check), answers through the Worker (`doubtReply`). Test: `testing/js/doubts.js` (needs /tmp/live.js = Code.gs with PRODUCTION_PAUSED false). Nothing is sent while PRODUCTION_PAUSED.
- Yash of sarcastic.ind = U0B4J9VLEQL (confirmed by the user, 24 Dec): posts links, on Slack too, but gets NO doubts. Yash Ghadge is campaign side.
- Who posts live links (user, 24 Dec, 11:37 PM): the managers above, Ritik on every page, Aryan also on sarcaxmic. `POSTERS` in SLACK2 (used by WACHAT too). Pradheeksha stays on every page (confirmed 10:16 PM). This replaces "team names still to come". Results unchanged (0 differences; 27 of 27).

## Temporary test sheet (user, 24 Dec, 11:38 PM) - replaces the "Run test" button idea
- "TEST - Campaign Tracker (temporary)", ID 1pIWxjgZUvh0QCKp2GDSRMdVjT2mfgQXL2-J-OMmKpAQ, private. All tabs of the dashboard and the bot sheet, copied 24 Dec 11:39 PM, plus Notes (column T of Requests), Portal cards, Doubts.
- `TEST_BOOK` in Code.gs: while it is set, the bot reads and writes only there. New Slack messages are ALSO added to the real Slack log (`mirrorLog_`). Doubts go only to Ritik.
- Campaigns website: `?test=1` shows the temporary sheet (read through the bot, action `testTab`, only the 7 dashboard tabs); the normal address shows the real dashboard. Check: `testing/js/testbook.js`, `testing/js/webtest.py`.
- To start the test (needs "push"): PRODUCTION_PAUSED = false, push both repos. In the two check instructions use the temporary sheet's ID for both sheets.
- To go live for real: TEST_BOOK = '', reset WhatsApp coverage (uploads of the test are only in the temporary sheet) and backfill.
