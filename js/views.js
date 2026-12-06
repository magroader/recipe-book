/* ============ View registry, refresh, rerender, restore ============ */
import { S } from "./state.js";
import { recipeById, eventById, groupById } from "./utils.js";
import { show } from "./ui.js";
import { loadAll, updateCartCount } from "./data.js";

/* The render functions live in the feature modules (recipes, events,
   groups, settings, add). They register themselves here by view name,
   so this module can refresh and restore without importing them:
   the feature modules import refresh from here, so importing them
   back would be a cycle. Registration only stores a reference;
   nothing is called until a refresh or restore runs, after every
   module has loaded. */
var RENDERERS = {};
export function registerRenderer(view, fn){ RENDERERS[view] = fn; }
function render(view){ var fn = RENDERERS[view]; if (fn) fn(); }

export function refresh(){ return loadAll().then(function(){ rerender(); }); }

function rerender(){
  render(S.view);
  updateCartCount();
}

/* Restore the view the user was on before a reload (e.g. pull-to-refresh). */
export function restoreView(){
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem("rb.lastView") || "null"); } catch (e) {}
  if (!saved || !saved.view){ render("recipes"); show("recipes"); return; }
  if (saved.view === "detail" && saved.detailId && recipeById(saved.detailId)){ S.detailId = saved.detailId; S.scale = 1; render("detail"); show("detail"); return; }
  if (saved.view === "event-detail" && saved.eventDetailId && eventById(saved.eventDetailId)){ S.eventDetailId = saved.eventDetailId; render("event-detail"); show("event-detail"); return; }
  if (saved.view === "group-detail" && saved.groupDetailId && groupById(saved.groupDetailId)){ S.groupDetailId = saved.groupDetailId; render("group-detail"); show("group-detail"); return; }
  if (saved.view === "dish-edit" && saved.dishEditEventId && saved.dishEditDishId && eventById(saved.dishEditEventId)){ S.dishEditEventId = saved.dishEditEventId; S.dishEditDishId = saved.dishEditDishId; render("dish-edit"); show("dish-edit"); return; }
  if (saved.view === "cart"){ render("cart"); show("cart"); return; }
  if (saved.view === "events"){ render("events"); show("events"); return; }
  if (saved.view === "groups"){ render("groups"); show("groups"); return; }
  if (saved.view === "add"){ render("add"); show("add"); return; }
  if (saved.view === "settings"){ render("settings"); show("settings"); return; }
  render("recipes"); show("recipes");
}
