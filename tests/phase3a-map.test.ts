import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRouteCacheKey,
  formatCompactRent,
  getAffordabilityBand,
  getCityGeocodingMeta,
  getMarkerDensityForZoom,
  getMarkerZIndex,
  haversineKm,
  isSameCoordinate,
  isValidLatLng,
  isValidRouteCoordinates,
  isWithinCityRadius,
  makeWorkplaceRouteScopeKey,
  resolveMarkerVisualState,
  toLngLat,
} from '../src/services/mapUtils';
import {
  clearRouteStorageCache,
  createUnavailableRoute,
  getCachedRoute,
  getDrivingRoute,
  makeRouteCacheKey,
  parseOsrmRouteResponse,
} from '../src/services/routingService';
import {
  GeocodingError,
  clearGeocodingCache,
  filterAndRankGeocodedItems,
  getGeocodingErrorMessage,
} from '../src/services/geocodingService';
import { COMPARISON_ROUTE_PALETTE } from '../src/services/mapStyle';
import { applyStateUpdateWithInvalidation } from '../src/services/stateLifecycle';
import { INITIAL_STATE, calculateNeighbourhoods } from '../src/data/relocationData';
import { resolveCommuteMetrics } from '../src/services/financialEngine';
import {
  haversineMeters,
} from '../src/services/mapUtils';
import {
  buildAreasGeoJson,
  buildHubsGeoJson,
  buildSnapConnectorsGeoJson,
  buildWorkplaceGeoJson,
  MAP_SOURCE_IDS,
} from '../src/services/mapLayers';
import {
  buildDiagnosticPointsGeoJson,
  computePositioningErrorPx,
  computeRenderedAnchor,
  isMapDiagnosticEnabled,
  isNativeMarkerBaselineEnabled,
} from '../src/services/mapDiagnostics';

test('1. Coordinate validation rejects NaN, Infinity, non-numbers, and out-of-range values', () => {
  assert.equal(isValidLatLng(12.9716, 77.5946), true);
  assert.equal(isValidLatLng(-90, -180), true);
  assert.equal(isValidLatLng(90, 180), true);
  assert.equal(isValidLatLng(91, 77.5), false);
  assert.equal(isValidLatLng(12.9, 181), false);
  assert.equal(isValidLatLng(Number.NaN, 77.5), false);
  assert.equal(isValidLatLng(12.9, Number.POSITIVE_INFINITY), false);
  assert.equal(isValidLatLng('12.9', '77.5'), false);
  assert.equal(isValidLatLng(null, undefined), false);
});

test('2. MapLibre [lng, lat] ordering and GeoJSON route coordinate validation', () => {
  assert.deepEqual(toLngLat(12.9716, 77.5946), [77.5946, 12.9716]);
  assert.equal(
    isValidRouteCoordinates([
      [77.5946, 12.9716],
      [77.6412, 12.9784],
    ]),
    true
  );
  assert.equal(isValidRouteCoordinates([[77.5946, 12.9716]]), false);
  assert.equal(isValidRouteCoordinates([]), false);
  assert.equal(
    isValidRouteCoordinates([
      [77.5946, 12.9716],
      [200, 12.9784],
    ]),
    false
  );
});

test('3. Haversine distance and identical coordinate detection', () => {
  const dist = haversineKm(12.9716, 77.5946, 12.9716, 77.5946);
  assert.equal(dist, 0);
  const blrToIndiranagar = haversineKm(12.9716, 77.5946, 12.9784, 77.6408);
  assert.ok(blrToIndiranagar > 4 && blrToIndiranagar < 6.5);
  assert.equal(isSameCoordinate(12.9716, 77.5946, 12.97161, 77.59461), true);
  assert.equal(isSameCoordinate(12.9716, 77.5946, 12.98, 77.6), false);
});

