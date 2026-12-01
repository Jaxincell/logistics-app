import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { assignRider, listDeliveries } from '../lib/api';
import { useDirectory } from '../lib/directory';
import { useLiveRefresh } from '../lib/live';
import { ago, naira, STATUS_TONE } from '../lib/format';
import type { Delivery, DeliveryStatus } from '../lib/types';
import { Button, Empty, ErrorNote, Input, PageHeader, Spinner, StatusBadge, useToast } from '../components/ui';

const LANES: Array<{ key: string; label: string; statuses: DeliveryStatus[] | null; tone: DeliveryStatus }> = [
  { key: 'waiting', label: 'Waiting for rider', statuses: ['requested'], tone: 'requested' },
  { key: 'assigned', label: 'Rider assigned', statuses: ['assigned', 'heading_to_pickup'], tone: 'assigned' },
  { key: 'moving', label: 'On the move', statuses: ['picked_up', 'in_transit'], tone: 'in_transit' },
  { key: 'problems', label: 'Failed', statuses: ['failed'], tone: 'failed' },
  { key: 'done', label: 'Finished', statuses: ['delivered', 'returned', 'cancelled'], tone: 'delivered' },
  { key: 'all', label: 'All', statuses: null, tone: 'cancelled' },
];

export default function Deliveries() {
  const toast = useToast();
  const nav = useNavigate();
  const { dir, reload: reloadDir } = useDirectory();
  const [rows, setRows] = useState<Delivery[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lane, setLane] = useState('waiting');
  const [q, setQ] = useState('');
  const [laneChosen, setLaneChosen] = useState(false);

  const load = useCallback(async () => {
    try { setRows(await listDeliveries()); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(['deliveries'], () => { load(); reloadDir(); });

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const l of LANES) c[l.key] = (rows ?? []).filter((r) => !l.statuses || l.statuses.includes(r.status)).length;
    return c;
  }, [rows]);

  // First time in: if nothing is waiting, open on the lane that has work.
  useEffect(() => {
    if (!rows || laneChosen) return;
    if (counts.waiting === 0) setLane(counts.assigned ? 'assigned' : counts.moving ? 'moving' : 'all');
  }, [rows, counts, laneChosen]);

  const shown = useMemo(() => {
    const L = LANES.find((l) => l.key === lane)!;
    const needle = q.trim().toLowerCase();
    return (rows ?? [])
      .filter((r) => !L.statuses || L.statuses.includes(r.status))
      .filter((r) => {
        if (!needle) return true;
        const hay = [r.reference, r.recipient_name, r.recipient_phone, r.pickup_address, r.dropoff_address,
          dir.senderName(r.sender_id), dir.riderName(r.rider_id)].join(' ').toLowerCase();
        return hay.includes(needle);
      });
  }, [rows, lane, q, dir]);

  const quickAssign = async (d: Delivery, riderId: string) => {
    if (!riderId) return;
    try {
      await assignRider(d.id, riderId);
      toast(`${d.reference} assigned to ${dir.riderName(riderId)}`);
      load();
    } catch (e) { toast((e as Error).message, true); }
  };

  const assignable = dir.riders.filter((r) => r.status !== 'suspended');

  return (
    <div>
      <PageHeader title="Deliveries" sub="Live board. It updates by itself when a rider moves a delivery along."
        actions={<Link to="/new"><Button tone="primary">New delivery</Button></Link>} />
      <ErrorNote error={error} />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-line border border-line rounded-lg overflow-hidden mb-4" role="tablist">
        {LANES.map((l) => {
          const active = l.key === lane;
          return (
            <button key={l.key} role="tab" aria-selected={active}
              onClick={() => { setLane(l.key); setLaneChosen(true); }}
              className={`text-left px-4 py-3 bg-surface hover:bg-ground/60 ${active ? 'ring-2 ring-inset ring-ink' : ''}`}
              style={{ borderTop: `4px solid ${STATUS_TONE[l.tone].bar}` }}>
              <div className="text-[26px] font-bold leading-none num">{rows ? counts[l.key] : '–'}</div>
              <div className="text-[13px] text-muted mt-1">{l.label}</div>
            </button>
          );
        })}
      </div>

      <div className="mb-3 max-w-sm">
        <Input aria-label="Search deliveries" placeholder="Search reference, name, phone, address or rider"
          value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="bg-surface border border-line rounded-lg overflow-x-auto">
        {!rows ? <Spinner label="Loading deliveries" /> : shown.length === 0 ? (
          <Empty title={q ? 'Nothing matches that search' : 'Nothing here right now'}>
            {q ? 'Try a different word, or switch to All.' : lane === 'waiting' ? 'New bookings that need a rider will show up here.' : 'Deliveries in this stage will show up here.'}
          </Empty>
        ) : (
          <table className="w-full text-[14px] min-w-[820px]">
            <thead>
              <tr className="text-left text-muted text-[13px] border-b border-line">
                <th className="font-semibold px-4 py-2.5">Delivery</th>
                <th className="font-semibold px-3 py-2.5">Status</th>
                <th className="font-semibold px-3 py-2.5">From and to</th>
                <th className="font-semibold px-3 py-2.5">Customer</th>
                <th className="font-semibold px-3 py-2.5">Rider</th>
                <th className="font-semibold px-4 py-2.5 text-right">Fee</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id} className="border-b border-line last:border-0 hover:bg-ground/50 cursor-pointer"
                  onClick={() => nav(`/deliveries/${d.id}`)}>
                  <td className="px-4 py-3 align-top">
                    <Link to={`/deliveries/${d.id}`} className="font-bold underline-offset-2 hover:underline whitespace-nowrap" onClick={(e) => e.stopPropagation()}>{d.reference}</Link>
                    <div className="text-[12.5px] text-muted">{ago(d.created_at)}</div>
                  </td>
                  <td className="px-3 py-3 align-top"><StatusBadge status={d.status} /></td>
                  <td className="px-3 py-3 align-top max-w-[300px]">
                    <div className="truncate" title={d.pickup_address}>{d.pickup_address}</div>
                    <div className="truncate text-muted" title={d.dropoff_address}>to {d.dropoff_address}</div>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <div>{dir.senderName(d.sender_id)}</div>
                    <div className="text-[12.5px] text-muted">for {d.recipient_name}</div>
                  </td>
                  <td className="px-3 py-3 align-top" onClick={(e) => e.stopPropagation()}>
                    {d.status === 'requested' ? (
                      <select aria-label={`Assign a rider to ${d.reference}`} defaultValue=""
                        className="rounded-md border border-line bg-white px-2 py-1.5 text-[13.5px]"
                        onChange={(e) => quickAssign(d, e.target.value)}>
                        <option value="">Assign rider</option>
                        {assignable.map((r) => <option key={r.id} value={r.id}>{dir.riderName(r.id)}{r.status === 'available' ? ' (online)' : ''}</option>)}
                      </select>
                    ) : d.rider_id ? dir.riderName(d.rider_id) : <span className="text-muted">–</span>}
                  </td>
                  <td className="px-4 py-3 align-top text-right num">
                    <div className="font-semibold">{naira(d.delivery_fee_kobo)}</div>
                    {d.cod_amount_kobo > 0 && <div className="text-[12.5px] text-muted">COD {naira(d.cod_amount_kobo)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="text-[12.5px] text-muted mt-2">Showing the latest 300 deliveries.</p>
    </div>
  );
}
