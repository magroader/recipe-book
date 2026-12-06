import { CONFIG } from "./config.js";
import { DB, ensureSb, isSbReady } from "./db.js";
import { S } from "./state.js";
import { $ } from "./utils.js";
import { loadAll, updateCartCount } from "./data.js";
import { restoreView } from "./views.js";

/* ============ Auth ============ */
var signingIn = false;
$("googleBtn").addEventListener("click", function(){
  if (signingIn) return;
  signingIn = true;
  var btn = $("googleBtn"), status = $("authStatus"), err = $("authErr");
  err.hidden = true;
  btn.disabled = true;
  status.textContent = "Opening Google sign-in…";
  status.hidden = false;
  var redirectTo = window.location.href.split("#")[0].split("?")[0];
  /* Supabase's Google authorize endpoint, built without the library.
     This is the guaranteed fallback: computable immediately, so the
     reader always ends up with a working route to Google. */
  var directUrl = CONFIG.supabaseUrl + "/auth/v1/authorize?provider=google&redirect_to=" + encodeURIComponent(redirectTo);
  var finished = false;
  function attrUrl(u){ return String(u).replace(/&/g, "&amp;").replace(/"/g, "&quot;"); }
  function reenable(){ signingIn = false; btn.disabled = false; }
  function showManualLink(url, note){
    if (finished) return; finished = true;
    reenable();
    status.innerHTML = (note ? esc(note) + " " : "") + '<a href="' + attrUrl(url) + '" target="_blank" rel="noopener">Tap here to continue to Google sign-in</a>.';
    status.hidden = false;
  }
  function openAuthUrl(url){
    if (finished) return;
    /* Open Google in a NEW top-level tab. Navigating this page itself
       (the old behaviour) fails silently when the page sits inside the
       Muse frame: Google won't load framed, so the browser stayed put
       and the button sat on "Opening…" forever. */
    var win = null;
    try { win = window.open(url, "_blank"); } catch (e) { win = null; }
    if (win){
      finished = true;
      reenable();
      status.textContent = "Google sign-in opened in a new tab — finish signing in there and you'll land in your recipe book. This tab stays as it is; if no tab appeared, tap Sign in with Google again.";
      status.hidden = false;
    } else {
      showManualLink(url, "Your browser blocked the new sign-in tab.");
    }
  }
  /* Watchdog: whatever stalls — CDN, library, sign-in call — the
     button must never sit on "Opening…" with nothing happening. */
  setTimeout(function(){ showManualLink(directUrl, "Sign-in is taking a while."); }, 9000);
  /* Don't wait on a slow or blocked CDN for more than a few seconds;
     after that, go straight to Google via the direct address. */
  var loadReady = Promise.race([
    ensureSb(),
    new Promise(function(resolve){ setTimeout(function(){ resolve(false); }, 5000); })
  ]);
  loadReady.then(function(ready){
    if (finished) return;
    if (ready && isSbReady()){
      DB.auth.googleUrl().then(function(url){ openAuthUrl(url); }, function(){ openAuthUrl(directUrl); });
    } else {
      openAuthUrl(directUrl);
    }
  }).catch(function(){
    openAuthUrl(directUrl);
  });
});
$("signOutBtn").addEventListener("click", function(){ DB.auth.signOut(); });

var booted = false;
var bootLoading = false;
var bootUserId = null;
var bootAttempt = 0;
var lastSession = null;

/* Resolve (true/false) after ms at the latest, whatever the wrapped
   promise does — for startup steps that must never block the rest. */
function settleWithin(promise, ms){
  return Promise.race([
    Promise.resolve(promise).then(function(){ return true; }, function(){ return false; }),
    new Promise(function(resolve){ setTimeout(function(){ resolve(false); }, ms); })
  ]);
}
function withTimeout(promise, ms, message){
  return Promise.race([
    promise,
    new Promise(function(resolve, reject){ setTimeout(function(){ reject(new Error(message)); }, ms); })
  ]);
}

function onSession(session){
  if (session && session.user){
    lastSession = session;
    S.user = session.user;
    if (booted && bootUserId === session.user.id){
      /* Already loaded for this user (getSession and the auth-state
         listener both deliver the session) — just make sure the app
         is what's on screen. */
      $("loadingBox").hidden = true;
      $("authGate").hidden = true;
      $("app").hidden = false;
      $("userBar").hidden = false;
      $("agentNote").hidden = false;
      document.body.classList.add("signed-in");
      return;
    }
    if (bootLoading && bootUserId === session.user.id) return; /* a load is already running */
    bootLoading = true;
    bootUserId = session.user.id;
    var attempt = ++bootAttempt;
    $("signinBox").hidden = true;
    $("authGate").hidden = false;
    $("loadingBox").hidden = false;
    $("loadingText").textContent = "Loading your recipe book…";
    $("loadingActions").hidden = true;
    /* claim_invites is a nice-to-have before the first load; a stalled
       call must not hold the whole book hostage, so cap it and move on. */
    settleWithin(DB.claimInvites(), 8000).then(function(){
      if (attempt !== bootAttempt) return null;
      return loadAll();
    }).then(function(){
      if (attempt !== bootAttempt) return;
      bootLoading = false;
      booted = true;
      $("loadingBox").hidden = true;
      $("authGate").hidden = true;
      $("app").hidden = false;
      $("userBar").hidden = false;
      $("agentNote").hidden = false;
      document.body.classList.add("signed-in");
      $("userEmail").textContent = S.user.email || "";
      updateCartCount(); restoreView();
    }).catch(function(err){
      if (attempt !== bootAttempt) return;
      bootLoading = false;
      /* Stay put with a way out — never bounce back to sign-in and
         never spin forever. The session is still good; Try again
         just re-runs the data load. */
      $("loadingText").textContent = "You're signed in, but your book couldn't load: " + (err && err.message ? err.message : err);
      $("loadingActions").hidden = false;
    });
  } else {
    S.user = null; booted = false; bootLoading = false; bootUserId = null; lastSession = null; bootAttempt++;
    $("app").hidden = true; $("userBar").hidden = true; $("agentNote").hidden = true;
    document.body.classList.remove("signed-in");
    $("authGate").hidden = false; $("signinBox").hidden = false; $("loadingBox").hidden = true;
  }
}
$("loadingRetryBtn").addEventListener("click", function(){
  if (lastSession) onSession(lastSession);
  else window.location.reload();
});
$("loadingSignOutBtn").addEventListener("click", function(){
  bootAttempt++; bootLoading = false; booted = false;
  var done = false;
  function go(){ if (!done){ done = true; window.location.reload(); } }
  try { Promise.resolve(DB.auth.signOut()).then(go, go); } catch (e) { go(); }
  setTimeout(go, 2000);
});
ensureSb().then(function(ready){
  if (!ready || !isSbReady()){
    var el = $("authErr");
    el.textContent = "The sign-in library couldn't load, so your book can't open yet. Check your connection, then tap Sign in with Google — it retries the load and can take you to Google directly.";
    el.hidden = false;
    $("loadingBox").hidden = true; $("signinBox").hidden = false;
    return;
  }
  withTimeout(DB.auth.getSession(), 12000, "Checking your sign-in took too long. If you just came back from Google, give it a moment — the book should still open on its own — or tap Sign in with Google again.").then(function(res){ onSession(res.data.session); }).catch(function(err){
    var el = $("authErr");
    el.textContent = "Couldn't check your sign-in: " + (err && err.message ? err.message : err);
    el.hidden = false;
    $("loadingBox").hidden = true; $("signinBox").hidden = false;
  });
  DB.auth.onChange(function(event, session){
    /* Never run Supabase calls synchronously inside this callback.
       The auth library holds its session lock while it notifies
       subscribers, and every data query needs that same lock to get
       the access token. The old code called onSession — which loads
       all the data — directly from here after an OAuth redirect:
       the queries waited on a lock the callback itself was holding,
       nothing ever resolved or errored, and the page sat on
       "Loading your recipe book…" forever. Deferring with
       setTimeout(…, 0) lets the callback return and the lock
       release before any data call runs. */
    if (event === "SIGNED_OUT"){ setTimeout(function(){ onSession(null); }, 0); return; }
    if ((event === "SIGNED_IN" || event === "INITIAL_SESSION") && session && session.user){
      var s = session;
      setTimeout(function(){ onSession(s); }, 0);
    }
  });
});

