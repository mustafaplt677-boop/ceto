import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const tz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    username: text("username").notNull(),
    usernameKey: text("username_key").notNull(),
    nickname: text("nickname"),
    avatar: text("avatar").$type<"bay" | "bayan">().notNull().default("bay"),
    passwordHash: text("password_hash").notNull(),
    fullName: text("full_name").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    email: text("email"),
    tcKimlikNo: text("tc_kimlik_no"),
    birthDate: date("birth_date"),
    phone: text("phone").notNull(),
    role: text("role").$type<"member" | "admin">().notNull().default("member"),
    status: text("status").$type<"active" | "suspended">().notNull().default("active"),
    balance: integer("balance").notNull().default(0),
    createdAt: tz("created_at").notNull().defaultNow(),
    lastLoginAt: tz("last_login_at"),
  },
  (t) => [
    uniqueIndex("users_username_key_idx").on(t.usernameKey),
    index("users_created_at_idx").on(t.createdAt),
    check("users_balance_non_negative", sql`${t.balance} >= 0`),
    check("users_avatar_check", sql`${t.avatar} in ('bay', 'bayan')`),
    check(
      "users_nickname_check",
      sql`${t.nickname} is null or char_length(btrim(${t.nickname})) between 2 and 24`,
    ),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: tz("expires_at").notNull(),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

export const rounds = pgTable(
  "rounds",
  {
    id: serial("id").primaryKey(),
    status: text("status").$type<"open" | "drawn" | "cancelled">().notNull().default("open"),
    startedAt: tz("started_at").notNull(),
    selectionEndsAt: tz("selection_ends_at").notNull(),
    drawAt: tz("draw_at").notNull(),
    endsAt: tz("ends_at").notNull(),
    price: integer("price").notNull(),
    prize: integer("prize").notNull(),
    minParticipants: integer("min_participants").notNull().default(5),
    soldCount: integer("sold_count").notNull().default(0),
    winningCell: integer("winning_cell"),
    winnerUserId: integer("winner_user_id").references(() => users.id),
    drawnAt: tz("drawn_at"),
    cancelledAt: tz("cancelled_at"),
    purchaseOpenedAt: tz("purchase_opened_at"),
    /** Extra joining countdown start: set when the minimum is reached; new players may still join. */
    extraJoinEndsAt: tz("extra_join_ends_at"),
    /** Set once automatic boxes were distributed at the end of the extra joining window. */
    boxesDistributedAt: tz("boxes_distributed_at"),
    /** Per-round snapshots taken when the round is created (null on legacy rounds). */
    capacity: integer("capacity"),
    baseParticipantCount: integer("base_participant_count"),
    boxesPerParticipant: integer("boxes_per_participant"),
    maxBoxesPerPlayer: integer("max_boxes_per_player"),
    winnerPercentage: integer("winner_percentage"),
    housePercentage: integer("house_percentage"),
    carryPercentage: integer("carry_percentage"),
    noWinnerHousePercentage: integer("no_winner_house_percentage"),
    noWinnerCarryPercentage: integer("no_winner_carry_percentage"),
    poolBefore: integer("pool_before"),
    extraJoinMs: integer("extra_join_ms"),
    totalAutoBoxes: integer("total_auto_boxes"),
    boxNumberingMethod: text("box_numbering_method").$type<"sequential" | "random">(),
    allowFreeBoxSelection: boolean("allow_free_box_selection"),
    lucky1Percentage: integer("lucky1_percentage"),
    lucky2Percentage: integer("lucky2_percentage"),
    lucky3Percentage: integer("lucky3_percentage"),
    tieBreakMethod: text("tie_break_method").$type<"lower_first" | "higher_first" | "share">(),
    allowMultiPrize: boolean("allow_multi_prize"),
    winnerShareMethod: text("winner_share_method").$type<"equal" | "first">(),
  },
  (t) => [index("rounds_winner_idx").on(t.winnerUserId), index("rounds_status_idx").on(t.status)],
);

/**
 * Members who joined the round with "Oyuna Katıl" before buying anything. The minimum
 * participant rule and the public counter use this table, so cancelled rounds leave no
 * ticket or ledger rows behind.
 */
export const roundParticipants = pgTable(
  "round_participants",
  {
    id: serial("id").primaryKey(),
    roundId: integer("round_id")
      .notNull()
      .references(() => rounds.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("round_participants_round_user_idx").on(t.roundId, t.userId),
    index("round_participants_user_idx").on(t.userId),
  ],
);

/**
 * Sold squares. One row per player per round: the squares live in `cells` (integer[]) and are
 * updated in place. A database trigger guarantees a square can only be owned once per round;
 * `cell` is kept only for legacy rows written before the cells-array migration.
 */
export const tickets = pgTable(
  "tickets",
  {
    id: serial("id").primaryKey(),
    roundId: integer("round_id")
      .notNull()
      .references(() => rounds.id),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    cell: integer("cell"),
    cells: integer("cells")
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    price: integer("price").notNull(),
    version: bigint("version", { mode: "number" })
      .notNull()
      .default(sql`nextval('public.tickets_version_seq')`),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tickets_round_cell_idx").on(t.roundId, t.cell),
    index("tickets_user_id_idx").on(t.userId),
    index("tickets_round_user_idx").on(t.roundId, t.userId),
  ],
);

/** Credit ledger. Every balance change (and account-level admin action) is recorded here. */
export const transactions = pgTable(
  "transactions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    type: text("type")
      .$type<
        | "load"
        | "deduct"
        | "purchase"
        | "prize"
        | "refund"
        | "payment"
        | "withdraw"
        | "password_reset"
        | "status_change"
      >()
      .notNull(),
    amount: integer("amount").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    roundId: integer("round_id").references(() => rounds.id),
    cell: integer("cell"),
    /** Squares bought in this movement (batch purchases are one ledger row). */
    cells: integer("cells")
      .array()
      .notNull()
      .default(sql`'{}'::integer[]`),
    /** Client request key; a retried identical request never charges twice. */
    requestId: text("request_id"),
    note: text("note"),
    actorId: integer("actor_id").references(() => users.id),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("transactions_user_created_idx").on(t.userId, t.createdAt),
    index("transactions_created_idx").on(t.createdAt),
    index("transactions_type_idx").on(t.type),
    index("transactions_round_idx").on(t.roundId),
    // A round can refund a member at most once (idempotent refunds).
    uniqueIndex("transactions_round_refund_user_idx")
      .on(t.roundId, t.userId)
      .where(sql`${t.type} = 'refund'`),
    uniqueIndex("transactions_user_request_idx")
      .on(t.userId, t.requestId)
      .where(sql`${t.requestId} is not null`),
    index("transactions_round_type_idx").on(t.roundId, t.type),
  ],
);

export const settings = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  roundsRunning: boolean("rounds_running").notNull().default(true),
  infoUrl: text("info_url").notNull().default(""),
  cellPrice: integer("cell_price").notNull().default(2),
  selectionMs: integer("selection_ms").notNull().default(75000),
  waitMs: integer("wait_ms").notNull().default(5000),
  resultMs: integer("result_ms").notNull().default(10000),
  minParticipants: integer("min_participants").notNull().default(5),
  maintenanceMode: boolean("maintenance_mode").notNull().default(false),
  maintenanceMessage: text("maintenance_message").notNull().default(""),
  paymentNote: text("payment_note").notNull().default(""),
  assistantVoice: boolean("assistant_voice").notNull().default(true),
  assistantHidden: boolean("assistant_hidden").notNull().default(false),
  withdrawMode: text("withdraw_mode").$type<"investment" | "winnings" | "balance">().notNull().default("balance"),
  prizePool: integer("prize_pool").notNull().default(0),
  baseParticipantCount: integer("base_participant_count").notNull().default(50),
  boxesPerParticipant: integer("boxes_per_participant").notNull().default(25),
  maxBoxesPerPlayer: integer("max_boxes_per_player").notNull().default(1250),
  winnerPercentage: integer("winner_percentage").notNull().default(70),
  housePercentage: integer("house_percentage").notNull().default(20),
  carryPercentage: integer("carry_percentage").notNull().default(10),
  noWinnerHousePercentage: integer("no_winner_house_percentage").notNull().default(30),
  noWinnerCarryPercentage: integer("no_winner_carry_percentage").notNull().default(10),
  lucky1Percentage: integer("lucky1_percentage").notNull().default(30),
  lucky2Percentage: integer("lucky2_percentage").notNull().default(18),
  lucky3Percentage: integer("lucky3_percentage").notNull().default(12),
  extraJoinMs: integer("extra_join_ms").notNull().default(30000),
  totalAutoBoxes: integer("total_auto_boxes").notNull().default(50),
  boxNumberingMethod: text("box_numbering_method").$type<"sequential" | "random">().notNull().default("sequential"),
  allowFreeBoxSelection: boolean("allow_free_box_selection").notNull().default(true),
  tieBreakMethod: text("tie_break_method").$type<"lower_first" | "higher_first" | "share">().notNull().default("lower_first"),
  allowMultiPrize: boolean("allow_multi_prize").notNull().default(true),
  winnerShareMethod: text("winner_share_method").$type<"equal" | "first">().notNull().default("equal"),
  updatedAt: tz("updated_at").notNull().defaultNow(),
});

