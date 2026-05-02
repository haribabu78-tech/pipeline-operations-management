import { createContext, ReactNode, useContext, useMemo, useState } from "react";
import { authApi } from "../../api/auth";
import { LoginResponse } from "../../api/types";

const STORAGE_KEY = "pipeline-auth";

interface AuthContextValue {
  session: LoginResponse | null;
  initialized: boolean;
  isAuthenticated: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateSessionUser: (updates: Partial<LoginResponse["user"]>) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const loadStoredSession = (): LoginResponse | null => {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as LoginResponse;
  } catch {
    localStorage.removeItem(STORAGE_KEY);
    return null;
  }
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [session, setSession] = useState<LoginResponse | null>(() => loadStoredSession());
  const [initialized] = useState(true);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      initialized,
      isAuthenticated: Boolean(session?.token),
      login: async (identifier: string, password: string) => {
        const nextSession = await authApi.login(identifier, password);
        setSession(nextSession);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
      },
      logout: async () => {
        if (session?.token) {
          await authApi.logout(session.token).catch(() => undefined);
        }
        setSession(null);
        localStorage.removeItem(STORAGE_KEY);
      },
      updateSessionUser: (updates: Partial<LoginResponse["user"]>) => {
        setSession((current) => {
          if (!current) {
            return current;
          }
          const nextSession = {
            ...current,
            user: {
              ...current.user,
              ...updates
            }
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
          return nextSession;
        });
      }
    }),
    [initialized, session]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
};

