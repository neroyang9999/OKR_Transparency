"use client";

import { createContext, useContext } from "react";
import { SessionProvider } from "next-auth/react";

type AuthMode = "iap" | "authjs";

type AppIdentity = {
  mode: AuthMode;
  email?: string;
  preview?: boolean;
  localWorkspace?:boolean;
  engineering?: boolean;
};

const AppIdentityContext = createContext<AppIdentity>({ mode: "authjs" });

export function AuthProvider({
  children,
  mode,
  email,
  preview,
  engineering,
  localWorkspace
}: {
  children: React.ReactNode;
  mode: AuthMode;
  email?: string;
  preview?: boolean;
  engineering?: boolean;
  localWorkspace?:boolean;
}) {
  return (
    <AppIdentityContext.Provider value={{ mode, email, preview, engineering, localWorkspace }}>
      <SessionProvider>{children}</SessionProvider>
    </AppIdentityContext.Provider>
  );
}

export function useAppIdentity() {
  return useContext(AppIdentityContext);
}