/** Immutable history of every drawn round's prize distribution (one row per round). */
export const roundDistributions = pgTable(
  "round_distributions",
  {
    id: serial("id").primaryKey(),
    roundId: integer("round_id")
      .notNull()
      .references(() => rounds.id),
    basis: text("basis").$type<"algorithm" | "legacy">().notNull().default("algorithm"),
    outcome: text("outcome").$type<"winner" | "no_winner" | "consolation">().notNull(),
    sales: integer("sales").notNull(),
    poolBefore: integer("pool_before").notNull().default(0),
    base: integer("base").notNull(),
    winnerUserId: integer("winner_user_id").references(() => users.id),
    winnerCell: integer("winner_cell"),
    winnerPercentage: integer("winner_percentage").notNull().default(0),
    housePercentage: integer("house_percentage").notNull().default(0),
    carryPercentage: integer("carry_percentage").notNull().default(0),
    noWinnerHousePercentage: integer("no_winner_house_percentage").notNull().default(0),
    noWinnerCarryPercentage: integer("no_winner_carry_percentage").notNull().default(0),
    winnerPayout: integer("winner_payout").notNull().default(0),
    houseAmount: integer("house_amount").notNull(),
    carryAmount: integer("carry_amount").notNull(),
    poolAfter: integer("pool_after").notNull().default(0),
    lucky1Percentage: integer("lucky1_percentage").notNull().default(0),
    lucky2Percentage: integer("lucky2_percentage").notNull().default(0),
    lucky3Percentage: integer("lucky3_percentage").notNull().default(0),
    lucky1UserId: integer("lucky1_user_id").references(() => users.id),
    lucky1Cell: integer("lucky1_cell"),
    lucky1Payout: integer("lucky1_payout").notNull().default(0),
    lucky2UserId: integer("lucky2_user_id").references(() => users.id),
    lucky2Cell: integer("lucky2_cell"),
    lucky2Payout: integer("lucky2_payout").notNull().default(0),
    lucky3UserId: integer("lucky3_user_id").references(() => users.id),
    lucky3Cell: integer("lucky3_cell"),
    lucky3Payout: integer("lucky3_payout").notNull().default(0),
    payouts: jsonb("payouts").$type<
      { userId: number; username: string; cell: number; place: string; amount: number }[]
    >(),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("round_distributions_round_idx").on(t.roundId),
    index("round_distributions_created_idx").on(t.createdAt),
  ],
);

