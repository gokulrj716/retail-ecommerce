import { getDb } from '../db/client.ts';
import crypto from 'node:crypto';

export interface CourierQuote {
  serviceable: boolean;
  pincode: string;
  city?: string;
  state?: string;
  standardDays: number;
  expressAvailable: boolean;
  expressDays: number;
  codAvailable: boolean;
  shippingCharge: number;
  estimatedStandardDate: string;
  estimatedExpressDate: string;
}

export interface CourierProviderAdapter {
  name: string;
  generateTrackingNumber(orderNumber: string, sellerId: number): string;
  getTrackingStatusUrl(trackingNumber: string): string;
}

class InternalCourierAdapter implements CourierProviderAdapter {
  name = 'Zariya Express';
  generateTrackingNumber(orderNumber: string, sellerId: number): string {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `ZRY-${orderNumber.slice(-5)}-${sellerId}-${suffix}`;
  }
  getTrackingStatusUrl(trackingNumber: string): string {
    return `/track/${trackingNumber}`;
  }
}

export function getCourierAdapter(preferred?: string): CourierProviderAdapter {
  // Future third-party courier integrations (Shiprocket, Delhivery, BlueDart) plug in here
  // without altering order or shipment persistence logic.
  const adapter = new InternalCourierAdapter();
  if (preferred) adapter.name = preferred;
  return adapter;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function checkPincodeServiceability(pincode: string): CourierQuote {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM serviceable_pincodes WHERE pincode = ?')
    .get(pincode) as
    | {
        pincode: string;
        city: string;
        state: string;
        standard_days: number;
        express_available: number;
        express_days: number;
        cod_available: number;
        shipping_charge: number;
      }
    | undefined;

  if (row) {
    return {
      serviceable: true,
      pincode: row.pincode,
      city: row.city,
      state: row.state,
      standardDays: row.standard_days,
      expressAvailable: Boolean(row.express_available),
      expressDays: row.express_days,
      codAvailable: Boolean(row.cod_available),
      shippingCharge: row.shipping_charge,
      estimatedStandardDate: addDaysIso(row.standard_days),
      estimatedExpressDate: addDaysIso(row.express_days),
    };
  }

  // Valid 6-digit Indian PIN code fallback for non-metro zones
  if (/^[1-8]\d{5}$/.test(pincode)) {
    return {
      serviceable: true,
      pincode,
      city: 'Standard Zone',
      state: 'India',
      standardDays: 5,
      expressAvailable: false,
      expressDays: 3,
      codAvailable: true,
      shippingCharge: 69,
      estimatedStandardDate: addDaysIso(5),
      estimatedExpressDate: addDaysIso(3),
    };
  }

  return {
    serviceable: false,
    pincode,
    standardDays: 0,
    expressAvailable: false,
    expressDays: 0,
    codAvailable: false,
    shippingCharge: 0,
    estimatedStandardDate: '',
    estimatedExpressDate: '',
  };
}
