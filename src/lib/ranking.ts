export function scoreDistance(distanceKm: number, maxDistanceKm: number): number {
  if (distanceKm > maxDistanceKm) {
    return -50;
  }

  return Math.max(0, 30 - distanceKm * 5);
}

export function scoreQueue(queueMinutes: number): number {
  return Math.max(0, 20 - queueMinutes / 2);
}

export function scoreDuration(totalMinutes: number, targetHours: number): number {
  const targetMinutes = targetHours * 60;
  const gap = Math.abs(targetMinutes - totalMinutes);

  return Math.max(0, 30 - gap / 10);
}

export function sumScores(scores: number[]): number {
  return scores.reduce((total, score) => total + score, 0);
}
