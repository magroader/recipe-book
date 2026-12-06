import { DB } from "./db.js";
import { S } from "./state.js";
import { profileById, $ } from "./utils.js";

/* ============ Data loading ============ */
function loadAll(){
  var work = Promise.all([
    DB.profiles.list(), DB.recipes.list(), DB.recipes.shares(),
    DB.groups.list(), DB.groups.members(),
    DB.events.list(), DB.events.dishes(), DB.events.messages(), DB.events.checklist(),
    DB.shopping.list()
  ]).then(function(res){
    function data(i){ if (res[i].error) throw res[i].error; return res[i].data || []; }
    S.profiles = data(0); S.recipes = data(1); S.recipeShares = data(2);
    S.groups = data(3); S.members = data(4);
    S.events = data(5); S.dishes = data(6); S.messages = data(7); S.checklist = data(8);
    S.shopping = data(9);
    S.profile = profileById(S.user.id) || null;
    return loadPhotoUrls();
  });
  /* One stalled request must never hold the whole book hostage: if the
     load hasn't finished in 25 seconds, fail it so the caller can show
     an error with a retry instead of spinning on "Loading…" forever. */
  return Promise.race([work, new Promise(function(resolve, reject){
    setTimeout(function(){ reject(new Error("Loading took too long — the data didn't come back. Check your connection and try again.")); }, 25000);
  })]);
}
function loadPhotoUrls(){
  var jobs = S.recipes.filter(function(r){ return r.photo_path; }).map(function(r){
    var job = DB.photos.signedUrl(r.photo_path).then(function(res){ if (!res.error && res.data) S.photoUrls[r.id] = res.data.signedUrl; }).catch(function(){});
    /* A hung photo URL must not block the book from opening. */
    return Promise.race([job, new Promise(function(resolve){ setTimeout(resolve, 6000); })]);
  });
  return Promise.all(jobs);
}

function updateCartCount(){
  var n = {}; S.shopping.forEach(function(i){ if (i.recipe_id) n[i.recipe_id] = 1; });
  var c = Object.keys(n).length, badge = $("cartCount");
  badge.hidden = c === 0; badge.textContent = c;
}

export { loadAll, updateCartCount };
