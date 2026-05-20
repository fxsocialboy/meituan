import type { GeoPoint } from "../domain/intent.js";

const EARTH_RADIUS_KM = 6371;

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function haversineDistanceKm(left: GeoPoint, right: GeoPoint): number {
  const latDelta = toRadians(right.lat - left.lat);
  const lngDelta = toRadians(right.lng - left.lng);
  const leftLat = toRadians(left.lat);
  const rightLat = toRadians(right.lat);

  const a = Math.sin(latDelta / 2) ** 2
    + Math.cos(leftLat) * Math.cos(rightLat) * Math.sin(lngDelta / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function roundDistanceKm(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatLngLat(point: GeoPoint): string {
  return `${point.lng.toFixed(6)},${point.lat.toFixed(6)}`;
}

export function estimateTravelMinutesKm(distanceKm: number, mode: "walk" | "taxi" | "flexible" = "flexible"): number {
  const speedKmPerHour = mode === "walk" ? 4.6 : mode === "taxi" ? 24 : 12;
  const baseMinutes = (distanceKm / speedKmPerHour) * 60;
  const overhead = mode === "walk" ? 4 : mode === "taxi" ? 6 : 5;
  return clamp(Math.round(baseMinutes + overhead), 8, 45);
}

export function estimateTravelMinutesBetweenPoints(
  left: GeoPoint,
  right: GeoPoint,
  mode: "walk" | "taxi" | "flexible" = "flexible",
): number {
  return estimateTravelMinutesKm(haversineDistanceKm(left, right), mode);
}

export function looksChineseLocation(input: string): boolean {
  return /[㐀-鿿]/u.test(input) || /(中国|北京|上海|广州|深圳|杭州|成都|重庆|天津|苏州|南京|西安|武汉|海淀|朝阳|浦东|徐汇)/u.test(input);
}

export function parseCoordinateQuery(input: string): GeoPoint | undefined {
  const match = input.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/u);
  if (!match) {
    return undefined;
  }

  const first = Number(match[1]);
  const second = Number(match[2]);
  if (!Number.isFinite(first) || !Number.isFinite(second)) {
    return undefined;
  }

  if (Math.abs(first) <= 90 && Math.abs(second) <= 180) {
    return { lat: first, lng: second };
  }

  if (Math.abs(first) <= 180 && Math.abs(second) <= 90) {
    return { lat: second, lng: first };
  }

  return undefined;
}
