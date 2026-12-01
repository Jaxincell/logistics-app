import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { assignRider, createDelivery, createSender, quote } from '../lib/api';
import { senderLabel, useDirectory } from '../lib/directory';
import { naira, nairaToKobo, SIZE_LABEL } from '../lib/format';
import type { PackageSize, Quote } from '../lib/types';
import MapPicker, { type Point } from '../components/MapPicker';
import { Button, ErrorNote, Field, Input, PageHeader, Panel, Select, TextArea, useToast } from '../components/ui';

const NEW = '__new';

export default function NewDelivery() {
  const nav = useNavigate();
  const toast = useToast();
  const { dir } = useDirectory();
  const idemKey = useRef(crypto.randomUUID());

  // sender
  const [senderId, setSenderId] = useState('');
  const [ns, setNs] = useState({ business: '', name: '', phone: '' });
  // pickup
  const [pAddr, setPAddr] = useState('');
  const [pPoint, setPPoint] = useState<Point | null>(null);
  const [pLandmark, setPLandmark] = useState('');
  const [pName, setPName] = useState('');
  const [pPhone, setPPhone] = useState('');
  // drop-off
  const [dAddr, setDAddr] = useState('');
  const [dPoint, setDPoint] = useState<Point | null>(null);
  const [dLandmark, setDLandmark] = useState('');
  const [rName, setRName] = useState('');
  const [rPhone, setRPhone] = useState('');
  // package
  const [desc, setDesc] = useState('');
  const [size, setSize] = useState<PackageSize>('small');
  const [weight, setWeight] = useState('');
  const [fragile, setFragile] = useState(false);
  const [declared, setDeclared] = useState('');
  const [notes, setNotes] = useState('');
  // money
  const [feePayer, setFeePayer] = useState<'sender' | 'recipient'>('sender');
  const [cod, setCod] = useState('');
  const [override, setOverride] = useState('');
  const [riderId, setRiderId] = useState('');

  const [q, setQ] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = useMemo(() => dir.senders.find((s) => s.id === senderId) ?? null, [dir.senders, senderId]);

  // picking an existing customer pre-fills the pickup details
  useEffect(() => {
    if (!chosen) return;
    if (!pName) setPName(chosen.contact_name);
    if (!pPhone) setPPhone(chosen.contact_phone);
    if (!pAddr && chosen.default_pickup_address) setPAddr(chosen.default_pickup_address);
    if (!pPoint && chosen.default_pickup_lat != null && chosen.default_pickup_lng != null)
      setPPoint({ lat: chosen.default_pickup_lat, lng: chosen.default_pickup_lng });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen?.id]);

  // live price from the two pins
  useEffect(() => {
    if (!pPoint || !dPoint) { setQ(null); setQuoteErr(null); return; }
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const r = await quote({ pickup: pPoint, drop: dPoint, size, fragile });
        if (alive) { setQ(r); setQuoteErr(null); }
      } catch (e) { if (alive) { setQ(null); setQuoteErr((e as Error).message); } }
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [pPoint?.lat, pPoint?.lng, dPoint?.lat, dPoint?.lng, size, fragile]);

  const overrideKobo = override.trim() ? nairaToKobo(override) : null;
  const fee = overrideKobo ?? q?.fee_kobo ?? 0;
  const codKobo = nairaToKobo(cod);
  const dueAtDoor = codKobo + (feePayer === 'recipient' ? fee : 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!senderId) return setError('Choose the customer this delivery is for, or add a new one.');
    if (senderId === NEW && (!ns.name.trim() || !ns.phone.trim())) return setError('Enter the new customer\'s name and phone number.');
    if (!pAddr.trim()) return setError('Enter the pickup address.');
    if (!dAddr.trim()) return setError('Enter the drop-off address.');
    if (!rName.trim() || !rPhone.trim()) return setError('Enter the recipient\'s name and phone number.');
    if (!pPoint || !dPoint) return setError('Drop a pin for both the pickup and the drop-off on the maps.');
    if (!q && overrideKobo == null) return setError(quoteErr ?? 'The price is not ready yet. Check both pins are set.');
    setBusy(true);
    try {
      let sid = senderId;
      if (sid === NEW) {
        const s = await createSender({
          business_name: ns.business.trim() || null, contact_name: ns.name.trim(), contact_phone: ns.phone.trim(),
          default_pickup_address: pAddr.trim() || null, default_pickup_lat: pPoint.lat, default_pickup_lng: pPoint.lng,
        });
        sid = s.id;
        setSenderId(s.id); // so a retry after an error does not create the customer twice
      }
      const d = await createDelivery({
        sender_id: sid, idempotency_key: idemKey.current, source: 'admin',
        pickup_address: pAddr.trim(), pickup_lat: pPoint.lat, pickup_lng: pPoint.lng, pickup_landmark: pLandmark.trim(),
        pickup_contact_name: (pName || ns.name).trim(), pickup_contact_phone: (pPhone || ns.phone).trim(),
        dropoff_address: dAddr.trim(), dropoff_lat: dPoint.lat, dropoff_lng: dPoint.lng, dropoff_landmark: dLandmark.trim(),
        recipient_name: rName.trim(), recipient_phone: rPhone.trim(),
        package_description: desc.trim(), package_size: size, package_weight_kg: Number.isFinite(parseFloat(weight)) ? parseFloat(weight) : null,
        declared_value_kobo: nairaToKobo(declared), is_fragile: fragile, notes: notes.trim(),
        fee_payer: feePayer, cod_amount_kobo: codKobo,
        ...(overrideKobo != null ? { fee_override_kobo: overrideKobo } : {}),
      });
      if (riderId) {
        try { await assignRider(d.id, riderId); } catch (err) { toast(`Booked, but could not assign the rider: ${(err as Error).message}`, true); }
      }
      toast(`Booked ${d.reference}`);
      nav(`/deliveries/${d.id}`);
    } catch (err) {
      setError((err as Error).message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  };

  const assignable = dir.riders.filter((r) => r.status !== 'suspended');

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title="New delivery" sub="Book a pickup for a customer who phoned, messaged or walked in." />
      <ErrorNote error={error} />

      <div className="grid lg:grid-cols-[minmax(0,1fr)_21rem] gap-5 items-start">
        <div className="space-y-5">
          <Panel title="Customer">
            <Field label="Who is sending the package?">
              <Select value={senderId} onChange={(e) => { setSenderId(e.target.value); setError(null); }} aria-label="Customer">
                <option value="">Choose a customer</option>
                {dir.senders.map((s) => <option key={s.id} value={s.id}>{senderLabel(s)}{s.contact_phone ? `, ${s.contact_phone}` : ''}</option>)}
                <option value={NEW}>New customer…</option>
              </Select>
            </Field>
            {senderId === NEW && (
              <div className="grid sm:grid-cols-3 gap-3 mt-3">
                <Field label="Business name" hint="Optional"><Input value={ns.business} onChange={(e) => setNs({ ...ns, business: e.target.value })} /></Field>
                <Field label="Contact name"><Input value={ns.name} onChange={(e) => setNs({ ...ns, name: e.target.value })} /></Field>
                <Field label="Contact phone"><Input inputMode="tel" value={ns.phone} onChange={(e) => setNs({ ...ns, phone: e.target.value })} /></Field>
              </div>
            )}
          </Panel>

          <Panel title="Pickup">
            <MapPicker addressLabel="Pickup address" color="#3B76D9" value={pPoint} address={pAddr}
              onAddress={setPAddr} onChange={setPPoint} />
            <div className="grid sm:grid-cols-3 gap-3 mt-3">
              <Field label="Landmark" hint="Near what? Helps the rider find it"><Input value={pLandmark} onChange={(e) => setPLandmark(e.target.value)} /></Field>
              <Field label="Contact at pickup"><Input value={pName} onChange={(e) => setPName(e.target.value)} /></Field>
              <Field label="Their phone"><Input inputMode="tel" value={pPhone} onChange={(e) => setPPhone(e.target.value)} /></Field>
            </div>
          </Panel>

          <Panel title="Drop-off">
            <MapPicker addressLabel="Drop-off address" color="#D6372B" value={dPoint} address={dAddr}
              onAddress={setDAddr} onChange={setDPoint} />
            <div className="grid sm:grid-cols-3 gap-3 mt-3">
              <Field label="Landmark" hint="Near what? Helps the rider find it"><Input value={dLandmark} onChange={(e) => setDLandmark(e.target.value)} /></Field>
              <Field label="Recipient name"><Input required value={rName} onChange={(e) => setRName(e.target.value)} /></Field>
              <Field label="Recipient phone"><Input required inputMode="tel" value={rPhone} onChange={(e) => setRPhone(e.target.value)} /></Field>
            </div>
          </Panel>

          <Panel title="Package">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="What is it?" className="sm:col-span-2"><Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Red heels, size 38" /></Field>
              <Field label="Size">
                <Select value={size} onChange={(e) => setSize(e.target.value as PackageSize)}>
                  {(Object.keys(SIZE_LABEL) as PackageSize[]).map((s) => <option key={s} value={s}>{SIZE_LABEL[s]}</option>)}
                </Select>
              </Field>
              <Field label="Weight (kg)" hint="Optional"><Input inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></Field>
              <Field label="Declared value (₦)" hint="What it is worth, in case it is lost or damaged"><Input inputMode="decimal" value={declared} onChange={(e) => setDeclared(e.target.value)} /></Field>
              <label className="flex items-center gap-2 mt-6">
                <input type="checkbox" className="h-4 w-4 accent-ink" checked={fragile} onChange={(e) => setFragile(e.target.checked)} />
                <span className="font-medium">Fragile, handle with care</span>
              </label>
              <Field label="Notes for the rider" className="sm:col-span-2"><TextArea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            </div>
          </Panel>
        </div>

        <div className="lg:sticky lg:top-6 space-y-5">
          <Panel title="Price and payment">
            <div className="mb-4">
              <div className="text-muted text-[13px]">Delivery fee</div>
              <div className="text-[34px] font-bold leading-tight num" data-testid="quote-fee">{q || overrideKobo != null ? naira(fee) : '–'}</div>
              <div className="text-[13px] text-muted">
                {q ? `${q.distance_km} km by road${overrideKobo != null ? ', fee changed by you' : ''}` : quoteErr ?? 'Set both pins to see the price.'}
              </div>
            </div>
            <div className="space-y-3">
              <Field label="Who pays the delivery fee?">
                <Select value={feePayer} onChange={(e) => setFeePayer(e.target.value as 'sender' | 'recipient')}>
                  <option value="sender">The sender pays</option>
                  <option value="recipient">The recipient pays at the door</option>
                </Select>
              </Field>
              <Field label="Collect money for the goods (₦)" hint="Leave empty if the recipient has already paid">
                <Input inputMode="decimal" value={cod} onChange={(e) => setCod(e.target.value)} />
              </Field>
              <Field label="Change the fee (₦)" hint="Only for a special price. Leave empty to use the quote">
                <Input inputMode="decimal" value={override} onChange={(e) => setOverride(e.target.value)} />
              </Field>
              <div className="rounded-md bg-ground px-3 py-2 text-[14px]">
                Rider collects <b className="num">{naira(dueAtDoor)}</b> at the door
              </div>
              <Field label="Assign a rider now" hint="Optional. You can also do it from the board">
                <Select value={riderId} onChange={(e) => setRiderId(e.target.value)}>
                  <option value="">Decide later</option>
                  {assignable.map((r) => <option key={r.id} value={r.id}>{dir.riderName(r.id)}{r.status === 'available' ? ' (online)' : ''}</option>)}
                </Select>
              </Field>
            </div>
            <Button tone="primary" type="submit" className="w-full mt-4" disabled={busy}>{busy ? 'Booking' : 'Book delivery'}</Button>
          </Panel>
        </div>
      </div>
    </form>
  );
}
