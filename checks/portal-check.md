Portal check – runs on the user's computer, about 30 minutes before each Claude check (10:40 AM, 2:40 PM, 6:40 PM, 10:40 PM IST). Write to the user in simple English.

It only READS the creator portal and saves what is new in the bot sheet. It never writes on the dashboard's Requests tab: the Claude check does that a little later.

SHEETS: bot sheet "DP Campaign Tracker – Slack log", ID 1IlPhDDjnxtJ9ZIjPXeVMtq7m14sfTg9lbFCU-QJFGDQ (tabs Daily check, Portal cards, Pages). Dashboard "Instagram Posting Data", ID 1iXCD53fOFceeSX900gb61AR-xb6qevmavGafsZjm3sU (only the tab Sync log).

1. PERIOD: from "Checked on" of the last Done row in Daily check whose "Date covered" starts with "PORTAL", until now. No such row yet: the first full reading (1 October 2026 on) is being done with the user in chat: write nothing and stop. A missed run (laptop off) is covered by the next one. If the last Done PORTAL row is less than 2 hours old, stop.

2. PORTAL (read only; never log in, never type a password, never copy a login token or cookie): use the built-in browser (skill anthropic-skills:built-in-browser). Open https://creator.wldd.in/works. Sign-in page → log "Not done – portal logged out" and stop.
Before touching filters, install this capture in the page with javascript_tool:
window.__subs=[];const op=XMLHttpRequest.prototype.open,sd=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.open=function(m,u){this.__u=u;return op.apply(this,arguments)};XMLHttpRequest.prototype.send=function(){this.addEventListener('load',()=>{if(/vendor\/submissions/.test(this.__u||'')){try{window.__subs.push({u:String(this.__u),d:JSON.parse(this.responseText)})}catch(e){}}});return sd.apply(this,arguments)};
Set ONLY the date filter, from 60 days before today to today (no page filter). The filter works on the post date and cards can be added more than 40 days late (one came after 44 days). Click "View More" until there is no more.
Then, inside the page, keep only cards whose submitted_at is in the period, on our pages (Pages tab, column A), without "[AUTO REJECTED]", and return only: url, page, campaign_name, approved (1 = Approved, 2 = Rejected), posted_at, submitted_at, likes, comments, views. No captions, no image addresses.

3. SAVE in the tab "Portal cards": Link code | Live link | Page | Campaign name | Portal card status | Went live (IST) | Added on portal (IST) | Likes | Comments | Views | Read at (IST). One row per link: a link that is there already is updated, not added again. If a link has an Approved and a Rejected card, write Approved.

4. TIME: dashboard, tab Sync log, row Section "Check", Key "portal" (add it once if missing): Name "ok", Synced at = now, IST, "yyyy-mm-dd hh:mm". The websites show it as "Portal last checked on".

5. LOG: one row in Daily check: "PORTAL <period>" | Checked on (dd-mm-yyyy h:mm AM/PM) | Done, or "Not done – <reason>" | cards read, new, changed | Still pending or None. No Slack message.

NEVER upload, edit or submit anything on the portal. Never change the dashboard's Requests tab. No new tabs or sheets.
