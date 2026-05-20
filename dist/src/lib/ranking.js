export function scoreDistance(distanceKm, maxDistanceKm) {
    if (distanceKm > maxDistanceKm) {
        return -50;
    }
    return Math.max(0, 30 - distanceKm * 5);
}
export function scoreQueue(queueMinutes) {
    return Math.max(0, 20 - queueMinutes / 2);
}
export function scoreDuration(totalMinutes, targetHours) {
    const targetMinutes = targetHours * 60;
    const gap = Math.abs(targetMinutes - totalMinutes);
    return Math.max(0, 30 - gap / 10);
}
export function sumScores(scores) {
    return scores.reduce((total, score) => total + score, 0);
}
