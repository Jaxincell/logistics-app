import { useCallback, useEffect, useMemo, useState } from 'react';
import { addRider, listDeliveries, updateProfile, updateRider } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDirectory } from '../lib/directory';
import { useLiveRefresh } from '../lib/live';
import { ago, ACTIVE } from '../lib/format';
import type { Delivery, Rider } from '../lib/types';
import { Button, Empty, ErrorNote, Field, Input, Modal, PageHeader, Select, Spinner, TextArea, telLink, useToast } from '../components/ui';

const STATUS_TEXT = { available: 'Online', offline: 'Offline', busy: 'Busy', suspended: 'Suspended' } as const;
const STATUS_DOT = { available: '#2E9E55', offline: '#8A97A4', busy: '#F6B800', suspended: '#D6372B' } as const;
const VEHICLE = { bike: 'Motorbike', tricycle: 'Tricycle', car: 'Car', van: 'Van' } as const;

export default function Riders() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const { dir, reload, error } = useDirectory();
  const [jobs, setJobs] = useState<Delivery[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [edit, setEdit] = useState<Rider | null>(null);
  const [adding, setAdding] = useState(false);

  const loadJobs = useCallback(async () => {
    try { setJobs(await listDeliveries(300)); } catch { /* the table still works without counts */ }
    setLoaded(true);
  }, []);
  useEffect(() => { loadJobs(); }, [loadJobs]);
  useLiveRefresh(['riders', 'deliveries'], () => { reload(); loadJobs(); });

  const activeCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of jobs) if (d.rider_id && ACTIVE.includes(d.status)) m.set(d.rider_id, (m.get(d.rider_id) ?? 0) + 1);
    return m;
  }, [jobs]);

  const profileOf = (r: Rider) => dir.profiles.find((p) => p.id === r.profile_id);

  return (
    <div>
      <PageHeader title="Riders" sub="Your fleet. Riders appear online when they open their app."
        actions={isAdmin ? <Button tone="primary" onClick={() => setAdding(true)}>Add rider</Button> : undefined} />
      <ErrorNote error={error} />
      <div className="bg-surface border border-line rounded-lg overflow-x-auto">
        {!loaded ? <Spinner /> : dir.riders.length === 0 ? (
          <Empty title="No riders yet">
            {isAdmin ? 'Create each rider\'s login in Supabase (Authentication, then Users, then Add user), then press Add rider here to turn it into a rider.' : 'An admin needs to add riders first.'}
          </Empty>
        ) : (
          <table className="w-full text-[14px] min-w-[760px]">
            <thead>
              <tr className="text-left text-muted text-[13px] border-b border-line">
                <th className="font-semibold px-4 py-2.5">Rider</th>
                <th className="font-semibold px-3 py-2.5">Status</th>
                <th className="font-semibold px-3 py-2.5">Vehicle</th>
                <th className="font-semibold px-3 py-2.5">Jobs now</th>
                <th className="font-semibold px-3 py-2.5">Checked</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {dir.riders.map((r) => {
                const p = profileOf(r);
                return (
                  <tr key={r.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-semibold">{p?.full_name || p?.email || 'Rider'}</div>
                      <div className="text-[13px] text-muted">{telLink(p?.phone)}</div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: STATUS_DOT[r.status] }} />{STATUS_TEXT[r.status]}</span>
                      <div className="text-[12.5px] text-muted">seen {ago(r.last_seen_at)}</div>
                    </td>
                    <td className="px-3 py-3">{VEHICLE[r.vehicle]}{r.plate_number ? <div className="text-[13px] text-muted">{r.plate_number}</div> : null}</td>
                    <td className="px-3 py-3 num">{activeCount.get(r.id) ?? 0}</td>
                    <td className="px-3 py-3">{r.id_verified ? 'ID verified' : <span className="text-muted">Not verified</span>}</td>
                    <td className="px-4 py-3 text-right"><Button small onClick={() => setEdit(r)}>Edit</Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {edit && <EditRider rider={edit} name={profileOf(edit)?.full_name || 'Rider'} onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); reload(); toast('Rider updated'); }} />}
      {adding && <AddRider onClose={() => setAdding(false)} onAdded={() => { setAdding(false); reload(); toast('Rider added'); }} />}
    </div>
  );
}

function EditRider({ rider, name, onClose, onSaved }: { rider: Rider; name: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    vehicle: rider.vehicle, plate: rider.plate_number ?? '', verified: rider.id_verified,
    gName: rider.guarantor_name ?? '', gPhone: rider.guarantor_phone ?? '', notes: rider.notes ?? '',
    suspended: rider.status === 'suspended',
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await updateRider(rider.id, {
        vehicle: f.vehicle, plate_number: f.plate.trim() || null, id_verified: f.verified,
        guarantor_name: f.gName.trim() || null, guarantor_phone: f.gPhone.trim() || null, notes: f.notes.trim() || null,
        status: f.suspended ? 'suspended' : rider.status === 'suspended' ? 'offline' : rider.status,
      });
      onSaved();
    } catch (e) { toast((e as Error).message, true); setBusy(false); }
  };
  return (
    <Modal title={`Edit ${name}`} onClose={onClose} wide>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Vehicle"><Select value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value as Rider['vehicle'] })}>
          {Object.entries(VEHICLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Plate number"><Input value={f.plate} onChange={(e) => setF({ ...f, plate: e.target.value })} /></Field>
        <Field label="Guarantor name"><Input value={f.gName} onChange={(e) => setF({ ...f, gName: e.target.value })} /></Field>
        <Field label="Guarantor phone"><Input inputMode="tel" value={f.gPhone} onChange={(e) => setF({ ...f, gPhone: e.target.value })} /></Field>
        <Field label="Notes" className="sm:col-span-2"><TextArea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-ink" checked={f.verified} onChange={(e) => setF({ ...f, verified: e.target.checked })} /><span className="font-medium">ID checked</span></label>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-ink" checked={f.suspended} onChange={(e) => setF({ ...f, suspended: e.target.checked })} /><span className="font-medium">Suspended, cannot take jobs</span></label>
      </div>
      <div className="flex justify-end gap-2 mt-5"><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={save} disabled={busy}>Save changes</Button></div>
    </Modal>
  );
}

function AddRider({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const toast = useToast();
  const { dir } = useDirectory();
  const [pid, setPid] = useState('');
  const [vehicle, setVehicle] = useState<Rider['vehicle']>('bike');
  const [plate, setPlate] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const riderIds = new Set(dir.riders.map((r) => r.profile_id));
  const candidates = dir.profiles.filter((p) => p.role === 'sender' && !riderIds.has(p.id));

  const add = async () => {
    setBusy(true);
    try {
      await addRider(pid, { vehicle, plate_number: plate.trim() || null });
      const patch: { full_name?: string; phone?: string | null } = {};
      if (name.trim()) patch.full_name = name.trim();
      if (phone.trim()) patch.phone = phone.trim();
      if (Object.keys(patch).length) await updateProfile(pid, patch);
      onAdded();
    }
    catch (e) { toast((e as Error).message, true); setBusy(false); }
  };
  return (
    <Modal title="Add a rider" onClose={onClose}>
      {candidates.length === 0 ? (
        <p className="text-muted">
          No logins are waiting. First create the rider's login in Supabase: Authentication, then Users, then Add user (tick Auto Confirm User).
          Their name appears here once they have a login.
        </p>
      ) : (
        <div className="space-y-3">
          <Field label="Person"><Select value={pid} aria-label="Person" onChange={(e) => {
            setPid(e.target.value);
            const p = candidates.find((c) => c.id === e.target.value);
            setName(p?.full_name ?? ''); setPhone(p?.phone ?? '');
          }}>
            <option value="">Choose a login</option>
            {candidates.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email || p.phone}{p.email && p.full_name ? `, ${p.email}` : ''}</option>)}
          </Select></Field>
          <Field label="Rider's name" hint="Shown to dispatchers and recipients"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Phone"><Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          <Field label="Vehicle"><Select value={vehicle} onChange={(e) => setVehicle(e.target.value as Rider['vehicle'])}>
            {Object.entries(VEHICLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Plate number" hint="Optional"><Input value={plate} onChange={(e) => setPlate(e.target.value)} /></Field>
          <div className="flex justify-end gap-2 pt-2"><Button onClick={onClose}>Cancel</Button><Button tone="primary" disabled={!pid || busy} onClick={add}>Add rider</Button></div>
        </div>
      )}
    </Modal>
  );
}
