import { S, COURSES } from "./state.js";
import { DB } from "./db.js";
import {
  esc, $, toast, fail, recipeById, eventById, profileById,
  profileByEmail, profileName, robotIcon, isGroupAdmin, groupMembers,
  dishCourse, dishNotes, packNotes, dishTags, eventDietIndicatorsHtml,
  fmtDate, fmtDateTime
} from "./utils.js";
import { show, openPopup, closePopup } from "./ui.js";
import { openTagPopup } from "./popups.js";
import { openDetail, toggleCart, ingredientsHtml, inCart } from "./recipes.js";
import { renderAddForm } from "./add.js";
// Cycle with groups.js (it imports renderEventDetail from here; both are
// only ever called at runtime, after all modules have loaded — safe in ESM).
import { openMemberPicker } from "./groups.js";
import { refresh, registerRenderer } from "./views.js";

/* ============ Events ============ */
function eventDishes(evId){ return S.dishes.filter(function(d){ return d.event_id === evId; }); }
function bringerLabel(d){
  if (d.brought_by_user_id){ var p = profileById(d.brought_by_user_id); if (p) return profileName(p); }
  /* Assigned by email before the person signed up — show their name
     now that they have a profile, not the email address. */
  var p = profileByEmail(d.brought_by_email) || profileByEmail(d.brought_by);
  if (p) return profileName(p);
  return d.brought_by || d.brought_by_email || "Unassigned";
}
function renderEvents(){
  $("eventList").innerHTML = S.events.length ? S.events.map(function(ev){
    var ds = eventDishes(ev.id);
    var bringers = {}; ds.forEach(function(d){ var b = bringerLabel(d); if (b !== "Unassigned") bringers[b] = 1; });
    var msgs = S.messages.filter(function(m){ return m.event_id === ev.id; }).length;
    return '<button type="button" class="summary-card" data-event="' + ev.id + '"><h3>' + esc(ev.title) + '</h3>' +
      '<p class="summary-meta">' + (ev.event_date ? esc(fmtDate(ev.event_date)) : "No date set") + (ev.location ? " · " + esc(ev.location) : "") + '</p>' +
      '<p class="summary-meta">' + ds.length + (ds.length === 1 ? " item" : " items") +
      (Object.keys(bringers).length ? " · Bringing: " + esc(Object.keys(bringers).join(", ")) : "") +
      " · " + msgs + (msgs === 1 ? " message" : " messages") + '</p></button>';
  }).join("") : '<div class="empty">No events yet. Create one to start planning a menu together.</div>';
  document.querySelectorAll("[data-event]").forEach(function(b){
    b.addEventListener("click", function(){ S.eventDetailId = b.getAttribute("data-event"); renderEventDetail(); show("event-detail"); });
  });
}
$("toggleEventForm").addEventListener("click", function(){ $("eventForm").hidden = !$("eventForm").hidden; });
$("eventForm").addEventListener("submit", function(e){
  e.preventDefault();
  var row = { owner_id: S.user.id, title: $("evTitle").value.trim(), event_date: $("evDate").value || null, location: $("evLoc").value.trim() || null, notes: $("evNotes").value.trim() || null };
  if (!row.title) return;
  /* Every event gets its own group; the event's members are the group's
     members. The group is created first so the event can point at it. */
  var gid = null;
  DB.groups.insert({ name: row.title, created_by: S.user.id }).then(function(gres){
    if (gres.error) throw gres.error;
    gid = gres.data.id;
    row.group_id = gid;
    return DB.events.insert(row);
  }).then(function(res){
    if (res.error) throw res.error;
    $("eventForm").reset(); $("eventForm").hidden = true; toast("Event created.");
    return refresh().then(function(){ S.eventDetailId = res.data.id; renderEventDetail(); show("event-detail"); });
  }).catch(function(err){
    /* If the event itself failed, don't leave its empty group behind. */
    if (gid) DB.groups.remove(gid).then(function(){}, function(){});
    fail(err);
  });
});

