import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/agent/llm-client.js", () => ({
    callLlm: vi.fn(),
}));
vi.mock("../../src/providers/index.js", () => ({
    getOutingProvider: vi.fn(() => ({
        resolveLocation: vi.fn(async ({ queryText }) => {
            if (/Shanghai Jiao Tong University Minhang campus/i.test(queryText)) {
                return {
                    queryText,
                    displayName: "Blue Harbor, Beijing",
                    city: "Beijing",
                    district: "Chaoyang",
                    province: "Beijing",
                    country: "China",
                    coordinates: { lat: 39.9219, lng: 116.4741 },
                    provider: "mock",
                    confidence: 0.95,
                    searchRadiusKm: 5,
                    source: "geocoded",
                };
            }
            return {
                queryText,
                displayName: queryText,
                city: "Beijing",
                district: "Haidian",
                province: "Beijing",
                country: "China",
                coordinates: { lat: 39.9854, lng: 116.3055 },
                provider: "mock",
                confidence: 0.95,
                searchRadiusKm: 5,
                source: "geocoded",
            };
        }),
    })),
}));
vi.mock("../../src/agent/agenda-service.js", () => ({
    getAgendaPlanningContext: vi.fn(async () => ({
        timezone: undefined,
        busyWindows: [],
        hasReliableAgendaSource: false,
    })),
}));
import { callLlm } from "../../src/agent/llm-client.js";
import { parseIntent } from "../../src/tools/parse-intent.js";
const mockedCallLlm = vi.mocked(callLlm);
describe("parseIntent phase 2 protections", () => {
    it("flags obvious cross-city location mismatches instead of planning in the wrong city", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "couple",
                outingMode: "couple",
                groupType: "couple",
                adults: 2,
                children: 0,
                childAges: [],
                dietaryNotes: [],
                socialNotes: [],
                locationText: "Shanghai Jiao Tong University Minhang campus",
                budgetLevel: "medium",
                weatherPreference: "flexible",
                celebrationType: "none",
                mobilityNeeds: [],
                preferredStartTime: "19:00",
                durationHours: 2,
                maxDistanceKm: 5,
                keywords: ["walk"],
                optionalAddOns: [],
                hardConstraints: [],
                softPreferences: [],
                mealCategories: ["bbq"],
                activityCategories: ["walk"],
                planStructurePreference: "activity_then_meal",
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("Tonight at 7pm for 2 hours, couple outing near Shanghai Jiao Tong University Minhang campus, walk first then dinner");
        expect(intent.needsReview).toBe(true);
        expect(intent.request.location).toBeUndefined();
        expect(intent.clarification?.missingFields).toContain("location");
    });
    it("removes inferred stroller-friendly when the user never explicitly asked for stroller access", async () => {
        mockedCallLlm.mockReset();
        mockedCallLlm.mockResolvedValueOnce({
            text: JSON.stringify({
                scenarioHint: "family",
                outingMode: "family",
                groupType: "family",
                adults: 2,
                children: 1,
                childAges: [5],
                dietaryNotes: [],
                socialNotes: [],
                locationText: "Beijing Haidian",
                budgetLevel: "medium",
                weatherPreference: "indoor",
                celebrationType: "none",
                mobilityNeeds: ["stroller-friendly"],
                preferredStartTime: "14:00",
                durationHours: 4,
                maxDistanceKm: 5,
                keywords: ["family"],
                optionalAddOns: [],
                hardConstraints: [],
                softPreferences: [],
                mealCategories: ["unspecified"],
                activityCategories: ["indoor_play"],
                planStructurePreference: "activity_then_meal",
                needsReview: false,
                clarificationQuestion: "",
                clarificationMissingFields: [],
            }),
            stopReason: "end_turn",
            content: [],
        });
        const intent = await parseIntent("This afternoon we want an indoor family outing near Beijing Haidian for 4 hours, child is 5 years old, play first then eat");
        expect(intent.request.mobilityNeeds).toEqual([]);
    });
});
