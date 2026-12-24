import type { UserAvatar } from "./avatars";
import type {
  BoxNumberingMethod,
  Phase,
  PaymentStatus,
  RoundStatus,
  SupportStatus,
  TieBreakMethod,
  TxType,
  WinnerShareMethod,
  WithdrawMode,
} from "./constants";

export type SessionUser = {
  id: number;
  username: string;
  fullName: string;
  nickname: string | null;
  avatar: UserAvatar;
  role: "member" | "admin";
  balance: number;
};

export type RoundOutcome = "winner" | "consolation" | "no_winner";
export type RoundPayoutPlace = "full" | "lucky1" | "lucky2" | "lucky3";
export type RoundPayout = {
  place: RoundPayoutPlace;
  username: string;
  cell: number;
  amount: number;
};

export type RoundView = {
  id: number;
  status: RoundStatus;
  startedAt: number;
  selectionEndsAt: number;
  drawAt: number;
  endsAt: number;
  price: number;
  prize: number;
  /** Current table capacity (grows with joined participants on dynamic rounds). */
  capacity: number;
  /** Per-player purchase limit for this round; null on legacy rounds (no limit). */
  maxBoxesPerPlayer: number | null;
  soldCount: number;
  winningCell: number | null;
  /** Full-hit winner only; null for consolation and no-winner rounds. */
  winner: string | null;
  /** Drawn-round result class; null while the round is open. */
  outcome: RoundOutcome | null;
  /** Full-hit shares or lucky1..3 consolation lines, in display order. */
  payouts: RoundPayout[];
  participants: number;
  minParticipants: number;
  /** True once the participant threshold is met and square purchases are allowed. */
  purchaseOpen: boolean;
  /** End of the extra joining window (epoch ms) once the minimum is reached; null before/after. */
  extraJoinEndsAt: number | null;
  /** True once the automatic box distribution finished for this round. */
  autoBoxesDistributed: boolean;
  /** False when the round was opened with free box selection disabled (auto boxes only). */
  allowFreeBoxSelection: boolean;
  /** True when the signed-in member joined this round ("Oyuna Katıl"). */
  joined: boolean;
};

export type WinnerEntry = {
  roundId: number;
  cell: number;
  username: string;
  nickname: string | null;
  avatar: UserAvatar;
  prize: number;
  at: number;
  /** "full" for a full-hit winner, lucky1..3 for consolation prizes. */
  place: RoundPayoutPlace;
};

export type ChatAudience = "all" | "direct" | "group";

export type ChatMessageRow = {
  id: number;
  userId: number;
  username: string;
  nickname: string | null;
  avatar: UserAvatar;
  body: string;
  createdAt: string;
  audience: ChatAudience;
  groupId: number | null;
  groupName: string | null;
  /** Display names (nickname when set, else username) of selected recipients for direct messages. */
  recipients: string[];
};

export type ChatResponse = {
  messages: ChatMessageRow[];
  latestId: number;
  /** True while the chat migration has not been applied to the database. */
  setupRequired?: boolean;
};

export type ChatUserOption = {
  id: number;
  username: string;
  nickname: string | null;
  avatar: UserAvatar;
  active: boolean;
  favorite: boolean;
};

export type ChatGroupOption = {
  id: number;
  name: string;
  ownerId: number;
  members: { id: number; username: string; nickname: string | null; avatar: UserAvatar }[];
};

export type ChatContacts = {
  users: ChatUserOption[];
  groups: ChatGroupOption[];
  setupRequired?: boolean;
};

export type LastCancelled = {
  roundId: number;
  at: number;
  minParticipants: number;
};

export type GameStateResponse = {
  now: number;
  running: boolean;
  maintenance: { active: boolean; message: string };
  /** Croupier assistant visibility and sound, controlled from Back Office > Ayarlar. */
  assistant: { voice: boolean; hidden: boolean };
  infoUrl: string;
  rules: string[];
  round: RoundView | null;
  full: boolean;
  tickets: [id: number, cell: number, username: string][];
  /** Version cursor of the ticket rows in this response; send as `since` for incremental polls. */
  ticketCursor: number;
  winners: WinnerEntry[];
  /** Total credits paid out as prizes today (Turkey day, full hits + consolation). */
  todayWon: number;
  lastCancelled: LastCancelled | null;
  me: SessionUser | null;
};

