import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  assignRider, cancelDelivery, getCodFor, getDelivery, getEvents, getSecrets, resetCodeAttempts,
  setPaymentStatus, setStatus, unassignRider,
} from '../lib/api';
import { useDirectory } from '../lib/directory';
import { useLiveRefresh } from '../lib/live';
import { ago, dateTime, naira, SIZE_LABEL, STATUS_LABEL, trackingEnabled, trackingUrl } from '../lib/format';
import type { CodCollection, Delivery, DeliveryEvent, Secrets } from '../lib/types';
import RouteMap from '../components/RouteMap';
import { Button, Empty, ErrorNote, Field, KV, Modal, Panel, Select, Spinner, StatusBadge, TextArea, telLink, useToast } from '../components/ui';

type Ask = { title: string; label: string; confirm: string; danger?: boolean; run: (reason: string) => Promise<unknown> } | null;

export default function DeliveryDetail() {
  const { id = '' } = useParams();
  const toast = useToast();
  const { dir, reload: reloadDir } = useDirectory();
  const [d, setD] = useState<Delivery | null | undefined>(undefined);
  const [secrets, setSecrets] = useState<Secrets | null>(null);
  const [events, setEvents] = useState<DeliveryEvent[]>([]);
  const [cod, setCod] = useState<CodCollection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const [ask, setAsk] = useState<Ask>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [del, sec, ev, c] = await Promise.all([getDelivery(id), getSecrets(id), getEvents(id), getCodFor(id)]);
      setD(del); setSecrets(sec); setEvents(ev); setCod(c); setError(null);
    } catch (e) { setError((e as Error).message); setD((x) => (x === undefined ? null : x)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useLiveRefresh(['deliveries', 'delivery_events', 'riders'], () => { load(); reloadDir(); }, 10000);

  // run an action, show the result, reload
  const act = async (fn: () => Promise<unknown>, okText: string) => {
    setBusy(true);
    try { await fn(); toast(okText); await load(); await reloadDir(); }
    catch (e) { toast((e as Error).message, true); }
    finally { setBusy(false); }
  };

  if (d === undefined) return <Spinner label="Loading delivery" />;
  if (d === null) {
    return (
      <div>
        <ErrorNote error={error} />
        <Empty title="Delivery not found">It may have been removed, or the link is wrong. <Link to="/" className="underline">Back to deliveries</Link></Empty>
      </div>
    );
  }

  const rider = dir.riders.find((r) => r.id === d.rider_id) ?? null;
  const live = ['assigned', 'heading_to_pickup', 'picked_up', 'in_transit'].includes(d.status);
  const riderPos: [number, number] | null =
    live && rider?.current_lat != null && rider.current_lng != null ? [rider.current_lat, rider.current_lng] : null;
  const canAssign = d.status === 'requested' || d.status === 'assigned';
  const assignable = dir.riders.filter((r) => r.status !== 'suspended' && r.id !== d.rider_id);
  const locked = (secrets?.failed_attempts ?? 0) >= 5;
  const dueAtDoor = d.cod_amount_kobo + (d.fee_payer === 'recipient' ? d.delivery_fee_kobo : 0);

  const openAsk = (a: NonNullable<Ask>) => { setReason(''); setAsk(a); };
  const submitAsk = async () => {
    if (!ask) return;
    if (!reason.trim()) { toast('Please give a reason first.', true); return; }
    const a = ask;
    setAsk(null);
    await act(() => a.run(reason.trim()), a.confirm === 'Cancel delivery' ? 'Delivery cancelled' : 'Updated');
  };

  const actor = (e: DeliveryEvent) => {
    const p = e.actor_id ? dir.profiles.find((x) => x.id === e.actor_id) : null;
    return p?.full_name || (e.actor_role ? e.actor_role : 'System');
  };
  const eventText = (e: DeliveryEvent): ReactNode => {
    if (e.event_type === 'created') return 'Booked';
    if (e.event_type === 'assignment') return e.note ?? 'Rider assigned';
    return STATUS_LABEL[e.to_status!] ?? e.to_status;
  };

  return (
    <div>
      <div className="mb-4 text-[14px]"><Link to="/" className="text-muted hover:text-ink underline underline-offset-2">Deliveries</Link></div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[26px] font-bold tracking-tight num">{d.reference}</h1>
          <StatusBadge status={d.status} />
          <span className="text-muted text-[14px]">booked {ago(d.created_at)}</span>
        </div>
        {trackingEnabled && (
          <Button onClick={() => { navigator.clipboard?.writeText(trackingUrl(d.tracking_token)).then(() => toast('Tracking link copied. Send it to the recipient.')); }}>
            Copy tracking link
          </Button>
        )}
      </div>
      <ErrorNote error={error} />

      <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-5 items-start">
        <div className="space-y-5">
          <Panel title="Route">
            <RouteMap pickup={[d.pickup_lat, d.pickup_lng]} dropoff={[d.dropoff_lat, d.dropoff_lng]} rider={riderPos} />
            {riderPos && <p className="text-[13px] text-muted mt-2">Rider last seen {ago(rider?.last_seen_at)}.</p>}
            <div className="grid sm:grid-cols-2 gap-6 mt-4">
              <dl>
                <dt className="font-bold text-[#163F86]">Pickup</dt>
                <dd className="mt-1">{d.pickup_address}</dd>
                {d.pickup_landmark && <dd className="text-muted">Landmark: {d.pickup_landmark}</dd>}
                <dd className="mt-1">{d.pickup_contact_name} · {telLink(d.pickup_contact_phone)}</dd>
                {d.picked_up_at && <dd className="text-muted text-[13px] mt-1">Picked up {dateTime(d.picked_up_at)}</dd>}
              </dl>
              <dl>
                <dt className="font-bold text-bad">Drop-off</dt>
                <dd className="mt-1">{d.dropoff_address}</dd>
                {d.dropoff_landmark && <dd className="text-muted">Landmark: {d.dropoff_landmark}</dd>}
                <dd className="mt-1">{d.recipient_name} · {telLink(d.recipient_phone)}</dd>
                {d.delivered_at && <dd className="text-muted text-[13px] mt-1">Delivered {dateTime(d.delivered_at)}{d.received_by ? `, received by ${d.received_by}` : ''}</dd>}
              </dl>
            </div>
          </Panel>

          <Panel title="Package">
            <dl>
              <KV k="Contents">{d.package_description || '–'}</KV>
              <KV k="Size">{SIZE_LABEL[d.package_size]}{d.package_weight_kg ? `, ${d.package_weight_kg} kg` : ''}</KV>
              <KV k="Fragile">{d.is_fragile ? 'Yes, handle with care' : 'No'}</KV>
              <KV k="Declared value">{naira(d.declared_value_kobo)}</KV>
              {d.notes && <KV k="Notes">{d.notes}</KV>}
              {d.package_photo_url && <KV k="Pickup photo"><a className="underline" href={d.package_photo_url} target="_blank" rel="noreferrer">Open photo</a></KV>}
              {d.proof_photo_url && <KV k="Proof of delivery"><a className="underline" href={d.proof_photo_url} target="_blank" rel="noreferrer">Open photo</a></KV>}
              {d.failure_reason && <KV k="Why it failed">{d.failure_reason}</KV>}
              {d.cancel_reason && <KV k="Why cancelled">{d.cancel_reason}</KV>}
            </dl>
          </Panel>

          <Panel title="History">
            <ol className="space-y-3">
              {events.map((e) => (
                <li key={e.id} className="flex gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ink" />
                  <div>
                    <div className="font-semibold">{eventText(e)}</div>
                    <div className="text-[13px] text-muted">
                      {dateTime(e.created_at)} · {actor(e)}{e.event_type === 'status' && e.note ? ` · ${e.note}` : ''}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Rider">
            {d.rider_id ? (
              <div className="mb-3">
                <div className="font-bold text-[16px]">{dir.riderName(d.rider_id)}</div>
                <div className="text-muted text-[14px]">{telLink(dir.riderPhone(d.rider_id))}{rider ? ` · ${rider.vehicle}${rider.plate_number ? ` ${rider.plate_number}` : ''}` : ''}</div>
              </div>
            ) : <p className="text-muted mb-3">No rider yet.</p>}
            {canAssign && (
              <div className="space-y-2">
                <Select aria-label="Choose a rider" value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">{d.rider_id ? 'Change rider' : 'Choose a rider'}</option>
                  {assignable.map((r) => <option key={r.id} value={r.id}>{dir.riderName(r.id)}{r.status === 'available' ? ' (online)' : ''}</option>)}
                </Select>
                <div className="flex gap-2">
                  <Button tone="primary" disabled={!pick || busy} onClick={() => act(() => assignRider(d.id, pick).then(() => setPick('')), 'Rider assigned')}>
                    {d.rider_id ? 'Reassign' : 'Assign'}
                  </Button>
                  {d.rider_id && (
                    <Button disabled={busy} onClick={() => act(() => unassignRider(d.id), 'Rider removed. Back in the queue.')}>Remove rider</Button>
                  )}
                </div>
              </div>
            )}
            {d.status === 'heading_to_pickup' && (
              <Button className="mt-2" disabled={busy} onClick={() => act(() => unassignRider(d.id), 'Rider removed. Back in the queue.')}>Remove rider</Button>
            )}
          </Panel>

          <Panel title="Money">
            <dl>
              <KV k="Delivery fee"><span className="num font-semibold">{naira(d.delivery_fee_kobo)}</span>, paid by the {d.fee_payer}</KV>
              <KV k="Fee status">
                <span className="capitalize">{d.payment_status}</span>
                {d.payment_status !== 'paid' && (
                  <button className="ml-2 underline text-[13px]" disabled={busy}
                    onClick={() => act(() => setPaymentStatus(d.id, 'paid'), 'Marked as paid')}>Mark as paid</button>
                )}
              </KV>
              <KV k="Goods money"><span className="num">{naira(d.cod_amount_kobo)}</span></KV>
              <KV k="Rider collects"><span className="num font-semibold">{naira(dueAtDoor)}</span> at the door</KV>
              {cod && (
                <>
                  <KV k="Collected"><span className="num">{naira(cod.collected_kobo)}</span>{cod.collected_kobo !== cod.expected_kobo && <span className="text-bad"> (expected {naira(cod.expected_kobo)})</span>}</KV>
                  <KV k="Handed to us">{cod.remitted_at ? `Yes, ${dateTime(cod.remitted_at)}` : 'Not yet'}</KV>
                </>
              )}
            </dl>
          </Panel>

          <Panel title="Codes">
            {secrets ? (
              <>
                <dl>
                  <KV k="Pickup code"><span className="text-[20px] font-bold num tracking-widest">{secrets.pickup_code}</span></KV>
                  <KV k="Delivery code"><span className="text-[20px] font-bold num tracking-widest">{secrets.delivery_code}</span></KV>
                </dl>
                <p className="text-[13px] text-muted mt-1">The sender gives the pickup code to the rider. The recipient gives the delivery code to the rider.</p>
                {secrets.failed_attempts > 0 && (
                  <div className="mt-3 rounded-md bg-bad/5 border border-bad/30 px-3 py-2 text-[14px]">
                    {locked ? 'Locked after 5 wrong codes.' : `${secrets.failed_attempts} wrong code${secrets.failed_attempts > 1 ? 's' : ''} entered.`}
                    <button className="ml-2 underline" disabled={busy} onClick={() => act(() => resetCodeAttempts(d.id), 'Code attempts reset')}>Reset</button>
                  </div>
                )}
              </>
            ) : <p className="text-muted">Codes are not available.</p>}
          </Panel>

          {['requested', 'assigned', 'heading_to_pickup', 'picked_up', 'in_transit', 'failed'].includes(d.status) && (
            <Panel title="Problems">
              <div className="flex flex-wrap gap-2">
                {['picked_up', 'in_transit'].includes(d.status) && (
                  <Button disabled={busy} onClick={() => openAsk({
                    title: 'Mark as failed', label: 'What went wrong?', confirm: 'Mark as failed',
                    run: (r) => setStatus(d.id, 'failed', { failure_reason: r }),
                  })}>Mark as failed</Button>
                )}
                {['picked_up', 'failed'].includes(d.status) && (
                  <Button disabled={busy} onClick={() => act(() => setStatus(d.id, 'returned'), 'Marked as returned to sender')}>Returned to sender</Button>
                )}
                {d.status === 'failed' && (
                  <Button disabled={busy} onClick={() => act(() => setStatus(d.id, 'requested'), 'Back in the queue for another try')}>Send out again</Button>
                )}
                {['requested', 'assigned', 'heading_to_pickup', 'failed'].includes(d.status) && (
                  <Button tone="danger" disabled={busy} onClick={() => openAsk({
                    title: 'Cancel this delivery', label: 'Why is it being cancelled?', confirm: 'Cancel delivery', danger: true,
                    run: (r) => cancelDelivery(d.id, r),
                  })}>Cancel delivery</Button>
                )}
              </div>
            </Panel>
          )}
        </div>
      </div>

      {ask && (
        <Modal title={ask.title} onClose={() => setAsk(null)}>
          <Field label={ask.label}><TextArea autoFocus rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-2 mt-4">
            <Button onClick={() => setAsk(null)}>Keep as it is</Button>
            <Button tone={ask.danger ? 'danger' : 'primary'} onClick={submitAsk}>{ask.confirm}</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
