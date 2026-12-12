import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { HOME_CENTER, reversePlace, searchPlaces, type GeoHit } from '../lib/geo';
import { Button, Input } from './ui';
import { addBaseMap } from '../lib/tiles';

export interface Point { lat: number; lng: number }

const pinIcon = (color: string) =>
  L.divIcon({ className: '', html: `<div class="pin" style="background:${color}"><i></i></div>`, iconSize: [22, 22], iconAnchor: [11, 22] });

interface Props {
  color: string;
  value: Point | null;
  address: string;
  onChange: (p: Point, address?: string) => void;
  onAddress: (a: string) => void;
  addressLabel: string;
}

// An address box plus a map: search for a place, or click / drag the pin to the exact spot.
export default function MapPicker({ color, value, address, onChange, onAddress, addressLabel }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const addrRef = useRef(address);
  addrRef.current = address;
  const [hits, setHits] = useState<GeoHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [tilesDown, setTilesDown] = useState(false);

  const place = (p: Point, fillAddress: boolean) => {
    onChange(p);
    if (fillAddress && !addrRef.current.trim()) {
      reversePlace(p.lat, p.lng).then((a) => { if (a && !addrRef.current.trim()) onAddress(a); });
    }
  };

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true }).setView(value ? [value.lat, value.lng] : HOME_CENTER, value ? 15 : 12);
    const stopBase = addBaseMap(m, () => setTilesDown(true), () => setTilesDown(false));
    m.on('click', (e: L.LeafletMouseEvent) => place({ lat: e.latlng.lat, lng: e.latlng.lng }, true));
    map.current = m;
    return () => { stopBase(); m.remove(); map.current = null; marker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!value) { marker.current?.remove(); marker.current = null; return; }
    if (!marker.current) {
      marker.current = L.marker([value.lat, value.lng], { draggable: true, icon: pinIcon(color) }).addTo(m);
      marker.current.on('dragend', () => {
        const ll = marker.current!.getLatLng();
        place({ lat: ll.lat, lng: ll.lng }, true);
      });
    } else {
      marker.current.setLatLng([value.lat, value.lng]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.lat, value?.lng]);

  const runSearch = async () => {
    const q = (query || address).trim();
    if (!q) return;
    setSearching(true); setNote(null); setHits([]);
    try {
      const r = await searchPlaces(q);
      setHits(r);
      if (!r.length) setNote('No match. Try a nearby landmark or area, or click the map to drop the pin.');
    } catch {
      setNote('Search is not available right now. Click the map to drop the pin instead.');
    } finally {
      setSearching(false);
    }
  };

  const pick = (h: GeoHit) => {
    setHits([]);
    map.current?.setView([h.lat, h.lng], 16);
    onChange({ lat: h.lat, lng: h.lng });
    if (!addrRef.current.trim()) onAddress(h.label);
  };

  return (
    <div className="space-y-2">
      <label className="block">
        <span className="block text-[13px] font-semibold mb-1">{addressLabel}</span>
        <Input value={address} onChange={(e) => onAddress(e.target.value)} placeholder="Street, area, city" />
      </label>
      <div className="flex gap-2">
        <Input aria-label="Find on map" placeholder="Find a place or landmark on the map"
          value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } }} />
        <Button onClick={runSearch} disabled={searching}>{searching ? 'Searching' : 'Search'}</Button>
      </div>
      {note && <p className="text-[13px] text-muted">{note}</p>}
      {hits.length > 0 && (
        <ul className="rounded-md border border-line bg-white divide-y divide-line max-h-40 overflow-auto text-[13px]">
          {hits.map((h, i) => (
            <li key={i}><button type="button" className="w-full text-left px-3 py-2 hover:bg-ground" onClick={() => pick(h)}>{h.label}</button></li>
          ))}
        </ul>
      )}
      {tilesDown && (
        <p className="text-[13px] text-bad" role="status">
          The map picture could not load. Check your internet or turn off any ad blocker for this site. Search and pins still work, so you can keep booking.
        </p>
      )}
      <div ref={el} className="h-72 w-full border border-line" data-testid="map" />
      <p className="text-[12px] text-muted">
        {value ? `Pin set at ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}. Drag it to adjust.` : 'Click the map to drop the pin. The price is worked out from the two pins.'}
      </p>
    </div>
  );
}
