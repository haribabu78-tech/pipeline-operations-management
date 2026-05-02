import { UserRecord } from "./types";
import { getFirestoreUserAuthById, isFirestoreUsersActive } from "./users-firestore";

const SESSION_TOKEN_PATTERN = /^mock-(.+)$/;

export const parseSessionUserId = (token: string): string | null => {
  const match = SESSION_TOKEN_PATTERN.exec(String(token ?? "").trim());
  return match?.[1] ?? null;
};

export const isPrivilegedRole = (role: UserRecord["role"]): boolean => role === "Owner" || role === "Admin";

export const getFirestoreSessionUser = async (token: string): Promise<UserRecord> => {
  if (!isFirestoreUsersActive()) {
    throw new Error("Firestore users is not configured.");
  }

  const userId = parseSessionUserId(token);
  if (!userId) {
    throw new Error("Unauthorized");
  }

  const authRecord = await getFirestoreUserAuthById(userId);
  if (!authRecord || !authRecord.user.isActive) {
    throw new Error("Unauthorized");
  }

  return authRecord.user;
};