export type TxRow = {
  id: number;
  createdAt: string;
  userId: number;
  username: string;
  fullName: string;
  type: TxType;
  amount: number;
  balanceAfter: number;
  roundId: number | null;
  cell: number | null;
  note: string | null;
  actor: string | null;
};

export type Paged<T> = { rows: T[]; total: number; page: number; pageSize: number };

export type TransactionsResponse = Paged<TxRow> & { credit: number; debit: number };

export type MemberRow = {
  id: number;
  username: string;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  tcKimlikNo: string | null;
  birthDate: string | null;
  phone: string;
  balance: number;
  status: "active" | "suspended";
  createdAt: string;
  lastLoginAt: string | null;
  tickets: number;
  won: number;
};

export type MemberGameEntry = {
  roundId: number;
  startedAt: string;
  cells: number;
  spent: number;
  won: boolean;
  prize: number;
};

export type MemberReward = {
  roundId: number;
  cell: number;
  prize: number;
  drawnAt: string;
};

export type MemberDetail = {
  member: MemberRow & { spent: number; loaded: number };
  transactions: TxRow[];
  transactionCount: number;
  gameHistory: MemberGameEntry[];
  rewards: MemberReward[];
};

export type RoundRow = {
  id: number;
  status: RoundStatus;
  phase: Phase;
  purchaseOpen: boolean;
  startedAt: string;
  endsAt: string;
  winningCell: number | null;
  winner: string | null;
  soldCount: number;
  capacity: number;
  sales: number;
  payout: number;
  difference: number;
};

export type RoundDetail = {
  round: RoundRow;
  buyers: { userId: number; username: string; fullName: string; cells: number[]; spent: number }[];
};

export type LogRow = {
  id: number;
  createdAt: string;
  userId: number | null;
  username: string | null;
  actorRole: "admin" | "member" | "system" | "guest";
  category: string;
  action: string;
  description: string;
};

export type DashboardData = {
  memberCount: number;
  activeMembers: number;
  newToday: number;
  totalBalance: number;
  totalSales: number;
  totalPrizes: number;
  difference: number;
  totalPayments: number;
  pendingPaymentCount: number;
  pendingPaymentAmount: number;
  pendingWithdrawalCount: number;
  pendingWithdrawalAmount: number;
  totalWinners: number;
  running: boolean;
  maintenance: boolean;
  live: {
    roundId: number;
    soldCount: number;
    capacity: number;
    sales: number;
    phase: Phase;
    endsAt: number;
    participants: number;
    minParticipants: number;
    status: RoundStatus;
  } | null;
  now: number;
  rounds: { id: number; sales: number; payout: number }[];
  daily: {
    day: string;
    sales: number;
    prizes: number;
    difference: number;
    newMembers: number;
    rounds: number;
    winners: number;
    participants: number;
  }[];
  recentLogs: LogRow[];
};

export type SettingsData = {
  running: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  infoUrl: string;
  paymentNote: string;
  cellPrice: number;
  selectionMs: number;
  waitMs: number;
  resultMs: number;
  minParticipants: number;
  assistantVoice: boolean;
  assistantHidden: boolean;
  withdrawMode: WithdrawMode;
  prizePool: number;
  baseParticipantCount: number;
  boxesPerParticipant: number;
  maxBoxesPerPlayer: number;
  winnerPercentage: number;
  housePercentage: number;
  carryPercentage: number;
  noWinnerHousePercentage: number;
  noWinnerCarryPercentage: number;
  lucky1Percentage: number;
  lucky2Percentage: number;
  lucky3Percentage: number;
  extraJoinMs: number;
  totalAutoBoxes: number;
  boxNumberingMethod: BoxNumberingMethod;
  allowFreeBoxSelection: boolean;
  tieBreakMethod: TieBreakMethod;
  allowMultiPrize: boolean;
  winnerShareMethod: WinnerShareMethod;
  updatedAt: string;
  now: number;
  round: { id: number; status: RoundStatus; phase: Phase; endsAt: number } | null;
};

