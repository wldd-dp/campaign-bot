# Campaign tracking rulebook

Dec 23, 2026 · @WLDD DP Team

## How to use this rulebook

**Fetching data:** whenever data is fetched from a date (Slack backfill or a WhatsApp upload), the bot also reads the 20 days before it by itself (fetch from 1 Dec → reads from 11 Nov), because links and follow-ups can belong to earlier requests. Nobody has to fetch the older part by hand. **WhatsApp exports go in Drive** (“Campaign bot – WhatsApp exports”, one folder per group – the folder name is the group). Exports can also be uploaded on the campaigns website (Backfill → WhatsApp groups → Upload): the file goes straight into the group’s folder (made automatically if it does not exist – the group name is taken from the export’s file name), with a progress bar. The bot reads them from the backfill form (WhatsApp groups) or by itself every hour, saves only messages it does not have yet, and moves the file to “Done” (deleted after 45 days). Big zips are fine: only the chat text and the images needed are read. The same message exported from two phones is recognised by group + minute + text (sender names differ per phone); before adding, the overlap with the saved chat must match, else nothing is added and the user gets a DM.

**Mandatory (user’s rule, no matter what):** the Smart tracker and Claude both follow this rulebook before every check. Claude reads it at the start of every run. The Smart tracker’s code is kept in line with it: every rule added here is also put in the code, and the “Code status” table at the end lists any rule not in the code yet. If the code and this rulebook ever disagree, the rulebook wins and the code is fixed.

This is the one set of rules for campaign tracking. The Smart tracker (bot code), the AI (Gemini) and Claude all follow it, and their outputs are compared against it.

- **Smart tracker** follows these rules as code. A rule that is not in the code yet is listed as a code fix in the daily report.
- **AI** gets this rulebook with every question, plus past examples of mistakes.
- **Claude** applies it in every check and writes an RCA whenever someone breaks it.

**When two rules seem to clash, this order wins:**

1. A decision written in the Decisions tab for that exact message or link.
2. The link: one live link = one campaign = one row.
3. “A request is a request”: when in doubt, a real ask is kept as a row (Pending), never dropped.
4. The rest of this rulebook.

**How rules change:** only the user adds or changes a rule. Claude proposes changes in the daily report or in chat; once the user agrees, Claude updates this rulebook, the bot code and the AI instructions together, so all three stay the same.

## How the tracker works end to end

*Diagram: Every request reaches the dashboard by itself; Claude checks and teaches (campaign tracker · sources to dashboard, with the checks)*

Slack channels · logged live by the bot\
WhatsApp groups · exports you upload\
Instagram · owner, time, counts\
Portal · creator.wldd.in cards\
Bot sheet: Slack log + WhatsApp log · every message and thread reply, written like a chat\
Smart tracker (rules) · runs on every new message, free · requests, live links, status\
AI (Gemini Flash) · reads the same chat on its own · second opinion, free\
Claude teaches\
Compare rules and AI · agree: Bot · disagree: To check\
Dashboard · Requests tab (final data) · bot adds every request · one row per link · fills blanks only\
Claude check (cloud, 4 times a day) · reviews every new row and message · fixes rows, writes RCAs, teaches\
Portal check (laptop, daily) · campaign names, Approved status · portal-only posts, FOC back\
Nightly code check, 11:45 PM Slack DM to you · missing rows, Claude missed, the report of every check

Messages flow in from Slack (live) and WhatsApp (uploads) into the bot sheet. The Smart tracker and the AI each judge them on their own; where they agree the bot adds the row to the dashboard as “Bot”, where they disagree as “To check”. Claude reviews every new row four times a day, fixes mistakes and teaches both; the portal check adds campaign names once a day; a code check every night lists anything still missing and sends you the report at 11:45 PM.

**Who does what:**

| Step | Who | When | Cost |
| --- | --- | --- | --- |
| Log every Slack message and thread reply | Bot | Instantly | Free |
| Log WhatsApp | Bot | When you upload a chat export | Free |
| Draft requests, links, status | Smart tracker | On every new message | Free |
| Second opinion | AI (Gemini 3.8 / 3.6 / 3 Flash) | In batches | Free |
| Add rows to the dashboard | Bot | Minutes after a message | Free |
| Review, fix, RCA, teach | Claude | 11:13 AM, 3:13 PM, 7:13 PM, 11:13 PM | Your Claude limit |
| Portal cards and names | Claude, on your laptop | Once a day (2–11 PM) | Your Claude limit |
| Missing-row check + report | Bot | 11:45 PM | Free |

