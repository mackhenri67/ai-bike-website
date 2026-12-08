"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { recordStaffPageViewAction } from "@/app/admin/(shell)/staff-activity-actions";

export default function StaffActivityTracker() {
  const pathname = usePathname();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    if (!pathname || pathname === lastPath.current) return;
    lastPath.current = pathname;
    void recordStaffPageViewAction(pathname).catch(() => {
      // A failed activity write should not disrupt admin navigation.
    });
  }, [pathname]);

  return null;
}
