import { S } from "./state.js";
import { DB } from "./db.js";
import {
  esc, $, toast, fail, recipeById, profileById, profileName, groupById,
  myGroups, canEditRecipe, ownerLabel, normalizeTag, dietIndicatorsHtml, scaleQty
} from "./utils.js";
import { show, openPopup, closePopup } from "./ui.js";
import { openTagPopup } from "./popups.js";
// Cycle with add.js (it imports openDetail from here; both are only ever
// called at runtime, after all modules have loaded — safe in ESM).
import { openEditForm } from "./add.js";
import { refresh, registerRenderer } from "./views.js";
import { updateCartCount } from "./data.js";

/* ============ Recipes list ============ */
function allTags(){
  var seen = {}, out = [];
  S.recipes.forEach(function(r){ (r.tags || []).forEach(function(t){ var k = t.toLowerCase(); if (!seen[k]){ seen[k] = 1; out.push(t); } }); });
  return out.sort(function(a, b){ return a.localeCompare(b); });
}
function renderTags(){
  var tags = ["All"].concat(allTags());
  $("tagRow").innerHTML = tags.map(function(t){
    return '<button type="button" class="chip" data-tag="' + esc(t) + '" aria-pressed="' + (S.tag === t) + '">' + esc(t) + '</button>';
  }).join("");
  document.querySelectorAll("#tagRow .chip").forEach(function(c){
    c.addEventListener("click", function(){ S.tag = c.getAttribute("data-tag"); renderRecipes(); });
  });
}
function renderOwnerFilter(){
  var opts = [["all", "All"], ["mine", "Mine"], ["group", "Groups"], ["shared", "Shared with me"]];
  $("ownerRow").innerHTML = opts.map(function(o){
    return '<button type="button" class="chip" data-owner="' + o[0] + '" aria-pressed="' + (S.ownerFilter === o[0]) + '">' + o[1] + '</button>';
  }).join("");
  document.querySelectorAll("#ownerRow .chip").forEach(function(c){
    c.addEventListener("click", function(){ S.ownerFilter = c.getAttribute("data-owner"); renderRecipes(); });
  });
}
function ownerMatches(r){
  if (S.ownerFilter === "mine") return r.owner_user_id === S.user.id;
  if (S.ownerFilter === "group"){
    var mine = myGroups().map(function(g){ return g.id; });
    if (r.owner_group_id && mine.indexOf(r.owner_group_id) !== -1) return true;
    return S.recipeShares.some(function(s){ return s.recipe_id === r.id && s.shared_with_group_id && mine.indexOf(s.shared_with_group_id) !== -1; });
  }
  if (S.ownerFilter === "shared"){
    return S.recipeShares.some(function(s){ return s.recipe_id === r.id && (s.shared_with_user_id === S.user.id || (s.shared_with_email && S.user.email && s.shared_with_email.toLowerCase() === S.user.email.toLowerCase())); });
  }
  return true;
}
function recipeMatches(r){
  if (!ownerMatches(r)) return false;
  if (S.tag !== "All" && !(r.tags || []).some(function(t){ return t.toLowerCase() === S.tag.toLowerCase(); })) return false;
  if (!S.query) return true;
  var q = S.query.toLowerCase();
  var hay = (r.title + " " + (r.description || "") + " " + (r.tags || []).join(" ") + " " + (r.ingredients || []).map(function(i){ return i.name; }).join(" ")).toLowerCase();
  return hay.indexOf(q) !== -1;
}
function inCart(id){ return S.shopping.some(function(i){ return i.recipe_id === id; }); }
function renderRecipes(){
  renderOwnerFilter();
  renderTags();
  var list = S.recipes.filter(recipeMatches);
  $("recipeGrid").innerHTML = list.map(function(r){
    var photo = S.photoUrls[r.id]
      ? '<img src="' + esc(S.photoUrls[r.id]) + '" alt="Photo of ' + esc(r.title) + '">'
      : '';
    var meta = [];
    if (r.servings) meta.push("Serves " + r.servings);
    if (r.prep_minutes) meta.push("Prep " + r.prep_minutes + " min");
    if (r.cook_minutes) meta.push("Cook " + r.cook_minutes + " min");
    return '<article class="card" data-card="' + r.id + '" tabindex="0" role="button" aria-label="View recipe: ' + esc(r.title) + '">' + photo + '<div class="card-body">' +
      '<h3>' + esc(r.title) + '</h3>' +
      (r.description ? '<p>' + esc(r.description) + '</p>' : '') +
      '<div class="tags">' + (r.tags || []).map(function(t){ return '<span class="tag">' + esc(t) + '</span>'; }).join("") + '</div>' +
      (meta.length ? '<div class="meta-line">' + esc(meta.join(" · ")) + '</div>' : '') +
      '<div class="meta-line">From ' + esc(ownerLabel(r)) + '</div>' +
      '<div class="card-actions">' +
        '<button type="button" class="btn small" data-cart="' + r.id + '">' + (inCart(r.id) ? "✓ In list" : "+ Shopping list") + '</button>' +
      '</div></div></article>';
  }).join("");
  $("noResults").hidden = list.length > 0 || S.recipes.length === 0;
  $("emptyBook").hidden = S.recipes.length > 0;
  document.querySelectorAll("[data-card]").forEach(function(card){
    card.addEventListener("click", function(e){
      if (e.target.closest && e.target.closest("[data-cart]")) return;
      openDetail(card.getAttribute("data-card"));
    });
    card.addEventListener("keydown", function(e){
      if (e.key === "Enter" || e.key === " "){ e.preventDefault(); openDetail(card.getAttribute("data-card")); }
    });
  });
  document.querySelectorAll("[data-cart]").forEach(function(b){ b.addEventListener("click", function(e){ e.stopPropagation(); toggleCart(b.getAttribute("data-cart")); }); });
  updateCartCount();
}
$("searchInput").addEventListener("input", function(e){ S.query = e.target.value.trim(); renderRecipes(); });

