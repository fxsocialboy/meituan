import { getLifecycleAggregateByPlanId } from "../agent/plan-store.js";
import { getOutingProvider } from "../providers/index.js";
import { buildExecutionAction } from "./build-execution-action.js";
function buildAddonSuccessMessage(addon, merchantName, distanceKm) {
    if (addon === "flowers" && merchantName !== undefined && distanceKm !== undefined) {
        return `已安排在 ${merchantName}（约 ${distanceKm}km）订花，可按行程顺路取花`;
    }
    if (addon === "cake" && merchantName !== undefined && distanceKm !== undefined) {
        return `已安排在 ${merchantName}（约 ${distanceKm}km）预订蛋糕，可按行程顺路取货`;
    }
    return `已安排附加项：${addon}`;
}
function buildAddonFailureMessage(addon, merchantName, distanceKm) {
    if (addon === "flowers" && merchantName !== undefined && distanceKm !== undefined) {
        return `订花未安排成功：${merchantName}（约 ${distanceKm}km）`;
    }
    if (addon === "cake" && merchantName !== undefined && distanceKm !== undefined) {
        return `蛋糕预订未安排成功：${merchantName}（约 ${distanceKm}km）`;
    }
    return `附加项安排失败：${addon}`;
}
export async function orderAddon(planId, addon) {
    const provider = getOutingProvider();
    const executionConfig = await provider.getExecutionConfig(`order_addon:${addon}`);
    if (!executionConfig) {
        return buildExecutionAction({
            actionType: "order_addon",
            planId,
            success: false,
            skipped: true,
            blocking: false,
            retryable: false,
            outcomeCode: "skipped",
            degraded: false,
            failureReason: `No mock configuration exists for add-on ${addon}.`,
        });
    }
    const aggregate = getLifecycleAggregateByPlanId(planId);
    const location = aggregate?.intent?.request.location;
    const supportsMerchantLookup = addon === "flowers" || addon === "cake";
    const merchant = location && supportsMerchantLookup
        ? await provider.findAddOnMerchant({
            anchor: location,
            addon,
        })
        : undefined;
    const successMessage = buildAddonSuccessMessage(addon, merchant?.name, merchant?.distanceKm);
    const failureMessage = buildAddonFailureMessage(addon, merchant?.name, merchant?.distanceKm);
    const failureReason = !executionConfig.success && supportsMerchantLookup && location && !merchant
        ? `No nearby ${addon} merchant was found around ${location.displayName}.`
        : executionConfig.failureReason;
    return buildExecutionAction({
        actionType: "order_addon",
        planId,
        success: executionConfig.success,
        referenceId: merchant ? `${executionConfig.prefix}-${merchant.merchantId}` : `${executionConfig.prefix}-${addon}`,
        message: executionConfig.success ? successMessage : failureMessage,
        blocking: executionConfig.blocksReadyToGo,
        retryable: executionConfig.retryable,
        outcomeCode: executionConfig.success ? executionConfig.outcomeCode : "rejected",
        degraded: executionConfig.degradesPlan,
        failureReason,
    });
}
