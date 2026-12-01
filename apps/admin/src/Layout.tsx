import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from './lib/auth';

const NAV: Array<{ to: string; label: string; admin?: boolean; end?: boolean }> = [
  { to: '/', label: 'Deliveries', end: true },
  { to: '/new', label: 'New delivery' },
  { to: '/riders', label: 'Riders' },
  { to: '/cash', label: 'Cash and pay' },
  { to: '/people', label: 'People', admin: true },
  { to: '/settings', label: 'Settings' },
];

export default function Layout() {
  const { profile, isAdmin, signOut } = useAuth();
  const [open, setOpen] = useState(false);

  const nav = (
    <nav className="flex flex-col gap-0.5 px-3" aria-label="Main">
      {NAV.filter((n) => !n.admin || isAdmin).map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)}
          className={({ isActive }) =>
            `rounded-md px-3 py-2 text-[14.5px] font-medium ${isActive ? 'bg-white/12 text-white' : 'text-white/70 hover:text-white hover:bg-white/8'}`}>
          {n.label}
        </NavLink>
      ))}
    </nav>
  );

  const account = (
    <div className="px-4 py-4 border-t border-white/10 text-white/70 text-[13px]">
      <div className="text-white font-semibold truncate">{profile?.full_name || profile?.email}</div>
      <div className="capitalize mb-2">{profile?.role}</div>
      <button className="underline underline-offset-2 hover:text-white" onClick={signOut}>Sign out</button>
    </div>
  );

  return (
    <div className="min-h-full md:flex">
      {/* wide screens: fixed side rail */}
      <aside className="hidden md:flex md:flex-col w-56 shrink-0 bg-rail sticky top-0 h-screen">
        <div className="h-1.5 bg-danfo" />
        <div className="px-5 pt-5 pb-4 text-white text-[19px] font-bold tracking-tight">Dispatch</div>
        {nav}
        <div className="mt-auto">{account}</div>
      </aside>

      {/* phones: top bar with a menu */}
      <header className="md:hidden bg-rail text-white sticky top-0 z-40">
        <div className="h-1 bg-danfo" />
        <div className="flex items-center justify-between px-4 py-3">
          <span className="text-[17px] font-bold">Dispatch</span>
          <button className="rounded-md border border-white/25 px-3 py-1 text-[14px]" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? 'Close' : 'Menu'}
          </button>
        </div>
        {open && <div className="pb-2">{nav}{account}</div>}
      </header>

      <main className="flex-1 min-w-0 p-4 md:p-8 max-w-[1280px]">
        <Outlet />
      </main>
    </div>
  );
}
