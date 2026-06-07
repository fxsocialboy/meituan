export type ActivityDurationKind =
  | "ktv"
  | "movie"
  | "performance"
  | "museum_exhibition"
  | "playground_theme_park"
  | "aquarium_zoo_attraction"
  | "citywalk"
  | "arcade_mall_entertainment"
  | "sports"
  | "tea_house"
  | "park"
  | "workshop"
  | "cruise"
  | "generic_indoor"
  | "generic_outdoor";

export type ActivityDurationInput = {
  name?: string;
  type?: string;
  tags?: string[];
  suitableFor?: string[];
  ambienceTags?: string[];
  sourceText?: string;
};

export type ActivityDurationProfile = {
  kind: ActivityDurationKind;
  durationMinutes: number;
  defaultDurationMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  stretchable: boolean;
  reason: string;
};

const durationByKind: Record<
  ActivityDurationKind,
  {
    defaultDurationMinutes: number;
    minDurationMinutes: number;
    maxDurationMinutes: number;
    stretchable: boolean;
  }
> = {
  ktv: {
    defaultDurationMinutes: 180,
    minDurationMinutes: 120,
    maxDurationMinutes: 240,
    stretchable: true,
  },
  movie: {
    defaultDurationMinutes: 120,
    minDurationMinutes: 120,
    maxDurationMinutes: 130,
    stretchable: false,
  },
  performance: {
    defaultDurationMinutes: 120,
    minDurationMinutes: 105,
    maxDurationMinutes: 140,
    stretchable: false,
  },
  museum_exhibition: {
    defaultDurationMinutes: 105,
    minDurationMinutes: 90,
    maxDurationMinutes: 180,
    stretchable: true,
  },
  playground_theme_park: {
    defaultDurationMinutes: 120,
    minDurationMinutes: 90,
    maxDurationMinutes: 210,
    stretchable: true,
  },
  aquarium_zoo_attraction: {
    defaultDurationMinutes: 120,
    minDurationMinutes: 105,
    maxDurationMinutes: 210,
    stretchable: true,
  },
  citywalk: {
    defaultDurationMinutes: 120,
    minDurationMinutes: 90,
    maxDurationMinutes: 180,
    stretchable: true,
  },
  arcade_mall_entertainment: {
    defaultDurationMinutes: 105,
    minDurationMinutes: 90,
    maxDurationMinutes: 150,
    stretchable: true,
  },
  sports: {
    defaultDurationMinutes: 90,
    minDurationMinutes: 75,
    maxDurationMinutes: 150,
    stretchable: true,
  },
  tea_house: {
    defaultDurationMinutes: 75,
    minDurationMinutes: 60,
    maxDurationMinutes: 120,
    stretchable: true,
  },
  park: {
    defaultDurationMinutes: 75,
    minDurationMinutes: 60,
    maxDurationMinutes: 150,
    stretchable: true,
  },
  workshop: {
    defaultDurationMinutes: 105,
    minDurationMinutes: 90,
    maxDurationMinutes: 150,
    stretchable: true,
  },
  cruise: {
    defaultDurationMinutes: 90,
    minDurationMinutes: 75,
    maxDurationMinutes: 120,
    stretchable: false,
  },
  generic_indoor: {
    defaultDurationMinutes: 90,
    minDurationMinutes: 75,
    maxDurationMinutes: 120,
    stretchable: true,
  },
  generic_outdoor: {
    defaultDurationMinutes: 75,
    minDurationMinutes: 60,
    maxDurationMinutes: 120,
    stretchable: true,
  },
};

function buildSearchText(input: ActivityDurationInput): string {
  return [
    input.name,
    input.type,
    input.sourceText,
    ...(input.tags ?? []),
    ...(input.suitableFor ?? []),
    ...(input.ambienceTags ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function includesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

export function inferActivityKind(input: ActivityDurationInput): ActivityDurationKind {
  const text = buildSearchText(input);
  const indoorHint = includesAny(text, [/indoor/u, /rainy-day/u, /室内/u]);
  const outdoorHint = includesAny(text, [/outdoor/u, /open-air/u, /户外/u, /室外/u, /公园/u]);

  if (includesAny(text, [/\bktv\b/u, /唱歌/u, /歌城/u, /量贩/u, /包厢/u])) {
    return "ktv";
  }

  if (includesAny(text, [/movie/u, /cinema/u, /影院/u, /影城/u, /电影/u])) {
    return "movie";
  }

  if (includesAny(text, [/performance/u, /theatre/u, /theater/u, /剧场/u, /剧院/u, /演出/u])) {
    return "performance";
  }

  if (includesAny(text, [/museum/u, /gallery/u, /exhibition/u, /博物馆/u, /美术馆/u, /展览/u, /科技馆/u])) {
    return "museum_exhibition";
  }

  if (includesAny(text, [/playground/u, /theme_park/u, /water_park/u, /indoor_play/u, /亲子/u, /游乐/u, /乐园/u])) {
    return "playground_theme_park";
  }

  if (includesAny(text, [/aquarium/u, /zoo/u, /attraction/u, /海洋/u, /动物园/u])) {
    return "aquarium_zoo_attraction";
  }

  if (includesAny(text, [/citywalk/u, /\bwalk\b/u, /步行街/u, /老街/u, /散步/u, /逛街/u, /outdoor_sightseeing/u])) {
    return "citywalk";
  }

  if (includesAny(text, [/arcade/u, /电玩城/u, /游戏厅/u, /桌游/u, /mall/u, /shopping/u, /商场/u, /体验馆/u])) {
    return "arcade_mall_entertainment";
  }

  if (includesAny(text, [/sports/u, /sports_centre/u, /fitness_centre/u, /运动/u, /体育/u, /健身/u])) {
    return "sports";
  }

  if (includesAny(text, [/tea house/u, /teahouse/u, /tea_house/u, /茶馆/u, /茶室/u])) {
    return "tea_house";
  }

  if (includesAny(text, [/\bpark\b/u, /garden/u, /步道/u, /绿地/u, /公园/u])) {
    return "park";
  }

  if (includesAny(text, [/workshop/u, /陶艺/u, /手作/u, /体验课/u, /pottery/u])) {
    return "workshop";
  }

  if (includesAny(text, [/cruise/u, /游船/u, /游轮/u])) {
    return "cruise";
  }

  return indoorHint && !outdoorHint ? "generic_indoor" : "generic_outdoor";
}

export function inferActivityDurationProfile(input: ActivityDurationInput): ActivityDurationProfile {
  const kind = inferActivityKind(input);
  const profile = durationByKind[kind];
  return {
    kind,
    durationMinutes: profile.defaultDurationMinutes,
    defaultDurationMinutes: profile.defaultDurationMinutes,
    minDurationMinutes: profile.minDurationMinutes,
    maxDurationMinutes: profile.maxDurationMinutes,
    stretchable: profile.stretchable,
    reason: `duration profile: ${kind}`,
  };
}

export function inferActivityDurationMinutes(input: ActivityDurationInput): number {
  return inferActivityDurationProfile(input).durationMinutes;
}
