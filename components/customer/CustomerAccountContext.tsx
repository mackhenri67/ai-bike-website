"use client";

import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { isAdmin } from "@/lib/auth/roles";
import { getBrowserClient } from "@/lib/supabase/client";
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";

type CustomerAccount = {
  name: string;
  email: string;
};

type CustomerNotification = {
  id: string;
  section: "orders" | "events";
  notification_type: string;
  title: string;
  message: string;
  href: string;
  created_at: string;
  read_at: string | null;
};

type NotificationsResponse = {
  notifications?: CustomerNotification[];
  unreadCount?: number;
  unreadOrderCount?: number;
  unreadEventCount?: number;
};

type CustomerAccountContextValue = {
  account: CustomerAccount | null;
  authenticated: boolean;
  ready: boolean;
  notifications: CustomerNotification[];
  unreadNotificationCount: number;
  unreadOrderCount: number;
  unreadEventCount: number;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  markSectionNotificationsRead: (section: "orders" | "events") => Promise<void>;
};

type AccountMenuResponse = {
  name?: unknown;
  email?: unknown;
};

const CustomerAccountContext = createContext<CustomerAccountContextValue | null>(null);

/**
 * Keeps the signed-in customer's directory profile in the persistent app root.
 * The customers table is the single display-name source of truth. Auth metadata
 * is deliberately not used as a temporary name, because it may contain the
 * original signup name after the customer edits their profile.
 */
