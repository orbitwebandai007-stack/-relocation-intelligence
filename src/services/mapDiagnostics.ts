import type * as maplibregl from 'maplibre-gl';
import { haversineMeters, isValidLatLng } from './mapUtils';
import type { RouteInfo } from './routingService';
import type { SimpleFeatureCollection } from './mapLayers';

/**
 * Opt-in development diagnostic utilities for verifying MapLibre native layer
 * and OSRM route geographic alignment.
 *
 * Strictly disabled by default in both normal development and production.
 * Enable explicitly via `?mapDebug=1` or `window.__WW_MAP_DEBUG__ = true` in dev mode.
 */

export type MarkerAnchorType = 'center' | 'bottom';

export interface MarkerDiagnosticInput {
  id: string;
  lng: number;
  lat: number;
  anchor: MarkerAnchorType;
  marker: maplibregl.Marker;
}

export interface MarkerDiagnosticRow {
  id: string;
  lng: number;
  lat: number;
  anchor: MarkerAnchorType;
  expectedX: number;
  expectedY: number;
  actualX: number;
  actualY: number;
  errorPx: number;
  cssPosition: string;
  cssTop: string;
  cssLeft: string;
}

export interface MapDiagnosticSnapshot {
  mapInstanceId: string;
  activeMarkerCount: number;
  containerWidth: number;
  containerHeight: number;
  zoom: number;
  maxErrorPx: number;
  rows: MarkerDiagnosticRow[];
  capturedAt: string;
}

export interface GeographicDiagnosticSnapshot {
  mapInstanceId: string;
  activeMapInstances: number;
  zoom: number;
  containerWidth: number;
  containerHeight: number;
  workplaceCoords: [number, number] | null; // [lng, lat]
  areaCoords: [number, number] | null; // [lng, lat]
  areaName: string | null;
  routeRequestedFrom: [number, number] | null;
  routeRequestedTo: [number, number] | null;
  routeStart: [number, number] | null; // returned geometry[0] / waypoint[0]
  routeEnd: [number, number] | null; // returned geometry[last] / waypoint[1]
  routeSource: string;
  routeStatus: 'idle' | 'loading' | 'osrm' | 'fallback';
  httpStatus: number | null;
  routeError: string | null;
  fromCache: boolean;
  snapFromMeters: number | null;
  snapToMeters: number | null;
  activeSources: string[];
  activeCustomLayers: string[];
  capturedAt: string;
}

const activeMapRegistry = new Set<string>();

export function registerDiagnosticMapInstance(id: string): number {
  activeMapRegistry.add(id);
  return activeMapRegistry.size;
}

export function unregisterDiagnosticMapInstance(id: string): number {
  activeMapRegistry.delete(id);
  return activeMapRegistry.size;
}

export function getActiveDiagnosticMapCount(): number {
  return activeMapRegistry.size;
}

export function isMapDiagnosticEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const isDev = Boolean((import.meta as any)?.env?.DEV);
    if (!isDev) return false;
    if ((window as any).__WW_MAP_DEBUG__ === true) return true;
    const params = new URLSearchParams(window.location.search);
    return params.get('mapDebug') === '1';
  } catch {
    return false;
  }
}

export function isNativeMarkerBaselineEnabled(): boolean {
  if (!isMapDiagnosticEnabled()) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('nativeMarker') === '1';
  } catch {
    return false;
  }
}

/**
 * Computes the rendered anchor point inside the map container's CSS pixel space.
 */
export function computeRenderedAnchor(
  markerRect: { left: number; top: number; width: number; height: number },
  containerRect: { left: number; top: number },
  anchor: MarkerAnchorType
): { x: number; y: number } {
  const relLeft = markerRect.left - containerRect.left;
  const relTop = markerRect.top - containerRect.top;
  if (anchor === 'bottom') {
    return {
      x: relLeft + markerRect.width / 2,
      y: relTop + markerRect.height,
    };
  }
  return {
    x: relLeft + markerRect.width / 2,
    y: relTop + markerRect.height / 2,
  };
}

export function computePositioningErrorPx(
  expectedX: number,
  expectedY: number,
  actualX: number,
  actualY: number
): number {
  const dx = actualX - expectedX;
  const dy = actualY - expectedY;
  return Number(Math.hypot(dx, dy).toFixed(2));
}

export function captureMapDiagnostics(
  map: maplibregl.Map,
  container: HTMLElement,
  mapInstanceId: string,
  entries: MarkerDiagnosticInput[]
): MapDiagnosticSnapshot {
  const containerRect = container.getBoundingClientRect();
  const rows: MarkerDiagnosticRow[] = entries.map((entry) => {
    const projected = map.project([entry.lng, entry.lat]);
    const el = entry.marker.getElement();
    const rect = el.getBoundingClientRect();
    const actual = computeRenderedAnchor(rect, containerRect, entry.anchor);
    const errorPx = computePositioningErrorPx(projected.x, projected.y, actual.x, actual.y);
    const computed =
      typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
        ? window.getComputedStyle(el)
        : null;

    return {
      id: entry.id,
      lng: entry.lng,
      lat: entry.lat,
      anchor: entry.anchor,
      expectedX: Number(projected.x.toFixed(1)),
      expectedY: Number(projected.y.toFixed(1)),
      actualX: Number(actual.x.toFixed(1)),
      actualY: Number(actual.y.toFixed(1)),
      errorPx,
      cssPosition: computed?.position ?? 'n/a',
      cssTop: computed?.top ?? 'n/a',
      cssLeft: computed?.left ?? 'n/a',
    };
  });

  const maxErrorPx = rows.reduce((max, r) => Math.max(max, r.errorPx), 0);

  return {
    mapInstanceId,
    activeMarkerCount: entries.length,
    containerWidth: Math.round(containerRect.width),
    containerHeight: Math.round(containerRect.height),
    zoom: Number(map.getZoom().toFixed(2)),
    maxErrorPx,
    rows,
    capturedAt: new Date().toISOString(),
  };
}

