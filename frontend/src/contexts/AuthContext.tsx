import React, { createContext, useState, useEffect, useCallback } from "react";
import { fetchWithAuth } from "../lib/api";

const API = "/api";

interface User {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface OutletInfo {
  id: string;
  name: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  company: { id: string; name: string } | null;
  outlet: OutletInfo | null;
  outlets: OutletInfo[];
  selectedOutletId: string | null;
}

interface AuthContextValue extends AuthState {
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string, companyName?: string) => Promise<void>;
  logout: () => void;
  setOutlet: (outletId: string | null) => void;
  getHeaders: () => Record<string, string>;
}

const initialAuth: AuthState = {
  user: null,
  token: null,
  company: null,
  outlet: null,
  outlets: [],
  selectedOutletId: null,
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [auth, setAuth] = useState<AuthState>(initialAuth);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) {
      setLoading(false);
      return;
    }
    fetchWithAuth(`${API}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => {
        if (!r.ok) throw new Error("Session expired");
        return r.json();
      })
      .then((data) => {
        const savedId = localStorage.getItem("outletId");
        const outlet = data.outlet;
        const outlets = data.outlets ?? [];
        const validSaved = savedId && outlets.some((o: OutletInfo) => o.id === savedId);
        const selectedId = validSaved ? savedId : outlet?.id ?? outlets[0]?.id ?? null;
        const currentOutlet = outlets.find((o: OutletInfo) => o.id === selectedId) ?? outlet ?? outlets[0] ?? null;
        setAuth({
          user: data.user,
          token,
          company: data.company,
          outlet: currentOutlet,
          outlets,
          selectedOutletId: selectedId,
        });
      })
      .catch(() => {
        localStorage.removeItem("token");
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const res = await fetch(`${API}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Login failed");
    localStorage.setItem("token", data.token);
    setAuth({
      user: data.user,
      token: data.token,
      company: data.company,
      outlet: data.outlet,
      outlets: data.outlets ?? [],
      selectedOutletId: data.outlet?.id ?? data.outlets?.[0]?.id ?? null,
    });
  };

  const register = async (name: string, email: string, password: string, companyName?: string) => {
    const res = await fetch(`${API}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, companyName }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.errors?.[0]?.msg || data.error || "Registration failed");
    localStorage.setItem("token", data.token);
    setAuth({
      user: data.user,
      token: data.token,
      company: data.company,
      outlet: data.outlet,
      outlets: data.outlets ?? [],
      selectedOutletId: data.outlet?.id ?? data.outlets?.[0]?.id ?? null,
    });
  };

  const setOutlet = useCallback((outletId: string | null) => {
    if (outletId) localStorage.setItem("outletId", outletId);
    else localStorage.removeItem("outletId");
    setAuth((prev) => {
      const outlet = prev.outlets.find((o) => o.id === outletId) ?? null;
      return { ...prev, selectedOutletId: outletId, outlet };
    });
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("outletId");
    setAuth(initialAuth);
  }, []);

  const getHeaders = useCallback(() => {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${auth.token}`,
      "Content-Type": "application/json",
    };
    if (auth.selectedOutletId) headers["X-Outlet-Id"] = auth.selectedOutletId;
    return headers;
  }, [auth.token, auth.selectedOutletId]);

  const value: AuthContextValue = {
    ...auth,
    loading,
    login,
    register,
    logout,
    setOutlet,
    getHeaders,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
