import type * as maplibregl from 'maplibre-gl';

/**
 * Shared MapLibre GL JS basemap configuration for Worthwhile.
 * Uses free, zero-API-key OpenFreeMap vector tiles ("bright" style) tuned to a
 * light, natural, warm cartographic palette:
 * - Warm off-white urban land
 * - Soft natural green parks, woods & vegetation
 * - Light sky-blue water bodies & rivers
 * - Subtle pale-yellow highways & clean white local roads
 * - Muted grey buildings & crisp administrative boundaries
 */
export const WORTHWHILE_MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';

export const WORTHWHILE_MAP_ATTRIBUTION =
  '© OpenStreetMap contributors · © OpenMapTiles · © OpenFreeMap';

/**
 * Route overlay tokens (brand palette reserved strictly for interactive overlays,
 * selected markers, and active commute routes).
 */
export const WORTHWHILE_ROUTE_STYLE = {
  haloColor: '#FFFFFF',
  haloWidth: 7,
  haloOpacity: 0.9,
  lineColor: '#163300',
  lineWidth: 4,
  lineOpacity: 0.96,
} as const;

/**
 * Natural un-desaturated raster fallback style if vector tiles cannot be reached.
 */
export const WORTHWHILE_RASTER_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'osm-natural': {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': '#F6F5F0',
      },
    },
    {
      id: 'osm-natural-layer',
      type: 'raster',
      source: 'osm-natural',
      minzoom: 0,
      maxzoom: 19,
      paint: {
        'raster-saturation': -0.08,
        'raster-contrast': -0.04,
        'raster-brightness-min': 0.04,
        'raster-brightness-max': 1,
        'raster-opacity': 1,
      },
    },
  ],
};

function safeSetPaint(
  map: maplibregl.Map,
  layerId: string,
  property: string,
  value: unknown
) {
  try {
    if (map.getLayer(layerId)) {
      map.setPaintProperty(layerId, property as any, value as any);
    }
  } catch {
    // Ignore optional layer styling differences gracefully across style updates
  }
}

/**
 * Gently tunes OpenFreeMap Bright layers toward a warm, natural, light Airbnb-inspired
 * palette without desaturating or washing out geographical information.
 */
export function applyWorthwhileMapTheme(map: maplibregl.Map) {
  // Warm off-white urban land
  safeSetPaint(map, 'background', 'background-color', '#F6F5F0');

  // Natural soft green parks, forests, and vegetation
  safeSetPaint(map, 'park', 'fill-color', '#CDE5B4');
  safeSetPaint(map, 'park', 'fill-opacity', 0.82);
  safeSetPaint(map, 'landcover-wood', 'fill-color', '#C4DFAA');
  safeSetPaint(map, 'landcover-wood', 'fill-opacity', 0.72);
  safeSetPaint(map, 'landcover-grass', 'fill-color', '#D6EBC0');
  safeSetPaint(map, 'landcover-grass', 'fill-opacity', 0.78);
  safeSetPaint(map, 'landcover-grass-park', 'fill-color', '#CFE6B8');
  safeSetPaint(map, 'landcover-grass-park', 'fill-opacity', 0.84);

  // Light sky blue lakes, rivers, oceans, and streams
  safeSetPaint(map, 'water', 'fill-color', '#B0D7EE');
  safeSetPaint(map, 'water-intermittent', 'fill-color', '#CBE3F2');
  safeSetPaint(map, 'waterway-river', 'line-color', '#9BC8E4');
  safeSetPaint(map, 'waterway-stream-canal', 'line-color', '#A5CEE7');
  safeSetPaint(map, 'waterway-other', 'line-color', '#A5CEE7');
  safeSetPaint(map, 'waterway_line_label', 'text-color', '#4E86AC');
  safeSetPaint(map, 'water_name_point_label', 'text-color', '#457699');
  safeSetPaint(map, 'water_name_line_label', 'text-color', '#457699');

  // Subtle muted grey buildings
  safeSetPaint(map, 'building', 'fill-color', '#E7E7E2');
  safeSetPaint(map, 'building-top', 'fill-color', '#E9E9E4');

  // Crisp white local roads & subtle warm-yellow major highways
  safeSetPaint(map, 'highway-motorway', 'line-color', '#FAE293');
  safeSetPaint(map, 'highway-motorway-casing', 'line-color', '#E0C673');
  safeSetPaint(map, 'highway-motorway-link', 'line-color', '#FBE9AC');
  safeSetPaint(map, 'highway-motorway-link-casing', 'line-color', '#E2CB7F');
  safeSetPaint(map, 'bridge-motorway', 'line-color', '#FAE293');
  safeSetPaint(map, 'bridge-motorway-casing', 'line-color', '#E0C673');
  safeSetPaint(map, 'tunnel-motorway', 'line-color', '#FCEBB3');

  safeSetPaint(map, 'highway-trunk', 'line-color', '#FDF0BF');
  safeSetPaint(map, 'highway-trunk-casing', 'line-color', '#DFD3AB');
  safeSetPaint(map, 'highway-primary', 'line-color', '#FEF4CD');
  safeSetPaint(map, 'highway-primary-casing', 'line-color', '#E0D9C2');
  safeSetPaint(map, 'bridge-trunk-primary', 'line-color', '#FDF0BF');
  safeSetPaint(map, 'bridge-trunk-primary-casing', 'line-color', '#DFD3AB');

  safeSetPaint(map, 'highway-secondary-tertiary', 'line-color', '#FFFFFF');
  safeSetPaint(map, 'highway-secondary-tertiary-casing', 'line-color', '#DFDFDA');
  safeSetPaint(map, 'highway-minor', 'line-color', '#FFFFFF');
  safeSetPaint(map, 'highway-minor-casing', 'line-color', '#E4E3DE');

  // Clear, subtle administrative boundaries
  safeSetPaint(map, 'boundary_2', 'line-color', '#9BA39B');
  safeSetPaint(map, 'boundary_3', 'line-color', '#B2B8B1');
}
