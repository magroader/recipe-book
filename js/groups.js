import { S } from "./state.js";
import { DB } from "./db.js";
import {
  esc, $, toast, fail, profileById, profileName, groupById,
  groupMembers, isGroupAdmin, myGroups, robotIcon
} from "./utils.js";
import { show, openPopup, closePopup } from "./ui.js";
import { openDietaryPopup } from "./popups.js";
import { openDetail } from "./recipes.js";
// Cycle with events.js (it imports openMemberPicker from here; both are
// only ever called at runtime, after all modules have loaded — safe in ESM).
import { renderEventDetail } from "./events.js";
import { refresh, registerRenderer } from "./views.js";

/* Add members to a group — pick from people and groups you already know.
   Used by the group page and by the event page (an event's members are
   its group's members). Picking a group copies its members in once;
   nobody already in is offered again. */
function openMemberPicker(gid){
  var current = {};
  groupMembers(gid).forEach(function(m){ if (m.user_id) current[m.user_id] = 1; if (m.invited_email) current[String(m.invited_email).toLowerCase()] = 1; });
  var knownIds = {};
  S.members.forEach(function(m){ if (m.user_id && m.user_id !== S.user.id && !current[m.user_id]) knownIds[m.user_id] = 1; });
  var people = Object.keys(knownIds).map(function(id){ return profileById(id); }).filter(function(p){ return !!p; });
  people.sort(function(a, b){ return profileName(a).localeCompare(profileName(b)); });
  var groups = myGroups().filter(function(g){ return g.id !== gid; });
  var peopleHtml = people.map(function(p){
    return '<button type="button" class="pop-option" data-pick-user="' + p.id + '">' + esc(profileName(p)) + (p.is_agent ? ' <span class="agent-badge">' + robotIcon() + 'Agent</span>' : '') + (p.email ? ' <span style="color:var(--ink-soft);font-size:.85rem">' + esc(p.email) + '</span>' : '') + '</button>';
  }).join("");
  var groupHtml = groups.map(function(g){
    var n = groupMembers(g.id).length;
    return '<button type="button" class="pop-option" data-pick-group="' + g.id + '">' + esc(g.name) + ' <span style="color:var(--ink-soft);font-size:.85rem">' + n + (n === 1 ? " member" : " members") + ' — add all</span></button>';
  }).join("");
  openPopup("Add members",
    (peopleHtml ? '<p style="color:var(--ink-soft);margin:0 0 6px">People you know:</p>' + peopleHtml : '<p style="color:var(--ink-soft)">No one new to add — everyone you know is already in.</p>') +
    (groupHtml ? '<p style="color:var(--ink-soft);margin:12px 0 6px">Or add a whole group:</p>' + groupHtml : ''));
  document.querySelectorAll("[data-pick-user]").forEach(function(b){
    b.addEventListener("click", function(){
      var p = profileById(b.getAttribute("data-pick-user")); if (!p) return;
      closePopup();
      DB.groups.addMember({ group_id: gid, user_id: p.id, role: "member", added_by: S.user.id })
        .then(function(res){ if (res.error) throw res.error; toast(profileName(p) + " added."); return refresh(); }).catch(fail);
    });
  });
  document.querySelectorAll("[data-pick-group]").forEach(function(b){
    b.addEventListener("click", function(){
      var g = groupById(b.getAttribute("data-pick-group")); if (!g) return;
      closePopup();
      var rows = [];
      groupMembers(g.id).forEach(function(m){
        if (m.user_id && !current[m.user_id] && m.user_id !== S.user.id) rows.push({ group_id: gid, user_id: m.user_id, role: "member", added_by: S.user.id });
        else if (!m.user_id && m.invited_email && !current[String(m.invited_email).toLowerCase()]) rows.push({ group_id: gid, invited_email: m.invited_email, role: "member", added_by: S.user.id });
      });
      if (!rows.length){ toast("Everyone in " + g.name + " is already in."); return; }
      Promise.all(rows.map(function(row){ return DB.groups.addMember(row); }))
        .then(function(res){ var err = res.find(function(x){ return x.error; }); if (err) throw err.error; toast(rows.length + (rows.length === 1 ? " person" : " people") + " added from " + g.name + "."); return refresh(); }).catch(fail);
    });
  });
}

