import {
  buildRouteCacheKey,
  haversineKm,
  haversineMeters,
  isSameCoordinate,
  isValidLatLng,
  isValidRouteCoordinates,
} from './mapUtils';

/**
 * OSRM Road Routing Service for Worthwhile
 *
 * External provider notice:
 * Uses the public OSRM demo server (`https://router.project-osrm.org`), which is
 * subject to rate limits and has no production uptime SLA. High-traffic production
 * deployments should point to a self-hosted or commercial OSRM/Valhalla endpoint.
 *
 * Explicitly distinguishes:
 * 1. Straight-line distance (haversine)
 * 2. Road distance (actual OSRM driving geometry)
 * 3. Baseline off-peak routing duration (free-flow)
 * 4. Modeled peak-hour duration (calibrated for Indian tech corridors)
 * 5. Data confidence & traffic source clarity
 */

export type RoutingProfile = 'driving' | 'cycling' | 'foot';

export interface RouteGeometry {
  type: string;
  coordinates: [number, number][]; // [lng, lat]
}

export interface RouteInfo {
  distanceMeters: number | null;
  distanceKm: number | null;
  roadKm: number | null;
  straightLineKm: number;
  durationSeconds: number | null;
  baselineDurationMin: number | null; // Free-flow baseline from OSRM
  estimatedPeakDurationMin: number | null; // Calibrated peak-hour estimate
  durationMinutes: number | null; // Default to estimatedPeakDurationMin for safety
  geometry: RouteGeometry | null;
  isFallback: boolean;
  dataSource: string;
  trafficNote: string;
  confidence: 'high' | 'modeled';
  error?: string;
  // Diagnostic metadata (optional for full backward compatibility with saved caches)
  httpStatus?: number;
  profile?: RoutingProfile;
  requestUrl?: string;
  requestedFrom?: [number, number]; // [lng, lat]
  requestedTo?: [number, number]; // [lng, lat]
  snappedFrom?: [number, number]; // [lng, lat]
  snappedTo?: [number, number]; // [lng, lat]
  snapFromMeters?: number;
  snapToMeters?: number;
  routeFromCache?: boolean;
}

export interface DrivingRouteOptions {
  profile?: RoutingProfile;
  signal?: AbortSignal;
  timeoutMs?: number;
  forceRefresh?: boolean;
}

// Haversine straight-line distance helper (preserved export signature)
export function computeStraightLineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  return haversineKm(lat1, lon1, lat2, lon2);
}

// In-memory cache ONLY for valid OSRM (or zero-distance) routes
const inMemoryCache = new Map<string, RouteInfo>();

// In-flight request deduplication map keyed by cache key
const inFlightRequests = new Map<string, Promise<RouteInfo>>();

// Simple concurrency queue to respect the public OSRM demo server
const MAX_CONCURRENT_REQUESTS = 3;
let activeRequests = 0;
const requestQueue: Array<() => void> = [];

function runWithConcurrencyLimit<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeRequests += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeRequests = Math.max(0, activeRequests - 1);
          const next = requestQueue.shift();
          if (next) next();
        });
    };

    if (activeRequests < MAX_CONCURRENT_REQUESTS) {
      start();
    } else {
      requestQueue.push(start);
    }
  });
}

// LocalStorage cache key (stores ONLY valid non-fallback routes)
const STORAGE_CACHE_KEY = 'ri_osrm_cache_v5';

function getStoredCache(): Record<string, RouteInfo> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(STORAGE_CACHE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveToStoredCache(key: string, data: RouteInfo) {
  // Never persist fallback/failed routes
  if (data.isFallback) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const cache = getStoredCache();
    cache[key] = data;
    const keys = Object.keys(cache);
    if (keys.length > 300) {
      delete cache[keys[0]];
    }
    localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Non-fatal if quota is full
  }
}

export function clearRouteStorageCache() {
  inMemoryCache.clear();
  inFlightRequests.clear();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_CACHE_KEY);
    }
  } catch {
    // ignore storage access errors
  }
}

/**
 * Exposes cache key construction (including routing profile) for deterministic checks.
 */
