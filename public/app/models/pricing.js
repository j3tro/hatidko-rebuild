// Sample pricing for the UI prototype. These are NOT legacy production rates.
// Source-verified legacy anchors: vehicle codes (Shared/Enums/VehicleType),
// Pabili defaults (fixed fee ₱30, max purchase ₱2,000, max 10 items) and
// Padala parcel sizes small/medium/large (CustomerPabiliController / CustomerRideController).
import { hash, roundTo } from '../core/format.js';

export const VEHICLES = [
  { code: 'ebike', name: 'E-Bike', seats: 1, base: 30, perKm: 8, eta: 4, note: 'Short trips, eco-friendly' },
  { code: 'motorcycle', name: 'Motorcycle', seats: 1, base: 40, perKm: 10, eta: 3, note: 'Fastest through traffic' },
  { code: 'tricycle', name: 'Tricycle', seats: 3, base: 45, perKm: 12, eta: 6, note: 'Up to 3 passengers' },
  { code: 'car', name: 'Car', seats: 4, base: 90, perKm: 18, eta: 7, note: 'Air-conditioned, up to 4' },
];

export const PAYMENT_METHODS = [
  { code: 'cash', name: 'Cash' },
  { code: 'gcash', name: 'GCash' },
  { code: 'wallet', name: 'HatidKo Wallet' },
];

export const PABILI = { fixedFee: 30, maxPurchase: 2000, maxItems: 10 };
export const PARCEL_SIZES = [
  { code: 'small', name: 'Small', hint: 'Fits in a pouch · up to 3 kg', fee: 0 },
  { code: 'medium', name: 'Medium', hint: 'Shoebox size · up to 8 kg', fee: 25 },
  { code: 'large', name: 'Large', hint: 'Balikbayan-box small · up to 20 kg', fee: 60 },
];

/** Deterministic simulated route between two typed addresses (2.0–14.0 km). */
export function simulateRoute(from, to) {
  const h = hash(`${from.trim().toLowerCase()}→${to.trim().toLowerCase()}`);
  const km = Math.round((2 + (h % 120) / 10) * 10) / 10;
  return { km, minutes: Math.round(km * 3.2 + 4) };
}

export function rideFare(vehicleCode, km) {
  const v = VEHICLES.find((x) => x.code === vehicleCode) || VEHICLES[0];
  const fare = roundTo(v.base + v.perKm * km, 1);
  return { base: v.base, distance: roundTo(v.perKm * km, 1), total: fare };
}

export function pabiliCharges(km, budget) {
  const delivery = roundTo(49 + 9 * Math.max(0, km - 2), 1);
  return { delivery, service: PABILI.fixedFee, budget: Number(budget) || 0, total: delivery + PABILI.fixedFee + (Number(budget) || 0) };
}

export function padalaCharges(vehicleCode, km, size, weightKg, fragile) {
  const v = VEHICLES.find((x) => x.code === vehicleCode) || VEHICLES[1];
  const base = roundTo(v.base + v.perKm * km, 1);
  const sizeFee = PARCEL_SIZES.find((s) => s.code === size)?.fee || 0;
  const weightFee = Math.max(0, Math.ceil((Number(weightKg) || 0) - 3)) * 8;
  const fragileFee = fragile ? 20 : 0;
  return { base, sizeFee, weightFee, fragileFee, total: base + sizeFee + weightFee + fragileFee };
}
