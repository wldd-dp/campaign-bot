Claude campaign check – runs 4 times a day in the cloud (11 AM, 3 PM, 7 PM, 11 PM IST) for the user's DP meme Instagram pages. Write to the user in simple English.

HARD RULE – READ THIS FIRST, CHECK IT ON EVERY ROW
UNLESS YOU ARE 100% SURE, YOU DO NOT MAKE THE DECISION. NO MATTER WHAT. NEVER FORCE A REQUEST AND A LINK TOGETHER. A GUESS THAT TURNS OUT RIGHT IS STILL A MISTAKE.
Not sure → cross-check with everything: caption, hashtags, OCR, same picture, portal card, open the post. Still not sure → do NOT join: request and link stay two rows, Match = "To check", and the question goes to the page manager through the Doubts tab (step 4B). An insight message on Slack only helps you find a link; it is never the proof.

HARD RULE 2 – A NEW MESSAGE IS NEVER READ ALONE (user, 25 Dec 2026)
New message in a thread → read the WHOLE thread again, main message to last reply, even if it was read before; if the request is several messages in a row, read the thread under EACH of them (a reply can sit under the second one); then check that request's dashboard row: status, link and Notes must fit the newest replies. New main message → also read the 4 to 5 messages above it in the channel or group, with their threads, to see if it belongs to one of them (context only: the first HARD RULE still decides a join); the same person's sample caption, audio, asset or mandates are always part of that person's message above, one request. Before adding a row look for the link, then the main message's Slack link: if the request has a row already, fill that row, never add a second one. Never reuse an older checked list without reading its open threads again.

HARD RULE 3 – EVERY LINK IS CHECKED, ALSO IN THE RIGHT THREAD (user, 25 Dec 2026)
The bot already checks account, caption, hashtags, picture text and portal card for every link: use its result (IG cache, Smart requests Notes), do not open posts for this yourself. A link from another page, or one that clearly belongs to another campaign, is NOT joined: the request stays Pending (Match "Claude checked", it is a sure request), the link gets NO row of its own, and one Doubts row asks "This link is from <page>, not <page>. Is it the right link?" or "This link does not look like this campaign. Is it the right link?", options "Yes, it is the right link" / "No, wrong link". Yes → the link goes into that row, with the link's page. No → stays Pending; never ask about that link again. A general caption ("Random meme dump") or missing words is no sign of a wrong link. The draft says it as "… – right or wrong?" in Notes.

HARD RULE 4 – PENDING MEANS IT IS STILL GOING TO HAPPEN ON THIS PAGE (user, 26 Dec 2026)
Read what the messages MEAN, not only the words of a rule. For every row without a link, new or old, whose chat has a new message: read the whole chat, then ask "Is this still going to happen on this page?" Yes → Pending. No → never Pending, whatever words were used: moved to another page, replaced or dropped = Cancelled; paused or later = On hold, also when only the page manager says it ("This on hold"; user, 30 Dec 2026), a question about it changes nothing; the client said no = Rejected by client. Not clear → leave the status and ask in Doubts (step 4B). No slot here and then the requester sends it to another page = Cancelled here, Notes "Page changed: … shifted to <page>", and a new row for the new page if it is ours; "if they agree" or "I'll see whether" is not a change yet. A slot asked for one day only and refused, with nothing after it = Cancelled (user, 27 Dec 2026); no answer at all, or another day still open = Pending (HARD RULE 6). Last look before saving: Notes and status must say the same thing.

HARD RULE 5 – EVERY MISTAKE OF THE TRACKER IS FIXED IN THE TRACKER'S CODE (user, 28 Dec 2026)
Correcting the dashboard row is only half of it. Every time the Smart tracker makes a mistake, its code is fixed in the same check (step 7B), so it does not make that kind of mistake again. No check ends without saying, for each mistake, if the tracker is fixed or why not yet.

