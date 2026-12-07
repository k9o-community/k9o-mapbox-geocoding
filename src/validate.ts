/**
 * Input validation / sanitisation for mapbox-geocoding.
 * Anti-injection: validate all user-provided strings before URL use.
 */

export function sanitiseSearchQuery(search: string): string {
  return search.trim().replace(/[\x00-\x1F\x7F]/g, "").slice(0, 256);
}

export function validateDirectionsProfile(profile: string): string {
  const valid = new Set(["driving-traffic", "walking", "cycling"]);
  if (!valid.has(profile)) throw new Error(`mapbox-geocoding: unknown directions profile "${profile}".`);
  return profile;
}

/** Coordinate pair [lng, lat] — Mapbox order. */
export function validateCoord(coord: unknown, idx: number): [number, number] {
  if (
    !Array.isArray(coord) ||
    coord.length !== 2 ||
    typeof coord[0] !== "number" ||
    typeof coord[1] !== "number"
  ) {
    throw new Error(`mapbox-geocoding: coordinate at index ${idx} must be [lng, lat] numbers.`);
  }
  const [lng, lat] = coord as [number, number];
  if (lat < -90 || lat > 90) throw new Error(`mapbox-geocoding: lat ${lat} out of range.`);
  if (lng < -180 || lng > 180) throw new Error(`mapbox-geocoding: lng ${lng} out of range.`);
  return [lng, lat];
}
