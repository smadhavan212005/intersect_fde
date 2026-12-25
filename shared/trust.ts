import type { ShopConfirmation, Trust, Verification } from './types.js';

/** Collapses the seven location grades into the three a person reads: verified, plausible, unconfirmed. */
export function trustOf(v: Verification): Trust {
  switch (v) {
    case 'counter_confirmed':
    case 'location_match':
      return 'strong';
    case 'location_near':
    case 'no_reference':
      return 'partial';
    default:
      return 'weak';
  }
}

/**
 * The overall read on a visit. The shop is an independent witness, so its answer outranks anything from the BDM's own phone:
 * a shop that says "yes, they came" settles it, and a shop that says "no" turns the visit into a dispute whatever the location said.
 */
export function evidenceOf(v: Verification, shop: ShopConfirmation | null): Trust {
  if (shop === 'no') return 'weak';
  if (shop === 'yes') return 'strong';
  return trustOf(v);
}
