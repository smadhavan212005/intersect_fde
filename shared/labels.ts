import type { OutletState, Tier, Trust, Verification } from './types.js';

export const VERIFICATION_LABEL: Record<Verification, string> = {
  counter_confirmed: 'Counter code confirmed',
  location_match: 'Location matches the shop',
  location_near: 'Location near the shop',
  ambiguous: 'Could be a neighbouring shop',
  away_from_pin: 'Away from the shop pin',
  no_reference: 'Shop has no pin to compare',
  self_reported: 'No location shared',
};

/** One line for the manager explaining what the grade means and how far to trust it. */
export const VERIFICATION_HELP: Record<Verification, string> = {
  counter_confirmed: 'The BDM entered or scanned the code posted at this counter. The strongest evidence we have.',
  location_match: 'The phone was at the shop’s pin with a good reading, and no other shop was close enough to be mistaken for it.',
  location_near: 'The phone was in the neighbourhood of the pin, or the reading was imprecise. Plausible, not conclusive.',
  ambiguous: 'The phone was at the pin, but another shop is just as close. Location alone cannot say which counter.',
  away_from_pin: 'The phone was more than 300 m from the shop’s pin. Either the BDM was elsewhere or the pin is wrong.',
  no_reference: 'We have no pin for this shop, so the reading cannot be compared. A counter-confirmed visit would fix the pin.',
  self_reported: 'No location was shared. The visit rests on the BDM’s word.',
};

export const TRUST_LABEL: Record<Trust, string> = { strong: 'Verified', partial: 'Plausible', weak: 'Unconfirmed' };

export const TIER_LABEL: Record<Tier, string> = { A: 'Top account', B: 'Core account', C: 'Small account', N: 'No billing' };

export const STATE_LABEL: Record<OutletState, string> = {
  growing: 'Growing',
  steady: 'Steady',
  declining: 'Declining',
  quiet: 'Stopped ordering',
  never: 'Never ordered',
};

/** The word on the rubber stamp. */
export const TRUST_STAMP: Record<Trust, string> = { strong: 'Verified', partial: 'Plausible', weak: 'Unconfirmed' };
