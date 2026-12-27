import { CityKey } from '../types';
import { CITIES } from '../data/relocationData';
import {
  getCityGeocodingMeta,
  haversineKm,
  isValidLatLng,
  isWithinCityRadius,
} from './mapUtils';

export interface GeocodedPlace {
  id: string;
  name: string;
  secondaryAddress: string;
  lat: number;
  lng: number;
  source: 'nominatim' | 'hub' | 'manual';
  distanceFromCityCenterKm?: number;
}

export type GeocodingErrorCode = 'rate_limited' | 'timeout' | 'network' | 'invalid_response';

export class GeocodingError extends Error {
  code: GeocodingErrorCode;
  constructor(code: GeocodingErrorCode, message: string) {
    super(message);
    this.name = 'GeocodingError';
    this.code = code;
  }
}

interface NominatimItem {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  address?: {
    amenity?: string;
    building?: string;
    office?: string;
    commercial?: string;
    road?: string;
    neighbourhood?: string;
    suburb?: string;
    quarter?: string;
    city_district?: string;
    city?: string;
    town?: string;
    county?: string;
    state_district?: string;
    state?: string;
    postcode?: string;
  };
}

// In-memory cache keyed by normalized city + query (reduces repeat Nominatim requests)
const queryCache = new Map<string, GeocodedPlace[]>();
const inFlightQueries = new Map<string, Promise<GeocodedPlace[]>>();

export function clearGeocodingCache() {
  queryCache.clear();
  inFlightQueries.clear();
}

function buildCityViewbox(cityKey: CityKey): string {
  const city = CITIES[cityKey] || CITIES.blr;
  const meta = getCityGeocodingMeta(cityKey);
  const [lat, lng] = city.center;
  // left, top, right, bottom
  return `${(lng - meta.viewboxDeltaLng).toFixed(4)},${(lat + meta.viewboxDeltaLat).toFixed(4)},${(lng + meta.viewboxDeltaLng).toFixed(4)},${(lat - meta.viewboxDeltaLat).toFixed(4)}`;
}

function formatPrimaryName(item: NominatimItem): string {
  if (item.name && item.name.trim()) {
    return item.name.trim();
  }
  const a = item.address;
  const candidate =
    a?.office || a?.building || a?.commercial || a?.amenity || a?.neighbourhood || a?.suburb;
  if (candidate) return candidate;
  return item.display_name.split(',')[0].trim();
}

function formatSecondaryAddress(item: NominatimItem, primaryName: string): string {
  const parts: string[] = [];
  const a = item.address;
  if (a) {
    [a.road, a.neighbourhood, a.suburb, a.city_district, a.city || a.town || a.state_district, a.state]
      .filter(Boolean)
      .forEach((p) => {
        const clean = String(p).trim();
        if (clean && clean.toLowerCase() !== primaryName.toLowerCase() && !parts.includes(clean)) {
          parts.push(clean);
        }
      });
  }
  if (parts.length > 0) {
    return parts.slice(0, 4).join(', ');
  }
  const rawParts = item.display_name.split(',').map((s) => s.trim()).filter(Boolean);
  return rawParts.slice(1, 5).join(', ');
}

/**
 * Pure filter/prioritizer for raw Nominatim results scoped to the selected metro city.
 * Rejects invalid coordinates, excludes distant wrong-city results, and sorts nearby
 * alias matches ahead of outer metropolitan areas.
 */
