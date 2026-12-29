# Campaign tracking rulebook

Dec 25, 2026 · @WLDD DP Team

The one set of rules for campaign tracking. The bot, the websites and both checks have followed it since 25 Dec 2026, when everything started fresh: all campaigns from 1 October 2026 are read again.

## HARD RULE – BEFORE ANYTHING ELSE, ON EVERY CHECK

**UNLESS YOU ARE 100% SURE, YOU DO NOT MAKE THE DECISION. NO MATTER WHAT. A REQUEST AND A LINK ARE NEVER FORCED TOGETHER. A GUESS THAT TURNS OUT RIGHT IS STILL A MISTAKE.** (user, 25 Dec 2026)

This is the first thing to check, for every row, on every run, by the Smart tracker and by Claude. It wins over every other rule here.

1. **Not 100% sure? Cross-check with everything there is:** the caption and hashtags, OCR on the slides or the video, the same picture, the portal card, the post itself.
2. **Smart tracker still not sure:** it does not join them. The request and the link stay two rows, both “To check”, with the possible match in Notes, and Claude decides.
3. **Claude still not sure:** it does not join them either. The question goes to the user (Ritik) through the Doubts tab, and the row stays “To check” until there is an answer. **An answer is compared with the chat before it is used** (user, 28 Dec 2026): when the chat says something else or leaves it open, one follow-up question “Are you sure?” goes out with the reason and the exact messages, and the row stays “To check”. The second answer settles it. **Newer messages beat an older answer:** a live link or “take it live” that comes in the same thread later changes the row by itself, also when it was answered “Cancelled”. An answer can be changed on the website under “Past questions”; the newest one counts, and the next check corrects the row. Example: Goldi Solar, 23 Oct, answered “dropped”, but the chat ended with “once you get the narrative, please share it” – “Sure”. **An answer always needs a picked option** (user, 27 Dec 2026). A text in “Anything to add” is saved together with it and goes into the row’s Notes; a text alone is not saved.

**100% sure means only:** the link is in the request’s own Slack thread; or it is a clear reply to the request on WhatsApp; or the caption, hashtag, OCR, same picture or portal card proves it, and the proof is written in Notes. **An insight message on Slack (“please share insights”, with a link) is only a help to find the link, never the proof.** The same person, the same day, the next message, the only open request or a “Done” are hints too.

Example: Rajdeep’s Udta Teer request (21 Oct). The link was taken from his insight message and joined without opening the post. It was right by luck. The post had to be opened first: slide 7 says “Udta teer… Advance Bookings Are Now Open”.

## HARD RULE 2 – A NEW MESSAGE IS NEVER READ ALONE

**EVERY TIME THERE IS A NEW MESSAGE, READ WHAT IT BELONGS TO BEFORE DOING ANYTHING.** (user, 25 Dec 2026)

1. **New message in a thread:** read the whole thread again, from the main message to the last reply, even if it was read before. There may be a conversation going on. **One request can be several messages (brief, sample caption, audio), and the reply can sit under any of them: read the thread of each one.** (Gautami’s Avengers mandates, 22 Dec: “This on hold” was under her second message.) Then check the dashboard row of that main message: status, link and Notes must fit the newest replies.
2. **New main message:** read the 4 to 5 messages above it in the channel or group too, with their threads, to see if it belongs to one of them. **Same person + “sample caption”, “mandatory audio”, “here’s the asset”, “mandates” = always part of that person’s message above it: one request.** From another person it is not joined by itself.
3. **Before adding a row:** look for the live link, then for the main message (its Slack link), in the dashboard. If the request already has a row, fill that row. Never add a second one.
4. **An older checked list is never reused** without reading its open threads again.

These 4 to 5 messages are only for context. the first HARD RULE still decides whether a link and a request are joined.

Examples, both 25 Dec, theindianmemes: Krishna approved Prabhleen’s brief (“Any one in meme dump”), but the note still said “waiting for approval”. The Diet Coke link came as a reply, and a second row was added although the request already had a Pending row.

## HARD RULE 3 – EVERY LINK IS CHECKED, ALSO IN THE RIGHT THREAD

**A link can be sent by mistake.** (user, 25 Dec 2026) The bot does these checks by itself for every link, so they cost no Claude usage: which account posted it, the caption and hashtags, the text on the slides or the video cover, the portal card, and the thread it is in.

1. **All fine, or the caption is only general (“Random meme dump”):** the link is joined. Missing words are no sign of a wrong link. **A post with only a picture and no text:** in the request’s own thread it is 100% sure and joined; anywhere else, or when something looks wrong, it is a question for the page manager.
2. **The link is from another page, or it clearly belongs to another campaign** (a hashtag of the other request, or its name on the portal card): it is **not joined**. The request stays **Pending**, and the link gets **no row of its own**, also not for the other page.
3. **Ask the user** through the Doubts tab, for example “This link is from sarcastic.ind, not theindianmemes. Is it the right link?” or “This link does not look like this campaign. Is it the right link?”, with the options “Yes, it is the right link” and “No, wrong link”.
4. **Yes:** the link goes into the request’s row, and the row takes the page of the link. **No:** the request stays Pending until the right link comes. The same link is never asked about twice.

This rule is for a link sent in answer to a request. A link with no request near it still follows the first HARD RULE.

## HARD RULE 4 – PENDING MEANS IT IS STILL GOING TO HAPPEN ON THIS PAGE

**READ WHAT THE MESSAGES MEAN, NOT ONLY THE WORDS OF A RULE.** (user, 26 Dec 2026) For every row without a link, read the whole chat first and then ask: **“Is this still going to happen on this page?”**

1. **Yes:** Pending.
2. **No:** it can never be Pending, whatever words were used. Moved to another page, replaced or dropped = Cancelled. Paused or later = On hold. The client said no = Rejected by client.
3. **Not clear:** it stays as it is, and the question goes to the user through the Doubts tab.
4. **Last look before saving:** the note and the status must say the same thing. A note like “shifted to sarcaxmic” with the status Pending is a mistake.

The rules in this rulebook are examples of what people write. They do not replace understanding the chat.

Example: Swiggy Meetha Paan, 25 Dec, theindianmemes. No slot here, then “take it live on Sarcaxmic”. The row stayed Pending because nobody wrote “replace” or “cancel”.

## How to use this rulebook

**Fetching data:** whenever data is fetched from a date (Slack backfill or a WhatsApp upload), the bot also reads the 20 days before it by itself (fetch from 1 Dec → reads from 11 Nov), because links and follow-ups can belong to earlier requests. Nobody has to fetch the older part by hand. **WhatsApp exports go in Drive** (“Campaign bot – WhatsApp exports”, one folder per group – the folder name is the group). Exports can also be uploaded on the campaigns website (Backfill → WhatsApp groups → Upload): the file goes straight into the group’s folder (made automatically if it does not exist – the group name is taken from the export’s file name), with a progress bar. The bot reads them from the backfill form (WhatsApp groups) or by itself every hour, saves only messages it does not have yet, and moves the file to “Done” (deleted after 45 days). Big zips are fine: only the chat text and the images needed are read. The same message exported from two phones is recognised by group + minute + text (sender names differ per phone); before adding, the overlap with the saved chat must match, else nothing is added and the user gets a DM.