export type InfoRuleRow = {
  id: number;
  text: string;
  sortOrder: number;
  isActive: boolean;
};

export type PaymentMethodRow = {
  id: number;
  name: string;
  network: string;
  address: string;
  description: string;
  isActive: boolean;
  sortOrder: number;
};

export type PaymentRequestRow = {
  id: number;
  userId: number;
  username: string;
  fullName: string;
  methodId: number | null;
  methodName: string;
  amount: number;
  reference: string;
  note: string | null;
  status: PaymentStatus;
  adminNote: string | null;
  processedByUsername: string | null;
  processedAt: string | null;
  balanceAfter: number | null;
  createdAt: string;
};

export type PaymentsResponse = Paged<PaymentRequestRow> & {
  counts: Record<PaymentStatus, number>;
  pendingAmount: number;
};

export type MemberPaymentMethod = {
  id: number;
  name: string;
  network: string;
  address: string;
  description: string;
};

export type MemberPaymentRow = {
  id: number;
  methodName: string;
  amount: number;
  reference: string;
  note: string | null;
  status: PaymentStatus;
  adminNote: string | null;
  createdAt: string;
};

export type WithdrawalRequestRow = {
  id: number;
  userId: number;
  username: string;
  fullName: string;
  amount: number;
  bankName: string;
  accountHolder: string;
  iban: string;
  note: string | null;
  status: PaymentStatus;
  adminNote: string | null;
  processedByUsername: string | null;
  processedAt: string | null;
  balanceAfter: number | null;
  createdAt: string;
};

export type WithdrawalsResponse = Paged<WithdrawalRequestRow> & {
  counts: Record<PaymentStatus, number>;
  pendingAmount: number;
  mode: WithdrawMode;
};

export type MemberWithdrawalRow = {
  id: number;
  amount: number;
  bankName: string;
  accountHolder: string;
  iban: string;
  note: string | null;
  status: PaymentStatus;
  adminNote: string | null;
  createdAt: string;
};

export type WithdrawSummary = {
  mode: WithdrawMode;
  balance: number;
  pendingAmount: number;
  maxWithdrawable: number;
  totalWon: number;
  totalLoaded: number;
  totalWithdrawn: number;
};

export type MemberWithdrawalsResponse = {
  rows: MemberWithdrawalRow[];
  summary: WithdrawSummary;
};

export type WinnerRow = {
  roundId: number;
  userId: number;
  username: string;
  winningCell: number;
  prize: number;
  /** Payout place when the row comes from a round_distributions payout line. */
  place: RoundPayoutPlace | null;
  drawnAt: string;
};

export type CashMovementRow = {
  roundId: number;
  status: RoundStatus;
  soldCount: number;
  sales: number;
  refunds: number;
  /** Paid to the winner (0 when there was no winner). */
  prize: number;
  /** House share of this round (Kasa Net). */
  net: number;
  /** Amount moved into the prize pool for the next round. */
  carry: number;
  /** Prize pool carried into this round's distribution base. */
  poolBefore: number;
  /** True when the round was settled with the distribution algorithm (snapshot ratios below). */
  algorithmic: boolean;
  winnerPercentage: number | null;
  housePercentage: number | null;
  carryPercentage: number | null;
  noWinnerHousePercentage: number | null;
  noWinnerCarryPercentage: number | null;
  lucky1Percentage: number | null;
  lucky2Percentage: number | null;
  lucky3Percentage: number | null;
  winningCell: number | null;
  winner: string | null;
  outcome: RoundOutcome | null;
  /** Full-hit shares or lucky1..3 consolation lines for this round. */
  payouts: RoundPayout[];
  endedAt: string;
};

