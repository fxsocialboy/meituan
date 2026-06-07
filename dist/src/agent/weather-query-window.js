function addHoursToClock(clock, hours) {
    const [hour, minute] = clock.split(":").map(Number);
    const totalMinutes = hour * 60 + minute + hours * 60;
    const normalized = ((totalMinutes % (24 * 60)) + (24 * 60)) % (24 * 60);
    const nextHour = Math.floor(normalized / 60).toString().padStart(2, "0");
    const nextMinute = (normalized % 60).toString().padStart(2, "0");
    return `${nextHour}:${nextMinute}`;
}
function inferDayOffset(rawText) {
    return /明天|tomorrow/iu.test(rawText) ? 1 : 0;
}
function inferFallbackStart(rawText) {
    if (/晚上|今晚|今夜|evening|tonight/iu.test(rawText)) {
        return "19:00";
    }
    if (/中午|午饭|noon/iu.test(rawText)) {
        return "12:00";
    }
    if (/早上|上午|morning/iu.test(rawText)) {
        return "09:00";
    }
    if (/下午|afternoon/iu.test(rawText)) {
        return "14:00";
    }
    return undefined;
}
export function buildWeatherQueryWindow(intent) {
    const dayOffset = inferDayOffset(intent.request.rawText);
    const startTime = intent.request.preferredStartTime ?? inferFallbackStart(intent.request.rawText);
    const endTime = startTime && intent.request.durationHours !== undefined
        ? addHoursToClock(startTime, intent.request.durationHours)
        : undefined;
    const label = dayOffset === 1
        ? endTime
            ? `tomorrow ${startTime ?? "unknown"}-${endTime}`
            : "tomorrow"
        : endTime
            ? `today ${startTime ?? "unknown"}-${endTime}`
            : "today";
    return {
        dayOffset,
        startTime,
        endTime,
        label,
    };
}