/** Announcement rules on the home page, fully managed from Back Office > Ayarlar. */
export const infoRules = pgTable(
  "info_rules",
  {
    id: serial("id").primaryKey(),
    text: text("text").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: tz("created_at").notNull().defaultNow(),
    updatedAt: tz("updated_at").notNull().defaultNow(),
  },
  (t) => [index("info_rules_order_idx").on(t.sortOrder)],
);

export const paymentMethods = pgTable(
  "payment_methods",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    network: text("network").notNull().default(""),
    address: text("address").notNull().default(""),
    description: text("description").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: tz("created_at").notNull().defaultNow(),
    updatedAt: tz("updated_at").notNull().defaultNow(),
  },
  (t) => [index("payment_methods_order_idx").on(t.sortOrder)],
);

/** Members report a payment; an administrator approves (credits are loaded) or rejects it. */
export const paymentRequests = pgTable(
  "payment_requests",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    methodId: integer("method_id").references(() => paymentMethods.id, { onDelete: "set null" }),
    methodName: text("method_name").notNull(),
    amount: integer("amount").notNull(),
    reference: text("reference").notNull(),
    note: text("note"),
    status: text("status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
    adminNote: text("admin_note"),
    processedBy: integer("processed_by").references(() => users.id),
    processedAt: tz("processed_at"),
    balanceAfter: integer("balance_after"),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("payment_requests_user_idx").on(t.userId),
    index("payment_requests_status_idx").on(t.status),
    index("payment_requests_created_idx").on(t.createdAt),
    check("payment_requests_amount_positive", sql`${t.amount} > 0`),
  ],
);