export function makeRouteCacheKey(
  fromLng: number,
  fromLat: number,
  toLng: number,
  toLat: number,
  profile: RoutingProfile = 'driving'
): string {
  return buildRouteCacheKey(fromLng, fromLat, toLng, toLat, profile);
}

/**
 * Helper to check if a route is already cached in memory without issuing a network request.
 */
export function getCachedRoute(
  fromLng: number,
  fromLat: number,
  toLng: number,
  toLat: number,
  profile: RoutingProfile = 'driving'
): RouteInfo | null {
  if (!isValidLatLng(fromLat, fromLng) || !isValidLatLng(toLat, toLng)) {
    return null;
  }
  const key = buildRouteCacheKey(fromLng, fromLat, toLng, toLat, profile);
  if (inMemoryCache.has(key)) return inMemoryCache.get(key)!;
  const stored = getStoredCache();
  if (stored[key] && !stored[key].isFallback && isValidRouteCoordinates(stored[key].geometry?.coordinates)) {
    inMemoryCache.set(key, stored[key]);
    return stored[key];
  }
  return null;
}

/**
 * Creates an explicit fallback route when network or OSRM fails.
 * Grounded in calibrated straight-line geometry with clear modeled labels.
 * Never cached permanently so future retries can recover when the network returns.
 */
export function createUnavailableRoute(
  fromLng: number,
  fromLat: number,
  toLng: number,
  toLat: number,
  errorMessage = 'Route unavailable'
): RouteInfo {
  const validCoords = isValidLatLng(fromLat, fromLng) && isValidLatLng(toLat, toLng);
  const straightLine = validCoords
    ? computeStraightLineKm(fromLat, fromLng, toLat, toLng)
    : 0;
  // Calibrated urban road factor (~1.38x) for Indian metros
  const modeledRoadKm = +(straightLine * 1.38).toFixed(1);
  const modeledBaselineMin = validCoords ? Math.max(10, Math.round(modeledRoadKm * 2.2)) : 0;
  const modeledPeakMin = validCoords ? Math.round(modeledBaselineMin * 1.55) : 0;

  return {
    distanceMeters: validCoords ? Math.round(modeledRoadKm * 1000) : null,
    distanceKm: validCoords ? modeledRoadKm : null,
    roadKm: validCoords ? modeledRoadKm : null,
    straightLineKm: straightLine,
    // Keep durationSeconds aligned with free-flow baseline (matching live OSRM semantics)
    durationSeconds: validCoords ? modeledBaselineMin * 60 : null,
    baselineDurationMin: validCoords ? modeledBaselineMin : null,
    estimatedPeakDurationMin: validCoords ? modeledPeakMin : null,
    durationMinutes: validCoords ? modeledPeakMin : null,
    geometry: null,
    isFallback: true,
    dataSource: 'Modeled Corridor Estimate (OSRM unavailable)',
    trafficNote:
      'Live road route unavailable — showing estimated corridor distance and calibrated peak commute time.',
    confidence: 'modeled',
    error: errorMessage,
  };
}

/**
 * Validates and constructs a RouteInfo from raw OSRM JSON payload.
 * Returns null if payload/geometry is malformed.
 */
