/** Shapes that cross the wire between the server and the web app. */
import type { Checklist, StepKey } from './checklists.js';

export type Role = 'bdm' | 'admin' | 'store';
export type Tier = 'A' | 'B' | 'C' | 'N';
export type OutletState = 'growing' | 'steady' | 'declining' | 'quiet' | 'never';
export type OutletStatus = 'Active' | 'Dormant' | 'Hold' | 'Inactive' | 'Unknown';
export type Trust = 'strong' | 'partial' | 'weak';
export type Verification =
  | 'counter_confirmed'
  | 'location_match'
  | 'location_near'
  | 'ambiguous'
  | 'away_from_pin'
  | 'no_reference'
  | 'self_reported';

/** What the sign-in lists show. Never a phone number or an owner's name. */
export interface DirectoryEntry {
  id: string;
  name: string;
  /** The town for BDMs and shops, the title for admins. */
  detail: string;
}

export interface AuthConfig {
  /** Sign-in lists are hidden until the site access code is entered. */
  gateRequired: boolean;
  gateOpen: boolean;
  demoMode: boolean;
  /** Shown under the PIN box while every account still starts on the default PIN. */
  pinHint: string | null;
}

/* ---------- visit slots ---------- */

export type SlotPart = 'morning' | 'afternoon' | 'evening';
export type SlotStatus = 'requested' | 'confirmed' | 'declined' | 'cancelled' | 'done';
export type ShopConfirmation = 'pending' | 'yes' | 'no';

export interface SlotInfo {
  id: string;
  date: string;
  part: SlotPart;
  status: SlotStatus;
}

export interface BookSlotRequest {
  /** Made on the phone so a retry cannot book twice. */
  id: string;
  outletId: string;
  date: string;
  part: SlotPart;
}

export interface StoreSlotRequest extends SlotInfo {
  bdmName: string;
}

export interface StoreVisitCheck {
  visitId: string;
  bdmName: string;
  date: string;
  outcome: 'met' | 'not_met';
}

export interface StoreHome {
  shop: { id: string; name: string; town: string; ownerName: string | null };
  /** Visits a BDM has asked for, waiting for a yes or no. */
  requests: StoreSlotRequest[];
  /** Visits the BDM says happened, waiting for the shop to say so too. */
  visitChecks: StoreVisitCheck[];
  /** Agreed visits still to come. */
  upcoming: StoreSlotRequest[];
  history: { date: string; bdmName: string; answer: 'yes' | 'no' }[];
}