/**
 * Builds the temporary 4-colour native geographic diagnostic point layer comparing:
 * - Actual workplace (#163300 forest ring)
 * - Actual neighbourhood (#2563EB blue ring)
 * - Returned route start (#16A34A green dot)
 * - Returned route end (#DC2626 red dot)
 */
export function buildDiagnosticPointsGeoJson(opts: {
  workplace: [number, number] | null; // [lng, lat]
  area: [number, number] | null; // [lng, lat]
  routeStart: [number, number] | null; // [lng, lat]
  routeEnd: [number, number] | null; // [lng, lat]
}): SimpleFeatureCollection<
  { role: string; color: string; stroke: string; radius: number },
  { type: 'Point'; coordinates: [number, number] }
> {
  const features: SimpleFeatureCollection<
    { role: string; color: string; stroke: string; radius: number },
    { type: 'Point'; coordinates: [number, number] }
  >['features'] = [];

  if (opts.workplace && isValidLatLng(opts.workplace[1], opts.workplace[0])) {
    features.push({
      type: 'Feature',
      properties: { role: 'workplace', color: 'rgba(22,51,0,0.22)', stroke: '#163300', radius: 10 },
      geometry: { type: 'Point', coordinates: opts.workplace },
    });
  }
  if (opts.area && isValidLatLng(opts.area[1], opts.area[0])) {
    features.push({
      type: 'Feature',
      properties: { role: 'area', color: 'rgba(37,99,235,0.22)', stroke: '#2563EB', radius: 10 },
      geometry: { type: 'Point', coordinates: opts.area },
    });
  }
  if (opts.routeStart && isValidLatLng(opts.routeStart[1], opts.routeStart[0])) {
    features.push({
      type: 'Feature',
      properties: { role: 'routeStart', color: '#16A34A', stroke: '#FFFFFF', radius: 5.5 },
      geometry: { type: 'Point', coordinates: opts.routeStart },
    });
  }
  if (opts.routeEnd && isValidLatLng(opts.routeEnd[1], opts.routeEnd[0])) {
    features.push({
      type: 'Feature',
      properties: { role: 'routeEnd', color: '#DC2626', stroke: '#FFFFFF', radius: 5.5 },
      geometry: { type: 'Point', coordinates: opts.routeEnd },
    });
  }

  return { type: 'FeatureCollection', features };
}

export function captureGeographicDiagnostics(opts: {
  map: maplibregl.Map;
  container: HTMLElement;
  mapInstanceId: string;
  workplace: [number, number] | null; // [lng, lat]
  area: [number, number] | null; // [lng, lat]
  areaName: string | null;
  route: RouteInfo | null;
  routeStatus: 'idle' | 'loading' | 'osrm' | 'fallback';
}): GeographicDiagnosticSnapshot {
  const { map, container, mapInstanceId, workplace, area, areaName, route, routeStatus } = opts;
  const rect = container.getBoundingClientRect();
  const coords = route?.geometry?.coordinates;
  const routeStart: [number, number] | null =
    route?.snappedFrom || (coords && coords.length >= 2 ? coords[0] : null);
  const routeEnd: [number, number] | null =
    route?.snappedTo || (coords && coords.length >= 2 ? coords[coords.length - 1] : null);

  const snapFromMeters =
    route?.snapFromMeters !== undefined
      ? route.snapFromMeters
      : workplace && routeStart
      ? haversineMeters(workplace[1], workplace[0], routeStart[1], routeStart[0])
      : null;
  const snapToMeters =
    route?.snapToMeters !== undefined
      ? route.snapToMeters
      : area && routeEnd
      ? haversineMeters(area[1], area[0], routeEnd[1], routeEnd[0])
      : null;

  let activeSources: string[] = [];
  let activeCustomLayers: string[] = [];
  try {
    const style = map.getStyle();
    activeSources = Object.keys(style?.sources || {}).filter((s) => s.startsWith('ww-'));
    activeCustomLayers = (style?.layers || [])
      .map((l) => l.id)
      .filter((id) => id.startsWith('ww-'));
  } catch {
    // Style not ready yet
  }

  return {
    mapInstanceId,
    activeMapInstances: getActiveDiagnosticMapCount(),
    zoom: Number(map.getZoom().toFixed(2)),
    containerWidth: Math.round(rect.width),
    containerHeight: Math.round(rect.height),
    workplaceCoords: workplace,
    areaCoords: area,
    areaName,
    routeRequestedFrom: route?.requestedFrom || workplace,
    routeRequestedTo: route?.requestedTo || area,
    routeStart,
    routeEnd,
    routeSource: route?.dataSource || 'none',
    routeStatus,
    httpStatus: route?.httpStatus ?? null,
    routeError: route?.error || null,
    fromCache: Boolean(route?.routeFromCache),
    snapFromMeters,
    snapToMeters,
    activeSources,
    activeCustomLayers,
    capturedAt: new Date().toISOString(),
  };
}
