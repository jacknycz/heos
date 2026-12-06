import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, setAuthToken } from "../api/client";
import { registerForPushNotifications } from "../lib/pushNotifications";

export type Role = "ADMIN" | "MANAGER" | "MECHANIC" | "DRIVER";
export type CurrentUser = {
  id: string;
  organizationId: string;
  organizationName?: string;
  name: string;
  email: string;
  role: Role;
  /** When this user agreed to chat and voice data going to OpenAI; null until they do. */
  aiConsentAt?: string | null;
};

/** The disclosure shown before any AI feature is used (App Store guideline 5.1.2). */
export const AI_DISCLOSURE =
  "The assistant and voice input use OpenAI. When you use them, your messages, voice recordings, and this machine's details and history are sent to OpenAI to generate a response.";

type AuthResponse = { token: string; user: Omit<CurrentUser, "organizationName"> };

const TOKEN_KEY = "heos.authToken";

type AuthContextValue = {
  user: CurrentUser | null;
  loading: boolean;
  /** A saved session exists but couldn't be checked (offline, timeout, server down). */
  restoreFailed: boolean;
  retryRestore: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  signupOrganization: (organizationName: string, name: string, email: string, password: string) => Promise<void>;
  acceptInvite: (code: string, name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Records permission to send chat/voice data to OpenAI. */
  grantAiConsent: () => Promise<void>;
  /** Permanently deletes the signed-in account, then signs out. Throws if the server refuses. */
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function afterAuth(res: AuthResponse) {
  await AsyncStorage.setItem(TOKEN_KEY, res.token);
  setAuthToken(res.token);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [restoreFailed, setRestoreFailed] = useState(false);

  useEffect(() => {
    (async () => {
      const token = await AsyncStorage.getItem(TOKEN_KEY);
      if (token) {
        setAuthToken(token);
        await restoreSession();
      }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Only a definite "this token is no good" (401/403) signs the user out. No signal, a timeout or
  // a server hiccup on launch used to wipe the saved session too, forcing a mechanic out in the
  // yard to log in again; now those leave the token in place and show a retry instead.
  async function restoreSession() {
    setRestoreFailed(false);
    try {
      setUser(await apiGet<CurrentUser>("/auth/me"));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await AsyncStorage.removeItem(TOKEN_KEY);
        setAuthToken(null);
      } else {
        setRestoreFailed(true);
      }
    }
  }

  async function retryRestore() {
    setLoading(true);
    await restoreSession();
    setLoading(false);
  }

  // Registers this device's push token whenever a user becomes signed in — covers login,
  // signup, invite-accept, and a restored session on app launch, all in one place. Depends on
  // user?.id specifically (not the whole user object) so re-fetching /auth/me — which returns a
  // new object with the same id — doesn't re-register the push token on every refresh.
  useEffect(() => {
    if (user) registerForPushNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  async function login(email: string, password: string) {
    const res = await apiPost<AuthResponse>("/auth/login", { email, password });
    await afterAuth(res);
    setUser(await apiGet<CurrentUser>("/auth/me"));
  }

  async function signupOrganization(organizationName: string, name: string, email: string, password: string) {
    const res = await apiPost<AuthResponse>("/auth/signup-organization", { organizationName, name, email, password });
    await afterAuth(res);
    setUser(await apiGet<CurrentUser>("/auth/me"));
  }

  async function acceptInvite(code: string, name: string, email: string, password: string) {
    const res = await apiPost<AuthResponse>("/auth/accept-invite", { code, name, email, password });
    await afterAuth(res);
    setUser(await apiGet<CurrentUser>("/auth/me"));
  }

  async function logout() {
    // Best-effort: clear this device's push token so a signed-out device doesn't keep getting
    // this account's milestone alerts. Must happen before the auth token is cleared below.
    try {
      await apiPatch("/users/me/push-token", { pushToken: null });
    } catch {
      // not worth blocking logout over
    }
    await clearSession();
  }

  async function clearSession() {
    await AsyncStorage.removeItem(TOKEN_KEY);
    setAuthToken(null);
    setUser(null);
    setRestoreFailed(false);
  }

  async function grantAiConsent() {
    const { aiConsentAt } = await apiPost<{ aiConsentAt: string }>("/users/me/ai-consent", {});
    setUser((current) => (current ? { ...current, aiConsentAt } : current));
  }

  // The server erases the account (and its push token) itself, and the old token stops working,
  // so this only has to forget the session locally afterwards.
  async function deleteAccount() {
    await apiDelete("/users/me");
    await clearSession();
  }

  return (
    <AuthContext.Provider
      value={{ user, loading, restoreFailed, retryRestore, login, signupOrganization, acceptInvite, logout, grantAiConsent, deleteAccount }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

// For shared UI that can also render outside AuthProvider, like the /design page, which
// App.tsx mounts before the provider. Null there.
export function useOptionalAuth() {
  return useContext(AuthContext);
}