test('4. City geocoding aliases and metropolitan radius filtering exclude wrong-city results', () => {
  assert.ok(getCityGeocodingMeta('ncr').aliases.includes('gurugram'));
  assert.ok(getCityGeocodingMeta('ncr').aliases.includes('noida'));
  assert.ok(getCityGeocodingMeta('blr').aliases.includes('bangalore'));
  assert.ok(getCityGeocodingMeta('bom').aliases.includes('navi mumbai'));

  // Mumbai coordinate must fail Bengaluru radius check
  assert.equal(isWithinCityRadius(19.076, 72.8777, 12.9716, 77.5946, 60), false);
  // Whitefield coordinate must pass Bengaluru radius check
  assert.equal(isWithinCityRadius(12.9698, 77.7499, 12.9716, 77.5946, 60), true);

  const ranked = filterAndRankGeocodedItems(
    [
      {
        place_id: 1,
        name: 'Wrong City Tech Park',
        display_name: 'Wrong City Tech Park, Mumbai, Maharashtra',
        lat: '19.0760',
        lon: '72.8777',
      },
      {
        place_id: 2,
        name: 'Bad Coord Office',
        display_name: 'Bad Coord Office, Bengaluru',
        lat: 'not-a-number',
        lon: '77.5946',
      },
      {
        place_id: 3,
        name: 'Manyata Tech Park',
        display_name: 'Manyata Tech Park, Hebbal, Bengaluru, Karnataka',
        lat: '13.0451',
        lon: '77.6203',
        address: { city: 'Bengaluru', state: 'Karnataka' },
      },
      {
        place_id: 4,
        name: 'Manyata Tech Park', // duplicate name & near-identical coord
        display_name: 'Manyata Tech Park, Bengaluru, Karnataka',
        lat: '13.0452',
        lon: '77.6204',
        address: { city: 'Bengaluru', state: 'Karnataka' },
      },
      {
        place_id: 5,
        name: 'Embassy TechVillage',
        display_name: 'Embassy TechVillage, Outer Ring Road, Bengaluru, Karnataka',
        lat: '12.9279',
        lon: '77.6946',
        address: { city: 'Bengaluru', state: 'Karnataka' },
      },
    ],
    'blr',
    'Embassy'
  );

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].name, 'Embassy TechVillage');
  assert.equal(ranked[1].name, 'Manyata Tech Park');
});

test('5. Geocoding typed error messages explain rate limits, timeouts, and network errors', () => {
  const rateMsg = getGeocodingErrorMessage(new GeocodingError('rate_limited', '429'));
  const timeoutMsg = getGeocodingErrorMessage(new GeocodingError('timeout', 'timeout'));
  const netMsg = getGeocodingErrorMessage(new GeocodingError('network', 'offline'));
  assert.match(rateMsg, /rate-limited/i);
  assert.match(timeoutMsg, /timed out/i);
  assert.match(netMsg, /connection|reach/i);
});

test('6. Route cache key includes routing profile and workplace scope key isolates cities', () => {
  const drivingKey = makeRouteCacheKey(77.59, 12.97, 77.64, 12.98, 'driving');
  const cyclingKey = makeRouteCacheKey(77.59, 12.97, 77.64, 12.98, 'cycling');
  const footKey = makeRouteCacheKey(77.59, 12.97, 77.64, 12.98, 'foot');
  assert.notEqual(drivingKey, cyclingKey);
  assert.notEqual(drivingKey, footKey);
  assert.equal(drivingKey, buildRouteCacheKey(77.59, 12.97, 77.64, 12.98, 'driving'));

  const blrScope = makeWorkplaceRouteScopeKey('blr', 12.9716, 77.5946);
  const hydScope = makeWorkplaceRouteScopeKey('hyd', 17.4401, 78.3489);
  assert.notEqual(blrScope, hydScope);
});

test('7. Invalid coordinates and identical endpoints handled safely in getDrivingRoute', async () => {
  clearRouteStorageCache();
  const invalid = await getDrivingRoute(999, 12.97, 77.64, 12.98);
  assert.equal(invalid.isFallback, true);
  assert.equal(invalid.distanceMeters, null);
  assert.equal(invalid.geometry, null);

  const zero = await getDrivingRoute(77.5946, 12.9716, 77.5946, 12.9716);
  assert.equal(zero.isFallback, false);
  assert.equal(zero.roadKm, 0);
  assert.equal(zero.durationMinutes, 0);
  assert.ok(zero.geometry && zero.geometry.coordinates.length === 2);
});

