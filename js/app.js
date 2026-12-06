/* Entry point — imports every module (so their top-level wiring runs)
   and owns the cross-feature navigation: the tab bar, the back buttons,
   and the My settings button. */
import { S } from "./state.js";
import { $ } from "./utils.js";
import { show } from "./ui.js";
import { renderRecipes, renderCart } from "./recipes.js";
import { renderEvents, backToEvent } from "./events.js";
import { renderGroups } from "./groups.js";
import { renderSettings } from "./settings.js";
import { renderAddForm } from "./add.js";
import "./auth.js";

document.querySelectorAll("nav.tabs button").forEach(function(b){
  b.addEventListener("click", function(){
    var v = b.getAttribute("data-view");
    if (v === "recipes") renderRecipes();
    if (v === "cart") renderCart();
    if (v === "events") renderEvents();
    if (v === "groups") renderGroups();
    if (v === "add") renderAddForm();
    show(v);
  });
});
$("backBtn").addEventListener("click", function(){ renderRecipes(); show("recipes"); });
$("backToEventsBtn").addEventListener("click", function(){ renderEvents(); show("events"); });
$("backToEventBtn").addEventListener("click", function(){ if (S.dishEditEventId) backToEvent(S.dishEditEventId); });
$("backToGroupsBtn").addEventListener("click", function(){ renderGroups(); show("groups"); });

$("settingsBtn").addEventListener("click", function(){ renderSettings(); show("settings"); });