- **The AI is Gemini only:** 3.8 Flash, then 3.6 Flash, then 3 Flash (20 checks a day each, 60 in all). Flash Lite, Gemma, Kimi and DeepSeek are not used. Past 60, rows are marked “Needs check” and Claude decides them.
- **The AI checks in batches, a few times a day**, never one message at a time, so 60 a day is enough on busy days.
- **The rulebook has one master: this doc.** A copy lives in GitHub (apps-script/RULEBOOK.md). Every change to this doc is copied there in the same go. The AI gets the GitHub copy with every check; Claude reads it at the start of every run and adds new worked examples to both.

## Pages and sources

The tracked pages are the ones in the bot sheet’s **Pages** tab. Today that is 17: theindianmemes, thedopeindian, freshindianmemes, sarcaxmind, tandoorimemes, totalchutzpa, indian.standup, indiansavagetexts, sarcaxmic, news.parody, theinternet.club, reelyflix, jhalla.wallah, unemployed.graduate\_, \_relatablegram\_, sarcastic.ind, the.startupjourney.

| Source | How it reaches the tracker | Which page |
| --- | --- | --- |
| Slack campaign channels | The bot logs every message and thread reply in real time (Slack log tab) | The channel’s page; the Fresh Indian Memes channel = freshindianmemes, sarcaxmind, tandoorimemes, totalchutzpa |
| Rahul DP Campaign (WhatsApp) | Chat export uploaded in the bot DM (WhatsApp log tab) | The page named, or the page of the person tagged / the link posted |
| Page groups, e.g. The Indian Memes Internal (WhatsApp) | Chat export upload | That page |
| WLDD X DP Handles, DP Pages x Meme’d, DP (all pages), Campaign Central (WhatsApp) | Chat export upload | The pages named in the message |
| TSI group (WhatsApp) | Not uploaded yet | – |
| creator.wldd.in portal | Read daily by the portal check | The card’s page (the link’s owner) |
| Instagram | Facts for each link: owner, live time, type, and likes/comments/views at day 7 | The link’s owner |

**New page:** adding the Campaign Tracker bot to a page’s Slack channel adds that page everywhere (Pages tab, dashboard, websites, checks), with a 40-day catch-up of Slack, WhatsApp and portal.

**WhatsApp is only as current as the last upload.** Slack is always current.

## What counts as a request

**A request is a request.** Every ask to post, take live or reshare something on one of our pages is its own row, whatever happened to it afterwards: Live, Pending, On hold, Cancelled, moved to another page, or rejected by the client.

**These are requests:**

- A brief (in the message, a doc, a PDF or a Drive link) shared with the page team.
- An asset or creative with “take it live”, “please post”, “kar dena live”, “ye kar dena”, “schedule kar dena”, “possible to post?”, “slot abhi?” + asset.
- A story or extra post asked **inside a thread**, even an old thread or an insight-request thread (“reshare this in story”, “on story also”).
- Every page named in one brief is its own request (“Pages: theindianmemes, sarcaxmic, indiansavagetexts” = 3 requests).
- Post + story asked together = 2 requests.
- Different briefs from the same person back to back = separate requests.
  - **A follow-up is not a new request.** When the same person, in the same channel or group, a few days after a brief or campaign announcement, sends “please take it live” (with or without the asset) and **no new brief**, it belongs to the earlier request: one row, request time = the earlier message. (Example: Prabhleen’s 3 Dec Mahindra Kabira announcement + her 6 Dec “please take it live” = one request.) A new brief, a different brand or a different asset is still a new request.
- A request that never went live, was put on hold or was dropped still counts.
- A live link of our page with no ask found is still a campaign: it gets a row, and the ask is looked for (own thread first).
- **An asset or reel link plus an edit instruction** tagged to the page admin, even with no “take it live” words: “Isme Amol wala part katna hai”, “cut this part”, “make a post from this”. (Example: Sid’s 7 Dec Amol Parashar / Call Me Bae message in The Indian Memes Internal.) This holds in WhatsApp as much as in Slack.

**These are not requests:**

- Insight requests: “please share insights”, “upload insights on the portal”, portal insight links. A link inside an insight request is never a new campaign.
- Approving a draft of an existing request (“this is approved”, “gtg”, “which one is approved”).
- Edits on a post already live: move a slide, change the caption, add tags or mandates, use this music, remove something.
- Chasers: “live link?”, “any update?”, “is this done?”, “when will it go live?”.
- “Please check” pings, “brief here / X will be your POC” intros, status updates (“not live yet”).
- The page team talking among themselves.
- A WhatsApp message about a campaign that was asked on Slack (that is an insight or follow-up message).
- A request redirected to another channel (“share this in the FIM channel”): the request is counted where it is re-sent, once.
- **Instagram repost or comment asks** (“repost this from Indian Memes”, “comment on this from the pages”): using Instagram’s own Repost button or commenting is not a post on our page. No request row, no live link. Judge by context, not by the word: “reshare this in story” or “post this” is still a request.

