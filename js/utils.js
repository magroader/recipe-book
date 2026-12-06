import { S, COURSES } from "./state.js";

function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
function $(id){ return document.getElementById(id); }

function toast(msg){ var t = $("toast"); t.textContent = msg; t.classList.add("show"); setTimeout(function(){ t.classList.remove("show"); }, 2600); }
function fail(err){ console.error(err); toast("Something went wrong: " + (err && err.message ? err.message : err)); }
function recipeById(id){ return S.recipes.find(function(r){ return r.id === id; }) || null; }
function eventById(id){ return S.events.find(function(e){ return e.id === id; }) || null; }
function groupById(id){ return S.groups.find(function(g){ return g.id === id; }) || null; }
function profileById(id){ return S.profiles.find(function(p){ return p.id === id; }) || null; }
function profileByEmail(email){
  if (!email) return null;
  var e = String(email).trim().toLowerCase();
  return S.profiles.find(function(p){ return p.email && String(p.email).toLowerCase() === e; }) || null;
}
/* Little robot mark for agent accounts. */
function robotIcon(){ return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none"><rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/><path d="M9 17h6"/></svg>'; }
function profileName(p){ return p ? (p.display_name || p.email || "Someone") : "Someone"; }
function myGroups(){ return S.groups.filter(function(g){ return S.members.some(function(m){ return m.group_id === g.id && m.user_id === S.user.id; }); }); }
function isGroupAdmin(gid){ return S.members.some(function(m){ return m.group_id === gid && m.user_id === S.user.id && m.role === "admin"; }); }
function canEditRecipe(r){ return r && (r.owner_user_id === S.user.id || (r.owner_group_id && S.members.some(function(m){ return m.group_id === r.owner_group_id && m.user_id === S.user.id; }))); }
function ownerLabel(r){
  if (r.owner_group_id){ var g = groupById(r.owner_group_id); return g ? g.name + " (group)" : "A group"; }
  var p = profileById(r.owner_user_id); return p ? profileName(p) : "Someone";
}
function fmtDate(d){ if (!d) return ""; var dt = new Date(d + "T12:00:00"); return dt.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }); }
function fmtDateTime(iso){ var dt = new Date(iso); return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + ", " + dt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); }

/* Course is kept at the front of a dish's notes as [course:X] — the
   event_dishes table has no course column. */
function dishCourse(d){
  var m = String(d.notes || "").match(/^\[course:([^\]]+)\]\s?/);
  return m && COURSES.indexOf(m[1]) !== -1 ? m[1] : "Other";
}
function dishNotes(d){ return String(d.notes || "").replace(/^\[course:[^\]]+\]\s?/, ""); }
function packNotes(course, notes){ return "[course:" + (COURSES.indexOf(course) !== -1 ? course : "Other") + "] " + (notes || ""); }

/* ============ Dietary restrictions ============ */
function dietKey(x){ return String(x || "").trim().toLowerCase(); }
function normalizeTag(t){ return String(t || "").trim().toLowerCase(); }
function dishTags(d){
  var out = [], seen = {};
  function add(t){ var n = normalizeTag(t); if (n && !seen[n]){ seen[n] = 1; out.push(n); } }
  (d.dietary_tags || []).forEach(add);
  if (!(d.dietary_tags && d.dietary_tags.length) && d.recipe_id){ var r = recipeById(d.recipe_id); if (r) (r.dietary_tags || []).forEach(add); }
  return out;
}
function denyConflicts(tags, person){
  if (!person) return [];
  var out = [];
  (person.dietary_deny_list || []).forEach(function(term){
    var t = dietKey(term); if (!t) return;
    var hit = tags.some(function(tag){
      return tag.indexOf(t) !== -1 && tag.indexOf("no " + t) !== 0 && tag.indexOf(t + "-free") === -1;
    });
    if (hit) out.push(term);
  });
  return out;
}
function allowMatches(tags, person){
  if (!person) return [];
  var out = [];
  (person.dietary_allow_list || []).forEach(function(term){
    var t = dietKey(term); if (!t) return;
    if (tags.some(function(tag){ return tag.indexOf(t) !== -1; })) out.push(term);
  });
  return out;
}
function dietIndicatorsHtml(tags, person){
  var html = "", conflicts = denyConflicts(tags, person), matches = allowMatches(tags, person);
  conflicts.forEach(function(c){ html += '<span class="diet-warn"><span class="diet-icon">!</span>Contains ' + esc(c) + ' — on your avoid list</span>'; });
  matches.forEach(function(m){ html += '<span class="diet-ok"><span class="diet-icon">✓</span>' + esc(m) + ' — on your prefer list</span>'; });
  return html;
}
/* Everyone in an event: the owner and the members of the event's group
   (plus you). Pending email invitees have no profile or lists yet, so
   they can't appear here. */