export function filterAndRankGeocodedItems(
  items: NominatimItem[],
  cityKey: CityKey,
  query: string
): GeocodedPlace[] {
  if (!Array.isArray(items)) return [];
  const city = CITIES[cityKey] || CITIES.blr;
  const meta = getCityGeocodingMeta(cityKey);
  const [centerLat, centerLng] = city.center;
  const qLower = query.trim().toLowerCase();

  const seenKeys = new Set<string>();
  const validPlaces: GeocodedPlace[] = [];

  for (const item of items) {
    const lat = Number.parseFloat(item?.lat);
    const lng = Number.parseFloat(item?.lon);
    if (!isValidLatLng(lat, lng)) continue;
    if (!isWithinCityRadius(lat, lng, centerLat, centerLng, meta.maxRadiusKm)) {
      continue;
    }

    const primary = formatPrimaryName(item);
    if (!primary) continue;
    const secondary = formatSecondaryAddress(item, primary) || meta.searchHint;

    // Deduplicate identical names at practically the same coordinate
    const dedupKey = `${primary.toLowerCase()}_${lat.toFixed(3)}_${lng.toFixed(3)}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const distKm = haversineKm(lat, lng, centerLat, centerLng);
    validPlaces.push({
      id: `nom_${item.place_id}`,
      name: primary,
      secondaryAddress: secondary,
      lat,
      lng,
      source: 'nominatim',
      distanceFromCityCenterKm: distKm,
    });
  }

  validPlaces.sort((a, b) => {
    const aExact = a.name.toLowerCase().includes(qLower) ? 1 : 0;
    const bExact = b.name.toLowerCase().includes(qLower) ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;

    const aAliasMatch = meta.aliases.some((alias) =>
      a.secondaryAddress.toLowerCase().includes(alias)
    )
      ? 1
      : 0;
    const bAliasMatch = meta.aliases.some((alias) =>
      b.secondaryAddress.toLowerCase().includes(alias)
    )
      ? 1
      : 0;
    if (aAliasMatch !== bAliasMatch) return bAliasMatch - aAliasMatch;

    return (a.distanceFromCityCenterKm ?? 999) - (b.distanceFromCityCenterKm ?? 999);
  });

  return validPlaces.slice(0, 6);
}

/**
 * Friendly user-facing error message for geocoding failures.
 */
export function getGeocodingErrorMessage(err: unknown): string {
  if (err instanceof GeocodingError) {
    switch (err.code) {
      case 'rate_limited':
        return 'Search is temporarily rate-limited. Wait a moment and retry, choose a business hub below, or place a pin on the map.';
      case 'timeout':
        return 'Address search timed out. Retry search, choose a business hub below, or place a pin on the map.';
      case 'invalid_response':
        return 'Received an unexpected search response. Choose a business hub below or place a pin on the map.';
      case 'network':
      default:
        return 'Unable to reach address search. Check your connection, choose a business hub below, or place a pin on the map.';
    }
  }
  return 'Address search is temporarily unavailable. Pick a business hub below or place a pin on the map.';
}

/**
 * Explicit search-on-submit workplace lookup using OpenStreetMap Nominatim.
 *
 * IMPORTANT usage policy compliance:
 * Public Nominatim (`nominatim.openstreetmap.org`) prohibits live keystroke
 * autocomplete. Call this ONLY on explicit user submit (Enter key or Search button).
 * For live typing responsiveness, filter the local verified business hubs list.
 */
export async function searchWorkplaces(
  query: string,
  cityKey: CityKey,
  signal?: AbortSignal
): Promise<GeocodedPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  if (signal?.aborted) {
    const abortErr = new Error('Search aborted');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  const meta = getCityGeocodingMeta(cityKey);
  const cacheKey = `${cityKey}:${trimmed.toLowerCase()}`;

  // 1. Serve cached result for identical city + query
  const cached = queryCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  // 2. Deduplicate identical in-flight query
  const existing = inFlightQueries.get(cacheKey);
  if (existing) {
    return existing;
  }

  const viewbox = buildCityViewbox(cityKey);
  const qLower = trimmed.toLowerCase();
  const alreadyMentionsCity = meta.aliases.some((alias) => qLower.includes(alias));
  const fullQuery = alreadyMentionsCity ? trimmed : `${trimmed}, ${meta.searchHint}`;

  const params = new URLSearchParams({
    format: 'json',
    addressdetails: '1',
    limit: '8',
    countrycodes: 'in',
    viewbox,
    bounded: '1',
    q: fullQuery,
  });

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 7000);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  const flight = (async () => {
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
        },
      });

      if (res.status === 429) {
        throw new GeocodingError('rate_limited', 'Nominatim HTTP 429 rate limited');
      }
      if (!res.ok) {
        throw new GeocodingError('network', `Search service responded with status ${res.status}`);
      }

      const items = await res.json();
      if (!Array.isArray(items)) {
        throw new GeocodingError('invalid_response', 'Invalid geocoding payload');
      }

      const ranked = filterAndRankGeocodedItems(items, cityKey, trimmed);
      queryCache.set(cacheKey, ranked);
      return ranked;
    } catch (err: any) {
      if (err instanceof GeocodingError) throw err;
      if (signal?.aborted) {
        const abortErr = new Error('Search aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      if (timedOut) {
        throw new GeocodingError('timeout', 'Geocoding request timed out');
      }
      throw new GeocodingError('network', err?.message || 'Network error');
    } finally {
      globalThis.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  })();

  inFlightQueries.set(cacheKey, flight);
  flight.finally(() => inFlightQueries.delete(cacheKey));
  return flight;
}

/**
 * Reverse-geocode coordinates placed manually on the map using OpenStreetMap Nominatim.
 * Validates coordinates and returns null gracefully on error so exact coordinates can be used.
 */
export async function reverseGeocodeLocation(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<{ name: string; secondaryAddress: string } | null> {
  if (!isValidLatLng(lat, lng)) return null;

  const params = new URLSearchParams({
    format: 'json',
    addressdetails: '1',
    zoom: '17',
    lat: lat.toFixed(6),
    lon: lng.toFixed(6),
  });

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 5500);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;

    const item: NominatimItem = await res.json();
    if (!item || !item.display_name) return null;

    const primary = formatPrimaryName(item);
    const secondary = formatSecondaryAddress(item, primary);
    return {
      name: primary,
      secondaryAddress: secondary || `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`,
    };
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