export interface ApiError {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

/* ---------- session ---------- */

export interface SessionUser {
  id: string;
  name: string;
  role: Role;
  /** Admins: what they do, for example Manager or TA. */
  title?: string | null;
  territory: string | null;
}

export interface MeResponse {
  user: SessionUser;
  demoMode: boolean;
  /** India date on the server. */
  today: string;
  /** Latest month present in billing, e.g. 2026-07. */
  billingMonth: string | null;
}

/* ---------- outlets ---------- */

export interface OutletRow {
  id: string;
  name: string;
  type: string;
  town: string;
  status: OutletStatus;
  tier: Tier;
  state: OutletState;
  ownerName: string | null;
  phone: string | null;
  creditDays: number | null;
  /** Units in the latest billing month and the month before. */
  units: number;
  prevUnits: number;
  monthlyValue: number;
  lastSeen: string | null;
  lastSeenSource: 'beat' | 'old_log' | null;
  /** Another shop's pin is within 50 m. Location alone cannot tell them apart. */
  crowded: boolean;
  hasPin: boolean;
  openFollowUps: number;
}

export interface MonthPoint {
  month: string;
  units: number;
  value: number;
}

export interface Neighbour {
  id: string;
  name: string;
  distanceM: number;
}

export interface ConversationEntry {
  date: string;
  source: 'beat' | 'old_log';
  headline: string;
  detail?: string;
  verification?: Verification;
  shopConfirmation?: ShopConfirmation | null;
}

export type CommitmentKind = 'help' | 'collection' | 'order' | 'revisit';

export interface CommitmentRow {
  id: number;
  outletId: string;
  outletName: string;
  kind: CommitmentKind;
  text: string;
  dueDate: string;
  status: 'open' | 'done' | 'dropped';
  overdue: boolean;
}

export interface OutletDetail extends OutletRow {
  lat: number | null;
  lon: number | null;
  months: MonthPoint[];
  neighbours: Neighbour[];
  /** Same owner, same spot: probably this shop recorded twice. */
  twins: Neighbour[];
  recent: ConversationEntry[];
  commitments: CommitmentRow[];
  checklist: Checklist;
  openVisitId: string | null;
  /** The next visit slot asked for or agreed with this shop. */
  slot: SlotInfo | null;
}

/* ---------- planning ---------- */

export type StopState = 'planned' | 'in_progress' | 'met' | 'not_met';

export interface PlanStop {
  outlet: OutletRow;
  state: StopState;
  visitId: string | null;
  slot: SlotInfo | null;
  /** Visited without being on the plan. */
  walkIn: boolean;
}

export interface PlanDay {
  date: string;
  stops: PlanStop[];
}

export interface Suggestion {
  outlet: OutletRow;
  reason: string;
  kind: 'follow_up' | 'quiet' | 'declining' | 'maintain' | 'develop';
}

export interface WeekScore {
  stopsPlanned: number;
  stopsDone: number;
  walkIns: number;
  collected: number;
  orderUnits: number;
  conversations: number;
  followUpsClosed: number;
}

export interface WeekResponse {
  weekStart: string;
  today: string;
  days: PlanDay[];
  score: WeekScore;
  openVisitId: string | null;
}

/* ---------- visits ---------- */

export interface GpsReading {
  lat: number;
  lon: number;
  accuracyM: number;
}

export interface VisitSummary {
  id: string;
  outletId: string;
  outletName: string;
  outletType: string;
  bdmId: string;
  bdmName: string;
  date: string;
  checkedInAt: string;
  completedAt: string | null;
  durationMins: number | null;
  status: 'open' | 'met' | 'not_met';
  verification: Verification;
  /** The overall read: the shop's answer outranks the BDM's own phone. */
  trust: Trust;
  shopConfirmation: ShopConfirmation | null;
  slotStatus: SlotStatus | null;
  distanceM: number | null;
  accuracyM: number | null;
  stepsDone: number;
  collected: number | null;
  orderUnits: number | null;
  planned: boolean;
  isDemo: boolean;
  clockAdjusted: boolean;
}

export interface StepDone {
  done: boolean;
}

export interface VisitSteps {
  review: StepDone;
  blockers: StepDone & { reasons: string[]; none?: boolean; note?: string };
  help: StepDone & { actions: string[]; dueDate?: string; note?: string };
  collect: StepDone & { status?: 'collected' | 'nothing_due' | 'promised'; amount?: number; promisedDate?: string };
  order: StepDone & { status?: 'placed' | 'promised' | 'none'; units?: number; expectedDate?: string };
}

export type NotMetReason = 'closed' | 'owner_away' | 'declined' | 'other';

export interface CompleteRequest {
  at: string;
  result: 'met' | 'not_met';
  notMetReason?: NotMetReason;
  steps?: VisitSteps;
  note?: string;
  /** For a missed meeting: when to try again. */
  revisitDate?: string;
}

export interface VisitDetail extends VisitSummary {
  steps: VisitSteps | null;
  notMetReason: NotMetReason | null;
  note: string | null;
  commitments: CommitmentRow[];
}

export interface CheckInResponse {
  visit: VisitSummary;
  /** True when location alone cannot settle which shop this is. */
  needsCode: boolean;
  /** A code was entered but did not match this shop. The visit is still saved. */
  codeRejected: boolean;
}

/* ---------- manager ---------- */

export interface TeamRow {
  id: string;
  name: string;
  territory: string;
  phone: string | null;
  outlets: number;
  week: {
    planned: number;
    done: number;
    verified: number;
    weak: number;
    topTierVisits: number;
    collected: number;
    orderUnits: number;
  };
  lastActive: string | null;
}

export interface TierRow {
  tier: Tier;
  outlets: number;
  valueShare: number;
  visits: number;
  visitShare: number;
  visitsPerOutlet: number;
}

export interface OverviewResponse {
  from: string;
  to: string;
  totals: {
    visits: number;
    met: number;
    verifiedShare: number;
    weakShare: number;
    shopConfirmed: number;
    shopDisputed: number;
    awaitingShop: number;
    topTierVisits: number;
    collected: number;
    orderUnits: number;
    openCommitments: number;
    overdueCommitments: number;
  };
  team: TeamRow[];
  blockers: { id: string; label: string; count: number }[];
  hasDemoData: boolean;
}

export interface NeglectedOutlet {
  outlet: OutletRow;
  bdmName: string;
  daysSince: number | null;
}

export interface AuditFinding {
  id: string;
  title: string;
  detail: string;
  count: number;
  of: number;
  severity: 'high' | 'medium' | 'low';
}

export interface TwinPair {
  town: string;
  owner: string | null;
  a: { id: string; name: string; units: number; loggedVisits: number };
  b: { id: string; name: string; units: number; loggedVisits: number };
  distanceM: number;
}

export interface AuditResponse {
  twins: TwinPair[];
  period: { from: string; to: string };
  totalVisits: number;
  tiers: TierRow[];
  findings: AuditFinding[];
  perBdm: { bdmId: string; name: string; visits: number; flagged: number; flaggedShare: number }[];
}

export interface PinSuggestion {
  outletId: string;
  current: { lat: number; lon: number } | null;
  suggested: { lat: number; lon: number; basis: string } | null;
}

export interface ImportResult {
  rows: number;
  months: string[];
  skipped: number;
}

export type { Checklist, StepKey };