function eventPeople(ev){
  var ids = {}, out = [];
  function add(uid){
    if (!uid || ids[uid]) return;
    ids[uid] = 1;
    var p = profileById(uid);
    if (p) out.push(p);
  }
  add(ev.owner_id);
  if (ev.group_id) S.members.filter(function(m){ return m.group_id === ev.group_id; }).forEach(function(m){ add(m.user_id); });
  add(S.user.id);
  return out;
}
/* Event menus: a conflict is flagged for ANYONE in the event, not
   just you — the tag reads simply "Contains garlic", and the tooltip
   names whose avoid list it's on. Prefer matches stay personal. */
function eventDietIndicatorsHtml(tags, ev){
  var byKey = {}, order = [];
  eventPeople(ev).forEach(function(p){
    denyConflicts(tags, p).forEach(function(term){
      var key = normalizeTag(term);
      if (!byKey[key]){ byKey[key] = { term: term, names: [] }; order.push(key); }
      var nm = profileName(p);
      if (byKey[key].names.indexOf(nm) === -1) byKey[key].names.push(nm);
    });
  });
  var html = "";
  order.forEach(function(key){
    var c = byKey[key];
    html += '<span class="diet-warn" title="' + esc("Avoided by: " + c.names.join(", ")) + '"><span class="diet-icon">!</span>Contains ' + esc(c.term) + '</span>';
  });
  allowMatches(tags, S.profile).forEach(function(m){ html += '<span class="diet-ok"><span class="diet-icon">✓</span>' + esc(m) + ' — on your prefer list</span>'; });
  return html;
}

/* ============ Quantity scaling ============ */
var FRACS = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1/3, "⅔": 2/3, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875 };
function parseQty(q){
  var s = String(q || "").trim(); if (!s) return null;
  var m = s.match(/^([\d¼½¾⅓⅔⅛⅜⅝⅞.\/\s-]+)/); if (!m) return null;
  var head = m[1].trim(), rest = s.slice(m[1].length).trim();
  var total = 0, ok = false;
  head.split(/\s+/).forEach(function(part){
    if (!part) return;
    if (FRACS[part] !== undefined){ total += FRACS[part]; ok = true; return; }
    var fr = part.match(/^(\d+)\/(\d+)$/); if (fr){ total += (+fr[1]) / (+fr[2]); ok = true; return; }
    var mix = part.match(/^(\d+)([¼½¾⅓⅔⅛⅜⅝⅞])$/); if (mix){ total += (+mix[1]) + FRACS[mix[2]]; ok = true; return; }
    if (/^\d*\.?\d+$/.test(part)){ total += parseFloat(part); ok = true; }
  });
  return ok ? { value: total, rest: rest } : null;
}
function fmtNum(v){
  if (Math.abs(v - Math.round(v)) < 0.02) return String(Math.round(v));
  var whole = Math.floor(v), frac = v - whole;
  var glyphs = [[0.25,"¼"],[0.5,"½"],[0.75,"¾"],[1/3,"⅓"],[2/3,"⅔"],[0.125,"⅛"],[0.375,"⅜"],[0.625,"⅝"],[0.875,"⅞"]];
  for (var i = 0; i < glyphs.length; i++){ if (Math.abs(frac - glyphs[i][0]) < 0.04) return (whole ? whole + "" : "") + glyphs[i][1]; }
  return String(Math.round(v * 100) / 100);
}
function scaleQty(q, mult){
  if (!mult || mult === 1) return q;
  var p = parseQty(q); if (!p) return q;
  var rest = p.rest;
  // Also scale a weight/amount inside parentheses, e.g. "½ cup (3½ oz)"
  // doubles to "1 cup (7 oz)". Non-numeric parentheticals are untouched.
  rest = rest.replace(/\(([^)]*)\)/g, function(match, inner){
    var ip = parseQty(inner);
    if (!ip) return match;
    return "(" + fmtNum(ip.value * mult) + (ip.rest ? " " + ip.rest : "") + ")";
  });
  return fmtNum(p.value * mult) + (rest ? " " + rest : "");
}

function groupMembers(gid){ return S.members.filter(function(m){ return m.group_id === gid; }); }

export {
  esc, $, toast, fail,
  recipeById, eventById, groupById, profileById, profileByEmail,
  robotIcon, profileName, myGroups, isGroupAdmin, canEditRecipe, ownerLabel,
  groupMembers,
  fmtDate, fmtDateTime,
  dishCourse, dishNotes, packNotes,
  dietKey, normalizeTag, dishTags,
  dietIndicatorsHtml, eventDietIndicatorsHtml,
  scaleQty
};