test('8. parseOsrmRouteResponse validates geometry and creates honest peak estimates', () => {
  assert.equal(parseOsrmRouteResponse({ code: 'NoRoute', routes: [] }, 5), null);
  assert.equal(
    parseOsrmRouteResponse(
      { code: 'Ok', routes: [{ distance: 5000, duration: 600, geometry: { coordinates: [] } }] },
      5
    ),
    null
  );

  const valid = parseOsrmRouteResponse(
    {
      code: 'Ok',
      routes: [
        {
          distance: 10200,
          duration: 1200,
          geometry: {
            coordinates: [
              [77.5946, 12.9716],
              [77.6412, 12.9784],
            ],
          },
        },
      ],
    },
    7.4
  );
  assert.ok(valid);
  assert.equal(valid!.isFallback, false);
  assert.equal(valid!.roadKm, 10.2);
  assert.equal(valid!.baselineDurationMin, 20);
  assert.equal(valid!.estimatedPeakDurationMin, 32); // 10.2km => 1.6x
});

test('9. Fallback routes are NOT cached permanently and concurrent identical requests are deduplicated', async () => {
  clearRouteStorageCache();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  try {
    // Phase A: fail first call -> fallback must NOT be cached
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ message: 'Server error' }), { status: 503 });
    };

    const firstAttempt = await getDrivingRoute(77.5946, 12.9716, 77.6946, 12.9279);
    assert.equal(firstAttempt.isFallback, true);
    assert.equal(getCachedRoute(77.5946, 12.9716, 77.6946, 12.9279), null);
    assert.equal(fetchCalls, 1);

    // Phase B: recover on retry & deduplicate two concurrent identical requests
    globalThis.fetch = async () => {
      fetchCalls += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              distance: 12000,
              duration: 1500,
              geometry: {
                coordinates: [
                  [77.5946, 12.9716],
                  [77.65, 12.95],
                  [77.6946, 12.9279],
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    };

    const [r1, r2] = await Promise.all([
      getDrivingRoute(77.5946, 12.9716, 77.6946, 12.9279),
      getDrivingRoute(77.5946, 12.9716, 77.6946, 12.9279),
    ]);
    assert.equal(r1.isFallback, false);
    assert.equal(r2.isFallback, false);
    assert.equal(fetchCalls, 2); // Only ONE extra call for both concurrent requests
    assert.ok(getCachedRoute(77.5946, 12.9716, 77.6946, 12.9279));
  } finally {
    globalThis.fetch = originalFetch;
    clearRouteStorageCache();
  }
});

test('10. Fallback route keeps durationSeconds aligned with free-flow baseline semantics', () => {
  const fb = createUnavailableRoute(77.5946, 12.9716, 77.6412, 12.9784, 'offline');
  assert.equal(fb.isFallback, true);
  assert.equal(fb.confidence, 'modeled');
  assert.equal(fb.durationSeconds, fb.baselineDurationMin! * 60);
  assert.ok(fb.estimatedPeakDurationMin! > fb.baselineDurationMin!);
});

