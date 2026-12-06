import { S } from "./state.js";
import { $ } from "./utils.js";

/* Apple pie loading spinner: slices are eaten one at a time, then the pie returns.
   Each slice carries its own piece of crust, and an eaten slice pulls straight
   out from the centre as it fades. */
(function(){
  var g = $("pieSpinnerSlices"); if (!g) return;
  var NS = "http://www.w3.org/2000/svg";
  var cx = 48, cy = 48, r = 39, rc = 46, rm = 43;
  function pt(rad, deg){ var a = deg * Math.PI / 180; return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)]; }
  for (var i = 0; i < 8; i++){
    var a0 = i * 45 - 90, a1 = (i + 1) * 45 - 90;
    var mid = (a0 + a1) / 2;
    var w0 = pt(r, a0), w1 = pt(r, a1);
    var c0 = pt(rc, a0), c1 = pt(rc, a1);
    var m0 = pt(rm, a0), m1 = pt(rm, a1);
    var slice = document.createElementNS(NS, "g");
    slice.setAttribute("class", "pie-slice");
    var crust = document.createElementNS(NS, "path");
    crust.setAttribute("d", "M " + c0[0].toFixed(2) + " " + c0[1].toFixed(2) +
      " A " + rc + " " + rc + " 0 0 1 " + c1[0].toFixed(2) + " " + c1[1].toFixed(2) +
      " L " + w1[0].toFixed(2) + " " + w1[1].toFixed(2) +
      " A " + r + " " + r + " 0 0 0 " + w0[0].toFixed(2) + " " + w0[1].toFixed(2) + " Z");
    crust.setAttribute("fill", "#d69a55");
    var crimp = document.createElementNS(NS, "path");
    crimp.setAttribute("d", "M " + m0[0].toFixed(2) + " " + m0[1].toFixed(2) +
      " A " + rm + " " + rm + " 0 0 1 " + m1[0].toFixed(2) + " " + m1[1].toFixed(2));
    crimp.setAttribute("fill", "none");
    crimp.setAttribute("stroke", "#a86a2e");
    crimp.setAttribute("stroke-width", "4");
    crimp.setAttribute("stroke-dasharray", "3 2.6");
    var p = document.createElementNS(NS, "path");
    p.setAttribute("d", "M " + cx + " " + cy + " L " + w0[0].toFixed(2) + " " + w0[1].toFixed(2) + " A " + r + " " + r + " 0 0 1 " + w1[0].toFixed(2) + " " + w1[1].toFixed(2) + " Z");
    p.setAttribute("fill", "url(#pieLattice)");
    p.setAttribute("stroke", "#6e3418");
    p.setAttribute("stroke-width", "1.5");
    slice.appendChild(crust);
    slice.appendChild(crimp);
    slice.appendChild(p);
    var dist = 12;
    var dx = dist * Math.cos(mid * Math.PI / 180), dy = dist * Math.sin(mid * Math.PI / 180);
    slice.setAttribute("data-out", "translate(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px)");
    g.appendChild(slice);
  }
  var slices = g.querySelectorAll(".pie-slice");
  var eaten = 0;
  function step(){
    if (eaten < slices.length){
      slices[eaten].style.opacity = "0";
      slices[eaten].style.transform = slices[eaten].getAttribute("data-out");
      eaten++;
      setTimeout(step, 300);
    } else {
      setTimeout(function(){
        for (var j = 0; j < slices.length; j++){ slices[j].style.opacity = "1"; slices[j].style.transform = ""; }
        eaten = 0;
        setTimeout(step, 450);
      }, 750);
    }
  }
  setTimeout(step, 500);
})();

/* ============ Popup ============ */
function openPopup(title, bodyHtml){
  $("popupTitle").textContent = title;
  $("popupBody").innerHTML = bodyHtml;
  $("popupOverlay").hidden = false;
  document.body.style.overflow = "hidden";
}
function closePopup(){ $("popupOverlay").hidden = true; $("popupBody").innerHTML = ""; document.body.style.overflow = ""; }
$("popupClose").addEventListener("click", closePopup);
$("popupOverlay").addEventListener("click", function(e){ if (e.target === $("popupOverlay")) closePopup(); });

/* ============ View switching ============ */
/* ============ Wake lock — recipe page only ============ */
// While a recipe is open, keep the screen awake so it stays readable while
// cooking. No toggle: the lock is held only on the recipe detail view and
// released everywhere else (and whenever the tab is hidden).
var wakeSentinel = null;
function acquireWakeLock(){
  if (!("wakeLock" in navigator) || wakeSentinel) return;
  if (document.visibilityState !== "visible") return;
  navigator.wakeLock.request("screen").then(function(s){
    wakeSentinel = s;
    s.addEventListener("release", function(){ wakeSentinel = null; });
  }).catch(function(){ /* not allowed / unsupported state — stay quiet */ });
}
function releaseWakeLock(){
  if (!wakeSentinel) return;
  var s = wakeSentinel; wakeSentinel = null;
  try { var p = s.release(); if (p && p.catch) p.catch(function(){}); } catch (e) {}
}
document.addEventListener("visibilitychange", function(){
  if (document.visibilityState === "visible" && S.view === "detail") acquireWakeLock();
});
function show(view){
  S.view = view;
  if (view === "detail") acquireWakeLock(); else releaseWakeLock();
  document.querySelectorAll("nav.tabs button").forEach(function(b){ b.setAttribute("aria-selected", b.getAttribute("data-view") === view ? "true" : "false"); });
  document.querySelectorAll(".view").forEach(function(v){ v.classList.remove("active"); });
  var el = $("view-" + view); if (el) el.classList.add("active");
  try { localStorage.setItem("rb.lastView", JSON.stringify({ view: view, detailId: S.detailId || null, eventDetailId: S.eventDetailId || null, groupDetailId: S.groupDetailId || null, dishEditEventId: S.dishEditEventId || null, dishEditDishId: S.dishEditDishId || null })); } catch (e) {}
  window.scrollTo(0, 0);
}

export { openPopup, closePopup, show };
