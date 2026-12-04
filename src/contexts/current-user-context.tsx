"use client";

import type { ProviderId } from "@/lib/auth-providers";
import type { SessionUser } from "@/lib/session";
import {
  createContext,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

export type CurrentUserContextValue = {
  user: SessionUser | null;
  /** Patch the user after a profile change (e.g. a new username). */
  setUser: Dispatch<SetStateAction<SessionUser | null>>;
  /** Sign-in providers configured for this deployment (Settings → Account). */
  enabledProviders: ProviderId[];
  /** A Blob store is configured: the upload entry points show (+ menu, drop, paste). */
  uploadsEnabled: boolean;
  /** Ideas (test version) is on for this user: the folder menu links it. */
  ideasEnabled: boolean;
};

export const CurrentUserContext = createContext<CurrentUserContextValue>({
  user: null,
  setUser: () => {},
  enabledProviders: [],
  uploadsEnabled: false,
  ideasEnabled: false,
});

/**
 * Provides the signed-in user resolved on the server, so client components
 * don't need a separate `get-session` request after hydration.
 */
export function CurrentUserProvider({
  user: initialUser,
  enabledProviders = [],
  uploadsEnabled = false,
  ideasEnabled = false,
  children,
}: {
  user: SessionUser | null;
  enabledProviders?: ProviderId[];
  uploadsEnabled?: boolean;
  ideasEnabled?: boolean;
  children: ReactNode;
}) {
  const [user, setUser] = useState(initialUser);
  return (
    <CurrentUserContext.Provider
      value={{ user, setUser, enabledProviders, uploadsEnabled, ideasEnabled }}
    >
      {children}
    </CurrentUserContext.Provider>
  );
}