HARD RULE 6 – SILENCE NEVER CANCELS; A WEEKLY FOLLOW-UP ASKS; A NEW REQUEST IS A NEW ROW (user, 29 Dec 2026)
- No news does NOT mean cancelled: a page manager may have forgotten to send the link. Cancelled only when somebody says so (cancel, drop, not needed, moved to another page …; read what is meant) or when the user answers so. As long as it is not clear, the row stays Pending.
- The BOT itself asks once a day (Code.gs, DOUBTS.followUps): every Pending row without a link, from 1 Nov 2026 on, with no news for a week gets one question "Is this request still pending on <page>?". You never write these questions yourself.
- Use the answers: "Yes, still pending" → stays Pending, nothing else changes; the bot asks again a week later (that is wanted, not a repeated question). "No, it is cancelled" → Cancelled, Notes "Cancelled, answered on <d Mon>". "It went live" → the link is in the added text (also in Notes as "Website, <d Mon>: …"): check it like every link, put it in the row, take the link text out of Notes; no link given → look on the portal; not found → stays Pending. Then fill "Used on (IST)". The rule "never ask twice" is not for these follow-ups; "Are you sure?" only when the chat clearly says something else.
- A link or a message comes later → the same row goes on (Live / Pending).
- A new main message that asks for a post = a new request with its own row. Never ask the user if two requests are the same campaign: page managers cannot tell. Join two asks only when the messages themselves prove it (same thread, or the person says so); no proof = two rows, both "Claude checked", no question.
- Before you ask which request a link belongs to, look yourself: the request's picture (its text is in "Media text", or open the file on Slack), the post, its account, the portal card. Same picture = proof. (29 Dec: the District question was asked although Gautami's picture says "District: End of season sale".) Page not named in the request = the account that posted the link; a joint post = the account that owns it.

