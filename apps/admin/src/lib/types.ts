export type Role = 'admin' | 'dispatcher' | 'sender' | 'rider';
export type DeliveryStatus =
  | 'requested' | 'assigned' | 'heading_to_pickup' | 'picked_up'
  | 'in_transit' | 'delivered' | 'failed' | 'returned' | 'cancelled';
export type PackageSize = 'small' | 'medium' | 'large' | 'extra_large';
export type RiderStatus = 'offline' | 'available' | 'busy' | 'suspended';

export interface Profile {
  id: string; role: Role; full_name: string; phone: string | null; email: string | null;
  is_active: boolean; created_at: string;
}
export interface Sender {
  id: string; profile_id: string | null; business_name: string | null; contact_name: string;
  contact_phone: string; default_pickup_address: string | null;
  default_pickup_lat: number | null; default_pickup_lng: number | null;
  cod_enabled: boolean; notes: string | null; created_at: string;
}
export interface Rider {
  id: string; profile_id: string; vehicle: 'bike' | 'tricycle' | 'car' | 'van'; plate_number: string | null;
  status: RiderStatus; current_lat: number | null; current_lng: number | null; last_seen_at: string | null;
  id_verified: boolean; guarantor_name: string | null; guarantor_phone: string | null; notes: string | null;
  created_at: string;
}
export interface Delivery {
  id: string; reference: string; tracking_token: string; source: string;
  sender_id: string | null; status: DeliveryStatus;
  pickup_address: string; pickup_lat: number; pickup_lng: number; pickup_landmark: string | null;
  pickup_contact_name: string; pickup_contact_phone: string;
  dropoff_address: string; dropoff_lat: number; dropoff_lng: number; dropoff_landmark: string | null;
  recipient_name: string; recipient_phone: string;
  package_description: string; package_size: PackageSize; package_weight_kg: number | null;
  declared_value_kobo: number; is_fragile: boolean; package_photo_url: string | null; notes: string | null;
  scheduled_for: string | null; distance_km: number; delivery_fee_kobo: number;
  fee_payer: 'sender' | 'recipient'; cod_amount_kobo: number;
  payment_status: 'unpaid' | 'pending' | 'paid' | 'refunded';
  rider_id: string | null; assigned_at: string | null; picked_up_at: string | null;
  delivered_at: string | null; cancelled_at: string | null;
  failure_reason: string | null; cancel_reason: string | null; proof_photo_url: string | null;
  received_by: string | null; created_at: string; updated_at: string;
}
export interface DeliveryEvent {
  id: number; delivery_id: string; event_type: string; from_status: DeliveryStatus | null;
  to_status: DeliveryStatus | null; actor_id: string | null; actor_role: Role | null;
  note: string | null; created_at: string;
}
export interface Secrets { delivery_id: string; pickup_code: string; delivery_code: string; failed_attempts: number }
export interface CodCollection {
  id: string; delivery_id: string; rider_id: string; expected_kobo: number; collected_kobo: number;
  collected_at: string; remitted_kobo: number; remitted_at: string | null;
  credited_to_sender_at: string | null; notes: string | null;
}
export interface RiderEarning {
  id: string; delivery_id: string; rider_id: string; amount_kobo: number;
  status: 'pending' | 'paid'; paid_at: string | null; created_at: string;
}
export interface PricingRule {
  id: string; name: string; is_active: boolean; base_fee_kobo: number; per_km_kobo: number;
  min_fee_kobo: number; road_factor: number; size_multipliers: Record<PackageSize, number>;
  fragile_fee_kobo: number;
}
export interface Quote { distance_km: number; fee_kobo: number }
