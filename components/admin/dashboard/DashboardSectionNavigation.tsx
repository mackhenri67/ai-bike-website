"use client";

import { useEffect, useState } from "react";
import styles from "./DashboardSectionNavigation.module.css";

export default function DashboardSectionNavigation() {
  const [showBackToTop, setShowBackToTop] = useState(false);

  useEffect(() => {
    const updateVisibility = () => {
      setShowBackToTop(window.scrollY > 360);
    };

    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, []);

  const backToTop = () => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  };

  return (
    <>
      <nav className={styles.navigation} aria-label="Dashboard section navigation">
        <span className={styles.navigationLabel}>Jump to</span>
        <a className={styles.navigationLink} href="#dashboard-revenue-analytics">
          Revenue Analytics <span className={styles.navigationArrow} aria-hidden="true">↓</span>
        </a>
        <a className={styles.navigationLink} href="#dashboard-recommended-decisions">
          Recommended Decisions <span className={styles.navigationArrow} aria-hidden="true">↓</span>
        </a>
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
