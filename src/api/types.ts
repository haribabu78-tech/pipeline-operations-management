export type Role = "Owner" | "Admin" | "Telecaller" | "Cashier" | "TrackMarshall" | "Editor" | "Developer" | "Backend" | "ThirdParty";
export type BranchLocationKey = string;
export type ModuleTab =
  | "Dashboard"
  | "Leads"
  | "Shifts"
  | "Billing"
  | "Bookings"
  | "Activities"
  | "Track"
  | "Workspaces"
  | "Tasks"
  | "Files"
  | "Reports"
  | "Admin"
  | "Accounting"
  | "Settings";

export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export type DashboardWidgetState = "loading" | "ready" | "empty" | "error";
export type AsyncViewState = DashboardWidgetState;
export type NotificationSound = "soft" | "chime" | "bell" | "off" | "custom";

export interface UserNotificationSettings {
  sound: NotificationSound;
  browserPushEnabled: boolean;
  customSoundDataUrl?: string;
}

export interface RoleTabPermission {
  role: Role;
  tabs: ModuleTab[];
}

export interface DateRangeFilter {
  from?: string;
  to?: string;
}

export type LeadStatus = "Pending" | "Assigned" | "Completed" | "Callback" | "NotInterested" | "NoAnswer";
export type TaskStatus = "Todo" | "InProgress" | "Completed" | "Blocked" | (string & {});
export type Priority = "Low" | "Medium" | "High" | "Urgent";
export type PaymentMethod = "Cash" | "Card" | "UPI" | "Online";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: Role;
  workspaceIds: string[];
  mustChangePassword: boolean;
  notificationSettings?: UserNotificationSettings;
}

export interface LoginResponse {
  token: string;
  user: UserProfile;
}

