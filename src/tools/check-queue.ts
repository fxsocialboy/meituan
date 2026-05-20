export function checkQueue(queueMinutes: number, queueRequired?: boolean) {
  return {
    queueMinutes,
    queueRequired: queueRequired ?? queueMinutes > 0,
  };
}
