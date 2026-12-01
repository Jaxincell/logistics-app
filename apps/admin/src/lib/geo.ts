export interface GeoHit { lat: number; lng: number; label: string }

// OpenStreetMap search (free, light use only). Nigerian street coverage is patchy,
// so the map pin is always the source of truth.
export async function searchPlaces(q: string): Promise<GeoHit[]> {
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ng&limit=5&q=' + encodeURIComponent(q);
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Search is unavailable right now');
  const rows = (await res.json()) as Array<{ lat: string; lon: string; display_name: string }>;
  return rows.map((r) => ({ lat: parseFloat(r.lat), lng: parseFloat(r.lon), label: r.display_name }));
}

export async function reversePlace(lat: number, lng: number): Promise<string | null> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`);
    if (!res.ok) return null;
    const j = (await res.json()) as { display_name?: string };
    return j.display_name ?? null;
  } catch {
    return null;
  }
}

export const LAGOS: [number, number] = [6.5244, 3.3792];
