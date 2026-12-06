import { CONFIG } from "./config.js";

/* ============ Data-access adapter (all backend calls live here) ============ */
var sb = null;
function createSbClient(){
  try {
    if (window.supabase && typeof window.supabase.createClient === "function"){
      sb = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabasePublishableKey);
      return true;
    }
  } catch (e) { console.error(e); sb = null; }
  return false;
}
createSbClient();

/* If the library didn't load from the primary CDN (blocked script, flaky
   connection, CDN outage), retry from fallback CDNs on demand. A failed
   load must never abort the page: the sign-in button below stays wired
   either way, and can fall back to Supabase's authorize URL directly. */
var SB_FALLBACK_CDNS = [
  "https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.min.js",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js"
];
var sbLoadPromise = null;
function loadScriptOnce(src){
  return new Promise(function(resolve, reject){
    var s = document.createElement("script");
    var done = false;
    /* A hung CDN connection must not hang sign-in forever: give each
       source a few seconds, then let the next fallback (or the direct
       Google link) take over. */
    var timer = setTimeout(function(){
      if (done) return; done = true;
      if (s.parentNode) s.parentNode.removeChild(s);
      reject(new Error("Timed out loading " + src));
    }, 7000);
    s.src = src;
    s.onload = function(){ if (done) return; done = true; clearTimeout(timer); resolve(); };
    s.onerror = function(){ if (done) return; done = true; clearTimeout(timer); reject(new Error("Could not load " + src)); };
    document.head.appendChild(s);
  });
}
function ensureSb(){
  if (sb) return Promise.resolve(true);
  if (createSbClient()) return Promise.resolve(true);
  if (!sbLoadPromise){
    sbLoadPromise = SB_FALLBACK_CDNS.reduce(function(chain, src){
      return chain.then(function(ok){
        if (ok) return true;
        return loadScriptOnce(src).then(function(){ return createSbClient(); }).catch(function(){ return false; });
      });
    }, Promise.resolve(false)).then(function(ok){
      if (!ok) sbLoadPromise = null; /* let the next attempt retry */
      return ok;
    });
  }
  return sbLoadPromise;
}
/* Insert WITHOUT a RETURNING clause, resolving with the row as sent.
   Why: groups and recipes have SELECT policies written as helper
   functions (is_group_member / can_read_recipe) that look the row up in
   its own table. While an INSERT ... RETURNING is still running, the
   just-inserted row isn't visible to those lookups yet — and a group
   creator's membership row only appears via an AFTER INSERT trigger —
   so Postgres rejects the whole insert with "new row violates
   row-level security policy" even though the row itself passes the
   INSERT policy (created_by / owner_user_id = the signed-in user).
   Events never hit this: their policy checks owner_id directly on the
   row. So for groups and recipes the client supplies the id, inserts
   plainly, and hands callers back the row it sent. */