**Mandatory (user’s rule, no matter what):** the Smart tracker and Claude both follow this rulebook before every check. Claude reads it at the start of every run. The Smart tracker’s code is kept in line with it: every rule added here is also put in the code, and “Live since 25 Dec 2026” at the end lists what is not proven yet. If the code and this rulebook ever disagree, the rulebook wins and the code is fixed.

This is the one set of rules for campaign tracking. The Smart tracker (bot code) and Claude both follow it.

- **Smart tracker** follows these rules as code. A rule that is not in the code yet is a mistake that is still open, and the next check fixes it.
- **Claude** applies it in every check and writes an RCA whenever someone breaks it.

**When two rules seem to clash, this order wins:**

1. A decision written in the Decisions tab for that exact message or link.
2. The link: one live link = one campaign = one row.
3. “A request is a request”: when in doubt, a real ask is kept as a row (Pending), never dropped.
4. The rest of this rulebook.

**A tracker mistake is fixed in three steps:** (1) the rule is written here with its example, (2) the code is changed, (3) the tracker is run again on the same chat and on the earlier chats, to see that the mistake is gone and nothing else changed. Only then does the change go live. Until all three are done, the mistake is open, not fixed.

**HARD RULE (user, 28 Dec 2026): every mistake of the tracker is fixed in the tracker’s code, every time, in the same check.** Correcting the dashboard is not enough. Claude pushes the fix without asking; it goes live only when all tests pass, and a push that fails its tests is undone by itself. The nightly message says for each mistake: corrected on the dashboard or not, fixed in the tracker or not yet, and why.

**How rules change:** only the user adds or changes a rule. Claude proposes changes in the daily report or in chat; once the user agrees, Claude updates this rulebook, the bot code and the AI instructions together, so all three stay the same. **Every mistake of the tracker that is fixed gets its rule here in the same go**, with the example that taught it, so this doc is the one place to look.

## The flow: links first, then requests, then match

1. **Table 1 – Links.** List every Instagram link (post, reel, story) posted by the people who post for the page. That is **the page’s manager** (table under “Doubts: asking the page managers”), **Ritik and Pradheeksha on every page**, and on sarcaxmic also **Aryan** (user, 24 Dec). A link from anyone else is an asset, a reference or an insight link, never a live link.
2. **Table 2 – Requests.** Batch the messages, then judge every message **and every reply** (see “What counts as a request”).
3. **Match.** Same thread first → a later message of the same person → a link posted as a new message joins only when one request is open → if not 100% sure: caption, slide captions, OCR and image check → still not sure: “To check”, Claude decides. Never a guess.
4. **Status and Type.** Status from the requester’s side only; Type from who asked and where.
5. **Portal.** A request with no link in chat takes its link from the portal card. An insight link that is in no month’s data gets its own row.
6. **Notes.** One short reason, only when something is not usual.

## How it works end to end

1. **Log.** The bot saves every Slack message and thread reply at once. **Every night it reads the last 2 days of Slack again** (and new replies in threads of the last 20 days) and adds only what was missed. An edited message counts with its newest text. WhatsApp comes in when a chat export is uploaded.
2. **Draft.** The Smart tracker makes a draft **30 minutes** after a new message; everything that came in those 30 minutes is in it. The draft stays in the bot sheet; it is never shown on the dashboard. Work left over (links or pictures it had no time for) waits for one of **4 fixed times a day: 10:43 AM, 2:43 PM, 6:43 PM, 10:43 PM**, 30 minutes before each Claude check. Only after a backfill it goes straight on, at most 10 runs (user, 28 Dec 2026).
3. **Claude check.** Claude reads the **real new messages first**, then the draft, and decides the rows.
4. **Portal check = the last step.** After the Claude check, on the laptop: new portal cards complete the rows, and each finished row gets its time in “Final sync (IST)”.
5. **Dashboard.** A row appears only after **all** steps are done for it, portal included. “Last sync” on the website is the time of the portal check (user, 25 Dec 2026).
6. **Learn.** Every tracker mistake is written down: what was wrong, why, and the fix. Small things are taught at once, everything else is fixed in the code in the same check (hard rule, 28 Dec 2026).

**Who does what:**

| Step | Who | When | Cost |
| --- | --- | --- | --- |
| Log every Slack message and reply | Bot | Instantly | Free |
| Log WhatsApp | Bot | When a chat export is uploaded | Free |
| Draft requests, links, status, notes; caption check and OCR | Smart tracker | 30 minutes after a new message | Free |
| Read the messages, check the draft, write the rows, RCA, teach | Claude | After the tracker | Claude limit |
| Portal cards, complete the rows, mark them final | Claude, on the laptop | After each Claude check (last step) | Claude limit |
| Missing-row check and report | Bot | 11:45 PM | Free |

- **The messages come before the draft.** If Claude looked only at the draft, a request the tracker missed would be missed twice.
- **A draft row is never dropped silently.** If it is not a request, the reason goes in the Decisions tab.
- **Nothing new = no work.** Claude looks for new messages first and stops if there are none. It reads only the threads with something new.
- **Laptop off:** new rows wait and are not shown; “Last sync” keeps the older time, and the next portal check covers the missed period.
- **Gemini decides nothing.** Once a day (about 11:05 PM) it reads its own guide (GEMINI.md, next to this file), its own mistakes of the last days, this rulebook and that day’s messages on its own, without seeing the draft, the dashboard or Claude’s answers. The night report shows how much of it is the same as Claude’s result and where they differ (user, 28 Dec 2026).
- **The rulebook has one master: this doc.** A copy lives in GitHub (apps-script/RULEBOOK.md). Every change goes into both.

## Pages and sources

The tracked pages are the ones in the bot sheet’s **Pages** tab. Today that is 17: theindianmemes, thedopeindian, freshindianmemes, sarcaxmind, tandoorimemes, totalchutzpa, indian.standup, indiansavagetexts, sarcaxmic, news.parody, theinternet.club, reelyflix, jhalla.wallah, unemployed.graduate\_, \_relatablegram\_, sarcastic.ind, the.startupjourney.

| Source | How it reaches the tracker | Which page |
| --- | --- | --- |
| Slack campaign channels | The bot logs every message and thread reply in real time (Slack log tab) | The channel’s page; the Fresh Indian Memes channel = freshindianmemes, sarcaxmind, tandoorimemes, totalchutzpa |
| Rahul DP Campaign (WhatsApp) | Chat export | The page named, or the page of the person tagged / the link posted |
| Page groups, e.g. The Indian Memes Internal (WhatsApp) | Chat export | That page |
| WLDD X DP Handles, DP Pages x Meme’d, DP (all pages), Campaign Central (WhatsApp) | Chat export | The pages named in the message |
| TSI group (WhatsApp) | Chat export | sarcastic.ind |
| creator.wldd.in portal | Read daily by the portal check | The card’s page (the link’s owner) |
| Instagram | Facts for each link: owner, live time, type, and likes/comments/views at day 7 | The link’s owner |

**New page:** adding the Campaign Tracker bot to a page’s Slack channel adds that page everywhere (Pages tab, dashboard, websites, checks), with a 40-day catch-up of Slack, WhatsApp and portal.

**WhatsApp is only as current as the last chat export.** Slack is always current.

## WhatsApp: reading a chat (24 Dec)

Same three steps as Slack: links, requests, match. A chat has no threads, so these rules replace them. Learned on Rahul DP Campaign (Oct–Dec).

