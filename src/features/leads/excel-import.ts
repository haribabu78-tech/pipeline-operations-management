import { LeadImportDraft, LeadImportSkippedRow, UserRecord } from "../../api/types";

const RESERVED_UNASSIGNED_TABS = new Set(["unassigned", "pool", "leadpool", "general", "all"]);

const NAME_HEADERS = ["customername", "name", "leadname", "customer", "customerfullname", "fullname"];
const PHONE_HEADERS = ["customerphone", "customerphonenumber", "phone", "phonenumber", "mobile", "mobilenumber", "contact", "contactnumber", "number", "whatsapp"];
const EMAIL_HEADERS = ["customeremail", "email", "mail"];
const SOURCE_HEADERS = ["source", "leadsource", "campaign"];
const ASSIGNED_TO_HEADERS = ["assignedto", "telecaller", "telecallerid", "telecalleremail", "telecallername", "agent"];

const normalize = (value: string): string => value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

const asString = (value: unknown): string => String(value ?? "").trim();

const isRowEmpty = (cells: unknown[]): boolean => cells.every((cell) => asString(cell) === "");

const buildHeaderMap = (headers: unknown[]): Map<string, number> => {
  const map = new Map<string, number>();
  headers.forEach((item, index) => {
    const key = normalize(asString(item));
    if (key && !map.has(key)) {
      map.set(key, index);
    }
  });
  return map;
};

const getFirstByAliases = (row: unknown[], headerMap: Map<string, number>, aliases: string[]): string => {
  for (const alias of aliases) {
    const index = headerMap.get(alias);
    if (typeof index === "number") {
      return asString(row[index]);
    }
  }
  return "";
};

const buildTelecallerLookup = (users: UserRecord[]): Map<string, string> => {
  const lookup = new Map<string, string>();
  for (const user of users) {
    if (user.role !== "Telecaller" || !user.isActive) {
      continue;
    }
    const keys = [user.id, user.name, user.email, user.phone].map((item) => normalize(String(item ?? ""))).filter(Boolean);
    for (const key of keys) {
      lookup.set(key, user.id);
    }
  }
  return lookup;
};

const resolveAssigneeFromTab = (sheetName: string, telecallerLookup: Map<string, string>): string | null => {
  const normalizedSheetName = normalize(sheetName);
  if (!normalizedSheetName || RESERVED_UNASSIGNED_TABS.has(normalizedSheetName)) {
    return null;
  }
  return telecallerLookup.get(normalizedSheetName) ?? null;
};

export const parseLeadWorkbookFile = async (
  file: File,
  telecallers: UserRecord[]
): Promise<{
  rows: LeadImportDraft[];
  skippedRows: LeadImportSkippedRow[];
}> => {
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());

  const telecallerLookup = buildTelecallerLookup(telecallers);
  const rows: LeadImportDraft[] = [];
  const skippedRows: LeadImportSkippedRow[] = [];

  for (const worksheet of workbook.worksheets) {
    const sheetName = worksheet.name;
    const headerRow = (worksheet.getRow(1).values as unknown[]).slice(1);
    if (headerRow.length === 0) {
      continue;
    }
    if (isRowEmpty(headerRow)) {
      continue;
    }

    const headerMap = buildHeaderMap(headerRow);
    const defaultAssigneeFromTab = resolveAssigneeFromTab(sheetName, telecallerLookup);
    const tabRequiresAssignee = !RESERVED_UNASSIGNED_TABS.has(normalize(sheetName));

    worksheet.eachRow({ includeEmpty: false }, (worksheetRow, rowNumber) => {
      if (rowNumber === 1) {
        return;
      }

      const row = (worksheetRow.values as unknown[]).slice(1);

      if (isRowEmpty(row)) {
        return;
      }

      const customerName = getFirstByAliases(row, headerMap, NAME_HEADERS);
      const customerPhone = getFirstByAliases(row, headerMap, PHONE_HEADERS);
      const customerEmail = getFirstByAliases(row, headerMap, EMAIL_HEADERS);
      const source = getFirstByAliases(row, headerMap, SOURCE_HEADERS);
      const assignedRaw = getFirstByAliases(row, headerMap, ASSIGNED_TO_HEADERS);

      if (!customerName) {
        skippedRows.push({ sheetName, rowNumber, reason: "Missing customer name." });
        return;
      }
      if (!customerPhone) {
        skippedRows.push({ sheetName, rowNumber, reason: "Missing customer phone." });
        return;
      }

      let assignedTo: string | undefined;
      if (assignedRaw) {
        const resolved = telecallerLookup.get(normalize(assignedRaw));
        if (!resolved) {
          skippedRows.push({
            sheetName,
            rowNumber,
            reason: `Telecaller "${assignedRaw}" not found in user list.`
          });
          return;
        }
        assignedTo = resolved;
      } else if (defaultAssigneeFromTab) {
        assignedTo = defaultAssigneeFromTab;
      } else if (tabRequiresAssignee) {
        skippedRows.push({
          sheetName,
          rowNumber,
          reason: `Tab "${sheetName}" does not match any telecaller.`
        });
        return;
      }

      rows.push({
        customerName,
        customerPhone,
        customerEmail: customerEmail || undefined,
        source: source || `Excel:${sheetName}`,
        assignedTo,
        sheetName,
        rowNumber
      });
    });
  }

  return { rows, skippedRows };
};
