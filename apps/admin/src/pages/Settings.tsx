import { useEffect, useMemo, useState } from 'react';
import { getActivePricing, listSettings, savePricing, saveSetting } from '../lib/api';
import { useAuth } from '../lib/auth';
import { koboToNairaInput, naira, nairaToKobo, SIZE_LABEL } from '../lib/format';
import type { PackageSize, PricingRule } from '../lib/types';
import { Button, ErrorNote, Field, Input, PageHeader, Panel, Select, Spinner, useToast } from '../components/ui';

const SIZES = Object.keys(SIZE_LABEL) as PackageSize[];

export default function Settings() {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const [rule, setRule] = useState<PricingRule | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const [p, setP] = useState({ name: '', base: '', perKm: '', min: '', road: '1.3', fragile: '', mult: { small: '1', medium: '1.25', large: '1.6', extra_large: '2.2' } as Record<PackageSize, string> });
  const [pay, setPay] = useState({ mode: 'percent_of_fee', value: '70' });
  const [co, setCo] = useState({ name: '', phone: '' });
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [r, s] = await Promise.all([getActivePricing(), listSettings()]);
        setRule(r);
        if (r) setP({
          name: r.name, base: koboToNairaInput(r.base_fee_kobo), perKm: koboToNairaInput(r.per_km_kobo), min: koboToNairaInput(r.min_fee_kobo),
          road: String(r.road_factor), fragile: koboToNairaInput(r.fragile_fee_kobo),
          mult: Object.fromEntries(SIZES.map((k) => [k, String(r.size_multipliers[k] ?? 1)])) as Record<PackageSize, string>,
        });
        const rp = s['rider_pay'] ?? { mode: 'percent_of_fee', value: 70 };
        setPay({ mode: rp.mode, value: rp.mode === 'flat' ? koboToNairaInput(rp.value) : String(rp.value) });
        setCo({ name: s['public.company_name'] ?? '', phone: s['public.support_phone'] ?? '' });
      } catch (e) { setError((e as Error).message); setRule(null); }
    })();
  }, []);

  const guard = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); toast(ok); } catch (e) { toast((e as Error).message, true); }
    setBusy(null);
  };

  const savePrice = () => rule && guard('price', async () => {
    const road = parseFloat(p.road);
    if (!(road >= 1)) throw new Error('Road factor must be 1 or more. It stretches straight-line distance to road distance.');
    const mult = Object.fromEntries(SIZES.map((k) => [k, parseFloat(p.mult[k]) || 1]));
    await savePricing(rule.id, {
      name: p.name.trim() || 'Standard', base_fee_kobo: nairaToKobo(p.base), per_km_kobo: nairaToKobo(p.perKm),
      min_fee_kobo: nairaToKobo(p.min), road_factor: road, fragile_fee_kobo: nairaToKobo(p.fragile),
      size_multipliers: mult as Record<PackageSize, number>,
    });
  }, 'Prices saved. New quotes use them straight away.');

  const savePay = () => guard('pay', async () => {
    const v = parseFloat(pay.value);
    if (!Number.isFinite(v) || v < 0) throw new Error('Enter a number for rider pay.');
    if (pay.mode !== 'flat' && v > 100) throw new Error('A percentage cannot be more than 100.');
    await saveSetting('rider_pay', pay.mode === 'flat' ? { mode: 'flat', value: nairaToKobo(pay.value) } : { mode: 'percent_of_fee', value: v });
  }, 'Rider pay saved. It applies to deliveries finished from now on.');

  const saveCo = () => guard('co', async () => {
    await saveSetting('public.company_name', co.name.trim());
    await saveSetting('public.support_phone', co.phone.trim());
  }, 'Saved');

  // examples so you can sanity-check the prices without booking anything
  const examples = useMemo(() => {
    const base = nairaToKobo(p.base), per = nairaToKobo(p.perKm), min = nairaToKobo(p.min);
    const road = parseFloat(p.road) || 1;
    return [3, 8, 15, 30].map((straight) => {
      const d = Math.round(straight * road * 100) / 100;
      const fee = (size: PackageSize) => Math.round(Math.max((base + per * d) * (parseFloat(p.mult[size]) || 1), min) / 5000) * 5000;
      return { straight, d, small: fee('small'), large: fee('large') };
    });
  }, [p]);

  if (rule === undefined) return <Spinner />;
  const ro = !isAdmin;

  return (
    <div>
      <PageHeader title="Settings" sub={ro ? 'You can look at these. Only an admin can change them.' : 'Prices, rider pay and company details.'} />
      <ErrorNote error={error} />
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <Panel title="Delivery prices">
          {!rule ? <p className="text-muted">No active price rule was found.</p> : (
            <div className="space-y-3">
              <p className="text-muted text-[14px]">Fee = (base + per km × road distance) × size, plus the fragile fee, never below the minimum. Rounded to the nearest ₦50.</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Base fee (₦)"><Input disabled={ro} inputMode="decimal" value={p.base} onChange={(e) => setP({ ...p, base: e.target.value })} /></Field>
                <Field label="Per kilometre (₦)"><Input disabled={ro} inputMode="decimal" value={p.perKm} onChange={(e) => setP({ ...p, perKm: e.target.value })} /></Field>
                <Field label="Minimum fee (₦)"><Input disabled={ro} inputMode="decimal" value={p.min} onChange={(e) => setP({ ...p, min: e.target.value })} /></Field>
                <Field label="Fragile fee (₦)"><Input disabled={ro} inputMode="decimal" value={p.fragile} onChange={(e) => setP({ ...p, fragile: e.target.value })} /></Field>
                <Field label="Road factor" hint="Roads are longer than a straight line. 1.3 adds 30%."><Input disabled={ro} inputMode="decimal" value={p.road} onChange={(e) => setP({ ...p, road: e.target.value })} /></Field>
              </div>
              <div>
                <div className="text-[13px] font-semibold mb-1">Size multipliers</div>
                <div className="grid grid-cols-2 gap-3">
                  {SIZES.map((k) => (
                    <Field key={k} label={SIZE_LABEL[k]}><Input disabled={ro} inputMode="decimal" value={p.mult[k]} onChange={(e) => setP({ ...p, mult: { ...p.mult, [k]: e.target.value } })} /></Field>
                  ))}
                </div>
              </div>
              {!ro && <Button tone="primary" disabled={busy === 'price'} onClick={savePrice}>Save prices</Button>}
              <div className="pt-3 border-t border-line">
                <div className="text-[13px] font-semibold mb-1">What customers would pay</div>
                <table className="w-full text-[14px]">
                  <thead><tr className="text-left text-muted text-[13px]"><th className="font-semibold py-1">Straight-line</th><th className="font-semibold">By road</th><th className="font-semibold text-right">Small</th><th className="font-semibold text-right">Large</th></tr></thead>
                  <tbody>{examples.map((x) => (
                    <tr key={x.straight}><td className="py-1 num">{x.straight} km</td><td className="num">{x.d} km</td><td className="text-right num">{naira(x.small)}</td><td className="text-right num">{naira(x.large)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
          )}
        </Panel>

        <div className="space-y-5">
          <Panel title="Rider pay">
            <div className="space-y-3">
              <p className="text-muted text-[14px]">How much a rider earns for each finished delivery.</p>
              <Field label="Pay method">
                <Select disabled={ro} value={pay.mode} onChange={(e) => setPay({ mode: e.target.value, value: e.target.value === 'flat' ? '500' : '70' })}>
                  <option value="percent_of_fee">A share of the delivery fee</option>
                  <option value="flat">A fixed amount per delivery</option>
                </Select>
              </Field>
              <Field label={pay.mode === 'flat' ? 'Amount per delivery (₦)' : 'Share of the fee (%)'}>
                <Input disabled={ro} inputMode="decimal" value={pay.value} onChange={(e) => setPay({ ...pay, value: e.target.value })} />
              </Field>
              {!ro && <Button tone="primary" disabled={busy === 'pay'} onClick={savePay}>Save rider pay</Button>}
            </div>
          </Panel>
          <Panel title="Company">
            <div className="space-y-3">
              <Field label="Company name"><Input disabled={ro} value={co.name} onChange={(e) => setCo({ ...co, name: e.target.value })} /></Field>
              <Field label="Support phone" hint="Shown to recipients on the tracking page later"><Input disabled={ro} inputMode="tel" value={co.phone} onChange={(e) => setCo({ ...co, phone: e.target.value })} /></Field>
              {!ro && <Button tone="primary" disabled={busy === 'co'} onClick={saveCo}>Save</Button>}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