test('11. Marker visual state hierarchy, z-index priority, rent label, affordability band, and zoom density', () => {
  const statePref = resolveMarkerVisualState({
    isPreferred: true,
    isExpanded: true,
    isHovered: true,
    isShortlisted: true,
  });
  const stateExp = resolveMarkerVisualState({
    isPreferred: false,
    isExpanded: true,
    isHovered: true,
    isShortlisted: true,
  });
  const stateHov = resolveMarkerVisualState({
    isPreferred: false,
    isExpanded: false,
    isHovered: true,
    isShortlisted: true,
  });
  const stateShort = resolveMarkerVisualState({
    isPreferred: false,
    isExpanded: false,
    isHovered: false,
    isShortlisted: true,
  });
  const stateDef = resolveMarkerVisualState({
    isPreferred: false,
    isExpanded: false,
    isHovered: false,
    isShortlisted: false,
  });

  assert.ok(getMarkerZIndex(statePref, 5) > getMarkerZIndex(stateExp, 1));
  assert.ok(getMarkerZIndex(stateExp, 5) > getMarkerZIndex(stateHov, 1));
  assert.ok(getMarkerZIndex(stateHov, 5) > getMarkerZIndex(stateShort, 1));
  assert.ok(getMarkerZIndex(stateShort, 5) > getMarkerZIndex(stateDef, 1));

  assert.equal(formatCompactRent(24000), '₹24k');
  assert.equal(formatCompactRent(18500), '₹18.5k');
  assert.equal(formatCompactRent(0), '—');

  assert.equal(getAffordabilityBand(-2000, 0.3).band, 'over');
  assert.equal(getAffordabilityBand(5000, 0.45).band, 'over');
  assert.equal(getAffordabilityBand(8000, 0.38).band, 'tight');
  assert.equal(getAffordabilityBand(25000, 0.25).band, 'within');

  assert.equal(getMarkerDensityForZoom(10.5), 'compact');
  assert.equal(getMarkerDensityForZoom(12.2), 'standard');
});

test('12. Comparison palette provides 3 distinguishable colors and accessible dash patterns', () => {
  assert.equal(COMPARISON_ROUTE_PALETTE.length, 3);
  const colors = new Set(COMPARISON_ROUTE_PALETTE.map((p) => p.color));
  assert.equal(colors.size, 3);
  assert.equal(COMPARISON_ROUTE_PALETTE[0].dashArray, undefined); // Solid
  assert.ok(Array.isArray(COMPARISON_ROUTE_PALETTE[1].dashArray)); // Dashed
  assert.ok(Array.isArray(COMPARISON_ROUTE_PALETTE[2].dashArray)); // Dotted
});

test('13. Route snapshot invalidation on workplace/city change & financial route parity', () => {
  const prevState = {
    ...INITIAL_STATE,
    city: 'blr' as const,
    wp: { name: 'Manyata Tech Park', lat: 13.0451, lng: 77.6203 },
    wpConfirmed: true,
    resolvedRoute: {
      areaName: 'Indiranagar',
      roadKm: 11.4,
      straightLineKm: 8.2,
      baselineMin: 22,
      peakMin: 35,
      routeSource: 'OSRM OpenStreetMap Road Engine',
      routeConfidence: 'high' as const,
      hasValidRoute: true,
      capturedAt: new Date().toISOString(),
    },
  };

  const updated = applyStateUpdateWithInvalidation(prevState, {
    wp: { name: 'Electronic City', lat: 12.8399, lng: 77.677 },
  });
  assert.equal(updated.resolvedRoute, null);

  const scored = calculateNeighbourhoods('blr', prevState.wp, prevState, new Map());
  assert.ok(scored.length > 0);
  const first = scored[0];
  const commute = resolveCommuteMetrics(first);
  assert.equal(commute.roadKm, first.roadKm);
  assert.equal(commute.effectiveMin, first.peakMin);
});

test('14. Architectural guard: maps use native GeoJSON layers and zero custom DOM markers for static locations', () => {
  const wpSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/assessment/WorkplaceMap.tsx'),
    'utf8'
  );
  const discSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/assessment/DiscoveryMap.tsx'),
    'utf8'
  );
  assert.equal(discSource.includes('new maplibregl.Marker'), false, 'DiscoveryMap must not use DOM Markers');
  assert.equal(discSource.includes('ww-map-marker-outer'), false);
  assert.equal(wpSource.includes('ww-map-marker-outer'), false);
  assert.ok(discSource.includes('ensureDiscoveryMapLayers'));
  assert.ok(discSource.includes('buildAreasGeoJson'));
  assert.ok(discSource.includes('buildWorkplaceGeoJson'));
  assert.ok(discSource.includes('buildSnapConnectorsGeoJson'));
  assert.ok(discSource.includes('setFeatureState'));
  assert.ok(wpSource.includes('ensureWorkplaceMapLayers'));
  assert.ok(wpSource.includes('buildHubsGeoJson'));
  assert.ok(wpSource.includes('draggable: true'));
  assert.ok(discSource.includes('Estimated connection'));
  assert.ok(discSource.includes('Retry'));
});