/* ============ Recipe detail ============ */
function openDetail(id){ S.detailId = id; S.scale = 1; renderDetail(); show("detail"); }
function ingredientsHtml(r, mult){
  var html = "", lastGroup = null;
  (r.ingredients || []).forEach(function(ing){
    var g = ing.group || "";
    if (g && g !== lastGroup){ html += '<div class="ing-group">' + esc(g) + '</div>'; lastGroup = g; }
    html += '<li><span class="q">' + esc(scaleQty(ing.qty || ing.quantity || "", mult)) + '</span><span>' + esc(ing.name || "") + (ing.unit ? " " + esc(ing.unit) : "") + '</span></li>';
  });
  return '<ul class="ings">' + html + '</ul>';
}
function renderDetail(){
  var r = recipeById(S.detailId);
  if (!r){ renderRecipes(); show("recipes"); return; }
  var editable = canEditRecipe(r);
  var tags = (r.dietary_tags || []).map(normalizeTag);
  var banners = dietIndicatorsHtml(tags, S.profile);
  var facts = "";
  if (r.servings) facts += '<div class="fact"><b>Serves</b>' + esc(r.servings) + '</div>';
  if (r.prep_minutes) facts += '<div class="fact"><b>Prep</b>' + esc(r.prep_minutes) + ' min</div>';
  if (r.cook_minutes) facts += '<div class="fact"><b>Cook</b>' + esc(r.cook_minutes) + ' min</div>';
  var photoHtml = S.photoUrls[r.id]
    ? '<figure><img src="' + esc(S.photoUrls[r.id]) + '" alt="Photo of ' + esc(r.title) + '"></figure>'
    : '';
  var shares = S.recipeShares.filter(function(s){ return s.recipe_id === r.id; });
  var shareList = shares.map(function(s){
    var label = s.shared_with_email ? s.shared_with_email : (s.shared_with_group_id ? (groupById(s.shared_with_group_id) || {}).name || "A group" : profileName(profileById(s.shared_with_user_id)));
    return '<span class="member-chip">' + esc(label) + (editable ? '<button type="button" data-unshare="' + s.id + '" aria-label="Stop sharing with ' + esc(label) + '">×</button>' : '') + '</span>';
  }).join(" ");
  var myGroupOpts = myGroups().map(function(g){ return '<option value="' + g.id + '">' + esc(g.name) + ' (group)</option>'; }).join("");
  $("detailBody").innerHTML =
    '<div class="detail-hero"><div>' + photoHtml +
      (editable ? '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><label class="mini-btn" style="cursor:pointer">' + (S.photoUrls[r.id] ? '📷 Change photo' : '📷 Add photo') + '<input type="file" id="detailPhoto" accept="image/*" hidden></label>' +
      '<button type="button" class="btn small" id="detailEdit">Edit recipe</button>' +
      '<button type="button" class="btn small danger" id="detailDelete">Delete recipe</button></div>' : '') +
    '</div><div>' +
      '<h2>' + esc(r.title) + '</h2>' +
      (r.description ? '<p style="color:var(--ink-soft);margin:0">' + esc(r.description) + '</p>' : '') +
      '<div class="tags" style="margin-top:10px">' + (r.tags || []).map(function(t){ return '<span class="tag">' + esc(t) + '</span>'; }).join("") + (editable ? ' <button type="button" class="mini-btn" id="editRecipeTags">Edit tags</button>' : '') + '</div>' +
      '<div class="fact-row">' + facts + '<div class="fact"><b>From</b>' + esc(ownerLabel(r)) + '</div></div>' +
      banners +
      (r.source_url ? '<div class="panel" style="margin-top:18px"><h3>Where this recipe came from</h3><p style="margin:0"><a href="' + esc(r.source_url) + '" target="_blank" rel="noopener">' + esc(r.source_url) + '</a></p>' + (r.created_by ? '<p style="margin:6px 0 0;color:var(--ink-soft);font-size:.9rem">Added by ' + esc(r.created_by) + '</p>' : '') + '</div>' : '') +
      '<div class="panel share-panel"><h3>Sharing</h3><p class="owner-line" style="font-size:.9rem;color:var(--ink-soft)">Owned by ' + esc(ownerLabel(r)) + '. ' + (shares.length ? 'Shared with: ' : 'Not shared with anyone yet.') + '</p>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap">' + shareList + '</div>' +
        (editable ? '<form class="ready-add" id="shareForm"><input type="email" id="shareEmail" placeholder="Share by email — e.g. mom@gmail.com" aria-label="Share by email"><button class="btn small" type="submit">Share</button></form>' +
        '<form class="ready-add" id="transferForm"><select class="share-vis" id="transferSel" aria-label="Transfer ownership to"><option value="">Transfer ownership to…</option><option value="me">Me</option>' + myGroupOpts + '</select><button class="btn small" type="submit">Transfer</button></form>' : '') +
      '</div>' +
      '<div class="panel" style="margin-top:18px"><h3>Dietary tags</h3><div>' +
        ((r.dietary_tags || []).map(function(t){ return '<span class="diet-tag">' + esc(t) + '</span>'; }).join("") || '<span style="color:var(--ink-soft)">None yet.</span>') +
        (editable ? ' <button type="button" class="mini-btn" id="recipeTagsEdit">Edit tags</button>' : '') + '</div></div>' +
    '</div></div>' +
    '<div class="two-col"><div class="panel"><h3>Ingredients</h3>' +
      '<div class="scale-row" style="margin-top:0"><span class="lbl">Make:</span>' +
        [1, 2, 3].map(function(n){ return '<button type="button" class="scale-btn" data-scale="' + n + '" aria-pressed="' + (S.scale === n) + '">' + n + '×</button>'; }).join("") + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"><button type="button" class="btn primary" id="detailCartBtn">' + (inCart(r.id) ? "✓ In shopping list — tap to remove" : "Add to shopping list") + '</button></div>' +
      '<div id="detailIngs">' + ingredientsHtml(r, S.scale) + '</div></div>' +
    '<div class="panel"><h3>Steps</h3><ol class="steps">' + (r.steps || []).map(function(s){ return '<li>' + esc(s) + '</li>'; }).join("") + '</ol></div></div>';
  document.querySelectorAll("[data-scale]").forEach(function(b){
    b.addEventListener("click", function(){ S.scale = +b.getAttribute("data-scale"); renderDetail(); });
  });
  $("detailCartBtn").addEventListener("click", function(){ toggleCart(r.id, S.scale); });
  var tagBtn = $("recipeTagsEdit");
  if (tagBtn) tagBtn.addEventListener("click", function(){
    openTagPopup("Dietary tags — " + r.title, (r.dietary_tags || []).slice(), function(tags){
      DB.recipes.update(r.id, { dietary_tags: tags }).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  var editTagsBtn = $("editRecipeTags");
  if (editTagsBtn) editTagsBtn.addEventListener("click", function(){
    var presets = [];
    S.recipes.forEach(function(x){ (x.tags || []).forEach(function(t){ t = normalizeTag(t); if (t && presets.indexOf(t) === -1) presets.push(t); }); });
    openTagPopup("Tags — " + r.title, (r.tags || []).slice(), function(tags){
      DB.recipes.update(r.id, { tags: tags }).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    }, presets);
  });
  var editBtn = $("detailEdit");
  if (editBtn) editBtn.addEventListener("click", function(){ openEditForm(r); });
  var del = $("detailDelete");
  if (del) del.addEventListener("click", function(){
    openPopup("Delete this recipe?", '<p>“' + esc(r.title) + '” will be removed for everyone it is shared with. This can&rsquo;t be undone.</p><div class="pop-actions"><button type="button" class="btn danger" id="popDelYes">Yes, delete it</button><button type="button" class="btn" id="popDelNo">Keep it</button></div>');
    $("popDelNo").addEventListener("click", closePopup);
    $("popDelYes").addEventListener("click", function(){
      DB.recipes.remove(r.id).then(function(res){ if (res.error) throw res.error; closePopup(); toast("Recipe deleted."); return refresh().then(function(){ show("recipes"); }); }).catch(fail);
    });
  });
  var photoInput = $("detailPhoto");
  if (photoInput) photoInput.addEventListener("change", function(){
    var f = photoInput.files[0]; if (!f) return;
    var path = r.id + "/" + Date.now() + "-" + f.name.replace(/[^\w.\-]+/g, "_");
    DB.photos.upload(path, f).then(function(res){
      if (res.error) throw res.error;
      return DB.recipes.update(r.id, { photo_path: path });
    }).then(function(res){ if (res && res.error) throw res.error; toast("Photo saved."); return refresh(); }).catch(fail);
  });
  var sf = $("shareForm");
  if (sf) sf.addEventListener("submit", function(e){
    e.preventDefault();
    var email = $("shareEmail").value.trim().toLowerCase(); if (!email) return;
    DB.recipes.addShare({ recipe_id: r.id, shared_with_email: email, granted_by: S.user.id })
      .then(function(res){ if (res.error) throw res.error; toast("Shared with " + email + "."); return refresh(); }).catch(fail);
  });
  document.querySelectorAll("[data-unshare]").forEach(function(b){
    b.addEventListener("click", function(){
      DB.recipes.removeShare(b.getAttribute("data-unshare")).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
    });
  });
  var tf = $("transferForm");
  if (tf) tf.addEventListener("submit", function(e){
    e.preventDefault();
    var v = $("transferSel").value; if (!v) return;
    var patch = v === "me" ? { owner_user_id: S.user.id, owner_group_id: null } : { owner_user_id: null, owner_group_id: v };
    DB.recipes.update(r.id, patch).then(function(res){ if (res.error) throw res.error; toast("Ownership transferred."); return refresh(); }).catch(fail);
  });
}

/* ============ Shopping list (cart) ============ */
function toggleCart(recipeId, mult){
  mult = mult || 1;
  var r = recipeById(recipeId); if (!r) return;
  if (inCart(recipeId)){
    DB.shopping.removeByRecipe(recipeId, S.user.id).then(function(res){ if (res.error) throw res.error; toast("Removed from your shopping list."); return refresh(); }).catch(fail);
    return;
  }
  var rows = (r.ingredients || []).map(function(ing){
    return { owner_id: S.user.id, recipe_id: r.id, item_name: ing.name || "", quantity: scaleQty(ing.qty || ing.quantity || "", mult), unit: ing.unit || null, added_by: S.profile ? profileName(S.profile) : "" };
  });
  if (!rows.length){ toast("That recipe has no ingredients to add."); return; }
  DB.shopping.addMany(rows).then(function(res){ if (res.error) throw res.error; toast("Added — ingredients are on your shopping list."); return refresh(); }).catch(fail);
}
function renderCart(){
  var byRecipe = {};
  S.shopping.forEach(function(i){ if (i.recipe_id){ (byRecipe[i.recipe_id] = byRecipe[i.recipe_id] || []).push(i); } });
  var ids = Object.keys(byRecipe);
  $("cartItems").innerHTML = ids.length ? ids.map(function(id){
    var r = recipeById(id);
    return '<div class="cart-item"><span class="nm">' + esc(r ? r.title : "A recipe") + '</span><span style="color:var(--ink-soft);font-size:.9rem">' + byRecipe[id].length + ' ingredients</span>' +
      '<span style="display:flex;gap:8px;flex-wrap:wrap">' + (r ? '<button type="button" class="btn small" data-cartopen="' + id + '">View recipe</button>' : '') +
      '<button type="button" class="btn small" data-cartremove="' + id + '">Remove</button></span></div>';
  }).join("") : "";
  var loose = S.shopping.filter(function(i){ return !i.recipe_id; });
  var all = S.shopping.slice().sort(function(a, b){ return (a.item_name || "").localeCompare(b.item_name || ""); });
  $("shopList").innerHTML = all.map(function(i){
    var r = i.recipe_id ? recipeById(i.recipe_id) : null;
    return '<li><label><input type="checkbox" data-shop="' + i.id + '"' + (i.checked ? " checked" : "") + '><span class="' + (i.checked ? "done" : "") + '">' +
      (i.quantity ? "<strong>" + esc(i.quantity) + (i.unit ? " " + esc(i.unit) : "") + "</strong> " : "") + esc(i.item_name) +
      '<span class="from">' + (r ? "for " + esc(r.title) : "added by hand") + '</span></span></label></li>';
  }).join("");
  $("shopEmpty").hidden = all.length > 0;
  document.querySelectorAll("[data-shop]").forEach(function(cb){
    cb.addEventListener("change", function(){
      var item = S.shopping.find(function(x){ return x.id === cb.getAttribute("data-shop"); });
      DB.shopping.update(item.id, { checked: cb.checked }).then(function(res){ if (res.error) throw res.error; item.checked = cb.checked; renderCart(); }).catch(fail);
    });
  });
  document.querySelectorAll("[data-cartopen]").forEach(function(b){ b.addEventListener("click", function(){ openDetail(b.getAttribute("data-cartopen")); }); });
  document.querySelectorAll("[data-cartremove]").forEach(function(b){ b.addEventListener("click", function(){ toggleCart(b.getAttribute("data-cartremove")); }); });
  updateCartCount();
}
$("clearCheckedBtn").addEventListener("click", function(){
  var ids = S.shopping.filter(function(i){ return i.checked; }).map(function(i){ return i.id; });
  if (!ids.length){ toast("Nothing checked to clear."); return; }
  DB.shopping.removeIds(ids).then(function(res){ if (res.error) throw res.error; return refresh(); }).catch(fail);
});


registerRenderer("recipes", renderRecipes);
registerRenderer("detail", renderDetail);
registerRenderer("cart", renderCart);

export { renderRecipes, renderDetail, renderCart, openDetail, ingredientsHtml, toggleCart, inCart };
