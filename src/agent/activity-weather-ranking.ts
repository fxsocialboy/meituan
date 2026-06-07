import { type ActivityOption } from "../domain/itinerary.js";
import { type ActivityPlanningBias } from "./weather-activity-bias.js";

function isIndoorActivity(activity: ActivityOption): boolean {
  return activity.suitableFor.includes("indoor")
    || activity.ambienceTags.some((tag) => /indoor/u.test(tag))
    || /电影院|影剧院|博物馆|美术馆|商场|购物中心|艺术空间|文化艺术中心|KTV|ktv/u.test(activity.type);
}

function isOutdoorActivity(activity: ActivityOption): boolean {
  return activity.suitableFor.includes("outdoor")
    || activity.ambienceTags.some((tag) => /outdoor/u.test(tag))
    || /公园|风景名胜|citywalk|walk|户外/u.test(activity.type);
}

function scoreActivityForWeather(activity: ActivityOption, bias: ActivityPlanningBias): number {
  const indoor = isIndoorActivity(activity);
  const outdoor = isOutdoorActivity(activity);
  let score = 0;

  if (bias.mode === "favor_indoor") {
    if (indoor) {
      score += 20;
    }
    if (outdoor) {
      score -= bias.penalizeOutdoor ? 20 : 6;
    }
  }

  if (bias.mode === "favor_outdoor") {
    if (outdoor) {
      score += bias.promoteOutdoor ? 18 : 8;
    }
    if (indoor && !outdoor) {
      score -= 6;
    }
  }

  if (indoor && activity.bookingRequired) {
    score -= 1;
  }

  return score;
}

export function applyWeatherActivityBias(
  activities: ActivityOption[],
  bias: ActivityPlanningBias,
): ActivityOption[] {
  if (bias.mode === "neutral") {
    return activities;
  }

  return [...activities].sort((left, right) => {
    const scoreGap = scoreActivityForWeather(right, bias) - scoreActivityForWeather(left, bias);
    if (scoreGap !== 0) {
      return scoreGap;
    }

    return left.distanceKm - right.distanceKm;
  });
}
