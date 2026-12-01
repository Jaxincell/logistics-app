import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  getDeliveriesByIds, listCod, listEarnings, markCashHandedOver, markCreditedToSender, markEarningsPaid,
} from '../lib/api';
import { useDirectory } from '../lib/directory';
import { dateTime, naira } from '../lib/format';
import type { CodCollection, Delivery, RiderEarning } from '../lib/types';
import { Button, Empty, ErrorNote, PageHeader, Panel, Spinner, useToast } from '../components/ui';

export default function Cash() {
  const toast = useToast();
  const { dir, reload } = useDirectory();
  const [tab, setTab] = useState<'cash' | 'pay'>('cash');
  const [cod, setCod] = useState<CodCollection[] | null>(null);
  const [earn, setEarn] = useState<RiderEarning[] | null>(null);
  const [deliveries, setDeliveries] = useState<Map<string, Delivery>>(new Map());
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, e] = await Promise.all([listCod(), listEarnings()]);
      setCod(c); setEarn(e);
      const ds = await getDeliveriesByIds([...new Set(c.map((x) => x.delivery_id))]);
      setDeliveries(new Map(ds.map((d) => [d.id, d])));
      setError(null);
    } catch (err) { setError((err as Error).message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (key: string, fn: () => Promise<unknown>, text: string) => {
    setBusy(key);
    try { await fn(); await load(); toast(text); } catch (e) { toast((e as Error).message, true); }
    setBusy(null);
  };

  // cash still sitting with each rider
  const owed = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cod ?? []) if (!c.remitted_at) m.set(c.rider_id, (m.get(c.rider_id) ?? 0) + (c.collected_kobo - c.remitted_kobo));
    return [...m.entries()].filter(([, v]) => v > 0);
  }, [cod]);
  const rows = (cod ?? []).filter((c) => showAll || !c.remitted_at || (deliveries.get(c.delivery_id)?.cod_amount_kobo ?? 0) > 0 && !c.credited_to_sender_at);

  const pay = useMemo(() => {
    const m = new Map<string, { pending: number; count: number; paid: number }>();
    for (const e of earn ?? []) {
      const x = m.get(e.rider_id) ?? { pending: 0, count: 0, paid: 0 };
      if (e.status === 'pending') { x.pending += e.amount_kobo; x.count += 1; } else x.paid += e.amount_kobo;
      m.set(e.rider_id, x);
    }
    return [...m.entries()];
  }, [earn]);

  return (
    <div>
      <PageHeader title="Cash and pay" sub="Money riders collected at the door, and what you owe riders for their deliveries." />
      <ErrorNote error={error} />
      <div className="flex gap-2 mb-4" role="tablist">
        {([['cash', 'Cash from riders'], ['pay', 'Rider pay']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-md px-4 py-2 font-semibold border ${tab === k ? 'bg-ink text-white border-ink' : 'bg-white border-line hover:bg-ground'}`}>{label}</button>
        ))}
      </div>

      {tab === 'cash' && (
        <div className="space-y-5">
          <Panel title="Cash with riders right now">
            {!cod ? <Spinner /> : owed.length === 0 ? <p className="text-muted">No rider is holding cash for you.</p> : (
              <ul className="divide-y divide-line">
                {owed.map(([rid, kobo]) => (
                  <li key={rid} className="flex items-center justify-between py-2">
                    <span className="font-semibold">{dir.riderName(rid)}</span>
                    <span className="num font-bold text-[18px]">{naira(kobo)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <div className="bg-surface border border-line rounded-lg overflow-x-auto">
            <div className="flex items-center justify-between px-4 py-3 border-b border-line">
              <h2 className="font-bold text-[15px]">Collections</h2>
              <label className="inline-flex items-center gap-2 text-[14px]">
                <input type="checkbox" className="h-4 w-4 accent-ink" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                Show settled ones too
              </label>
            </div>
            {!cod ? <Spinner /> : rows.length === 0 ? <Empty title="All settled">Cash collected by riders shows up here until you mark it handed over.</Empty> : (
              <table className="w-full text-[14px] min-w-[860px]">
                <thead>
                  <tr className="text-left text-muted text-[13px] border-b border-line">
                    <th className="font-semibold px-4 py-2.5">Delivery</th>
                    <th className="font-semibold px-3 py-2.5">Rider</th>
                    <th className="font-semibold px-3 py-2.5 text-right">Collected</th>
                    <th className="font-semibold px-3 py-2.5">Handed to us</th>
                    <th className="font-semibold px-3 py-2.5 text-right">Goods money for sender</th>
                    <th className="font-semibold px-4 py-2.5">Sender paid</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => {
                    const d = deliveries.get(c.delivery_id);
                    const goods = d?.cod_amount_kobo ?? 0;
                    return (
                      <tr key={c.id} className="border-b border-line last:border-0">
                        <td className="px-4 py-3">
                          <Link className="font-bold underline-offset-2 hover:underline num" to={`/deliveries/${c.delivery_id}`}>{d?.reference ?? 'Delivery'}</Link>
                          <div className="text-[12.5px] text-muted">{dateTime(c.collected_at)}</div>
                        </td>
                        <td className="px-3 py-3">{dir.riderName(c.rider_id)}</td>
                        <td className="px-3 py-3 text-right num">
                          <div className="font-semibold">{naira(c.collected_kobo)}</div>
                          {c.collected_kobo !== c.expected_kobo && <div className="text-[12.5px] text-bad">expected {naira(c.expected_kobo)}</div>}
                        </td>
                        <td className="px-3 py-3">
                          {c.remitted_at ? <span>{dateTime(c.remitted_at)}</span> : (
                            <Button small disabled={busy === c.id} onClick={() => run(c.id, () => markCashHandedOver(c), 'Marked as handed over')}>Mark handed over</Button>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right num">{goods > 0 ? naira(goods) : <span className="text-muted">–</span>}</td>
                        <td className="px-4 py-3">
                          {goods === 0 ? <span className="text-muted">–</span> : c.credited_to_sender_at ? (
                            <span>{dateTime(c.credited_to_sender_at)} <button className="underline text-[13px] ml-1" onClick={() => run(c.id + 's', () => markCreditedToSender(c.id, false), 'Undone')}>Undo</button></span>
                          ) : (
                            <Button small disabled={busy === c.id + 's' || !c.remitted_at} title={c.remitted_at ? '' : 'Mark the cash as handed over first'}
                              onClick={() => run(c.id + 's', () => markCreditedToSender(c.id, true), 'Marked as paid to sender')}>Mark paid to sender</Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === 'pay' && (
        <div className="bg-surface border border-line rounded-lg overflow-x-auto">
          {!earn ? <Spinner /> : pay.length === 0 ? <Empty title="No earnings yet">Each finished delivery adds to the rider's pay. The percentage or flat amount is set in Settings.</Empty> : (
            <table className="w-full text-[14px] min-w-[640px]">
              <thead>
                <tr className="text-left text-muted text-[13px] border-b border-line">
                  <th className="font-semibold px-4 py-2.5">Rider</th>
                  <th className="font-semibold px-3 py-2.5 text-right">Owed now</th>
                  <th className="font-semibold px-3 py-2.5 text-right">Deliveries</th>
                  <th className="font-semibold px-3 py-2.5 text-right">Paid so far</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {pay.map(([rid, x]) => (
                  <tr key={rid} className="border-b border-line last:border-0">
                    <td className="px-4 py-3 font-semibold">{dir.riderName(rid)}</td>
                    <td className="px-3 py-3 text-right num font-bold">{naira(x.pending)}</td>
                    <td className="px-3 py-3 text-right num">{x.count}</td>
                    <td className="px-3 py-3 text-right num">{naira(x.paid)}</td>
                    <td className="px-4 py-3 text-right">
                      <Button small tone="primary" disabled={x.pending === 0 || busy === rid}
                        onClick={() => run(rid, () => markEarningsPaid(rid).then(reload), `Marked ${naira(x.pending)} as paid to ${dir.riderName(rid)}`)}>Mark all paid</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
