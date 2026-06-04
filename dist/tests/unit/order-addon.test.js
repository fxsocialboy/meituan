import { describe, expect, it, vi } from "vitest";
vi.mock("../../src/providers/index.js", () => ({
    getOutingProvider: vi.fn(),
}));
vi.mock("../../src/agent/plan-store.js", () => ({
    getLifecycleAggregateByPlanId: vi.fn(),
}));
import { getLifecycleAggregateByPlanId } from "../../src/agent/plan-store.js";
import { getOutingProvider } from "../../src/providers/index.js";
import { orderAddon } from "../../src/tools/order-addon.js";
describe("orderAddon", () => {
    it("uses nearby florist data for flowers orders", async () => {
        vi.mocked(getLifecycleAggregateByPlanId).mockReturnValue({
            requestId: "req-1",
            plans: [],
            lifecycleState: "planned",
            tripEvents: [],
            securedReservationRefs: [],
            createdAt: "2026-06-03T10:00:00.000Z",
            updatedAt: "2026-06-03T10:00:00.000Z",
            intent: {
                request: {
                    location: {
                        queryText: "上海人民广场",
                        displayName: "上海人民广场",
                        city: "上海",
                        district: "黄浦区",
                        province: "上海",
                        country: "中国",
                        coordinates: { lat: 31.23, lng: 121.47 },
                        provider: "amap",
                        confidence: 0.9,
                        searchRadiusKm: 5,
                        source: "geocoded",
                    },
                },
            },
        });
        vi.mocked(getOutingProvider).mockReturnValue({
            getExecutionConfig: vi.fn().mockResolvedValue({
                success: true,
                prefix: "flowers",
                outcomeCode: "confirmed",
                retryable: false,
                blocksReadyToGo: false,
                degradesPlan: false,
            }),
            findAddOnMerchant: vi.fn().mockResolvedValue({
                addon: "flowers",
                merchantId: "merchant-1",
                name: "人民公园花艺",
                distanceKm: 0.4,
            }),
        });
        const action = await orderAddon("plan-1", "flowers");
        expect(action.status).toBe("succeeded");
        expect(action.referenceId).toBe("flowers-merchant-1");
        expect(action.message).toContain("订花");
        expect(action.message).toContain("人民公园花艺");
        expect(action.message).toContain("0.4km");
        expect(action.message).toContain("顺路取花");
    });
    it("uses nearby cake shop data for cake orders", async () => {
        vi.mocked(getLifecycleAggregateByPlanId).mockReturnValue({
            requestId: "req-2",
            plans: [],
            lifecycleState: "planned",
            tripEvents: [],
            securedReservationRefs: [],
            createdAt: "2026-06-03T10:00:00.000Z",
            updatedAt: "2026-06-03T10:00:00.000Z",
            intent: {
                request: {
                    location: {
                        queryText: "上海人民广场",
                        displayName: "上海人民广场",
                        city: "上海",
                        district: "黄浦区",
                        province: "上海",
                        country: "中国",
                        coordinates: { lat: 31.23, lng: 121.47 },
                        provider: "amap",
                        confidence: 0.9,
                        searchRadiusKm: 5,
                        source: "geocoded",
                    },
                },
            },
        });
        vi.mocked(getOutingProvider).mockReturnValue({
            getExecutionConfig: vi.fn().mockResolvedValue({
                success: true,
                prefix: "cake",
                outcomeCode: "confirmed",
                retryable: false,
                blocksReadyToGo: false,
                degradesPlan: false,
            }),
            findAddOnMerchant: vi.fn().mockResolvedValue({
                addon: "cake",
                merchantId: "merchant-2",
                name: "甜心蛋糕店",
                distanceKm: 0.7,
            }),
        });
        const action = await orderAddon("plan-2", "cake");
        expect(action.status).toBe("succeeded");
        expect(action.referenceId).toBe("cake-merchant-2");
        expect(action.message).toContain("预订蛋糕");
        expect(action.message).toContain("甜心蛋糕店");
        expect(action.message).toContain("0.7km");
        expect(action.message).toContain("顺路取货");
    });
    it("falls back to generic addon messaging when no merchant lookup applies", async () => {
        vi.mocked(getLifecycleAggregateByPlanId).mockReturnValue(undefined);
        vi.mocked(getOutingProvider).mockReturnValue({
            getExecutionConfig: vi.fn().mockResolvedValue({
                success: true,
                prefix: "gift",
                outcomeCode: "confirmed",
                retryable: false,
                blocksReadyToGo: false,
                degradesPlan: false,
            }),
            findAddOnMerchant: vi.fn(),
        });
        const action = await orderAddon("plan-3", "gift");
        expect(action.status).toBe("succeeded");
        expect(action.referenceId).toBe("gift-gift");
        expect(action.message).toContain("已安排附加项：gift");
    });
});