function extractCssBlocks(css: string, selectorPattern: RegExp): string[] {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks: string[] = [];
  const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = ruleRegex.exec(stripped)) !== null) {
    const selector = match[1].trim();
    const body = match[2];
    if (selectorPattern.test(selector)) {
      blocks.push(`${selector} { ${body} }`);
    }
  }
  return blocks;
}

test('15. CSS regression guard: marker root classes preserve MapLibre absolute positioning and never override transform', () => {
  const mainSource = fs.readFileSync(path.resolve(process.cwd(), 'src/main.tsx'), 'utf8');
  assert.match(mainSource, /import\s+['"]maplibre-gl\/dist\/maplibre-gl\.css['"]/);

  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

  const outerBlocks = extractCssBlocks(css, /(^|,)\s*\.ww-map-marker-outer(\s|$|,)/);
  assert.ok(outerBlocks.length >= 1, 'Expected .ww-map-marker-outer rule in src/index.css');
  for (const block of outerBlocks) {
    assert.match(block, /position\s*:\s*absolute/i);
    assert.match(block, /top\s*:\s*0/i);
    assert.match(block, /left\s*:\s*0/i);
    assert.doesNotMatch(block, /position\s*:\s*relative/i);
    assert.doesNotMatch(block, /display\s*:\s*inline-block/i);
    assert.doesNotMatch(block, /transform\s*:/i);
  }

  const rootMarkerClasses = [
    /(^|,)\s*\.custom-office-marker(\s|:|$|,)/,
    /(^|,)\s*\.custom-double-pill(\s|:|$|,)/,
  ];
  for (const pattern of rootMarkerClasses) {
    const blocks = extractCssBlocks(css, pattern);
    for (const block of blocks) {
      assert.doesNotMatch(block, /position\s*:\s*relative/i, `Forbidden position:relative in ${block}`);
      assert.doesNotMatch(block, /transform\s*:/i, `Forbidden transform in ${block}`);
    }
  }

  const noTransformPatterns = [
    /\.ww-hub-marker-inner/,
    /\.ww-area-marker-inner/,
    /\.ww-draft-pin/,
    /\.locality-marker-pin/,
    /\.custom-transit-marker/,
  ];
  for (const pattern of noTransformPatterns) {
    const blocks = extractCssBlocks(css, pattern);
    for (const block of blocks) {
      assert.doesNotMatch(block, /transform\s*:/i, `Forbidden transform in ${block}`);
    }
  }
});

test('16. Map diagnostic helpers compute accurate anchor points and stay disabled by default', () => {
  assert.equal(isMapDiagnosticEnabled(), false);
  assert.equal(isNativeMarkerBaselineEnabled(), false);

  const center = computeRenderedAnchor(
    { left: 210, top: 140, width: 80, height: 30 },
    { left: 100, top: 50 },
    'center'
  );
  assert.deepEqual(center, { x: 150, y: 105 });

  const bottom = computeRenderedAnchor(
    { left: 210, top: 140, width: 80, height: 30 },
    { left: 100, top: 50 },
    'bottom'
  );
  assert.deepEqual(bottom, { x: 150, y: 120 });

  assert.equal(computePositioningErrorPx(150, 105, 150, 105), 0);
  assert.equal(computePositioningErrorPx(100, 100, 103, 104), 5);
});

test('17. Native GeoJSON builders preserve exact [lng,lat] coordinates, priority, overlap anchor split, and diagnostic points', () => {
  const wp = { name: 'Whitefield · ITPL', lat: 12.9698, lng: 77.75 };
  const wpGeo = buildWorkplaceGeoJson(wp);
  assert.equal(wpGeo.features.length, 1);
  assert.deepEqual(wpGeo.features[0].geometry.coordinates, [77.75, 12.9698]);

  const scored = calculateNeighbourhoods('blr', wp, INITIAL_STATE, new Map());
  assert.ok(scored.length >= 2);
  const overlapArea = scored.find((a) => haversineMeters(a.a[1], a.a[2], wp.lat, wp.lng) <= 150);
  assert.ok(overlapArea, 'Expected co-located Bengaluru area (Whitefield) for overlap check');
  const otherArea = scored.find((a) => a.i !== overlapArea!.i)!;

  const areasGeo = buildAreasGeoJson({
    areas: [otherArea, overlapArea!],
    workplace: wp,
    preferredId: otherArea.i,
    expandedId: null,
    shortlistedIds: [overlapArea!.i],
    isCompareMode: false,
  });

  const prefFeat = areasGeo.features.find((f) => f.id === otherArea.i)!;
  const ovFeat = areasGeo.features.find((f) => f.id === overlapArea!.i)!;
  assert.deepEqual(prefFeat.geometry.coordinates, [otherArea.a[2], otherArea.a[1]]);
  assert.deepEqual(ovFeat.geometry.coordinates, [overlapArea!.a[2], overlapArea!.a[1]]);
  assert.equal(ovFeat.properties.isOverlappingWp, true);
  assert.equal(ovFeat.properties.iconAnchor, 'top'); // offset ONLY label placement, not coordinates
  assert.ok(prefFeat.properties.priority < ovFeat.properties.priority);

  const hubsGeo = buildHubsGeoJson({
    hubs: [{ id: 'h1', name: 'Manyata', shortLabel: 'Manyata', description: 'Tech', lat: 13.0451, lng: 77.6203 }],
    selectedHubName: 'Manyata',
    hasCustomWorkplace: false,
  });
  assert.equal(hubsGeo.features.length, 1);
  assert.deepEqual(hubsGeo.features[0].geometry.coordinates, [77.6203, 13.0451]);
  assert.equal(hubsGeo.features[0].properties.isSelected, true);

  const diag = buildDiagnosticPointsGeoJson({
    workplace: [77.7361, 12.9855],
    area: [77.6408, 12.9784],
    routeStart: [77.7365, 12.9858],
    routeEnd: [77.6409, 12.9785],
  });
  assert.equal(diag.features.length, 4);
  assert.ok(MAP_SOURCE_IDS.diagPoints === 'ww-diag-points');
});

test('18. OSRM waypoint snap distances, snap connectors, and pun/che CityKey geocoding metadata', () => {
  assert.ok(getCityGeocodingMeta('pun').aliases.includes('hinjewadi'));
  assert.ok(getCityGeocodingMeta('che').aliases.includes('omr'));

  const parsed = parseOsrmRouteResponse(
    {
      code: 'Ok',
      waypoints: [
        { location: [77.5956, 12.9716] }, // ~108m east of requested lng 77.5946
        { location: [77.6412, 12.9784] },
      ],
      routes: [
        {
          distance: 5200,
          duration: 600,
          geometry: {
            coordinates: [
              [77.5956, 12.9716],
              [77.6412, 12.9784],
            ],
          },
        },
      ],
    },
    5.1,
    {
      requestedFrom: [77.5946, 12.9716],
      requestedTo: [77.6412, 12.9784],
      httpStatus: 200,
      profile: 'driving',
    }
  );
  assert.ok(parsed);
  assert.equal(parsed!.httpStatus, 200);
  assert.ok((parsed!.snapFromMeters ?? 0) > 80);
  assert.equal(parsed!.snapToMeters, 0);

  const connectors = buildSnapConnectorsGeoJson(
    parsed,
    { name: 'Office', lat: 12.9716, lng: 77.5946 },
    [12.9784, 77.6412]
  );
  assert.equal(connectors.features.length, 1);
  assert.equal(connectors.features[0].properties.kind, 'from');
});


