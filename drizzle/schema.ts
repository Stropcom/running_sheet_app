import {
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  boolean,
  bigint,
  double,
  uniqueIndex,
  date,
  index,
  longtext,
  mediumtext,
} from "drizzle-orm/mysql-core";

// ─── Users ───────────────────────────────────────────────────────────────────

// The Command (region) a roster / tasking-board row belongs to — see
// shared/commands.ts. Everything that existed before Commands lands in
// WESTERN, so a single-Command deployment behaves exactly as before.
const rosterCommandColumn = () =>
  mysqlEnum("command", [
    "WESTERN",
    "NORTHERN",
    "EASTERN",
    "SOUTHERN",
    "CENTRAL",
  ])
    .default("WESTERN")
    .notNull();

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  // Local auth fields
  username: varchar("username", { length: 64 }).notNull().unique(),
  passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
  // Profile fields
  name: varchar("name", { length: 255 }).notNull(),
  cin: varchar("cin", { length: 64 }).notNull().unique(),
  unit: varchar("unit", { length: 255 }),
  /** Legacy fixed team (TEAM1/TEAM2/PTT). Superseded by `teamId` (teams are
   * per-Command records now); kept only so a deploy can be rolled back. Never
   * read or written by the app. */
  legacyTeam: mysqlEnum("team", ["TEAM1", "TEAM2", "PTT"]),
  /** The team (see `teams`) this person belongs to, within their Command. */
  teamId: int("teamId"),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 32 }),
  // "investigator" is a fourth, map-only tier — see INVESTIGATOR_ALLOWED_PATHS
  // in server/_core/trpc.ts (default-deny: every procedure not explicitly
  // allowlisted there is rejected for this role, both queries and
  // mutations) and investigatorOperationIds below for which operations
  // they can see.
  role: mysqlEnum("role", ["observer", "member", "admin", "investigator"])
    .default("observer")
    .notNull(),
  // Legacy OAuth field — kept nullable so existing rows are not broken
  openId: varchar("openId", { length: 64 }),
  loginMethod: varchar("loginMethod", { length: 64 }).default("local"),
  // Forces a password change on next login (e.g. admin-issued temporary
  // password). Enforced server-side in _core/trpc.ts, not just client UI.
  mustChangePassword: boolean("mustChangePassword").default(false).notNull(),
  // Goes up by one when this person logs out, changes or is given a new
  // password, or is archived. A sign-in carries the number it was issued with,
  // so every older sign-in (a copied cookie, another device) stops working.
  sessionVersion: int("sessionVersion").default(0).notNull(),
  // Home Command (region) — see shared/commands.ts. Existing users land in
  // WESTERN when the column is added.
  command: mysqlEnum("command", [
    "WESTERN",
    "NORTHERN",
    "EASTERN",
    "SOUTHERN",
    "CENTRAL",
  ])
    .default("WESTERN")
    .notNull(),
  // All-region admin: sees every Command, and can open restricted operations
  // from Region Search. Set by an admin on the user's profile.
  allRegions: boolean("allRegions").default(false).notNull(),
  // Passkey login (see shared/passkeyRules.ts). All three are inert while the
  // owner's "Require a passkey for all users" switch (passkey_settings) is off.
  /** Password-only sign-ins used since the requirement was switched on. */
  passkeyPasswordSignIns: int("passkeyPasswordSignIns").default(0).notNull(),
  /** Locked until an admin issues a one-time code to register a device. */
  passkeyLocked: boolean("passkeyLocked").default(false).notNull(),
  /** Set by the owner: never forced to use a passkey (shared, map-only, old phones). */
  passkeyExempt: boolean("passkeyExempt").default(false).notNull(),
  // Selectable accent colour palette — see shared/const.ts COLOR_PALETTES.
  // Null falls back to the default palette client-side.
  colorPalette: varchar("colorPalette", { length: 32 }),
  // Header and left side panel in Light mode: "dark" (the original look) or
  // "light" (takes the palette's light colours) — see CHROME_STYLES. Null
  // reads as "dark".
  chromeStyle: varchar("chromeStyle", { length: 16 }),
  // Opt-out for CTO Roster shift-change notifications specifically (not a
  // global notification kill switch) — added while the roster is still
  // being actively tested/edited, so people aren't spammed by every change.
  rosterShiftNotificationsEnabled: boolean("rosterShiftNotificationsEnabled")
    .default(true)
    .notNull(),
  // Live team map: this officer has manually flagged themselves as out of
  // the vehicle and on foot (see Intelligence Mapping's pin-customise
  // popup). Swaps the pin's heading arrow for a walking glyph. Broadcast to
  // every viewer's map, not just the officer's own — teammates need to see
  // it too, not just the officer themselves — so it lives here rather than
  // client-only. Always resets to false automatically once speed exceeds
  // 15 km/h (see the auto-revert logic in IntelligenceMapping.tsx), not
  // just on manual toggle-off.
  onFoot: boolean("onFoot").default(false).notNull(),
  /** This officer has switched their own track off: other screens do not draw
   * it (a Search draws everyone's, automatically, except these). They still see
   * the search. Self-only, like onFoot. */
  trackHidden: boolean("trackHidden").default(false).notNull(),
  // Pin-customise popup, on-foot glyph only (see IntelligenceMapping.tsx's
  // createUserPinElement) — gender/skin-tone modifiers applied via Unicode
  // ZWJ sequences on top of the base 🧍/🚶/🏃 glyph. "neutral"/"default"
  // reproduce today's plain glyph exactly, so existing users are unaffected.
  // pinGender/pinSkinTone: retired — the on-foot glyph is always the plain
  // neutral 🧍/🚶/🏃 now, see IntelligenceMapping.tsx. Columns kept
  // (nullable-safe defaults, no migration needed) rather than dropped, since
  // dropping them is a separate, higher-risk schema change nothing else
  // requires; simply no longer read or offered client-side.
  pinGender: mysqlEnum("pinGender", ["neutral", "male", "female"])
    .default("neutral")
    .notNull(),
  pinSkinTone: mysqlEnum("pinSkinTone", ["default", "brown"])
    .default("default")
    .notNull(),
  // Pin-customise popup, Wheels mode only. "arrow" is today's SVG
  // Navigation2-style triangle (the default, unchanged). dart/cursor/
  // finger/up_arrow_emoji/rocket/airplane/pizza are alternate heading
  // shapes that rotate exactly the same way — some need a fixed rotation
  // offset added before the heading angle since they aren't drawn
  // pointing "up" by default (see HEADING_SHAPE_ROTATION_OFFSET_DEG in
  // IntelligenceMapping.tsx). car/racing_car/motorcycle/truck/police_car
  // are reserved for a future side-view-vehicle-emoji mode (mirrored
  // east/west rather than rotated, since a side-on drawing "tips over" at
  // any heading that isn't due east/west) — not built yet, kept in the
  // enum so existing rows referencing them (if any) don't need a migration
  // when that lands.
  pinVehicleIcon: mysqlEnum("pinVehicleIcon", [
    "arrow",
    "dart",
    "cursor",
    "finger",
    "up_arrow_emoji",
    "rocket",
    "airplane",
    "pizza",
    "car",
    "racing_car",
    "motorcycle",
    "truck",
    "police_car",
  ])
    .default("arrow")
    .notNull(),
  // Pin-customise popup — overrides the pill's default per-team colour
  // (see TEAM_COLOURS in IntelligenceMapping.tsx) with an officer's own
  // pick from a fixed 10-swatch palette (PIN_COLOUR_SWATCHES, same file).
  // Null = no override, falls back to the team colour as before this
  // existed. Stores the swatch's hex string directly rather than a name/
  // key, so rendering never needs to look anything up — just use the value
  // or fall back.
  pinColor: varchar("pinColor", { length: 16 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
  // Archiving — for an officer who has left, without losing their history.
  // Deliberately NOT a 4th `role` value: `role` stays exactly what it was
  // (restored automatically on un-archive, no separate "what were they
  // before" column needed) and every existing role-based check elsewhere
  // in the app keeps working unchanged. Archived-ness is layered on top:
  // login and session auth both reject an archived user (see auth.login
  // and authenticateRequest in _core/sdk.ts), and the CIN pickers used to
  // add someone to a team/operation/running sheet (users.listForCin, the
  // CTO Roster's own user list) filter them out — but nothing already on
  // record (rows, certifications, statements, witness lists, audit log)
  // references a live user row, so none of that is affected. The admin
  // UI presents this as the user's "Access Level: None" even though the
  // underlying role column is untouched — see AdminUserProfilePage.tsx.
  archivedAt: bigint("archivedAt", { mode: "number" }),
  archivedByCIN: varchar("archivedByCIN", { length: 64 }),
  // Investigator accounts only — JSON array of operation ids they're allowed
  // to see (e.g. "[4,7]"). Null/empty for every other role, and meaningless
  // for them since only role === "investigator" is ever checked against it.
  // A plain JSON column rather than a join table: this is always a short,
  // low-cardinality list per account, matching how extraAddresses/
  // extraVehicles/wildFields already store small one-to-many data
  // elsewhere in this schema rather than normalising every case into its
  // own table.
  investigatorOperationIds: text("investigatorOperationIds"),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// ─── Operations ─────────────────────────────────────────────────────────────

export const operations = mysqlTable("operations", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  promisNumber: varchar("promisNumber", { length: 128 }),
  imsNumber: varchar("imsNumber", { length: 128 }),
  investigationUnit: varchar("investigationUnit", { length: 255 }),
  // The Command (region) that owns this operation — see shared/commands.ts.
  // Existing operations land in WESTERN when the column is added.
  command: mysqlEnum("command", [
    "WESTERN",
    "NORTHERN",
    "EASTERN",
    "SOUTHERN",
    "CENTRAL",
  ])
    .default("WESTERN")
    .notNull(),
  // Restricted: other Commands still see this operation's matches (with all
  // the details) in Region Search, but can't open it in Intelligence.
  restricted: boolean("restricted").default(false).notNull(),
  // The one clock every time on this operation's running sheets is written
  // in (an IANA name — see shared/operationTimeZone.ts). Existing operations
  // were all run on Perth time, so they stay on it.
  timeZone: varchar("timeZone", { length: 40 })
    .default("Australia/Perth")
    .notNull(),
  createdBy: int("createdBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  status: mysqlEnum("status", ["active", "before_court", "archive"])
    .default("active")
    .notNull(),
  deletedAt: bigint("deletedAt", { mode: "number" }),
  deletedByCIN: varchar("deletedByCIN", { length: 64 }),
});

export type Operation = typeof operations.$inferSelect;
export type InsertOperation = typeof operations.$inferInsert;

// ─── Operation shares (access across Commands) ──────────────────────────────
// An admin of the owning Command gives a named person in another Command
// access to one operation (`operationId`) or to every operation the Command
// owns, present and future (`fromCommand`, with `operationId` null). Exactly
// one of the two is set. `level` is what the person may do there: view =
// read, log = also add rows and certify, manage = also edit the operation.
// Revoking deletes the row (the audit log keeps who shared and who revoked);
// everything already logged stays. See shared/operationAccess.ts.
/** A team within one Command (Western's "Team 1", Eastern's own, …). Managed
 * from User Management; people point at it with users.teamId. */
export const teams = mysqlTable(
  "teams",
  {
    id: int("id").autoincrement().primaryKey(),
    command: mysqlEnum("command", [
      "WESTERN",
      "NORTHERN",
      "EASTERN",
      "SOUTHERN",
      "CENTRAL",
    ]).notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    /** Pin colour on the live map, as #rrggbb. Null = a default grey. */
    colour: varchar("colour", { length: 9 }),
    /** JSON string[] — Assumed Identity phones shown in the Crash Helper. */
    aiPhones: text("aiPhones"),
    sortOrder: int("sortOrder").notNull().default(0),
    /** When the team shows in Map Settings → Teams: "always" (the default,
     * and what every temporary team uses until it is deleted) or "online" —
     * only while someone in it is logged in. */
    mapVisibility: mysqlEnum("mapVisibility", ["always", "online"])
      .notNull()
      .default("always"),
    /** True = members' location sharing is switched on automatically when
     * they log in and cannot be switched off (e.g. Investigators). */
    forceShare: boolean("forceShare").notNull().default(false),
    /** False = the team's "Add team" button is left off the New Running Sheet
     * dialog (e.g. PTT, Capability, Admin, Investigators). */
    offerOnNewSheet: boolean("offerOnNewSheet").notNull().default(true),
    createdAt: bigint("createdAt", { mode: "number" }).notNull(),
  },
  t => ({
    byCommandName: uniqueIndex("teams_command_name_idx").on(t.command, t.name),
  })
);

export type Team = typeof teams.$inferSelect;
export type InsertTeam = typeof teams.$inferInsert;

export const operationShares = mysqlTable(
  "operation_shares",
  {
    id: int("id").autoincrement().primaryKey(),
    operationId: int("operationId"),
    fromCommand: mysqlEnum("fromCommand", [
      "WESTERN",
      "NORTHERN",
      "EASTERN",
      "SOUTHERN",
      "CENTRAL",
    ]),
    userId: int("userId").notNull(),
    level: mysqlEnum("level", [
      "investigator",
      "view",
      "log",
      "manage",
    ]).notNull(),
    sharedByCIN: varchar("sharedByCIN", { length: 64 }).notNull(),
    createdAt: bigint("createdAt", { mode: "number" }).notNull(),
  },
  t => ({
    byUser: index("operation_shares_user_idx").on(t.userId),
    byOperation: index("operation_shares_operation_idx").on(t.operationId),
  })
);

/**
 * A person from another Command who has been given access (operation_shares)
 * can be put in one of the HOSTING Command's teams. Kept apart from
 * users.teamId, which stays their own Command's team, so they keep both: the
 * hosting Command sees them in its team, their home Command still sees them
 * in theirs. One row per person per hosting Command.
 */
export const visitorTeamAssignments = mysqlTable(
  "visitor_team_assignments",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    /** The Command whose team this is (the one hosting the visitor). */
    command: mysqlEnum("command", [
      "WESTERN",
      "NORTHERN",
      "EASTERN",
      "SOUTHERN",
      "CENTRAL",
    ]).notNull(),
    teamId: int("teamId").notNull(),
    assignedByCIN: varchar("assignedByCIN", { length: 64 }).notNull(),
    createdAt: bigint("createdAt", { mode: "number" }).notNull(),
  },
  t => ({
    byUserCommand: uniqueIndex("visitor_team_user_command_idx").on(
      t.userId,
      t.command
    ),
    byTeam: index("visitor_team_team_idx").on(t.teamId),
  })
);

export type VisitorTeamAssignment = typeof visitorTeamAssignments.$inferSelect;

export type OperationShare = typeof operationShares.$inferSelect;
export type InsertOperationShare = typeof operationShares.$inferInsert;

// ─── Running Sheets ───────────────────────────────────────────────────────────

export const runningSheets = mysqlTable(
  "running_sheets",
  {
    id: int("id").autoincrement().primaryKey(),
    operationId: int("operationId").notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    // The calendar date this sheet represents (YYYY-MM-DD) — distinct from
    // createdAt, which is just when the DB row was inserted. Drives the
    // auto-generated title's date segment; editable after creation.
    sheetDate: varchar("sheetDate", { length: 16 }),
    targetName: varchar("targetName", { length: 255 }),
    // JSON array of { cin: string, hasImages: boolean } — daily CIN roster
    sheetCins: text("sheetCins"),
    targetId: int("targetId"),
    createdBy: int("createdBy").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
    // Close/Reopen
    closedAt: bigint("closedAt", { mode: "number" }),
    closedByCIN: varchar("closedByCIN", { length: 64 }),
    // Soft-delete
    deletedAt: bigint("deletedAt", { mode: "number" }),
    deletedByCIN: varchar("deletedByCIN", { length: 64 }),
    // JSON object { [continuityCardKey]: rowId } — continuity cards (parked
    // vehicle, people on foot, ...) that officers have stopped tracking on this
    // sheet, with the newest relevant row id at the time. Display-only: it
    // never touches row text, and a card returns if a newer row is logged.
    continuityDismissed: text("continuityDismissed"),
  },
  t => [
    index("running_sheets_operation_idx").on(t.operationId, t.deletedAt),
    index("running_sheets_target_idx").on(t.targetId),
    index("running_sheets_date_idx").on(t.sheetDate),
  ]
);

export type RunningSheet = typeof runningSheets.$inferSelect;
export type InsertRunningSheet = typeof runningSheets.$inferInsert;

// ─── Sheet Rows ───────────────────────────────────────────────────────────────

export const sheetRows = mysqlTable(
  "sheet_rows",
  {
    id: int("id").autoincrement().primaryKey(),
    sheetId: int("sheetId").notNull(),
    rowNumber: int("rowNumber").notNull(),
    time: varchar("time", { length: 64 }),
    timeMinutes: int("timeMinutes"),
    dayOffset: int("dayOffset").default(0).notNull(), // legacy — kept for migration compat
    rowDate: varchar("rowDate", { length: 16 }), // YYYY-MM-DD — explicit calendar date for this row (null = use inference)
    observation: text("observation"),
    isLocked: boolean("isLocked").default(false).notNull(),
    // When the row was first fully certified (ms epoch). Set once and never
    // cleared — even if the row is later uncertified — so every change made
    // after that first certification is recorded in `row_history`.
    sealedAt: bigint("sealedAt", { mode: "number" }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [index("sheet_rows_sheet_row_idx").on(t.sheetId, t.rowNumber)]
);

export type SheetRow = typeof sheetRows.$inferSelect;
export type InsertSheetRow = typeof sheetRows.$inferInsert;

// ─── Row Members ──────────────────────────────────────────────────────────────
// memberName stores the CIN of the member being observed in this row

export const rowMembers = mysqlTable(
  "row_members",
  {
    id: int("id").autoincrement().primaryKey(),
    rowId: int("rowId").notNull(),
    memberName: varchar("memberName", { length: 255 }).notNull(), // stores CIN
    sortOrder: int("sortOrder").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  t => [
    index("row_members_row_idx").on(t.rowId),
    index("row_members_member_idx").on(t.memberName),
  ]
);

export type RowMember = typeof rowMembers.$inferSelect;
export type InsertRowMember = typeof rowMembers.$inferInsert;

// ─── Certifications ───────────────────────────────────────────────────────────

export const certifications = mysqlTable(
  "certifications",
  {
    id: int("id").autoincrement().primaryKey(),
    rowId: int("rowId").notNull(),
    memberId: int("memberId").notNull(),
    certifiedByUserId: int("certifiedByUserId").notNull(),
    certifiedByName: varchar("certifiedByName", { length: 255 }).notNull(),
    certifiedByCIN: varchar("certifiedByCIN", { length: 64 }).notNull(),
    certifiedAt: bigint("certifiedAt", { mode: "number" }).notNull(),
    isActive: boolean("isActive").default(true).notNull(),
  },
  t => [index("certifications_row_member_idx").on(t.rowId, t.memberId)]
);

export type Certification = typeof certifications.$inferSelect;
export type InsertCertification = typeof certifications.$inferInsert;

// ─── Row Attachments ────────────────────────────────────────────────────────
// Photos attached to a specific running sheet row/observation. The file
// itself lives in object storage (server/storage.ts); key/url just point
// at it.

export const rowAttachments = mysqlTable(
  "row_attachments",
  {
    id: int("id").autoincrement().primaryKey(),
    // Nullable — a manually-uploaded photo (see isManualUpload) may not belong
    // to any running sheet row. Row-captured photos (the original path) always
    // set this.
    rowId: int("rowId"),
    // Always set, either derived from rowId's sheet at upload time (row-captured
    // photos) or chosen directly by the officer (manual uploads) — every photo
    // has a home Operation regardless of whether it has a row.
    operationId: int("operationId").notNull(),
    // True only for photos added via the standalone Images-folder upload flow,
    // never for photos attached to a running sheet row. Drives the "Uploaded:
    // [date]" banner (see client/src/lib/attachmentBanner.ts), which always
    // shows for these even if optionally linked to a row afterward.
    isManualUpload: boolean("isManualUpload").default(false).notNull(),
    key: varchar("key", { length: 512 }).notNull(),
    url: varchar("url", { length: 512 }).notNull(),
    mimeType: varchar("mimeType", { length: 64 }).notNull(),
    caption: text("caption"),
    uploadedBy: int("uploadedBy").notNull(),
    uploadedByCIN: varchar("uploadedByCIN", { length: 64 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    // Soft-delete — goes to the Recycle Bin for 7 days before purge
    deletedAt: bigint("deletedAt", { mode: "number" }),
    deletedByCIN: varchar("deletedByCIN", { length: 64 }),
    // Number of faces RetinaFace detected in this photo at upload time — null
    // until that background pass completes (or if it never ran, e.g. photos
    // uploaded before this column existed). Drives the Governance "Imagery"
    // check: a photo with faceCount > 0 needs a person-category link
    // (target/associate/unidentified_person), not just any link — see
    // requiresPersonLink in Governance.tsx. Never treat null as "0 faces";
    // it means "unknown", and the governance check falls back to its old
    // any-link behaviour rather than blocking on an absent value.
    faceCount: int("faceCount"),
    // SHA-256 of the stored file, taken at upload — the "fingerprint" the Sheet
    // history prints so a swapped image can be spotted. Null on photos
    // uploaded before it existed (worked out the first time a sealed row's
    // history needs it).
    sha256: varchar("sha256", { length: 64 }),
  },
  t => [
    index("row_attachments_row_idx").on(t.rowId),
    index("row_attachments_operation_idx").on(t.operationId, t.deletedAt),
  ]
);

export type RowAttachment = typeof rowAttachments.$inferSelect;
export type InsertRowAttachment = typeof rowAttachments.$inferInsert;

// ─── Attachment Entity Links ─────────────────────────────────────────────────
// Links a photo to an Intelligence entity. Targets are a real table (link by
// targetId). Vehicles/Associates/Locations are mined live from observation
// text with no stable row of their own (see getAllIntelligenceEntities in
// db.ts) — those link by a normalized (lowercase, trimmed) copy of their
// display label, the same key getAllIntelligenceEntities itself uses to
// de-duplicate entities. entityLabel keeps the label text as shown at link
// time for display without needing to re-run extraction.

export const attachmentEntityLinks = mysqlTable(
  "attachment_entity_links",
  {
    id: int("id").autoincrement().primaryKey(),
    attachmentId: int("attachmentId").notNull(),
    category: mysqlEnum("category", [
      "target",
      "vehicle",
      "associate",
      "location",
      "unidentified_person",
      "member",
      // A photo of an item (a short free-text description) — never an
      // Intelligence entity; see shared/attachmentLinking.ts.
      "item",
    ]).notNull(),
    targetId: int("targetId"), // set when category = "target"
    entityKey: varchar("entityKey", { length: 512 }), // normalized label, set when category != "target"
    entityLabel: varchar("entityLabel", { length: 512 }).notNull(), // display label at link time
    // True when the photo was added through the Target Registry (Add Target /
    // an associate's card). Those photos win the profile picture and the
    // photoboard over every other upload — see shared/profilePhoto.ts.
    fromRegistry: boolean("fromRegistry").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => ({
    // Guards the non-target linkAttachmentToEntity path (entityKey is only
    // set there) against a request landing twice — e.g. a fast double-tap on
    // the face-select Confirm button before it disables — creating two
    // Unidentified Person pool entries for what's really one confirmed face.
    entityKeyDedupIdx: uniqueIndex("attachment_entity_links_dedup_idx").on(
      table.attachmentId,
      table.category,
      table.entityKey
    ),
    categoryTargetIdx: index("attachment_entity_links_category_target_idx").on(
      table.category,
      table.targetId
    ),
    categoryKeyIdx: index("attachment_entity_links_category_key_idx").on(
      table.category,
      table.entityKey
    ),
  })
);

export type AttachmentEntityLink = typeof attachmentEntityLinks.$inferSelect;
export type InsertAttachmentEntityLink =
  typeof attachmentEntityLinks.$inferInsert;

// ─── Person Detections (face recognition) ──────────────────────────────────
// One row per face an officer confirmed in a photo via the face-select
// picker when linking that photo to an entity — not one row per face RetinaFace
// merely detected. bbox/landmarks are pixel coordinates in the original photo;
// embedding is a JSON-encoded 256-d MobileFace vector, computed once at
// confirm time entirely on-device (see server/faceRecognition) and reused for
// similarity search against every other confirmed face — never recomputed
// from a live model call at match time. entityLinkId ties this detection back
// to the specific attachment_entity_links row the officer created for that
// face (target/associate/unidentified_person), so re-identifying a face later
// is just updating that link's category/label, not this table.
export const personDetections = mysqlTable(
  "person_detections",
  {
    id: int("id").autoincrement().primaryKey(),
    attachmentId: int("attachmentId").notNull(),
    entityLinkId: int("entityLinkId").notNull().unique(),
    bboxX0: double("bboxX0").notNull(),
    bboxY0: double("bboxY0").notNull(),
    bboxX1: double("bboxX1").notNull(),
    bboxY1: double("bboxY1").notNull(),
    landmarks: text("landmarks").notNull(), // JSON: [[x,y], ...] x5 (eyes, nose, mouth corners)
    embedding: text("embedding").notNull(), // JSON: number[256]
    detectionConfidence: double("detectionConfidence").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  t => [index("person_detections_attachment_idx").on(t.attachmentId)]
);

export type PersonDetection = typeof personDetections.$inferSelect;
export type InsertPersonDetection = typeof personDetections.$inferInsert;

// ─── Face Match Dismissals ──────────────────────────────────────────────────
// Records an officer's "no, not a match" answer to a possible-match
// suggestion so the same pair isn't re-suggested on every subsequent face
// confirm. Stored unordered (always insert with the smaller id first) so a
// single lookup covers both directions.
export const faceMatchDismissals = mysqlTable("face_match_dismissals", {
  id: int("id").autoincrement().primaryKey(),
  entityLinkIdA: int("entityLinkIdA").notNull(),
  entityLinkIdB: int("entityLinkIdB").notNull(),
  dismissedByCIN: varchar("dismissedByCIN", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type FaceMatchDismissal = typeof faceMatchDismissals.$inferSelect;
export type InsertFaceMatchDismissal = typeof faceMatchDismissals.$inferInsert;

// ─── Entity Aliases (confirmed duplicate merges) ───────────────────────────
// Records a confirmed "these are the same real-world entity" decision, from
// either the auto-detected possible-duplicate prompt (officer answers "Yes")
// or the manual Merge Entities tool. getAllIntelligenceEntities() consults
// this table to fold the loser's occurrences into the winner entity, the same
// way it already folds TGT aliases into their canonical target. Scoped to
// non-target entities only (person/vehicle/address/business) — targets have
// their own registry-based identity and are not part of this system.
export const entityAliases = mysqlTable(
  "entity_aliases",
  {
    id: int("id").autoincrement().primaryKey(),
    type: mysqlEnum("type", [
      "person",
      "vehicle",
      "address",
      "business",
    ]).notNull(),
    loserKey: varchar("loserKey", { length: 512 }).notNull(), // normalized key merged away
    loserLabel: varchar("loserLabel", { length: 512 }).notNull(), // kept as "also known as" on the winner
    winnerKey: varchar("winnerKey", { length: 512 }).notNull(), // normalized key that survives
    winnerLabel: varchar("winnerLabel", { length: 512 }).notNull(),
    mergedByCIN: varchar("mergedByCIN", { length: 64 }),
    mergedAt: bigint("mergedAt", { mode: "number" }).notNull(),
  },
  table => ({
    // A given loser key can only ever be merged into one winner at a time.
    loserKeyIdx: uniqueIndex("entity_aliases_loser_idx").on(
      table.type,
      table.loserKey
    ),
  })
);

export type EntityAlias = typeof entityAliases.$inferSelect;
export type InsertEntityAlias = typeof entityAliases.$inferInsert;

// ─── Entity Dedup Decisions (confirmed non-duplicates) ─────────────────────
// Records a confirmed "these are NOT the same entity" decision so the
// possible-duplicate prompt never asks about this exact pair again.
export const entityDedupDecisions = mysqlTable(
  "entity_dedup_decisions",
  {
    id: int("id").autoincrement().primaryKey(),
    type: mysqlEnum("type", [
      "person",
      "vehicle",
      "address",
      "business",
    ]).notNull(),
    keyA: varchar("keyA", { length: 255 }).notNull(), // alphabetically-lesser of the pair
    keyB: varchar("keyB", { length: 255 }).notNull(),
    decidedByCIN: varchar("decidedByCIN", { length: 64 }),
    decidedAt: bigint("decidedAt", { mode: "number" }).notNull(),
  },
  table => ({
    pairIdx: uniqueIndex("entity_dedup_decisions_pair_idx").on(
      table.type,
      table.keyA,
      table.keyB
    ),
  })
);

export type EntityDedupDecision = typeof entityDedupDecisions.$inferSelect;
export type InsertEntityDedupDecision =
  typeof entityDedupDecisions.$inferInsert;

// ─── Person Name Match Decisions (Target/Associate spelling corrections) ──
// Unlike entityAliases (which links two ordinary text-mined entities without
// touching the observation text itself), this records a decision about a
// person's name against the formal Target/Associate Registry, and — when
// confirmed — the observation text of the row being saved is corrected to
// the registered spelling before it's stored (see registerPersonNameMatch /
// updateRow's use of it in routers.ts). "spelling" is the as-typed bracket
// short-form the officer wrote (e.g. "LOCKET"); "correctSpelling" is the
// registered alias it was corrected to (e.g. "LOCKETT"). Only set for
// "confirmed" rows — a "rejected" row just stops the prompt asking about
// this exact (spelling, target/associate) pair again. Exactly one of
// targetId/associateId is set per row.
export const personNameMatchDecisions = mysqlTable(
  "person_name_match_decisions",
  {
    id: int("id").autoincrement().primaryKey(),
    targetId: int("targetId"),
    associateId: int("associateId"),
    spelling: varchar("spelling", { length: 120 }).notNull(),
    decision: mysqlEnum("decision", ["confirmed", "rejected"]).notNull(),
    correctSpelling: varchar("correctSpelling", { length: 120 }),
    decidedByCIN: varchar("decidedByCIN", { length: 64 }),
    decidedAt: bigint("decidedAt", { mode: "number" }).notNull(),
  },
  table => ({
    // One decision per (spelling, target) / (spelling, associate) pair —
    // a fresh decision overwrites the previous one rather than duplicating.
    targetPairIdx: uniqueIndex("person_name_match_target_idx").on(
      table.spelling,
      table.targetId
    ),
    associatePairIdx: uniqueIndex("person_name_match_associate_idx").on(
      table.spelling,
      table.associateId
    ),
  })
);

export type PersonNameMatchDecision =
  typeof personNameMatchDecisions.$inferSelect;
export type InsertPersonNameMatchDecision =
  typeof personNameMatchDecisions.$inferInsert;

// ─── Intelligence Geocode Cache ─────────────────────────────────────────────
// Caches lat/lng for addresses extracted from observation text, keyed by the
// same normalized label used to group/dedup intel entities elsewhere
// (normalizeEntityLabel). Populated lazily by the Heat Map — geocoded once,
// reused after, instead of re-geocoding the same address on every view.
export const intelligenceGeocodeCache = mysqlTable(
  "intelligence_geocode_cache",
  {
    id: int("id").autoincrement().primaryKey(),
    addressKey: varchar("addressKey", { length: 512 }).notNull(),
    lat: double("lat").notNull(),
    lng: double("lng").notNull(),
    resolvedAt: timestamp("resolvedAt").defaultNow().notNull(),
  },
  table => ({
    addressKeyIdx: uniqueIndex("intelligence_geocode_cache_key_idx").on(
      table.addressKey
    ),
  })
);
export type IntelligenceGeocodeCache =
  typeof intelligenceGeocodeCache.$inferSelect;
export type InsertIntelligenceGeocodeCache =
  typeof intelligenceGeocodeCache.$inferInsert;

// ─── Targets ────────────────────────────────────────────────────────────────
// One row per target in the global registry. Targets are independent of
// operations — they are linked via the operation_target_links join table.
// operationId is kept nullable for backward-compat with legacy rows.

// What a Target record identifies — see targets.targetType's own comment.
// A single source of truth for both the DB enum and the TS union type, so
// they can never drift apart.
export const TARGET_TYPES = ["person", "vehicle", "location"] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export const targets = mysqlTable("targets", {
  id: int("id").autoincrement().primaryKey(),
  operationId: int("operationId"), // nullable — legacy field, use join table instead
  // Points at an associates.id representing the SAME real person, when an
  // officer has confirmed a possible-duplicate match is one — see the
  // "Person Identity Links" section below. Distinct from a normal
  // target/associate relationship: an associate belongs to exactly one
  // target via associates.targetId, but this is two independent registry
  // records (this Target, and someone else's Associate) that happen to be
  // the same person. Both records keep existing and keep their own role;
  // only their shared identity fields (name/address/vehicle — see
  // LINKED_SYNC_FIELDS in server/db.ts) are kept in sync.
  linkedAssociateId: int("linkedAssociateId"),
  // What this Target record identifies. Defaults to "person" (the only
  // option before this column existed, so every pre-existing row backfills
  // to it correctly). "vehicle"/"location" let a vehicle or an address
  // stand in as the subject itself, with no named person required — see
  // composeVehicleTargetName/composeLocationTargetName in addressFormat.ts
  // for how name/tgt get composed for those, and recomputeRunningSheetTitle
  // for how the running sheet title bracket is chosen per type.
  targetType: mysqlEnum("targetType", TARGET_TYPES).default("person").notNull(),
  name: varchar("name", { length: 255 }).notNull(), // e.g. "Target 1" or a codename
  tgt: text("tgt"), // Target (person) details
  hbf: text("hbf"), // Home Address Full
  hb: text("hb"), // Home Base (short)
  v1f: text("v1f"), // Vehicle 1 Full description
  v1: text("v1"), // Vehicle 1 (short)
  v2f: text("v2f"), // Vehicle 2 Full description (legacy — migrated into extraVehicles)
  v2: text("v2"), // Vehicle 2 (short) (legacy — migrated into extraVehicles)
  // Dynamic extra vehicles beyond V1: JSON array of {full: string, short: string}
  extraVehicles: text("extraVehicles"),
  // Numbered wild fields: JSON array of {label: string, value: string} e.g. [{label:"#1",value:"..."},{label:"#2",value:"..."}] — deprecated, no longer editable, kept for legacy rows only.
  wildFields: text("wildFields"),
  dep: text("dep"), // Depart address/location
  arr: text("arr"), // Arrive address/location

  // ── Structured input (controlled fields the app composes name/tgt/hbf/hb/v1f/v1
  // from, instead of trusting free text) ──
  firstNames: varchar("firstNames", { length: 255 }),
  surname: varchar("surname", { length: 255 }), // stored uppercase
  bornDate: date("bornDate", { mode: "string" }), // YYYY-MM-DD

  // Person-target status (all nullable — blank until an officer picks one).
  // mdlStatus: Motor Drivers Licence — "active" | "none" | "suspended".
  // bailStatus: "yes" | "no". bailConditions ("yes" | "no") only applies when
  // bailStatus is "yes"; bailConditionsText is the free-form conditions.
  mdlStatus: varchar("mdlStatus", { length: 16 }),
  bailStatus: varchar("bailStatus", { length: 8 }),
  bailConditions: varchar("bailConditions", { length: 8 }),
  bailConditionsText: text("bailConditionsText"),
  // Special projects the target is involved in (TI / LBS / SEEK / CAD):
  // JSON array of { key, detail } — same shape as sheet_summaries.
  // specialProjects, so a new running sheet's summary can copy it straight
  // across. detail is the agency ("AFP" / "WAPOL"), free text like the summary.
  specialProjects: text("specialProjects"),

  // Freeform Background written in the Target Registry (plain text, line
  // breaks kept). One per target: it shows on the Target profile and on the
  // Operation profile of every operation the target is linked to. Distinct
  // from operation_target_links.background, the read-only narrative imported
  // verbatim from a document for one operation.
  registryBackground: text("registryBackground"),
  registryBackgroundUpdatedAt: bigint("registryBackgroundUpdatedAt", {
    mode: "number",
  }),
  registryBackgroundUpdatedByCIN: varchar("registryBackgroundUpdatedByCIN", {
    length: 64,
  }),

  // Primary/home address structured parts — compose into hbf/hb
  addrUnitNo: varchar("addrUnitNo", { length: 32 }),
  addrHouseNo: varchar("addrHouseNo", { length: 32 }),
  addrStreetName: varchar("addrStreetName", { length: 255 }),
  addrStreetType: varchar("addrStreetType", { length: 32 }),
  addrSuburb: varchar("addrSuburb", { length: 255 }), // stored uppercase
  addrState: varchar("addrState", { length: 3 }),
  // Business/place name at the primary address, e.g. "Woolworths Fremantle"
  // for a work address — becomes the hbf/hb bracket short code when set.
  addrBusinessName: varchar("addrBusinessName", { length: 255 }),

  // Primary/V1 vehicle structured parts — compose into v1f/v1
  vehRegistration: varchar("vehRegistration", { length: 32 }),
  vehState: varchar("vehState", { length: 3 }),
  vehColour: varchar("vehColour", { length: 64 }),
  vehMake: varchar("vehMake", { length: 64 }),
  vehModel: varchar("vehModel", { length: 64 }),
  vehType: varchar("vehType", { length: 32 }), // Utility | Sedan | SUV | Truck | Motorbike — filter/search attribute only, not part of the composed v1f text

  // Extra addresses beyond the primary home address: JSON array of
  // {label?, unitNo, houseNo, streetName, streetType, suburb, state, full, short}
  extraAddresses: text("extraAddresses"),

  createdBy: int("createdBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  // Soft-delete
  deletedAt: bigint("deletedAt", { mode: "number" }),
  deletedByCIN: varchar("deletedByCIN", { length: 64 }),
});

export type Target = typeof targets.$inferSelect;
export type InsertTarget = typeof targets.$inferInsert;

// ─── Associates ─────────────────────────────────────────────────────────────
// A person linked to a target as a known associate. Structured the same way
// as a target (own name/address/vehicle, same composition conventions) since
// officers go through the same controlled Name → Address → Vehicle process
// to add one — but an associate always belongs to exactly one target (no
// many-to-many relationship graph yet, see AssociationMap for the separate,
// purely-inferred co-occurrence graph mined from observation text).

export const associates = mysqlTable(
  "associates",
  {
    id: int("id").autoincrement().primaryKey(),
    targetId: int("targetId").notNull(),
    // Points at a targets.id representing the SAME real person — the mirror
    // of targets.linkedAssociateId above. Not to be confused with targetId:
    // targetId is "which Target Registry entry this associate is filed
    // under" (unchanged by linking); linkedTargetId is "which OTHER Target
    // record is this same person" (only set when confirmed via the
    // possible-duplicate prompt).
    linkedTargetId: int("linkedTargetId"),
    // "associate" (a known associate of the target) or "resident" (another
    // person who lives at the target's home address). Same table, same shape —
    // the Target Registry just shows them in separate, differently-coloured
    // sections. Existing rows backfill to "associate".
    relationship: varchar("relationship", { length: 16 })
      .default("associate")
      .notNull(),

    firstNames: varchar("firstNames", { length: 255 }),
    surname: varchar("surname", { length: 255 }),
    bornDate: date("bornDate", { mode: "string" }),
    name: varchar("name", { length: 255 }).notNull(), // composed "Full Name, Born (SURNAME)"
    tgt: text("tgt"), // composed short form — bracket content, e.g. "SURNAME"

    addrUnitNo: varchar("addrUnitNo", { length: 32 }),
    addrHouseNo: varchar("addrHouseNo", { length: 32 }),
    addrStreetName: varchar("addrStreetName", { length: 255 }),
    addrStreetType: varchar("addrStreetType", { length: 32 }),
    addrSuburb: varchar("addrSuburb", { length: 255 }),
    addrState: varchar("addrState", { length: 3 }),
    addrBusinessName: varchar("addrBusinessName", { length: 255 }),
    hbf: text("hbf"), // composed Home Address Full
    hb: text("hb"), // composed Home (short)

    vehRegistration: varchar("vehRegistration", { length: 32 }),
    vehState: varchar("vehState", { length: 3 }),
    vehColour: varchar("vehColour", { length: 64 }),
    vehMake: varchar("vehMake", { length: 64 }),
    vehModel: varchar("vehModel", { length: 64 }),
    vehType: varchar("vehType", { length: 32 }),
    v1f: text("v1f"), // composed Vehicle 1 Full
    v1: text("v1"), // composed Vehicle 1 (short)

    // Same shapes as targets.extraVehicles / targets.extraAddresses
    extraVehicles: text("extraVehicles"),
    extraAddresses: text("extraAddresses"),

    createdBy: int("createdBy").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
    deletedAt: bigint("deletedAt", { mode: "number" }),
    deletedByCIN: varchar("deletedByCIN", { length: 64 }),
  },
  t => [index("associates_target_idx").on(t.targetId, t.deletedAt)]
);

export type Associate = typeof associates.$inferSelect;
export type InsertAssociate = typeof associates.$inferInsert;

// ─── Target Field History ────────────────────────────────────────────────────
// When adding a new target whose name matches an existing one, the officer
// resolves each conflicting field (new value vs existing value) rather than
// silently overwriting or duplicating the target. Whichever value loses that
// choice is kept here (not deleted) so historic detail is never lost — the
// UI shows it back as a "Previous" note on the target profile.

export const targetFieldHistory = mysqlTable(
  "target_field_history",
  {
    id: int("id").autoincrement().primaryKey(),
    targetId: int("targetId").notNull(),
    fieldName: varchar("fieldName", { length: 32 }).notNull(), // e.g. "name" | "tgt" | "hbf" | "hb" | "v1f" | "v1" | "dep" | "arr"
    previousValue: text("previousValue").notNull(),
    supersededAt: bigint("supersededAt", { mode: "number" }).notNull(),
    supersededByCIN: varchar("supersededByCIN", { length: 64 }),
  },
  t => [index("target_field_history_target_idx").on(t.targetId)]
);

export type TargetFieldHistory = typeof targetFieldHistory.$inferSelect;
export type InsertTargetFieldHistory = typeof targetFieldHistory.$inferInsert;

// ─── Operation-Target Links ──────────────────────────────────────────────────
// Many-to-many join: a target can be linked to multiple operations, and an
// operation can have multiple targets. Deleting an operation removes its links
// but NOT the target itself.

export const operationTargetLinks = mysqlTable(
  "operation_target_links",
  {
    id: int("id").autoincrement().primaryKey(),
    operationId: int("operationId").notNull(),
    targetId: int("targetId").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    // The document's free-text narrative, verbatim, when this target was
    // created via document import for this operation — shown read-only on the
    // Target profile as "{Operation name} background". Null for a manually
    // added target, or an import with no narrative text.
    background: text("background"),
  },
  t => [
    index("operation_target_links_target_idx").on(t.targetId),
    index("operation_target_links_operation_idx").on(t.operationId),
  ]
);

export type OperationTargetLink = typeof operationTargetLinks.$inferSelect;
export type InsertOperationTargetLink =
  typeof operationTargetLinks.$inferInsert;

// ─── Target Document Imports ─────────────────────────────────────────────────
// One row per document uploaded via "Import from Document" that was actually
// saved (create or merge-into-existing) — the full parsed snapshot (name,
// addresses, vehicles, associates, background) exactly as the officer
// reviewed and confirmed it, never re-derived from the target's live fields
// (which may since have been edited). A target can be re-imported for the
// same operation, so this is append-only — each import is its own row,
// giving a natural version history (see snapshotJson for the full shape,
// matching client/src/components/ImportTargetDocumentDialog.tsx's
// DocumentImportPrefill). Read by both the Target profile (its background
// panel) and the Operation profile (its "Imported Documents" panel).

export const targetDocumentImports = mysqlTable("target_document_imports", {
  id: int("id").autoincrement().primaryKey(),
  targetId: int("targetId").notNull(),
  operationId: int("operationId").notNull(),
  uploadedByCIN: varchar("uploadedByCIN", { length: 64 }),
  uploadedAt: timestamp("uploadedAt").defaultNow().notNull(),
  sourceFileName: varchar("sourceFileName", { length: 255 }),
  // Storage URL for the original uploaded file's bytes (see storagePut in
  // server/storage.ts), so the in-app document viewer can render the real
  // PDF/DOCX rather than just the parsed snapshot. Null for imports made
  // before this column existed.
  sourceFileUrl: varchar("sourceFileUrl", { length: 500 }),
  // Storage URL for a PDF the viewer can render pixel-for-pixel via pdf.js
  // — for a PDF upload this is left null (sourceFileUrl already IS a PDF,
  // no reason to store the bytes twice); for a DOCX upload this is the
  // server-side LibreOffice conversion of it (see
  // server/documentImport/docxToPdf.ts), so the officer sees the DOCX's
  // real layout instead of mammoth.js's HTML approximation. Null when the
  // upload predates this column, or when conversion failed/LibreOffice
  // wasn't available at upload time — the viewer falls back to the older
  // mammoth-based renderer in that case.
  renderablePdfUrl: varchar("renderablePdfUrl", { length: 500 }),
  snapshotJson: text("snapshotJson").notNull(),
});

export type TargetDocumentImport = typeof targetDocumentImports.$inferSelect;
export type InsertTargetDocumentImport =
  typeof targetDocumentImports.$inferInsert;

// ─── Observation Shortcuts ──────────────────────────────────────────────────
// Global list of text shortcuts for the observation field.
// When a user types the trigger word followed by a space, it auto-expands.

export const shortcuts = mysqlTable("shortcuts", {
  id: int("id").autoincrement().primaryKey(),
  trigger: varchar("trigger", { length: 64 }).notNull().unique(), // e.g. "sc"
  expansion: text("expansion").notNull(), // e.g. "Surveillance commenced in the vicinity of"
  showInRs: boolean("showInRs").notNull().default(true), // whether this shortcut appears as a chip in RS and RS QE
  // "Own row": tapping the chip adds a new row (current time) that starts with
  // the target's SURNAME and then this expansion — for a whole observation
  // about the target (on the phone, texting) rather than a phrase to drop into
  // a sentence. See shared/shortcutRow.ts.
  startsRow: boolean("startsRow").notNull().default(false),
  // Position on the Shortcuts page, and so the order of the chips in the
  // running sheet and RS QE. 0 = never placed (numbered once at startup).
  sortOrder: int("sortOrder").notNull().default(0),
  createdBy: int("createdBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Shortcut = typeof shortcuts.$inferSelect;
export type InsertShortcut = typeof shortcuts.$inferInsert;

// ─── Target Shortcuts ────────────────────────────────────────────────────────
// Per-target shortcuts that are merged into the observation form when that
// target is assigned to the running sheet.

export const targetShortcuts = mysqlTable("target_shortcuts", {
  id: int("id").autoincrement().primaryKey(),
  targetId: int("targetId").notNull(),
  trigger: varchar("trigger", { length: 64 }).notNull(),
  expansion: text("expansion").notNull(),
  createdBy: int("createdBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type TargetShortcut = typeof targetShortcuts.$inferSelect;
export type InsertTargetShortcut = typeof targetShortcuts.$inferInsert;

// ─── Sub-Observations ────────────────────────────────────────────────────────
// Each row can have zero or more sub-observations beneath the main observation.
// A sub-observation has its own text and its own set of CINs (row_members-style),
// each of which can be certified independently.

export const subObservations = mysqlTable("sub_observations", {
  id: int("id").autoincrement().primaryKey(),
  rowId: int("rowId").notNull(),
  sortOrder: int("sortOrder").default(0).notNull(),
  observation: text("observation"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SubObservation = typeof subObservations.$inferSelect;
export type InsertSubObservation = typeof subObservations.$inferInsert;

// ─── Sub-Observation Members ──────────────────────────────────────────────────
// CINs attached to a sub-observation (mirrors row_members).

export const subObservationMembers = mysqlTable("sub_observation_members", {
  id: int("id").autoincrement().primaryKey(),
  subObsId: int("subObsId").notNull(),
  memberName: varchar("memberName", { length: 255 }).notNull(), // stores CIN
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type SubObservationMember = typeof subObservationMembers.$inferSelect;
export type InsertSubObservationMember =
  typeof subObservationMembers.$inferInsert;

// ─── Sub-Observation Certifications ───────────────────────────────────────────
// Each CIN on a sub-observation can be certified independently.

export const subObservationCertifications = mysqlTable(
  "sub_observation_certifications",
  {
    id: int("id").autoincrement().primaryKey(),
    subObsId: int("subObsId").notNull(),
    memberId: int("memberId").notNull(), // references sub_observation_members.id
    certifiedByUserId: int("certifiedByUserId").notNull(),
    certifiedByName: varchar("certifiedByName", { length: 255 }).notNull(),
    certifiedByCIN: varchar("certifiedByCIN", { length: 64 }).notNull(),
    certifiedAt: bigint("certifiedAt", { mode: "number" }).notNull(),
    isActive: boolean("isActive").default(true).notNull(),
  }
);

export type SubObservationCertification =
  typeof subObservationCertifications.$inferSelect;
export type InsertSubObservationCertification =
  typeof subObservationCertifications.$inferInsert;

// ─── Audit Logs ───────────────────────────────────────────────────────────────

export const auditLogs = mysqlTable(
  "audit_logs",
  {
    id: int("id").autoincrement().primaryKey(),
    sheetId: int("sheetId").notNull(),
    rowId: int("rowId"),
    memberId: int("memberId"),
    userId: int("userId").notNull(),
    userName: varchar("userName", { length: 255 }).notNull(),
    userCIN: varchar("userCIN", { length: 64 }),
    action: mysqlEnum("action", [
      "row_created",
      "row_updated",
      "row_deleted",
      "member_added",
      "member_removed",
      "certified",
      "uncertified",
      "sheet_created",
      "sheet_updated",
      "sheet_deleted",
      "sheet_closed",
      "sheet_reopened",
      "sheet_moved",
      "sheet_copied",
      "user_login",
      "user_logout",
      "user_created",
      "user_updated",
      "user_deleted",
      "user_archived",
      "user_restored",
      "operation_status_changed",
      "operation_updated",
      "operation_shared",
      "operation_share_revoked",
      "password_changed",
      "attachment_added",
      "attachment_deleted",
      "summary_completed",
      "summary_reopened",
      "smeac_briefing_posted",
      "smeac_briefing_deleted",
      "uco_guide_posted",
      "uco_guide_deleted",
      "target_background_updated",
      "command_feature_changed",
      "data_zeroed",
      "passkey_registered",
      "passkey_removed",
      "passkey_login",
      "passkey_code_issued",
      "passkey_code_used",
      "passkey_locked",
      "passkey_settings_changed",
      "document_ai_changed",
      "place_label_changed",
      "predictor_last_seen_changed",
      "entity_merged",
      "entity_unmerged",
      "entity_not_duplicate",
      "intel_pin_changed",
      "person_name_confirmed",
      "person_name_rejected",
      "face_group_relabelled",
      "recycle_bin_restored",
      "recycle_bin_deleted",
    ]).notNull(),
    details: text("details"),
    createdAt: bigint("createdAt", { mode: "number" }).notNull(),
  },
  t => [
    index("audit_logs_sheet_idx").on(t.sheetId),
    index("audit_logs_created_idx").on(t.createdAt),
  ]
);

// ─── Row history (court record) ─────────────────────────────────────────────
// What happened to a row AFTER it was first fully certified (sheet_rows.sealedAt):
// the certified version, every later edit (old and new), re-certification,
// photos added or withdrawn, and the row's deletion — in full. Written in the
// background by server/db/rowHistory.ts; officers do nothing extra. Entries are
// chained per sheet (each one carries the hash of the one before) so a quiet
// change to an old entry can be detected. Removed together with the sheet
// when the sheet is permanently deleted, as the audit log is.
export const rowHistory = mysqlTable(
  "row_history",
  {
    id: int("id").autoincrement().primaryKey(),
    sheetId: int("sheetId").notNull(),
    rowId: int("rowId").notNull(),
    // sealed | recertified | unlocked | signature_removed | amended |
    // photo_added | photo_withdrawn | deleted
    kind: varchar("kind", { length: 24 }).notNull(),
    actorUserId: int("actorUserId"),
    actorCIN: varchar("actorCIN", { length: 64 }),
    createdAt: bigint("createdAt", { mode: "number" }).notNull(),
    // The row as a JSON snapshot (shared/rowHistory.ts RowSnapshot).
    beforeJson: mediumtext("beforeJson"),
    afterJson: mediumtext("afterJson"),
    note: varchar("note", { length: 500 }),
    prevHash: varchar("prevHash", { length: 64 }),
    hash: varchar("hash", { length: 64 }).notNull(),
  },
  t => [index("row_history_sheet_idx").on(t.sheetId, t.id)]
);

export type RowHistoryEntry = typeof rowHistory.$inferSelect;

export type AuditLog = typeof auditLogs.$inferSelect;
export type InsertAuditLog = typeof auditLogs.$inferInsert;

// ─── Governance Records ──────────────────────────────────────────────────────────────────────────
// One row per running sheet. Tracks write-off checklist completion.

export const governanceRecords = mysqlTable("governance_records", {
  id: int("id").autoincrement().primaryKey(),
  sheetId: int("sheetId").notNull().unique(),
  // Due date (ms epoch) — defaults to sheet date + 7 days, editable
  dueDate: bigint("dueDate", { mode: "number" }),
  // ─ Team Leader section ─
  isurv: boolean("isurv").default(false).notNull(),
  isurvCIN: varchar("isurvCIN", { length: 50 }),
  isurvName: varchar("isurvName", { length: 100 }),
  sentToIO: boolean("sentToIO").default(false).notNull(),
  sentToIOCIN: varchar("sentToIOCIN", { length: 50 }),
  sentToIOName: varchar("sentToIOName", { length: 100 }),
  // ─ Operative / RS Author section ─
  linked: boolean("linked").default(false).notNull(),
  linkedCIN: varchar("linkedCIN", { length: 50 }),
  linkedName: varchar("linkedName", { length: 100 }),
  savedInOpFolder: boolean("savedInOpFolder").default(false).notNull(),
  savedInOpFolderCIN: varchar("savedInOpFolderCIN", { length: 50 }),
  savedInOpFolderName: varchar("savedInOpFolderName", { length: 100 }),
  savedInInvestigatorTransferDrive: boolean("savedInInvestigatorTransferDrive")
    .default(false)
    .notNull(),
  savedInInvestigatorTransferDriveCIN: varchar(
    "savedInInvestigatorTransferDriveCIN",
    { length: 50 }
  ),
  savedInInvestigatorTransferDriveName: varchar(
    "savedInInvestigatorTransferDriveName",
    { length: 100 }
  ),
  // ─ Imagery section ─
  imageryTaken: boolean("imageryTaken").default(false).notNull(),
  imageryTakenCIN: varchar("imageryTakenCIN", { length: 50 }),
  imageryTakenName: varchar("imageryTakenName", { length: 100 }),
  coverPage: boolean("coverPage").default(false).notNull(),
  coverPageCIN: varchar("coverPageCIN", { length: 50 }),
  coverPageName: varchar("coverPageName", { length: 100 }),
  sheetCell: varchar("sheetCell", { length: 255 }),
  // JSON array of imagery entries: [{name,cellTime,type,saved}]
  imageryEntries: text("imageryEntries"),
  // General notes
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type GovernanceRecord = typeof governanceRecords.$inferSelect;
export type InsertGovernanceRecord = typeof governanceRecords.$inferInsert;

// ─── Sheet Summary ──────────────────────────────────────────────────────────
// A supervisor's brief overview of a running sheet's deployment — one row
// per sheet, auto-created (and prepopulated from the sheet/operation/target)
// the first time the Summary tab is opened, then freely editable.
export const sheetSummaries = mysqlTable("sheet_summaries", {
  id: int("id").autoincrement().primaryKey(),
  sheetId: int("sheetId").notNull().unique(),
  // Derived from CTO Roster team membership by CIN: "Team 1" / "Team 2" / "Blended".
  teamLabel: varchar("teamLabel", { length: 100 }),
  teamCins: text("teamCins"),
  operationName: varchar("operationName", { length: 255 }),
  dayDate: varchar("dayDate", { length: 64 }),
  startTime: varchar("startTime", { length: 32 }),
  finishTime: varchar("finishTime", { length: 32 }),
  // Once true, that field stops auto-syncing from the RS's first/last timed
  // row on read — the supervisor's manual edit sticks, exactly like
  // sheetSummaryEntries.edited below.
  startTimeEdited: boolean("startTimeEdited").notNull().default(false),
  finishTimeEdited: boolean("finishTimeEdited").notNull().default(false),
  targetName: text("targetName"),
  // Sourced from the RS row containing "surveillance commenced", not target.hbf.
  location: text("location"),
  // Vehicles shown on the tab are always computed live (Target Registry + RS
  // text mentions); this only tracks which computed entries were dismissed.
  dismissedVehicleKeys: text("dismissedVehicleKeys"),
  ioSupport: text("ioSupport"),
  intelSupport: text("intelSupport"),
  // JSON array of { key: string; detail: string } for the checked projects.
  specialProjects: text("specialProjects"),
  ioContactTiming: varchar("ioContactTiming", { length: 64 }),
  ioContactMethod: varchar("ioContactMethod", { length: 32 }),
  // JSON array of strings, one per objective line.
  objectives: text("objectives"),
  // JSON array of strings, one per critical-decision entry.
  criticalDecisions: text("criticalDecisions"),
  issues: text("issues"),
  // JSON array of cue keys (see shared/sheetIntel.ts `cueKey`) the supervisor
  // unticked in the New Intelligence section — those lines stay on screen but
  // are left out of the PDF and the Weekly Report.
  intelHiddenKeys: text("intelHiddenKeys"),
  lastEditedByCIN: varchar("lastEditedByCIN", { length: 64 }),
  // Set when the Team Leader (or Admin) ticks "Summary Complete" — locks the
  // summary the same way a closed running sheet locks its rows. Cleared on
  // reopen (see reopenedAt/reopenedByCIN below for who last reopened it).
  completedAt: bigint("completedAt", { mode: "number" }),
  completedByCIN: varchar("completedByCIN", { length: 64 }),
  reopenedAt: bigint("reopenedAt", { mode: "number" }),
  reopenedByCIN: varchar("reopenedByCIN", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

// Lines an officer added by hand to the Supervisor Summary's "New Intelligence"
// section (the automatic ones are worked out from the rows, never stored). The
// officer who added a line (or an admin) can edit or remove it; once the
// summary is complete the whole section is locked.
export const sheetIntelLines = mysqlTable(
  "sheet_intel_lines",
  {
    id: int("id").autoincrement().primaryKey(),
    sheetId: int("sheetId").notNull(),
    // "items" | "devices" | "money" | "meetings" | "behaviour"
    category: varchar("category", { length: 16 }).notNull(),
    heading: varchar("heading", { length: 160 }).notNull(),
    // The officer's own wording for the line.
    text: text("text").notNull(),
    // "HH:mm" or null; timeMinutes sorts the line among the automatic ones.
    time: varchar("time", { length: 32 }),
    timeMinutes: int("timeMinutes"),
    addedByCIN: varchar("addedByCIN", { length: 64 }).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("sheet_intel_lines_sheet_idx").on(table.sheetId)]
);

export type SheetIntelLine = typeof sheetIntelLines.$inferSelect;

export type SheetSummary = typeof sheetSummaries.$inferSelect;
export type InsertSheetSummary = typeof sheetSummaries.$inferInsert;

// One line per running-sheet row, auto-generated the first time that row is
// seen and then append-only synced: reopening the tab only adds lines for RS
// rows not yet represented here — it never regenerates or overwrites a line
// the supervisor has already edited or deleted. rowId is null for lines the
// supervisor added manually (the "+Add" button) rather than synced from a
// row — MySQL's unique index allows any number of NULLs, so several manual
// lines can coexist without colliding.
export const sheetSummaryEntries = mysqlTable(
  "sheet_summary_entries",
  {
    id: int("id").autoincrement().primaryKey(),
    sheetId: int("sheetId").notNull(),
    rowId: int("rowId"),
    // Just the "what happened" body — address brackets stripped, no time or
    // location baked in (those are their own columns below so the PDF export
    // can render Time / Address / Observation as separate table columns
    // without duplicating the address inside the observation text).
    text: text("text").notNull(),
    // Row-linked lines get a time+location snapshot at generation, and are
    // kept in sync with their source row's current text/time/location on
    // every read for as long as "edited" stays false — so editing an RS row
    // (e.g. adding a vehicle mention) flows through to a Summary line the
    // supervisor hasn't touched yet. The moment the supervisor edits it,
    // "edited" flips true and it's frozen from then on, exactly as before —
    // never overwritten or regenerated again, even if the source row keeps
    // changing. Manually-added lines start with both null; "time" becomes
    // supervisor-entered (via the time picker) once set, which is what sorts
    // the line into place among the row-linked lines. "location" has no
    // manual-entry equivalent — it stays null for those.
    time: varchar("time", { length: 32 }),
    timeMinutes: int("timeMinutes"),
    location: text("location"),
    edited: boolean("edited").notNull().default(false),
    deleted: boolean("deleted").notNull().default(false),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("sheet_summary_entries_row_idx").on(table.rowId),
    index("sheet_summary_entries_sheet_idx").on(table.sheetId),
  ]
);

export type SheetSummaryEntry = typeof sheetSummaryEntries.$inferSelect;
export type InsertSheetSummaryEntry = typeof sheetSummaryEntries.$inferInsert;

// ─── WIPC Vault ───────────────────────────────────────────────────────────────
// All sensitive fields in these tables are AES-256-GCM encrypted at rest
// using the WIPC_VAULT_KEY environment secret. The raw values are NEVER stored
// in plaintext. Decryption only occurs server-side in authorised procedures.

/**
 * wipcOfficerProfiles — one saved profile per user (the requesting officer).
 * Stores the officer's details so they auto-fill on future WIPC requests.
 * All fields except userId are encrypted.
 */
export const wipcOfficerProfiles = mysqlTable("wipc_officer_profiles", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(), // FK → users.id
  // Encrypted fields (AES-256-GCM via wipcVault.ts)
  fullName: text("fullName").notNull(), // encrypted
  afpId: text("afpId").notNull(), // encrypted
  workLocation: text("workLocation"), // encrypted
  portfolio: text("portfolio"), // encrypted
  contactNumber: text("contactNumber"), // encrypted
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type WipcOfficerProfile = typeof wipcOfficerProfiles.$inferSelect;
export type InsertWipcOfficerProfile = typeof wipcOfficerProfiles.$inferInsert;

/**
 * wipcMembers — the registry of members requiring WIPC.
 * Each record represents one person. All identity fields are encrypted.
 * CIN is stored encrypted to prevent CIN-to-identity linkage from raw DB access.
 */
export const wipcMembers = mysqlTable("wipc_members", {
  id: int("id").autoincrement().primaryKey(),
  createdBy: int("createdBy").notNull(), // FK → users.id (admin who created)
  // Encrypted identity fields (AES-256-GCM via wipcVault.ts)
  fullName: text("fullName").notNull(), // encrypted
  dob: text("dob"), // encrypted (DD/MM/YYYY)
  afpId: text("afpId").notNull(), // encrypted
  cinNumber: text("cinNumber"), // encrypted — CIN-to-identity link
  aiInitials: text("aiInitials"), // encrypted
  aiKnownAs: text("aiKnownAs"), // encrypted
  // Role flags (not sensitive, stored plaintext as booleans)
  isUco: boolean("isUco").default(false).notNull(),
  isOco: boolean("isOco").default(false).notNull(),
  isCin: boolean("isCin").default(true).notNull(),
  // Audit
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type WipcMemberRecord = typeof wipcMembers.$inferSelect;
export type InsertWipcMemberRecord = typeof wipcMembers.$inferInsert;

/**
 * wipcAuditLog — immutable log of all access to WIPC vault data.
 * Records who accessed/modified what and when.
 */
export const wipcAuditLog = mysqlTable("wipc_audit_log", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  action: varchar("action", { length: 64 }).notNull(), // e.g. READ_MEMBERS, SAVE_MEMBER, DELETE_MEMBER, SAVE_OFFICER, READ_OFFICER, GENERATE_WIPC, GENERATE_STAT_DEC
  targetId: int("targetId"), // wipcMembers.id or wipcOfficerProfiles.id if applicable
  detail: varchar("detail", { length: 512 }), // non-sensitive context (e.g. operation name)
  ipAddress: varchar("ipAddress", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type WipcAuditEntry = typeof wipcAuditLog.$inferSelect;
export type InsertWipcAuditEntry = typeof wipcAuditLog.$inferInsert;

/**
 * wipcVaultKeyCheck — a single-row canary used to detect a WIPC_VAULT_KEY
 * mismatch at server startup (see verifyWipcVaultKeyOrThrow in db.ts). Holds
 * a non-reversible fingerprint of the key that encrypted the existing WIPC
 * vault data, plus a small known value encrypted with that same key. Never
 * stores the key itself.
 */
export const wipcVaultKeyCheck = mysqlTable("wipc_vault_key_check", {
  id: int("id").autoincrement().primaryKey(),
  keyFingerprint: varchar("keyFingerprint", { length: 64 }).notNull(),
  canaryValue: text("canaryValue").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type WipcVaultKeyCheck = typeof wipcVaultKeyCheck.$inferSelect;
export type InsertWipcVaultKeyCheck = typeof wipcVaultKeyCheck.$inferInsert;

// ─── Custom Map Markers ─────────────────────────────────────────────────────
// User-placed markers on the intelligence map. Each marker has a position,
// an icon (type + colour), optional label/address, and optional links to
// an operation, target, persons, and vehicles.

export const customMapMarkers = mysqlTable("custom_map_markers", {
  id: int("id").autoincrement().primaryKey(),
  createdBy: int("createdBy").notNull(), // FK → users.id
  operationId: int("operationId"), // FK → operations.id (nullable)
  targetId: int("targetId"), // FK → targets.id (nullable)
  lat: double("lat").notNull(),
  lng: double("lng").notNull(),
  label: varchar("label", { length: 255 }), // user-typed name/business
  // When true, the marker renders on the map as just its label pill (same
  // look as a map shape's note label) instead of an icon — a plain text
  // callout rather than a house/vehicle/POI marker. markerIcon/rotation are
  // still stored (so switching back to an icon marker keeps the last pick)
  // but are ignored for rendering while this is set.
  labelOnly: boolean("labelOnly").default(false).notNull(),
  address: varchar("address", { length: 512 }), // reverse-geocoded or typed
  markerIcon: varchar("markerIcon", { length: 64 }).notNull(), // e.g. "house_filled"
  markerColour: varchar("markerColour", { length: 32 }).notNull(), // "red"|"yellow"|"blue"|"purple"
  note: text("note"), // observation note
  assocPersons: text("assocPersons"), // JSON array of person label strings
  assocVehicles: text("assocVehicles"), // JSON array of vehicle label strings
  rotation: int("rotation").default(0).notNull(), // degrees 0-359
  linkedIntelLabel: varchar("linkedIntelLabel", { length: 512 }), // manually merged intel pin label (null = no merge)
  deletedAt: bigint("deletedAt", { mode: "number" }), // soft-delete timestamp
  deletedByCIN: varchar("deletedByCIN", { length: 32 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CustomMapMarker = typeof customMapMarkers.$inferSelect;
export type InsertCustomMapMarker = typeof customMapMarkers.$inferInsert;

// ─── Map Shapes ─────────────────────────────────────────────────────────────
// User-drawn transparent annotation shapes on the intelligence map — search
// areas, no-go zones, lines of sight/movement. Purely visual: unlike
// customMapMarkers, no target/person/vehicle linkage. Which geometry columns
// are populated depends on shapeType — a row only ever uses the subset for
// its own type (circle/sector: center + radius[, angles]; rectangle: the two
// corner points; line: the ordered `points` path) rather than every row
// carrying every shape's fields meaningfully.
export const mapShapes = mysqlTable("map_shapes", {
  id: int("id").autoincrement().primaryKey(),
  createdBy: int("createdBy").notNull(), // FK → users.id
  operationId: int("operationId"), // FK → operations.id (nullable = unscoped)
  shapeType: mysqlEnum("shapeType", [
    "circle",
    "rectangle",
    "sector",
    "line",
  ]).notNull(),
  colour: varchar("colour", { length: 32 }).notNull(), // same palette as MarkerColour
  opacity: int("opacity").default(30).notNull(), // fill opacity, 0-100 (%)
  label: varchar("label", { length: 255 }),
  // Circle / Sector
  centerLat: double("centerLat"),
  centerLng: double("centerLng"),
  radiusMeters: double("radiusMeters"),
  // Sector only — degrees, 0 = North, clockwise (same convention as
  // customMapMarkers.rotation)
  startAngle: double("startAngle"),
  endAngle: double("endAngle"),
  // Sector only, optional — null/0 draws a full pizza-slice wedge to the
  // center as before; a value between 0 and radiusMeters instead cuts the
  // tip off, drawing a closed annular "arc band" (outer arc + inner arc,
  // no center vertex) between the two radii.
  innerRadiusMeters: double("innerRadiusMeters"),
  // Rectangle — two opposite corners (a google.maps.LatLngBounds) of the
  // UNROTATED box, plus a separate rotation applied around its center at
  // render time (see rectanglePolygonPath in IntelligenceMapping.tsx) —
  // keeps the existing drag-corner resize editing simple (always an
  // axis-aligned box underneath) while the visible shape spins
  // independently via the rotation slider.
  neLat: double("neLat"),
  neLng: double("neLng"),
  swLat: double("swLat"),
  swLng: double("swLng"),
  // Rectangle only — degrees, 0 = unrotated (edges north/south/east/west),
  // clockwise, same convention as sector's startAngle/endAngle.
  rotation: double("rotation").default(0).notNull(),
  // Line — JSON array of {lat, lng} points, in path order
  points: text("points"),
  // Line only — dashed vs solid stroke, and an arrowhead at the last point
  // to indicate a direction of travel. Rendered via Polyline `icons` (a
  // repeating dash symbol / a single end-of-path arrow symbol) since the
  // Maps JS API has no native dashed-stroke option — see the two
  // renderLineIcons() call sites in IntelligenceMapping.tsx.
  lineDashed: boolean("lineDashed").default(false).notNull(),
  lineArrowEnd: boolean("lineArrowEnd").default(false).notNull(),
  deletedAt: bigint("deletedAt", { mode: "number" }), // soft-delete timestamp
  deletedByCIN: varchar("deletedByCIN", { length: 32 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type MapShape = typeof mapShapes.$inferSelect;
export type InsertMapShape = typeof mapShapes.$inferInsert;

// ─── Intel Pin Overrides ────────────────────────────────────────────────────
// A manual correction to an auto-generated Intelligence map pin — an entity
// mined from observation text, not a customMapMarkers row. Keyed by the same
// `label` string used everywhere else an intel entity is identified (see
// getAllIntelligenceEntities). Previously a moved position only lived in an
// in-memory ref (didn't survive a page refresh, let alone another device)
// and an appearance change (icon/colour/rotation) only lived in
// localStorage (per-device, never shared) — this table is what both should
// have been persisting to from the start, so a correction actually stays
// and is visible to every officer on every device.
export const intelPinOverrides = mysqlTable("intel_pin_overrides", {
  id: int("id").autoincrement().primaryKey(),
  label: varchar("label", { length: 512 }).notNull().unique(),
  lat: double("lat"), // manually-moved position (null = use the geocoded address)
  lng: double("lng"),
  address: varchar("address", { length: 512 }), // reverse-geocoded address at the moved position
  markerIcon: varchar("markerIcon", { length: 64 }),
  markerColour: varchar("markerColour", { length: 32 }),
  rotation: int("rotation").default(0).notNull(),
  // A free-text caption + note, same shape as customMapMarkers.label/note —
  // added per officer request for parity with the Place Map Marker dialog.
  // `customLabel` (not `label`) to keep it distinct from the column above,
  // which is the entity's own keyed identifier (an address/name string),
  // not something an officer types.
  customLabel: varchar("customLabel", { length: 255 }),
  note: text("note"),
  updatedByCIN: varchar("updatedByCIN", { length: 32 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

// ─── Places Report labels ─────────────────────────────────────────────────────
// An officer's own label on a place in the Places Report ("this is the
// target's Work"), per target. Everyone with access to the target sees it. The
// key is the place's own entity label (the same text the Intelligence folder
// shows for it). A place with no row here is labelled by its registry label or
// its name — see shared/placesReport.ts classifyPlace.
export const targetPlaceLabels = mysqlTable(
  "target_place_labels",
  {
    id: int("id").autoincrement().primaryKey(),
    targetId: int("targetId").notNull(),
    placeKey: varchar("placeKey", { length: 400 }).notNull(),
    kind: varchar("kind", { length: 16 }).notNull(),
    updatedByCIN: varchar("updatedByCIN", { length: 32 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [
    uniqueIndex("target_place_labels_target_place_idx").on(
      t.targetId,
      t.placeKey
    ),
  ]
);
export type TargetPlaceLabel = typeof targetPlaceLabels.$inferSelect;

// ─── Target Predictor: last seen ─────────────────────────────────────────────
// Where the team says the target was last seen, set by hand in the Map page's
// Target Predictor ("Search") and shared with everyone who has the sheet
// open. One row per running sheet; it only counts on the day it was set (the
// predictor ignores an older one). It is never written to the running sheet.
// kind: "place" (placeKey), "point" (lat/lng on the map) or "none" (not seen
// yet). seenMinutes is minutes after midnight, Perth time.
export const predictorLastSeen = mysqlTable(
  "predictor_last_seen",
  {
    id: int("id").autoincrement().primaryKey(),
    sheetId: int("sheetId").notNull(),
    targetId: int("targetId").notNull(),
    dateISO: varchar("dateISO", { length: 10 }).notNull(),
    kind: varchar("kind", { length: 8 }).notNull(),
    placeKey: varchar("placeKey", { length: 400 }),
    lat: double("lat"),
    lng: double("lng"),
    seenMinutes: int("seenMinutes"),
    area: varchar("area", { length: 8 }),
    // Search: the minute the team paused the "how far" ring at (Perth minutes
    // after midnight), or null while it is growing.
    pausedAtMinutes: int("pausedAtMinutes"),
    // The same two moments to the second, as epoch milliseconds, so the rings
    // can grow every 15 seconds from the exact time he was seen. The minute
    // columns above are still written (and read when these are null).
    seenAtMs: bigint("seenAtMs", { mode: "number" }),
    pausedAtMs: bigint("pausedAtMs", { mode: "number" }),
    updatedByCIN: varchar("updatedByCIN", { length: 32 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [uniqueIndex("predictor_last_seen_sheet_idx").on(t.sheetId)]
);
export type PredictorLastSeen = typeof predictorLastSeen.$inferSelect;

export type IntelPinOverride = typeof intelPinOverrides.$inferSelect;
export type InsertIntelPinOverride = typeof intelPinOverrides.$inferInsert;

// ─── User Locations ───────────────────────────────────────────────────────────
// Stores the last known GPS location for each user who has enabled location
// sharing. operationIds is a JSON array of operation IDs the user has selected
// — used for operation-scoped visibility filtering.

export const userLocations = mysqlTable(
  "user_locations",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(), // FK → users.id
    deviceId: varchar("deviceId", { length: 128 }).notNull(), // unique per browser/device
    lat: double("lat").notNull(),
    lng: double("lng").notNull(),
    speed: double("speed"), // m/s from GPS, null when unknown
    heading: double("heading"), // degrees 0-360, null when unknown
    accuracy: double("accuracy"), // metres
    operationIds: text("operationIds").notNull().default("[]"), // JSON array of op IDs
    sharingEnabled: boolean("sharingEnabled").default(false).notNull(),
    updatedAt: bigint("updatedAt", { mode: "number" }).notNull(),
  },
  table => ({
    userDeviceIdx: uniqueIndex("idx_user_device").on(
      table.userId,
      table.deviceId
    ),
  })
);

export type UserLocation = typeof userLocations.$inferSelect;
export type InsertUserLocation = typeof userLocations.$inferInsert;

// ─── User Location History ─────────────────────────────────────────────────────
// Append-only trail of recorded GPS points, throttled at insert time (see
// recordUserLocationHistory in db.ts) so continuous GPS pings don't flood this
// table. Powers the "live trace" line drawn on the Intelligence map and, more
// generally, "where was officer X at time Y" lookups — this is a legal/
// evidentiary system, so history rows are never purged like userLocations'
// stale-device cleanup.

export const userLocationHistory = mysqlTable(
  "user_location_history",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(), // FK → users.id
    deviceId: varchar("deviceId", { length: 128 }).notNull(),
    lat: double("lat").notNull(),
    lng: double("lng").notNull(),
    speed: double("speed"),
    heading: double("heading"),
    accuracy: double("accuracy"),
    operationIds: text("operationIds").notNull().default("[]"),
    recordedAt: bigint("recordedAt", { mode: "number" }).notNull(),
  },
  table => ({
    userRecordedIdx: index("idx_location_history_user_recorded").on(
      table.userId,
      table.recordedAt
    ),
    deviceRecordedIdx: index("idx_location_history_device_recorded").on(
      table.deviceId,
      table.recordedAt
    ),
  })
);

export type UserLocationHistoryPoint = typeof userLocationHistory.$inferSelect;
export type InsertUserLocationHistoryPoint =
  typeof userLocationHistory.$inferInsert;

// ─── Style Guide & Writing Rules ─────────────────────────────────────────────
// Stores the uploaded pro forma style guide (raw text only — no names/locations
// are retained) and the extracted writing rules used by the local checker engine.

export const styleGuides = mysqlTable("style_guides", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  uploadedBy: int("uploadedBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type StyleGuide = typeof styleGuides.$inferSelect;
export type InsertStyleGuide = typeof styleGuides.$inferInsert;

export const styleRules = mysqlTable("style_rules", {
  id: int("id").autoincrement().primaryKey(),
  guideId: int("guideId").notNull(),
  ruleType: mysqlEnum("ruleType", [
    "abbreviation", // banned abbreviation → full word
    "phrase_required", // observation type must contain a required phrase
    "sentence_start", // observation must start with a specific pattern
    "article_missing", // missing article (the/a/an) before a noun
    "passive_voice", // passive voice pattern to flag
    "tense", // wrong tense pattern
    "punctuation", // missing punctuation (e.g. full stop at end)
    "capitalisation", // suburb/place name must be ALL CAPS
    "custom", // free-form custom rule
  ]).notNull(),
  // What to detect (regex pattern or plain text trigger)
  pattern: varchar("pattern", { length: 512 }).notNull(),
  // Human-readable description of the rule
  description: varchar("description", { length: 512 }).notNull(),
  // Suggested replacement or correction hint
  suggestion: varchar("suggestion", { length: 512 }),
  isActive: boolean("isActive").default(true).notNull(),
  sortOrder: int("sortOrder").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type StyleRule = typeof styleRules.$inferSelect;
export type InsertStyleRule = typeof styleRules.$inferInsert;

// ─── RS Map Waypoints ────────────────────────────────────────────────────────
// Persists per-waypoint overrides for the RS Mapping feature.
// One row per (sheetId, rowId) pair — stores any manual position adjustments
// and free-text comments added by the user in the RS Mapping popup.

export const rsMappingWaypoints = mysqlTable("rs_mapping_waypoints", {
  id: int("id").autoincrement().primaryKey(),
  sheetId: int("sheetId").notNull(), // FK → running_sheets.id
  rowId: int("rowId").notNull(), // FK → sheet_rows.id
  // Optional manual position override (set when user drags the waypoint)
  lat: double("lat"),
  lng: double("lng"),
  // Free-text comment added via the popup
  comment: text("comment"),
  // Marker appearance (set via the Edit dialog in the popup)
  markerIcon: varchar("markerIcon", { length: 40 }),
  markerColour: varchar("markerColour", { length: 20 }),
  markerRotation: int("markerRotation"),
  createdBy: int("createdBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type RsMappingWaypoint = typeof rsMappingWaypoints.$inferSelect;
export type InsertRsMappingWaypoint = typeof rsMappingWaypoints.$inferInsert;

// ─── User Sidebar Order ───────────────────────────────────────────────────────

export const userSidebarOrder = mysqlTable("user_sidebar_order", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().unique(),
  /** JSON array of nav item keys in user-defined order, e.g. ["operations","todo","governance",...] */
  orderedKeys: text("orderedKeys").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type UserSidebarOrder = typeof userSidebarOrder.$inferSelect;

// ─── Operation Manager ────────────────────────────────────────────────────────

export const opManagerPriorityRows = mysqlTable("op_manager_priority_rows", {
  id: int("id").autoincrement().primaryKey(),
  command: rosterCommandColumn(),
  weekStart: varchar("weekStart", { length: 10 }).notNull(), // ISO date string YYYY-MM-DD (Monday)
  category: varchar("category", { length: 64 }).notNull(), // e.g. "A-TACC", "WC"
  priority: int("priority").notNull(), // 1, 2, 3 ...
  operationId: int("operationId"), // FK to operations (nullable — may be free-text)
  operationName: varchar("operationName", { length: 255 }), // free-text fallback
  team: varchar("team", { length: 64 }),
  requestType: varchar("requestType", { length: 128 }),
  sortOrder: int("sortOrder").default(0).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type OpManagerPriorityRow = typeof opManagerPriorityRows.$inferSelect;

export const opManagerTaskingCells = mysqlTable("op_manager_tasking_cells", {
  id: int("id").autoincrement().primaryKey(),
  command: rosterCommandColumn(),
  weekStart: varchar("weekStart", { length: 10 }).notNull(),
  dayIndex: int("dayIndex").notNull(), // 0=Mon … 6=Sun
  teamRow: varchar("teamRow", { length: 64 }).notNull(), // "surv1" | "surv2" | "ptt" | "cap"
  shiftTime: varchar("shiftTime", { length: 32 }), // "RDO" | "0600-1400" | custom
  primaryTask: varchar("primaryTask", { length: 255 }),
  secondaryTask: varchar("secondaryTask", { length: 255 }),
  // Surveillance Team 1 and 2 working as one blended team that day: set on BOTH
  // the "surv1" and "surv2" cells of the day, which hold the same shift and tasks
  // (see shared/taskingBlend.ts).
  blended: boolean("blended").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type OpManagerTaskingCell = typeof opManagerTaskingCells.$inferSelect;

export const opManagerSupervisorContacts = mysqlTable(
  "op_manager_supervisor_contacts",
  {
    id: int("id").autoincrement().primaryKey(),
    command: rosterCommandColumn(),
    weekStart: varchar("weekStart", { length: 10 }).notNull(),
    role: varchar("role", { length: 128 }).notNull(), // e.g. "CTO", "Team 1 TL", "On Call Supervisor"
    userId: int("userId"), // FK to users (nullable)
    customName: varchar("customName", { length: 255 }),
    phone: varchar("phone", { length: 32 }),
    sortOrder: int("sortOrder").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  }
);
export type OpManagerSupervisorContact =
  typeof opManagerSupervisorContacts.$inferSelect;

// ─── Op Manager Posted Weeks ─────────────────────────────────────────────────
export const opManagerPostedWeeks = mysqlTable(
  "op_manager_posted_weeks",
  {
    id: int("id").autoincrement().primaryKey(),
    command: rosterCommandColumn(),
    weekStart: varchar("weekStart", { length: 10 }).notNull(), // ISO date YYYY-MM-DD (Monday)
    postedAt: timestamp("postedAt").defaultNow().notNull(),
    postedBy: int("postedBy").notNull(), // FK → users.id
  },
  t => [
    uniqueIndex("op_manager_posted_weeks_cmd_week_idx").on(
      t.command,
      t.weekStart
    ),
  ]
);
export type OpManagerPostedWeek = typeof opManagerPostedWeeks.$inferSelect;

// ─── Op Manager Recycle Bin ──────────────────────────────────────────────────
// A deleted CTO Weekly Tasking is kept here for the Recycle Bin's 7 days: one
// row per deleted week holding a JSON snapshot of its contacts, priority board,
// calendar and posted marker (the live rows are removed). Reinstating puts them
// back; after 7 days the row is purged like every other Recycle Bin item.
export const opManagerDeletedWeeks = mysqlTable(
  "op_manager_deleted_weeks",
  {
    id: int("id").autoincrement().primaryKey(),
    command: rosterCommandColumn(),
    weekStart: varchar("weekStart", { length: 10 }).notNull(), // YYYY-MM-DD (Monday)
    snapshot: longtext("snapshot").notNull(), // JSON, see shared/opManagerWeekSnapshot.ts
    deletedAt: bigint("deletedAt", { mode: "number" }).notNull(),
    deletedByCIN: varchar("deletedByCIN", { length: 32 }),
  },
  t => [
    index("op_manager_deleted_weeks_cmd_deleted_idx").on(
      t.command,
      t.deletedAt
    ),
  ]
);
export type OpManagerDeletedWeek = typeof opManagerDeletedWeeks.$inferSelect;

// ─── Push Subscriptions ───────────────────────────────────────────────────────
// In-app notification inbox. Deliberately not browser push (removed after
// proving unreliable — depends on OS permissions/per-device subscriptions,
// broken outright on iOS Safari unless installed as a home-screen PWA). Any
// module can write a row here for a recipient; the bell in DashboardLayout
// polls unread count and lists them, since every user already has to log
// into RunLog to do their job.
export const notifications = mysqlTable(
  "notifications",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(), // FK → users.id (recipient)
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body").notNull(),
    url: varchar("url", { length: 255 }), // optional deep link
    sourceModule: varchar("sourceModule", { length: 64 }), // e.g. "opManager"
    // Opaque JSON state for notifications that coalesce repeated events into
    // one row instead of spamming a new one each time (e.g. CTO Roster shift
    // changes bump {count, startDate, endDate} here rather than creating a
    // fresh notification per edit) — see upsertRosterShiftNotification.
    meta: text("meta"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    readAt: timestamp("readAt"),
  },
  t => [
    index("notifications_userId_idx").on(t.userId),
    index("notifications_userId_readAt_idx").on(t.userId, t.readAt),
  ]
);
export type Notification = typeof notifications.$inferSelect;
export type InsertNotification = typeof notifications.$inferInsert;

// ═══════════════════════════════════════════════════════════════════════════
// CTO Roster — ported from the standalone roster_app (same Manus platform
// template as RunLog itself). Every table is prefixed cto_roster_ to read as
// one feature group and avoid collisions with RunLog's own tables (e.g. its
// own auditLogs). The source app's own `users` table (a bare Manus-OAuth
// scaffold, no password) was dropped entirely — every roster member is
// already a real RunLog user, they just never logged into roster_app itself
// — so ctoRosterMembers links to RunLog's real users by CIN (RunLog's
// human-facing identity convention — see CLAUDE.md) instead of duplicating a
// name. Everything else ports close to as-is; these are plain per-roster
// domain tables with no platform-specific plumbing.
// ═══════════════════════════════════════════════════════════════════════════

// ─── CTO Roster: Teams & Members ─────────────────────────────────────────────
export const ctoRosterTeams = mysqlTable(
  "cto_roster_teams",
  {
    id: int("id").autoincrement().primaryKey(),
    // Each Command has its own roster; team names only need to be unique
    // within a Command.
    command: rosterCommandColumn(),
    name: varchar("name", { length: 64 }).notNull(),
    sortOrder: int("sortOrder").default(0).notNull(),
  },
  t => [uniqueIndex("cto_roster_teams_cmd_name_idx").on(t.command, t.name)]
);
export type CtoRosterTeam = typeof ctoRosterTeams.$inferSelect;
export type InsertCtoRosterTeam = typeof ctoRosterTeams.$inferInsert;

export const ctoRosterMembers = mysqlTable(
  "cto_roster_members",
  {
    id: int("id").autoincrement().primaryKey(),
    // The Command whose roster this member is on (always the same as their
    // team's Command — set when added, checked when moved).
    command: rosterCommandColumn(),
    // FK to users.cin, not users.id — matches how the rest of RunLog stamps
    // CIN (not a raw user id) on operational records, so roster history still
    // reads correctly even if a user's own name/profile changes later.
    cin: varchar("cin", { length: 64 }).notNull(),
    teamId: int("teamId").notNull(),
    sortOrder: int("sortOrder").default(0).notNull(),
    // When true, this member is excluded from ON DUTY / ON CALL headcount
    // totals (roster grid tally rows and the Outlook coverage view) — they
    // still appear on the grid with their own shifts, just don't count
    // toward team numbers. For members who are rostered for tracking
    // purposes but shouldn't inflate deployable headcount.
    excludedFromCounts: boolean("excludedFromCounts").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [
    index("cto_roster_members_teamId_idx").on(t.teamId),
    // A person is on at most one team per Command's roster. A visitor can be
    // on their own Command's roster and on each host Command's.
    uniqueIndex("cto_roster_members_cmd_cin_idx").on(t.command, t.cin),
  ]
);
export type CtoRosterMember = typeof ctoRosterMembers.$inferSelect;
export type InsertCtoRosterMember = typeof ctoRosterMembers.$inferInsert;

// ─── CTO Roster: Secondments (temporary acting-team assignments) ────────────
// A time-bounded move to a second team (e.g. acting OIC for two weeks)
// layered on top of a member's substantive team — it does NOT touch
// ctoRosterMembers.teamId. While startDate <= today <= endDate (or the
// secondment is upcoming, i.e. endDate >= today), the member's name pill
// shows in BOTH teams: their shifts within [startDate, endDate] belong to
// destinationTeamId for display/counting purposes, everything outside that
// window stays with their substantive team. One secondment at a time per
// member — creating a new one while an active/upcoming one exists is
// rejected by the server rather than allowing overlaps. Auto-reverts
// purely by date (endDate < today), no scheduled job involved — see
// getRelevantCtoRosterSecondments in ctoRoster.ts.
export const ctoRosterSecondments = mysqlTable(
  "cto_roster_secondments",
  {
    id: int("id").autoincrement().primaryKey(),
    memberId: int("memberId").notNull(),
    destinationTeamId: int("destinationTeamId").notNull(),
    startDate: date("startDate", { mode: "string" }).notNull(),
    endDate: date("endDate", { mode: "string" }).notNull(),
    createdByCIN: varchar("createdByCIN", { length: 64 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [
    index("cto_roster_secondments_memberId_idx").on(t.memberId),
    index("cto_roster_secondments_endDate_idx").on(t.endDate),
  ]
);
export type CtoRosterSecondment = typeof ctoRosterSecondments.$inferSelect;
export type InsertCtoRosterSecondment =
  typeof ctoRosterSecondments.$inferInsert;

// ─── CTO Roster: Shifts ───────────────────────────────────────────────────────
// Valid shift codes: d, a, r, o, l, c, tt, dep, doc, adoc, ad, aoc
export const CTO_ROSTER_SHIFT_CODES = [
  "d",
  "a",
  "r",
  "o",
  "l",
  "c",
  "tt",
  "dep",
  "doc",
  "adoc",
  "ad",
  "aoc",
] as const;
export type CtoRosterShiftCode = (typeof CTO_ROSTER_SHIFT_CODES)[number];

export const ctoRosterShifts = mysqlTable(
  "cto_roster_shifts",
  {
    id: int("id").autoincrement().primaryKey(),
    memberId: int("memberId").notNull(),
    shiftDate: date("shiftDate", { mode: "string" }).notNull(),
    shiftCode: varchar("shiftCode", { length: 8 }).notNull(),
    /** Optional custom start time override, e.g. "07:00" */
    shiftTime: varchar("shiftTime", { length: 8 }),
    /** Optional shift length override in hours (currently only offered for "dep" — Deployment — which defaults to 9h). Feeds the EA compliance engine's hour-based rules. */
    shiftDurationHours: int("shiftDurationHours"),
    comment: text("comment"),
    isActing: boolean("isActing").default(false).notNull(),
    /** Set only when the CTO Weekly Tasking turned a Rest Day ("r") or Rest on-call ("o") into a working shift: the code it was, so the roster goes back to it if the tasking later has no shift for that team and day. Any other write to the shift clears it. */
    taskingRevert: varchar("taskingRevert", { length: 8 }),
    updatedBy: int("updatedBy"), // FK → users.id
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [
    uniqueIndex("cto_roster_shifts_member_date_idx").on(
      t.memberId,
      t.shiftDate
    ),
    index("cto_roster_shifts_date_idx").on(t.shiftDate),
  ]
);
export type CtoRosterShift = typeof ctoRosterShifts.$inferSelect;
export type InsertCtoRosterShift = typeof ctoRosterShifts.$inferInsert;

// ─── CTO Roster: Drafts (what-if planning, merges back into live roster) ────
export const ctoRosterDrafts = mysqlTable("cto_roster_drafts", {
  id: int("id").autoincrement().primaryKey(),
  command: rosterCommandColumn(),
  name: varchar("name", { length: 128 }).notNull(),
  startDate: date("startDate", { mode: "string" }).notNull(),
  endDate: date("endDate", { mode: "string" }).notNull(),
  createdBy: int("createdBy"), // FK → users.id
  createdByName: varchar("createdByName", { length: 128 }),
  /** Snapshot of main-roster shift values at seed time (JSON) — used for conflict detection at merge */
  seedSnapshot: text("seedSnapshot"),
  /**
   * 'seeded'     — copied from live roster; Leave/Court locked; can be merged back
   * 'standalone' — blank slate; fully editable teams/members; cannot be merged; can be saved as a named roster
   */
  draftType: mysqlEnum("draftType", ["seeded", "standalone"])
    .default("seeded")
    .notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  /** Auto-expires 14 days after creation */
  expiresAt: timestamp("expiresAt").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type CtoRosterDraft = typeof ctoRosterDrafts.$inferSelect;
export type InsertCtoRosterDraft = typeof ctoRosterDrafts.$inferInsert;

/** Teams owned by a standalone draft (not linked to live teams) */
export const ctoRosterDraftTeams = mysqlTable(
  "cto_roster_draft_teams",
  {
    id: int("id").autoincrement().primaryKey(),
    draftId: int("draftId").notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    sortOrder: int("sortOrder").default(0).notNull(),
  },
  t => [index("cto_roster_draft_teams_draftId_idx").on(t.draftId)]
);
export type CtoRosterDraftTeam = typeof ctoRosterDraftTeams.$inferSelect;
export type InsertCtoRosterDraftTeam = typeof ctoRosterDraftTeams.$inferInsert;

/**
 * Members owned by a standalone draft (not linked to live members). Kept as
 * a free-text name, unlike ctoRosterMembers — a blank-slate "what if" draft
 * can plan around a hypothetical position that isn't a real CIN yet.
 */
export const ctoRosterDraftMembers = mysqlTable(
  "cto_roster_draft_members",
  {
    id: int("id").autoincrement().primaryKey(),
    draftId: int("draftId").notNull(),
    /** References cto_roster_draft_teams.id for standalone drafts */
    teamId: int("teamId").notNull(),
    name: varchar("name", { length: 128 }).notNull(),
    sortOrder: int("sortOrder").default(0).notNull(),
  },
  t => [
    index("cto_roster_draft_members_draftId_idx").on(t.draftId),
    index("cto_roster_draft_members_teamId_idx").on(t.teamId),
  ]
);
export type CtoRosterDraftMember = typeof ctoRosterDraftMembers.$inferSelect;
export type InsertCtoRosterDraftMember =
  typeof ctoRosterDraftMembers.$inferInsert;

export const ctoRosterDraftShifts = mysqlTable(
  "cto_roster_draft_shifts",
  {
    id: int("id").autoincrement().primaryKey(),
    draftId: int("draftId").notNull(),
    memberId: int("memberId").notNull(),
    shiftDate: date("shiftDate", { mode: "string" }).notNull(),
    shiftCode: varchar("shiftCode", { length: 8 }).notNull(),
    shiftTime: varchar("shiftTime", { length: 8 }),
    comment: text("comment"),
    isActing: boolean("isActing").default(false).notNull(),
    updatedBy: int("updatedBy"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [
    uniqueIndex("cto_roster_draft_shifts_draft_member_date_idx").on(
      t.draftId,
      t.memberId,
      t.shiftDate
    ),
    index("cto_roster_draft_shifts_draftId_idx").on(t.draftId),
    index("cto_roster_draft_shifts_date_idx").on(t.shiftDate),
  ]
);
export type CtoRosterDraftShift = typeof ctoRosterDraftShifts.$inferSelect;
export type InsertCtoRosterDraftShift =
  typeof ctoRosterDraftShifts.$inferInsert;

// ─── CTO Roster: Saved Rosters (named point-in-time archive/export) ─────────
export const ctoRosterSavedRosters = mysqlTable("cto_roster_saved_rosters", {
  id: int("id").autoincrement().primaryKey(),
  command: rosterCommandColumn(),
  name: varchar("name", { length: 128 }).notNull(),
  startDate: date("startDate", { mode: "string" }).notNull(),
  endDate: date("endDate", { mode: "string" }).notNull(),
  createdBy: int("createdBy"),
  createdByName: varchar("createdByName", { length: 128 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type CtoRosterSavedRoster = typeof ctoRosterSavedRosters.$inferSelect;
export type InsertCtoRosterSavedRoster =
  typeof ctoRosterSavedRosters.$inferInsert;

export const ctoRosterSavedRosterTeams = mysqlTable(
  "cto_roster_saved_roster_teams",
  {
    id: int("id").autoincrement().primaryKey(),
    savedRosterId: int("savedRosterId").notNull(),
    name: varchar("name", { length: 64 }).notNull(),
    sortOrder: int("sortOrder").default(0).notNull(),
  },
  t => [index("cto_roster_saved_roster_teams_rosterId_idx").on(t.savedRosterId)]
);
export type CtoRosterSavedRosterTeam =
  typeof ctoRosterSavedRosterTeams.$inferSelect;
export type InsertCtoRosterSavedRosterTeam =
  typeof ctoRosterSavedRosterTeams.$inferInsert;

/** Frozen snapshot of a member's display name at save time — a saved roster is a point-in-time archive. */
export const ctoRosterSavedRosterMembers = mysqlTable(
  "cto_roster_saved_roster_members",
  {
    id: int("id").autoincrement().primaryKey(),
    savedRosterId: int("savedRosterId").notNull(),
    teamId: int("teamId").notNull(),
    name: varchar("name", { length: 128 }).notNull(),
    sortOrder: int("sortOrder").default(0).notNull(),
  },
  t => [
    index("cto_roster_saved_roster_members_rosterId_idx").on(t.savedRosterId),
    index("cto_roster_saved_roster_members_teamId_idx").on(t.teamId),
  ]
);
export type CtoRosterSavedRosterMember =
  typeof ctoRosterSavedRosterMembers.$inferSelect;
export type InsertCtoRosterSavedRosterMember =
  typeof ctoRosterSavedRosterMembers.$inferInsert;

export const ctoRosterSavedRosterShifts = mysqlTable(
  "cto_roster_saved_roster_shifts",
  {
    id: int("id").autoincrement().primaryKey(),
    savedRosterId: int("savedRosterId").notNull(),
    memberId: int("memberId").notNull(),
    shiftDate: date("shiftDate", { mode: "string" }).notNull(),
    shiftCode: varchar("shiftCode", { length: 8 }).notNull(),
    shiftTime: varchar("shiftTime", { length: 8 }),
    comment: text("comment"),
    isActing: boolean("isActing").default(false).notNull(),
    updatedBy: int("updatedBy"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [
    uniqueIndex("cto_roster_saved_roster_shifts_roster_member_date_idx").on(
      t.savedRosterId,
      t.memberId,
      t.shiftDate
    ),
    index("cto_roster_saved_roster_shifts_rosterId_idx").on(t.savedRosterId),
    index("cto_roster_saved_roster_shifts_date_idx").on(t.shiftDate),
  ]
);
export type CtoRosterSavedRosterShift =
  typeof ctoRosterSavedRosterShifts.$inferSelect;
export type InsertCtoRosterSavedRosterShift =
  typeof ctoRosterSavedRosterShifts.$inferInsert;

// ─── CTO Roster: Audit Log ────────────────────────────────────────────────────
// Kept separate from RunLog's own auditLogs table — roster audit rows carry
// shift-specific oldValue/newValue JSON diffs that don't fit that table's shape.
export const ctoRosterAuditLog = mysqlTable(
  "cto_roster_audit_log",
  {
    id: int("id").autoincrement().primaryKey(),
    command: rosterCommandColumn(),
    userId: int("userId"),
    userName: varchar("userName", { length: 128 }),
    /** upsert_shift | delete_shift | bulk_update | bulk_copy | add_member | delete_member | change_team | reorder | draft_merge | save_as_roster | dismiss_ea_breach | restore_ea_breach */
    action: varchar("action", { length: 64 }).notNull(),
    memberId: int("memberId"),
    memberName: varchar("memberName", { length: 128 }),
    shiftDate: varchar("shiftDate", { length: 16 }),
    oldValue: text("oldValue"),
    newValue: text("newValue"),
    detail: text("detail"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  t => [
    index("cto_roster_audit_log_createdAt_idx").on(t.createdAt),
    index("cto_roster_audit_log_userId_idx").on(t.userId),
  ]
);
export type CtoRosterAuditLog = typeof ctoRosterAuditLog.$inferSelect;
export type InsertCtoRosterAuditLog = typeof ctoRosterAuditLog.$inferInsert;

/**
 * EA compliance findings an admin has dismissed on the live roster, so their
 * red dots clear from the roster and the CTO Weekly Tasking. A finding is the
 * same finding while its rule, person and dates are the same (`datesKey` is the
 * sorted dates joined by ","); if the roster changes so the finding names other
 * dates, it is a new finding and shows again. Each dismissal and restore is also
 * written to `cto_roster_audit_log` (who, the dates and the shifts).
 */
export const ctoRosterDismissedFindings = mysqlTable(
  "cto_roster_dismissed_findings",
  {
    id: int("id").autoincrement().primaryKey(),
    command: rosterCommandColumn(),
    ruleKey: varchar("ruleKey", { length: 64 }).notNull(),
    memberId: int("memberId").notNull(),
    datesKey: varchar("datesKey", { length: 512 }).notNull(),
    dismissedByUserId: int("dismissedByUserId"),
    dismissedByName: varchar("dismissedByName", { length: 128 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  t => [
    uniqueIndex("cto_roster_dismissed_findings_key_idx").on(
      t.command,
      t.ruleKey,
      t.memberId,
      t.datesKey
    ),
  ]
);
export type CtoRosterDismissedFinding =
  typeof ctoRosterDismissedFindings.$inferSelect;

// ─── CTO Roster: Outlook Settings (coverage minimums) ───────────────────────
export const ctoRosterOutlookSettings = mysqlTable(
  "cto_roster_outlook_settings",
  {
    id: int("id").autoincrement().primaryKey(),
    // One row per Command.
    command: rosterCommandColumn().unique(),
    /** Minimum on-duty headcount per team (JSON: { "Team 1": 5, "Team 2": 5, "PTT": 2, "Capability": 1 }) */
    teamMinimums: text("teamMinimums").notNull(),
    onCallMin: int("onCallMin").default(5).notNull(),
    /** Combined minimum for BLENDED state (Team 1 + Team 2 combined) */
    combinedMin: int("combinedMin").default(5).notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  }
);
export type CtoRosterOutlookSettings =
  typeof ctoRosterOutlookSettings.$inferSelect;
export type InsertCtoRosterOutlookSettings =
  typeof ctoRosterOutlookSettings.$inferInsert;

// ─── Command features (on/off per Command) ──────────────────────────────────
// Only the switches that were changed need a row; no row means on. See
// shared/commandFeatures.ts.
export const commandFeatures = mysqlTable(
  "command_features",
  {
    id: int("id").autoincrement().primaryKey(),
    command: rosterCommandColumn(),
    feature: varchar("feature", { length: 32 }).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    updatedByCIN: varchar("updatedByCIN", { length: 64 }),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  t => [
    uniqueIndex("command_features_cmd_feature_idx").on(t.command, t.feature),
  ]
);
export type CommandFeatureRow = typeof commandFeatures.$inferSelect;

// ─── CTO Roster: EBA Rules (EA compliance engine config) ────────────────────
export const ctoRosterEbaRules = mysqlTable("cto_roster_eba_rules", {
  id: int("id").autoincrement().primaryKey(),
  /** Short machine-readable key, e.g. "max_continuous_hours" */
  ruleKey: varchar("ruleKey", { length: 64 }).notNull().unique(),
  title: varchar("title", { length: 256 }).notNull(),
  description: text("description"),
  /** EA section reference, e.g. "s.33(11)" */
  eaReference: varchar("eaReference", { length: 64 }),
  thresholdValue: int("thresholdValue"),
  thresholdValue2: int("thresholdValue2"),
  isActive: boolean("isActive").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type CtoRosterEbaRule = typeof ctoRosterEbaRules.$inferSelect;
export type InsertCtoRosterEbaRule = typeof ctoRosterEbaRules.$inferInsert;

// ─── SMEAC Briefings ────────────────────────────────────────────────────────
// An exceptional-use urgent briefing document, posted rarely — not a daily
// or per-shift form (that's Op Manager's tasking board). Posting notifies
// every user; each notifies-user acknowledges from their own notification,
// which is logged per-user rather than treated as "opened = read".

export const smeacBriefings = mysqlTable("smeac_briefings", {
  id: int("id").autoincrement().primaryKey(),
  operationId: int("operationId").notNull(),
  // The running sheet this was raised from, if any — informational only.
  sheetId: int("sheetId"),
  // Linked Target Registry record: POI is rendered live from its tgt/name
  // field. VOI/HB default to this same target's v1(f)/hb(f) too, but can be
  // overridden below to a different vehicle/address under the same
  // operation (e.g. an associate's car, a different target's address) —
  // the operation can have several targets, each with several vehicles and
  // addresses, and the urgent detail isn't always the primary target's own.
  targetId: int("targetId"),
  // Free-text snapshot (not a FK — vehicle/address entries are embedded
  // JSON on a target, not their own rows) of the chosen vehicle/address
  // when it differs from the linked target's primary v1(f)/hb(f). Null
  // means "use the linked target's own vehicle/address".
  voiOverride: varchar("voiOverride", { length: 500 }),
  hbOverride: varchar("hbOverride", { length: 500 }),
  // JSON array of strings — additional addresses added via the map search
  // box, beyond the linked target's own location/hbOverride above.
  extraLocations: text("extraLocations"),

  // situation is the general free-text field; backgroundIntel/knownRisks
  // are the more specific SMEAC sub-fields split out from it.
  situation: text("situation"),
  backgroundIntel: text("backgroundIntel"),
  knownRisks: text("knownRisks"),
  // JSON array of strings.
  otherAgencies: text("otherAgencies"),

  mission: text("mission"),

  overallPlan: text("overallPlan"),
  actionsOn: text("actionsOn"),
  situationChange: text("situationChange"),
  // JSON array of strings — dynamic length, not a fixed 1-4.
  objectives: text("objectives"),

  legalAuthArrest: varchar("legalAuthArrest", { length: 255 }),
  afpOrders: varchar("afpOrders", { length: 255 }),
  warrant: varchar("warrant", { length: 255 }),
  // JSON array of strings, e.g. ["Firearm", "Taser", "Baton"].
  accoutrements: text("accoutrements"),
  // JSON array of strings, e.g. ["Hat", "Jacket"].
  covertIdentifiers: text("covertIdentifiers"),
  // First aid location: either every vehicle carries one, or it's held by
  // one nominated team member — picked from teamSlots below, snapshotted as
  // a display name (not a FK; a manually-typed team member has no CIN).
  firstAidAllVehicles: boolean("firstAidAllVehicles").default(true).notNull(),
  firstAidMemberName: varchar("firstAidMemberName", { length: 255 }),

  commsPrimary: varchar("commsPrimary", { length: 255 }),
  commsSecondary: varchar("commsSecondary", { length: 255 }),
  locationOfTeamLeader: varchar("locationOfTeamLeader", { length: 500 }),
  reportingProcedures: text("reportingProcedures"),

  // JSON array of { name, vehicle, foot, skill, kit, isTeamLeader }
  teamSlots: text("teamSlots"),

  status: mysqlEnum("status", ["draft", "posted"]).default("draft").notNull(),
  // Bumped on every content save, so "which version am I looking at" has a
  // concrete answer once a briefing has been edited and re-posted.
  revision: int("revision").default(1).notNull(),
  postedAt: bigint("postedAt", { mode: "number" }),
  postedByCIN: varchar("postedByCIN", { length: 64 }),

  createdBy: int("createdBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),

  // Map snapshot inserted into the briefing — either an officer's uploaded
  // screenshot, or a getDisplayMedia() capture of the live map cropped down
  // client-side before upload (see MapSnapshotDialog.tsx). Null means no
  // snapshot attached.
  mapSnapshotUrl: varchar("mapSnapshotUrl", { length: 500 }),
  // "upload" | "capture" — which insertion path produced it.
  mapSnapshotSource: varchar("mapSnapshotSource", { length: 32 }),

  // Soft-delete
  deletedAt: bigint("deletedAt", { mode: "number" }),
  deletedByCIN: varchar("deletedByCIN", { length: 64 }),
});

export type SmeacBriefing = typeof smeacBriefings.$inferSelect;
export type InsertSmeacBriefing = typeof smeacBriefings.$inferInsert;

export const smeacAcknowledgements = mysqlTable(
  "smeac_acknowledgements",
  {
    id: int("id").autoincrement().primaryKey(),
    briefingId: int("briefingId").notNull(),
    userId: int("userId").notNull(),
    cin: varchar("cin", { length: 64 }).notNull(),
    // Which revision of the briefing this acknowledged — an edit + re-post
    // bumps smeacBriefings.revision, and a prior revision's acknowledgement
    // does not carry forward, so each new revision needs its own. Default 1
    // only matters for backfilling existing rows from before this column
    // existed; the app always sets it explicitly on insert.
    revision: int("revision").default(1).notNull(),
    acknowledgedAt: bigint("acknowledgedAt", { mode: "number" }).notNull(),
  },
  t => [
    uniqueIndex("smeac_ack_briefing_user_rev_idx").on(
      t.briefingId,
      t.userId,
      t.revision
    ),
  ]
);

export type SmeacAcknowledgement = typeof smeacAcknowledgements.$inferSelect;
export type InsertSmeacAcknowledgement =
  typeof smeacAcknowledgements.$inferInsert;

// ─── UCO Surveillance Deployment Guide ──────────────────────────────────────
// Same notify/acknowledge shape as SMEAC (draft -> posted, revisioned,
// per-user acknowledgement), but a reference document filled in per
// deployment rather than a free-form situation brief, and recipients are an
// explicit snapshot (recipientCins) rather than "everyone" — a posting can
// go to a hand-picked subset of users, not the whole org.
export const ucoGuideBriefings = mysqlTable("uco_guide_briefings", {
  id: int("id").autoincrement().primaryKey(),
  operationId: int("operationId").notNull(),
  sheetId: int("sheetId"),
  // Linked Target Registry record — person/vehicle/address chips are
  // rendered live from its name/v1(f)/hb(f) fields, not snapshotted here.
  // VOI/HB can be overridden below to a different vehicle/address under the
  // same operation — same convention as smeacBriefings, see there.
  targetId: int("targetId"),
  voiOverride: varchar("voiOverride", { length: 500 }),
  hbOverride: varchar("hbOverride", { length: 500 }),
  // JSON array of strings — additional addresses added via the map search
  // box, beyond the linked target's own location/hbOverride above.
  extraLocations: text("extraLocations"),

  // JSON arrays of strings, e.g. ["Firearm", "BSRV"] / ["HUX", "RAM"].
  accoutrements: text("accoutrements"),
  moeEquipment: text("moeEquipment"),

  opBackground: text("opBackground"),
  opObjective: text("opObjective"),
  riskAssessment: text("riskAssessment"),
  ucoPhotoRef: varchar("ucoPhotoRef", { length: 500 }),
  ucoVehiclePhotoRef: varchar("ucoVehiclePhotoRef", { length: 500 }),
  ucoNames: varchar("ucoNames", { length: 255 }),

  planObjective: varchar("planObjective", { length: 500 }),
  planTimings: varchar("planTimings", { length: 255 }),
  planControllerLocation: varchar("planControllerLocation", { length: 255 }),
  planTracking: varchar("planTracking", { length: 255 }),
  planComms: varchar("planComms", { length: 255 }),
  planDangerSignal: varchar("planDangerSignal", { length: 255 }),
  planIngressEgress: text("planIngressEgress"),
  planAuthorisedActions: text("planAuthorisedActions"),

  // Team role assignments — CINs, not FKs (a role can be filled by anyone,
  // including someone without a RunLog login).
  teamLeaderCin: varchar("teamLeaderCin", { length: 64 }),
  seniorOperativeCin: varchar("seniorOperativeCin", { length: 64 }),
  huxCin: varchar("huxCin", { length: 64 }),
  ramCin: varchar("ramCin", { length: 64 }),
  // JSON array of CIN strings.
  additionalMemberCins: text("additionalMemberCins"),
  // JSON array of CIN strings — the full "who was on this deployment"
  // roster, snapshotted at save time: the running sheet's roster at that
  // point unioned with additionalMemberCins above. Separate from the four
  // named role CINs (which are a subset of this) and from recipientCins
  // (who got notified, which the poster can deliberately narrow or widen).
  teamMemberCins: text("teamMemberCins"),
  tacticsNotes: text("tacticsNotes"),

  // 1 (Covert containment) .. 5 (Overt interdiction) — the level selected at
  // post time, adjustable afterwards via ucoGuide.setLevel as the situation
  // escalates/de-escalates, independent of revision/re-notification.
  currentLevel: int("currentLevel").default(2).notNull(),
  // JSON array of 5 strings, index 0 = level 1's notes .. index 4 = level 5's.
  levelNotes: text("levelNotes"),

  commsVehiclePrimary: varchar("commsVehiclePrimary", { length: 255 }),
  commsVehicleAlternate: varchar("commsVehicleAlternate", { length: 255 }),
  commsFootPrimary: varchar("commsFootPrimary", { length: 255 }),
  commsFootAlternate: varchar("commsFootAlternate", { length: 255 }),
  commsNotes: text("commsNotes"),

  // JSON array of CIN strings notified at post time — the "sent to" roster
  // shown in the read view, red/green against ucoGuideAcknowledgements.
  recipientCins: text("recipientCins"),

  status: mysqlEnum("status", ["draft", "posted"]).default("draft").notNull(),
  revision: int("revision").default(1).notNull(),
  postedAt: bigint("postedAt", { mode: "number" }),
  postedByCIN: varchar("postedByCIN", { length: 64 }),

  createdBy: int("createdBy").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),

  // Soft-delete
  deletedAt: bigint("deletedAt", { mode: "number" }),
  deletedByCIN: varchar("deletedByCIN", { length: 64 }),
});

export type UcoGuideBriefing = typeof ucoGuideBriefings.$inferSelect;
export type InsertUcoGuideBriefing = typeof ucoGuideBriefings.$inferInsert;

export const ucoGuideAcknowledgements = mysqlTable(
  "uco_guide_acknowledgements",
  {
    id: int("id").autoincrement().primaryKey(),
    briefingId: int("briefingId").notNull(),
    userId: int("userId").notNull(),
    cin: varchar("cin", { length: 64 }).notNull(),
    revision: int("revision").default(1).notNull(),
    acknowledgedAt: bigint("acknowledgedAt", { mode: "number" }).notNull(),
  },
  t => [
    uniqueIndex("uco_guide_ack_briefing_user_rev_idx").on(
      t.briefingId,
      t.userId,
      t.revision
    ),
  ]
);

export type UcoGuideAcknowledgement =
  typeof ucoGuideAcknowledgements.$inferSelect;
export type InsertUcoGuideAcknowledgement =
  typeof ucoGuideAcknowledgements.$inferInsert;

// ─── Scan Finding Dismissals ────────────────────────────────────────────────
// Records "not this one, don't keep flagging it" for a single Intelligence
// Entity Scan / Missed-Entity Scan finding — same "record the dismissal so
// it isn't re-suggested" shape as faceMatchDismissals above, applied to the
// Local AI Roadmap's scan findings instead of face matches. Keyed on
// (ruleId, findingKey) rather than a numeric entity id: a finding here
// isn't a persisted row anywhere, it's recomputed fresh every scan run, so
// the dismissal has to match on the same identity the scan itself uses to
// dedupe (see missedEntityScan.ts's findingsByName key / intelligenceScan's
// per-entity shortForm) rather than a foreign key into another table.
export const scanFindingDismissals = mysqlTable(
  "scan_finding_dismissals",
  {
    id: int("id").autoincrement().primaryKey(),
    ruleId: varchar("ruleId", { length: 64 }).notNull(),
    // Normalised (trim + uppercase) shortForm — must match how the caller
    // computes the same finding's identity on the next scan run.
    findingKey: varchar("findingKey", { length: 255 }).notNull(),
    dismissedByCIN: varchar("dismissedByCIN", { length: 64 }).notNull(),
    dismissedAt: timestamp("dismissedAt").defaultNow().notNull(),
  },
  t => [
    uniqueIndex("scan_finding_dismissals_rule_key_idx").on(
      t.ruleId,
      t.findingKey
    ),
  ]
);

export type ScanFindingDismissal = typeof scanFindingDismissals.$inferSelect;
export type InsertScanFindingDismissal =
  typeof scanFindingDismissals.$inferInsert;

// ─── Passkey login ───────────────────────────────────────────────────────────
// Device-bound sign-in (WebAuthn). The server keeps only the public key of each
// approved device — never a fingerprint, face or device identifier. OFF until
// the owner switches "Require a passkey for all users" on (passkey_settings).
export const passkeyCredentials = mysqlTable(
  "passkey_credentials",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    /** WebAuthn credential id, base64url. */
    credentialId: varchar("credentialId", { length: 512 }).notNull(),
    /** COSE public key, base64url. */
    publicKey: text("publicKey").notNull(),
    counter: bigint("counter", { mode: "number" }).default(0).notNull(),
    /** JSON array of transports ("internal", "usb", …), when the device said. */
    transports: varchar("transports", { length: 255 }),
    deviceName: varchar("deviceName", { length: 64 }).notNull(),
    deviceKind: varchar("deviceKind", { length: 16 }).notNull(),
    createdAt: bigint("createdAt", { mode: "number" }).notNull(),
    lastUsedAt: bigint("lastUsedAt", { mode: "number" }),
  },
  t => [
    uniqueIndex("passkey_credentials_credential_idx").on(t.credentialId),
    index("passkey_credentials_user_idx").on(t.userId),
  ]
);
export type PasskeyCredentialRow = typeof passkeyCredentials.$inferSelect;

// One-time codes that let a person register a device: issued by an admin in
// their region (30 minutes) or by the person from one of their own devices
// (5 minutes). Only a hash of the code is kept.
export const passkeyCodes = mysqlTable(
  "passkey_codes",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    codeHash: varchar("codeHash", { length: 64 }).notNull(),
    type: mysqlEnum("type", ["admin", "self"]).notNull(),
    issuedByCIN: varchar("issuedByCIN", { length: 64 }),
    expiresAt: bigint("expiresAt", { mode: "number" }).notNull(),
    usedAt: bigint("usedAt", { mode: "number" }),
    createdAt: bigint("createdAt", { mode: "number" }).notNull(),
  },
  t => [index("passkey_codes_user_idx").on(t.userId)]
);
export type PasskeyCodeRow = typeof passkeyCodes.$inferSelect;

// The owner's switch and the allowance. A single row (id 1); no row = off.
export const passkeySettings = mysqlTable("passkey_settings", {
  id: int("id").primaryKey(),
  requireAll: boolean("requireAll").default(false).notNull(),
  maxPasswordSignIns: int("maxPasswordSignIns").default(3).notNull(),
  updatedByCIN: varchar("updatedByCIN", { length: 64 }),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type PasskeySettingsRow = typeof passkeySettings.$inferSelect;

// Small owner-set switches that aren't about one Command (see server/appSettings.ts):
// one row per setting, "true" / "false". No row = the setting's own default.
export const appSettings = mysqlTable("app_settings", {
  settingKey: varchar("settingKey", { length: 64 }).primaryKey(),
  settingValue: varchar("settingValue", { length: 255 }).notNull(),
  updatedByCIN: varchar("updatedByCIN", { length: 64 }),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type AppSettingRow = typeof appSettings.$inferSelect;

// Offline work is sent as one action per record the officer made. The phone
// gives each create an id; the server notes it here so a replay of the same
// action (a lost reply, a second open tab) returns the record that was already
// made instead of making it twice. `actionKey` is "<userId>:<client id>";
// resultId is 0 while the first attempt is still being made.
export const offlineActionKeys = mysqlTable("offline_action_keys", {
  actionKey: varchar("actionKey", { length: 120 }).primaryKey(),
  kind: varchar("kind", { length: 24 }).notNull(),
  resultId: int("resultId").default(0).notNull(),
  createdAt: bigint("createdAt", { mode: "number" }).notNull(),
});
