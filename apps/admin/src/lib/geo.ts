export interface GeoHit { lat: number; lng: number; label: string }

// Place search uses free services. If VITE_GEOAPIFY_KEY is set (a free key from geoapify.com)
// it is tried first; then OpenStreetMap's search; then Photon. Whichever answers first with
// results wins. Nigerian street coverage is patchy, so the map pin is always the source of truth.
const GEOAPIFY_KEY = (import.meta.env.VITE_GEOAPIFY_KEY as string | undefined)?.trim();

async function getJson<T>(url: string, ms = 7000): Promise<T> {
  const ctl = new AbortController();
  const t = window.setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctl.signal });
    if (!res.ok) throw new Error('Search is unavailable right now');
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(t);
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: { name?: string; housenumber?: string; street?: string; district?: string; city?: string; county?: string; state?: string; country?: string; countrycode?: string };
}

const photonLabel = (p: NonNullable<PhotonFeature['properties']>) =>
  [p.name, [p.housenumber, p.street].filter(Boolean).join(' '), p.district, p.city, p.state, p.country]
    .filter((x, i, a) => x && a.indexOf(x) === i).join(', ');

async function searchNominatim(q: string): Promise<GeoHit[]> {
  const rows = await getJson<Array<{ lat: string; lon: string; display_name: string }>>(
    'https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ng&limit=5&q=' + encodeURIComponent(q));
  return rows.map((r) => ({ lat: parseFloat(r.lat), lng: parseFloat(r.lon), label: r.display_name }));
}

async function searchPhoton(q: string): Promise<GeoHit[]> {
  // bbox keeps results inside Nigeria; lat/lon nudges results towards Lagos
  const j = await getJson<{ features?: PhotonFeature[] }>(
    'https://photon.komoot.io/api/?limit=8&lat=6.52&lon=3.38&bbox=2.6,4.2,14.7,13.9&q=' + encodeURIComponent(q));
  return (j.features ?? [])
    .filter((f) => f.geometry?.coordinates && (!f.properties?.countrycode || f.properties.countrycode === 'NG'))
    .slice(0, 5)
    .map((f) => ({ lat: f.geometry!.coordinates![1], lng: f.geometry!.coordinates![0], label: photonLabel(f.properties ?? {}) || q }));
}

interface GeoapifyFeature { properties?: { formatted?: string; lat?: number; lon?: number } }

async function searchGeoapify(q: string): Promise<GeoHit[]> {
  const j = await getJson<{ features?: GeoapifyFeature[] }>(
    'https://api.geoapify.com/v1/geocode/search?limit=5&filter=countrycode:ng&bias=proximity:3.38,6.52&text='
    + encodeURIComponent(q) + '&apiKey=' + encodeURIComponent(GEOAPIFY_KEY ?? ''));
  return (j.features ?? [])
    .filter((f) => typeof f.properties?.lat === 'number' && typeof f.properties?.lon === 'number')
    .map((f) => ({ lat: f.properties!.lat!, lng: f.properties!.lon!, label: f.properties!.formatted || q }));
}

export async function searchPlaces(q: string): Promise<GeoHit[]> {
  const services = [...(GEOAPIFY_KEY ? [searchGeoapify] : []), searchNominatim, searchPhoton];
  let worked = false;
  for (const svc of services) {
    try {
      const r = await svc(q);
      worked = true;
      if (r.length) return r;
    } catch { /* try the next service */ }
  }
  if (!worked) throw new Error('Search is unavailable right now');
  return [];
}

export async function reversePlace(lat: number, lng: number): Promise<string | null> {
  if (GEOAPIFY_KEY) {
    try {
      const j = await getJson<{ features?: GeoapifyFeature[] }>(
        `https://api.geoapify.com/v1/geocode/reverse?lat=${lat}&lon=${lng}&apiKey=${encodeURIComponent(GEOAPIFY_KEY)}`, 5000);
      const f = j.features?.[0]?.properties?.formatted;
      if (f) return f;
    } catch { /* try the next service */ }
  }
  try {
    const j = await getJson<{ display_name?: string }>(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`, 5000);
    if (j.display_name) return j.display_name;
  } catch { /* try the other service */ }
  try {
    const j = await getJson<{ features?: PhotonFeature[] }>(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`, 5000);
    const p = j.features?.[0]?.properties;
    return p ? photonLabel(p) || null : null;
  } catch {
    return null;
  }
}

export const LAGOS: [number, number] = [6.5244, 3.3792];
