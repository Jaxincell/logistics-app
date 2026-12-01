import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { Button, Field, Input } from '../components/ui';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) setError(error.message === 'Invalid login credentials' ? 'That email and password do not match. Check them and try again.' : error.message);
    setBusy(false);
  };

  return (
    <div className="min-h-full grid md:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
      <div className="hidden md:flex bg-rail text-white flex-col justify-between p-10">
        <div className="h-1.5 w-16 bg-danfo" />
        <div>
          <p className="text-[34px] font-bold leading-tight tracking-tight max-w-md">Every package, every rider, one board.</p>
          <p className="text-white/65 mt-3 max-w-sm">Book pickups, assign riders, follow each delivery to the door and keep the cash straight.</p>
        </div>
        <div className="text-white/40 text-[13px]">Dispatch dashboard</div>
      </div>
      <div className="grid place-items-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div>
            <h1 className="text-[26px] font-bold tracking-tight">Sign in</h1>
            <p className="text-muted">Dispatchers and admins only.</p>
          </div>
          {error && <div role="alert" className="rounded-md border border-bad/30 bg-bad/5 text-bad px-3 py-2 text-[14px]">{error}</div>}
          <Field label="Email"><Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Button tone="primary" type="submit" className="w-full" disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</Button>
        </form>
      </div>
    </div>
  );
}
