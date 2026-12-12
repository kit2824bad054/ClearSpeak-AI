import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  clearStoredAuth,
  getStoredToken,
  getStoredUser,
  getTokenExpiryMs,
  isTokenExpired,
  setStoredAuth,
} from "../utils/authToken";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(() =>
    getStoredToken() ? getStoredUser() : null
  );
  const [authLoading, setAuthLoading] = useState(() => Boolean(getStoredToken()));
  const [sessionMessage, setSessionMessage] = useState("");
  const expiryTimerRef = useRef(null);

  const clearExpiryTimer = () => {
    if (expiryTimerRef.current) {
      clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }
  };

  const logout = useCallback((reason = "") => {
    clearExpiryTimer();
    clearStoredAuth();
    setToken(null);
    setUser(null);
    setAuthLoading(false);
    setSessionMessage(reason);
  }, []);

  const login = useCallback((nextToken, nextUser) => {
    setStoredAuth(nextToken, nextUser);
    setToken(nextToken);
    setUser(nextUser);
    setSessionMessage("");
    setAuthLoading(false);
  }, []);

  // Automatically log the user out the moment their JWT expires
  useEffect(() => {
    clearExpiryTimer();
    if (!token) return;

    const expiryMs = getTokenExpiryMs(token);
    if (!expiryMs || expiryMs <= Date.now()) {
      logout("Your session has expired. Please log in again.");
      return;
    }

    const remainingMs = expiryMs - Date.now();
    // Cap setTimeout to 24h max safe 32-bit timer value
    const delay = Math.min(remainingMs, 2_147_483_647);
    expiryTimerRef.current = setTimeout(() => {
      logout("Your session has expired. Please log in again.");
    }, delay);

    return () => clearExpiryTimer();
  }, [token, logout]);

  // Verify existing stored token with GET /auth/me on initial mount
  useEffect(() => {
    let active = true;
    const existingToken = getStoredToken();

    if (!existingToken) {
      setAuthLoading(false);
      return;
    }

    fetch(`${API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${existingToken}` },
    })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          logout("Your session expired. Please log in again.");
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (data?.user) {
            setStoredAuth(existingToken, data.user);
            setUser(data.user);
          }
        }
      })
      .catch(() => {
        // Keep token if backend is temporarily offline; API requests will re-check
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });

    return () => {
      active = false;
    };
  }, [logout]);

  // Sync logout across browser tabs
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === "clearspeak-auth-token" && !event.newValue) {
        clearExpiryTimer();
        setToken(null);
        setUser(null);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Shared fetch helper that attaches the Bearer token and auto-logs out on expiry / 401
  const authFetch = useCallback(
    async (path, options = {}) => {
      const currentToken = getStoredToken();
      if (!currentToken || isTokenExpired(currentToken)) {
        logout("Your session has expired. Please log in again.");
        throw new Error("Session expired. Please log in again.");
      }

      const headers = new Headers(options.headers || {});
      headers.set("Authorization", `Bearer ${currentToken}`);

      const url = path.startsWith("http") ? path : `${API_BASE_URL}${path}`;
      const response = await fetch(url, { ...options, headers });

      if (response.status === 401) {
        const errData = await response.clone().json().catch(() => null);
        logout(
          errData?.detail || "Your session has expired. Please log in again."
        );
        throw new Error(
          errData?.detail || "Session expired. Please log in again."
        );
      }

      return response;
    },
    [logout]
  );

  return (
    <AuthContext.Provider
      value={{
        apiBaseUrl: API_BASE_URL,
        token,
        user,
        isAuthenticated: Boolean(token && !isTokenExpired(token)),
        authLoading,
        sessionMessage,
        clearSessionMessage: () => setSessionMessage(""),
        login,
        logout,
        authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider.");
  }
  return ctx;
}