export interface LeadRecord {
  id: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  branchId?: string;
  sourceLoginBranchId?: string;
  source: string;
  status: LeadStatus;
  assignedTo?: string;
  feedbackNotes?: string;
  followUpDate?: string;
  nextAction?: string;
  feedbackRating?: number;
  feedbackSubmittedAt?: string;
  feedbackSubmittedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeadImportDraft {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  source?: string;
  assignedTo?: string;
  sheetName: string;
  rowNumber: number;
}

export interface LeadImportSkippedRow {
  sheetName: string;
  rowNumber: number;
  reason: string;
}

export interface LeadImportResult {
  importedCount: number;
  skippedCount: number;
  leads: LeadRecord[];
  skippedRows: LeadImportSkippedRow[];
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  username?: string;
  role: Role;
  isActive: boolean;
  phone?: string;
  workspaceIds?: string[];
  createdAt?: string;
  lastLoginAt?: string;
  notificationSettings?: UserNotificationSettings;
}

export interface TelecallerIncentiveSlab {
  thresholdPercent: number;
  perBookingAmount: number;
  monthlyBonusAmount: number;
}

export interface TelecallerMonthlyPlanRecord {
  id: string;
  telecallerId: string;
  monthKey: string;
  targetAmount: number;
  slabs: TelecallerIncentiveSlab[];
  updatedAt: string;
  updatedBy?: string;
}

export interface TelecallerMonthlyPerformanceRecord {
  telecallerId: string;
  telecallerName: string;
  monthKey: string;
  hasPlan: boolean;
  bookingCount: number;
  bookedAmount: number;
  targetAmount: number;
  achievementPercent: number;
  highestReachedSlab: TelecallerIncentiveSlab | null;
  perBookingIncentiveTotal: number;
  monthlyBonusTotal: number;
  estimatedIncentiveTotal: number;
}

export type UserGender = "Male" | "Female" | "Other";

export interface UserProfileRecord {
  userId: string;
  profilePhotoUrl?: string;
  dob?: string;
  gender?: UserGender;
  branchId?: string;
  createdAt: string;
  updatedAt: string;
  profileCompletionPercent: number;
  securityNotice: string;
}

export interface UserSensitiveProfileRecord {
  userId: string;
  aadharNumber?: string;
  panNumber?: string;
  bankAccountNumber?: string;
  bankName?: string;
  ifscCode?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MaskedSensitiveProfileRecord {
  aadharNumber?: string;
  panNumber?: string;
  bankAccountNumber?: string;
  bankName?: string;
  ifscCode?: string;
}

export interface UserProfileBundle {
  account: UserRecord;
  profile: UserProfileRecord;
  sensitive: UserSensitiveProfileRecord;
  maskedSensitive: MaskedSensitiveProfileRecord;
}

export interface VendorDetailsPayload {
  particular: string;
  vendorName: string;
  mobileNumber: string;
  email: string;
  preferredActivity: string;
  priceInclusiveGst: number;
  revenueShare: number;
  address: string;
  bankAccountNumber: string;
  bankName: string;
  ifscCode: string;
  branch: string;
}

export interface VendorDetailsRecord extends VendorDetailsPayload {
  userId: string;
  userName: string;
  userEmail: string;
  submittedAt: string;
  updatedAt: string;
  status: "Submitted";
}

export type VendorRegistrationStatus = "Pending" | "Approved" | "Rejected";

export interface VendorRegistrationPayload {
  branchId: string;
  vendorName: string;
  companyName: string;
  mobileNumber: string;
  email: string;
  gstNumber: string;
  address: string;
  bankAccountNumber: string;
  bankName: string;
  ifscCode: string;
  bankBranch: string;
}

export interface VendorRegistrationRecord {
  id: string;
  branchId: string;
  vendorName: string;
  companyName: string;
  mobileNumber: string;
  email: string;
  gstNumber: string;
  address: string;
  bankAccountNumber: string;
  bankName: string;
  ifscCode: string;
  bankBranch: string;
  submittedAt: string;
  status: VendorRegistrationStatus;
  reviewedAt?: string;
  reviewedBy?: string;
  createdUserId?: string;
}

export interface AuditLogRecord {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  sessionName: string;
  status: "Scheduled" | "Active" | "Completed" | "Cancelled";
  startTime: string;
  duration: number;
  maxParticipants: number;
  assignedKarts: string[];
  trackMarshallId: string;
}

export interface KartRecord {
  id: string;
  kartNumber: string;
  status: "Available" | "InUse" | "Maintenance" | "OutOfService";
  usageHours: number;
  currentSessionId?: string;
  nextMaintenanceDue?: string;
}

export interface IncidentRecord {
  id: string;
  incidentType: "Minor" | "Major" | "EquipmentFailure" | "Medical";
  status: "Open" | "UnderReview" | "Resolved";
  dateTime: string;
  description?: string;
  actionTaken?: string;
  reportedBy?: string;
}

export interface TransactionRecord {
  id: string;
  invoiceNumber: string;
  customerName?: string;
  customerPhone?: string;
  /** Base amount after discount, before GST. totalAmount = baseAmount + gstAmount. */
  baseAmount?: number;
  gstAmount?: number;
  gstPercent?: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  refundStatus: "None" | "Partial" | "Full";
  refundAmount?: number;
  transactionDate: string;
  subtotal?: number;
  tax?: number;
  discount?: number;
  source?: "POS" | "Booking";
  bookingId?: string;
  locationId?: string;
  /** Present only for vendor-owned games. Absent for company-owned games. */
  vendorId?: string;
  gameId?: string;
  subGameId?: string;
  variantId?: string;
  vendorSharePercent?: number;
  /** Vendor split — calculated on baseAmount only, then GST applied separately. */
  vendorBase?: number;
  vendorGst?: number;
  vendorTotal?: number;
  /** Company split — remainder after vendor, GST applied separately. */
  companyBase?: number;
  companyGst?: number;
  companyTotal?: number;
  /** @deprecated use vendorTotal */
  vendorAmount?: number;
  /** @deprecated use companyTotal */
  companyAmount?: number;
  createdBy?: string;
  createdByName?: string;
  createdAt?: string;
  items?: Array<{
    itemName: string;
    quantity: number;
    unitPrice: number;
    gameId?: string;
    subGameId?: string;
    variantId?: string;
    vendorId?: string;
    /** Item's proportional share of baseAmount after discount. */
    itemBaseAmount?: number;
    /** Item's GST: itemBaseAmount × gstPercent / 100. */
    itemGstAmount?: number;
    /** Vendor's revenue share % — copied from vendorDetails at billing time, never overridable. */
    vendorSharePercent?: number;
    vendorBase?: number;
    vendorGst?: number;
    vendorTotal?: number;
    companyBase?: number;
    companyGst?: number;
    companyTotal?: number;
  }>;
}

export interface VendorLedgerEntry {
  id: string;
  vendorId: string;
  vendorName?: string;
  /** Vendor's base amount (share of pre-GST base). */
  vendorBase?: number;
  /** Vendor's GST portion (share of GST collected). */
  vendorGst?: number;
  /** Total payable to vendor = vendorBase + vendorGst. Stored as `amount` for display. */
  amount: number;
  type: "credit" | "debit";
  referenceId: string;
  invoiceNumber?: string;
  locationId?: string;
  date: string;
  createdAt: string;
}

export type InvoiceStatus = "draft" | "locked";

export interface VendorInvoice {
  id: string;
  vendorId: string;
  vendorName?: string;
  periodStart: string;
  periodEnd: string;
  totalBase: number;
  totalGst: number;
  totalAmount: number;
  transactionCount: number;
  entries: VendorLedgerEntry[];
  status: InvoiceStatus;
  generatedAt: string;
  lockedAt?: string;
}

export interface CompanyInvoice {
  id: string;
  periodStart: string;
  periodEnd: string;
  /** Company earnings from company-owned games (no vendorId). */
  companyOwnedBase: number;
  companyOwnedGst: number;
  companyOwnedTotal: number;
  /** Company's share from vendor-game transactions. */
  companyShareBase: number;
  companyShareGst: number;
  companyShareTotal: number;
  /** Grand total company earnings = companyOwnedTotal + companyShareTotal. */
  totalAmount: number;
  transactionCount: number;
  byVendor: Record<string, number>;
  byLocation: Record<string, number>;
  status: InvoiceStatus;
  generatedAt: string;
  lockedAt?: string;
}

export interface WorkspaceRecord {
  id: string;
  workspaceName: string;
  memberIds: string[];
  visibility: "Private" | "Organization-wide";
  boardRole?: Role;
  excludedMemberIds?: string[];
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
}

export interface TaskRecord {
  id: string;
  workspaceId: string;
  taskName: string;
  priority: Priority;
  status: TaskStatus;
  assignedTo: string;
  dueDate: string;
  updatedAt: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  description?: string;
  comments?: Array<{ id: string; userId: string; comment: string; timestamp: string }>;
  attachments?: Array<{
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    storageProvider: "GoogleDrive";
    downloadPath: string;
    uploadedAt: string;
    revokedAt?: string;
  }>;
}

export type TaskMessageSource = "message" | "legacy-comment" | "optimistic";
export type TaskMessageType = "text" | "image" | "file" | "poll" | "poll-vote";

export interface TaskPollOptionRecord {
  id: string;
  label: string;
}

export interface TaskPollRecord {
  pollId: string;
  question: string;
  options: TaskPollOptionRecord[];
}

export interface TaskPollVoteRecord {
  pollId: string;
  optionId: string;
}

export type TaskOutgoingMessagePayload =
  | {
      type: "text";
      text: string;
    }
  | {
      type: "image";
      imageUrl: string;
      text?: string;
      fileName?: string;
    }
  | {
      type: "file";
      fileUrl: string;
      fileName: string;
      text?: string;
      mimeType?: string;
      sizeBytes?: number;
    }
  | {
      type: "poll";
      question: string;
      options: TaskPollOptionRecord[];
      pollId?: string;
    }
  | {
      type: "poll-vote";
      pollId: string;
      optionId: string;
      text?: string;
    };

export interface TaskMessageRecord {
  id: string;
  taskId: string;
  text: string;
  senderId: string;
  createdAt: string;
  messageType?: TaskMessageType;
  imageUrl?: string;
  fileName?: string;
  fileUrl?: string;
  fileMimeType?: string;
  fileSizeBytes?: number;
  poll?: TaskPollRecord;
  pollVote?: TaskPollVoteRecord;
  clientCreatedAt?: string;
  source?: TaskMessageSource;
  deliveryState?: "sent" | "pending" | "failed";
}

export interface TaskConversationActivityRecord {
  id: string;
  taskId: string;
  userId: string;
  message: string;
  createdAt: string;
}

export interface TaskTypingRecord {
  userId: string;
  isTyping: boolean;
  updatedAt: string;
}

export interface TaskReadReceiptRecord {
  userId: string;
  lastReadAt: string;
  lastReadMessageId?: string;
  updatedAt: string;
}

export interface TaskConversationSnapshot {
  taskId: string;
  messages: TaskMessageRecord[];
  activities: TaskConversationActivityRecord[];
  typing: TaskTypingRecord[];
  readReceipts: TaskReadReceiptRecord[];
}

export type TaskNotificationType = "task-assigned" | "task-message";

export interface TaskNotificationRecord {
  id: string;
  userId: string;
  taskId: string;
  workspaceId: string;
  taskName: string;
  senderId: string;
  senderName: string;
  type: TaskNotificationType;
  messagePreview: string;
  createdAt: string;
  readAt?: string;
}

export interface QueueEntryRecord {
  id: string;
  customerName: string;
  customerPhone: string;
  sessionPreference?: string;
  priority: "Normal" | "Priority";
  status: "Waiting" | "Notified" | "Seated" | "Cancelled";
  estimatedWaitMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface FileRecord {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageProvider: "GoogleDrive";
  uploadedAt: string;
  revokedAt?: string;
  taskId: string;
  workspaceId: string;
  downloadPath: string;
  driveFileId?: string;
  uploaderId?: string;
  uploaderName?: string;
  folderPath?: string;
  visibility?: "view-only";
  notes?: string;
}

export interface SuperfoneEventRecord {
  id: string;
  receivedAt: string;
  event: string;
  customerPhone: string;
  customerName: string;
  staffName: string;
  staffPhone: string;
  callType: string;
  disposition: string;
  durationSec: number | null;
  ringingSec: number | null;
  source: string;
  labelTitles: string[];
  branchId?: string;
  branchName?: string;
  staffUserId?: string;
  staffMatchedBy?: "phone" | "name" | "unmatched";
  callDirection?: "Incoming" | "Outgoing" | "Unknown";
  talkSeconds?: number;
  meta: Record<string, unknown>;
  normalized: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export interface SuperfoneInteraktControls {
  base_enabled: boolean;
  runtime_enabled: boolean;
  configured: boolean;
  dispatch_allowed: boolean;
  template: string | null;
}

export interface SuperfoneInteraktControlsResponse {
  ok: boolean;
  mode: "interakt_status" | "interakt_toggle";
  controls: SuperfoneInteraktControls;
  generated_at: string;
}

export interface SuperfoneEventsResponse {
  ok: boolean;
  mode: "events";
  count: number;
  events: SuperfoneEventRecord[];
  generated_at: string;
}

export interface SuperfoneEventQuery {
  limit?: number;
  phone?: string;
  from?: string;
  to?: string;
}

export interface CallHistoryRecord {
  id: string;
  customerName?: string;
  customerNumber: string;
  userId: string;
  userName: string;
  type: "Incoming" | "Outgoing" | "Missed";
  status: "Connected" | "Not Connected" | "No Answer" | "Missed";
  durationSeconds: number;
  timestamp: string;
  branchId?: string;
  labelTitles?: string[];
}

export interface StaffInsightRecord {
  userId: string;
  staffName: string;
  outgoingCalls: number;
  incomingCalls: number;
  connectedCalls: number;
  missedCalls: number;
  totalDurationSeconds: number;
  averageTalkSeconds?: number;
}

export interface ActivityCatalogRecord {
  id: string;
  legacyActivityId?: string;
  name: string;
  bookingName?: string;
  description?: string;
  category: string;
  subcategory?: string;
  branchPrices: Record<string, number>;
  locationKeys: BranchLocationKey[];
  durationMinutes: number;
  status: "Active" | "Inactive";
  active?: boolean;
  badges?: string[];
  sortOrder: number;
  isCombo?: boolean;
  activityIds?: string[];
  image?: string;
  imageUrl?: string;
  locationName?: string;
  gameId?: string;
  gameName?: string;
  subGameId?: string;
  subGameName?: string;
  variantId?: string;
  variantLabel?: string;
  laps?: number;
  /** vendorId from the game's metadata — present only for vendor-owned games. */
  vendorId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityVariantTreeRecord {
  id: string;
  label: string;
  price: number;
  durationMinutes?: number;
  laps?: number;
  active: boolean;
  metadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface ActivitySubGameTreeRecord {
  id: string;
  name: string;
  metadata?: Record<string, unknown>;
  variants: ActivityVariantTreeRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ActivityGameTreeRecord {
  id: string;
  name: string;
  imageUrl?: string;
  status: "Active" | "Inactive";
  metadata?: Record<string, unknown>;
  subGames: ActivitySubGameTreeRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLocationTreeRecord {
  id: BranchLocationKey;
  name: string;
  games: ActivityGameTreeRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface TrackMarshallShiftRecord {
  id: string;
  userId?: string;
  staffName: string;
  branchId: string;
  branchName: string;
  loginTime: string;
  logoutTime?: string;
  totalActiveHours?: number;
  status: "Active" | "Completed";
  createdAt: string;
  updatedAt: string;
}

export interface OperationsReportRecord {
  generatedAt: string;
  totalCalls: number;
  incomingCalls: number;
  outgoingCalls: number;
  missedCalls: number;
  totalTalkSeconds: number;
  telecallerCount: number;
  bookingCount: number;
  paidBookingCount: number;
  totalRevenue: number;
  bookingRevenue: number;
  posRevenue: number;
  trackMarshallShiftCount: number;
  trackMarshallActiveHours: number;
}

export interface RevenueReportRecord {
  generatedAt: string;
  totalRevenue: number;
  bookingRevenue: number;
  posRevenue: number;
  totalTransactions: number;
  averageTransactionValue: number;
  paymentMethodBreakdown: Record<string, number>;
  refundsCount: number;
  refundsValue: number;
}

export interface ShiftSummaryReportRecord {
  generatedAt: string;
  totalShiftCount: number;
  totalActiveHours: number;
  byRole: Record<string, number>;
  trackMarshallShiftCount: number;
  trackMarshallActiveHours: number;
  shifts: Array<{
    id: string;
    userId: string;
    role: string;
    startTime: string;
    endTime?: string;
    totalActiveHours?: number;
  }>;
  trackMarshallShifts: TrackMarshallShiftRecord[];
}

export interface AsquareCustomerLookupRecord {
  id: string;
  name: string;
  cell: string;
  email?: string;
  branchId?: string;
}

export interface HelicopterActivityRecord {
  id: string;
  name: string;
  amount: number;
  status: "Active" | "Inactive";
  createdAt: string;
  updatedAt: string;
}

export interface ActivityRecord {
  id: string;
  locationKey: BranchLocationKey;
  locationName?: string;
  name: string;
  type: string;
  durationMinutes: number;
  price: number;
  status: "Active" | "Inactive";
  isCombo?: boolean;
  activityIds?: string[];
  activityId?: string;
  activityName?: string;
  gameId?: string;
  gameName?: string;
  subTypeId?: string;
  subTypeName?: string;
  subGameId?: string;
  subGameName?: string;
  variantId?: string;
  variantName?: string;
  variantLabel?: string;
  imageUrl?: string;
  laps?: number;
  bookingName?: string;
  hierarchyPath?: string[];
  bookingMeta?: Record<string, unknown>;
  /** vendorId from the game's metadata — present only for vendor-owned games. */
  vendorId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityBookingRecord {
  id: string;
  customerName: string;
  phone: string;
  locationKey: BranchLocationKey;
  activityIds: string[];
  activityNames: string[];
  totalAmount: number;
  paymentLink: string;
  status: "Sent" | "Paid" | "Expired" | "Failed";
  sentBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface HelicopterPaymentRecord {
  id: string;
  customerName: string;
  phone: string;
  activityId: string;
  activityName: string;
  baseAmount: number;
  discountPercentage: number;
  finalAmount: number;
  status: "Sent" | "Paid" | "Failed";
  sentBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ContactRecord {
  id: string;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface TodoRecord {
  id: string;
  title: string;
  assignedTo: string;
  status: "Pending" | "Done";
  dueDate?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LeadListVM {
  state: AsyncViewState;
  leads: LeadRecord[];
  filter: {
    status?: LeadStatus;
    assignedTo?: string;
  };
}

export interface ShiftReportVM {
  state: AsyncViewState;
  shifts: Array<{
    id: string;
    userId: string;
    role: "Telecaller" | "Cashier" | "TrackMarshall";
    startTime: string;
    endTime?: string;
    totalActiveHours?: number;
  }>;
  filter: DateRangeFilter & {
    role?: Role;
    userId?: string;
    activeOnly?: boolean;
  };
}

export interface PosTransactionVM {
  state: AsyncViewState;
  items: Array<{ itemName: string; quantity: number; unitPrice: number }>;
  paymentMethod: PaymentMethod;
  discount: number;
  tax: number;
}

export interface TrackBoardVM {
  state: AsyncViewState;
  karts: KartRecord[];
  sessions: SessionRecord[];
  queue: QueueEntryRecord[];
  incidents: IncidentRecord[];
}

export interface TaskBoardVM {
  state: AsyncViewState;
  tasks: TaskRecord[];
  filter: {
    workspaceId?: string;
    assignedTo?: string;
    status?: TaskStatus;
    priority?: Priority;
  };
}

export interface FileLibraryVM {
  state: AsyncViewState;
  files: FileRecord[];
  filter: {
    workspaceId?: string;
    taskId?: string;
  };
}

export interface ReportVM {
  state: AsyncViewState;
  from?: string;
  to?: string;
}
