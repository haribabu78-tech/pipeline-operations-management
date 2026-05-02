import { apiRequest } from "./client";
import {
  createFirestoreUser,
  deactivateFirestoreUser,
  deleteFirestoreUser,
  isFirestoreUsersActive,
  listFirestoreUsers,
  updateFirestoreUser
} from "./users-firestore";
import { UserRecord } from "./types";

export const usersApi = {
  list(
    token: string,
    query?: { role?: UserRecord["role"]; status?: "Active" | "Inactive"; q?: string }
  ): Promise<{ users: UserRecord[] }> {
    if (isFirestoreUsersActive()) {
      return listFirestoreUsers(query).then((users) => ({ users }));
    }

    const params = new URLSearchParams();
    if (query?.role) params.set("role", query.role);
    if (query?.status) params.set("status", query.status);
    if (query?.q) params.set("q", query.q);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<{ users: UserRecord[] }>(`/users${suffix}`, { method: "GET" }, { token });
  },
  create(
    token: string,
    payload: {
      name: string;
      username: string;
      email: string;
      phone: string;
      role: UserRecord["role"];
      workspaceIds?: string[];
      temporaryPassword: string;
    }
  ): Promise<{ user: UserRecord }> {
    if (isFirestoreUsersActive()) {
      return createFirestoreUser(payload, token).then((user) => ({ user }));
    }

    return apiRequest(
      "/users",
      {
        method: "POST",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  update(token: string, userId: string, payload: Partial<UserRecord>): Promise<{ user: UserRecord }> {
    if (isFirestoreUsersActive()) {
      return updateFirestoreUser(userId, payload).then((user) => ({ user }));
    }

    return apiRequest(
      `/users/${userId}`,
      {
        method: "PUT",
        body: JSON.stringify(payload)
      },
      { token }
    );
  },
  deactivate(token: string, userId: string): Promise<{ message: string }> {
    if (isFirestoreUsersActive()) {
      return deactivateFirestoreUser(userId).then(() => ({ message: "User deactivated." }));
    }

    return apiRequest(`/users/${userId}`, { method: "DELETE" }, { token });
  },
  delete(token: string, userId: string): Promise<{ message: string }> {
    if (isFirestoreUsersActive()) {
      return deleteFirestoreUser(userId).then(() => ({ message: "User deleted permanently." }));
    }

    return apiRequest(`/users/${userId}/permanent`, { method: "DELETE" }, { token });
  }
};