**When unsure:** if no existing row covers that page and campaign, it is a new request (Pending). A missing request is worse than an extra row, because an extra row is visible and gets fixed.

## Deciding the page

Use the first rule that gives an answer:

1. **The live link’s owner.** Once a request has a live link, the page is whose post or story it is (from Instagram). This beats everything below.
2. **A page named in the ask** (“take live on tim”, “Page: sarcaxmic”, “on indianmemes”). Short names count: TIM = theindianmemes, TSI = sarcastic.ind, FIM = freshindianmemes.
3. **The Slack channel.** A page’s channel = that page. The Fresh Indian Memes channel = one of its 4 pages: use the page named, else the link’s owner; with neither, write “FIM channel – page not mentioned” and mark it To check.
4. **A page-only WhatsApp group** (e.g. The Indian Memes Internal) = that page.
5. **The person tagged.** In a shared group, the page of the page-team member who was tagged and who posts it (Shivalika = theindianmemes, Chanda = sarcastic.ind, and so on).
6. **Nearby messages** in the same thread or the minutes around it.

A request in one page’s channel that names another page belongs to the page named, and it is counted once (where it was finally asked).

**Two teams.** The **campaign team** (anyone: Shanu, Smayra, Pradheeksha, Sid, Rajdeep, Gamana…) sends the requests. The **page team** posts them and answers for their pages. A page-team member is never the requester.

**Page team** (who answers for which page, 99% of the time; not a hard rule). Ritik is on every page, so his name never decides the page.

| Page | Page team |
| --- | --- |
| theindianmemes | Supriya, Shivalika |
| sarcaxmic | Shivalika, Aryan |
| *relatablegram* | Ritik |
| indiansavagetexts | Aaditya |
| freshindianmemes, sarcaxmind, tandoorimemes, totalchutzpa | Kratika |
| unemployed.graduate\_ | Khushi Chanchal (same person, either name) |
| indian.standup | Aryan |
| thedopeindian | Khushi Chanchal |
| news.parody | Priyanka |
| jhalla.wallah | Shivalika |
| theinternet.club | Ayush |
| sarcastic.ind | Chanda, Yash |
| reelyflix | Ritik |
| the.startupjourney | Pratiksha |

**Using the page team when no page is named** (mostly shared WhatsApp groups like Rahul DP Campaign):

