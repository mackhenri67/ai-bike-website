"use client";

import Link from "next/link";
import { Fragment, useMemo, useState, type KeyboardEvent } from "react";
import { ChevronDownIcon, SearchIcon } from "@/components/customer/icons";
import styles from "@/app/events/events.module.css";
import productStyles from "@/components/customer/BikeEquipment/BikeEquipment.module.css";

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

type SortMode = "soonest" | "latest" | "price-low" | "price-high" | "name-asc" | "name-desc";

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
  const [filterOpen, setFilterOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<SortMode>("soonest");

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const event of events) {
      const name = event.category.trim();
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, count]) => ({ name, count }));
  }, [events]);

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
      if (sort === "name-asc") return a.title.localeCompare(b.title);
      if (sort === "name-desc") return b.title.localeCompare(a.title);
      return new Date(a.eventDate).getTime() - new Date(b.eventDate).getTime();
    });
  }, [events, query, category, sort]);

  const hasFilters = Boolean(query.trim()) || category !== "all";
  const clearFilters = () => {
    setQuery("");
    setCategory("all");
    setSort("soonest");
  };

  const handleCategoryKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, value: string) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setCategory(value);
    }
  };

  const countLabel = `${filteredEvents.length} ${filteredEvents.length === 1 ? "event" : "events"}`;

  return (
    <section className={styles.explorer} aria-label="Browse cycling events">
      <div className={productStyles.toolbar}>
        <button
          type="button"
          className={productStyles.filterToggle}
          onClick={() => setFilterOpen((open) => !open)}
          aria-expanded={filterOpen}
          aria-controls="event-category-filters"
        >
          Filter
          <ChevronDownIcon
            size={14}
            className={filterOpen ? productStyles.chevronOpen : productStyles.chevron}
          />
        </button>

        <form className={productStyles.searchForm} role="search" onSubmit={(event) => event.preventDefault()}>
          <SearchIcon size={16} className={productStyles.searchIcon} />
          <input
            type="text"
            className={productStyles.searchInput}
            placeholder="Search events ..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search events"
          />
        </form>

        <label className={productStyles.sortLabel}>
          <span className={productStyles.sortLabelText}>Sort</span>
          <select
            className={productStyles.sortSelect}
            value={sort}
            onChange={(event) => setSort(event.target.value as SortMode)}
          >
            <option value="soonest">Date: soonest first</option>
            <option value="latest">Date: latest first</option>
            <option value="price-low">Registration fee: low to high</option>
            <option value="price-high">Registration fee: high to low</option>
            <option value="name-asc">Event name: A–Z</option>
            <option value="name-desc">Event name: Z–A</option>
          </select>
        </label>
      </div>

      {filterOpen ? (
        <div className={productStyles.filterPanel} id="event-category-filters">
          <div className={productStyles.tableWrap}>
            <table className={productStyles.table}>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col" className={productStyles.itemsCol}>Events</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  className={category === "all" ? productStyles.activeRow : productStyles.row}
                  onClick={() => setCategory("all")}
                  onKeyDown={(event) => handleCategoryKeyDown(event, "all")}
                  role="button"
                  tabIndex={0}
                  aria-pressed={category === "all"}
                >
                  <td className={productStyles.categoryCell}>All events</td>
                  <td className={productStyles.itemsCell}>{events.length}</td>
                </tr>
                {categories.map((item) => (
                  <Fragment key={item.name}>
                    <tr
                      className={category === item.name ? productStyles.activeRow : productStyles.row}
                      onClick={() => setCategory(item.name)}
                      onKeyDown={(event) => handleCategoryKeyDown(event, item.name)}
                      role="button"
                      tabIndex={0}
                      aria-pressed={category === item.name}
                    >
                      <td className={productStyles.categoryCell}>{item.name}</td>
                      <td className={productStyles.itemsCell}>{item.count}</td>
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <p className={productStyles.count} aria-live="polite">
        {countLabel}
        {query.trim() ? <> matching &ldquo;{query.trim()}&rdquo;</> : null}
        {category !== "all" ? <> in {category}</> : null}
      </p>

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
