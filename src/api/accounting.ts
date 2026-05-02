/**
 * Accounting API facade.
 * Always uses Firestore — there is no HTTP/mock fallback for accounting data.
 */

import {
  generateFirestoreWeeklyInvoices,
  getFirestoreVendorSettlements,
  listAccountingTransactions,
  listFirestoreCompanyInvoices,
  listFirestoreLedgerEntries,
  listFirestoreVendorInvoices,
  lockFirestoreCompanyInvoice,
  lockFirestoreVendorInvoice,
  VendorSettlementSummary
} from "./accounting-firestore";
import { CompanyInvoice, TransactionRecord, VendorInvoice, VendorLedgerEntry } from "./types";

export const accountingApi = {
  /** All ledger entries. Vendors see only their own. */
  listLedger(vendorId?: string): Promise<VendorLedgerEntry[]> {
    return listFirestoreLedgerEntries(vendorId);
  },

  /** All billing transactions (read-only view). Vendors see only their own. */
  listTransactions(vendorId?: string): Promise<TransactionRecord[]> {
    return listAccountingTransactions(vendorId);
  },

  /** All vendor invoices. Vendors see only their own. */
  listVendorInvoices(vendorId?: string): Promise<VendorInvoice[]> {
    return listFirestoreVendorInvoices(vendorId);
  },

  /** All company invoices (Owner/Admin only). */
  listCompanyInvoices(): Promise<CompanyInvoice[]> {
    return listFirestoreCompanyInvoices();
  },

  /**
   * Generate (or refresh) weekly invoices for the given date (defaults to today).
   * Locked invoices are preserved automatically.
   */
  generateWeeklyInvoices(forDate?: Date): Promise<{ vendorInvoices: VendorInvoice[]; companyInvoice: CompanyInvoice }> {
    return generateFirestoreWeeklyInvoices(forDate);
  },

  lockVendorInvoice(invoiceId: string): Promise<void> {
    return lockFirestoreVendorInvoice(invoiceId);
  },

  lockCompanyInvoice(invoiceId: string): Promise<void> {
    return lockFirestoreCompanyInvoice(invoiceId);
  },

  /** Settlement summary per vendor (Owner/Admin only). */
  getSettlements(): Promise<VendorSettlementSummary[]> {
    return getFirestoreVendorSettlements();
  }
};