**Input:** the JSON export of the Chrome extension “Chat Export for WhatsApp”, because it shows which message is a reply to which. Upload it on the campaigns website: the group’s name is read from inside the file. The phone’s normal export (.zip or .txt) works too, but without the replies. The same chat uploaded in both forms is never counted twice; the JSON adds the replies.

| # | Rule | Example that taught it |
| --- | --- | --- |
| 1 | A reply works like a Slack thread: the link belongs to the request it replies to, also through several replies | Most links of Shanu’s requests |
| 2 | An answer without “reply” belongs to the message just before it, or to the last message that tagged that person | Chanda, 3 Dec: “Kal live lete” |
| 3 | A link that is no reply goes to the newest open request of that page, marked “To check” | Chanda, 13 Nov, Party Animals |
| 4 | The page comes from the label near the file (“Indian memes ^”, “Page : sarcaxmic”), else from the person tagged | Shanu, 4 Nov: two carousels, two pages |
| 5 | A brief without a page: look at the same person’s next message | Rushii, 20 Oct |
| 6 | “This is approved, take it live” on one’s own picture is the open request, not a new one | Lenovo, 4 Dec |
| 7 | Hashtags or mandates alone are not a new request; they give the open request its name | Knorr, 7 Dec |
| 8 | Feedback on a draft (“ratio revise kar dena, rest gtg”) is not a request | McDowell’s, 14 Dec |
| 9 | “TSI live?” belongs to that page’s request | Shanu, 4 Nov |
| 10 | “Shall I take it live?” comes from the person who posts; it is not a request | Kashish, 28 Oct |
| 11 | People who post for pages we do not track never make a request | Neha, Vijay, Sayeed |
| 12 | Hold or cancel counts only for the request it replies to | Sid’s “pls pause” was for SIN, not sarcaxmic |
| 13 | Two people can have the same name: a tag on that name does not decide the page | Yash of TSI, Yash of the campaign side |
| 14 | One everyday word never joins a portal link: a hashtag or two campaign words are needed | Lenovo was joined to a Spotify link |
| 15 | A page counts only from the day it was added | the.startupjourney, from 21 Nov |
| 16 | The caption does not name the campaign: open the post and read the slides | Escape Plan (slide 1), Tyohaar Maxxing (slide 2) |
| 17 | The final decision counts: the first post was not what was asked and a new one went up = one row, the new link is the Live Link, the first goes to Old link (user, 24 Dec) | Tyohaar Maxxing, TSI, 16–17 Oct: “Dedicated carousel post tha” |
| 18 | An announcement is not a request: “I will add the page admins, please check the brief once they share” | Wildstone, 17 Nov |
| 19 | A page name is not a story ask (“girls.life.stories”) | Wildstone, 17 Nov |
| 20 | “Needs to be covered on all owned pages”, “align kardo, need live links”: a request for every page that answers with its link | Samay Raina, 26 Nov |
| 21 | The same brief for the same page in Campaign Central and in the page’s own group = one request, in the own group. Only passed on there by the page side (“You”): the first sender and his time count | King trailer, 16 Dec; Golmaal, 19 Dec |
| 22 | A link shared to ask about it (“ye campaign kis grp mai aya tha?”) is no new live link | 3 Dec |
| 23 | Who asks for campaigns in one group is a requester in every group, also where he only shared some links | Sid in Campaign Central |
| 24 | Office matters (stipend, tracker sheet, missing reach) are never a campaign | Sid, 23 and 25 Nov |

**Waiting for the user’s yes:**

- A request without a name takes the only portal card of that page within 7 days, marked “To check”. (indiansavagetexts, 2 Nov)

## What counts as a request

**A request is a request.** Every ask to post, take live or reshare something on one of our pages is its own row, whatever happened to it afterwards: Live, Pending, On hold, Cancelled, moved to another page, or rejected by the client.

**Batch first (Slack).** The same person’s messages in a row, with nobody else in between and each within **2 minutes** of the last, are **one message**: one request, and all their threads are read together, so a link in any of them counts. A message that is only a tag is skipped over, never a reason to stop.

- Split a batch only when two of its messages each got their own live link, or two of them are each a full ask on their own.
- An insight request never joins a batch.
- The request time is the first real message of the batch.

**A request is closed once its live link is posted**, in the thread of any of its messages. Nothing later joins it: the next ask is a new request.

**These are requests:**

- A brief (in the message, a doc, a PDF or a Drive link) shared with the page team.
- An asset or creative with “take it live”, “please post”, “kar dena live”, “ye live karado”, “ye kar dena”, “schedule kar dena”, “possible to post?”, “this too on TIM”, “slot abhi?” + asset.
- **A slot ask is always a request** (user, 25 Dec 2026: “a req is a req”), with or without a brief, creative or link: “keep one slot”, “need a slot”, and also only asking, “slot available for today?”. Its own row, Pending, at the time of that message. A link in its thread goes into that row. If the same person sends the brief or creative later, read the talk: the same campaign = the same row, not sure = two rows, no question (user, 29 Dec 2026: “whenever there is a new request, just raise it as a new request”). The page team’s own slot messages and “no slots today” are not requests. **Asked for one day only and refused** (“any slot left today?” – “Nopes”), with nothing after it = **Cancelled**, with the reason in Notes (user, 27 Dec 2026). No answer at all, or another day is still open = Pending. (Muskan, theindianmemes, 12 Nov.)
- A story or extra post asked **inside a thread**, even an old thread or an insight-request thread (“reshare this in story”, “on story also”, “upload this on a story”, “repost that on your story again”). It has its **own row, with the time and the person of that ask**. A story asked again after the first story went live is one more row.
- **A second post asked in the same thread** is its own row, with the time it was asked, not the time its link came. Two posts asked in one brief = two rows. (Example: Rahul’s Gowardhan Ghee, asked again 26 Oct 12:08 PM, live 6:30 PM: request time 12:08.)
- Every page named in one brief is its own request (“Pages: theindianmemes, sarcaxmic, indiansavagetexts” = 3 requests).
- **The same brief for the same page in two WhatsApp groups** (Campaign Central and the page’s own group) = one request. The column WhatsApp group shows both names, Campaign Central first: “Campaign Central + The Indian Memes Internal” (user, 29 Dec 2026).
- Post + story asked together = 2 requests.
- Different briefs from the same person back to back = separate requests.
  - **A follow-up is not a new request.** When the same person, in the same channel or group, a few days after a brief or campaign announcement, sends “please take it live” (with or without the asset) and **no new brief**, it belongs to the earlier request: one row, request time = the earlier message. (Example: Prabhleen’s 3 Dec Mahindra Kabira announcement + her 6 Dec “please take it live” = one request.) A new brief, a different brand or a different asset is still a new request.
  - **The asset for an open brief joins it**: the same person’s later ask that names the brand of their open brief, with no new brief, is that brief’s request. (Example: Aayush’s 12 Oct Visa Episode 6 brief + his 13 Oct Cyrus Broacha video.)
  - **Stopped, then sent again = two requests.** The stopped ask keeps its own Cancelled row, the re-send is a new request: same caption or a new brief, in a new message or in the same thread. (Examples: Neha, 21 Nov “please dont take this live” = Cancelled; 25 Nov sent again = Live. Rahul’s Gowardhan Ghee, 24 Oct 1:32 PM “now don’t post it” = the 23 Oct request is Cancelled; his updated brief at 6:31 PM = a new request, Live.)
