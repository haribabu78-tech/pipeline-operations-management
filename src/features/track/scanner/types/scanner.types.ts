import { Timestamp } from "firebase/firestore";

export type ScannerLocation = "Visakhapatnam" | "Kakinada" | "Rajahmundry";

export const SCANNER_LOCATIONS: ScannerLocation[] = ["Visakhapatnam", "Kakinada", "Rajahmundry"];

export const SCANNER_LOCATION_DOC_IDS: Record<ScannerLocation, string> = {
  Visakhapatnam: "visakhapatnam",
  Kakinada: "kakinada",
  Rajahmundry: "rajahmundry"
};

/** Maps scanner locations to Firestore branchId values (0 = Vizag, 1 = Kakinada, 2 = Rajahmundry). */
export const SCANNER_LOCATION_BRANCH_IDS: Record<ScannerLocation, string> = {
  Visakhapatnam: "0",
  Kakinada: "1",
  Rajahmundry: "2"
};

export interface ShiftVerificationPhotos {
  selfie: string;
  track: string;
  kart: string;
}

export interface ShiftParticipant {
  userId: string;
  userName: string;
  role: string;
  joinedAt: string;
}

export interface Shift {
  id: string;
  location: ScannerLocation;
  startedBy: string;
  startedByUid: string;
  startedAt: string;
  shiftDate: string;
  active: boolean;
  endedAt?: string;
  endedBy?: string;
  autoClosed?: boolean;
  verificationPhotos?: ShiftVerificationPhotos;
  participants?: ShiftParticipant[];
}

export interface ScanSerialItem {
  serialId: string;
  itemName: string;
  unitPrice: number;
  status: "valid" | "used";
  usedAt?: string;
  usedBy?: string;
}

export interface BillLookupResult {
  billingId: string;
  customerName?: string;
  invoiceNumber?: string;
  serials: ScanSerialItem[];
}

export interface ScanHistoryRecord {
  id?: string;
  billingId: string;
  location: string;
  scannedBy: string;
  shiftStartedBy: string;
  serials: string[];
  status: "pending" | "completed";
  createdAt?: Timestamp | { toDate: () => Date } | null;
  verifiedAt?: Timestamp | { toDate: () => Date } | null;
  verifiedBy?: string;
}