/** Members ask to withdraw credits to a bank account; an administrator approves (deducts balance) or rejects. */
export const withdrawalRequests = pgTable(
  "withdrawal_requests",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    amount: integer("amount").notNull(),
    bankName: text("bank_name").notNull().default(""),
    accountHolder: text("account_holder").notNull(),
    iban: text("iban").notNull(),
    note: text("note"),
    status: text("status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
    adminNote: text("admin_note"),
    processedBy: integer("processed_by").references(() => users.id),
    processedAt: tz("processed_at"),
    balanceAfter: integer("balance_after"),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("withdrawal_requests_user_idx").on(t.userId),
    index("withdrawal_requests_status_idx").on(t.status),
    index("withdrawal_requests_created_idx").on(t.createdAt),
    check("withdrawal_requests_amount_positive", sql`${t.amount} > 0`),
  ],
);

export const supportThreads = pgTable(
  "support_threads",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    subject: text("subject").notNull(),
    status: text("status").$type<"open" | "answered" | "closed">().notNull().default("open"),
    adminUnread: integer("admin_unread").notNull().default(0),
    userUnread: integer("user_unread").notNull().default(0),
    lastMessageAt: tz("last_message_at").notNull().defaultNow(),
    createdAt: tz("created_at").notNull().defaultNow(),
    updatedAt: tz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("support_threads_user_idx").on(t.userId),
    index("support_threads_status_idx").on(t.status),
    index("support_threads_last_idx").on(t.lastMessageAt),
  ],
);

export const supportMessages = pgTable(
  "support_messages",
  {
    id: serial("id").primaryKey(),
    threadId: integer("thread_id")
      .notNull()
      .references(() => supportThreads.id, { onDelete: "cascade" }),
    senderRole: text("sender_role").$type<"member" | "admin">().notNull(),
    senderId: integer("sender_id").references(() => users.id),
    body: text("body").notNull(),
    /** Internal notes are visible only in the admin support workspace. */
    isInternal: boolean("is_internal").notNull().default(false),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [index("support_messages_thread_idx").on(t.threadId, t.id)],
);

export const chatGroups = pgTable(
  "chat_groups",
  {
    id: serial("id").primaryKey(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [index("chat_groups_owner_idx").on(t.ownerId)],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    audience: text("audience").$type<"all" | "direct" | "group">().notNull().default("all"),
    groupId: integer("group_id").references(() => chatGroups.id, { onDelete: "cascade" }),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("chat_messages_created_idx").on(t.id),
    index("chat_messages_group_idx").on(t.groupId),
  ],
);

export const chatMessageRecipients = pgTable(
  "chat_message_recipients",
  {
    messageId: integer("message_id")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.userId] }),
    index("chat_message_recipients_user_idx").on(t.userId),
  ],
);

export const chatGroupMembers = pgTable(
  "chat_group_members",
  {
    groupId: integer("group_id")
      .notNull()
      .references(() => chatGroups.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId] }),
    index("chat_group_members_user_idx").on(t.userId),
  ],
);

export const chatFavorites = pgTable(
  "chat_favorites",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    favoriteUserId: integer("favorite_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.favoriteUserId] })],
);

export const chatPresence = pgTable("chat_presence", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  lastSeenAt: tz("last_seen_at").notNull().defaultNow(),
});

/** Append-only audit trail. Protected against UPDATE/DELETE by database triggers. */
export const systemLogs = pgTable(
  "system_logs",
  {
    id: serial("id").primaryKey(),
    createdAt: tz("created_at").notNull().defaultNow(),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    username: text("username"),
    actorRole: text("actor_role").$type<"admin" | "member" | "system" | "guest">().notNull().default("system"),
    category: text("category").notNull(),
    action: text("action").notNull(),
    description: text("description").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
  },
  (t) => [
    index("system_logs_created_idx").on(t.createdAt),
    index("system_logs_category_idx").on(t.category),
  ],
);
