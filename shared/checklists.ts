/**
 * The five-step counter conversation.
 *
 * The skeleton is identical for every outlet type so a BDM builds one habit
 * (and so results can be compared across types). What changes by type is the
 * wording of each prompt and the short list of options offered for
 * "what is holding them back" and "what will we do".
 *
 * These prompts are a first draft written from the brief. They are meant to be
 * edited by the business: change them here and nothing else needs to move.
 */

export const OUTLET_TYPES = ['General Trade', 'Mobile Specialist', 'Premium Reseller', 'Multi-Yard'] as const;
export type OutletType = (typeof OUTLET_TYPES)[number];

/** Never more than five. A BDM on the road will not work through more. */
export const STEP_KEYS = ['review', 'blockers', 'help', 'collect', 'order'] as const;
export type StepKey = (typeof STEP_KEYS)[number];

export interface Option {
  id: string;
  label: string;
}

export interface ChecklistStep {
  key: StepKey;
  title: string;
  /** What to say or ask at the counter, in one line. */
  prompt: string;
  /** Optional second line, shown smaller. */
  hint?: string;
  /** Tap-to-pick answers, for the steps that have them. */
  options?: Option[];
}

export interface Checklist {
  type: OutletType;
  steps: ChecklistStep[];
}

const BLOCKERS: Record<string, string> = {
  stock: 'Stock shortage',
  margin: 'Margin or price vs others',
  demand: 'Weak customer demand',
  credit: 'Cash or credit limit',
  range: 'Models or colours missing',
  finance: 'EMI or finance offers',
  footfall: 'Low footfall or staff',
  branch: 'Branch stock imbalance',
  approval: 'HQ buying approval slow',
  allocation: 'Launch allocation',
  other: 'Something else',
};

const HELP: Record<string, string> = {
  scheme: 'Scheme or margin support',
  allocation: 'Priority stock allocation',
  credit_review: 'Review credit terms',
  display: 'Display and branding',
  demo: 'Demo device',
  training: 'Staff product training',
  transfer: 'Move stock between branches',
  escalate: 'Escalate to manager',
  emi_push: 'Push EMI and finance offers',
  hq_meeting: 'Meet the head office buyer',
  other: 'Something else',
};

const pick = (lib: Record<string, string>, ids: string[]): Option[] => ids.map((id) => ({ id, label: lib[id] ?? id }));

const titles = {
  review: 'How the shop did',
  blockers: 'What is holding them back',
  help: 'What we will do to help',
  collect: 'What is owed',
  order: 'Next order',
} as const;

const step = (key: StepKey, prompt: string, hint?: string, options?: Option[]): ChecklistStep => ({
  key,
  title: titles[key],
  prompt,
  hint,
  options,
});

export const CHECKLISTS: Record<OutletType, Checklist> = {
  'General Trade': {
    type: 'General Trade',
    steps: [
      step('review', 'Go through last month against this month with the owner.', 'Fast movers first. Where did units drop?'),
      step('blockers', 'Ask what is slowing them down.', 'Pick all that apply.', pick(BLOCKERS, ['stock', 'margin', 'demand', 'credit', 'range', 'other'])),
      step('help', 'Agree one or two things we will do.', 'Anything you pick becomes a follow-up with a date.', pick(HELP, ['scheme', 'allocation', 'credit_review', 'display', 'escalate', 'other'])),
      step('collect', 'Ask for what is due.', 'On credit terms, start with the oldest invoice.'),
      step('order', 'Ask for the next order.', 'Match it to what is moving.'),
    ],
  },
  'Mobile Specialist': {
    type: 'Mobile Specialist',
    steps: [
      step('review', 'Which models and colours moved, and which sat on the shelf?', 'Compare with last month.'),
      step('blockers', 'Ask what is stopping more iPhone sales.', 'Pick all that apply.', pick(BLOCKERS, ['range', 'stock', 'finance', 'margin', 'demand', 'other'])),
      step('help', 'Agree what we will do.', 'Anything you pick becomes a follow-up with a date.', pick(HELP, ['allocation', 'emi_push', 'demo', 'training', 'scheme', 'other'])),
      step('collect', 'Ask for what is due.'),
      step('order', 'Ask for the next order.', 'Build it around the models that are selling.'),
    ],
  },
  'Premium Reseller': {
    type: 'Premium Reseller',
    steps: [
      step('review', 'Pro and Pro Max sales against last month. How did accessories attach?', 'Premium shops live on the top end.'),
      step('blockers', 'Ask what is limiting premium sales.', 'Pick all that apply.', pick(BLOCKERS, ['allocation', 'stock', 'finance', 'margin', 'footfall', 'other'])),
      step('help', 'Agree what we will do.', 'Anything you pick becomes a follow-up with a date.', pick(HELP, ['allocation', 'display', 'demo', 'training', 'scheme', 'other'])),
      step('collect', 'Ask for what is due.'),
      step('order', 'Ask for the next order.', 'Cover replenishment and any launch pre-booking.'),
    ],
  },
  'Multi-Yard': {
    type: 'Multi-Yard',
    steps: [
      step('review', 'Go branch by branch. Which branch carried the number?', 'Compare with last month.'),
      step('blockers', 'Ask where the group is stuck.', 'Pick all that apply.', pick(BLOCKERS, ['branch', 'approval', 'stock', 'credit', 'margin', 'other'])),
      step('help', 'Agree what we will do.', 'Anything you pick becomes a follow-up with a date.', pick(HELP, ['transfer', 'hq_meeting', 'credit_review', 'allocation', 'escalate', 'other'])),
      step('collect', 'Ask for what is due across the group.'),
      step('order', 'Ask for the next order.', 'Note whether it is one group order or per branch.'),
    ],
  },
};

export function checklistFor(type: string): Checklist {
  return CHECKLISTS[type as OutletType] ?? CHECKLISTS['General Trade'];
}

export const NOT_MET_REASONS: Option[] = [
  { id: 'closed', label: 'Shop was closed' },
  { id: 'owner_away', label: 'Owner not there' },
  { id: 'declined', label: 'Owner had no time' },
  { id: 'other', label: 'Something else' },
];

export const BLOCKER_LABELS = BLOCKERS;
export const HELP_LABELS = HELP;
