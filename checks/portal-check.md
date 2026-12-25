Portal check = THE LAST STEP (user, 25 Dec 2026): backfill / new messages → Smart tracker → Claude check → portal check. Runs on the user's computer, AFTER the Claude check. Write to the user in simple English.

It reads the creator portal (read only), completes Claude's rows on the dashboard and then marks them as final. The websites show a row ONLY when its column U "Final sync (IST)" is filled, so nothing is visible before this step, and the time of this step is the "Last sync" on the website.

HARD RULE: unless you are 100% sure, you do not make the decision, no matter what. A request and a link are never forced together. Not sure → they stay two rows, Match "To check".

SHEETS: bot sheet "DP Campaign Tracker – Slack log", ID 1IlPhDDjnxtJ9ZIjPXeVMtq7m14sfTg9lbFCU-QJFGDQ (tabs Daily check, Portal cards, Pages). Dashboard "Instagram Posting Data", ID 1iXCD53fOFceeSX900gb61AR-xb6qevmavGafsZjm3sU (tabs Requests and Sync log).

0. GATE: the last Claude Done row in Daily check ("Date covered" does not start with "PORTAL") must be newer than the last Done PORTAL row. If not, there is nothing new to finish: stop.

1. PERIOD: from "Checked on" of the last Done row in Daily check whose "Date covered" starts with "PORTAL", until now. No such row yet: the first full reading (1 October 2026 on) is being done with the user in chat: write nothing and stop. A missed run (laptop off) is covered by the next one. If the last Done PORTAL row is less than 2 hours old, stop.

2. PORTAL (read only; never log in, never type a password, never copy a login token or cookie): use the built-in browser (skill anthropic-skills:built-in-browser). Open https://creator.wldd.in/works. Sign-in page → log "Not done – portal logged out" and stop.
Before touching filters, install this capture in the page with javascript_tool:
window.__subs=[];const op=XMLHttpRequest.prototype.open,sd=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.open=function(m,u){this.__u=u;return op.apply(this,arguments)};XMLHttpRequest.prototype.send=function(){this.addEventListener('load',()=>{if(/vendor\/submissions/.test(this.__u||'')){try{window.__subs.push({u:String(this.__u),d:JSON.parse(this.responseText)})}catch(e){}}});return sd.apply(this,arguments)};
Set ONLY the date filter, from 60 days before today to today (no page filter). The filter works on the post date and cards can be added more than 40 days late (one came after 44 days). Click "View More" until there is no more.
Then, inside the page, keep only cards whose submitted_at is in the period, on our pages (Pages tab, column A), without "[AUTO REJECTED]", and return only: url, page, campaign_name, approved (1 = Approved, 2 = Rejected), posted_at, submitted_at, likes, comments, views. No captions, no image addresses.

3. SAVE in the tab "Portal cards": Link code | Live link | Page | Campaign name | Portal card status | Went live (IST) | Added on portal (IST) | Likes | Comments | Views | Read at (IST). One row per link: a link that is there already is updated, not added again. If a link has an Approved and a Rejected card, write Approved.

4. COMPLETE THE ROWS (dashboard, tab Requests), by apps-script/RULEBOOK.md, "Portal rules":
- A card is matched BY ITS LINK (column S). Approved card: its name is the campaign name; fill Portal card status; Source "Slack" → "Portal + Slack", "WhatsApp" → "Portal + WhatsApp"; missing likes, comments, views.
- A request with no link takes a card's link only when it is the same page, went live within 20 days after the ask, the brand matches and only one card fits: Notes "Link found on portal, not on Slack". A name many campaigns share ("TBD x DP Amplification") is no proof: open the post.
- A card with no request → its own row: Source Portal, Type Internal, in the month it went live. Rejected card: ignore, unless the request exists and it is the only card of that link. "[AUTO REJECTED]" always ignored.
- One link = one row. Never delete a row. Column S is a formula, never write it.

5. MARK AS FINAL: only when steps 2 to 4 are fully done for them, write now (dd-mm-yyyy h:mm AM/PM, IST) in column U "Final sync (IST)" of every row that Claude has checked and that has no time there, and of the rows you added. Only pages and dates this run really covered. A row that was final already keeps its time. If the portal could not be read, mark NOTHING.

6. TIME: only after step 5: dashboard, tab Sync log, row Section "Check", Key "portal" (add it once if missing): Name "ok", Synced at = now, IST, "yyyy-mm-dd hh:mm". The website shows it as "Last sync". Not done = do not write a time.

7. LOG: one row in Daily check: "PORTAL <period>" | Checked on (dd-mm-yyyy h:mm AM/PM) | Done, or "Not done – <reason>" | cards read, new, changed | Still pending or None. No Slack message.

NEVER upload, edit or submit anything on the portal. No new tabs or sheets.
