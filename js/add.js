import { S } from "./state.js";
import { DB } from "./db.js";
import { esc, $, toast, fail, profileName, myGroups, recipeById } from "./utils.js";
import { show } from "./ui.js";
import { openTagPopup } from "./popups.js";
// Cycle with recipes.js (it imports openEditForm from here; both are only
// ever called at runtime, after all modules have loaded — safe in ESM).
import { openDetail, renderRecipes } from "./recipes.js";
import { refresh, registerRenderer } from "./views.js";

/* ============ Add a recipe ============ */
function parseIngredients(text){
  var out = [], group = "";
  String(text || "").split("\n").forEach(function(line){
    var t = line.trim(); if (!t) return;
    if (/:$/.test(t)){ group = t.slice(0, -1); return; }
    var parts = t.split("|");
    if (parts.length > 1) out.push({ group: group, qty: parts[0].trim(), name: parts.slice(1).join("|").trim() });
    else out.push({ group: group, qty: "", name: t });
  });
  return out;
}
function syncSourceFields(){
  var v = document.querySelector('input[name="srcType"]:checked').value;
  $("srcUrlField").hidden = v !== "link";
  $("srcImgField").hidden = !(v === "screenshot" || v === "photo");
}
document.querySelectorAll('input[name="srcType"]').forEach(function(r){ r.addEventListener("change", syncSourceFields); });
$("srcImg").addEventListener("change", function(){
  var f = $("srcImg").files[0];
  S.uploadedFile = f || null;
  if (f){
    var rd = new FileReader();
    rd.onload = function(){ var img = $("srcImgPreview"); img.src = rd.result; img.style.display = "block"; };
    rd.readAsDataURL(f);
  }
});
/* Ingredients back to the add form's text format: a line ending in a colon
   starts a group, then "quantity | name" lines (or just the name). Handles
   both the site's {qty} shape and the MCP's {quantity, unit} shape. */
function ingredientsText(r){
  var lines = [], lastGroup = "";
  (r.ingredients || []).forEach(function(ing){
    var g = ing.group || "";
    if (g && g !== lastGroup){ lines.push(g + ":"); lastGroup = g; }
    var qty = ing.qty || ing.quantity || "";
    var name = ing.name || "";
    if (ing.unit) name = (name ? name + " " : "") + ing.unit;
    lines.push(qty ? qty + "|" + name : name);
  });
  return lines.join("\n");
}
/* Open the Add form prefilled with a recipe's values, in edit mode.
   Ownership and sharing stay on the recipe's page (Transfer / Share). */