export function CustomerAccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<CustomerAccount | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [ready, setReady] = useState(false);
  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [unreadOrderCount, setUnreadOrderCount] = useState(0);
  const [unreadEventCount, setUnreadEventCount] = useState(0);
  const pathname = usePathname();
  const accountRef = useRef<CustomerAccount | null>(null);
  const lastUserIdRef = useRef<string | null | undefined>(undefined);
  const refreshAuthRef = useRef<(() => void) | null>(null);
  const previousPathRef = useRef(pathname);

  useEffect(() => {
    let active = true;
    let requestVersion = 0;

    const updateAccount = (next: CustomerAccount | null) => {
      accountRef.current = next;
      setAccount(next);
    };

    const loadAccount = async (user: User | null | undefined, forceRefresh = false) => {
      const userId = user?.id ?? null;
      if (!forceRefresh && lastUserIdRef.current === userId) {
        const isCustomer = Boolean(user?.email && !isAdmin(user));
        setAuthenticated(isCustomer);
        // If this is a duplicate initial-session notification, do not mark
        // the account ready before the first directory-name request finishes.
        if (!isCustomer || accountRef.current) setReady(true);
        return;
      }
      lastUserIdRef.current = userId;
      const request = ++requestVersion;

      if (!user?.email || isAdmin(user)) {
        updateAccount(null);
        setAuthenticated(false);
        setReady(true);
        return;
      }

      const email = user.email;
      const sameCustomer =
        accountRef.current?.email.toLowerCase() === email.toLowerCase();

      setAuthenticated(true);
      // Preserve an already-loaded directory name on token refresh. For a new
      // account, keep the name area blank until the canonical profile arrives.
      if (!sameCustomer) {
        updateAccount(null);
        setReady(false);
      }

      try {
        const response = await fetch("/api/customer/account-menu", {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error("Customer profile could not be loaded.");

        const payload = (await response.json()) as AccountMenuResponse;
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const resolvedEmail =
          typeof payload.email === "string" && payload.email.trim()
            ? payload.email.trim()
            : email;

        if (!name) throw new Error("Customer name is missing.");
        if (active && request === requestVersion) {
          updateAccount({ name, email: resolvedEmail });
          setReady(true);
        }
      } catch {
        if (active && request === requestVersion) {
          // Do not fall back to the potentially stale Auth full_name value.
          // A neutral label is preferable to showing the wrong customer name.
          if (!accountRef.current || accountRef.current.email.toLowerCase() !== email.toLowerCase()) {
            updateAccount({ name: "My Account", email });
          }
          setReady(true);
        }
      }
    };

    const handleProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ name?: unknown }>).detail;
      const name = typeof detail?.name === "string" ? detail.name.trim() : "";
      if (!name || !accountRef.current) return;

      // Invalidate any older fetch so it cannot overwrite the just-saved name.
      requestVersion += 1;
      updateAccount({ ...accountRef.current, name });
      setReady(true);
    };

    window.addEventListener("lnr:customer-profile-updated", handleProfileUpdated);

    let client: ReturnType<typeof getBrowserClient>;
    try {
      client = getBrowserClient();
    } catch {
      setAuthenticated(false);
      setReady(true);
      return () => {
        active = false;
        window.removeEventListener("lnr:customer-profile-updated", handleProfileUpdated);
      };
    }

    const refreshAuth = () => {
      void client.auth.getUser().then(({ data }: { data: { user: User | null } }) => {
        if (active) void loadAccount(data.user, true);
      }).catch(() => {
        if (active && !accountRef.current) setReady(true);
      });
    };
    refreshAuthRef.current = refreshAuth;
    refreshAuth();

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      if (!active) return;
      // Refreshing a token does not change the customer profile. Avoid an
      // unnecessary profile request while keeping the current name visible.
      if (event === "TOKEN_REFRESHED") return;
      void loadAccount(session?.user, event === "USER_UPDATED");
    });

    return () => {
      active = false;
      requestVersion += 1;
      refreshAuthRef.current = null;
      window.removeEventListener("lnr:customer-profile-updated", handleProfileUpdated);
      subscription.unsubscribe();
    };
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const response = await fetch("/api/customer/notifications", {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) return;
      const payload = (await response.json()) as NotificationsResponse;
      setNotifications(Array.isArray(payload.notifications) ? payload.notifications : []);
      setUnreadNotificationCount(
        Number.isFinite(payload.unreadCount) ? Math.max(0, Number(payload.unreadCount)) : 0,
      );
      setUnreadOrderCount(
        Number.isFinite(payload.unreadOrderCount) ? Math.max(0, Number(payload.unreadOrderCount)) : 0,
      );
      setUnreadEventCount(
        Number.isFinite(payload.unreadEventCount) ? Math.max(0, Number(payload.unreadEventCount)) : 0,
      );
    } catch {
      // Keep the last successfully loaded notification state during brief outages.
    }
  }, []);

  const markNotificationRead = useCallback(async (id: string) => {
    const notification = notifications.find((item) => item.id === id);
    if (!notification || notification.read_at) return;

    const readAt = new Date().toISOString();
    setNotifications((current) =>
      current.map((item) => item.id === id ? { ...item, read_at: readAt } : item),
    );
    setUnreadNotificationCount((count) => Math.max(0, count - 1));
    if (notification.section === "orders") {
      setUnreadOrderCount((count) => Math.max(0, count - 1));
    } else {
      setUnreadEventCount((count) => Math.max(0, count - 1));
    }

    try {
      const response = await fetch("/api/customer/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read", id }),
      });
      if (!response.ok) await refreshNotifications();
    } catch {
      await refreshNotifications();
    }
  }, [notifications, refreshNotifications]);

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((current) =>
      current.map((item) => item.read_at ? item : { ...item, read_at: new Date().toISOString() }),
    );
    setUnreadNotificationCount(0);
    setUnreadOrderCount(0);
    setUnreadEventCount(0);
    try {
      const response = await fetch("/api/customer/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read_all" }),
      });
      if (!response.ok) await refreshNotifications();
    } catch {
      await refreshNotifications();
    }
  }, [refreshNotifications]);

  const markSectionNotificationsRead = useCallback(async (section: "orders" | "events") => {
    const readAt = new Date().toISOString();
    setNotifications((current) =>
      current.map((item) =>
        item.section === section && !item.read_at ? { ...item, read_at: readAt } : item,
      ),
    );
    if (section === "orders") setUnreadOrderCount(0);
    else setUnreadEventCount(0);
    setUnreadNotificationCount((count) =>
      Math.max(0, count - notifications.filter((item) => item.section === section && !item.read_at).length),
    );

    try {
      const response = await fetch("/api/customer/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read_section", section }),
      });
      if (!response.ok) await refreshNotifications();
    } catch {
      await refreshNotifications();
    }
  }, [notifications, refreshNotifications]);

  useEffect(() => {
    if (!authenticated) {
      setNotifications([]);
      setUnreadNotificationCount(0);
      setUnreadOrderCount(0);
      setUnreadEventCount(0);
      return;
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refreshNotifications();
    };

    refreshWhenVisible();
    const interval = window.setInterval(refreshWhenVisible, 30000);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [authenticated, refreshNotifications]);

  // Login and logout are server actions in this app. Re-check the browser
  // session after route changes so a server-updated auth cookie is reflected
  // without remounting the account provider. An existing name stays visible
  // while the same account is refreshed.
  useEffect(() => {
    if (previousPathRef.current === pathname) return;
    previousPathRef.current = pathname;
    refreshAuthRef.current?.();
  }, [pathname]);

  const value = useMemo(
    () => ({
      account,
      authenticated,
      ready,
      notifications,
      unreadNotificationCount,
      unreadOrderCount,
      unreadEventCount,
      refreshNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      markSectionNotificationsRead,
    }),
    [
      account,
      authenticated,
      ready,
      notifications,
      unreadNotificationCount,
      unreadOrderCount,
      unreadEventCount,
      refreshNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      markSectionNotificationsRead,
    ],
  );

  return (
    <CustomerAccountContext.Provider value={value}>
      {children}
    </CustomerAccountContext.Provider>
  );
}

export function useCustomerAccount(): CustomerAccountContextValue {
  const value = useContext(CustomerAccountContext);
  if (!value) {
    throw new Error("useCustomerAccount must be used within CustomerAccountProvider.");
  }
  return value;
}
