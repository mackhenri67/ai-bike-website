"use client";

import { useEffect, useState } from "react";
import styles from "./DashboardSectionNavigation.module.css";

const DASHBOARD_SECTIONS = [
  { id: "dashboard-overview", label: "At a Glance" },
  { id: "dashboard-priority-actions", label: "Priority Actions" },
  { id: "dashboard-upcoming-event-capacity", label: "Upcoming Event Capacity" },
  { id: "dashboard-insights-performance", label: "Insights & Performance" },
  { id: "dashboard-sales-breakdown", label: "Sales Breakdown" },
  { id: "dashboard-product-inventory", label: "Product & Inventory" },
  { id: "dashboard-event-performance", label: "Event Performance" },
  { id: "dashboard-revenue-analytics", label: "Revenue Analytics" },
  { id: "dashboard-recommended-decisions", label: "Recommended Decisions" },
] as const;

export default function DashboardSectionNavigation() {
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    const updateVisibility = () => setShowBackToTop(window.scrollY > 360);
    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, []);

  const jumpToSection = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    const target = document.getElementById(id);
    if (!target) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    window.history.replaceState(null, "", "#" + id);
  };

  const backToTop = () => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  };

  return (
    <>
      <nav className={styles.navigation} aria-label="Dashboard section navigation">
        <span className={styles.navigationLabel}>Jump to section</span>
        <div className={styles.navigationItems}>
          {DASHBOARD_SECTIONS.map((section) => (
            <a
              key={section.id}
              className={styles.navigationLink}
              href={"#" + section.id}
              onClick={(event) => jumpToSection(event, section.id)}
            >
              {section.label}
              <span className={styles.navigationArrow} aria-hidden="true">↓</span>
            </a>
          ))}
        </div>
      </nav>

      {showBackToTop ? (
        <button
          type="button"
          className={styles.backToTop}
          onClick={backToTop}
          aria-label="Back to top of dashboard"
          title="Back to top"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5M6 11l6-6 6 6" />
          </svg>
        </button>
      ) : null}
    </>
  );
}
