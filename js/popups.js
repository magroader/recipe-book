import { DIET_PRESETS, ALLOW_PRESETS, DENY_PRESETS } from "./state.js";
import { esc, $, normalizeTag, dietKey } from "./utils.js";
import { openPopup, closePopup } from "./ui.js";

/* ============ Tag popup (dietary tags editor) ============ */
function openTagPopup(title, selected, onSave, presets){
  var list = presets || DIET_PRESETS;
  var draft = selected.map(normalizeTag).filter(Boolean);
  function render(){
    var checks = list.map(function(p){
      var on = draft.indexOf(p) !== -1;
      return '<label><input type="checkbox" data-dtag="' + esc(p) + '"' + (on ? " checked" : "") + '>' + esc(p) + '</label>';
    }).join("");
    var custom = draft.filter(function(t){ return list.indexOf(t) === -1; });
    openPopup(title,
      '<div class="pop-checks">' + checks + '</div>' +
      (custom.length ? '<p style="margin:10px 0 0">Your tags: ' + custom.map(function(t){ return '<span class="diet-tag">' + esc(t) + '</span>'; }).join("") + '</p>' : '') +
      '<form class="ready-add" id="popTagCustom"><input type="text" name="tag" placeholder="Add your own tag…" aria-label="Custom tag"><button class="btn small" type="submit">Add</button></form>' +
      '<div class="pop-actions"><button type="button" class="btn primary" id="popTagSave">Save tags</button><button type="button" class="btn" id="popTagCancel">Cancel</button></div>');
    document.querySelectorAll("[data-dtag]").forEach(function(cb){
      cb.addEventListener("change", function(){
        var t = cb.getAttribute("data-dtag");
        if (cb.checked && draft.indexOf(t) === -1) draft.push(t);
        if (!cb.checked) draft = draft.filter(function(x){ return x !== t; });
      });
    });
    $("popTagCustom").addEventListener("submit", function(e){
      e.preventDefault();
      var v = normalizeTag(e.target.tag.value); if (!v) return;
      if (draft.indexOf(v) === -1) draft.push(v);
      render();
    });
    $("popTagCancel").addEventListener("click", closePopup);
    $("popTagSave").addEventListener("click", function(){ closePopup(); onSave(draft.slice()); });
  }
  render();
}


/* ============ Dietary popup (allow / deny lists) ============ */
function openDietaryPopup(profile, onSave){
  var allow = (profile.dietary_allow_list || []).slice(), deny = (profile.dietary_deny_list || []).slice();
  function section(listName, list, presets, title){
    var checks = presets.map(function(p){
      return '<label><input type="checkbox" data-dlist="' + listName + '" data-dval="' + esc(p) + '"' + (list.map(dietKey).indexOf(dietKey(p)) !== -1 ? " checked" : "") + '>' + esc(p) + '</label>';
    }).join("");
    var custom = list.filter(function(t){ return !presets.some(function(p){ return dietKey(p) === dietKey(t); }); });
    return '<div class="share-block"><span class="blk-lbl">' + title + '</span><div class="pop-checks" style="margin-top:6px">' + checks + '</div>' +
      (custom.length ? '<p style="margin:8px 0 0">' + custom.map(function(t){ return '<span class="diet-tag">' + esc(t) + '</span>'; }).join("") + '</p>' : '') +
      '<form class="ready-add" data-custom="' + listName + '"><input type="text" name="v" placeholder="Add your own…" aria-label="Add to ' + title + '"><button class="btn small" type="submit">Add</button></form></div>';
  }
  function render(){
    openPopup("Dietary restrictions",
      '<p style="margin:0 0 6px;color:var(--ink-soft);font-size:.92rem">Your <strong>prefer list</strong> is what you want (dishes that match get a ✓). Your <strong>avoid list</strong> is what you don&rsquo;t want (dishes that contain it get a ! warning).</p>' +
      section("allow", allow, ALLOW_PRESETS, "Prefer list — things I want") +
      section("deny", deny, DENY_PRESETS, "Avoid list — things I don&rsquo;t want") +
      '<div class="pop-actions"><button type="button" class="btn primary" id="popDietSave">Save</button><button type="button" class="btn" id="popDietCancel">Cancel</button></div>');
    document.querySelectorAll("[data-dlist]").forEach(function(cb){
      cb.addEventListener("change", function(){
        var list = cb.getAttribute("data-dlist") === "allow" ? allow : deny, v = cb.getAttribute("data-dval");
        if (cb.checked && list.map(dietKey).indexOf(dietKey(v)) === -1) list.push(v);
        if (!cb.checked){ var i = list.map(dietKey).indexOf(dietKey(v)); if (i !== -1) list.splice(i, 1); }
      });
    });
    document.querySelectorAll("[data-custom]").forEach(function(f){
      f.addEventListener("submit", function(e){
        e.preventDefault();
        var list = f.getAttribute("data-custom") === "allow" ? allow : deny;
        var v = e.target.v.value.trim().toLowerCase(); if (!v) return;
        if (list.map(dietKey).indexOf(dietKey(v)) === -1) list.push(v);
        render();
      });
    });
    $("popDietCancel").addEventListener("click", closePopup);
    $("popDietSave").addEventListener("click", function(){ closePopup(); onSave(allow.slice(), deny.slice()); });
  }
  render();
}


export { openTagPopup, openDietaryPopup };