- A request that never went live, was put on hold or was dropped still counts.
- A live link of our page with no ask found is still a campaign: it gets a row, and the ask is looked for (own thread first).
- **An asset or reel link plus an edit instruction** tagged to the page admin, even with no “take it live” words: “Isme Amol wala part katna hai”, “cut this part”, “make a post from this”. (Example: Sid’s 7 Dec Amol Parashar / Call Me Bae message in The Indian Memes Internal.) This holds in WhatsApp as much as in Slack.

**These are not requests:**

- Insight requests: “please share insights”, “upload insights on the portal”, portal insight links. They give the **campaign name**. The only time an insight link makes a row is when it is in no month’s data at all (see “Matching live links”).
- Approving a draft of an existing request (“this is approved”, “gtg”, “which one is approved”).
- Edits on a post already live: move a slide, change the caption, add tags or mandates, use this music, remove something.
- **The same creative sent again** (“this was shared earlier, I think it got missed”) with no new brief: it is the earlier request.
- **Timing notes and pointers**: “please don’t take live after 8”, “please go through the brief”.
- The word “story” or “insight” inside a brief (“the emotional story of a father”) is not a story ask and not an insight request.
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

A request in one page’s channel that names another page belongs to the page named, and it is counted once (where it was finally asked). **Look in that page’s own channel first**: if it was asked there too, it is counted there and gets no row here. If that channel has not been read yet, write “check that channel” and make no row.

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
| the.startupjourney | Pradheeksha (Namitha makes the content). Only on this page; everywhere else Pradheeksha is a requester |

**Using the page team when no page is named** (mostly shared WhatsApp groups like Rahul DP Campaign):