export type CashSummary = {
  balance: number;
  totalSales: number;
  totalRefunds: number;
  totalPrizes: number;
  /** Prize pool accumulated for the next round (kept separately from the house balance). */
  prizePool: number;
  totalRounds: number;
  lostRounds: number;
  paidRounds: number;
  cancelledRounds: number;
  openRound: { id: number; soldCount: number; sales: number } | null;
};

export type CashData = Paged<CashMovementRow> & { summary: CashSummary };

export type SupportMessageRow = {
  id: number;
  threadId: number;
  senderRole: "member" | "admin";
  senderUsername: string | null;
  body: string;
  internal: boolean;
  createdAt: string;
};

export type SupportMemberInfo = {
  id: number;
  username: string;
  nickname: string | null;
  avatar: UserAvatar;
  fullName: string;
  email: string | null;
  phone: string;
  balance: number;
  status: "active" | "suspended";
  createdAt: string;
  lastLoginAt: string | null;
};

export type SupportThreadRow = {
  id: number;
  userId: number;
  username: string;
  nickname: string | null;
  avatar: UserAvatar;
  subject: string;
  status: SupportStatus;
  adminUnread: number;
  userUnread: number;
  lastMessage: string | null;
  lastMessageAt: string;
  createdAt: string;
};

export type SupportListResponse = Paged<SupportThreadRow> & {
  counts: Record<SupportStatus, number>;
  unread: number;
};

export type SupportThreadDetail = {
  thread: SupportThreadRow;
  messages: SupportMessageRow[];
  member?: SupportMemberInfo | null;
};

export type MemberSupportData = {
  threads: SupportThreadDetail[];
  unread: number;
};

export type SystemCheck = { name: string; ok: boolean; detail: string };

export type PlayerPanelData = {
  profile: {
    id: number;
    username: string;
    nickname: string | null;
    avatar: UserAvatar;
    fullName: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    tcKimlikNo: string | null;
    birthDate: string | null;
    phone: string;
    role: "member" | "admin";
    status: "active" | "suspended";
    balance: number;
    createdAt: string;
    lastLoginAt: string | null;
  };
  stats: {
    totalLoaded: number;
    totalSpent: number;
    totalWon: number;
    totalRefunded: number;
    roundsPlayed: number;
    wins: number;
  };
  transactions: TxRow[];
  transactionCount: number;
  payments: MemberPaymentRow[];
  withdrawals: MemberWithdrawalRow[];
  gameHistory: MemberGameEntry[];
  rewards: MemberReward[];
  activeRound: {
    id: number;
    status: RoundStatus;
    minParticipants: number;
    participants: number;
    purchaseOpen: boolean;
    joined: boolean;
    price: number;
    prize: number;
    endsAt: number;
    myCells: number[];
  } | null;
};

export type SystemStatus = {
  now: string;
  database: { ok: boolean; latencyMs: number; serverTime: string | null; error: string | null };
  supabase: {
    urlConfigured: boolean;
    anonKeyConfigured: boolean;
    serviceKeyConfigured: boolean;
    realtimeConfigured: boolean;
  };
  runtime: {
    node: string;
    environment: string;
    vercelEnv: string | null;
    region: string | null;
    deploymentUrl: string | null;
    commit: string | null;
    uptimeSeconds: number;
  };
  game: {
    running: boolean;
    maintenanceMode: boolean;
    maintenanceMessage: string;
    tickerLastTickAt: number | null;
    tickerLastError: string | null;
    activeRound: {
      id: number;
      status: RoundStatus;
      phase: Phase;
      soldCount: number;
      participants: number;
      minParticipants: number;
      endsAt: number;
    } | null;
    lastWinner: { roundId: number; username: string; cell: number; prize: number; drawnAt: string } | null;
    totalRounds: number;
    openRounds: number;
  };
  checks: SystemCheck[];
  warnings: string[];
  lastCheckAt: string;
};