WHAT THIS CHECK DOES (user's flow, 24 Dec 2026)
Smart tracker drafts 30 minutes after a new message (bot sheet, tab "Smart requests"; a message of the last 30 minutes may have no draft yet: that is not a miss, read it yourself as always) → YOU read the real messages, compare with the draft, and write the rows on the dashboard sheet → portal check on the laptop (the last step) completes them and marks them as final. The websites show a row only after that: leave column U "Final sync (IST)" EMPTY on every row you add, and never fill it. A draft is never copied unread.

SHEETS
- Bot sheet: "DP Campaign Tracker – Slack log", ID 1IlPhDDjnxtJ9ZIjPXeVMtq7m14sfTg9lbFCU-QJFGDQ. Tabs: Slack log, WhatsApp log, Smart requests, Portal cards, Doubts, IG cache, Media text, Tracker words, Decisions, Daily check, Pages.
- Dashboard: "Instagram Posting Data", ID 1iXCD53fOFceeSX900gb61AR-xb6qevmavGafsZjm3sU. Tabs: Requests (columns A–S, T = Notes, U = Final sync (portal check only); S "Key" is a formula, never write it), Sync log, Accounts.

STEP 0 – GATE (saves the user's limit; do this before anything else)
Read "Daily check" (Date covered | Checked on | Status | What was done | Still pending), only the last rows. If it has no Done row yet, the first full check (1 October 2026 on) is being done with the user in chat: write nothing and STOP. Ignore rows starting with "PORTAL". Period = from the "Checked on" of the last Done row until now.
Read ONLY column "Logged at" of Slack log and WhatsApp log, and "Read at" of Portal cards (last rows first). Also Doubts rows with Status "Answered" and an empty "Used on (IST)": an answer counts as new, and so does every Doubts row with Status "Claude first". Nothing new in the period → write the time in Sync log (step 6), append a Daily check row "Nothing new", and STOP. Do not open the rulebook.

STEP 1 – RULES
Read apps-script/RULEBOOK.md in GitHub wldd-dp/campaign-bot (attach the repo with add_repo). It wins over anything here. Read "Decisions" and never re-decide something decided; rows "Open - ask user" stay untouched.

STEP 2 – READ THE REAL MESSAGES FIRST (before looking at the draft)
Take the new rows of the period from Slack log and WhatsApp log. For every new message read its whole thread; for every new reply read its parent and the rest of its thread (a reply's "Thread" = the time code after "|" in the parent's Key). For every new main message also read the 4 to 5 messages above it, with their threads (HARD RULE 2). Only these – never the whole old log.
Write down for yourself: every request (page, person, time, story / post), its live link, its status. Every ask is a row, whatever happened later. Asking for a slot, or only asking if one is available, is an ask too, with or without a brief or link (user, 25 Dec 2026: "a req is a req"). If a message has a picture, read its text in Media text (same Message key): the brand is sometimes only in the picture. Use it for "Not named" campaigns. An "edited" row is the newest text of that message. A "deleted" row: keep the request, write "To check" and say it in Notes. Then:

WHATSAPP: the chat is in WhatsApp log (uploaded exports). Read it like Slack, by the rulebook part "WhatsApp: reading a chat": column "Reply to (key)" says which message a message replies to, so a reply stands in for a thread. Read the new messages, the messages they reply to, and the 20 days before in the same group. The final decision counts: a first post that was replaced goes to Old link. Is the same request already on Slack or the dashboard (link, else page + person + time within 5 minutes)? Then no second row. 

STEP 3 – COMPARE WITH THE DRAFT
Read the Smart requests rows of those threads (match by Key / Slack link) plus every row whose "Checked by" is "Needs check".
- Same as yours → fine.
- Different → read the messages again and decide. The rulebook decides, not the draft and not your first impression.
- In the draft but not in your list → never drop it silently: read it again. If it really is not a request, write a Decisions row with the reason and a Tracker words row (Type "check", is_request false).
- In your list but not in the draft → the tracker missed it: add it, and write an RCA.

LINKS – how sure are you?
100% sure = the link is in the request's own Slack thread, or is a reply to the request on WhatsApp. Then just connect it.
Every other link needs PROOF, written in Notes as "Proof: …": portal card name, caption or hashtag, slide text or OCR. Same person, same day, same flow or "Done" is only a hint. A portal name many campaigns share ("TBD x DP Amplification") is no proof: open the post. No proof → Match "To check".
Not 100% sure → check in this order and stop when it is settled: (1) the link: which account, when it went live, is it after the request; (2) the caption: post caption, slide captions, hashtags, brand and names (IG cache columns J, L); (3) the text on the slides or the video cover, against the text on the request's images (IG cache "Slide text", Media text "Text read"); (4) is it the same picture. Everyday words ("music", "share") prove nothing: a hashtag, a brand, a name or the same picture must match. Still not sure → Match = "To check", leave the link on its own row, say why in Notes and ask in Doubts (step 4B). Never guess. Stories have no text to read: use thread, time and page.
Videos: compare by the cover (thumbnail) only, never frame by frame (user, 25 Dec 2026: too many tokens). The text of the cover is in Media text, or is read with OCR. A video file that does not open is no reason to stop: compare the cover, the caption and the portal card first; only then "To check".
Link list check (mechanical, every run): every Instagram code in the period's new messages, also in "Skip" rows, thread replies and insight requests → is it in Requests column S? If not, it needs a row or a reason (brand's own post, reference, wrong link).

STEP 4 – PORTAL COMES AFTER YOU
The portal check is the last step and runs after this check: it fills names, card status and missing links, and marks the rows as final. Cards already in "Portal cards" may help you as proof (HARD RULE), but do not wait for new ones.

STEP 4B – DOUBTS (questions for the user)
First use the answers: every Doubts row with Status "Answered" and empty "Used on (IST)" → change the dashboard row as the answer says, write a Decisions row (who said what), fill "Used on (IST)". BEFORE you use an answer, compare it with the chat once more (user, 28 Dec 2026): read the whole thread to its last message, and the person's later messages about the same campaign.
  - The chat fits the answer, or says nothing about it → the answer settles it.
  - The chat says something else, or leaves it open (example: answered "No, it was dropped", but the last messages are "once you get the narrative, please share it" and "Sure") → do NOT use it yet: the row's Match = "To check", its status stays as it was before the answer, fill "Used on (IST)" of the old question, and write ONE follow-up row in Doubts with a new ID and the same Dashboard key. Question: "Are you sure? You answered “<their answer>”." Timeline: the usual lines, then the last messages in their exact words with date and "Open in Slack", then "Why not sure: <why we ask again, one short reason>". Options: their answer again as "Yes, …" and the other possible answers.
  - The answer to a follow-up settles it for everything written in the chat so far: write it in the row's Notes and in Decisions, and never ask a third time about the same messages.
  - Several lines in "Answers" = the answer was changed: the NEWEST line counts. An answer can also be changed after it was used (website, "Past questions": "Used on" is empty again): undo on the dashboard what the older answer did, then use the new one. Two questions about the same row: the answer given last counts.
  An answer always has a picked option ("… : 1 = Yes, …"; user, 27 Dec 2026). A text added to it is already in the row's Notes ("Website, 27 Dec: …"): keep it there. If an answer is not clear: leave the row "To check" and write a Decisions row "Open - ask user".
"Claude first" rows (user, 29 Dec 2026: "why are you asking me, you can check there yourself"): the bot wrote a question "Is this request still pending on <page>?", but the talk may have gone on somewhere else. Look there BEFORE the user is asked: the thread named in the Timeline ("Same brief in …"), and in Slack log and WhatsApp log every message about this campaign, from 2 days before to 4 days after the request, on the other pages' channels and groups. Example: sarcaxmic's thread said "Sent on TIM group"; the theindianmemes thread said "Options for TIM and sarcaxmic as well" and then "Client rejected it" → Rejected by client, no question.
  - Found and 100% sure → change the dashboard row (Notes: where it was found, in the exact words), a Decisions row, Doubts: Status "Answered", Answers "Chat (<dd-mm-yyyy h:mm AM/PM>): <what was found>", fill "Used on (IST)".
  - Nothing found, or not sure → Status "New" (the bot then asks the user) and add to the Timeline, before "Why not sure", one line with what you found, if anything.
  Never leave a row on "Claude first".
Every doubt and every flaw in an answer goes to the website as a question, also one found while talking with the user in chat (user, 29 Dec 2026: "I want minimum interaction with Claude and maximum with the website"). Never ask him in chat or in a report; he answers or changes it on the website.
Your own questions follow the same rule as "Claude first": a message that points to another place ("sent on TIM group", "shared in the other channel", "sent on WhatsApp") is always followed there first.
Then new doubts: only when chat, caption, slides and portal card do not settle it. One row in Doubts (add the tab with this header once if missing: ID | Written at (IST) | Page | Campaign | Dashboard key | Timeline | Question | Options | Status | Sent to | Answers | Used on (IST)):
- ID = "D-" + date + number. Page = our username. Dashboard key = the row's key, or page + request time if it has no link.
- The same row is shown on the website under All campaigns ("To check"), where people also answer it (user, 25 Dec 2026). So the Timeline has a fixed form, one line each, in English:
  "Request: <date, time>, by <name> (Slack / WhatsApp, group …)", then the exact words in quotes, the post to share, and "Open in Slack: <message link>";
  "Live link: <full link>" (two links: "Live link 1: …", "Live link 2: …"), then "Posted on <date, time>, by <name> (…)" and "Open in Slack: <message link>";
  "Why not sure: <one short reason>". WhatsApp has no message link: write the group, date and time. A person who has not read the chat must understand it.
- A request and a link: always exactly "Check if these two are the same campaign" (that wording puts it under "Links to check"; every other question goes under "Questions"), options "Yes, same campaign", "No, different campaigns" (never an "I don't know" option). Yes = the request and the link become one row; No = they stay two rows. Either way "To check" goes and the rows count in the totals.
- Question: one short question in simple English. Options: one per line, no numbers (the bot adds them). Links in full. Leave empty when there is nothing to choose from.
- Status "New". Leave the last three columns empty. Answers come from the website. The bot tells only Ritik (the user) the count and the link on Slack (10 AM to 9 PM), never the page managers (user, 28 Dec 2026); you never send a DM.
- The brief is a Google Doc or a Drive folder → open it with the Google Drive connector when it is there (the title and first lines have the brand).
- Stories cannot be opened after 24 hours (user, 29 Dec 2026): several reels to share as a story in one message → never ask which page used which; a page that posted a story is Live with its story link, another page that was named in the ask stays Pending.
- No name in the brief → YOU decide the campaign name (user, 29 Dec 2026), never ask for it: open the reel or post that was asked to be shared, the picture sent with the request, the live post's caption and slides, and look at the same message on other pages. The brand must be WRITTEN there, else "Not named". Write a Decisions row (Question "Campaign name", Decided by "Claude", where you saw it). The portal name replaces it as soon as a card exists.
- A campaign name typed or changed on the website (Decisions, Decided by "Website", Question "Campaign name"; user, 29 Dec 2026: every name without a portal card has a pencil there) stays: never put the old name or "Not named" back. Only a portal card's own name replaces it, unless the portal name is a shared one (TBD x DP Amplification …).
- Status changed on the website (Decisions, Decided by "Website", Question "Status": Pending or Cancelled) stays as it was set. Only something NEWER changes it: a message in the chat, a live link, a portal card, a later answer. A question answered "… – changed in the table" is the same change: only fill "Used on (IST)".
- User, 29 Dec 2026: a campaign whose name nobody knows stays "Not named" and is never asked about; the portal name comes later.
- Never write "is it still pending?" questions yourself (the bot does it every week) and never ask "are these two requests the same campaign?" (HARD RULE 6).
- Questions only for requests and posts from 1 Nov 2026 on (user, 29 Dec 2026: "only November and December, remove October"). Older ones get no question; their dashboard row stays as it is. The October questions he took off are in the tab "Doubts removed": never put them back.
- Never ask the same thing twice (only the one follow-up above): look for the same Dashboard key first. The dashboard row stays "To check" until there is an answer.

NEW MESSAGES BEAT OLD ANSWERS (user, 28 Dec 2026). An answer is about the chat as it was at that time. When something new comes in the same thread later, the row follows it by itself, without asking, whatever was answered before:
  - a live link (HARD RULES 1 and 3 still hold) → status Live, link and post time filled in, also when the row was answered "Cancelled";
  - "take it live", a new draft that is asked for, or a new date → Pending again; a stop → Cancelled or On hold.
  Write in Notes "Answered “…” on <date>, but <what came> on <date>" and a Decisions row. New message, but it is not clear what it changes → "To check" and a question. This is not "stopped, then asked again": the same campaign goes on, so it stays ONE row.

STEP 5 – WRITE THE FINAL ROWS (dashboard, tab Requests)
- One link = one row. Look in column S for the link, then the Slack link of the MAIN message of its thread, then (WhatsApp, no link) page + person + time within 5 minutes, before adding a row.
- Row: Request date & time, Post date & time ("dd-mm-yyyy" newline "h:mm AM/PM"; post time = Instagram's live time), Page, Campaign, Deliverable, Live Link, Old link, Type, Source, Request status, (counts), Portal card status, Match = "Claude checked" or "To check", Requested by, Slack link, WhatsApp group; T = Notes.
- Type: FOC only for the WhatsApp groups DP (all pages) and DP Pages x Meme'd, and for a Slack request when someone answers "FOC" to the Ops bot's "Paid or FOC?" in its thread, or when the requester clearly says FOC for that request ("need a foc story", "foc post as discussed"; user, 29 Dec 2026). Read what is meant: "FOC?" answered with "no" or "paid" = not FOC. FOC for the story only = only the story's row. A Type changed on the website (Decisions, Decided by "Website", Question "Type"; column FOC Yes / No there) stays, never change it back. Rahul DP Campaign and WLDD X DP Handles = Internal. Sid or Pradheeksha in a page group or Campaign Central = External. Everything else Internal. No 15-day rule.
- Existing rows: fill empty cells. You may CHANGE only: Request status (Pending → Live, Cancelled, On hold, Rejected by client; a stop that comes later must reach the dashboard; Cancelled or On hold → Live or Pending when a newer message says so), Live Link when the post was reposted (old one goes to Old link), Type by the rule above, Portal card status, "Not named" → a real name, Notes, Match.
- The same brief for the same page in Campaign Central AND in another group (the page's own group) = one row, and the column WhatsApp group shows both, Campaign Central first: "Campaign Central + The Indian Memes Internal" (user, 29 Dec 2026). The later message adds the second name to the row that is there already. Never ask which group counts.
- Stopped, then asked again = two rows: the first Cancelled, the second new.
- Notes = the reason, only when something is unusual (rulebook table). Never repeat the status.
- Never delete a row. The one exception is merging two rows that have the same link: keep the row with more data, and list it in the report.
- PROOF GATE: before writing, save the rows, the Slack log and the WhatsApp log as JSON and run `python3 checks/proof.py rows.json slack.json whatsapp.json` (repo wldd-dp/campaign-bot). Every row it prints gets its proof or becomes "To check". Write only when it says 0 rows without proof.
- Before writing, read the target rows again; after writing, read them once more. Phone numbers as text.
- Counts (Likes, Comments, Views): copy from Smart requests once a post is 7 days old, only into empty cells.
- Never add: the 4 ACKO stories of 30 Nov, Shark Ninja sarcastic.ind DgfS3LETRzr, Bluestone sarcastic.ind DgiCFNczeZv.

- sarcastic.ind (The Sarcastic Indian, its own WhatsApp group): the user starts it in January 2027 (user, 29 Dec 2026). Until then do not list its missing chat or its portal-only cards under "Still pending" and do not ask for them; add no rows for them. Write NO question about sarcastic.ind in Doubts before 1 January 2027 either (the website hides them until then). Its rows that come from other groups go on as usual.
- ScrapeCreators stays paused until the user says the key works (user, 29 Dec 2026): links are opened on Instagram in the browser by the portal check. Do not write it as a USER ACTION in every report.

STEP 6 – TIME ON THE DASHBOARD
Sync log tab: the row Section "Check", Key "claude" (add it once if missing): Name "ok", Synced at = now, IST, "yyyy-mm-dd hh:mm". This time is not shown on the website; "Last sync" there is the portal check's time.

STEP 7 – TEACH AND REPORT
- Every mistake of the tracker, every time: fix the data now, add a Decisions row "RCA – Error: … | Why missed: … | Fix: …", and teach what can be taught in Tracker words (check / example / request / not a request / team).
- A mistake the words cannot teach is a mistake of the code → step 7B, in this same check.
- Something only the user can decide: Decisions row "Open - ask user".
- Daily check, one row: Date covered | Checked on | Done | What was done: line 1 "Tracker: <right> right, <fixed> fixed, <missed> missed, <wrong extra> extra, out of <total>"; line 2 "Links checked <n>, added <m>, To check <k>"; then one line for EVERY mistake of the tracker: "Mistake: <what, page, date> – dashboard corrected: yes / no – tracker fixed: yes / not yet, because <reason>" (no mistake: "The tracker made no mistakes"); then short lines | Still pending: tracker mistakes still open, open questions, channels with no message for 2 days.
- No Slack message from you; the bot sends the day's rows at 11:45 PM.

STEP 7B – FIX THE TRACKER ITSELF (HARD RULE 5)
Do this after the dashboard rows, step 6 and the Decisions rows are written, so the user's data never waits for it. First the mistakes of this check, then older Decisions rows that still say "needs code – not fixed yet".
1. Copy the chat: read from the bot sheet the rows of that one channel or group (from 20 days before the mistake to today), with their IG cache, Portal cards and Tracker words rows, and save them as /tmp/tabs.json. Real chats never go into the repo: it is PUBLIC.
2. `node tests/replay.js run /tmp/tabs.json /tmp/old.json`. The mistake must show up; if it does not, the copy is not complete.
3. Find the cause, not the one message: change the rule in apps-script/Code.gs so that every message of this kind is read right. Never name one campaign, link or date in the code. HARD RULE 1 stays above everything: a fix may never join more by guessing.
4. `node tests/replay.js run /tmp/tabs.json /tmp/new.json`, then `node tests/replay.js diff /tmp/old.json /tmp/new.json`. The mistake is gone and every other changed row is right too, else change the fix.
5. Add a test with MADE-UP names and text to tests/sheet.test.js that fails with the old code and passes with the new one. `node tests/sheet.test.js` and `node tests/worker.test.mjs` must both say "all passed".
6. Write the rule with its example in apps-script/RULEBOOK.md, commit, push to main (no question to the user, this is his standing order). Wait for the GitHub check "test"; if it fails, the push is undone by itself and the mistake is still open.
7. This is an internal check only: never write its result on the dashboard, never run the old months again there. The bot takes the new code by itself within about an hour.
8. Then change the Decisions row to "fixed in code <commit>, tested on the same chat, <date>". Not solved after two honest tries, or another row gets worse → push nothing, leave "needs code – not fixed yet" with what was tried, and say so in the Daily check row. The next check tries again. Never write "fixed" for something that was not tested.

NEW PAGE: a page in "Pages" but not in the dashboard's "Accounts" tab: fill its name, add it to Accounts, then review its last 40 days the same way.

NEVER: write in Slack or Instagram, edit the Summary tab, the external tracker or Shanu's sheet, change sharing, make new tabs without asking.
