Portal check = THE LAST STEP (user, 25 Dec 2026): backfill / new messages → Smart tracker → Claude check → portal check. Runs on the user's computer, AFTER the Claude check. Write to the user in simple English.

It reads the creator portal (read only), completes Claude's rows on the dashboard and then marks them as final. The websites show a row ONLY when its column U "Final sync (IST)" is filled, so nothing is visible before this step, and the time of this step is the "Last sync" on the website.

HARD RULE: unless you are 100% sure, you do not make the decision, no matter what. A request and a link are never forced together. Not sure → they stay two rows, Match "To check".

SHEETS: bot sheet "DP Campaign Tracker – Slack log", ID 1IlPhDDjnxtJ9ZIjPXeVMtq7m14sfTg9lbFCU-QJFGDQ (tabs Daily check, Portal cards, Pages). Dashboard "Instagram Posting Data", ID 1iXCD53fOFceeSX900gb61AR-xb6qevmavGafsZjm3sU (tabs Requests and Sync log).

0. GATE: the last Claude Done row in Daily check ("Date covered" does not start with "PORTAL") must be newer than the last Done PORTAL row. If not, there is nothing new to finish on the portal: skip the portal steps. Then look at the tab "IG cache": rows with "Waiting: open in browser" (or live rows without numbers, list B in step 3B)? Do ONLY step 3B and write one Daily check row with "Date covered" = "INSTAGRAM", Status "Links only" (never "Done", so that the period of the next portal check stays right); mark nothing as final. No such links either: stop.

1. PERIOD: from "Checked on" of the last Done row in Daily check whose "Date covered" starts with "PORTAL", until now. No such row yet: the first full reading (1 October 2026 on) is being done with the user in chat: write nothing and stop. A missed run (laptop off) is covered by the next one. If the last Done PORTAL row is less than 2 hours old, stop.

2. PORTAL (read only; never log in, never type a password, never copy a login token or cookie): use the built-in browser (skill anthropic-skills:built-in-browser). Open https://creator.wldd.in/works. Sign-in page → log "Not done – portal logged out" and stop.
Before touching filters, install this capture in the page with javascript_tool:
window.__subs=[];const op=XMLHttpRequest.prototype.open,sd=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.open=function(m,u){this.__u=u;return op.apply(this,arguments)};XMLHttpRequest.prototype.send=function(){this.addEventListener('load',()=>{if(/vendor\/submissions/.test(this.__u||'')){try{window.__subs.push({u:String(this.__u),d:JSON.parse(this.responseText)})}catch(e){}}});return sd.apply(this,arguments)};
Set ONLY the date filter, from 60 days before today to today (no page filter). The filter works on the post date and cards can be added more than 40 days late (one came after 44 days). Click "View More" until there is no more.
Then, inside the page, keep only cards whose submitted_at is in the period, on our pages (Pages tab, column A; the portal writes some names without the dots or underscores, for example "Relatablegram" = _relatablegram_, so compare the letters and digits only), without "[AUTO REJECTED]", and return only: url, page, campaign_name, approved (1 = Approved, 2 = Rejected), posted_at, submitted_at, likes, comments, views. No captions, no image addresses.

2B. ONE TIME (29 Dec 2026, user: "why are you in doubt?"): the cards of the two stories 4037521973776771653 (Coca Cola) and 4057611917723441569 (Ather), portal page "Relatablegram", are saved too, also if they are older than the period, and their dashboard rows are completed by link like every other row. When both are in "Portal cards", skip this step. A card whose link is on the dashboard already is never a question for the user.

2C. sarcastic.ind: cards without a dashboard row are saved in "Portal cards" as always, but not listed as waiting: the user starts its WhatsApp group in January 2027 (user, 29 Dec 2026). The paused ScrapeCreators API is known too: no USER ACTION for it.

3. SAVE in the tab "Portal cards": Link code | Live link | Page | Campaign name | Portal card status | Went live (IST) | Added on portal (IST) | Likes | Comments | Views | Read at (IST). One row per link: a link that is there already is updated, not added again. If a link has an Approved and a Rejected card, write Approved.