/* ============ Groups & people ============ */
function renderGroups(){
  /* Event groups live on their event's page, not here. */
  var visible = S.groups.filter(function(g){ return !S.events.some(function(ev){ return ev.group_id === g.id; }); });
  $("groupList").innerHTML = visible.length ? visible.map(function(g){
    var ms = groupMembers(g.id);
    var names = ms.map(function(m){ var prof = m.user_id ? profileById(m.user_id) : null; var n = m.user_id ? profileName(prof) : m.invited_email + " (invited)"; return (prof && prof.is_agent) ? n + " (agent)" : n; });
    var sharedRecipes = S.recipes.filter(function(r){ return r.owner_group_id === g.id; }).length +
      S.recipeShares.filter(function(s){ return s.shared_with_group_id === g.id; }).length;
    return '<button type="button" class="summary-card" data-group="' + g.id + '"><h3>' + esc(g.name) + '</h3>' +
      (g.description ? '<p class="summary-meta">' + esc(g.description) + '</p>' : '') +
      '<p class="summary-meta">' + ms.length + (ms.length === 1 ? " member" : " members") + (names.length ? ": " + esc(names.join(", ")) : "") + '</p>' +
      '<p class="summary-meta">' + sharedRecipes + (sharedRecipes === 1 ? " recipe" : " recipes") + ' shared with this group</p></button>';
  }).join("") : '<div class="empty">No groups yet. Create one — for example, a “Family” group for you, Mel, and Nerd.</div>';
  document.querySelectorAll("[data-group]").forEach(function(b){
    b.addEventListener("click", function(){ S.groupDetailId = b.getAttribute("data-group"); renderGroupDetail(); show("group-detail"); });
  });
  $("peopleList").innerHTML = S.profiles.length ? S.profiles.map(function(p){
    var isMe = p.id === S.user.id;
    var allow = (p.dietary_allow_list || []).map(function(t){ return '<span class="diet-chip allow">' + esc(t) + '</span>'; }).join(" ");
    var deny = (p.dietary_deny_list || []).map(function(t){ return '<span class="diet-chip deny">' + esc(t) + '</span>'; }).join(" ");
    return '<div class="person-block"><strong>' + esc(profileName(p)) + '</strong>' + (isMe ? ' <span class="share-badge">That&rsquo;s you</span>' : '') + (p.is_agent ? ' <span class="agent-badge">' + robotIcon() + 'Agent</span>' : '') +
      '<div style="color:var(--ink-soft);font-size:.88rem">' + esc(p.email || "") + '</div>' +
      '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
      (allow ? '<span class="blk-lbl">Wants:</span> ' + allow : '') + (deny ? '<span class="blk-lbl">Avoids:</span> ' + deny : '') +
      (!allow && !deny ? '<span style="color:var(--ink-soft);font-size:.9rem">No dietary restrictions set.</span>' : '') +
      (isMe ? '<button type="button" class="mini-btn" data-mydiet="1">Edit</button>' : '') + '</div></div>';
  }).join("") : '<p style="color:var(--ink-soft)">Just you so far. People appear here once you share a group or an event.</p>';
  var myBtn = document.querySelector("[data-mydiet]");
  if (myBtn) myBtn.addEventListener("click", function(){
    openDietaryPopup(S.profile, function(allow, deny){
      DB.profiles.update(S.user.id, { dietary_allow_list: allow, dietary_deny_list: deny })
        .then(function(res){ if (res.error) throw res.error; toast("Your dietary restrictions are saved."); return refresh(); }).catch(fail);
    });
  });
}
$("toggleGroupForm").addEventListener("click", function(){ $("groupForm").hidden = !$("groupForm").hidden; });
$("groupForm").addEventListener("submit", function(e){
  e.preventDefault();
  var name = $("gName").value.trim(); if (!name) return;
  DB.groups.insert({ name: name, description: $("gDesc").value.trim() || null, created_by: S.user.id })
    .then(function(res){
      if (res.error) throw res.error;
      $("groupForm").reset(); $("groupForm").hidden = true; toast("Group created — you&rsquo;re its first admin.");
      return refresh().then(function(){ S.groupDetailId = res.data.id; renderGroupDetail(); show("group-detail"); });
    }).catch(fail);
});
function renderGroupDetail(){
  var g = groupById(S.groupDetailId);
  if (!g){ renderGroups(); show("groups"); return; }
  var ms = groupMembers(g.id);
  var admin = isGroupAdmin(g.id);
  var isCreator = g.created_by === S.user.id;
  var ownedRecipes = S.recipes.filter(function(r){ return r.owner_group_id === g.id; });
  var sharedRecipes = S.recipes.filter(function(r){ return r.owner_group_id !== g.id && S.recipeShares.some(function(s){ return s.recipe_id === r.id && s.shared_with_group_id === g.id; }); });
  var sharedEvents = S.events.filter(function(ev){ return ev.group_id === g.id; });
  var isEventGroup = sharedEvents.length > 0;
  $("groupDetailBody").innerHTML =
    '<div class="panel"><h2 class="serif" style="margin:0;font-size:1.8rem">' + esc(g.name) + '</h2>' +
    (g.description ? '<p style="margin:6px 0 0">' + esc(g.description) + '</p>' : '') +
    (isEventGroup ? '<p style="margin:6px 0 0;color:var(--ink-soft);font-size:.92rem">This group belongs to an event — its members are the event&rsquo;s members.</p>' : '') +
    '<h3 class="serif" style="margin:22px 0 8px;font-size:1.2rem">Members</h3>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap">' + ms.map(function(m){
      var prof = m.user_id ? profileById(m.user_id) : null;
      var isAgent = !!(prof && prof.is_agent);
      var label = m.user_id ? profileName(prof) : m.invited_email + " (invited)";
      if (m.role === "admin") label += " · admin";
      return '<span class="member-chip' + (isAgent ? ' member-agent' : '') + '">' + (isAgent ? robotIcon() : '') + esc(label) + ((admin && m.user_id !== S.user.id) || (admin && !m.user_id) ? '<button type="button" data-memberdel="' + m.id + '" aria-label="Remove ' + esc(label) + '">×</button>' : '') + '</span>';
    }).join("") + '</div>' +
    (admin ? '<form class="ready-add" id="gInviteForm"><input type="email" id="gInviteEmail" placeholder="Invite by email — e.g. mom@gmail.com" aria-label="Invite to group by email" style="flex:1 1 220px"><button class="btn small" type="submit">Invite by email</button></form>' +
      '<div style="margin-top:8px"><button type="button" class="btn small" id="gMemberPick">Add people or a group…</button></div>' +
      '<p class="hint">They&rsquo;ll be in the group from their first sign-in with that email — no account needed yet.</p>' : '<p class="hint" style="margin-top:10px">Only group admins can add members.</p>') +
    '<h3 class="serif" style="margin:22px 0 8px;font-size:1.2rem">Recipes</h3>' +
    (ownedRecipes.length || sharedRecipes.length ?
      '<ul style="margin:0;padding-left:18px">' +
      ownedRecipes.map(function(r){ return '<li><a href="#" data-grecipe="' + r.id + '">' + esc(r.title) + '</a> — owned by this group</li>'; }).join("") +
      sharedRecipes.map(function(r){ return '<li><a href="#" data-grecipe="' + r.id + '">' + esc(r.title) + '</a> — shared with this group</li>'; }).join("") + '</ul>'
      : '<p style="color:var(--ink-soft);margin:0">No recipes yet. Add one and pick this group as the owner, or share an existing recipe with it.</p>') +
    '<h3 class="serif" style="margin:22px 0 8px;font-size:1.2rem">Events</h3>' +
    (sharedEvents.length ? '<ul style="margin:0;padding-left:18px">' + sharedEvents.map(function(ev){ return '<li><a href="#" data-gevent="' + ev.id + '">' + esc(ev.title) + '</a></li>'; }).join("") + '</ul>'
      : '<p style="color:var(--ink-soft);margin:0">No events shared with this group yet.</p>') +
    (isCreator ? (isEventGroup ? '<p class="hint" style="margin-top:22px">This group belongs to an event — delete the event to remove it.</p>' : '<div style="margin-top:22px;border-top:1px solid var(--line);padding-top:14px"><button type="button" class="btn small danger" id="gDelete">Delete group</button></div>') : '') +
    '</div>';
  document.querySelectorAll("[data-grecipe]").forEach(function(a){
    a.addEventListener("click", function(e){ e.preventDefault(); openDetail(a.getAttribute("data-grecipe")); });
  });
  document.querySelectorAll("[data-gevent]").forEach(function(a){
    a.addEventListener("click", function(e){ e.preventDefault(); S.eventDetailId = a.getAttribute("data-gevent"); renderEventDetail(); show("event-detail"); });
  });
  document.querySelectorAll("[data-memberdel]").forEach(function(b){
    b.addEventListener("click", function(){
      DB.groups.removeMember(b.getAttribute("data-memberdel")).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  var inv = $("gInviteForm");
  if (inv) inv.addEventListener("submit", function(e){
    e.preventDefault();
    var email = $("gInviteEmail").value.trim().toLowerCase(); if (!email) return;
    DB.groups.addMember({ group_id: g.id, invited_email: email, role: "member", added_by: S.user.id })
      .then(function(res){ if (res.error) throw res.error; toast("Invited " + email + "."); return refresh(); }).catch(fail);
  });
  var gmp = $("gMemberPick");
  if (gmp) gmp.addEventListener("click", function(){ openMemberPicker(g.id); });
  var del = $("gDelete");
  if (del) del.addEventListener("click", function(){
    openPopup("Delete this group?", '<p>“' + esc(g.name) + '” will be removed. Recipes it owns would be deleted too. This can&rsquo;t be undone.</p><div class="pop-actions"><button type="button" class="btn danger" id="popGDelYes">Yes, delete it</button><button type="button" class="btn" id="popGDelNo">Keep it</button></div>');
    $("popGDelNo").addEventListener("click", closePopup);
    $("popGDelYes").addEventListener("click", function(){
      DB.groups.remove(g.id).then(function(res){ if (res.error) throw res.error; closePopup(); toast("Group deleted."); return refresh().then(function(){ show("groups"); }); }).catch(fail);
    });
  });
}


registerRenderer("groups", renderGroups);
registerRenderer("group-detail", renderGroupDetail);

export { openMemberPicker, renderGroups, renderGroupDetail };
