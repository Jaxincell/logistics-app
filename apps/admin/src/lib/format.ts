import type { DeliveryStatus } from './types';

export const naira = (kobo: number | null | undefined) =>
  '₦' + ((kobo ?? 0) / 100).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export const nairaToKobo = (v: string | number): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
export const koboToNairaInput = (kobo: number) => String(kobo / 100);

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–';

export function ago(iso: string | null | undefined): string {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export const STATUS_LABEL: Record<DeliveryStatus, string> = {
  requested: 'Waiting for rider',
  assigned: 'Rider assigned',
  heading_to_pickup: 'Going to pickup',
  picked_up: 'Picked up',
  in_transit: 'On the way',
  delivered: 'Delivered',
  failed: 'Failed',
  returned: 'Returned to sender',
  cancelled: 'Cancelled',
};

// background / text colours per status
export const STATUS_TONE: Record<DeliveryStatus, { bg: string; fg: string; bar: string }> = {
  requested:         { bg: '#FFF0C7', fg: '#6B4700', bar: '#F6B800' },
  assigned:          { bg: '#DCEAFF', fg: '#163F86', bar: '#3B76D9' },
  heading_to_pickup: { bg: '#D2F0F3', fg: '#0A525C', bar: '#1AA3B5' },
  picked_up:         { bg: '#E8E1FF', fg: '#3A2A8A', bar: '#7352E0' },
  in_transit:        { bg: '#EBDBFF', fg: '#4A1D8A', bar: '#8F4FE0' },
  delivered:         { bg: '#D7F1DF', fg: '#14602F', bar: '#2E9E55' },
  failed:            { bg: '#FFDAD6', fg: '#8C1C13', bar: '#D6372B' },
  returned:          { bg: '#E8E4DD', fg: '#4A4338', bar: '#8A8070' },
  cancelled:         { bg: '#E3E7EB', fg: '#46525E', bar: '#8A97A4' },
};

export const ACTIVE: DeliveryStatus[] = ['requested', 'assigned', 'heading_to_pickup', 'picked_up', 'in_transit'];

export const SIZE_LABEL = {
  small: 'Small (fits a bag)', medium: 'Medium (shoe box)', large: 'Large (carton)', extra_large: 'Extra large',
} as const;

// The public tracking page is a separate site (built in a later stage). Until its address is set
// in VITE_TRACKING_URL, the "Copy tracking link" button stays hidden.
const TRACKING_BASE = ((import.meta.env.VITE_TRACKING_URL as string | undefined) ?? '').replace(/\/$/, '');
export const trackingEnabled = TRACKING_BASE !== '';
export const trackingUrl = (token: string) => `${TRACKING_BASE}/t/${token}`;
