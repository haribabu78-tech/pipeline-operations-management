import { apiRequest } from "./client";
import { AuditLogRecord } from "./types";

export const adminApi = {
  listAuditLogs(token: string, limit = 10): Promise<{ logs: AuditLogRecord[] }> {
    return apiRequest<{ logs: AuditLogRecord[] }>(`/admin/audit-logs?limit=${limit}`, { method: "GET" }, { token });
  }
};

