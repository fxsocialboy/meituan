import { describe, expect, it } from "vitest";
import { applyWeatherActivityBias } from "./activity-weather-ranking.js";
function buildActivity(partial) {
    return {
        activityId: partial.activityId,
        name: partial.name,
        type: partial.type,
        suitableFor: partial.suitableFor ?? [],
        durationMinutes: partial.durationMinutes ?? 90,
        distanceKm: partial.distanceKm ?? 0.5,
        coordinates: partial.coordinates ?? { lat: 31.0, lng: 121.0 },
        bookingRequired: partial.bookingRequired ?? false,
        ambienceTags: partial.ambienceTags ?? [],
        ageSuitabilityTags: partial.ageSuitabilityTags ?? [],
        backupTargetIds: partial.backupTargetIds ?? [],
        providerMetadata: partial.providerMetadata,
        address: partial.address,
        city: partial.city,
        district: partial.district,
        country: partial.country,
    };
}
describe("applyWeatherActivityBias", () => {
    const indoorCinema = buildActivity({
        activityId: "cinema",
        name: "Indoor Cinema",
        type: "体育休闲服务;影剧院;电影院",
        suitableFor: ["indoor", "couple"],
        distanceKm: 0.8,
    });
    const outdoorPark = buildActivity({
        activityId: "park",
        name: "Outdoor Park",
        type: "风景名胜;公园广场;公园",
        suitableFor: ["outdoor", "friends"],
        distanceKm: 0.2,
    });
    it("promotes indoor activities under indoor bias", () => {
        const ranked = applyWeatherActivityBias([outdoorPark, indoorCinema], {
            mode: "favor_indoor",
            penalizeOutdoor: true,
            promoteOutdoor: false,
            explicitPreferenceApplied: false,
            reason: "rainy weather favors indoor planning",
        });
        expect(ranked[0].activityId).toBe("cinema");
    });
    it("promotes outdoor activities under outdoor bias", () => {
        const ranked = applyWeatherActivityBias([indoorCinema, outdoorPark], {
            mode: "favor_outdoor",
            penalizeOutdoor: false,
            promoteOutdoor: true,
            explicitPreferenceApplied: false,
            reason: "pleasant sunny weather supports outdoor planning",
        });
        expect(ranked[0].activityId).toBe("park");
    });
    it("keeps order unchanged under neutral bias", () => {
        const ranked = applyWeatherActivityBias([indoorCinema, outdoorPark], {
            mode: "neutral",
            penalizeOutdoor: false,
            promoteOutdoor: false,
            explicitPreferenceApplied: false,
            reason: "weather signal is unclear, keep planning flexible",
        });
        expect(ranked.map((item) => item.activityId)).toEqual(["cinema", "park"]);
    });
});
