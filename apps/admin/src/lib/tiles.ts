import L from 'leaflet';

// Map pictures come from free public servers. If the first one is blocked or slow
// (some networks and ad blockers block one or the other), we switch to the next.
const SOURCES: { url: string; opts: L.TileLayerOptions }[] = [
  {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
    opts: { subdomains: 'abcd', maxZoom: 19, attribution: '&copy; OpenStreetMap contributors &copy; CARTO' },
  },
  {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    opts: { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' },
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

  const use = (i: number) => {
    layer?.remove();
    errors = 0;
    layer = L.tileLayer(SOURCES[i].url, SOURCES[i].opts).addTo(m);
    layer.on('tileload', () => { errors = 0; onOk?.(); });
    layer.on('tileerror', () => {
      if (done) return;
      errors += 1;
      if (errors < 4) return;
      if (idx + 1 < SOURCES.length) { idx += 1; use(idx); } else { onFail?.(); }
    });
  };
  use(0);

  const box = m.getContainer();
  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(box);
  }
  const t = window.setTimeout(() => m.invalidateSize(), 250);

  return () => { done = true; window.clearTimeout(t); ro?.disconnect(); };
}
