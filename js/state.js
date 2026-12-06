/* ============ App state ============ */
var S = {
  user: null, profile: null, profiles: [], recipes: [], recipeShares: [],
  groups: [], members: [], events: [], dishes: [], messages: [],
  checklist: [], shopping: [], photoUrls: {},
  view: "recipes", tag: "All", ownerFilter: "all", query: "", detailId: null, scale: 1,
  eventDetailId: null, groupDetailId: null, dishEditEventId: null, dishEditDishId: null,
  eventReturnScrollY: 0, editRecipeId: null,
  formDietary: [], uploadedFile: null
};
var COURSES = ["Appetizers", "Mains & sides", "Desserts", "Drinks", "Other"];
var DIET_PRESETS = ["vegan","vegetarian","gluten-free","dairy-free","nut-free","contains garlic","no garlic","contains dairy","contains eggs","contains gluten","contains tree nuts","contains peanuts","contains soy","contains shellfish","contains meat","contains pork","contains cheese"];
var DENY_PRESETS = ["garlic","leeks","dairy","gluten","eggs","tree nuts","peanuts","soy","shellfish","meat","pork","cheese","spicy food"];
var ALLOW_PRESETS = ["vegan","vegetarian","gluten-free","dairy-free","low carb","high protein"];

export { S, COURSES, DIET_PRESETS, DENY_PRESETS, ALLOW_PRESETS };
