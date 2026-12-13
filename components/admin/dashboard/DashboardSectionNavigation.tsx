"use client";

import { useEffect, useState, type ReactNode } from "react";
import styles from "./DashboardSectionNavigation.module.css";

type DashboardSection = {
  id: string;
  label: string;
  content: ReactNode;
};

export default function DashboardSectionNavigation({
  sections,
}: {
  sections: DashboardSection[];
}) {
  const [activeSectionId, setActiveSectionId] = useState(
    sections[0]?.id ?? "",
  );
  const [showBackToTop, setShowBackToTop] = useState(false);
  const activeSection = sections.find((section) => section.id === activeSectionId) ?? sections[0];

  useEffect(() => {
    const updateVisibility = () => setShowBackToTop(window.scrollY > 360);
    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, []);

  const backToTop = () => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  };

  const selectSection = (id: string) => {
    setActiveSectionId(id);
    window.history.replaceState(null, "", window.location.pathname + window.location.search + "#" + id);
  };

  if (!activeSection) return null;

  return (
    <>
      <div className={styles.navigation}>
        <div className={styles.navigationHeader}>
          <span className={styles.navigationLabel}>Dashboard sections</span>
          <span className={styles.navigationHint}>Choose a section to view</span>
        </div>
        <div className={styles.navigationItems} role="tablist" aria-label="Dashboard sections">
          {sections.map((section) => (
            <button
              key={section.id}
              type="button"
              role="tab"
              id={section.id + "-tab"}
              aria-selected={activeSection.id === section.id}
              aria-controls="dashboard-active-panel"
              className={activeSection.id === section.id
                ? `${styles.navigationLink} ${styles.navigationLinkActive}`
                : styles.navigationLink}
              onClick={() => selectSection(section.id)}
            >
              {section.label}
            </button>
          ))}
        </div>
      </div>

      <section
        id="dashboard-active-panel"
        className={styles.activePanel}
        role="tabpanel"
        aria-labelledby={activeSection.id + "-tab"}
      >
        <div id={activeSection.id}>{activeSection.content}</div>
      </section>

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
