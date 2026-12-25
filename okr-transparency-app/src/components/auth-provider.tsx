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
  /** Shows the way to the admin console. The console and its API check the role themselves. */
  admin?: boolean;
};

const AppIdentityContext = createContext<AppIdentity>({ mode: "authjs" });

export function AuthProvider({
  children,
  mode,
  email,
  preview,
  engineering,
  localWorkspace,
  admin
}: {
  children: React.ReactNode;
  mode: AuthMode;
  email?: string;
  preview?: boolean;
  engineering?: boolean;
  localWorkspace?:boolean;
  admin?: boolean;
}) {
  return (
    <AppIdentityContext.Provider value={{ mode, email, preview, engineering, localWorkspace, admin }}>
      <SessionProvider>{children}</SessionProvider>
    </AppIdentityContext.Provider>
  );
}

export function useAppIdentity() {
  return useContext(AppIdentityContext);
}
