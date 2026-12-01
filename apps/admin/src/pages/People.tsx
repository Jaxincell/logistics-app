import { useState } from 'react';
import { setActive, setRole, updateProfile } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDirectory } from '../lib/directory';
import type { Profile, Role } from '../lib/types';
import { Button, ErrorNote, Field, Input, Modal, PageHeader, Select, Spinner, useToast } from '../components/ui';

export default function People() {
  const toast = useToast();
  const { profile: me } = useAuth();
  const { dir, reload, error } = useDirectory();
  const [busy, setBusy] = useState<string | null>(null);
  const [edit, setEdit] = useState<Profile | null>(null);

  const run = async (p: Profile, fn: () => Promise<unknown>, text: string) => {
    setBusy(p.id);
    try { await fn(); await reload(); toast(text); } catch (e) { toast((e as Error).message, true); }
    setBusy(null);
  };

  return (
    <div>
      <PageHeader title="People" sub="Everyone who has a login. Only admins can change roles." />
      <ErrorNote error={error} />
      <div className="bg-surface border border-line rounded-lg overflow-x-auto">
        {dir.profiles.length === 0 ? <Spinner /> : (
          <table className="w-full text-[14px] min-w-[640px]">
            <thead>
              <tr className="text-left text-muted text-[13px] border-b border-line">
                <th className="font-semibold px-4 py-2.5">Name</th>
                <th className="font-semibold px-3 py-2.5">Contact</th>
                <th className="font-semibold px-3 py-2.5">Role</th>
                <th className="font-semibold px-3 py-2.5">Access</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {dir.profiles.map((p) => {
                const self = p.id === me?.id;
                return (
                  <tr key={p.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-3 font-semibold">{p.full_name || '–'}{self && <span className="ml-2 text-muted font-normal">(you)</span>}</td>
                    <td className="px-3 py-3"><div>{p.email ?? '–'}</div><div className="text-[13px] text-muted">{p.phone ?? ''}</div></td>
                    <td className="px-3 py-3">
                      {p.role === 'rider' ? <span>Rider <span className="text-muted text-[13px]">(manage on Riders)</span></span> : (
                        <Select aria-label={`Role for ${p.full_name || p.email}`} value={p.role} disabled={self || busy === p.id} className="max-w-[11rem]"
                          onChange={(e) => run(p, () => setRole(p.id, e.target.value as Role), 'Role changed')}>
                          <option value="admin">Admin</option>
                          <option value="dispatcher">Dispatcher</option>
                          <option value="sender">Sender (customer)</option>
                        </Select>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <label className="inline-flex items-center gap-2">
                        <input type="checkbox" className="h-4 w-4 accent-ink" checked={p.is_active} disabled={self || busy === p.id}
                          onChange={(e) => run(p, () => setActive(p.id, e.target.checked), e.target.checked ? 'Account switched on' : 'Account switched off')} />
                        {p.is_active ? 'Active' : 'Switched off'}
                      </label>
                    </td>
                    <td className="px-4 py-3 text-right"><Button small onClick={() => setEdit(p)}>Edit</Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {edit && <EditPerson person={edit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await reload(); toast('Details saved'); }} />}
      <p className="text-[13px] text-muted mt-3">Dispatchers can book and assign deliveries. Admins can also change prices, settings and roles.</p>
    </div>
  );
}

function EditPerson({ person, onClose, onSaved }: { person: Profile; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(person.full_name);
  const [phone, setPhone] = useState(person.phone ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await updateProfile(person.id, { full_name: name.trim(), phone: phone.trim() || null }); onSaved(); }
    catch (e) {
      const m = (e as Error).message;
      toast(/profiles_phone_key|duplicate/.test(m) ? 'Another person already has that phone number.' : m, true);
      setBusy(false);
    }
  };
  return (
    <Modal title="Edit details" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Full name" hint="Riders and dispatchers are shown by this name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Phone"><Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <p className="text-[13px] text-muted">Email: {person.email ?? '–'}</p>
        <div className="flex justify-end gap-2 pt-2"><Button onClick={onClose}>Cancel</Button><Button tone="primary" disabled={busy} onClick={save}>Save</Button></div>
      </div>
    </Modal>
  );
}