- An ask belongs to the pages of the page-team member it **tags**; if nobody is tagged, to the pages of the page-team member who **answers** it (“Ji”, “on it”). (Example: Shanu, 4 Dec 11:31 AM, “Ye kar dena na live please”, answered by Chanda = sarcastic.ind, not theindianmemes; 11:36 AM “@Shivalika this is approved, please take it live” = Shivalika’s pages.)
- The page-team member who **posts** the link narrows it further: a link posted by Shivalika goes to an ask for her pages.
- **“Schedule kar dena” + mandates or hashtags + an asset, tagged to a page admin, is a request.** (Example: Shanu, 4 Dec 9:20 PM, Angel One mandates #TheSoundOfAngelOne + “ye subha ke liye schedule kar dena” to Shivalika → link DgkX\_7\_k0NA on 5 Dec.)
- A link to one of our pages’ **profiles** (instagram.com/theindianmemes) names that page, just like writing its name.

## Matching live links to requests

**Words alone never prove a match (24 Dec).** Everyday words such as “music”, “share” or “moment” are in every caption. A hashtag, a brand, a product, a person’s name, the portal name or the same picture must match. A match on words only is marked “To check”.

**A link posted as a new message, not in a thread:** it joins a request only when exactly one is open on that page in the last 72 hours, and the caption or OCR must still agree. With two or more open, the bot does not guess.

**Who posted the link decides if it is a live link:** only the people in Table 1 of the flow. Creator-portal links are never live links.

**One live link = one campaign = one row.** There are never two campaigns in one post. If two rows share a link, they are merged into one.

Tracking works in two separate steps:

1. **Every request gets a row first**, the moment it is asked, with or without a link (Pending until a link comes).
2. **Every link found is then connected to the request it belongs to.** The link fills that request’s row. It never makes a second row for a request that already has one.

**How long a link can take:** on Slack most links come within 48–72 hours, on WhatsApp often after 4–5 days. Those are only the usual cases: the longest gap seen on the dashboard (Sep–Dec 2026, 377 rows) was 14.2 days. So every search for a request looks back **20 days**, never further. A follow-up (“please take it live”) that comes more than 20 days after the brief is treated as a **new request**, with its own time.

**Step A — the usual cases (connect straight away):**

1. The link is a **reply in the request’s own thread**. This always wins, however late.
2. The link is in the **next message or the next few messages** after the request, for that page, by the requester or the page team.
3. The link is inside a thread, and the **request is in that thread or 2–3 messages above it**. If the thread has no request, the link goes to the **only open request of the same person** above it; more than a day apart, the brand must match, else “To check”.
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

**When the text in pictures is read (24 Dec):**

| What | When |
| --- | --- |
| Photo or video cover sent with a **Slack request** | In the next tracker run, within about 30 minutes, link or no link |
| Photos in a **WhatsApp** export | As soon as the export is uploaded; videos are not read |
| Slides of the **live post** | Saved at the first lookup; read when the link is not 100% sure, then as an extra check on sure links |

“Sent with a request” means: in the request’s own messages, sent by the same person in its thread, or approved in its thread (“approved”, “gtg”, “take this live”). Each picture is read once and its text is kept in the “Media text” tab. If a picture does not open, the bot tries 3 times. **Same text = same creative:** when the text on exactly one request’s picture is also on the live post, the link belongs to that request.

**Proof in Notes (user, 25 Dec 2026).** In the final list, a live link that is not in the request’s own Slack thread, or not a reply to the request on WhatsApp, joins only with proof, and the proof is written in Notes: “Proof: …” (portal card name, caption or hashtag, slide text or OCR). The same person, the same day or a “Done” is a hint, never proof. A portal name that many campaigns share (“TBD x DP Amplification”) is not proof either: open the post. No proof = Match “To check”. Before the rows are written, `checks/proof.py` must show no row without proof. (Example: Rajdeep’s Udta Teer request of 21 Oct was joined to a link from his own insight message without opening the post; it was right only by luck, slide 7 says “Udta teer… Advance Bookings Are Now Open”.)

**Step C — the OCR check (every time you are not 100% sure).** 100% sure means only what the HARD RULE at the top says. Everything else gets the OCR check – the tracker and Claude alike – for example a slot asked two days before and the draft sent later, an ask without a page name, the only open request of the page, brand words only, or WhatsApp with several talks going on. First the **caption check** – caption, each slide’s caption, hashtags, portal / insight name (all in hand from the one lookup, so fast and free); only if that does not settle it, **OCR** on the slides or the video’s thumbnail. The check can confirm the link, move it to the right request, or leave it “To check”. **OCR runs on every link** (the account has 6 hours of script time a day): doubtful links first; sure links (same thread, hashtag…) get it as an extra check that never moves them – it only adds “OCR” to their checks, or a note when the meme and the request share no words. If the meme clearly matches a **different** request better, the link still stays, but the row is marked “To check (OCR mismatch)” and Claude rechecks it (catches a link posted in the wrong thread). OCR reads Hindi and English text; words are compared letter by letter, so Hinglish works too. **Images are saved at the first lookup** (Drive “Campaign bot media/Posts”), so OCR never needs a second Instagram call, and saved images are deleted after 30 days. **Collab posts:** a post owned by a brand with our page as a collaborator counts as our page’s post. **Stories** cannot be saved (the Instagram data service has no live-story lookup) – their text is never read. **Likes / views:** when the portal card already has them, the day-7 Instagram re-check is skipped. **Post time** can also be read from the link code itself, as a backup when a lookup fails. **The page comes first, then the hashtag:** a link’s page is always its Instagram account, and only that page’s requests are compared. On Slack the channel already fixes the page (except the FIM channel, where the link’s account picks one of its 4 pages). On WhatsApp one brief often names several pages with the same hashtag – each page is its own request, so the hashtag only decides between requests of the same page. If the same page has two open requests with the same hashtag (the campaign asked twice), the hashtag cannot decide: use the thread / conversation flow, else OCR, else “To check”. **Photos sent with a request** (WhatsApp and Slack) are read once – their text is kept for good – and only a small preview and a visual fingerprint are kept, not the full photo (videos are kept 30 days). **Image check:** when the live post is the same picture as a photo sent with exactly one open request of that page (the fingerprint still matches when the post is resized, cropped to 4:5 or square, or has a caption band on top), that request wins, before the word count; on a sure link it is added as a check. Every row lists all the checks it passed (same thread, conversation flow, hashtag, caption words, portal name, OCR, same picture) – the more checks, the surer. Compare what the request showed with what went live:

- **The request’s side:** the text in the request’s images. The **final creative** is the image the campaign team approved (“approved”, “gtg”, “good to go”, “take this live”, “go ahead”); the request message’s own image counts too. A video counts by its thumbnail only, never frame by frame (user, 25 Dec 2026).
- **The live post’s side:** the post caption, **each slide’s own caption** (Instagram allows one per slide), and the **text on every slide** (the campaign slide is often slide 5, 6 or 10).
- **Pair** only when one open request clearly matches (shared hashtags such as #TheSoundOfAngelOne, or several shared brand words) and no other request comes close. Otherwise leave it for Claude, with the best guess written in “Why”.
- Never needed when the link is in the request’s own thread or the next messages (Step A). Expect 1–2 cases a day.
- **Cost:** one Instagram lookup (the slide images and captions come in the same answer); reading text from images is free (Google Drive). Images are kept in Drive “Campaign bot media”; the text read goes in the **Media text** tab and in IG cache (Caption, Slides, Slide captions, Slide text).
- **WhatsApp:** images are only there when the chat is exported **with media** (zip); the bot keeps that window’s images in Drive and reads them only when needed.

**Never:**

- Join a link to a request that **already has its own link**. A second link in the same thread is its own row, unless the first post was taken down or revised (then the first one goes to Old link).
- Join a link to a request whose **content does not match**, even if it is the nearest one in time. (Example: Sid’s 7 Dec Amol Parashar link is not his 1 Dec Hotstar brief.)
- Join a link to an ask **meant for another page** or another person. (Example: Shanu’s 4 Dec 11:31 AM ask was for Chanda / sarcastic.ind, not theindianmemes.)
- Treat a link inside an insight request as a new campaign **when it is already in any month’s data**.
- Drop a link because its request is in an earlier month or was never logged in this run.

**Step D — links that never came in chat.** After Steps A to C, for each request that still has no link:

1. **Portal card.** Take the card’s link when it is the same page, went live within 20 days after the ask, and the brand matches. Only when exactly one card fits. “The only card of the page that week” is never a reason: a KING brief once took the Ather card that way (16 Dec). The campaign name of the row comes from the card itself, so it proves nothing: the brand must be in the request or its thread. Notes: “Link found on portal, not on Slack”.
2. **The requester’s own insight request.** If its link went live within 3 days after the ask and the portal has the same link, it is that request’s live link. Notes: “Link found on portal; on Slack only in the insight request”.

**Then the insight links left over.** An Instagram link in a Slack insight request that is in **no month’s data** (Slack, WhatsApp, portal, any page) is a campaign of its own:

- One row, in the month the post **went live** (never the month of the insight request), status Live.
- Source **Portal** when no Slack or WhatsApp request is found. Requested by stays empty: the person asking for insights is not the requester.
- Notes: “Added from the insight request of Harsh (22-09); no request found on Slack or WhatsApp”.
- Never when someone answers “wrong link” in that thread, and never for a highlights link.
- If the log does not reach 20 days before the live date, mark it “To check”: the request may be older than the log.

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
| Pending | Asked, no live link yet, nothing says it stopped. It stays Pending as long as it is not clear |
| On hold | The requester said hold, pause, skip for now, “skipping this”, later, “we can pause as of now”, “Thursday with new copy” |
| Cancelled | The requester said drop it, cancel, not needed, “please don’t take this live”, “client gave some other direction”, or moved it to another page (“replace page X with Y”). No news is never a reason to cancel |
| Rejected by client | The requester says the client rejected it |

- **No news does not cancel; a weekly follow-up asks** (user, 29 Dec 2026: a page manager may forget to send the link although the post is live). A Pending request with no link and no news for one week gets the question “Is this request still pending on <page>?” with the answers “Yes, still pending”, “No, it is cancelled”, “It went live (add the link in the box)”. Still pending = asked again a week later, until it is live or cancelled. The bot writes these questions itself, once a day, for requests from 1 November 2026 on.
- **Look in the other chat before asking** (user, 29 Dec 2026). “Sent on TIM group” in sarcaxmic’s thread means: read the theindianmemes thread of the same brief. There it said “Options for TIM and sarcaxmic as well” and then “Client rejected it”, so sarcaxmic’s request is Rejected by client too. The bot finds the same brief in other channels by itself (same person, same text, within 15 minutes) and takes over a stop (rejected, cancelled, on hold) when that thread names the page. When a weekly question could be answered somewhere else, it is marked “Claude first”: Claude looks there, and the user is asked only when nothing is found.
- **On hold** counts from the requester’s side and from the page team (user, 30 Dec 2026): when the page manager writes “This on hold”, the request is On hold, no confirmation is needed. **Cancelled** still needs the requester’s side. A page-team question (“is it cancelled?”, “is this on hold?”) with no answer changes nothing.
- A later live link turns On hold or Pending into Live.
- A later “take it live” from the requester’s side lifts a hold: back to Pending.
- **Page changed** (“replace Indian Memes with Newsline”) = Cancelled here, with the new page in Notes. A row for the new page only if it is one of our pages. **The words “replace” or “cancel” are not needed:** no slot here, and then the requester sends the same campaign to another page (“take it live on Sarcaxmic”, “change the handle to Sarcaxmic”, “any other pages available?” and it goes there) is a page change too. If the note says it was shifted, the status must be Cancelled, never Pending. (Swiggy Meetha Paan, 25 Dec; Roadies x Swiggy, 17 Oct.) “If they agree” or “I’ll see whether” is not a change yet.
- Only Claude can mark a row “Not a request” (and then removes it from the dashboard, with a reason in the Decisions tab).

* **Hold, pause, skip, later and cancel words count the same in WhatsApp as in Slack threads.** (Example: Sid, 1 Dec, The Indian Memes Internal: “Pls HOLD for today… Thursday with new copy” = the Hotstar brief is **On hold**; it stays On hold until a link for *that* brief comes.)

**“Not named” on the website (user, 25 Dec 2026):** in the All campaigns table a name that is still “Not named” can be typed in by anyone; it goes straight into the dashboard and is noted in Decisions. The portal’s own name still wins when a card comes later. **Every other name has a pencil next to it** (user, 29 Dec 2026): click it, change the name, Save. A campaign that is on the portal has no pencil, because its name comes from there.
**Pending / Cancelled on the website (user, 29 Dec 2026):** in the All campaigns table a Pending or Cancelled campaign without a live link has a drop-down: pick the other one, press Save. It goes straight into the dashboard, is noted in Notes and Decisions, and answers the open weekly question about that request. Only a newer message in the chat, a live link or a portal card changes it again.

## Learned from the first full run (25 Dec 2026)

Mistakes the Smart tracker made on October to December data, and the rule now in its code.

**Slack**

- **The brief or asset is above the ask in the same thread:** that first message is the request, not the later “make a static / take it live” reply. (Neeraj, 23 Oct and 17 Dec; Gamana, 2 Nov.)
- **An asset, then “pls take this live” a few minutes later:** one request, from the asset’s time. (Aditya, 29 Oct 11:37 + 11:41.)
- **A picture with no ask words, and the page team puts the live link in its thread:** the picture is the request. (Rutvik, 18 Dec; Jagdish, 2 Nov.)
- **“Please take the approved content live” with nothing new in it:** the person’s one open request, not a new one. (Palak, 12 Oct.)
- **The page team opens the thread with a draft (“@Aditi taking this live, is it okay?”):** it is about that person’s open request. (Ayush, 21 Dec.)
- **“Align this for a post today as well”, “we have to do another post”:** one more request in the same thread. (Gautami, 1 Oct; Aditi, 22 Dec.)
- **A “2nd deliverable” (or 2nd post, 3rd post…) asked in the thread of an open brief,** with a picture or with ask words: one more request, its own row, at the time of that message; once per “2nd”, “3rd”… of the thread. A chaser about it is no new ask. It is never merged into the brief. While both are open, the first link in the thread goes to the first ask and Claude checks it. (29 Dec 2026.)
- **“You can brief here”, “use this channel”** from Pradheeksha is an invitation, never a request.
- **“For example …” with a link** is a sample, not a live link. The same on WhatsApp for “will this work?”.
- **The same link sent again under another request of the same person:** the second place is the right one. (Aditya, 19 and 20 Oct.)
- **“Don’t take it down”** and **“drop it in the comments”** cancel nothing.
- **“Please upload it asap” under an insight request** is not a campaign request.
- **The page team shows its draft in a new message and the requester answers there “use this caption and go live”:** that thread belongs to his one open request, the live link too. (Chandan, 6 Oct.)
- **“New creative requirement”, and a full brief that has the word “insight” in it,** are requests. (Khushi, 5 Nov; Palak, 9 Oct.)
- **A story asked inside a thread, its link posted as a new message:** it is that request’s story when it is the only open story ask of the page and the brand on the portal card is named in the thread. (Ather, 21 Dec, theinternet.club and freshindianmemes.)
- **Everyday words never prove a match** (nostalgia, cast, back, promotional), also when a brief writes them with a capital. The tracker learns them from the messages. (Golmaal and Amol Parashar, 19 Dec.)

**WhatsApp, in a page’s own group**

- **“Need creative”, “share the draft”, “new campaign”, “isme … katna hai”, “possible?”** with an asset, link or tag is a request.
- **“Approved / GTG / take this live” with the final picture** is the answer to the earlier request: same brand first, else the newest one the page team sent a draft for. Not a new request.
- **Words only** (reminder, “can you share the creatives?”, “one small change”, “take this down”) belong to what is already asked.
- **“One for sarcastic.ind”, “Sarcaxmic too”:** one more request for that page.
- **A person who keeps asking the page team is a requester,** whatever links he shares himself.
- **A direct reply with the live link stays joined,** even when the meme’s caption does not name the campaign, unless the caption clearly names another open request.
- **The person tagged with the link asked for it:** the link never goes to somebody else’s request.

**WhatsApp, asks for many pages**

- **“@all”, “align the pages”, “pages available”:** each page that answers with its link, and each page named in an answer (“TDI UG, TIM, IST”), is a request.
- **“Every day 1 post, totally 10 posts”:** every post with that campaign’s hashtag or portal name is a request of its own.

**Proof**

- **Same caption:** at least 5 words in a row of the caption or copy sent for a request are on the live post, and no other open request has them. That is proof. (Priyanshu’s Gold Spot, 26 Nov; Rutvik’s Hinge, 25 Nov.)
- **Hints come last:** replies, hashtags and captions are matched first, so a mere hint never takes a request away from its real link.

## Doubts: asking the page managers (24 Dec)

When Claude has read the chat, the post and the portal and is still not sure, it goes on the website under All campaigns (“To check”), in two lists: **Questions** and **Links to check**, with the request, the live link, the Slack message links and the reason. Anyone on the team can answer it there.

- **Always on the website** (user, 29 Dec 2026): every doubt, and every answer that has a flaw (example: the same link given for two pages), is sent to the website again as a question. He is not asked in the Claude chat.
- **Who gets it:** **only Ritik (the user), for every page.** The page managers get no Slack message (user, 28 Dec 2026: “page managers ko mat bhej, mujhe hi bheja kar”). Anyone who opens the website can still see and answer the questions.
- **Send to page manager** (user, 29 Dec 2026): each open question on the website has this button, with the manager’s name. One press sends that one question to the page’s manager on Slack, with a link that opens only this question. It stays open on the website and shows “Sent to <name> on <time>” until it is answered. Never sent by itself, never twice to the same person. Ritik’s own pages have no button.
- **When:** between 10 AM and 9 PM. A doubt from the 11 PM check goes out the next morning.
- **On Slack** (user, 25 Dec 2026): only one short message per person, “There are 2 questions waiting for you and 3 links to check”, with the link to the website. The questions themselves are not sent on Slack, and answers are taken on the website only.
- **The answer** is used at the next Claude check and noted in Decisions. Until then the row stays “To check”. No answer = it stays “To check”.
- **Two different answers:** nobody’s answer is picked; the user decides.

These people also post the live links of their pages. On sarcaxmic Aryan posts too, and on sarcastic.ind Yash (yashirahmad1003@gmail.com, not Yash Ghadge); neither gets the doubts. A manager may post his page’s link in any Slack channel.

| Page | Manager |
| --- | --- |
| theindianmemes, sarcaxmic, jhalla.wallah | Shivalika Talukdar |
| indiansavagetexts | Aaditya |
| _relatablegram_, reelyflix | Ritik Sahu |
| freshindianmemes, sarcaxmind, tandoorimemes, totalchutzpa | Kratika |
| indian.standup | Aryan Naman Yadav |
| theinternet.club | Ayush |
| the.startupjourney | Pradheeksha Boopathy |
| unemployed.graduate_, thedopeindian | Chanchal Sarda |
| news.parody | Priyanka |
| sarcastic.ind | Chanda |

Example: Tyohaar Maxxing (sarcastic.ind): two links went up; “Which link is the final one?”

## Type and Source

**Type has three values: Internal, External, FOC.** FOC comes from the WhatsApp group, from a FOC answer to the Ops bot on Slack, or (user, 29 Dec 2026) from the request itself when the requester clearly writes FOC (“need a foc story”). A missing portal card does not change the Type. The website shows it as its own column **FOC: Yes / No** (Yes = Type FOC), and anyone can change it there; that change stays.

| Where the request came from | Type |
| --- | --- |
| Slack | Internal; **FOC** when someone answers “FOC” to the Ops bot’s “Is it Paid or FOC?” in the request’s thread, or when the requester writes FOC in the request. Paid = Internal, also when the requester says it later. The last clear answer wins |
| Rahul DP Campaign (WhatsApp) | Internal (whoever shares it) |
| Any card on the portal | By its request |
| DP (all pages) and DP Pages x Meme’d (WhatsApp) | **FOC**, whoever shares it (Sid and Pradheeksha too) |
| WLDD X DP Handles (WhatsApp) | Internal, whoever shares it (Sid and Pradheeksha too) |
| Page groups (The Indian Memes, The Sarcastic Indian, …) and Campaign Central, shared by Sid (Sudarshan) or Pradheeksha | External |
| Those groups, anyone else | Internal |
| Portal-only post (no request found) | Internal |

**Source** is one of: Slack, WhatsApp, Portal, Portal + Slack, Portal + WhatsApp. “Portal + Slack” means the request is on Slack and the campaign is on the portal; it does not mean the link was posted on Slack. A request never comes on both Slack and WhatsApp; a WhatsApp message about a Slack campaign does not make it “WhatsApp”.

## Filling each field

| Field | Rule |
| --- | --- |
| Request date & time | Time of the message that made the ask (not the brief’s later edits, not the live time) |
| Post date & time | Always the **Instagram live time** of the link; else the portal’s posted time; else the time read from the link id. Never the portal add date or the time the link was shared |
| Page | See “Deciding the page” |
| Campaign / Brand | The **portal’s campaign name** once a card exists; before that, the name from the chat (brand, brief title, hashtags); else “Not named”. Names from Shanu’s sheet are never used |
| Deliverable | Post, Reel, Carousel or Story, from Instagram once live (the real type wins over what the brief said) |
| Live Link / Old link | The request’s live link; a removed-and-reposted post keeps the old link in Old link |
| Requested by | The person who asked, never the page team. Phone numbers are replaced by the saved name (the bot knows them; numbers never go into this public file) |
| Slack link / WhatsApp group | The ask’s Slack link; the WhatsApp group name exactly as in the WhatsApp log (“Rahul DP Campaign”, not “Rahul grp”) |
| Likes, Comments, Views | From the Instagram API **7 days after the post went live** (final numbers). Portal numbers only where the API has none |
| Portal card status | Only the latest: Approved beats Rejected |
| Notes | The reason behind the row, only when something is not usual (see “Notes”) |

- **Request time is the ask, not a later message.** (Example: Sid’s Hotstar brief was sent at 10:46 AM on 1 Dec; 12:31 PM was a later message in the same chat, so the request time is 10:46.)
- **No name in the brief: Claude decides it** (user, 29 Dec 2026), but only from something where the brand is written: the caption of the reel or post that was asked to be shared, the picture or video sent with the request, the caption or slides of the live post, the same message already named for another page, the portal card. A look or a feeling (“this is probably Spotify”) is no proof: it stays “Not named”. Several links in one message with different brands = “Not named”. The name is spelled like the same brand elsewhere on the dashboard. **The portal’s name is always final:** when the card comes, it replaces Claude’s name.
- **Campaign names are clean.** No links inside a name, no generic words alone (“Ad”, “Brief”, “Campaign”, “Premium Handles Brief”), nothing read out of a web address. Use, in order: the portal name; the name in an insight request for the same link (“Campaign name – X Post link – …”); the brand or title in the brief (“Spotify Wrapped”, “Diet Coke x BLUORNG”); else “Not named”.
- **Post type is never guessed.** It comes from Instagram (post, reel, carousel, story). Until Instagram answers, leave the brief’s type; never write “Carousel” by default.
- **A story’s post time is the time read from the story id**, not the time the link was shared. (Example: District story 4043090773989538348 went live 12:16 PM on 2 Dec; it was shared at 12:20.)
- **The same for a post or reel that Instagram has not answered yet** (a link waiting to be opened in the browser): its post time is read from the link code until Instagram’s own time is known, never the time the link was shared. (Example: Triumph 700, theindianmemes, 29 Dec: DhhtNZoGILs went live 2:30 PM and was shared at 5:33 PM; the draft said 5:33 PM.)

**Dates** are written as dd-mm-yyyy with the time on the next line (h:mm AM/PM, IST).

## Notes

**Notes say why, never what.** Pending, Cancelled and Live are already in the status column. The note is empty when nothing is unusual. Use the thread’s last word on it, or the requester’s own words.

| Case | Note |
| --- | --- |
| Pending, draft sent | Draft shared on 24 Dec, waiting for approval |
| Pending, approved | Approved, but no slot on 24 Dec |
| Pending, nobody answers | Shivalika asked on 21 Dec if it is still on, no reply yet |
| On hold, page team said it | Shivalika: “This on hold” (22 Dec) |
| Pending, page team answered something else | <Name> (page team) replied on <date>, not posted yet. Any reply of the page team counts: “No reply from the page team yet” only when the page team wrote nothing at all after the request |
| Cancelled / On hold / Rejected | The requester’s own words; else “Neha asked to stop it on 21 Nov, no reason given” |
| Page changed | Page changed: shifted to Newsline, plus the page team’s reason |
| Link only on the portal | Link found on portal, not on Slack |
| Link in another thread | Link was posted under a later message, not in the request’s thread |
| Late link | Link came 5 days after the request |
| Second post, or story in a thread | Second post from the same thread / Story asked inside the thread |
| Reposted | Reposted: old link … |
| Insight-only link | Added from the insight request of Harsh (22-09); no request found on Slack or WhatsApp |

## Portal rules

- **Late cards go to the month the post went live, and are flagged.** A card added in December whose link went live in November belongs to **November** (the live date decides the month, never the card’s add date). Its row is filled or added with the November post date, and the daily summary lists it as a late card: “Late portal card: November +1 – <page> <link> (added 10 Dec)”, so you know an older month changed after it was counted. Cards can come up to ~25 days late, so a month is final only around the 25th of the next month.

- The portal (creator.wldd.in) is **read only**: never log in, never type a password, never upload anything without asking.
- Read it by **date filter only** (no page filter), covering posts from the last **60 days**, because cards can be added more than 40 days late (one came after 44 days). Keep cards by the date they were added.
- A card is matched to a dashboard row **by its link** (link = primary key). It fills the campaign name, Portal card status, the “Portal +” source and missing likes/comments/views.
- A card is first tried on an open request with no link (Step D). A card with no row and no such request becomes a row: Source Portal, Type Internal, status Live.
- **Rejected cards:** ignored unless the card’s page matches and a Slack or WhatsApp request exists. Always ignore “\[AUTO REJECTED\] The link does not belong to the profile”.
- A post with both an Approved and a Rejected card = one row, status “Approved”.

## Dashboard rules

The dashboard sheet’s **Requests** tab is the final data. The dashboard and the 3 websites read only that tab.

- **Totals count only rows that are 100% sure** (user, 25 Dec 2026). A row with Match “To check” is in no total, table or chart on the website until it is resolved; it shows only in the All campaigns list, with a “To check” tag and Status filter.
- **One row per link.** Before adding a row, check column S (Key) for the link, the Slack link, or (WhatsApp, no link) page + requester + request time within 5 minutes, whatever the group is called.
- **Only the Claude check writes rows.** The bot’s draft never goes on the dashboard by itself. Column O: “Claude checked”, or “To check” when even Claude is not sure.
- **A row added by hand gets every column from the tracker** (Smart requests): request time, Requested by, Type, group, campaign – not only the link and post time. Requests from before the bot's start date are not added by the bot, but a dashboard row with the same live link has its empty cells (and a “Not named” campaign) filled by the bot.
- **Existing rows:** fill blanks. Only these may change: Request status (a request stopped later becomes Cancelled), Live Link after a repost (the old one goes to Old link), Type, Portal card status (latest), “Not named” → a real name, Notes.
- **Merge** two rows that share a link: keep the row with the portal data, fill in the request details from the other, remove the other. Merging is the only allowed deletion.
- **Never write to column S** (it is a formula). Write phone numbers as text.
- Requests the user already said no to are never added: the 4 ACKO stories of 30 Nov, Shark Ninja sarcastic.ind DgfS3LETRzr, Bluestone sarcastic.ind DgiCFNczeZv.
- Every judgment call is written in the **Decisions** tab with the reason; anything only the user can decide is marked “Open - ask user” and asked in chat.

## Never do

- **Never edit** the external tracker or Shanu’s sheet. Read only.
- **Never touch** the dashboard’s Summary tab, sheet sharing or formatting.
- **Instagram, Slack and the portal are read only:** no posting, no logging in, no passwords, no copying login tokens or cookies.
- **Never create a new tab or sheet** without asking the user first.
- **Never ask the user about clear cases:** a clear ask is a request; the channel decides the page.
- **Never decide from link matching alone:** read the actual messages and their thread first.
- **Never review a message without its thread:** replies belong to their parent message, even in old threads.
- **Never re-check old data** in a daily run: only new messages, new uploads and new portal cards (except a new page’s 40-day catch-up). The one exception: a new link may fill an open request’s row from the last 20 days.
- **Never put keys or tokens** in GitHub, the sheets or memory.
- **Every error goes to the user in Slack**, never only into a log (user, 28 Dec 2026). The same error within an hour is counted, not sent again.
- **The Instagram API is paused** (user, 28 Dec 2026). The bot makes no paid call. Links it does not know, from 1 November 2026 on, wait in the tab “IG cache” as “Waiting: open in browser”; the portal check opens at most 25 of them per run in the browser and fills them in.
- **Never look up the same Instagram link twice.** Every answer is saved the moment it comes. The bot stops by itself at 200 look-ups a day (28 Dec 2026: answers were not saved, the same links were asked again all day, and 10,000 credits were gone).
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
| Vaishnavi, insight request containing a story link | **Not** a request | A link inside an insight request that is already in our data is not a campaign |
| Pradheeksha, 4 Dec “we can do 2 slide carousel” inside the Goldi Solar discussion | **Not** a new request | Part of the existing request |
| Smayra, 1 Dec: Wild Stone story asked for 9 pages | One request **per page named** (8 of ours) | Every page named is its own request |
| Palak, 3 Dec “take live on tim” in the theindianmemes channel | Request for theindianmemes | TIM = theindianmemes |
| Mohit, 9 Dec “slot abhi?” + post, link in the same thread | Request, Live | A slot ask is a request |
| Pradheeksha, 22 Dec, Masters’ Union thread: first live link 8:20 PM, then “revised live link” 9:38 PM after a logo fix. Also Ridhima’s OfBusiness thread (sarcaxmic): post DhHrNnYkq\_x on 19 Dec, “pls take this down, client ne bola”, then reposted as a reel DhNa6-ZSpEi on 21 Dec | **One** row: new link in Live Link, first link in Old link | A post removed (or taken down) and reposted is the same campaign |
| Gautami, 22 Dec Avengers Doomsday mandates; Shivalika (page team) replies “This on hold” | Request, **On hold** | The page manager says it is on hold (rule of 30 Dec 2026; before that it stayed Pending) |
| Aditi, 22 Dec, in her old sarcaxmic thread: “we will have to do another post” (1:04 PM) + “can we do another meme dump… before 7 pm” (1:07 PM) | **One new** request (Pending), time 1:04 PM | A replacement post the client asks for is a new request; the second message only adds details |
| Vishwas, 22 Dec Slack: “This is going to be a FOC Story” (FIM, TIC) | Request, Type **FOC** | The requester says FOC in the request (rule of 29 Dec 2026; before that it was Internal) |
| Ritik, 15 Dec, The Indian Memes Internal: shares a theindianmemes post (Dg-WZ0pE\_SP) and asks Pradheeksha “will this work?” | **Not** the live link of her request | A link shared as an example is not a live link |
| Rutvik’s 18 Dec IST ask; Aaditya’s own 19 Dec message “I’ll post this now”; Rutvik “Link ?” and the link in that message’s thread | The link fills **Rutvik’s 18 Dec** row (Live) | A page-team reply that answers an open ask joins it, so links in its thread belong to that ask |
| Aditya, 18 Oct: “Pls post on TIM”, a tag, then caption + video, 37 seconds in all; the link is under the video message | **One** request, Live and closed | One batch; the link in any of its threads closes it, so his later asks are new requests |
| Mohit, 23 Oct: a video, 77 seconds later “Please take this live tomorrow” | **One** request | Within 2 minutes, nobody in between |
| Gautami, 1 Oct: “please upload this on a story” + a post link | Request (Story), live the same day | A story ask, whatever the wording |
| Aayush, 23 Oct: the 13 Oct creative again, “shared earlier I think it got missed” | **Not** a new request | The same creative sent again |
| Muskan, 14 Oct: “pls dont take live after 8”, under it the live link | No new request; the link fills her 5:13 PM ask | A timing note is no ask; the link goes to her only open request |
| Muskan, 14 Nov: video, page team “At 7:30”; the link came only in her 25 Nov insight request | Live, DfuXOhHzez6 | Live 7:25 PM the same day and on the portal |
| Aniket, 17 Nov: Forest Essentials brief, no reply on Slack | Live, link from the portal card | Same page, date and brand; Notes say the link is not on Slack |
| Prakruthi, 20 Dec: OfBusiness reel; “please replace Indian Memes with Newsline” | Request, **Cancelled** | Page changed; the note says where it went |
| Rahul, 25 Nov: “need one slot for indianmemes for today”, nothing after it | Request, Pending; from 2 Dec a weekly question asks if it is still pending | A slot ask is a request, also with nothing after it; silence never cancels |
| Gautami, 25 Dec: “heres a creative for sarcaxmind”, no brand in words; portal card “District x End of Season Sale” | Live, link from the portal card | Every word of the card’s name is in her picture, and the post shows the same picture |
| Rajdeep, 25 Dec slot without a brand; 29 Dec Triumph 700 picture in a new message | **Two** requests | A new message with a new ask is a new request; nobody is asked if it is the same campaign |

## Live since 25 Dec 2026

**No date limit:** a request is made for every month that was fetched, on WhatsApp exactly as on Slack. **An Instagram link is looked up once** (ScrapeCreators); the answer stays in the “IG cache” tab and is used again in every later backfill. A link that did not open is asked again after a day, three times at most. **A refused API key is not one of those tries** (ScrapeCreators answers 402 or 429: the key’s own credit limit is used up, even when the account still has credits): the link waits a day and is looked up again, however long it takes, and the user gets a Slack warning once a day to raise the key’s limit. (28 Dec 2026: the key’s limit of 10,000 credits was reached and 189 links failed in one run; Muskan’s FIM link of 27 Dec could not get its page.)

Not proven yet on real data: OCR on many real pictures, doubt messages to the page managers, Slack channels other than theindianmemes, and WhatsApp groups other than Rahul DP Campaign.

