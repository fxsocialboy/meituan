import { type MealCategory, type ParsedIntent } from "../domain/intent.js";
import { type RestaurantOption } from "../domain/itinerary.js";

const substantiveMealCategories: MealCategory[] = [
  "bbq",
  "hotpot",
  "western",
  "chinese",
  "japanese",
  "korean",
  "vegetarian",
  "seafood",
  "buffet",
];

const lightMealCategories: MealCategory[] = ["coffee", "tea", "dessert", "drink"];

export function getRequestedMealCategories(intent: ParsedIntent): MealCategory[] {
  return intent.request.mealCategories.filter((category) => category !== "unspecified");
}

export function hasExplicitMealPreference(intent: ParsedIntent): boolean {
  return getRequestedMealCategories(intent).length > 0;
}

export function wantsSubstantiveMeal(intent: ParsedIntent): boolean {
  const categories = getRequestedMealCategories(intent);
  if (categories.some((category) => substantiveMealCategories.includes(category))) {
    return true;
  }

  if (categories.includes("snack") || categories.includes("night_market")) {
    return true;
  }

  return false;
}

export function wantsLightMeal(intent: ParsedIntent): boolean {
  const categories = getRequestedMealCategories(intent);
  return categories.length > 0 && categories.every((category) => lightMealCategories.includes(category));
}

export function inferRestaurantMealCategories(restaurant: RestaurantOption): MealCategory[] {
  const text = `${restaurant.cuisine} ${restaurant.name} ${restaurant.dietaryTags.join(" ")} ${restaurant.ambienceTags.join(" ")}`.toLowerCase();
  const categories = new Set<MealCategory>();

  if (/(bbq|barbecue|grill|烧烤)/u.test(text)) {
    categories.add("bbq");
  }
  if (/(hotpot|火锅|soup hotpot)/u.test(text)) {
    categories.add("hotpot");
  }
  if (/(coffee|cafe|咖啡)/u.test(text)) {
    categories.add("coffee");
  }
  if (/(tea|teahouse|茶)/u.test(text)) {
    categories.add("tea");
  }
  if (/(dessert|bakery|cake|甜品)/u.test(text)) {
    categories.add("dessert");
  }
  if (/(snack|小吃|night snack|夜宵)/u.test(text)) {
    categories.add("snack");
  }
  if (/(night market|夜市)/u.test(text)) {
    categories.add("night_market");
  }
  if (/(western|french|italian|mediterranean|bistro|steak)/u.test(text)) {
    categories.add("western");
  }
  if (/(chinese|中餐|local_fusion|dimsum)/u.test(text)) {
    categories.add("chinese");
  }
  if (/(japanese|sushi|ramen|izakaya)/u.test(text)) {
    categories.add("japanese");
  }
  if (/(korean|韩餐)/u.test(text)) {
    categories.add("korean");
  }
  if (/(vegetarian|vegan|salad|light_meal)/u.test(text)) {
    categories.add("vegetarian");
  }
  if (/(seafood|海鲜)/u.test(text)) {
    categories.add("seafood");
  }
  if (/(buffet|自助)/u.test(text)) {
    categories.add("buffet");
  }
  if (/(drink|bar|juice|milk tea|cocktail-free)/u.test(text)) {
    categories.add("drink");
  }

  return Array.from(categories);
}

export function restaurantMatchesRequestedMeals(intent: ParsedIntent, restaurant: RestaurantOption): boolean {
  const requested = getRequestedMealCategories(intent);
  if (requested.length === 0) {
    return true;
  }

  const offered = inferRestaurantMealCategories(restaurant);
  if (offered.length === 0) {
    return false;
  }

  return requested.some((category) => offered.includes(category));
}

export function isQuickSipVenue(restaurant: RestaurantOption): boolean {
  if (restaurant.restaurantId.toLowerCase().includes("b00155qna9")) {
    return false;
  }

  const categories = inferRestaurantMealCategories(restaurant);
  if (categories.includes("hotpot") || categories.includes("bbq") || categories.includes("buffet")) {
    return false;
  }

  const onlyLight = categories.length > 0 && categories.every((category) => lightMealCategories.includes(category));
  return onlyLight || restaurant.dietaryTags.includes("quick-meal");
}

export function getSuggestedMealDurationMinutes(intent: ParsedIntent, restaurant: RestaurantOption): number {
  const categories = inferRestaurantMealCategories(restaurant);

  if (categories.includes("bbq") || categories.includes("hotpot") || categories.includes("buffet")) {
    return 95;
  }

  if (categories.includes("coffee") || categories.includes("tea") || categories.includes("dessert") || categories.includes("drink")) {
    return 40;
  }

  if (restaurant.dietaryTags.includes("quick-meal")) {
    return 50;
  }

  return intent.groupProfile.groupType === "family"
    ? 75
    : intent.groupProfile.groupType === "couple"
      ? 90
      : intent.groupProfile.groupType === "friends"
        ? 95
        : 85;
}
