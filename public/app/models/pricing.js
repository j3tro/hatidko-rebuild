// Fares for the customer apps. Rates are set by admins (Pricing & Fare Management)
// and arrive through sync (applyRates); the server recomputes every fare and
// refuses a booking whose total no longer matches. The defaults below equal the
// server's FareRates::DEFAULTS and are SAMPLE fares, not legacy production rates.
// Source-verified legacy anchors: vehicle codes (Shared/Enums/VehicleType),
// Pabili defaults (fixed fee ₱30, max purchase ₱2,000, max 10 items) and
// Padala parcel sizes small/medium/large (CustomerPabiliController / CustomerRideController).
import { hash, roundTo } from '../core/format.js';

export const VEHICLES = [
  { code: 'ebike', name: 'E-Bike', seats: 1, base: 30, perKm: 8, minFare: 0, ride: true, padala: true, eta: 4, note: 'Short trips, eco-friendly' },
  { code: 'motorcycle', name: 'Motorcycle', seats: 1, base: 40, perKm: 10, minFare: 0, ride: true, padala: true, eta: 3, note: 'Fastest through traffic' },
  { code: 'tricycle', name: 'Tricycle', seats: 3, base: 45, perKm: 12, minFare: 0, ride: true, padala: false, eta: 6, note: 'Up to 3 passengers' },
  { code: 'car', name: 'Car', seats: 4, base: 90, perKm: 18, minFare: 0, ride: true, padala: true, eta: 7, note: 'Air-conditioned, up to 4' },
];

export const PAYMENT_METHODS = [
  { code: 'cash', name: 'Cash' },
  { code: 'gcash', name: 'GCash' },
  { code: 'wallet', name: 'HatidKo Wallet' },
];

export const PABILI = { deliveryBase: 49, includedKm: 2, perKm: 9, fixedFee: 30, maxPurchase: 2000, maxItems: 10 };
export const PARCEL_SIZES = [
  { code: 'small', name: 'Small', hint: 'Fits in a pouch · up to 3 kg', fee: 0 },
  { code: 'medium', name: 'Medium', hint: 'Shoebox size · up to 8 kg', fee: 25 },
  { code: 'large', name: 'Large', hint: 'Balikbayan-box small · up to 20 kg', fee: 60 },
];
export const PADALA = { freeKg: 3, perKg: 8, fragileFee: 20, maxKg: 20 };
/** Peak pricing: multiplies distance fares (rides, Padala) and the Pabili delivery fee. */
export const SURGE = { multiplier: 1, label: '' };
/** Marketplace: the customer pays delivery by distance (store pin → customer pin) and the service fee. */
export const MARKET = { deliveryBase: 49, includedKm: 2, perKm: 8, serviceFee: 15 };

let rev = '';
/** The rates version the app holds (sent with sync so the server only resends on change). */
export const pricingRev = () => rev;

/** Copy server rates into the shared objects above (in place, so every importer sees them). */
export function applyRates(r) {
  if (!r) return false;
  VEHICLES.forEach((v) => Object.assign(v, r.vehicles?.[v.code] || {}));
  Object.assign(PABILI, r.pabili || {});
  PARCEL_SIZES.forEach((s) => { if (r.padala?.sizes?.[s.code] != null) s.fee = r.padala.sizes[s.code]; });
  const { sizes, ...padala } = r.padala || {};
  Object.assign(PADALA, padala);
  Object.assign(SURGE, r.surge || {});
  Object.assign(MARKET, r.market || {});
  const changed = rev !== '' && rev !== String(r.rev);
  rev = String(r.rev ?? '');
  return changed;
}

export const rideVehicles = () => VEHICLES.filter((v) => v.ride);
export const padalaVehicles = () => VEHICLES.filter((v) => v.padala);
export const surgeOn = () => SURGE.multiplier > 1;
/** "Peak fare ×1.2 · Rainy day" style label for fare breakdowns. */
export const surgeLabel = () => `Peak fare ×${SURGE.multiplier}${SURGE.label ? ` · ${SURGE.label}` : ''}`;

/** The multiplier's extra on top of an amount (mirrors Pricing::surgeOn). */
function surgeExtra(amount) {
  return SURGE.multiplier > 1 ? roundTo(amount * SURGE.multiplier, 1) - roundTo(amount, 1) : 0;
}

/** Deterministic simulated route between two typed addresses (2.0–14.0 km). */
export function simulateRoute(from, to) {
  const h = hash(`${from.trim().toLowerCase()}→${to.trim().toLowerCase()}`);
  const km = Math.round((2 + (h % 120) / 10) * 10) / 10;
  return { km, minutes: Math.round(km * 3.2 + 4) };
}

export function rideFare(vehicleCode, km) {
  const v = VEHICLES.find((x) => x.code === vehicleCode) || VEHICLES[0];
  const raw = v.base + v.perKm * km;
  const fare = roundTo(raw, 1);
  const surge = surgeExtra(raw);
  const minFare = Math.max(0, (v.minFare || 0) - (fare + surge));
  return { base: v.base, distance: roundTo(v.perKm * km, 1), surge, minFare, total: fare + surge + minFare };
}

export function pabiliCharges(km, budget) {
  const raw = PABILI.deliveryBase + PABILI.perKm * Math.max(0, km - PABILI.includedKm);
  const delivery = roundTo(raw, 1);
  const surge = surgeExtra(raw);
  const b = Number(budget) || 0;
  return { delivery, surge, service: PABILI.fixedFee, budget: b, total: delivery + surge + PABILI.fixedFee + b };
}

/** Marketplace delivery for a store → customer distance (mirrors Pricing::marketDelivery). */
export function marketDelivery(km) {
  const raw = MARKET.deliveryBase + MARKET.perKm * Math.max(0, km - MARKET.includedKm);
  return { delivery: roundTo(raw, 1), surge: surgeExtra(raw) };
}
/** Lowest possible delivery fee (first km), for "from ₱49" labels before the address is known. */
export const marketDeliveryFrom = () => marketDelivery(0).delivery + marketDelivery(0).surge;

export function padalaCharges(vehicleCode, km, size, weightKg, fragile) {
  const v = VEHICLES.find((x) => x.code === vehicleCode) || VEHICLES[1];
  const raw = v.base + v.perKm * km;
  const base = roundTo(raw, 1);
  const surge = surgeExtra(raw);
  const sizeFee = PARCEL_SIZES.find((s) => s.code === size)?.fee || 0;
  const weightFee = Math.max(0, Math.ceil((Number(weightKg) || 0) - PADALA.freeKg)) * PADALA.perKg;
  const fragileFee = fragile ? PADALA.fragileFee : 0;
  return { base, surge, sizeFee, weightFee, fragileFee, total: base + surge + sizeFee + weightFee + fragileFee };
}
