"use client";

import { createContext, useContext } from "react";
import { SessionProvider } from "next-auth/react";

type AuthMode = "iap" | "authjs";

type AppIdentity = {
  mode: AuthMode;
  email?: string;
  preview?: boolean;
  engineering?: boolean;
};

const AppIdentityContext = createContext<AppIdentity>({ mode: "authjs" });

export function AuthProvider({
  children,
  mode,
  email,
  preview,
  engineering
}: {
  children: React.ReactNode;
  mode: AuthMode;
  email?: string;
  preview?: boolean;
  engineering?: boolean;
}) {
  return (
    <AppIdentityContext.Provider value={{ mode, email, preview, engineering }}>
      <SessionProvider>{children}</SessionProvider>
    </AppIdentityContext.Provider>
  );
}

export function useAppIdentity() {
  return useContext(AppIdentityContext);
}