function dishRowHtml(ev, d){
  var r = d.recipe_id ? recipeById(d.recipe_id) : null;
  var tags = dishTags(d);
  var mult = d.multiplier && +d.multiplier !== 1 ? ' <span class="tag">' + esc(d.multiplier) + '×</span>' : "";
  return '<div class="dish-row' + (String(d.id).indexOf("pending-") === 0 ? " dish-pending" : "") + '" data-dishrow="' + d.id + '" role="button" tabindex="0" aria-label="Edit ' + esc(d.item_name) + '">' +
    '<span class="dish-name">' + esc(d.item_name) + mult + '</span>' +
    '<span class="dish-tools">' +
      '<button type="button" class="mini-btn" data-bringer="' + d.id + '">' + esc(bringerLabel(d)) + '</button>' +
      '<button type="button" class="mini-btn" data-link="' + d.id + '">🔗 ' + (r ? "Recipe" : "Recipe") + (r ? " · Change" : "") + '</button>' +
    '</span>' +
    '<span>' + eventDietIndicatorsHtml(tags, ev) + '</span>' +
    (dishNotes(d) ? '<span style="color:var(--ink-soft);font-size:.88rem">' + esc(dishNotes(d)) + '</span>' : '') +
  '</div>';
}
function renderEventDetail(){
  var ev = eventById(S.eventDetailId);
  if (!ev){ renderEvents(); show("events"); return; }
  var isOwner = ev.owner_id === S.user.id;
  var ds = eventDishes(ev.id);
  var byCourse = {};
  ds.forEach(function(d){ var c = dishCourse(d); (byCourse[c] = byCourse[c] || []).push(d); });
  var menuHtml = COURSES.filter(function(c){ return byCourse[c]; }).map(function(c){
    return '<div class="course-head">' + esc(c) + '</div>' + byCourse[c].map(function(d){ return dishRowHtml(ev, d); }).join("");
  }).join("");
  if (!ds.length) menuHtml = '<div class="empty">Nothing on the menu yet — add the first item below.</div>';
  var ms = ev.group_id ? groupMembers(ev.group_id) : [];
  var groupAdmin = ev.group_id ? isGroupAdmin(ev.group_id) : false;
  var memberList = ms.map(function(m){
    var prof = m.user_id ? profileById(m.user_id) : null;
    var isAgent = !!(prof && prof.is_agent);
    var label = m.user_id ? profileName(prof) : m.invited_email + " (invited)";
    if (m.role === "admin") label += " · admin";
    return '<span class="member-chip' + (isAgent ? ' member-agent' : '') + '">' + (isAgent ? robotIcon() : '') + esc(label) + ((groupAdmin && m.user_id !== S.user.id) || (groupAdmin && !m.user_id) ? '<button type="button" data-evmemberdel="' + m.id + '" aria-label="Remove ' + esc(label) + '">×</button>' : '') + '</span>';
  }).join(" ");
  var myItems = S.checklist.filter(function(c){ return c.event_id === ev.id && c.owner_id === S.user.id; });
  var msgs = S.messages.filter(function(m){ return m.event_id === ev.id; });
  $("eventDetailBody").innerHTML =
    '<div class="panel"><h2 class="serif" style="margin:0;font-size:1.8rem">' + esc(ev.title) + '</h2>' +
    '<p class="summary-meta">' + (ev.event_date ? esc(fmtDate(ev.event_date)) : "No date set") + (ev.location ? " · " + esc(ev.location) : "") + '</p>' +
    (ev.notes ? '<p style="margin:6px 0 0">' + esc(ev.notes) + '</p>' : '') +
    '<p style="margin:10px 0 0;font-size:.9rem;color:var(--ink-soft)">Hosted by ' + esc(profileName(profileById(ev.owner_id))) + '</p>' +
    '<h3 class="serif" style="margin:18px 0 8px;font-size:1.2rem">Members</h3>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap">' + (memberList || '<span style="color:var(--ink-soft)">Just you so far.</span>') + '</div>' +
    (isOwner ? '<form class="ready-add" id="evMemberForm"><input type="email" id="evMemberEmail" placeholder="Invite by email — e.g. mom@gmail.com" aria-label="Invite to event by email"><button class="btn small" type="submit">Invite</button></form>' +
      '<div style="margin-top:8px"><button type="button" class="btn small" id="evMemberPick">Add people or a group…</button></div>' +
      '<div style="margin-top:10px"><button type="button" class="btn small danger" id="evDelete">Delete event</button></div>' : '') +
    '<h3 class="serif" style="margin:22px 0 4px;font-size:1.25rem">Menu</h3>' + menuHtml +
    '<form class="stack" id="dishForm" style="max-width:none;margin-top:18px">' +
      '<div class="field"><label for="ndName">Add an item</label><input type="text" id="ndName" required placeholder="e.g. Charcuterie board"></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
        '<span id="ndBringerSlot"></span><span id="ndLinkSlot"></span>' +
        '<button class="btn primary small" type="submit">Add item</button></div>' +
    '</form>' +
    '<div class="ready"><h4>My readiness checklist</h4>' +
      '<p style="color:var(--ink-soft);font-size:.9rem;margin:0 0 6px">Private to you — your own notes for this event.</p>' +
      '<ul class="ready-custom">' + myItems.map(function(c){
        return '<li' + (String(c.id).indexOf("pending-") === 0 ? ' class="check-pending"' : '') + '><label><input type="checkbox" data-check="' + c.id + '"' + (c.checked ? " checked" : "") + '><span class="' + (c.checked ? "done" : "") + '">' + esc(c.item_text) + '</span></label><button type="button" class="msg-del" data-checkdel="' + c.id + '" aria-label="Remove checklist item">×</button></li>';
      }).join("") + '</ul>' +
      '<form class="ready-add" id="checkForm"><input type="text" id="checkText" placeholder="Add a checklist item…" aria-label="New checklist item"><button class="btn small" type="submit">Add</button></form>' +
    '</div>' +
    '<div class="board"><h4>Message board</h4>' +
      (msgs.length ? msgs.map(function(m){
        return '<div class="msg' + (String(m.id).indexOf("pending-") === 0 ? " msg-pending" : "") + '" data-msgid="' + m.id + '"><div class="msg-head"><strong>' + esc(m.author_name || profileName(profileById(m.author_id))) + '</strong> · ' + esc(fmtDateTime(m.created_at)) +
          ((m.author_id === S.user.id || isOwner) ? ' <button type="button" class="msg-del" data-msgdel="' + m.id + '" aria-label="Delete message">×</button>' : '') +
          '</div><p>' + esc(m.body) + '</p></div>';
      }).join("") : '<p style="color:var(--ink-soft)">No messages yet.</p>') +
      '<form class="board-form" id="msgForm"><textarea id="msgText" placeholder="Post a message for everyone who can see this event…" aria-label="Message text" required></textarea><button class="btn primary small" type="submit">Post</button></form>' +
    '</div></div>';
  wireEventDetail(ev, isOwner);
  renderNewDishPickers(ev);
}
var newDishState = { bringerName: "", bringerUserId: null, bringerEmail: null, recipeId: null };
function renderNewDishPickers(ev){
  var bSlot = $("ndBringerSlot"), lSlot = $("ndLinkSlot");
  if (!bSlot || !lSlot) return;
  bSlot.innerHTML = '<button type="button" class="mini-btn" id="ndBringerBtn">' + esc(newDishState.bringerName || "Unassigned") + '</button>';
  var r = newDishState.recipeId ? recipeById(newDishState.recipeId) : null;
  lSlot.innerHTML = '<button type="button" class="mini-btn" id="ndLinkBtn">🔗 Recipe' + (r ? " · " + esc(r.title) + " · Change" : "") + '</button>';
  $("ndBringerBtn").addEventListener("click", function(){ openBringerPopup(ev, null, function(sel){ newDishState = Object.assign(newDishState, sel); renderNewDishPickers(ev); }); });
  $("ndLinkBtn").addEventListener("click", function(){ openLinkPopup(ev, null, function(rid){ newDishState.recipeId = rid; renderNewDishPickers(ev); }); });
}
function peopleOptions(){
  /* Agents are never offered as someone who can bring a dish — they can
     read and share recipes, but they can't bake a pie. */
  var out = S.profiles.filter(function(p){ return !p.is_agent; }).map(function(p){ return { userId: p.id, name: profileName(p), email: p.email || "" }; });
  return out;
}
/* Pending invitees for an event: people invited by email to the event's
   group who haven't signed in yet, so they have no profile to list.
   Emails that already belong to a profile are skipped — that person is
   listed by name above. */
