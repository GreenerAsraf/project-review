"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { User, apiRequest } from "@/lib/api";
import { useRouter } from "next/navigation";

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (token: string, user: User) => void;
  logout: () => void;
  updateUser: (updatedFields: Partial<User>) => void;
  refreshUser: () => Promise<User | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    let active = true;
    const savedToken =
      typeof window !== "undefined" ? localStorage.getItem("token") : null;

    if (!savedToken) {
      Promise.resolve().then(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }

    apiRequest<{ user: User }>("/auth/me")
      .then((res) => {
        if (!active) return;
        setToken(savedToken);
        setUser(res.user);
      })
      .catch(() => {
        if (!active) return;
        localStorage.removeItem("token");
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    (newToken: string, newUser: User) => {
      localStorage.setItem("token", newToken);
      setToken(newToken);
      setUser(newUser);
      if (newUser.role === "MENTOR") {
        router.push("/mentor");
      } else {
        router.push("/student");
      }
    },
    [router]
  );

  const logout = useCallback(() => {
    localStorage.removeItem("token");
    setToken(null);
    setUser(null);
    router.push("/login");
  }, [router]);

  const updateUser = useCallback((updatedFields: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...updatedFields } : null));
  }, []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    const currentToken =
      typeof window !== "undefined" ? localStorage.getItem("token") : null;
    if (!currentToken) {
      setUser(null);
      setToken(null);
      return null;
    }

    const res = await apiRequest<{ user: User }>("/auth/me");
    setToken(currentToken);
    setUser(res.user);
    return res.user;
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, token, loading, login, logout, updateUser, refreshUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
