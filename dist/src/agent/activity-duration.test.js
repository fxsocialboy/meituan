import { describe, expect, it } from "vitest";
import { inferActivityDurationProfile } from "./activity-duration.js";
describe("inferActivityDurationProfile", () => {
    it("assigns movie venues a full screening block", () => {
        const profile = inferActivityDurationProfile({
            name: "Moonbeam Cinema",
            type: "cinema",
            sourceText: "movie cinema 影院",
        });
        expect(profile.kind).toBe("movie");
        expect(profile.durationMinutes).toBe(120);
        expect(profile.defaultDurationMinutes).toBe(120);
        expect(profile.minDurationMinutes).toBe(120);
        expect(profile.maxDurationMinutes).toBe(130);
        expect(profile.stretchable).toBe(false);
    });
    it("treats ktv as a long activity", () => {
        const profile = inferActivityDurationProfile({
            name: "Party Box KTV",
            type: "KTV",
            sourceText: "ktv 唱歌 包厢",
        });
        expect(profile.kind).toBe("ktv");
        expect(profile.durationMinutes).toBe(180);
        expect(profile.minDurationMinutes).toBe(120);
        expect(profile.maxDurationMinutes).toBe(240);
        expect(profile.stretchable).toBe(true);
    });
    it("distinguishes citywalk from a short park stop", () => {
        const citywalk = inferActivityDurationProfile({
            name: "Old Street Citywalk",
            type: "citywalk",
            sourceText: "citywalk 散步 老街",
        });
        const park = inferActivityDurationProfile({
            name: "Riverside Park",
            type: "park",
            sourceText: "park 公园 绿地",
        });
        expect(citywalk.kind).toBe("citywalk");
        expect(citywalk.durationMinutes).toBe(120);
        expect(citywalk.minDurationMinutes).toBe(90);
        expect(citywalk.maxDurationMinutes).toBe(180);
        expect(park.kind).toBe("park");
        expect(park.durationMinutes).toBe(75);
    });
    it("maps museums and galleries to a medium-long visit", () => {
        const profile = inferActivityDurationProfile({
            name: "City Memory Museum",
            type: "museum",
            sourceText: "museum gallery 展览",
        });
        expect(profile.kind).toBe("museum_exhibition");
        expect(profile.durationMinutes).toBe(105);
        expect(profile.stretchable).toBe(true);
        expect(profile.maxDurationMinutes).toBe(180);
    });
    it("falls back to generic indoor and outdoor profiles", () => {
        const indoor = inferActivityDurationProfile({
            name: "Quiet Reading Room",
            type: "library",
            tags: ["indoor", "accessible"],
        });
        const outdoor = inferActivityDurationProfile({
            name: "Riverfront Plaza",
            type: "activity",
            sourceText: "outdoor open-air plaza",
        });
        expect(indoor.kind).toBe("generic_indoor");
        expect(indoor.durationMinutes).toBe(90);
        expect(outdoor.kind).toBe("generic_outdoor");
        expect(outdoor.durationMinutes).toBe(75);
    });
});