function openEditForm(r){
  S.editRecipeId = r.id;
  S.formDietary = (r.dietary_tags || []).slice();
  S.uploadedFile = null;
  $("srcImg").value = "";
  var pv = $("srcImgPreview"); pv.style.display = "none"; pv.src = "";
  $("addHeading").textContent = "Edit recipe";
  $("addSubmit").textContent = "Save changes";
  $("addCancel").hidden = false;
  $("fOwnerField").hidden = true;
  $("fShareField").hidden = true;
  var st = r.source_type || "manual";
  document.querySelectorAll('input[name="srcType"]').forEach(function(radio){ radio.checked = radio.value === st; });
  $("srcUrl").value = r.source_url || "";
  syncSourceFields();
  $("fTitle").value = r.title || "";
  $("fDesc").value = r.description || "";
  $("fTags").value = (r.tags || []).join(", ");
  $("fServings").value = r.servings || "";
  $("fPrep").value = r.prep_minutes || "";
  $("fCook").value = r.cook_minutes || "";
  $("fIngs").value = ingredientsText(r);
  $("fSteps").value = (r.steps || []).join("\n");
  renderFDietDisplay();
  show("add");
}
function renderAddForm(){
  /* Fresh add: leaving edit mode clears the form back to blank. A plain
     tab switch mid-add keeps the draft (editRecipeId is null then). */
  if (S.editRecipeId){ S.editRecipeId = null; $("addForm").reset(); S.formDietary = []; S.uploadedFile = null; var pv = $("srcImgPreview"); pv.style.display = "none"; pv.src = ""; }
  $("addHeading").textContent = "Add a recipe";
  $("addSubmit").textContent = "Save recipe";
  $("addCancel").hidden = true;
  $("fOwnerField").hidden = false;
  $("fShareField").hidden = false;
  syncSourceFields();
  var groups = myGroups();
  $("fOwnerSlot").innerHTML = '<select class="share-vis" id="fOwner"><option value="">Me</option>' +
    groups.map(function(g){ return '<option value="' + g.id + '">' + esc(g.name) + ' (group)</option>'; }).join("") + '</select>';
  $("fShareSlot").innerHTML =
    '<div style="display:grid;gap:8px"><input type="email" class="share-vis" id="fShareEmail" placeholder="Share by email — e.g. mom@gmail.com" aria-label="Share by email">' +
    (groups.length ? '<select class="share-vis" id="fShareGroup"><option value="">…or share with a group</option>' + groups.map(function(g){ return '<option value="' + g.id + '">' + esc(g.name) + '</option>'; }).join("") + '</select>' : '') + '</div>';
  renderFDietDisplay();
}
function renderFDietDisplay(){
  $("fDietDisplay").innerHTML =
    (S.formDietary.map(function(t){ return '<span class="diet-tag">' + esc(t) + '</span>'; }).join("") || '<span style="color:var(--ink-soft)">No dietary tags yet.</span>') +
    ' <button type="button" class="mini-btn" id="fDietEdit">Edit tags</button>';
  $("fDietEdit").addEventListener("click", function(){
    openTagPopup("Dietary tags", S.formDietary.slice(), function(tags){ S.formDietary = tags; renderFDietDisplay(); });
  });
}
$("addCancel").addEventListener("click", function(){
  var id = S.editRecipeId; S.editRecipeId = null;
  if (id && recipeById(id)) openDetail(id); else { renderRecipes(); show("recipes"); }
});
$("addForm").addEventListener("submit", function(e){
  e.preventDefault();
  var btn = $("addSubmit"); btn.disabled = true; btn.textContent = "Saving…";
  var srcType = document.querySelector('input[name="srcType"]:checked').value;
  if (S.editRecipeId){
    var editId = S.editRecipeId;
    var patch = {
      title: $("fTitle").value.trim(),
      description: $("fDesc").value.trim() || null,
      tags: $("fTags").value.split(",").map(function(t){ return t.trim(); }).filter(Boolean),
      servings: $("fServings").value ? +$("fServings").value : null,
      prep_minutes: $("fPrep").value ? +$("fPrep").value : null,
      cook_minutes: $("fCook").value ? +$("fCook").value : null,
      ingredients: parseIngredients($("fIngs").value),
      steps: $("fSteps").value.split("\n").map(function(s){ return s.trim(); }).filter(Boolean),
      dietary_tags: S.formDietary.slice(),
      source_url: srcType === "link" ? ($("srcUrl").value.trim() || null) : null,
      source_type: srcType
    };
    var save = DB.recipes.update(editId, patch);
    if (S.uploadedFile){
      var path = editId + "/" + Date.now() + "-" + S.uploadedFile.name.replace(/[^\w.\-]+/g, "_");
      save = save.then(function(res){ if (res.error) throw res.error; return DB.photos.upload(path, S.uploadedFile); })
        .then(function(up){ if (up.error) throw up.error; return DB.recipes.update(editId, { photo_path: path }); });
    }
    save.then(function(res){ if (res && res.error) throw res.error; btn.disabled = false; btn.textContent = "Save changes"; S.editRecipeId = null; toast("Recipe saved."); return refresh().then(function(){ openDetail(editId); }); })
      .catch(function(err){ btn.disabled = false; btn.textContent = "Save changes"; fail(err); });
    return;
  }
  var ownerVal = $("fOwner").value;
  var row = {
    owner_user_id: ownerVal ? null : S.user.id,
    owner_group_id: ownerVal || null,
    title: $("fTitle").value.trim(),
    description: $("fDesc").value.trim() || null,
    tags: $("fTags").value.split(",").map(function(t){ return t.trim(); }).filter(Boolean),
    servings: $("fServings").value ? +$("fServings").value : null,
    prep_minutes: $("fPrep").value ? +$("fPrep").value : null,
    cook_minutes: $("fCook").value ? +$("fCook").value : null,
    ingredients: parseIngredients($("fIngs").value),
    steps: $("fSteps").value.split("\n").map(function(s){ return s.trim(); }).filter(Boolean),
    dietary_tags: S.formDietary.slice(),
    source_url: srcType === "link" ? ($("srcUrl").value.trim() || null) : null,
    source_type: srcType,
    created_by: S.profile ? profileName(S.profile) : (S.user.email || "")
  };
  var created = null;
  DB.recipes.insert(row).then(function(res){
    if (res.error) throw res.error;
    created = res.data;
    if (S.uploadedFile){
      var path = created.id + "/" + Date.now() + "-" + S.uploadedFile.name.replace(/[^\w.\-]+/g, "_");
      return DB.photos.upload(path, S.uploadedFile).then(function(up){
        if (up.error) throw up.error;
        return DB.recipes.update(created.id, { photo_path: path });
      });
    }
    return null;
  }).then(function(){
    var jobs = [];
    var email = $("fShareEmail").value.trim().toLowerCase();
    if (email) jobs.push(DB.recipes.addShare({ recipe_id: created.id, shared_with_email: email, granted_by: S.user.id }));
    var gs = $("fShareGroup");
    if (gs && gs.value) jobs.push(DB.recipes.addShare({ recipe_id: created.id, shared_with_group_id: gs.value, granted_by: S.user.id }));
    return Promise.all(jobs);
  }).then(function(){
    btn.disabled = false; btn.textContent = "Save recipe";
    $("addForm").reset(); S.formDietary = []; S.uploadedFile = null;
    var pv = $("srcImgPreview"); pv.style.display = "none"; pv.src = "";
    toast("Recipe saved.");
    return refresh().then(function(){ openDetail(created.id); });
  }).catch(function(err){ btn.disabled = false; btn.textContent = "Save recipe"; fail(err); });
});

registerRenderer("add", renderAddForm);

export { openEditForm, renderAddForm };
