import { apiRequest } from "./client";
import { loginWithFirestoreAuth, logoutFirestoreAuth, resetFirestoreAuthPassword } from "./auth-firestore";
import { LoginResponse } from "./types";
import { isFirestoreUsersActive } from "./users-firestore";

export const authApi = {
  login(identifier: string, password: string): Promise<LoginResponse> {
    if (isFirestoreUsersActive()) {
      return loginWithFirestoreAuth(identifier, password);
    }

    const normalizedIdentifier = identifier.trim();
    return apiRequest<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: normalizedIdentifier,
        userId: normalizedIdentifier,
        password
      })
    });
  },
  logout(token: string): Promise<{ message: string }> {
    if (isFirestoreUsersActive()) {
      return logoutFirestoreAuth();
    }

    return apiRequest<{ message: string }>("/auth/logout", { method: "POST" }, { token });
  },
  resetPassword(token: string, oldPassword: string, newPassword: string): Promise<{ message: string }> {
    if (isFirestoreUsersActive()) {
      return resetFirestoreAuthPassword(token, oldPassword, newPassword);
    }

    return apiRequest<{ message: string }>(
      "/auth/reset-password",
      {
        method: "POST",
        body: JSON.stringify({ oldPassword, newPassword })
      },
      { token }
    );
  }
};