function clientId(){
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function(c){
    var r = Math.random() * 16 | 0;
    return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
  });
}
function insertNoReturn(table, row){
  var sent = Object.assign({}, row);
  if (!sent.id) sent.id = clientId();
  return sb.from(table).insert(sent).then(function(res){
    if (res.error) return { data: null, error: res.error };
    return { data: sent, error: null };
  });
}
var DB = {
  auth: {
    getSession: function(){ return sb.auth.getSession(); },
    signInWithGoogle: function(){
      if (!sb) return Promise.reject(new Error("The sign-in library is not loaded yet."));
      return sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.href.split("#")[0].split("?")[0] } });
    },
    /* Ask the library for the Google sign-in address WITHOUT letting it
       navigate this page. This page usually runs inside a frame, and
       Google refuses to load inside one — the old in-frame redirect is
       exactly what left the button stuck on "Opening…". The caller
       opens the returned address in a new, top-level tab instead. */
    googleUrl: function(){
      if (!sb) return Promise.reject(new Error("The sign-in library is not loaded yet."));
      return sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.href.split("#")[0].split("?")[0], skipBrowserRedirect: true } }).then(function(res){
        if (res && res.error) throw res.error;
        if (res && res.data && res.data.url) return res.data.url;
        throw new Error("Google sign-in did not return a sign-in address.");
      });
    },
    /* Link another OAuth sign-in to this account, returning the provider
       address without navigating this page — same pattern as googleUrl
       (this page usually runs inside a frame). Needs manual linking on
       in Supabase Auth settings and the provider enabled. */
    linkUrl: function(provider){
      if (!sb) return Promise.reject(new Error("The sign-in library is not loaded yet."));
      return sb.auth.linkIdentity({ provider: provider, options: { redirectTo: window.location.href.split("#")[0].split("?")[0], skipBrowserRedirect: true } }).then(function(res){
        if (res && res.error) throw res.error;
        if (res && res.data && res.data.url) return res.data.url;
        throw new Error("Linking did not return a sign-in address.");
      });
    },
    getIdentities: function(){
      if (!sb) return Promise.reject(new Error("The sign-in library is not loaded yet."));
      return sb.auth.getUserIdentities().then(function(res){
        if (res && res.error) throw res.error;
        return (res && res.data && res.data.identities) || [];
      });
    },
    unlinkIdentity: function(identity){
      if (!sb) return Promise.reject(new Error("The sign-in library is not loaded yet."));
      return sb.auth.unlinkIdentity(identity);
    },
    signOut: function(){ return sb ? sb.auth.signOut() : Promise.resolve(); },
    onChange: function(cb){ return sb.auth.onAuthStateChange(cb); }
  },
  claimInvites: function(){ return sb.rpc("claim_invites"); },
  profiles: {
    list: function(){ return sb.from("profiles").select("*").order("display_name"); },
    mine: function(uid){ return sb.from("profiles").select("*").eq("id", uid).single(); },
    update: function(uid, patch){ return sb.from("profiles").update(patch).eq("id", uid); }
  },
  recipes: {
    list: function(){ return sb.from("recipes").select("*").order("title"); },
    insert: function(row){ return insertNoReturn("recipes", row); },
    update: function(id, patch){ return sb.from("recipes").update(patch).eq("id", id); },
    remove: function(id){ return sb.from("recipes").delete().eq("id", id); },
    shares: function(){ return sb.from("recipe_shares").select("*"); },
    addShare: function(row){ return sb.from("recipe_shares").insert(row); },
    removeShare: function(id){ return sb.from("recipe_shares").delete().eq("id", id); }
  },
  groups: {
    list: function(){ return sb.from("groups").select("*").order("name"); },
    insert: function(row){ return insertNoReturn("groups", row); },
    update: function(id, patch){ return sb.from("groups").update(patch).eq("id", id); },
    remove: function(id){ return sb.from("groups").delete().eq("id", id); },
    members: function(){ return sb.from("group_members").select("*"); },
    addMember: function(row){ return sb.from("group_members").insert(row); },
    removeMember: function(id){ return sb.from("group_members").delete().eq("id", id); },
    updateMember: function(id, patch){ return sb.from("group_members").update(patch).eq("id", id); }
  },
  events: {
    list: function(){ return sb.from("events").select("*").order("event_date", { ascending: true, nullsFirst: false }); },
    insert: function(row){ return sb.from("events").insert(row).select().single(); },
    update: function(id, patch){ return sb.from("events").update(patch).eq("id", id); },
    remove: function(id){ return sb.from("events").delete().eq("id", id); },
    dishes: function(){ return sb.from("event_dishes").select("*").order("created_at"); },
    addDish: function(row){ return sb.from("event_dishes").insert(row).select().single(); },
    updateDish: function(id, patch){ return sb.from("event_dishes").update(patch).eq("id", id); },
    removeDish: function(id){ return sb.from("event_dishes").delete().eq("id", id); },
    messages: function(){ return sb.from("event_messages").select("*").order("created_at"); },
    addMessage: function(row){ return sb.from("event_messages").insert(row).select().single(); },
    removeMessage: function(id){ return sb.from("event_messages").delete().eq("id", id); },
    checklist: function(){ return sb.from("event_checklist_items").select("*").order("created_at"); },
    addChecklist: function(row){ return sb.from("event_checklist_items").insert(row).select().single(); },
    updateChecklist: function(id, patch){ return sb.from("event_checklist_items").update(patch).eq("id", id); },
    removeChecklist: function(id){ return sb.from("event_checklist_items").delete().eq("id", id); }
  },
  shopping: {
    list: function(){ return sb.from("shopping_items").select("*").order("created_at"); },
    addMany: function(rows){ return sb.from("shopping_items").insert(rows); },
    update: function(id, patch){ return sb.from("shopping_items").update(patch).eq("id", id); },
    remove: function(id){ return sb.from("shopping_items").delete().eq("id", id); },
    removeByRecipe: function(recipeId, ownerId){ return sb.from("shopping_items").delete().eq("recipe_id", recipeId).eq("owner_id", ownerId); },
    removeIds: function(ids){ return sb.from("shopping_items").delete().in("id", ids); }
  },
  photos: {
    upload: function(path, file){ return sb.storage.from(CONFIG.photoBucket).upload(path, file, { upsert: true, contentType: file.type || "image/jpeg" }); },
    uploadBlob: function(path, blob){ return sb.storage.from(CONFIG.photoBucket).upload(path, blob, { upsert: true, contentType: "image/jpeg" }); },
    signedUrl: function(path){ return sb.storage.from(CONFIG.photoBucket).createSignedUrl(path, 3600); }
  }
};

/* The sign-in button and boot code only need to know whether the
   client exists — the client object itself stays in this module. */
export function isSbReady(){ return !!sb; }

export { DB, ensureSb };
