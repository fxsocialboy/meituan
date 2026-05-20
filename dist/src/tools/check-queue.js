export function checkQueue(queueMinutes, queueRequired) {
    return {
        queueMinutes,
        queueRequired: queueRequired ?? queueMinutes > 0,
    };
}
