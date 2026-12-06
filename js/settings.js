import { S } from "./state.js";
import { DB } from "./db.js";
import { esc, $, toast, fail } from "./utils.js";
import { openDietaryPopup } from "./popups.js";
import { refresh, registerRenderer } from "./views.js";

/* ============ My settings ============ */
function renderSettings(){
  var p = S.profile;
  if (!p){ $("settingsBody").innerHTML = '<div class="empty">Your profile is still being set up — try again in a moment.</div>'; return; }
  var allow = (p.dietary_allow_list || []).map(function(t){ return '<span class="diet-chip allow">' + esc(t) + '</span>'; }).join(" ");
  var deny = (p.dietary_deny_list || []).map(function(t){ return '<span class="diet-chip deny">' + esc(t) + '</span>'; }).join(" ");
  var mode = p.agent_mode || 'auto';
  $("settingsBody").innerHTML =
    '<div class="panel"><form class="stack" id="settingsForm" style="max-width:none">' +
      '<div class="field"><label for="setName">Your name</label><input type="text" id="setName" value="' + esc(p.display_name || "") + '"><div class="hint">Shown on menus, messages, and shared recipes. Signed in as ' + esc(p.email || S.user.email || "") + '.</div></div>' +
      '<div><button class="btn primary small" type="submit">Save name</button></div></form>' +
    '<div class="sub-panel"><h3 class="serif" style="margin:0 0 4px;font-size:1.15rem">Dietary restrictions</h3>' +
      '<p style="margin:0 0 10px;color:var(--ink-soft);font-size:.92rem">Only you can change these. On event menus, dishes are checked against everyone&rsquo;s lists: a ! warns when a dish contains something on anyone&rsquo;s avoid list, a ✓ marks your prefer list.</p>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span class="blk-lbl">Prefer list:</span> ' + (allow || '<span style="color:var(--ink-soft)">nothing yet</span>') + '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px"><span class="blk-lbl">Avoid list:</span> ' + (deny || '<span style="color:var(--ink-soft)">nothing yet</span>') + '</div>' +
      '<div style="margin-top:12px"><button type="button" class="btn small primary" id="settingsDietEdit">Edit</button></div></div>' +
    '<div class="sub-panel"><h3 class="serif" style="margin:0 0 4px;font-size:1.15rem">Connected accounts</h3>' +
      '<div id="identitiesList" style="display:flex;flex-direction:column;gap:8px"><span style="color:var(--ink-soft)">Loading…</span></div>' +
      '<div id="identitiesActions" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"></div>' +
      '<p id="identitiesStatus" style="margin:10px 0 0;color:var(--ink-soft);font-size:.92rem"></p></div>' +
    '<details class="sub-panel"><summary class="serif" style="margin:0 0 4px;font-size:1.15rem;cursor:pointer">AI agent settings</summary>' +
      '<div class="field"><label for="setAgentMode">Agent status</label><select id="setAgentMode">' +
        '<option value="auto"' + (mode === 'auto' ? ' selected' : '') + '>Auto — decide from how this account is used</option>' +
        '<option value="agent"' + (mode === 'agent' ? ' selected' : '') + '>Agent</option>' +
        '<option value="not_agent"' + (mode === 'not_agent' ? ' selected' : '') + '>Not an agent</option>' +
      '</select><div class="hint">Agent accounts are never offered as someone who can bring a dish to an event — agents can read and share recipes, but they can&rsquo;t bake a pie. On Auto, this account counts as an agent once it changes recipes through the MCP server. Choose Not an agent if an agent signs in as you.</div></div>' +
      '<div style="margin-bottom:12px"><button type="button" class="btn small primary" id="settingsSaveAgent">Save agent status</button></div>' +
      '<h3 class="serif" style="margin:0 0 4px;font-size:1.15rem">MCP access</h3>' +
      '<p style="margin:0 0 10px;color:var(--ink-soft);font-size:.92rem">To connect an AI agent to this book, point it at <code>https://dxuvfvvdggtfqfoddiuv.supabase.co/functions/v1/recipe-mcp</code>.</p>' +
    '</details></div>';
  $("settingsForm").addEventListener("submit", function(e){
    e.preventDefault();
    DB.profiles.update(S.user.id, { display_name: $("setName").value.trim() })
      .then(function(res){ if (res.error) throw res.error; toast("Saved."); return refresh(); }).catch(fail);
  });
  $("settingsSaveAgent").addEventListener("click", function(){
    var newMode = $("setAgentMode").value;
    // Sync the effective is_agent flag with the chosen mode. Auto keeps the
    // current flag when the mode was already Auto (so saving does not clear
    // an auto-detected flag); switching into Auto restarts detection.
    var syncAgent = newMode === 'agent' ? true : newMode === 'not_agent' ? false : (mode === 'auto' ? !!p.is_agent : false);
    DB.profiles.update(S.user.id, { agent_mode: newMode, is_agent: syncAgent })
      .then(function(res){ if (res.error) throw res.error; toast("Agent status saved."); return refresh(); }).catch(fail);
  });
  $("settingsDietEdit").addEventListener("click", function(){
    openDietaryPopup(p, function(allowList, denyList){
      DB.profiles.update(S.user.id, { dietary_allow_list: allowList, dietary_deny_list: denyList })
        .then(function(res){ if (res.error) throw res.error; toast("Your dietary restrictions are saved."); return refresh(); }).catch(fail);
    });
  });
  /* Connected accounts: every sign-in linked to this user, with Link /
     Unlink. All of them lead to the same account, recipes, and groups.
     Email needs no linking — a one-time code signs into whichever
     account matches the email. Unlinking needs at least two methods
     left (Supabase enforces it too); the last one gets no button. */
  var LINK_PROVIDERS = [{ id: "google", label: "Google" }, { id: "discord", label: "Discord" }];
  var identities = [];
  function providerLabel(pr){
    var m = { google: "Google", discord: "Discord", apple: "Apple", email: "Email", phone: "Phone" };
    return m[pr] || (pr ? pr.charAt(0).toUpperCase() + pr.slice(1) : "Account");
  }
  function renderIdentities(){
    var box = $("identitiesList"), acts = $("identitiesActions");
    if (!box || !acts) return;
    if (!identities.length){
      box.innerHTML = '<span style="color:var(--ink-soft)">No sign-in methods found.</span>';
    } else {
      box.innerHTML = identities.map(function(idn, idx){
        var email = (idn.identity_data && idn.identity_data.email) || "";
        var line = '<div style="display:flex;gap:8px;align-items:center;justify-content:space-between"><span><strong>' + esc(providerLabel(idn.provider)) + '</strong>' + (email ? ' — ' + esc(email) : ' <span style="color:var(--ink-soft)">(no email shared)</span>') + '</span>';
        if (identities.length > 1) line += '<button type="button" class="btn small" data-unlink="' + idx + '">Unlink</button>';
        return line + '</div>';
      }).join("");
    }
    var BRAND = {
      google: { cls: "google-btn small", logo: '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>' },
      discord: { cls: "discord-btn small", logo: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M20.317 4.37a19.79 19.79 0 00-4.885 1.515.074.074 0 00-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 00-5.487 0 12.64 12.64 0 00-.617-1.25.077.077 0 00-.079-.037A19.736 19.736 0 003.677 4.37a.07.07 0 00-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 00.031.056 19.9 19.9 0 005.993 3.03.078.078 0 00.084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 00-.041-.106 13.107 13.107 0 01-1.872-.892.077.077 0 01-.007-.128c.126-.094.252-.192.372-.291a.074.074 0 01.078-.01c3.928 1.793 8.18 1.793 12.061 0a.074.074 0 01.079.009c.12.099.246.198.373.292a.077.077 0 01-.006.128 12.3 12.3 0 01-1.873.891.077.077 0 01-.041.107c.36.698.772 1.363 1.225 1.993a.076.076 0 00.084.029 19.84 19.84 0 006.002-3.03.077.077 0 00.032-.055c.5-5.177-.838-9.674-3.549-13.66a.06.06 0 00-.031-.03zM8.02 15.331c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.418 2.157-2.418 1.21 0 2.176 1.095 2.157 2.418 0 1.334-.956 2.419-2.157 2.419zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.418 2.157-2.418 1.21 0 2.176 1.095 2.157 2.418 0 1.334-.946 2.419-2.157 2.419z"/></svg>' }
    };
    acts.innerHTML = LINK_PROVIDERS.filter(function(pr){ return !identities.some(function(idn){ return idn.provider === pr.id; }); })
      .map(function(pr){ var b = BRAND[pr.id] || { cls: "btn small primary", logo: "" }; return '<button type="button" class="' + b.cls + '" data-link="' + pr.id + '">' + b.logo + 'Link ' + pr.label + '</button>'; }).join("");
  }
  function openIdentityUrl(url, label){
    var win = null;
    try { win = window.open(url, "_blank"); } catch (e) { win = null; }
    if (win){
      toast(label + " sign-in opened in a new tab — finish there and you'll land back in your recipe book.");
    } else {
      var st = $("identitiesStatus");
      var safeUrl = String(url).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
      if (st) st.innerHTML = 'Your browser blocked the new tab. <a href="' + safeUrl + '" target="_blank" rel="noopener">Tap here to continue to ' + esc(label) + '</a>.';
      else toast("Your browser blocked the new tab — tap Link " + label + " again.");
    }
  }
  $("identitiesActions").addEventListener("click", function(e){
    var btn = e.target && e.target.closest ? e.target.closest("[data-link]") : null;
    if (!btn) return;
    var pr = LINK_PROVIDERS.filter(function(x){ return x.id === btn.getAttribute("data-link"); })[0];
    if (!pr) return;
    var st = $("identitiesStatus"); if (st) st.textContent = "Opening " + pr.label + " sign-in…";
    DB.auth.linkUrl(pr.id).then(function(url){ openIdentityUrl(url, pr.label); }).catch(fail);
  });
  $("identitiesList").addEventListener("click", function(e){
    var btn = e.target && e.target.closest ? e.target.closest("[data-unlink]") : null;
    if (!btn) return;
    var idn = identities[parseInt(btn.getAttribute("data-unlink"), 10)];
    if (!idn) return;
    var email = (idn.identity_data && idn.identity_data.email) || "";
    if (!confirm("Unlink " + providerLabel(idn.provider) + (email ? " (" + email + ")" : "") + "? You won't be able to sign in with it until you link it again.")) return;
    DB.auth.unlinkIdentity(idn).then(function(res){ if (res && res.error) throw res.error; toast("Unlinked."); return refresh(); }).catch(fail);
  });
  DB.auth.getIdentities().then(function(list){ identities = list || []; renderIdentities(); }).catch(function(err){
    var box = $("identitiesList");
    if (box) box.innerHTML = '<span style="color:var(--ink-soft)">Couldn&rsquo;t load your sign-in methods.</span>';
    console.error(err);
  });
}


registerRenderer("settings", renderSettings);

export { renderSettings };