function eventInviteeEmails(ev){
  if (!ev || !ev.group_id) return [];
  var profileEmails = {};
  S.profiles.forEach(function(p){ if (p.email) profileEmails[p.email.toLowerCase()] = 1; });
  var seen = {}, out = [];
  S.members.forEach(function(m){
    if (m.group_id !== ev.group_id || !m.invited_email) return;
    var e = String(m.invited_email).trim().toLowerCase();
    if (!e || seen[e] || profileEmails[e]) return;
    seen[e] = 1; out.push(e);
  });
  return out;
}
function openBringerPopup(ev, dish, onPick){
  var opts = peopleOptions().map(function(p){
    return '<button type="button" class="pop-option" data-pick-user="' + p.userId + '">' + esc(p.name) + (p.email ? ' <span style="color:var(--ink-soft);font-size:.85rem">' + esc(p.email) + '</span>' : '') + '</button>';
  }).join("");
  var emailOpts = eventInviteeEmails(ev).map(function(email){
    return '<button type="button" class="pop-option" data-pick-email="' + esc(email) + '">' + esc(email) + ' <span class="tag">invited</span></button>';
  }).join("");
  openPopup("Who's bringing it?",
    (opts || '<p style="color:var(--ink-soft)">No one else is connected yet — type a name below.</p>') +
    emailOpts +
    '<button type="button" class="pop-option" data-pick-none="1">Unassigned</button>' +
    '<div class="pop-sep"><form class="ready-add" id="popBringerForm" style="margin-top:2px"><input type="text" name="who" placeholder="…or type a name" aria-label="Bringer name"><button class="btn small" type="submit">Use this name</button></form></div>');
  document.querySelectorAll("[data-pick-user]").forEach(function(b){
    b.addEventListener("click", function(){
      var p = profileById(b.getAttribute("data-pick-user"));
      closePopup();
      onPick({ bringerName: profileName(p), bringerUserId: p.id, bringerEmail: null });
    });
  });
  document.querySelectorAll("[data-pick-email]").forEach(function(b){
    b.addEventListener("click", function(){
      var email = b.getAttribute("data-pick-email");
      closePopup();
      onPick({ bringerName: email, bringerUserId: null, bringerEmail: email });
    });
  });
  document.querySelectorAll("[data-pick-none]").forEach(function(b){
    b.addEventListener("click", function(){ closePopup(); onPick({ bringerName: "", bringerUserId: null, bringerEmail: null }); });
  });
  $("popBringerForm").addEventListener("submit", function(e){
    e.preventDefault();
    var v = e.target.who.value.trim(); closePopup();
    onPick({ bringerName: v, bringerUserId: null, bringerEmail: null });
  });
}
function openLinkPopup(ev, dish, onPick){
  var opts = S.recipes.map(function(r){
    return '<button type="button" class="pop-option" data-pick-recipe="' + r.id + '">' + esc(r.title) + '</button>';
  }).join("");
  openPopup("Link a recipe",
    (opts || '<p style="color:var(--ink-soft)">No recipes yet.</p>') +
    '<button type="button" class="pop-option" data-pick-norecipe="1">No recipe — just an item</button>' +
    '<div class="pop-sep"><button type="button" class="pop-option" id="popAddRecipe">＋ Add a new recipe…</button></div>');
  document.querySelectorAll("[data-pick-recipe]").forEach(function(b){
    b.addEventListener("click", function(){ var id = b.getAttribute("data-pick-recipe"); closePopup(); onPick(id); });
  });
  document.querySelectorAll("[data-pick-norecipe]").forEach(function(b){
    b.addEventListener("click", function(){ closePopup(); onPick(null); });
  });
  $("popAddRecipe").addEventListener("click", function(){ closePopup(); renderAddForm(); show("add"); });
}
function wireEventDetail(ev, isOwner){
  document.querySelectorAll("[data-dishrow]").forEach(function(row){
    function go(e){
      if (e.target.closest("[data-bringer],[data-link]")) return;
      if (row.classList.contains("dish-pending")) return;
      S.eventReturnScrollY = window.scrollY || document.documentElement.scrollTop || 0;
      S.dishEditEventId = ev.id; S.dishEditDishId = row.getAttribute("data-dishrow");
      renderDishEdit(); show("dish-edit");
    }
    row.addEventListener("click", go);
    row.addEventListener("keydown", function(e){ if (e.key === "Enter") go(e); });
  });
  document.querySelectorAll("[data-bringer]").forEach(function(b){
    b.addEventListener("click", function(e){
      e.stopPropagation();
      var d = S.dishes.find(function(x){ return x.id === b.getAttribute("data-bringer"); });
      if (!d || String(d.id).indexOf("pending-") === 0) return;
      openBringerPopup(ev, d, function(sel){
        DB.events.updateDish(d.id, { brought_by: sel.bringerName || null, brought_by_user_id: sel.bringerUserId, brought_by_email: sel.bringerEmail })
          .then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
      });
    });
  });
  document.querySelectorAll("[data-link]").forEach(function(b){
    b.addEventListener("click", function(e){
      e.stopPropagation();
      var d = S.dishes.find(function(x){ return x.id === b.getAttribute("data-link"); });
      if (!d || String(d.id).indexOf("pending-") === 0) return;
      openLinkPopup(ev, d, function(rid){
        var patch = { recipe_id: rid };
        if (rid){ var r = recipeById(rid); if (r && (!d.item_name || d.item_name === "New item")) patch.item_name = r.title; }
        DB.events.updateDish(d.id, patch).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
      });
    });
  });
  $("dishForm").addEventListener("submit", function(e){
    e.preventDefault();
    var name = $("ndName").value.trim(); if (!name) return;
    var tempId = "pending-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e6);
    var row = { id: tempId, event_id: ev.id, item_name: name, recipe_id: newDishState.recipeId, brought_by: newDishState.bringerName || null, brought_by_user_id: newDishState.bringerUserId, brought_by_email: newDishState.bringerEmail, multiplier: 1, notes: packNotes("Other", ""), dietary_tags: [] };
    /* Show it right away and hand focus back to the box — the server
       insert runs in the background, so typing the next item never waits. */
    S.dishes.push(row);
    newDishState = { bringerName: "", bringerUserId: null, bringerEmail: null, recipeId: null };
    renderEventDetail();
    var box = $("ndName"); if (box) box.focus();
    var serverRow = { event_id: ev.id, item_name: name, recipe_id: row.recipe_id, brought_by: row.brought_by, brought_by_user_id: row.brought_by_user_id, brought_by_email: row.brought_by_email, multiplier: 1, notes: row.notes, dietary_tags: [] };
    DB.events.addDish(serverRow).then(function(res){
      if (res.error) throw res.error;
      var real = res.data;
      /* Swap the placeholder for the real row, in place — no full re-render,
         so the add box keeps its text and focus. */
      var i = S.dishes.findIndex(function(x){ return x.id === tempId; });
      if (i >= 0) S.dishes[i] = real;
      var rowEl = document.querySelector('[data-dishrow="' + tempId + '"]');
      if (rowEl){
        rowEl.setAttribute("data-dishrow", real.id);
        rowEl.classList.remove("dish-pending");
        rowEl.setAttribute("aria-label", "Edit " + real.item_name);
        rowEl.querySelectorAll("[data-bringer]").forEach(function(b){ b.setAttribute("data-bringer", real.id); });
        rowEl.querySelectorAll("[data-link]").forEach(function(b){ b.setAttribute("data-link", real.id); });
      }
    }).catch(function(err){
      /* The item never landed — pull the placeholder back out without
         touching the add box or anything typed since. */
      var i = S.dishes.findIndex(function(x){ return x.id === tempId; });
      if (i >= 0) S.dishes.splice(i, 1);
      var rowEl = document.querySelector('[data-dishrow="' + tempId + '"]');
      if (rowEl) rowEl.remove();
      fail(err);
    });
  });
  $("checkForm").addEventListener("submit", function(e){
    e.preventDefault();
    var v = $("checkText").value.trim(); if (!v) return;
    var tempId = "pending-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e6);
    var row = { id: tempId, event_id: ev.id, owner_id: S.user.id, item_text: v, checked: false };
    /* Same fast add as menu items: show it now, save in the background. */
    S.checklist.push(row);
    renderEventDetail();
    var box = $("checkText"); if (box) box.focus();
    DB.events.addChecklist({ event_id: ev.id, owner_id: S.user.id, item_text: v }).then(function(res){
      if (res.error) throw res.error;
      var real = res.data;
      var i = S.checklist.findIndex(function(x){ return x.id === tempId; });
      if (i >= 0) S.checklist[i] = real;
      var cb = document.querySelector('[data-check="' + tempId + '"]');
      if (cb){
        cb.setAttribute("data-check", real.id);
        var li = cb.closest("li");
        if (li){
          li.classList.remove("check-pending");
          var del = li.querySelector("[data-checkdel]");
          if (del) del.setAttribute("data-checkdel", real.id);
        }
      }
    }).catch(function(err){
      var i = S.checklist.findIndex(function(x){ return x.id === tempId; });
      if (i >= 0) S.checklist.splice(i, 1);
      var cb = document.querySelector('[data-check="' + tempId + '"]');
      if (cb && cb.closest("li")) cb.closest("li").remove();
      fail(err);
    });
  });
  document.querySelectorAll("[data-check]").forEach(function(cb){
    cb.addEventListener("change", function(){
      var id = cb.getAttribute("data-check");
      if (String(id).indexOf("pending-") === 0){ cb.checked = !cb.checked; return; }
      DB.events.updateChecklist(id, { checked: cb.checked })
        .then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  document.querySelectorAll("[data-checkdel]").forEach(function(b){
    b.addEventListener("click", function(){
      var id = b.getAttribute("data-checkdel");
      if (String(id).indexOf("pending-") === 0) return;
      DB.events.removeChecklist(id).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  $("msgForm").addEventListener("submit", function(e){
    e.preventDefault();
    var v = $("msgText").value.trim(); if (!v) return;
    var tempId = "pending-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e6);
    var row = { id: tempId, event_id: ev.id, author_id: S.user.id, author_name: profileName(S.profile), body: v, created_at: new Date().toISOString() };
    /* Same fast add as menu items: show it now, save in the background. */
    S.messages.push(row);
    renderEventDetail();
    var box = $("msgText"); if (box) box.focus();
    DB.events.addMessage({ event_id: ev.id, author_id: S.user.id, author_name: profileName(S.profile), body: v }).then(function(res){
      if (res.error) throw res.error;
      var real = res.data;
      var i = S.messages.findIndex(function(x){ return x.id === tempId; });
      if (i >= 0) S.messages[i] = real;
      var div = document.querySelector('[data-msgid="' + tempId + '"]');
      if (div){
        div.setAttribute("data-msgid", real.id);
        div.classList.remove("msg-pending");
        var del = div.querySelector("[data-msgdel]");
        if (del) del.setAttribute("data-msgdel", real.id);
      }
    }).catch(function(err){
      var i = S.messages.findIndex(function(x){ return x.id === tempId; });
      if (i >= 0) S.messages.splice(i, 1);
      var div = document.querySelector('[data-msgid="' + tempId + '"]');
      if (div) div.remove();
      fail(err);
    });
  });
  /* Enter posts the message, Shift+Enter is a newline. */
  $("msgText").addEventListener("keydown", function(e){
    if (e.key === "Enter" && !e.shiftKey){
      e.preventDefault();
      var f = $("msgForm");
      if (f.requestSubmit) f.requestSubmit();
      else f.dispatchEvent(new Event("submit", { cancelable: true }));
    }
  });
  document.querySelectorAll("[data-msgdel]").forEach(function(b){
    b.addEventListener("click", function(){
      var id = b.getAttribute("data-msgdel");
      if (String(id).indexOf("pending-") === 0) return;
      DB.events.removeMessage(id).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  var mf = $("evMemberForm");
  if (mf) mf.addEventListener("submit", function(e){
    e.preventDefault();
    var email = $("evMemberEmail").value.trim().toLowerCase(); if (!email || !ev.group_id) return;
    DB.groups.addMember({ group_id: ev.group_id, invited_email: email, role: "member", added_by: S.user.id })
      .then(function(res){ if (res.error) throw res.error; toast("Invited " + email + "."); return refresh(); }).catch(fail);
  });
  var mp = $("evMemberPick");
  if (mp) mp.addEventListener("click", function(){ if (ev.group_id) openMemberPicker(ev.group_id); });
  document.querySelectorAll("[data-evmemberdel]").forEach(function(b){
    b.addEventListener("click", function(){
      DB.groups.removeMember(b.getAttribute("data-evmemberdel")).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  var del = $("evDelete");
  if (del) del.addEventListener("click", function(){
    var gid = ev.group_id;
    var groupOwnsRecipes = gid ? S.recipes.some(function(r){ return r.owner_group_id === gid; }) : false;
    openPopup("Delete this event?", '<p>“' + esc(ev.title) + '” and its menu, messages, and checklists will be removed' + (gid && !groupOwnsRecipes ? ', along with its member group' : '') + '. This can&rsquo;t be undone.</p><div class="pop-actions"><button type="button" class="btn danger" id="popEvDelYes">Yes, delete it</button><button type="button" class="btn" id="popEvDelNo">Keep it</button></div>');
    $("popEvDelNo").addEventListener("click", closePopup);
    $("popEvDelYes").addEventListener("click", function(){
      DB.events.remove(ev.id).then(function(res){
        if (res.error) throw res.error;
        /* The group exists only for this event — take it with the event,
           unless it owns recipes, in which case it stays a real group. */
        if (gid && !groupOwnsRecipes) return DB.groups.remove(gid).then(function(){}, function(){});
      }).then(function(){ closePopup(); toast("Event deleted."); return refresh().then(function(){ show("events"); }); }).catch(fail);
    });
  });
}

/* ============ Dish edit page ============ */
/* Return to the event page from the dish edit page, landing back at the
   scroll position the user was at when they opened the item. show() always
   scrolls to the top, so the restore runs after it, once layout has settled. */
function backToEvent(evId){
  S.eventDetailId = evId;
  renderEventDetail();
  show("event-detail");
  var y = S.eventReturnScrollY || 0;
  S.eventReturnScrollY = 0;
  requestAnimationFrame(function(){ requestAnimationFrame(function(){ window.scrollTo(0, y); }); });
}
function renderDishEdit(){
  var ev = eventById(S.dishEditEventId);
  var d = S.dishes.find(function(x){ return x.id === S.dishEditDishId; });
  if (!ev || !d){ if (ev){ S.eventDetailId = ev.id; renderEventDetail(); show("event-detail"); } return; }
  var r = d.recipe_id ? recipeById(d.recipe_id) : null;
  var mult = +(d.multiplier || 1);
  var courseOptions = COURSES.map(function(c){ return '<option value="' + c + '"' + (dishCourse(d) === c ? " selected" : "") + '>' + c + '</option>'; }).join("");
  var multOptions = [1, 2, 3].map(function(n){ return '<option value="' + n + '"' + (mult === n ? " selected" : "") + '>' + n + '×</option>'; }).join("");
  $("dishEditBody").innerHTML =
    (r ? '<div class="panel" style="margin-bottom:18px"><h3 style="margin-top:0">' + esc(r.title) + '</h3>' +
      '<p style="color:var(--ink-soft);margin:0 0 10px">The linked recipe, scaled to ' + mult + '× for this event.</p>' +
      '<div class="two-col" style="margin-top:0"><div><h4 class="serif" style="margin:0 0 8px">Ingredients</h4>' + ingredientsHtml(r, mult) + '</div>' +
      '<div><h4 class="serif" style="margin:0 0 8px">Steps</h4><ol class="steps">' + (r.steps || []).map(function(s){ return '<li>' + esc(s) + '</li>'; }).join("") + '</ol></div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px"><button type="button" class="btn small" id="dishEditOpenRecipe">Open full recipe</button>' +
      '<button type="button" class="btn small" id="dishEditCartBtn">' + (inCart(r.id) ? "✓ In shopping list" : "+ Shopping list") + '</button></div></div>' : '') +
    '<div class="panel"><form class="stack" id="dishEditForm" style="max-width:none">' +
      '<div class="field"><label for="deName">Item name</label><input type="text" id="deName" value="' + esc(d.item_name) + '" required></div>' +
      '<div class="form-grid">' +
        '<div class="field"><label for="deCourse">Course</label><select id="deCourse">' + courseOptions + '</select></div>' +
        '<div class="field"><label for="deMult">Quantity</label><select id="deMult">' + multOptions + '</select><div class="hint">How many times the recipe is being made for this event.</div></div>' +
      '</div>' +
      '<div class="field"><label for="deNotes">Notes</label><input type="text" id="deNotes" value="' + esc(dishNotes(d)) + '" placeholder="e.g. No garlic, TBD"></div>' +
      '<div class="field"><label>Who&rsquo;s bringing it &amp; recipe</label><div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="mini-btn" id="dishEditBringer">' + esc(bringerLabel(d)) + '</button>' +
        '<button type="button" class="mini-btn" id="dishEditLink">🔗 Recipe' + (r ? " · Change" : "") + '</button></div></div>' +
      '<div class="field"><label>Dietary tags</label><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
        ((d.dietary_tags || []).map(function(t){ return '<span class="diet-tag">' + esc(t) + '</span>'; }).join("") || '<span style="color:var(--ink-soft)">None — the linked recipe&rsquo;s tags are used.</span>') +
        '<button type="button" class="mini-btn" id="dishEditTagsBtn">Edit tags</button></div><div class="hint">Matched against everyone&rsquo;s prefer and avoid lists.</div></div>' +
      '<div>' + eventDietIndicatorsHtml(dishTags(d), ev) + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="submit" class="btn primary">Save</button><button type="button" class="btn" id="dishEditCancel">Cancel</button><button type="button" class="btn danger" id="dishEditRemove">Remove</button></div>' +
    '</form>' +
    '<div id="dishDeleteArea" style="margin-top:14px"></div></div>';
  if (r){
    $("dishEditOpenRecipe").addEventListener("click", function(){ openDetail(r.id); });
    $("dishEditCartBtn").addEventListener("click", function(){ toggleCart(r.id, mult); });
  }
  $("dishEditBringer").addEventListener("click", function(){
    openBringerPopup(ev, d, function(sel){
      DB.events.updateDish(d.id, { brought_by: sel.bringerName || null, brought_by_user_id: sel.bringerUserId, brought_by_email: sel.bringerEmail })
        .then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  $("dishEditLink").addEventListener("click", function(){
    openLinkPopup(ev, d, function(rid){
      DB.events.updateDish(d.id, { recipe_id: rid }).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  $("dishEditTagsBtn").addEventListener("click", function(){
    openTagPopup("Dietary tags — " + d.item_name, (d.dietary_tags || []).slice(), function(tags){
      DB.events.updateDish(d.id, { dietary_tags: tags }).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  $("dishEditForm").addEventListener("submit", function(e){
    e.preventDefault();
    var patch = {
      item_name: $("deName").value.trim(),
      multiplier: +$("deMult").value,
      notes: packNotes($("deCourse").value, $("deNotes").value.trim())
    };
    if (!patch.item_name) return;
    DB.events.updateDish(d.id, patch).then(function(res){ if (res.error) throw res.error; toast("Saved."); return refresh(); }).then(function(){ backToEvent(ev.id); }).catch(fail);
  });
  $("dishEditCancel").addEventListener("click", function(){ backToEvent(ev.id); });
  $("dishEditRemove").addEventListener("click", function(){
    var area = $("dishDeleteArea");
    area.innerHTML = '<span style="font-weight:700">Remove “' + esc(d.item_name) + '”?</span> <button type="button" class="btn small danger" id="dishDeleteConfirm" style="margin-left:8px">Yes, remove it</button> <button type="button" class="btn small ghost" id="dishDeleteCancel">Keep it</button>';
    $("dishDeleteCancel").addEventListener("click", function(){ area.innerHTML = ""; });
    $("dishDeleteConfirm").addEventListener("click", function(){
      DB.events.removeDish(d.id).then(function(res){
        if (res.error) throw res.error;
        toast("Item removed.");
        return refresh().then(function(){ backToEvent(ev.id); });
      }).catch(fail);
    });
  });
}

registerRenderer("events", renderEvents);
registerRenderer("event-detail", renderEventDetail);
registerRenderer("dish-edit", renderDishEdit);

export { renderEvents, renderEventDetail, renderDishEdit, backToEvent };