- An ask belongs to the pages of the page-team member it **tags**; if nobody is tagged, to the pages of the page-team member who **answers** it (“Ji”, “on it”). (Example: Shanu, 4 Dec 11:31 AM, “Ye kar dena na live please”, answered by Chanda = sarcastic.ind, not theindianmemes; 11:36 AM “@Shivalika this is approved, please take it live” = Shivalika’s pages.)
- The page-team member who **posts** the link narrows it further: a link posted by Shivalika goes to an ask for her pages.
- **“Schedule kar dena” + mandates or hashtags + an asset, tagged to a page admin, is a request.** (Example: Shanu, 4 Dec 9:20 PM, Angel One mandates #TheSoundOfAngelOne + “ye subha ke liye schedule kar dena” to Shivalika → link DgkX\_7\_k0NA on 5 Dec.)
- A link to one of our pages’ **profiles** (instagram.com/theindianmemes) names that page, just like writing its name.

## Matching live links to requests

**One live link = one campaign = one row.** There are never two campaigns in one post. If two rows share a link, they are merged into one.

Tracking works in two separate steps:

1. **Every request gets a row first**, the moment it is asked, with or without a link (Pending until a link comes).
2. **Every link found is then connected to the request it belongs to.** The link fills that request’s row. It never makes a second row for a request that already has one.

**How long a link can take:** on Slack most links come within 48–72 hours, on WhatsApp often after 4–5 days. Those are only the usual cases: the longest gap seen on the dashboard (Sep–Dec 2026, 377 rows) was 14.2 days. So every search for a request looks back **20 days**, never further. A follow-up (“please take it live”) that comes more than 20 days after the brief is treated as a **new request**, with its own time.

**Step A — the usual cases (connect straight away):**

1. The link is a **reply in the request’s own thread**. This always wins, however late.
2. The link is in the **next message or the next few messages** after the request, for that page, by the requester or the page team.
3. The link is inside a thread, and the **request is in that thread or 2–3 messages above it**.
4. **WhatsApp:** a link posted by the person who was tagged in an ask (or by their page), after the ask.

**Time alone never decides.** In Step A too, when the open request is more than a day older than the link, its brand or campaign must match the post (caption, tagged brand, portal name). If it does not match, the link goes to the newer request it does match, or gets its own row marked “To check”. (Example: Sid’s 7 Dec Amol Parashar link must not join his 1 Dec Hotstar brief, which was on hold.)

**A follow-up closes with its brief.** When a link is connected to a brief, the same person’s short “approved / please take it live” messages between that brief and the link (no brief, hashtag or mandates of their own) belong to it and are closed too. They must never be left open for another link to take. (Example: Shanu’s 4 Dec 11:36 AM “this is approved, please take it live” was the Lenovo x Intel follow-up of his 20 Nov brief; it must not be given to the Angel One link the next day.)

**Two asks could fit one link → brand check.** When two open asks (or an ask and an old request) could fit the same link, compare each ask’s hashtags and brand words with the post’s caption and campaign name (the **portal card’s name** when the link has a card – the daily portal check puts cards in the dashboard – else the name from an insight request), and take the one that matches. (Example: the 4 Dec 9:20 PM ask had “Mandates: #TheSoundOfAngelOne”, and the post’s caption has the same hashtag, so the Angel One link belongs to that ask.) Only if the brand check cannot decide, take the ask closest before the link and mark it “To check”. The caption is read from Instagram once (one lookup) and kept in IG cache.

**Step B — the leftovers (connect only when very sure):**

After step A, take every **request with no link** and every **link with no request** (from the last 20 days) and try to pair them. A pair is made only when the evidence clearly agrees:

- the same page, and
- the **same brand or campaign**: the Instagram caption, tagged brand or collab account, or portal campaign name matches the brief, and
- the same kind of post (a story link pairs with a story ask, a post with a post), and
- the link went live **after** the request.

If two requests could fit, or anything does not match, **do not pair**. Leave the request as Pending, give the link its own row, and mark both “To check” so Claude decides. A wrong pair is worse than an unpaired one.

**Step C — the OCR check (every time you are not 100% sure).** 100% sure means only: the link is in the request’s own thread; or the post’s hashtag or portal name matches the request; or (Slack) the link came in the same conversation flow within a day. Everything else gets the OCR check – the tracker and Claude alike – for example a slot asked two days before and the draft sent later, an ask without a page name, the only open request of the page, brand words only, or WhatsApp with several talks going on. First the **caption check** – caption, each slide’s caption, hashtags, portal / insight name (all in hand from the one lookup, so fast and free); only if that does not settle it, **OCR** on the slides or the video’s thumbnail. The check can confirm the link, move it to the right request, or leave it “To check”. **OCR runs on every link** (the account has 6 hours of script time a day): doubtful links first; sure links (same thread, hashtag…) get it as an extra check that never moves them – it only adds “OCR” to their checks, or a note when the meme and the request share no words. If the meme clearly matches a **different** request better, the link still stays, but the row is marked “To check (OCR mismatch)” and Claude rechecks it (catches a link posted in the wrong thread). OCR reads Hindi and English text; words are compared letter by letter, so Hinglish works too. **Images are saved at the first lookup** (Drive “Campaign bot media/Posts”), so OCR never needs a second Instagram call, and saved images are deleted after 30 days. **Collab posts:** a post owned by a brand with our page as a collaborator counts as our page’s post. **Stories** cannot be saved (the Instagram data service has no live-story lookup) – their text is never read. **Likes / views:** when the portal card already has them, the day-7 Instagram re-check is skipped. **Post time** can also be read from the link code itself, as a backup when a lookup fails. **The page comes first, then the hashtag:** a link’s page is always its Instagram account, and only that page’s requests are compared. On Slack the channel already fixes the page (except the FIM channel, where the link’s account picks one of its 4 pages). On WhatsApp one brief often names several pages with the same hashtag – each page is its own request, so the hashtag only decides between requests of the same page. If the same page has two open requests with the same hashtag (the campaign asked twice), the hashtag cannot decide: use the thread / conversation flow, else OCR, else “To check”. **Photos sent with a request** (WhatsApp and Slack) are read once – their text is kept for good – and only a small preview and a visual fingerprint are kept, not the full photo (videos are kept 30 days). **Image check:** when the live post is the same picture as a photo sent with exactly one open request of that page (the fingerprint still matches when the post is resized, cropped to 4:5 or square, or has a caption band on top), that request wins, before the word count; on a sure link it is added as a check. Every row lists all the checks it passed (same thread, conversation flow, hashtag, caption words, portal name, OCR, same picture) – the more checks, the surer. Compare what the request showed with what went live:

- **The request’s side:** the text in the request’s images. The **final creative** is the image the campaign team approved (“approved”, “gtg”, “good to go”, “take this live”, “go ahead”); the request message’s own image counts too. A video counts by its thumbnail.
- **The live post’s side:** the post caption, **each slide’s own caption** (Instagram allows one per slide), and the **text on every slide** (the campaign slide is often slide 5, 6 or 10).
- **Pair** only when one open request clearly matches (shared hashtags such as #TheSoundOfAngelOne, or several shared brand words) and no other request comes close. Otherwise leave it for Claude, with the best guess written in “Why”.
- Never needed when the link is in the request’s own thread or the next messages (Step A). Expect 1–2 cases a day.
- **Cost:** one Instagram lookup (the slide images and captions come in the same answer); reading text from images is free (Google Drive). Images are kept in Drive “Campaign bot media”; the text read goes in the **Media text** tab and in IG cache (Caption, Slides, Slide captions, Slide text).
- **WhatsApp:** images are only there when the chat is exported **with media** (zip); the bot keeps that window’s images in Drive and reads them only when needed.

**Never:**

- Join a link to a request that **already has its own link**.
- Join a link to a request whose **content does not match**, even if it is the nearest one in time. (Example: Sid’s 7 Dec Amol Parashar link is not his 1 Dec Hotstar brief.)
- Join a link to an ask **meant for another page** or another person. (Example: Shanu’s 4 Dec 11:31 AM ask was for Chanda / sarcastic.ind, not theindianmemes.)
- Treat a link inside an insight request as a new campaign.
- Drop a link because its request is in an earlier month or was never logged in this run.

**Requests and links across months:**

| Case | What happens |
| --- | --- |
| Ask in Nov, link in the same thread in Dec | The Nov row gets the link: Status Live, Post date in Dec |
| Ask in Nov, link in Dec in a later message, not in the thread | Matched by content to the open Nov request; the Nov row gets the link |
| Message in Nov, the ask made in a Dec reply | A Dec request: its date is the reply’s own time |
| Ask in a Nov reply, link in Dec | Same as the first two: the Nov row gets the link |

- **A row belongs to the month of the ask.** “Track December” means every ask made in December **plus** every link that went live in December, even when it fills a November row.
- **Replies count by their own date.** A December check reads every December reply, including replies to older threads.
- **Every check looks at open requests and unpaired links from the last 20 days** when connecting. Nothing older than that.

**Special links:**

- **instagram.com/share/… links** are opened by the bot to get the real post or story link. If one cannot be opened, match it by post time.
- **Story links** (instagram.com/stories/page/id): the page is in the link; the live time is read from the story id.
- **Reference links** shared inside a brief before the post (examples to copy) are not live links.
- **A link shared as an example or to ask an opinion** (“will this work?”, “ye chalega?”, “something like this”, “for reference”) is not a live link, even when it is a post of our page. Read the words with the link and the replies to it, not only the link.
- **A post removed and reposted** stays one row: the new link in Live Link, the old one in Old link.
- **A live link with no ask found** still gets a row (Source Slack or WhatsApp, campaign from the portal later).

## Status

| Status | When |
| --- | --- |
| Live | The request has its live link |
| Pending | Asked, no live link yet, nothing says it stopped |
| On hold | The requester said hold, pause, skip for now, later, “we can pause as of now”, “Thursday with new copy” |
| Cancelled | The requester said drop it, cancel, not needed, “client gave some other direction”, or moved it to another page (“replace page X with Y”) |
| Rejected by client | The requester says the client rejected it |

- Only the **requester’s side** changes a status to On hold or Cancelled. A page-team question (“is it cancelled?”) with no answer changes nothing.
- A later live link turns On hold or Pending into Live.
- Only Claude can mark a row “Not a request” (and then removes it from the dashboard, with a reason in the Decisions tab).

* **Hold, pause, skip, later and cancel words count the same in WhatsApp as in Slack threads.** (Example: Sid, 1 Dec, The Indian Memes Internal: “Pls HOLD for today… Thursday with new copy” = the Hotstar brief is **On hold**; it stays On hold until a link for *that* brief comes.)

## Type and Source

**Type has only three values: Internal, External, FOC.**

| Where the request came from | Type |
| --- | --- |
| Slack | Internal, never FOC |
| Rahul DP Campaign (WhatsApp) | Internal, never FOC (whoever shares it) |
| Any card on the portal | Internal or External, never FOC |
| WLDD X DP Handles (WhatsApp) | Internal, whoever shares it (Sid and Pradheeksha too) |
| Page groups (The Indian Memes, The Sarcastic Indian, …) and Campaign Central, shared by Sid (Sudarshan) or Pradheeksha | External |
| Those groups, anyone else | Internal |
| Portal-only post (no request found) | Internal |

**FOC rule (WhatsApp from other groups only):**

1. Live for less than 15 days: stays Internal / External.
2. At 15 days with no portal card: becomes **FOC**.
3. Between day 15 and day 30: if a portal card appears, it goes back to the Type the rules give it (External when Sid or Pradheeksha asked in a page group or Campaign Central, else Internal) – never Internal by default.
4. After 30 days: leave it as it is.
5. A Pending request is never FOC.

**Source** is one of: Slack, WhatsApp, Portal, Portal + Slack, Portal + WhatsApp. A request never comes on both Slack and WhatsApp; a WhatsApp message about a Slack campaign does not make it “WhatsApp”.

## Filling each field

| Field | Rule |
| --- | --- |
| Request date & time | Time of the message that made the ask (not the brief’s later edits, not the live time) |
| Post date & time | Always the **Instagram live time** of the link; else the portal’s posted time; else the time read from the link id. Never the portal add date or the time the link was shared |
| Page | See “Deciding the page” |
| Campaign / Brand | The **portal’s campaign name** once a card exists; before that, the name from the chat (brand, brief title, hashtags); else “Not named”. Names from Shanu’s sheet are never used |
| Deliverable | Post, Reel, Carousel or Story, from Instagram once live (the real type wins over what the brief said) |
| Live Link / Old link | The request’s live link; a removed-and-reposted post keeps the old link in Old link |
| Requested by | The person who asked, never the page team. Phone numbers are replaced by the saved name (+91 78929 62479 = Shanu, +91 93110 67678 = Smayra) |
| Slack link / WhatsApp group | The ask’s Slack link; the WhatsApp group name exactly as in the WhatsApp log (“Rahul DP Campaign”, not “Rahul grp”) |
| Likes, Comments, Views | From the Instagram API **7 days after the post went live** (final numbers). Portal numbers only where the API has none |
| Portal card status | Only the latest: Approved beats Rejected |

- **Request time is the ask, not a later message.** (Example: Sid’s Hotstar brief was sent at 10:46 AM on 1 Dec; 12:31 PM was a later message in the same chat, so the request time is 10:46.)
- **Campaign names are clean.** No links inside a name, no generic words alone (“Ad”, “Brief”, “Campaign”). Use, in order: the portal name; the name in an insight request for the same link (“Campaign name – X Post link – …”); the brand or title in the brief (“Spotify Wrapped”, “Diet Coke x BLUORNG”); else “Not named”.
- **Post type is never guessed.** It comes from Instagram (post, reel, carousel, story). Until Instagram answers, leave the brief’s type; never write “Carousel” by default.
- **A story’s post time is the time read from the story id**, not the time the link was shared. (Example: District story 4043090773989538348 went live 12:16 PM on 2 Dec; it was shared at 12:20.)

**Dates** are written as dd-mm-yyyy with the time on the next line (h:mm AM/PM, IST).

## Portal rules

- **Late cards go to the month the post went live, and are flagged.** A card added in December whose link went live in November belongs to **November** (the live date decides the month, never the card’s add date). Its row is filled or added with the November post date, and the daily summary lists it as a late card: “Late portal card: November +1 – <page> <link> (added 10 Dec)”, so you know an older month changed after it was counted. Cards can come up to ~25 days late, so a month is final only around the 25th of the next month.

- The portal (creator.wldd.in) is **read only**: never log in, never type a password, never upload anything without asking.
- Read it by **date filter only** (no page filter), covering posts from **45 days before** the period, because cards are often added days or weeks late. Keep cards by the date they were added.
- A card is matched to a dashboard row **by its link** (link = primary key). It fills the campaign name, Portal card status, the “Portal +” source and missing likes/comments/views.
- A card with no row becomes a row: Source Portal, Type Internal, status Live.
- **Rejected cards:** ignored unless the card’s page matches and a Slack or WhatsApp request exists. Always ignore “\[AUTO REJECTED\] The link does not belong to the profile”.
- A post with both an Approved and a Rejected card = one row, status “Approved”.
- A portal card appearing within 30 days moves a FOC row back to Internal / External.

## Dashboard rules

The dashboard sheet’s **Requests** tab is the final data. The dashboard and the 3 websites read only that tab.

- **One row per link.** Before adding a row, check column S (Key) for the link, the Slack link, or (WhatsApp, no link) page + requester + request time within 5 minutes, whatever the group is called.
- **The bot adds every tracked request by itself** (column O: “Bot” when rules and AI agree or there is a live link, “To check” otherwise). It only fills empty cells and never overwrites.
- **A row added by hand gets every column from the tracker** (Smart requests): request time, Requested by, Type, group, campaign – not only the link and post time. Requests from before the bot's start date are not added by the bot, but a dashboard row with the same live link has its empty cells (and a “Not named” campaign) filled by the bot.
- **Claude reviews every new row:** right → O = “Claude checked”; wrong detail → fixed; not a request → a Claude answer goes in Tracker words first (so the bot does not add it again), then the row is removed.
- **Existing rows:** fill blanks only. The only values ever overwritten are Type (FOC rule) and Portal card status (latest).
- **Merge** two rows that share a link: keep the row with the portal data, fill in the request details from the other, remove the other. Merging is one of only two allowed deletions (the other: a bot row that is not a request).
- **Never write to column S** (it is a formula). Write phone numbers as text.
- Requests the user already said no to are never added: the 4 ACKO stories of 30 Nov, Shark Ninja sarcastic.ind DgfS3LETRzr, Bluestone sarcastic.ind DgiCFNczeZv.
- Every judgment call is written in the **Decisions** tab with the reason; anything only the user can decide is marked “Open - ask user” and asked in chat.

## Never do

- **Never edit** the external tracker or Shanu’s sheet. Read only.
- **Never touch** the dashboard’s Summary tab, sheet sharing or formatting.
- **Instagram, Slack and the portal are read only:** no posting, no logging in, no passwords, no copying login tokens or cookies.
- **Never create a new tab or sheet** without asking the user first.
- **Never ask the user about clear cases:** a clear ask is a request; the channel decides the page.
- **Never mark something FOC early**, and never mark Slack, Rahul-group or portal requests FOC.
- **Never decide from link matching alone:** read the actual messages and their thread first.
- **Never review a message without its thread:** replies belong to their parent message, even in old threads.
- **Never re-check old data** in a daily run: only new messages, new uploads and new portal cards (except a new page’s 40-day catch-up). The one exception: a new link may fill an open request’s row from the last 20 days.
- **Never put keys or tokens** in GitHub, the sheets or memory.
- **Never push website changes** unless the user says so (except adding a new page).

## Worked examples (December)

| Message | Right answer | Why |
| --- | --- | --- |
| Sid, The Indian Memes Internal, 1 Dec 10:46: “New brief for your page, go live is today”; 5:18 PM: “Pls HOLD for today… Thursday with new copy” | Request, **On hold**, no link | Hold said by the requester. The 7 Dec link belongs to Sid’s 7 Dec Amol Parashar ask |
| Shanu, Rahul DP Campaign, 4 Dec 11:31 “ye kar dena na live” (after asking Chanda for a TSI slot) | Request for **sarcastic.ind** (DghH7q1TU\_A) | Chanda replied “Ji” and posted it |
| Shanu, 4 Dec 11:36 “@Shivalika this is approved, please take it live” | Request for **theindianmemes**, Dghw4eUk-2s | Tagged Shivalika, who posted it 6:31 PM |
| Shanu, 4 Dec 9:20 PM Angel One hashtags + “ye subha ke liye schedule kar dena” | Request, live DgkX\_7\_k0NA (5 Dec) | Its own ask; not the 11:31 AM message |
| Shreejith, 1 Dec, reply in his 30 Nov insight-request thread: “reshare this in the story” | Request (Story), live 2 Dec | A story ask inside an old insight thread still counts |
| Neeraj, 15 Dec “meme dump” + brief PDF, then “lets drop this, client gave some other direction” | Request, **Cancelled** | A dropped request is still a request |
| Yaana, 16 Dec Bhuvan Bam brief; link posted in the thread on 22 Dec | Request, Live once the link came | Link in its own thread wins, however late |
| Vaishnavi, insight request containing a story link | **Not** a request | A link inside an insight request is not a campaign |
| Pradheeksha, 4 Dec “we can do 2 slide carousel” inside the Goldi Solar discussion | **Not** a new request | Part of the existing request |
| Smayra, 1 Dec: Wild Stone story asked for 9 pages | One request **per page named** (8 of ours) | Every page named is its own request |
| Palak, 3 Dec “take live on tim” in the theindianmemes channel | Request for theindianmemes | TIM = theindianmemes |
| Mohit, 9 Dec “slot abhi?” + post, link in the same thread | Request, Live | A slot ask with an asset is a request |
| Pradheeksha, 22 Dec, Masters’ Union thread: first live link 8:20 PM, then “revised live link” 9:38 PM after a logo fix. Also Ridhima’s OfBusiness thread (sarcaxmic): post DhHrNnYkq\_x on 19 Dec, “pls take this down, client ne bola”, then reposted as a reel DhNa6-ZSpEi on 21 Dec | **One** row: new link in Live Link, first link in Old link | A post removed (or taken down) and reposted is the same campaign |
| Gautami, 22 Dec Avengers Doomsday mandates; Shivalika (page team) replies “This on hold” | Request, stays **Pending** | Only the requester’s side sets On hold |
| Aditi, 22 Dec, in her old sarcaxmic thread: “we will have to do another post” (1:04 PM) + “can we do another meme dump… before 7 pm” (1:07 PM) | **One new** request (Pending), time 1:04 PM | A replacement post the client asks for is a new request; the second message only adds details |
| Vishwas, 22 Dec Slack: “This is going to be a FOC Story” (FIM, TIC) | Request, Type **Internal** | Slack is never FOC, whatever the message says |
| Ritik, 15 Dec, The Indian Memes Internal: shares a theindianmemes post (Dg-WZ0pE\_SP) and asks Pradheeksha “will this work?” | **Not** the live link of her request | A link shared as an example is not a live link |
| Rutvik’s 18 Dec IST ask; Aaditya’s own 19 Dec message “I’ll post this now”; Rutvik “Link ?” and the link in that message’s thread | The link fills **Rutvik’s 18 Dec** row (Live) | A page-team reply that answers an open ask joins it, so links in its thread belong to that ask |

## Testing the three outputs

- The Smart tracker (Output 1), Claude (Output 2) and Gemini (Output 3) each work **alone** on the **same chat**; none sees another’s answer. The portal is used only to check the results afterwards.
- The test chat must hold **everything** the tracker can read: every Slack message and thread reply (replies in the window to older threads included, under their parent), every message of the page’s own WhatsApp groups, and **every message of shared groups such as Rahul DP Campaign** in the window, not only the ones that name the page. (In the 1–14 Dec test, Shanu’s plain briefs were left out, so Claude and Gemini saw two links without their requests.)
- The window: every request made in the period, plus every link that went live in the period even if its request was earlier (up to 20 days earlier).
- For each output record the time taken and the tokens used. The standard is every request and link found by any output, checked against the actual messages.

## Code status (as of 23 Dec, night)

Every rule in this rulebook is now in the Smart tracker’s code, but these were added on 23 Dec and are **still being tested** on the 1–14 Dec test and on new messages. Claude’s check catches anything they get wrong.

| # | Rule | Where in this rulebook |
| --- | --- | --- |
| 1 | WhatsApp: an asset or reel link plus an edit instruction is a request | What counts as a request |
| 2 | WhatsApp: hold, skip and cancel words change the status (checked before links are matched) | Status |
| 3 | Time alone never decides a link; brand must match when the request is over a day old (Slack and WhatsApp) | Matching live links |
| 4 | Instagram repost and comment asks are not requests | What counts as a request |
| 5 | A follow-up “take it live” with no new brief is the same request (announcement + asset later; same person later the same day) | What counts as a request |
| 6 | Request time is the ask, not a later message | Filling each field |
| 7 | Clean campaign names, in the order portal → insight request → brief → Not named | Filling each field |
| 8 | Post type only from Instagram (already in the code: the Instagram type replaces the guess once the link is checked) | Filling each field |
| 9 | A story’s post time from the story id | Filling each field |
| 10 | The AI checks in batches: up to 12 items per call, at most every 2 hours (sooner if 12 are waiting) | How the tracker works |
| 11 | Test chat includes all of shared groups like Rahul DP Campaign | Testing the three outputs |
| – | Slack link matching Step A / Step B | Matching live links |
| 12 | Page team: unnamed asks go to the tagged or answering admin’s pages; “schedule kar dena” + mandates is an ask; profile links name the page | Deciding the page |
| 13 | Media check (Step C): request images vs live post caption, slide captions and slide text, only for links with no request | Matching live links |

**Data still missing:** the TSI WhatsApp group has never been uploaded, and Rahul DP Campaign is uploaded only up to 17 Dec. WhatsApp is only as current as the last upload.