export function parseOsrmRouteResponse(
  data: any,
  straightLineKm: number,
  meta?: {
    requestedFrom?: [number, number];
    requestedTo?: [number, number];
    httpStatus?: number;
    profile?: RoutingProfile;
    requestUrl?: string;
  }
): RouteInfo | null {
  if (!data || data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
    return null;
  }

  const primaryRoute = data.routes[0];
  const distMeters = Number(primaryRoute?.distance);
  const durSec = Number(primaryRoute?.duration);
  const coords = primaryRoute?.geometry?.coordinates;

  if (
    !Number.isFinite(distMeters) ||
    distMeters < 0 ||
    !Number.isFinite(durSec) ||
    durSec < 0 ||
    !isValidRouteCoordinates(coords)
  ) {
    return null;
  }

  const roadKm = +(distMeters / 1000).toFixed(1);
  const baselineMin = Math.max(1, Math.round(durSec / 60));

  // Calibrate realistic peak-hour duration for Indian metropolitan corridors
  const peakMultiplier = roadKm > 15 ? 1.5 : roadKm > 8 ? 1.6 : 1.45;
  const peakMin = Math.round(baselineMin * peakMultiplier);

  const wp0 = data?.waypoints?.[0]?.location;
  const wp1 = data?.waypoints?.[1]?.location;
  const snappedFrom: [number, number] =
    Array.isArray(wp0) && wp0.length >= 2 && isValidLatLng(wp0[1], wp0[0])
      ? [wp0[0], wp0[1]]
      : [coords[0][0], coords[0][1]];
  const snappedTo: [number, number] =
    Array.isArray(wp1) && wp1.length >= 2 && isValidLatLng(wp1[1], wp1[0])
      ? [wp1[0], wp1[1]]
      : [coords[coords.length - 1][0], coords[coords.length - 1][1]];

  const snapFromMeters = meta?.requestedFrom
    ? haversineMeters(meta.requestedFrom[1], meta.requestedFrom[0], snappedFrom[1], snappedFrom[0])
    : undefined;
  const snapToMeters = meta?.requestedTo
    ? haversineMeters(meta.requestedTo[1], meta.requestedTo[0], snappedTo[1], snappedTo[0])
    : undefined;

  return {
    distanceMeters: Math.round(distMeters),
    distanceKm: roadKm,
    roadKm,
    straightLineKm,
    durationSeconds: Math.round(durSec),
    baselineDurationMin: baselineMin,
    estimatedPeakDurationMin: peakMin,
    durationMinutes: peakMin,
    geometry: {
      type: 'LineString',
      coordinates: coords,
    },
    isFallback: false,
    dataSource: 'OSRM OpenStreetMap Road Engine',
    trafficNote:
      'Estimated peak commute (OSRM free-flow road baseline + calibrated Indian metro peak multiplier; live traffic feed not connected).',
    confidence: 'high',
    httpStatus: meta?.httpStatus,
    profile: meta?.profile,
    requestUrl: meta?.requestUrl,
    requestedFrom: meta?.requestedFrom,
    requestedTo: meta?.requestedTo,
    snappedFrom,
    snappedTo,
    snapFromMeters,
    snapToMeters,
    routeFromCache: false,
  };
}

function createAbortError(): Error {
  const err = new Error('Route request aborted');
  err.name = 'AbortError';
  return err;
}

/**
 * Fetch route between two points using OSRM Route API.
 * - Validates coordinates before issuing any request
 * - Short-circuits identical origin/destination coordinates
 * - Includes routing profile in cache key
 * - Deduplicates concurrent in-flight requests
 * - Limits concurrency to respect public OSRM demo server
 * - Never permanently caches failed/fallback routes (retries allowed)
 */
