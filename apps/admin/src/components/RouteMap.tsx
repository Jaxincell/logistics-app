import { useEffect, useRef } from 'react';
import L from 'leaflet';

interface Props {
  pickup: [number, number];
  dropoff: [number, number];
  rider?: [number, number] | null;
}

// Read-only map for one delivery: pickup, drop-off and (when known) the rider.
export default function RouteMap({ pickup, dropoff, rider }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current, g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const pin = (c: string) => L.divIcon({ className: '', html: `<div class="pin" style="background:${c}"><i></i></div>`, iconSize: [22, 22], iconAnchor: [11, 22] });
    L.marker(pickup, { icon: pin('#3B76D9'), title: 'Pickup' }).addTo(g);
    L.marker(dropoff, { icon: pin('#D6372B'), title: 'Drop-off' }).addTo(g);
    L.polyline([pickup, dropoff], { color: '#121c26', weight: 2, dashArray: '6 6', opacity: 0.55 }).addTo(g);
    const pts: [number, number][] = [pickup, dropoff];
    if (rider) {
      L.marker(rider, { icon: L.divIcon({ className: '', html: '<div class="rider-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), title: 'Rider' }).addTo(g);
      pts.push(rider);
    }
    m.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 16 });
  }, [pickup[0], pickup[1], dropoff[0], dropoff[1], rider?.[0], rider?.[1]]);

  return <div ref={el} className="h-64 w-full border border-line" data-testid="route-map" />;
}
