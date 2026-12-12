import L from 'leaflet';

// Map pictures come from free public servers. If the first one is blocked or slow
// (some networks and ad blockers block one or the other), we switch to the next.
// To use a paid or keyed provider later, set VITE_MAP_TILES to its tile address
// (for example https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=YOUR_KEY).
const custom = (import.meta.env.VITE_MAP_TILES as string | undefined)?.trim();
const SOURCES: { url: string; opts: L.TileLayerOptions }[] = [
  ...(custom ? [{ url: custom, opts: { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' } as L.TileLayerOptions }] : []),
  {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    opts: { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' },
  },
  {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    opts: { maxZoom: 19, attribution: 'Tiles &copy; Esri' },
  },
];

/**
 * Adds the base map to a Leaflet map, falls back to another provider if tiles fail to load,
 * and keeps the map sized correctly when its box changes. Returns a cleanup function.
 * `onFail` runs only if every provider failed (the map would be blank).
 */
export function addBaseMap(m: L.Map, onFail?: () => void, onOk?: () => void): () => void {
  let idx = 0;
  let errors = 0;
  let layer: L.TileLayer | null = null;
  let done = false;
  let timer: number | undefined;

  const next = () => {
    if (done) return;
    if (idx + 1 < SOURCES.length) { idx += 1; use(idx); } else { onFail?.(); }
  };

  const use = (i: number) => {
    layer?.remove();
    window.clearTimeout(timer);
    errors = 0;
    let loaded = false;
    layer = L.tileLayer(SOURCES[i].url, SOURCES[i].opts).addTo(m);
    layer.on('tileload', () => { loaded = true; errors = 0; window.clearTimeout(timer); onOk?.(); });
    layer.on('tileerror', () => {
      if (done) return;
      errors += 1;
      if (errors >= 4) next();
    });
    // A server that never answers raises no error, so give each provider 7 seconds.
    timer = window.setTimeout(() => { if (!loaded) next(); }, 7000);
  };
  use(0);

  const box = m.getContainer();
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(box);
  }
  const t = window.setTimeout(() => m.invalidateSize(), 250);

  return () => { done = true; window.clearTimeout(t); window.clearTimeout(timer); ro?.disconnect(); };
}
