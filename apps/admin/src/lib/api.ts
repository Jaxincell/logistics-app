import { supabase } from './supabase';
import type {
  CodCollection, Delivery, DeliveryEvent, DeliveryStatus, PricingRule, Profile, Quote, Rider, RiderEarning,
  Secrets, Sender,
} from './types';

// Turn a database error into a plain Error the screens can show.
function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export const listDeliveries = async (limit = 300) =>
  unwrap(await supabase.from('deliveries').select('*').order('created_at', { ascending: false }).limit(limit)) as Delivery[];

export const getDelivery = async (id: string) =>
  (unwrap(await supabase.from('deliveries').select('*').eq('id', id)) as Delivery[])[0] ?? null;

export const getSecrets = async (id: string) =>
  (unwrap(await supabase.from('delivery_secrets').select('*').eq('delivery_id', id)) as Secrets[])[0] ?? null;

export const getEvents = async (id: string) =>
  unwrap(await supabase.from('delivery_events').select('*').eq('delivery_id', id).order('id', { ascending: true })) as DeliveryEvent[];

export const getCodFor = async (id: string) =>
  (unwrap(await supabase.from('cod_collections').select('*').eq('delivery_id', id)) as CodCollection[])[0] ?? null;

export const listSenders = async () =>
  unwrap(await supabase.from('senders').select('*').order('created_at', { ascending: false })) as Sender[];

export const listRiders = async () =>
  unwrap(await supabase.from('riders').select('*').order('created_at', { ascending: true })) as Rider[];

export const listProfiles = async () =>
  unwrap(await supabase.from('profiles').select('*').order('created_at', { ascending: true })) as Profile[];

export const listCod = async () =>
  unwrap(await supabase.from('cod_collections').select('*').order('collected_at', { ascending: false }).limit(500)) as CodCollection[];

export const listEarnings = async () =>
  unwrap(await supabase.from('rider_earnings').select('*').order('created_at', { ascending: false }).limit(1000)) as RiderEarning[];

export const getActivePricing = async () =>
  (unwrap(await supabase.from('pricing_rules').select('*').eq('is_active', true)) as PricingRule[])[0] ?? null;

export const listSettings = async () => {
  const rows = unwrap(await supabase.from('app_settings').select('*')) as Array<{ key: string; value: unknown }>;
  return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, any>;
};

// ---- actions (these run the checks and rules inside the database) ----
export const quote = async (a: {
  pickup: { lat: number; lng: number }; drop: { lat: number; lng: number }; size: string; fragile: boolean;
}) => {
  const rows = unwrap(await supabase.rpc('quote_delivery', {
    p_pickup_lat: a.pickup.lat, p_pickup_lng: a.pickup.lng,
    p_drop_lat: a.drop.lat, p_drop_lng: a.drop.lng,
    p_size: a.size, p_fragile: a.fragile,
  })) as Quote[];
  return rows[0];
};

export const createDelivery = async (payload: Record<string, unknown>) =>
  unwrap(await supabase.rpc('create_delivery', { p: payload })) as Delivery;

export const assignRider = async (delivery: string, rider: string) =>
  unwrap(await supabase.rpc('assign_rider', { p_delivery: delivery, p_rider: rider })) as Delivery;

export const unassignRider = async (delivery: string, note?: string) =>
  unwrap(await supabase.rpc('unassign_rider', { p_delivery: delivery, p_note: note ?? null })) as Delivery;

export const cancelDelivery = async (delivery: string, reason: string) =>
  unwrap(await supabase.rpc('cancel_delivery', { p_delivery: delivery, p_reason: reason })) as Delivery;

export const resetCodeAttempts = async (delivery: string) =>
  unwrap(await supabase.rpc('reset_code_attempts', { p_delivery: delivery }));

// Direct edits that staff are allowed to make (the status rulebook still applies).
export const setStatus = async (id: string, status: DeliveryStatus, extra: Record<string, unknown> = {}) =>
  unwrap(await supabase.from('deliveries').update({ status, ...extra }).eq('id', id).select()) as Delivery[];

export const setPaymentStatus = async (id: string, payment_status: Delivery['payment_status']) =>
  unwrap(await supabase.from('deliveries').update({ payment_status }).eq('id', id).select()) as Delivery[];

export const createSender = async (s: { business_name: string | null; contact_name: string; contact_phone: string;
  default_pickup_address?: string | null; default_pickup_lat?: number | null; default_pickup_lng?: number | null }) =>
  (unwrap(await supabase.from('senders').insert(s).select()) as Sender[])[0];

export const updateSender = async (id: string, patch: Partial<Sender>) =>
  unwrap(await supabase.from('senders').update(patch).eq('id', id).select()) as Sender[];

export const updateRider = async (id: string, patch: Partial<Rider>) =>
  unwrap(await supabase.from('riders').update(patch).eq('id', id).select()) as Rider[];

export const addRider = async (profileId: string, r: Partial<Rider>) => {
  // Promoting someone to rider is an admin-only change, then the rider record is created.
  unwrap(await supabase.from('profiles').update({ role: 'rider' }).eq('id', profileId).select());
  return (unwrap(await supabase.from('riders').insert({ profile_id: profileId, ...r }).select()) as Rider[])[0];
};

export const setRole = async (profileId: string, role: Profile['role']) =>
  unwrap(await supabase.from('profiles').update({ role }).eq('id', profileId).select()) as Profile[];

export const updateProfile = async (profileId: string, patch: { full_name?: string; phone?: string | null }) =>
  unwrap(await supabase.from('profiles').update(patch).eq('id', profileId).select()) as Profile[];

export const setActive = async (profileId: string, is_active: boolean) =>
  unwrap(await supabase.from('profiles').update({ is_active }).eq('id', profileId).select()) as Profile[];

export const markCashHandedOver = async (c: CodCollection) =>
  unwrap(await supabase.from('cod_collections')
    .update({ remitted_kobo: c.collected_kobo, remitted_at: new Date().toISOString() })
    .eq('id', c.id).select()) as CodCollection[];

export const markCreditedToSender = async (id: string, credited: boolean) =>
  unwrap(await supabase.from('cod_collections')
    .update({ credited_to_sender_at: credited ? new Date().toISOString() : null })
    .eq('id', id).select()) as CodCollection[];

export const markEarningsPaid = async (riderId: string) =>
  unwrap(await supabase.from('rider_earnings')
    .update({ status: 'paid', paid_at: new Date().toISOString() })
    .eq('rider_id', riderId).eq('status', 'pending').select()) as RiderEarning[];

export const savePricing = async (id: string, patch: Partial<PricingRule>) =>
  unwrap(await supabase.from('pricing_rules').update(patch).eq('id', id).select()) as PricingRule[];

export const saveSetting = async (key: string, value: unknown) =>
  unwrap(await supabase.from('app_settings').update({ value, updated_at: new Date().toISOString() }).eq('key', key).select());

export const getDeliveriesByIds = async (ids: string[]) => {
  if (!ids.length) return [] as Delivery[];
  return unwrap(await supabase.from('deliveries').select('*').in('id', ids)) as Delivery[];
};
