import { CityKey } from '../types';

/**
 * Pure, testable spatial & mapping utilities shared across Worthwhile map
 * components, routing, geocoding, and Phase 3A regression tests.
 */

export interface LngLatTuple {
  lng: number;
  lat: number;
}

/**
 * Validates geographic latitude/longitude coordinates.
 * Rejects NaN, Infinity, null/undefined, and out-of-range coordinates.
 */
export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

/**
 * Validates a GeoJSON LineString coordinate array ([lng, lat][]).
 * Guarantees at least 2 valid finite [lng, lat] pairs.
 */
export function isValidRouteCoordinates(
  coords: unknown
): coords is [number, number][] {
  if (!Array.isArray(coords) || coords.length < 2) return false;
  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    if (!Array.isArray(pt) || pt.length < 2) return false;
    const [lng, lat] = pt;
    if (!isValidLatLng(lat, lng)) return false;
  }
  return true;
}

/**
 * Converts a [lat, lng] pair (used in legacy city data tuples) to MapLibre [lng, lat] order.
 */
export function toLngLat(lat: number, lng: number): [number, number] {
  return [lng, lat];
}

/**
 * Great-circle (haversine) straight-line distance in kilometers.
 */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (!isValidLatLng(lat1, lon1) || !isValidLatLng(lat2, lon2)) return 0;
  const p = Math.PI / 180;
  const a =
    0.5 -
    Math.cos((lat2 - lat1) * p) / 2 +
    (Math.cos(lat1 * p) * Math.cos(lat2 * p) * (1 - Math.cos((lon2 - lon1) * p))) / 2;
  const clamped = Math.max(0, Math.min(1, a));
  return +(12742 * Math.asin(Math.sqrt(clamped))).toFixed(1);
}

/**
 * Unrounded great-circle distance in integer meters (for endpoint snapping checks).
 */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (!isValidLatLng(lat1, lon1) || !isValidLatLng(lat2, lon2)) return 0;
  const p = Math.PI / 180;
  const a =
    0.5 -
    Math.cos((lat2 - lat1) * p) / 2 +
    (Math.cos(lat1 * p) * Math.cos(lat2 * p) * (1 - Math.cos((lon2 - lon1) * p))) / 2;
  const clamped = Math.max(0, Math.min(1, a));
  return Math.round(12742000 * Math.asin(Math.sqrt(clamped)));
}

/**
 * Builds a deterministic route cache key including routing profile.
 */
export function buildRouteCacheKey(
  fromLng: number,
  fromLat: number,
  toLng: number,
  toLat: number,
  profile: string = 'driving'
): string {
  const cleanProfile = (profile || 'driving').toLowerCase().trim();
  return `${cleanProfile}:${fromLng.toFixed(4)},${fromLat.toFixed(4)}_${toLng.toFixed(4)},${toLat.toFixed(4)}`;
}

/**
 * Returns true when two coordinates are effectively identical (within ~11 meters).
 */
export function isSameCoordinate(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  epsilon = 0.0001
): boolean {
  if (!isValidLatLng(lat1, lng1) || !isValidLatLng(lat2, lng2)) return false;
  return Math.abs(lat1 - lat2) < epsilon && Math.abs(lng1 - lng2) < epsilon;
}

/**
 * Compact rent label formatter used in map pills (no hardcoded prices).
 */
export function formatCompactRent(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '—';
  if (amount >= 1000) {
    const k = amount / 1000;
    const rounded = Math.round(k * 10) / 10;
    const formatted = Number.isInteger(rounded) ? Math.round(rounded) : Number(rounded.toFixed(1));
    return `₹${formatted}k`;
  }
  return `₹${Math.round(amount)}`;
}

/**
 * Metropolitan search metadata: aliases, primary search hint, and max allowed radius (km)
 * so geocoding results remain scoped to the selected Indian metro area.
 */
export interface CityGeocodingMeta {
  searchHint: string;
  aliases: string[];
  maxRadiusKm: number;
  viewboxDeltaLat: number;
  viewboxDeltaLng: number;
}

