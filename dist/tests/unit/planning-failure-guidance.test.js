import { describe, expect, it } from "vitest";
import { formatNoFeasiblePlanGuidance, isNoFeasiblePlanError, } from "../../src/agent/planning-failure-guidance.js";
describe("planning failure guidance", () => {
    it("detects explicit no-feasible-plan planner failures", () => {
        expect(isNoFeasiblePlanError("No feasible nearby plan was available after tool-backed planning.")).toBe(true);
        expect(isNoFeasiblePlanError("no feasible plan")).toBe(true);
    });
    it("does not misclassify upstream or network failures", () => {
        expect(isNoFeasiblePlanError("LLM upstream temporarily unavailable (transient_network)")).toBe(false);
        expect(isNoFeasiblePlanError("fetch failed")).toBe(false);
    });
    it("formats readable retry guidance", () => {
        const guidance = formatNoFeasiblePlanGuidance().join("\n");
        expect(guidance).toContain("没有找到可稳定执行的附近方案");
        expect(guidance).toContain("时间窗口太紧");
        expect(guidance).toContain("扩大范围");
    });
});