3B. INSTAGRAM LINKS IN THE BROWSER (user, 28 Dec 2026: the API is paused, so the links are opened by hand here). Same built-in browser. Only posts from 1 November 2026 on. This step never stops the rest of the portal check: whatever happens here, go on with step 4.
a) List A: rows of the tab "IG cache" (bot sheet) whose column B is "Waiting: open in browser" and whose code (column A) has no other row with an account in column D. List B: Live rows on the dashboard with a post or reel link (no story), went live more than 7 days ago, with Likes, Comments and Views all empty. First A, then B, newest first, AT MOST 25 LINKS PER RUN. The rest is for the next run.
b) Open one link after the other in the same tab, https://www.instagram.com/p/<code>/, wait about 5 seconds, read, then wait another 5 to 10 seconds before the next one. Read with javascript_tool only what the page shows:
JSON.stringify({url:location.href,own:(document.querySelector('meta[property="og:url"]')||{}).content,d:(document.querySelector('meta[property="og:description"]')||{}).content,t:(document.querySelector('time')||{}).dateTime,next:!!document.querySelector('[aria-label="Next"]')})
"og:url" has the page name and p or reel; "og:description" starts with likes, comments and page name, then the caption. The code of the address must be the code you opened, else read nothing from it. Reel = "/reel/", Carousel = "Next" is there, else Post. The page name comes from og:url. If the post is a collab, the first name is the owner; when one of our pages (Pages tab, or the 16 pages in the rulebook) is named next to it in the header, write our page.
c) List A: fill THAT row of "IG cache", columns A to K: Code (unchanged) | Reel, Carousel or Post | Posted at ('dd-mm-yyyy h:mm AM/PM, IST; empty if the page shows no time) | page name without @ | checked now ('dd-mm-yyyy h:mm AM/PM) | empty | Likes | Comments | "-" | Caption (at most 2000 characters) | empty. Likes and Comments only when the post is more than 7 days old, else leave them empty. Both dates are written as text, with ' in front, so that the sheet does not change them. "Page not available" can be wrong for a few minutes (29 Dec 2026: a whole page of ours showed it and was back 20 minutes later): go on with the other links and open this link once more at the end of the step. Only when it is not available both times: column B "Check failed (404): not available in the browser", nothing else. The same when Instagram opens a profile or another page instead of the post in two runs: write that text, do not open it again every run.
List B: write Likes and Comments into the dashboard row (columns K, L). Views stay empty: Instagram does not show them there. A number like "55K" is written as 55000. Hidden likes: leave them empty and write the comments.
d) STOP this step at once, and open no more Instagram pages in this run, when Instagram shows a login page, "Try again later", "suspicious activity", a check that you are human, or two pages in a row that do not load. Never log in, never solve a check, never try another browser or address, never like, follow, comment or message.
e) Never decide anything here: which request a link belongs to is for the Smart tracker and the next Claude check.
In the Daily check row (step 7) write: "Instagram: <n> opened, <n> filled, <n> not available, <n> still waiting", and if it was stopped, what Instagram showed.

4. COMPLETE THE ROWS (dashboard, tab Requests), by apps-script/RULEBOOK.md, "Portal rules":
- A card is matched BY ITS LINK (column S). Approved card: its name is the campaign name; fill Portal card status; Source "Slack" → "Portal + Slack", "WhatsApp" → "Portal + WhatsApp"; missing likes, comments, views.
- A request with no link takes a card's link only when it is the same page, went live within 20 days after the ask, the brand matches and only one card fits: Notes "Link found on portal, not on Slack". A name many campaigns share ("TBD x DP Amplification") is no proof: open the post.
- A card with no request → its own row: Source Portal, Type Internal, in the month it went live. Rejected card: ignore, unless the request exists and it is the only card of that link. "[AUTO REJECTED]" always ignored.
- One link = one row. Never delete a row. Column S is a formula, never write it.

5. MARK AS FINAL: only when steps 2 to 4 are fully done for them, write now (dd-mm-yyyy h:mm AM/PM, IST) in column U "Final sync (IST)" of every row that Claude has checked and that has no time there, and of the rows you added. Only pages and dates this run really covered. A row that was final already keeps its time. If the portal could not be read, mark NOTHING.

6. TIME: only after step 5: dashboard, tab Sync log, row Section "Check", Key "portal" (add it once if missing): Name "ok", Synced at = now, IST, "yyyy-mm-dd hh:mm". The website shows it as "Last sync". Not done = do not write a time.

7. LOG: one row in Daily check: "PORTAL <period>" | Checked on (dd-mm-yyyy h:mm AM/PM) | Done, or "Not done – <reason>" | cards read, new, changed | Still pending or None. No Slack message.

NEVER upload, edit or submit anything on the portal or on Instagram. No new tabs or sheets.
