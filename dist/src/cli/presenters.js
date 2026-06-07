function joinChinese(items) {
    return items.filter(Boolean).join("  ");
}
function formatBudget(level) {
    switch (level) {
        case "low":
            return "预算偏低";
        case "medium":
            return "预算中等";
        case "high":
            return "预算较高";
    }
}
function formatWeather(preference) {
    switch (preference) {
        case "indoor":
            return "室内优先";
        case "outdoor":
            return "室外优先";
        case "flexible":
            return "天气灵活";
    }
}
function formatCelebration(type) {
    switch (type) {
        case "birthday":
            return "生日场景";
        case "anniversary":
            return "纪念日场景";
        case "none":
            return undefined;
    }
}
function formatOutingMode(mode) {
    switch (mode) {
        case "family":
            return "家庭";
        case "friends":
            return "朋友";
        case "couple":
            return "情侣";
        case "mixed_group":
            return "混合人群";
    }
}
function formatGroupSummary(intent) {
    const { adults, children, childAges } = intent.groupProfile;
    const parts = [`${adults} 位成人`];
    if (children > 0) {
        parts.push(`${children} 位小朋友`);
    }
    if (childAges.length > 0) {
        parts.push(`孩子年龄 ${childAges.join("/")} 岁`);
    }
    return `${formatOutingMode(intent.outingMode)}  ${parts.join("  ")}`;
}
function formatLocationAnchor(intent) {
    if (!intent.request.location) {
        return undefined;
    }
    const { displayName, provider, searchRadiusKm } = intent.request.location;
    return `检索锚点：${displayName}  半径 ${searchRadiusKm} 公里  provider ${provider}`;
}
function formatStepType(stepType) {
    switch (stepType) {
        case "activity":
            return "活动";
        case "meal":
            return "用餐";
        case "transit":
            return "转场";
        case "add_on":
            return "附加服务";
    }
}
function formatExecutionPolicy(step) {
    if (!step.executionPolicy && !step.failureImpact) {
        return undefined;
    }
    const policy = step.executionPolicy
        ? {
            required: "必须完成",
            recommended: "建议完成",
            optional: "可选",
        }[step.executionPolicy]
        : undefined;
    const impact = step.failureImpact
        ? {
            blocker: "失败会阻塞出发",
            degrade: "失败会影响体验",
            cosmetic: "失败影响较小",
        }[step.failureImpact]
        : undefined;
    return [policy, impact].filter(Boolean).join("；");
}
function translatePlanText(text) {
    let result = text;
    const directReplacements = [
        [/\bcouple outing\b/giu, "情侣出游"],
        [/\bfriends outing\b/giu, "朋友出游"],
        [/\bfamily outing\b/giu, "家庭出游"],
        [/\bmixed-group outing\b/giu, "混合人群出游"],
        [/\bmixed group outing\b/giu, "混合人群出游"],
        [/\bmedium budget\b/giu, "预算中等"],
        [/\blow budget\b/giu, "预算偏低"],
        [/\bhigh budget\b/giu, "预算较高"],
        [/\bindoor preference\b/giu, "室内优先"],
        [/\boutdoor preference\b/giu, "室外优先"],
        [/\bflexible weather plan\b/giu, "天气灵活"],
        [/\bshort transfer between play and meal\b/giu, "活动和用餐之间转场较短"],
        [/\bactivity slots are tightening\b/giu, "活动档期较紧"],
        [/\bbackup choice with lower execution risk\b/giu, "备选方案，执行风险更低"],
        [/\bbackup choice with similar fit\b/giu, "备选方案，整体适配度接近"],
        [/\bjoin queue or hold booking if needed\b/giu, "如有需要可先排队或占位"],
        [/\bsend share message after confirmation\b/giu, "确认后发送分享文案"],
        [/\bhold activity slot\b/giu, "保留活动名额"],
        [/\breserve dinner table\b/giu, "预订晚餐座位"],
        [/\bactivity booking is required\b/giu, "活动预订为必需项"],
        [/\bindoor date\b/giu, "室内约会"],
        [/\bquiet table\b/giu, "安静座位"],
        [/\bmovie\b/giu, "电影"],
        [/\bdinner\b/giu, "晚餐"],
        [/\bpost-meal walk-down\b/giu, "饭后轻松收尾"],
    ];
    for (const [pattern, replacement] of directReplacements) {
        result = result.replace(pattern, replacement);
    }
    result = result.replace(/\bcloudy weather keeps indoor and outdoor options flexible\b/giu, "多云天气下，室内和室外安排都比较灵活");
    result = result.replace(/\bTransit to\s+(.+)$/giu, "前往$1");
    result = result.replace(/\breserve\s+(.+)$/giu, "预订$1");
    result = result.replace(/\bbook\s+(.+)$/giu, "锁定$1");
    result = result.replace(/\bSecure a table for\s+(.+?)[.。]?$/giu, "提前确认$1的座位");
    result = result.replace(/\bKeep\s+(.+?)\s+as the confirmed first stop[.。]?$/giu, "将$1作为确认后的第一站");
    result = result.replace(/\bLock the activity booking for\s+(.+?)[.。]?$/giu, "提前锁定$1的场次或预订");
    result = result.replace(/\bIf activity booking pressure rises, pivot the outing step to\s+(.+?)[.。]?$/giu, "如果活动预订变紧张，可改去$1");
    result = result.replace(/\bLeave roughly\s+(\d+)\s+minutes between activity end and being seated for (?:dinner|晚餐)[.。]?/giu, "活动结束到入座用餐之间预留约$1分钟");
    result = result.replace(/\bleave\s+(\d+)\s+minutes for the transfer to (?:dinner|晚餐)/giu, "为前往用餐预留$1分钟转场时间");
    result = result.replace(/\b(\d+)\s+minute transfer\b/giu, "约$1分钟转场");
    return result.replace(/\s+·\s+/g, "  ").replace(/\s{2,}/g, " ").trim();
}
function formatPlanStep(step) {
    const noteParts = [
        step.travelMinutesFromPrevious ? `路程 ${step.travelMinutesFromPrevious} 分钟` : undefined,
        step.bufferBeforeMinutes ? `前置缓冲 ${step.bufferBeforeMinutes} 分钟` : undefined,
        step.bufferAfterMinutes ? `后置缓冲 ${step.bufferAfterMinutes} 分钟` : undefined,
        formatExecutionPolicy(step),
        step.notes[0] ? translatePlanText(step.notes[0]) : undefined,
    ].filter(Boolean);
    return `${step.startTime}-${step.endTime} ${formatStepType(step.stepType)}：${translatePlanText(step.targetName)}${noteParts.length ? `（${noteParts.join("；")}）` : ""}`;
}
function formatRisk(level) {
    switch (level) {
        case "low":
            return "低";
        case "medium":
            return "中";
        case "high":
            return "高";
    }
}
function formatExecutionStatus(status) {
    switch (status) {
        case "ready_to_go":
            return "现在可以直接出发。";
        case "partially_ready":
            return "核心行程已锁定，可出发但有轻微降级。";
        case "needs_attention":
            return "还有关键动作待处理，暂不建议直接出发。";
        case "failed":
            return "关键动作失败，当前方案未锁定成功。";
    }
}
function formatLifecycleState(state) {
    switch (state) {
        case "received":
            return "已收到需求";
        case "planned":
            return "已生成方案";
        case "selected":
            return "已选择方案";
        case "confirmed":
            return "已确认执行";
        case "booking_in_progress":
            return "正在锁定资源";
        case "booked":
            return "预订已完成";
        case "ready_to_go":
            return "已准备就绪";
        case "attention_needed":
            return "仍需处理关键事项";
        case "in_trip":
            return "行程进行中";
        case "consumed":
            return "行程已完成";
        case "evaluated":
            return "已记录反馈";
        case "failed":
            return "执行失败";
        case "cancelled":
            return "已取消";
    }
}
function formatLifecycleHeadline(aggregate) {
    if (aggregate.executionSummary?.readyToGo) {
        return aggregate.executionSummary.executionStatus === "partially_ready" ? "可出发，但有少量降级项" : "已准备就绪";
    }
    return formatLifecycleState(aggregate.lifecycleState);
}
function take(items, limit) {
    return items.filter(Boolean).slice(0, limit);
}
function formatSection(title, items, fallback) {
    const values = items.filter(Boolean);
    if (values.length === 0) {
        return fallback ? [title, `- ${fallback}`] : [];
    }
    return [title, ...values.map((item) => `- ${item}`)];
}
function formatAgendaTime(item) {
    if (item.startTimeLabel && item.endTimeLabel) {
        return `${item.startTimeLabel}-${item.endTimeLabel}`;
    }
    return item.startTimeLabel ?? item.endTimeLabel ?? "时间待定";
}
function formatAgendaItem(item) {
    const references = [
        item.requestId ? `request ${item.requestId}` : undefined,
        item.planId ? `plan ${item.planId}` : undefined,
    ].filter(Boolean);
    return `${formatAgendaTime(item)}｜${item.title}｜${item.statusLabel}${references.length ? `｜${references.join("  ")}` : ""}`;
}
export function formatPlanPresentation(intent, plans) {
    const preferenceSummary = [
        formatBudget(intent.request.budgetLevel),
        formatWeather(intent.request.weatherPreference),
        formatCelebration(intent.request.celebrationType),
        intent.request.mobilityNeeds.length ? `行动需求 ${joinChinese(intent.request.mobilityNeeds)}` : undefined,
        intent.groupProfile.dietaryNotes.length ? `饮食偏好 ${joinChinese(intent.groupProfile.dietaryNotes)}` : undefined,
    ].filter(Boolean);
    const header = [
        `已生成 ${plans.length} 条可执行方案，请求 ID：${intent.request.requestId}`,
        `${formatGroupSummary(intent)}  ${intent.request.preferredStartTime ?? "下午灵活出发"} 开始  ${intent.request.durationHours ? `${intent.request.durationHours} 小时` : "时长待确认"}  ${intent.request.maxDistanceKm} 公里内`,
        formatLocationAnchor(intent),
        preferenceSummary.length ? `偏好：${preferenceSummary.join("  ")}` : undefined,
    ].filter(Boolean);
    const renderedPlans = plans.map((plan, index) => {
        const label = index === 0 ? "方案 1（推荐）" : `方案 ${index + 1}（备选）`;
        const sections = [
            `${label}｜${plan.title}`,
            `planId：${plan.planId}`,
            `适配分 ${plan.suitabilityScore}  执行风险 ${formatRisk(plan.operationalRiskLevel)}  ${plan.reservationNeeded ? "建议先锁定预订" : "无需额外预订压力"}`,
            `理由：${translatePlanText(plan.rationale)}`,
            ...formatSection("行程安排", plan.steps.map(formatPlanStep)),
            ...formatSection("适配亮点", take(plan.fitSummary, 3).map(translatePlanText)),
            ...formatSection("确认后会自动推进", take(plan.executionPreview, 4).map(translatePlanText)),
            ...formatSection("出发前检查", take(plan.readyToGoChecklist, 3).map(translatePlanText)),
            ...formatSection("兜底策略", take(plan.fallbackStrategySummary, 2).map(translatePlanText)),
            plan.recommendedAddOns.length ? `推荐附加项：${joinChinese(plan.recommendedAddOns)}` : undefined,
            `确认命令：npm run dev -- confirm --plan-id ${plan.planId}`,
        ].filter(Boolean);
        return sections.join("\n");
    });
    return [...header, ...renderedPlans.flatMap((value) => ["", value])].join("\n").trim();
}
export function formatExecutionPresentation(summary) {
    const succeeded = summary.actions.filter((action) => action.status === "succeeded").map((action) => action.message);
    const formatFailedAction = (action) => {
        if (action.actionType === "order_addon" && action.message) {
            return action.failureReason && action.failureReason !== action.message
                ? `${action.message}：${action.failureReason}`
                : action.message;
        }
        return action.failureReason ?? action.message;
    };
    const failedBlocking = summary.actions
        .filter((action) => action.status === "failed" && action.blocking)
        .map(formatFailedAction);
    const failedNonBlocking = summary.actions
        .filter((action) => action.status === "failed" && !action.blocking)
        .map(formatFailedAction);
    const skipped = summary.actions.filter((action) => action.status === "skipped").map((action) => action.message);
    const departureSet = new Set(summary.departureAdvice);
    const nextSteps = summary.nextSteps.filter((step) => !departureSet.has(step));
    const lines = [
        formatExecutionStatus(summary.executionStatus),
        `方案 ID：${summary.planId}`,
        summary.selectedAddOns.length
            ? `附加项：${joinChinese(summary.selectedAddOns)}${summary.usedRecommendedAddOns ? "（已自动采用推荐项）" : ""}`
            : "附加项：未选择",
        `结果说明：${summary.outcomeMessage}`,
        ...formatSection("已完成动作", succeeded, "暂无成功动作"),
        ...formatSection("仍需处理", failedBlocking.length ? failedBlocking : summary.blockingIssues),
        ...formatSection("非阻塞降级项", failedNonBlocking.length ? failedNonBlocking : summary.degradedExperienceNotes),
        ...formatSection("已跳过动作", skipped),
        ...(!summary.readyToGo
            ? formatSection("恢复建议", [
                "当前方案还有未完成的关键步骤，建议先处理失败项后再决定是否按原计划出发。",
                "你也可以直接改时间、地点、人数或偏好，重新生成新方案。",
            ])
            : failedNonBlocking.length > 0
                ? formatSection("恢复建议", [
                    "主计划已经可以继续执行，失败项主要影响附加体验。",
                    "如果需要，也可以去掉失败的附加项后继续按主计划出发。",
                ])
                : []),
        ...(summary.restaurantBookingSummary
            ? [
                `餐厅预订信息：${summary.restaurantBookingSummary.venueName}，${summary.restaurantBookingSummary.mockArrivalTime} Mock 到店，${summary.restaurantBookingSummary.partySize} 人`,
                `到店提示：${summary.restaurantBookingSummary.arrivalHint}`,
            ]
            : []),
        ...(summary.movieTicketSummary
            ? [
                `电影票信息：${summary.movieTicketSummary.venueName}，${summary.movieTicketSummary.mockShowTime} Mock 场次，${summary.movieTicketSummary.ticketCount} 张票`,
                `到场提示：${summary.movieTicketSummary.arrivalHint}`,
            ]
            : []),
        ...(summary.performanceTicketSummary
            ? [
                `演出票务信息：${summary.performanceTicketSummary.venueName}，${summary.performanceTicketSummary.mockShowTime} Mock 开场，${summary.performanceTicketSummary.ticketCount} 张票`,
                `到场提示：${summary.performanceTicketSummary.arrivalHint}`,
            ]
            : []),
        ...(summary.venueVisitSummary
            ? [
                `参观预约信息：${summary.venueVisitSummary.venueName}，${summary.venueVisitSummary.mockEntryWindow} Mock 入场时段，${summary.venueVisitSummary.visitorCount} 人`,
                `入场提示：${summary.venueVisitSummary.entryHint}`,
            ]
            : []),
        ...(summary.ktvBookingSummary
            ? [
                `KTV预订信息：${summary.ktvBookingSummary.venueName}，${summary.ktvBookingSummary.mockRoomWindow} Mock 包厢时段，${summary.ktvBookingSummary.roomType}`,
                `人数提示：${summary.ktvBookingSummary.partySizeHint}`,
                `到店提示：${summary.ktvBookingSummary.arrivalHint}`,
            ]
            : []),
        ...formatSection("出发建议", summary.departureAdvice),
        ...formatSection("下一步", nextSteps),
        `分享文案：${summary.shareMessage}`,
    ].filter(Boolean);
    return lines.join("\n");
}
export function formatLifecyclePresentation(aggregate) {
    const activePlanId = aggregate.confirmedPlanId ?? aggregate.selectedPlanId;
    const activePlan = activePlanId ? aggregate.plans.find((plan) => plan.planId === activePlanId) : aggregate.plans[0];
    const latestEvent = aggregate.tripEvents.at(-1);
    const executionStatus = aggregate.executionSummary ? formatExecutionStatus(aggregate.executionSummary.executionStatus) : undefined;
    const feedbackSummary = aggregate.feedback ? `已评分 ${aggregate.feedback.overallRating}/5` : undefined;
    const lines = [
        `请求 ${aggregate.requestId}：${formatLifecycleHeadline(aggregate)}`,
        activePlan ? `当前方案：${activePlan.title}（${activePlan.planId}）` : undefined,
        executionStatus ? `出发状态：${executionStatus}` : undefined,
        aggregate.securedReservationRefs.length ? `已锁定资源：${joinChinese(aggregate.securedReservationRefs)}` : "已锁定资源：暂无",
        aggregate.fallbackReason ? `关注事项：${aggregate.fallbackReason}` : undefined,
        latestEvent ? `最近动态：${latestEvent.eventType}${latestEvent.note ? `（${latestEvent.note}）` : ""}` : undefined,
        feedbackSummary,
        ...(aggregate.executionSummary ? formatSection("执行摘要", take(aggregate.executionSummary.receiptSummary, 3)) : []),
        ...(aggregate.executionSummary ? formatSection("建议动作", take(aggregate.executionSummary.nextSteps, 3)) : []),
    ].filter(Boolean);
    return lines.join("\n");
}
export function formatAgendaPresentation(snapshot) {
    const greeting = snapshot.userContext?.displayName ? `${snapshot.userContext.displayName}，这是你今天的安排。` : "这是你今天的安排。";
    const lines = [
        greeting,
        ...formatSection("本地出游安排", snapshot.localItems.map(formatAgendaItem), "暂无"),
        ...formatSection("外部日程", snapshot.externalItems.map(formatAgendaItem), snapshot.externalSourceConfigured ? "暂无" : "未接入"),
        ...formatSection("说明", snapshot.notes),
    ];
    return lines.join("\n");
}
export function formatChatWelcome(hasActiveConversation) {
    return [
        "已检测到最近一次会话，你可以直接问状态怎么样我今天有什么安排、说确认，或重新输入一个新需求开始规划。",
        hasActiveConversation ? undefined : "直接输入你的出游需求即可开始，例如：今天下午想和朋友出去玩，别太远，室内一点。",
        "输入 help 查看帮助，输入 exit 退出。",
    ].filter(Boolean).join("\n");
}
export function formatChatHelp() {
    return [
        "你可以直接像聊天一样使用：",
        "- 输入一个新的出游需求：生成方案",
        "- 说“选第一个”或“选备选”：选择方案",
        "- 说“确认”或“确认，带 cake flowers”：执行方案",
        "- 说“状态怎么样”：查看当前状态",
        "- 说“我今天有什么安排”或“今日日程”：查看今天的 agenda",
        "- 说“我们出发了 / 我们到了 / 开始活动 / 开始吃饭 / 完成了”：记录行程进展",
        "- 说“这次 4 分，餐厅不错但排队有点久”：记录反馈",
        "- 说“restart”：清空当前会话指针",
        "- 说“exit”：退出对话模式",
    ].join("\n");
}
function formatClarificationField(field) {
    switch (field) {
        case "outing_mode":
            return "同行人类型";
        case "group_size":
            return "人数";
        case "children_ages":
            return "孩子年龄";
        case "start_time":
            return "开始时间";
        case "duration":
            return "时长";
        case "preferences":
            return "主要偏好";
        case "location":
            return "地点";
    }
}
export function formatClarificationQuestion(question, missingFields) {
    const summary = missingFields.length ? `还缺：${joinChinese(missingFields.map(formatClarificationField))}` : undefined;
    return [question, summary, "补充一句就行，我会接着往下规划。"].filter(Boolean).join("\n");
}
export function formatSelectionAcknowledgement(plan, ordinal) {
    return [
        ordinal ? `已选中方案 ${ordinal}：${plan.title}` : `已选中方案：${plan.title}`,
        `planId：${plan.planId}`,
        "如果你想顺路买蛋糕或订花，也可以直接说：确认，带 cake flowers。",
    ].join("\n");
}
export function formatNoActiveConversation() {
    return "当前没有活动中的会话。请先直接输入一个新的出游需求。";
}
