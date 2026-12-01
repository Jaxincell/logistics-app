import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { configured } from './lib/supabase';
import Layout from './Layout';
import Login from './pages/Login';
import Deliveries from './pages/Deliveries';
import NewDelivery from './pages/NewDelivery';
import DeliveryDetail from './pages/DeliveryDetail';
import Riders from './pages/Riders';
import People from './pages/People';
import Cash from './pages/Cash';
import Settings from './pages/Settings';
import { Spinner } from './components/ui';

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="min-h-full grid place-items-center p-6"><div className="max-w-md w-full">{children}</div></div>;
}

export default function App() {
  const { loading, session, profile, isStaff, isAdmin, signOut } = useAuth();

  if (!configured) {
    return (
      <Centered>
        <h1 className="text-xl font-bold mb-2">Connect the database</h1>
        <p className="text-muted">
          This site is missing its two Supabase settings, <code>VITE_SUPABASE_URL</code> and{' '}
          <code>VITE_SUPABASE_ANON_KEY</code>. Add them in Vercel under Settings, then Environment Variables, and redeploy.
        </p>
      </Centered>
    );
  }
  if (loading) return <Centered><Spinner /></Centered>;
  if (!session) return <Login />;
  if (!isStaff) {
    return (
      <Centered>
        <h1 className="text-xl font-bold mb-2">No dashboard access</h1>
        <p className="text-muted mb-4">
          {profile ? `You are signed in as ${profile.email ?? 'this account'}, which is a ${profile.role} account.` : 'This account has no profile yet.'}{' '}
          Ask an admin to make you a dispatcher.
        </p>
        <button className="rounded-md border border-line bg-white px-4 py-2 font-semibold" onClick={signOut}>Sign out</button>
      </Centered>
    );
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Deliveries />} />
        <Route path="new" element={<NewDelivery />} />
        <Route path="deliveries/:id" element={<DeliveryDetail />} />
        <Route path="riders" element={<Riders />} />
        <Route path="cash" element={<Cash />} />
        <Route path="settings" element={<Settings />} />
        <Route path="people" element={isAdmin ? <People /> : <Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