export async function getDrivingRoute(
  fromLng: number,
  fromLat: number,
  toLng: number,
  toLat: number,
  options: DrivingRouteOptions = {}
): Promise<RouteInfo> {
  const profile: RoutingProfile = options.profile || 'driving';
  const timeoutMs = options.timeoutMs ?? 6000;
  const externalSignal = options.signal;

  if (externalSignal?.aborted) {
    throw createAbortError();
  }

  // 1. Validate coordinates
  if (!isValidLatLng(fromLat, fromLng) || !isValidLatLng(toLat, toLng)) {
    return createUnavailableRoute(
      fromLng,
      fromLat,
      toLng,
      toLat,
      'Invalid coordinates supplied for route calculation'
    );
  }

  // 2. Short-circuit identical coordinates (zero commute distance)
  if (isSameCoordinate(fromLat, fromLng, toLat, toLng)) {
    const zeroRoute: RouteInfo = {
      distanceMeters: 0,
      distanceKm: 0,
      roadKm: 0,
      straightLineKm: 0,
      durationSeconds: 0,
      baselineDurationMin: 0,
      estimatedPeakDurationMin: 0,
      durationMinutes: 0,
      geometry: {
        type: 'LineString',
        coordinates: [
          [fromLng, fromLat],
          [toLng, toLat],
        ],
      },
      isFallback: false,
      dataSource: 'Exact coordinate match',
      trafficNote: 'Origin and workplace share the same location.',
      confidence: 'high',
    };
    return zeroRoute;
  }

  const cacheKey = buildRouteCacheKey(fromLng, fromLat, toLng, toLat, profile);
  const straightLine = computeStraightLineKm(fromLat, fromLng, toLat, toLng);
  const forceRefresh = Boolean(options.forceRefresh);
  const requestedFrom: [number, number] = [fromLng, fromLat];
  const requestedTo: [number, number] = [toLng, toLat];

  // 3. Check in-memory cache (valid routes only)
  if (!forceRefresh) {
    const memHit = inMemoryCache.get(cacheKey);
    if (memHit && !memHit.isFallback) {
      return { ...memHit, routeFromCache: true };
    }

    // 4. Check localStorage cache (valid routes only)
    const stored = getStoredCache();
    const storedHit = stored[cacheKey];
    if (storedHit && !storedHit.isFallback && isValidRouteCoordinates(storedHit.geometry?.coordinates)) {
      const hydrated: RouteInfo = {
        ...storedHit,
        requestedFrom: storedHit.requestedFrom || requestedFrom,
        requestedTo: storedHit.requestedTo || requestedTo,
        routeFromCache: true,
      };
      inMemoryCache.set(cacheKey, hydrated);
      return hydrated;
    }
  }

  // 5. Deduplicate in-flight requests for the same route key
  const existingFlight = !forceRefresh ? inFlightRequests.get(cacheKey) : undefined;
  if (existingFlight) {
    if (!externalSignal) return existingFlight;
    return await new Promise<RouteInfo>((resolve, reject) => {
      const onAbort = () => reject(createAbortError());
      externalSignal.addEventListener('abort', onAbort, { once: true });
      existingFlight.then(
        (res) => {
          externalSignal.removeEventListener('abort', onAbort);
          resolve(res);
        },
        (err) => {
          externalSignal.removeEventListener('abort', onAbort);
          reject(err);
        }
      );
    });
  }

  // 6. Execute network request with concurrency limit & timeout
  const endpoint = `https://router.project-osrm.org/route/v1/${encodeURIComponent(
    profile
  )}/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;

  const flightPromise = runWithConcurrencyLimit<RouteInfo>(async () => {
    const controller = new AbortController();
    let timedOut = false;
    let lastHttpStatus: number | undefined;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetch(endpoint, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      lastHttpStatus = response.status;

      if (!response.ok) {
        throw new Error(
          response.status === 429
            ? 'Routing service rate limit reached (HTTP 429). Retry shortly.'
            : `OSRM HTTP status ${response.status}`
        );
      }

      const data = await response.json();
      const parsed = parseOsrmRouteResponse(data, straightLine, {
        requestedFrom,
        requestedTo,
        httpStatus: response.status,
        profile,
        requestUrl: endpoint,
      });
      if (!parsed) {
        throw new Error(data?.message || 'Malformed or unavailable route geometry');
      }

      // Cache ONLY verified valid routes
      inMemoryCache.set(cacheKey, parsed);
      saveToStoredCache(cacheKey, parsed);
      return parsed;
    } catch (err: any) {
      const msg = timedOut
        ? `Route request timed out after ${timeoutMs}ms.`
        : err?.message || 'Route service unavailable';

      // Do NOT cache fallback routes so subsequent user actions can retry
      const fb = createUnavailableRoute(fromLng, fromLat, toLng, toLat, msg);
      return {
        ...fb,
        httpStatus: lastHttpStatus,
        profile,
        requestUrl: endpoint,
        requestedFrom,
        requestedTo,
        routeFromCache: false,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  });

  inFlightRequests.set(cacheKey, flightPromise);
  flightPromise.finally(() => {
    inFlightRequests.delete(cacheKey);
  });

  if (!externalSignal) {
    return flightPromise;
  }

  return await new Promise<RouteInfo>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    externalSignal.addEventListener('abort', onAbort, { once: true });
    flightPromise.then(
      (res) => {
        externalSignal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      (err) => {
        externalSignal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Returns the number of currently tracked in-flight route requests (useful for diagnostics/tests).
 */
export function getInFlightRouteCount(): number {
  return inFlightRequests.size;
}