export const CITY_GEOCODING_META: Record<CityKey, CityGeocodingMeta> = {
  blr: {
    searchHint: 'Bengaluru',
    aliases: ['bengaluru', 'bangalore', 'karnataka', 'whitefield', 'electronic city', 'manyata'],
    maxRadiusKm: 60,
    viewboxDeltaLat: 0.48,
    viewboxDeltaLng: 0.48,
  },
  ncr: {
    searchHint: 'Delhi NCR',
    aliases: [
      'delhi',
      'new delhi',
      'gurugram',
      'gurgaon',
      'noida',
      'greater noida',
      'faridabad',
      'ghaziabad',
      'haryana',
      'uttar pradesh',
    ],
    maxRadiusKm: 85,
    viewboxDeltaLat: 0.65,
    viewboxDeltaLng: 0.72,
  },
  bom: {
    searchHint: 'Mumbai',
    aliases: ['mumbai', 'navi mumbai', 'thane', 'bombay', 'bkc', 'andheri', 'maharashtra'],
    maxRadiusKm: 70,
    viewboxDeltaLat: 0.55,
    viewboxDeltaLng: 0.48,
  },
  pun: {
    searchHint: 'Pune',
    aliases: ['pune', 'pimpri', 'chinchwad', 'hinjewadi', 'kharadi', 'maharashtra'],
    maxRadiusKm: 55,
    viewboxDeltaLat: 0.42,
    viewboxDeltaLng: 0.42,
  },
  hyd: {
    searchHint: 'Hyderabad',
    aliases: ['hyderabad', 'secunderabad', 'gachibowli', 'hitech', 'madhapur', 'telangana'],
    maxRadiusKm: 55,
    viewboxDeltaLat: 0.45,
    viewboxDeltaLng: 0.45,
  },
  che: {
    searchHint: 'Chennai',
    aliases: ['chennai', 'madras', 'omr', 'sholinganallur', 'guindy', 'tamil nadu'],
    maxRadiusKm: 55,
    viewboxDeltaLat: 0.45,
    viewboxDeltaLng: 0.42,
  },
};

export function getCityGeocodingMeta(cityKey: CityKey): CityGeocodingMeta {
  return CITY_GEOCODING_META[cityKey] || CITY_GEOCODING_META.blr;
}

/**
 * Checks if a coordinate falls within the reasonable metropolitan radius of a city center.
 */
export function isWithinCityRadius(
  lat: number,
  lng: number,
  cityCenterLat: number,
  cityCenterLng: number,
  maxRadiusKm: number
): boolean {
  if (!isValidLatLng(lat, lng) || !isValidLatLng(cityCenterLat, cityCenterLng)) return false;
  return haversineKm(lat, lng, cityCenterLat, cityCenterLng) <= maxRadiusKm;
}

/**
 * Determines visual priority / z-index tier for neighbourhood markers.
 * Preferred > Expanded > Hovered > Shortlisted > Default.
 */
export type MarkerVisualState = 'preferred' | 'expanded' | 'hovered' | 'shortlisted' | 'default';

export function resolveMarkerVisualState(opts: {
  isPreferred: boolean;
  isExpanded: boolean;
  isHovered: boolean;
  isShortlisted: boolean;
}): MarkerVisualState {
  if (opts.isPreferred) return 'preferred';
  if (opts.isExpanded) return 'expanded';
  if (opts.isHovered) return 'hovered';
  if (opts.isShortlisted) return 'shortlisted';
  return 'default';
}

export function getMarkerZIndex(state: MarkerVisualState, rank: number): number {
  switch (state) {
    case 'preferred':
      return 1001;
    case 'expanded':
      return 1000;
    case 'hovered':
      return 999;
    case 'shortlisted':
      return 950;
    case 'default':
    default:
      // Higher-ranked areas sit subtly above lower-ranked ones on overlap
      return Math.max(10, 100 - rank);
  }
}

/**
 * Returns true when the user has requested reduced motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Detects whether WebGL is available in the current browser environment.
 */
export function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

/**
 * Builds a MapLibre-safe cache key binding a route map entry to a specific workplace coordinate.
 */
export function makeWorkplaceRouteScopeKey(
  city: CityKey,
  workplaceLat: number,
  workplaceLng: number
): string {
  return `${city}:${workplaceLat.toFixed(4)},${workplaceLng.toFixed(4)}`;
}

/**
 * Computes progressive label density mode based on current map zoom level.
 * Helps reduce visual clutter when zoomed out while preserving full labels when zoomed in.
 */
export type MarkerDensityMode = 'compact' | 'standard';

export function getMarkerDensityForZoom(zoom: number): MarkerDensityMode {
  return zoom < 11.2 ? 'compact' : 'standard';
}

/**
 * Checks if two markers overlap closely on screen without shifting their true geographic coordinates.
 */
export function areCoordinatesClose(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  thresholdKm = 0.65
): boolean {
  return haversineKm(lat1, lng1, lat2, lng2) <= thresholdKm;
}

/**
 * Builds an accessible affordability classification consistent with Screen07 cards.
 */
export type AffordabilityBand = 'within' | 'tight' | 'over';

export function getAffordabilityBand(
  monthlySurplus: number,
  rentToIncomeRatio: number
): { band: AffordabilityBand; label: string } {
  if (monthlySurplus < 0 || rentToIncomeRatio > 0.42) {
    return { band: 'over', label: 'Over budget' };
  }
  if (rentToIncomeRatio > 0.34) {
    return { band: 'tight', label: 'Tight fit' };
  }
  return { band: 'within', label: 'Within budget' };
}
