export interface GeoHit { lat: number; lng: number; label: string }

// Place search uses free services. If VITE_GEOAPIFY_KEY is set (a free key from geoapify.com)
// it is tried first; then OpenStreetMap's search; then Photon. Whichever answers first with
// results wins. Nigerian street coverage is patchy, so the map pin is always the source of truth.
// Where the business operates. Searches favour this area and new maps open here.
// Default is Benin City, Edo State. Override with VITE_MAP_CENTER="lat,lng" (e.g. "6.5244,3.3792" for Lagos).
function readCenter(): [number, number] {
  const raw = (import.meta.env.VITE_MAP_CENTER as string | undefined)?.split(',').map((x) => parseFloat(x.trim()));
  return raw && raw.length === 2 && raw.every((n) => Number.isFinite(n)) ? [raw[0], raw[1]] : [6.335, 5.6037];
}
export const HOME_CENTER: [number, number] = readCenter();
const [CLAT, CLNG] = HOME_CENTER;

// Short names people actually say, mapped to what the map services know.
const ALIASES: [RegExp, string][] = [
  [/\buniben\b/gi, 'University of Benin'],
  [/\bunilag\b/gi, 'University of Lagos'],
  [/\bunn\b/gi, 'University of Nigeria'],
  [/\bmain\s?gate\b/gi, 'main gate'],
];
const expand = (q: string) => ALIASES.reduce((t, [re, to]) => t.replace(re, to), q.trim());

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
    `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ng&limit=5&viewbox=${CLNG - 0.5},${CLAT + 0.5},${CLNG + 0.5},${CLAT - 0.5}&q=` + encodeURIComponent(q));
  return rows.map((r) => ({ lat: parseFloat(r.lat), lng: parseFloat(r.lon), label: r.display_name }));
}

async function searchPhoton(q: string): Promise<GeoHit[]> {
  // bbox keeps results inside Nigeria; lat/lon nudges results towards Lagos
  const j = await getJson<{ features?: PhotonFeature[] }>(
    `https://photon.komoot.io/api/?limit=8&lat=${CLAT}&lon=${CLNG}&bbox=2.6,4.2,14.7,13.9&q=` + encodeURIComponent(q));
  return (j.features ?? [])
    .filter((f) => f.geometry?.coordinates && (!f.properties?.countrycode || f.properties.countrycode === 'NG'))
    .slice(0, 5)
    .map((f) => ({ lat: f.geometry!.coordinates![1], lng: f.geometry!.coordinates![0], label: photonLabel(f.properties ?? {}) || q }));
}

interface GeoapifyFeature { properties?: { formatted?: string; lat?: number; lon?: number } }

async function searchGeoapify(q: string): Promise<GeoHit[]> {
  const run = async (filter: string) => {
    const j = await getJson<{ features?: GeoapifyFeature[] }>(
      `https://api.geoapify.com/v1/geocode/search?limit=5&filter=${filter}&bias=proximity:${CLNG},${CLAT}&text=`
      + encodeURIComponent(q) + '&apiKey=' + encodeURIComponent(GEOAPIFY_KEY ?? ''));
    return (j.features ?? [])
      .filter((f) => typeof f.properties?.lat === 'number' && typeof f.properties?.lon === 'number')
      .map((f) => ({ lat: f.properties!.lat!, lng: f.properties!.lon!, label: f.properties!.formatted || q }));
  };
  // first look within about 40 km of home, then anywhere in Nigeria
  const near = await run(`circle:${CLNG},${CLAT},40000`);
  return near.length ? near : run('countrycode:ng');
}

export async function searchPlaces(raw: string): Promise<GeoHit[]> {
  const q = expand(raw);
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
