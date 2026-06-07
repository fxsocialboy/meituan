export function resolveActivityPlanningBias(explicitPreference, weatherContext) {
    if (explicitPreference === "indoor") {
        return {
            mode: "favor_indoor",
            penalizeOutdoor: true,
            promoteOutdoor: false,
            explicitPreferenceApplied: true,
            reason: "explicit indoor preference overrides automatic weather bias",
        };
    }
    if (explicitPreference === "outdoor") {
        return {
            mode: "favor_outdoor",
            penalizeOutdoor: false,
            promoteOutdoor: true,
            explicitPreferenceApplied: true,
            reason: "explicit outdoor preference overrides automatic weather bias",
        };
    }
    if (!weatherContext) {
        return {
            mode: "neutral",
            penalizeOutdoor: false,
            promoteOutdoor: false,
            explicitPreferenceApplied: false,
            reason: "weather context unavailable, keep activity planning neutral",
        };
    }
    if (weatherContext.weatherPlanningBias === "indoor") {
        return {
            mode: "favor_indoor",
            penalizeOutdoor: true,
            promoteOutdoor: false,
            explicitPreferenceApplied: false,
            reason: weatherContext.summary,
        };
    }
    if (weatherContext.weatherPlanningBias === "outdoor") {
        return {
            mode: "favor_outdoor",
            penalizeOutdoor: false,
            promoteOutdoor: true,
            explicitPreferenceApplied: false,
            reason: weatherContext.summary,
        };
    }
    return {
        mode: "neutral",
        penalizeOutdoor: false,
        promoteOutdoor: false,
        explicitPreferenceApplied: false,
        reason: weatherContext.summary,
    };
}
