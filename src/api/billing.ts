import { apiRequest } from "./client";
import { HelicopterActivityRecord, HelicopterPaymentRecord, TransactionRecord } from "./types";
import {
  createFirestoreBillingTransaction,
  getFirestoreBillingInvoice,
  getFirestoreBillingTransactionById,
  isFirestoreBillingActive,
  listFirestoreBillingTransactions,
  refundFirestoreBillingTransaction
} from "./billing-firestore";
import { buildFirestoreRevenueReport } from "./reports-firestore";

export const billingApi = {
  createTransaction(
    token: string,
    payload: {
      customerName: string;
      customerPhone: string;
      customerEmail?: string;
      leadId?: string;
      items: Array<{ itemName: string; quantity: number; unitPrice: number; gameId?: string; subGameId?: string; variantId?: string; vendorId?: string }>;
      discount?: number;
      gstPercent?: number;
      tax?: number;
      paymentMethod: "Cash" | "Card" | "UPI" | "Online";
      locationId?: string;
      vendorId?: string;
      gameId?: string;
      subGameId?: string;
      variantId?: string;
    }
  ): Promise<{ transaction: TransactionRecord }> {
    if (isFirestoreBillingActive()) {
      return createFirestoreBillingTransaction(token, payload).then((transaction) => ({ transaction }));
    }
    return apiRequest(
      "/billing/transactions",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  listTransactions(token: string): Promise<{ transactions: TransactionRecord[] }> {
    if (isFirestoreBillingActive()) {
      return listFirestoreBillingTransactions().then((transactions) => ({ transactions }));
    }
    return apiRequest<{ transactions: TransactionRecord[] }>("/billing/transactions", { method: "GET" }, { token });
  },
  getTransaction(token: string, transactionId: string): Promise<{ transaction: TransactionRecord }> {
    if (isFirestoreBillingActive()) {
      return getFirestoreBillingTransactionById(transactionId).then((transaction) => ({ transaction }));
    }
    return apiRequest(`/billing/transactions/${transactionId}`, { method: "GET" }, { token });
  },
  getInvoice(token: string, invoiceNumber: string): Promise<{ invoice: TransactionRecord }> {
    if (isFirestoreBillingActive()) {
      return getFirestoreBillingInvoice(invoiceNumber).then((invoice) => ({ invoice }));
    }
    return apiRequest(`/billing/invoices/${invoiceNumber}`, { method: "GET" }, { token });
  },
  refund(
    token: string,
    payload: { transactionId: string; refundAmount: number; reason: string }
  ): Promise<{ transaction: TransactionRecord }> {
    if (isFirestoreBillingActive()) {
      return refundFirestoreBillingTransaction(payload.transactionId, payload).then((transaction) => ({ transaction }));
    }
    return apiRequest(
      "/billing/refunds",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  revenueSummary(
    token: string,
    query?: { from?: string; to?: string }
  ): Promise<{
    summary: {
      totalRevenue: number;
      totalTransactions: number;
      averageTransactionValue: number;
      paymentMethodBreakdown: Record<string, number>;
      refundsCount: number;
      refundsValue: number;
    };
  }> {
    if (isFirestoreBillingActive()) {
      return buildFirestoreRevenueReport(query).then((report) => ({
        summary: {
          totalRevenue: report.totalRevenue,
          totalTransactions: report.totalTransactions,
          averageTransactionValue: report.averageTransactionValue,
          paymentMethodBreakdown: report.paymentMethodBreakdown,
          refundsCount: report.refundsCount,
          refundsValue: report.refundsValue
        }
      }));
    }
    const params = new URLSearchParams();
    if (query?.from) params.set("from", query.from);
    if (query?.to) params.set("to", query.to);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return apiRequest(`/billing/revenue/summary${suffix}`, { method: "GET" }, { token });
  },
  listHelicopterActivities(
    token: string,
    includeInactive = false
  ): Promise<{ activities: HelicopterActivityRecord[] }> {
    const suffix = includeInactive ? "?includeInactive=true" : "";
    return apiRequest(`/billing/helicopter/activities${suffix}`, { method: "GET" }, { token });
  },
  createHelicopterActivity(
    token: string,
    payload: { name: string; amount: number; status?: "Active" | "Inactive" }
  ): Promise<{ activity: HelicopterActivityRecord }> {
    return apiRequest(
      "/billing/helicopter/activities",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  updateHelicopterActivity(
    token: string,
    activityId: string,
    payload: Partial<{ name: string; amount: number; status: "Active" | "Inactive" }>
  ): Promise<{ activity: HelicopterActivityRecord }> {
    return apiRequest(
      `/billing/helicopter/activities/${activityId}`,
      {
        method: "PUT",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  listHelicopterPayments(
    token: string,
    query?: { limit?: number; cursor?: string }
  ): Promise<{ payments: HelicopterPaymentRecord[]; nextCursor?: string }> {
    const params = new URLSearchParams();
    if (typeof query?.limit === "number") params.set("limit", String(query.limit));
    if (query?.cursor) params.set("cursor", query.cursor);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return apiRequest(`/billing/helicopter/payments${suffix}`, { method: "GET" }, { token });
  },
  sendHelicopterPayment(
    token: string,
    payload: { customerName: string; phone: string; activityId: string; discountPercentage?: number }
  ): Promise<{ payment: HelicopterPaymentRecord }> {
    return apiRequest(
      "/billing/helicopter/payments/send",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  }
};
