"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import styles from "@/app/events/events.module.css";

export type EventListingItem = {
  id: string;
  slug: string;
  title: string;
  category: string;
  location: string;
  eventDate: string;
  bannerImageUrl: string | null;
  startingPrice: number;
  regularStartingPrice: number;
  hasEarlyBird: boolean;
  capacity: number;
  slotsBooked: number;
  registrationOpen: boolean;
};

type SortMode = "soonest" | "latest" | "price-low" | "price-high" | "name";

function dateParts(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { month: "TBA", day: "—", full: "Date to be announced" };
  return {
    month: date.toLocaleDateString("en-PH", { month: "short", timeZone: "Asia/Manila" }).toUpperCase(),
    day: date.toLocaleDateString("en-PH", { day: "2-digit", timeZone: "Asia/Manila" }),
    full: date.toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Manila" }),
  };
}

function money(value: number) {
  if (value <= 0) return "Free";
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

export default function EventsExplorer({ events, showAll }: { events: EventListingItem[]; showAll: boolean }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<SortMode>("soonest");

  const categories = useMemo(
    () => [...new Set(events.map((event) => event.category.trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b)),
    [events],
  );

  const filteredEvents = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    const filtered = events.filter((event) => {
      const matchesCategory = category === "all" || event.category === category;
      const matchesQuery = !term || [event.title, event.category, event.location]
        .some((value) => value.toLocaleLowerCase().includes(term));
      return matchesCategory && matchesQuery;
    });

    return [...filtered].sort((a, b) => {
      if (sort === "latest") return new Date(b.eventDate).getTime() - new Date(a.eventDate).getTime();
      if (sort === "price-low") return a.startingPrice - b.startingPrice;
      if (sort === "price-high") return b.startingPrice - a.startingPrice;
      if (sort === "name") return a.title.localeCompare(b.title);
      return new Date(a.eventDate).getTime() - new Date(b.eventDate).getTime();
    });
  }, [events, query, category, sort]);

  const hasFilters = Boolean(query.trim()) || category !== "all";
  const clearFilters = () => {
    setQuery("");
    setCategory("all");
    setSort("soonest");
  };

  return (
    <section className={styles.explorer} aria-label="Browse cycling events">
      <div className={styles.explorerHeading}>
        <div>
          <p className={styles.sectionEyebrow}>{showAll ? "LNR EVENT ARCHIVE" : "FIND YOUR NEXT RIDE"}</p>
          <h2>{showAll ? "Explore all events" : "Upcoming rides and races"}</h2>
          <p>{showAll ? "Browse published events and revisit their details." : "Find an event that matches your ride and schedule."}</p>
        </div>
        <span className={styles.resultCount}>{filteredEvents.length} {filteredEvents.length === 1 ? "event" : "events"}</span>
      </div>

      <div className={styles.toolbar}>
        <label className={styles.searchBox}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          <span className={styles.visuallyHidden}>Search events</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by event, location or category"
          />
        </label>
        <label className={styles.selectField}>
          <span>Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="all">All categories</option>
            {categories.map((item) => <option value={item} key={item}>{item}</option>)}
          </select>
        </label>
        <label className={styles.selectField}>
          <span>Sort by</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as SortMode)}>
            <option value="soonest">Date: soonest first</option>
            <option value="latest">Date: latest first</option>
            <option value="price-low">Price: low to high</option>
            <option value="price-high">Price: high to low</option>
            <option value="name">Event name</option>
          </select>
        </label>
      </div>

      {filteredEvents.length ? (
        <ul className={styles.grid}>
          {filteredEvents.map((event) => {
            const bookedOut = event.capacity > 0 && event.slotsBooked >= event.capacity;
            const isOpen = event.registrationOpen && !bookedOut;
            const remaining = event.capacity > 0 ? Math.max(0, event.capacity - event.slotsBooked) : null;
            const date = dateParts(event.eventDate);
            const statusLabel = !event.registrationOpen ? "Registration closed" : bookedOut ? "Fully booked" : "Registration open";

            return (
              <li key={event.id}>
                <Link href={`/events/${event.slug}`} className={styles.card} aria-label={`View ${event.title} event details`}>
                  <div className={styles.imageWrap}>
                    {event.bannerImageUrl ? (
                      <img src={event.bannerImageUrl} alt="" className={styles.image} loading="lazy" />
                    ) : (
                      <div className={styles.imageFallback}><span>LNR</span><small>CYCLE CENTER</small></div>
                    )}
                    <span className={styles.category}>{event.category}</span>
                    <span className={`${styles.status} ${isOpen ? styles.open : bookedOut ? styles.full : styles.closed}`}>{statusLabel}</span>
                    <span className={styles.dateBadge}><strong>{date.day}</strong><small>{date.month}</small></span>
                  </div>
                  <div className={styles.body}>
                    <h3 className={styles.cardTitle}>{event.title}</h3>
                    <div className={styles.cardMeta}>
                      <span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>{date.full}</span>
                      <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>{event.location}</span>
                    </div>
                    <div className={styles.cardBottom}>
                      <div className={styles.cardPrice}>
                        <small>{event.hasEarlyBird ? "EARLY-BIRD PRICE FROM" : "REGISTRATION FROM"}</small>
                        {event.hasEarlyBird ? <span className={styles.originalPrice}>{money(event.regularStartingPrice)}</span> : null}
                        <strong>{money(event.startingPrice)}</strong>
                      </div>
                      <span className={styles.viewEvent}>View event <span aria-hidden="true">→</span></span>
                    </div>
                    <div className={styles.capacityRow}>
                      {remaining === null ? (
                        <span>Unlimited slots</span>
                      ) : (
                        <>
                          <span>{remaining > 0 ? `${remaining.toLocaleString("en-PH")} slots left` : "No slots remaining"}</span>
                          <span>{event.slotsBooked.toLocaleString("en-PH")} / {event.capacity.toLocaleString("en-PH")} booked</span>
                        </>
                      )}
                    </div>
                    {remaining !== null ? (
                      <div className={styles.capacityTrack} aria-label={`${event.slotsBooked} of ${event.capacity} slots booked`}>
                        <span style={{ width: `${Math.min(100, Math.max(0, event.capacity > 0 ? event.slotsBooked / event.capacity * 100 : 0))}%` }} />
                      </div>
                    ) : null}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={styles.emptyState}>
          <span className={styles.emptyIcon} aria-hidden="true">⌕</span>
          <h3>{events.length ? "No events match your filters" : showAll ? "No published events yet" : "No upcoming events right now"}</h3>
          <p>{events.length ? "Try another search or category to find an event." : showAll ? "Published events will appear here when they are available." : "There are no events currently open for registration. You can still browse previously published events."}</p>
          {hasFilters ? <button type="button" onClick={clearFilters}>Clear filters</button> : !showAll ? <Link className={styles.emptyLink} href="/events?view=all">Browse all events <span aria-hidden="true">→</span></Link> : null}
        </div>
      )}
    </section>
  );
}
