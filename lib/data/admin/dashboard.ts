import "server-only";
import { getAdminClient } from "@/lib/supabase/admin";
import { type DashboardStats, type QueryResult } from "@/lib/data/types";
import { missingServiceRoleMessage, toFriendlyDbError } from "./errors";

export async function getDashboardStats(): Promise<QueryResult<DashboardStats>> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };

  try {
    const todayParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const todayPart = (type: string) =>
      todayParts.find((part) => part.type === type)?.value ?? "";
    const startOfToday = new Date(
      `${todayPart("year")}-${todayPart("month")}-${todayPart("day")}T00:00:00+08:00`,
    );
    const startOfTomorrow = new Date(startOfToday.getTime() + 86400000);

    const [newOrders, processingOrders, sales, ticketSales, refunds, lowStock] =
      await Promise.all([
        admin
          .from("orders")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        admin
          .from("orders")
          .select("id", { count: "exact", head: true })
          .in("status", ["pending", "shipping"]),
        admin
          .from("orders")
          .select("subtotal, discount, custom_build_id, labor_cost")
          .gte("payment_confirmed_at", startOfToday.toISOString())
          .lt("payment_confirmed_at", startOfTomorrow.toISOString())
          .in("payment_status", ["paid", "refunded"]),
        admin
          .from("event_registrations")
          .select("amount_paid")
          .gte("reviewed_at", startOfToday.toISOString())
          .lt("reviewed_at", startOfTomorrow.toISOString())
          .in("payment_status", ["paid", "refunded"])
          .not("reviewed_at", "is", null),
        admin
          .from("lnr_revenue_refund_events")
          .select("product_refunded_amount,custom_build_refunded_amount,labor_refunded_amount,ticket_refunded_amount")
          .gte("refunded_at", startOfToday.toISOString())
          .lt("refunded_at", startOfTomorrow.toISOString()),
        admin
          .from("products")
          .select("id", { count: "exact", head: true })
          .lt("stock", 5)
          .neq("status", "archived"),
      ]);

    if (sales.error) {
      return { data: null, error: toFriendlyDbError(sales.error) };
    }
    if (ticketSales.error) {
      return { data: null, error: toFriendlyDbError(ticketSales.error) };
    }
    if (refunds.error) {
      return { data: null, error: toFriendlyDbError(refunds.error) };
    }

    // Today's Sales includes product orders, custom-bike builds,
    // labor revenue, and paid event ticket registrations.
    const todaySales =
      (sales.data as
        | {
            subtotal: number;
            discount: number;
            custom_build_id: string | null;
            labor_cost: number;
          }[]
        | null)?.reduce((sum, row) => {
        const orderSales = Math.max(
          0,
          Number(row.subtotal) - Number(row.discount ?? 0),
        );
        return sum + orderSales + Number(row.labor_cost ?? 0);
      }, 0) ?? 0;
    const todayTicketSales =
      (ticketSales.data as { amount_paid: number }[] | null)?.reduce(
        (sum, row) => sum + Number(row.amount_paid ?? 0),
        0,
      ) ?? 0;
    const todayRefunds = (refunds.data as {
      product_refunded_amount: number | null;
      custom_build_refunded_amount: number | null;
      labor_refunded_amount: number | null;
      ticket_refunded_amount: number | null;
    }[] | null)?.reduce(
      (sum, row) => sum + Number(row.product_refunded_amount ?? 0) +
        Number(row.custom_build_refunded_amount ?? 0) +
        Number(row.labor_refunded_amount ?? 0) +
        Number(row.ticket_refunded_amount ?? 0),
      0,
    ) ?? 0;
    const todayTotalSales = todaySales + todayTicketSales - todayRefunds;

    // --- Event signals (real data, no placeholders) -------------------------
    const nowIso = new Date().toISOString();
    const [{ data: nextEvent }, pendingSignups, draftEvents, outOfStock] =
      await Promise.all([
        admin
          .from("events")
          .select("id, slug, title, event_date, capacity, slots_booked")
          .eq("status", "published")
          .gte("event_date", nowIso)
          .order("event_date", { ascending: true })
          .limit(1)
          .maybeSingle(),
        admin
          .from("event_registrations")
          .select("id", { count: "exact", head: true })
          .eq("payment_status", "pending")
          .eq("status", "registered"),
        admin
          .from("events")
          .select("id", { count: "exact", head: true })
          .eq("status", "draft"),
        admin
          .from("products")
          .select("id", { count: "exact", head: true })
          .eq("stock", 0)
          .neq("status", "archived"),
      ]);

    const nextEventData = (nextEvent as
      | {
          id: string;
          slug: string;
          title: string;
          event_date: string;
          start_time: string | null;
          capacity: number;
          slots_booked: number;
        }
      | null) ?? null;

    return {
      data: {
        newOrders: newOrders.count ?? 0,
        processingOrders: processingOrders.count ?? 0,
        todaySales: todayTotalSales,
        lowStockCount: lowStock.count ?? 0,
        nextEvent: nextEventData
          ? {
              id: nextEventData.id,
              title: nextEventData.title,
              slug: nextEventData.slug,
              eventDate: nextEventData.event_date,
              capacity: Number(nextEventData.capacity) || 0,
              slotsBooked: Number(nextEventData.slots_booked) || 0,
            }
          : null,
        pendingSignups: pendingSignups.count ?? 0,
        draftEvents: draftEvents.count ?? 0,
        outOfStock: outOfStock.count ?? 0,
      },
      error: null,
    };
  } catch (error) {
    return {
      data: null,
      error:
        error instanceof Error
          ? error.message
          : "Failed to load dashboard stats.",
    };
  }
}

export type RevenueRange = "daily" | "weekly" | "monthly";

export type RevenuePoint = {
  label: string;
  /** Kept as an alias for Total Sales for compatibility with existing consumers. */
  value: number;
  totalSales: number;
  productSales: number;
  ticketSales: number;
  customBuildSales: number;
  laborRevenue: number;
};

type OrderRevenueRow = {
  payment_confirmed_at: string;
  subtotal: number;
  discount: number;
  custom_build_id: string | null;
  labor_cost: number;
};

type TicketRevenueRow = {
  reviewed_at: string;
  amount_paid: number;
};
type RefundedRevenueRow = {
  refunded_at: string;
  product_refunded_amount: number;
  custom_build_refunded_amount: number;
  labor_refunded_amount: number;
  ticket_refunded_amount: number;
  item_name: string | null;
  source: string | null;
};

const REVENUE_BUCKETS: Record<RevenueRange, number> = {
  daily: 7,
  weekly: 5,
  monthly: 12,
};

/** 00:00 UTC of the given day. */
function startOfUtcDay(date: Date): Date {
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

/** First day 00:00 UTC of the month containing `date`. */
function startOfUtcMonth(date: Date): Date {
  const copy = startOfUtcDay(date);
  copy.setUTCDate(1);
  return copy;
}

/**
 * Revenue by period and sales type. Product sales, custom-bike sales, and
 * labor revenue are recognized when order payment is confirmed; completed
 * refunds reduce sales on the refund date. Ticket sales use payment-review
 * timestamps. Total Sales includes Product Sales +
 * Custom Build Sales + Labor Revenue + Ticket Sales.
 */
export async function getRevenueSeries(
  range: RevenueRange,
): Promise<QueryResult<RevenuePoint[]>> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };

  try {
    const count = REVENUE_BUCKETS[range];
    const now = new Date();
    const buckets: { start: Date; end: Date; label: string }[] = [];

    if (range === "weekly") {
      // Five buckets cover the selected rolling 30-day period (four full
      // weeks plus the remaining days), matching the date-range control.
      const firstStart = new Date(now);
      firstStart.setUTCDate(firstStart.getUTCDate() - 30);
      for (let index = 0; index < count; index += 1) {
        const start = new Date(firstStart);
        start.setUTCDate(start.getUTCDate() + index * 7);
        const end = new Date(start);
        end.setUTCDate(end.getUTCDate() + 7);
        if (end > now) end.setTime(now.getTime());
        buckets.push({
          start,
          end,
          label: start.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          }),
        });
      }
    } else {
      const anchor =
        range === "daily" ? startOfUtcDay(now) : startOfUtcMonth(now);
      for (let index = count - 1; index >= 0; index -= 1) {
        const start = new Date(anchor);
        if (range === "daily") start.setUTCDate(start.getUTCDate() - index);
        else start.setUTCMonth(start.getUTCMonth() - index);

        const end = new Date(start);
        if (range === "daily") end.setUTCDate(end.getUTCDate() + 1);
        else end.setUTCMonth(end.getUTCMonth() + 1);

        buckets.push({
          start,
          end,
          label:
            range === "daily"
              ? start.toLocaleDateString("en-US", { weekday: "short" })
              : start.toLocaleDateString("en-US", {
                  month: "short",
                  year: "2-digit",
                }),
        });
      }
    }

    const firstBucket = buckets[0];
    const [ordersResult, ticketsResult, refundsResult] = await Promise.all([
      admin
        .from("orders")
        .select("payment_confirmed_at, subtotal, discount, custom_build_id, labor_cost")
        .gte("payment_confirmed_at", firstBucket.start.toISOString())
        .in("payment_status", ["paid", "refunded"]),
      admin
        .from("event_registrations")
        .select("reviewed_at, amount_paid")
        .gte("reviewed_at", firstBucket.start.toISOString())
        .in("payment_status", ["paid", "refunded"])
        .not("reviewed_at", "is", null),
      admin
        .from("lnr_revenue_refund_events")
        .select("refunded_at,product_refunded_amount,custom_build_refunded_amount,labor_refunded_amount,ticket_refunded_amount,item_name,source")
        .gte("refunded_at", firstBucket.start.toISOString()),
    ]);

    if (ordersResult.error) {
      return { data: null, error: toFriendlyDbError(ordersResult.error) };
    }
    if (ticketsResult.error) {
      return { data: null, error: toFriendlyDbError(ticketsResult.error) };
    }
    if (refundsResult.error) {
      return { data: null, error: toFriendlyDbError(refundsResult.error) };
    }

    const orderRows = (ordersResult.data ?? []) as OrderRevenueRow[];
    const ticketRows = (ticketsResult.data ?? []) as TicketRevenueRow[];
    const refundRows = (refundsResult.data ?? []) as RefundedRevenueRow[];

    const series = buckets.map((bucket) => {
      const ordersInBucket = orderRows.filter((row) => {
        const created = new Date(row.payment_confirmed_at);
        return created >= bucket.start && created < bucket.end;
      });
      const ticketsInBucket = ticketRows.filter((row) => {
        const created = new Date(row.reviewed_at);
        return created >= bucket.start && created < bucket.end;
      });

      const productSales = ordersInBucket.reduce((sum, row) => {
        if (row.custom_build_id) return sum;
        return sum + Math.max(0, Number(row.subtotal) - Number(row.discount ?? 0));
      }, 0);
      const customBuildSales = ordersInBucket.reduce((sum, row) => {
        if (!row.custom_build_id) return sum;
        return sum + Math.max(0, Number(row.subtotal) - Number(row.discount ?? 0));
      }, 0);
      const refundsInBucket = refundRows.filter((row) => {
        const refunded = new Date(row.refunded_at);
        return refunded >= bucket.start && refunded < bucket.end;
      });
      const productRefunds = refundsInBucket.reduce((sum, row) => sum + Number(row.product_refunded_amount ?? 0), 0);
      const customBuildRefunds = refundsInBucket.reduce((sum, row) => sum + Number(row.custom_build_refunded_amount ?? 0), 0);
      const laborRefunds = refundsInBucket.reduce((sum, row) => sum + Number(row.labor_refunded_amount ?? 0), 0);
      const ticketRefunds = refundsInBucket.reduce((sum, row) => sum + Number(row.ticket_refunded_amount ?? 0), 0);
      const laborRevenue = ordersInBucket.reduce(
        (sum, row) => sum + Number(row.labor_cost ?? 0),
        0,
      );
      const ticketSales = ticketsInBucket.reduce(
        (sum, row) => sum + Number(row.amount_paid ?? 0),
        0,
      );
      const netProductSales = productSales - productRefunds;
      const netCustomBuildSales = customBuildSales - customBuildRefunds;
      const netLaborRevenue = laborRevenue - laborRefunds;
      const netTicketSales = ticketSales - ticketRefunds;
      const totalSales = netProductSales + netCustomBuildSales + netLaborRevenue + netTicketSales;

      return {
        label: bucket.label,
        value: totalSales,
        totalSales,
        productSales: netProductSales,
        ticketSales: netTicketSales,
        customBuildSales: netCustomBuildSales,
        laborRevenue: netLaborRevenue,
      };
    });

    return { data: series, error: null };
  } catch (error) {
    return {
      data: null,
      error:
        error instanceof Error
          ? error.message
          : "Failed to load revenue analytics.",
    };
  }
}


export type RevenuePeriodId = "7d" | "30d" | "6m" | "12m";
export type RevenueComparisonTotals = {
  totalSales: number;
  productSales: number;
  ticketSales: number;
  customBuildSales: number;
  laborRevenue: number;
};
export type RevenueComparisons = Record<
  RevenuePeriodId,
  { current: RevenueComparisonTotals; previous: RevenueComparisonTotals }
>;

/**
 * Compares each displayed dashboard period with the immediately preceding
 * equivalent period. The same non-cancelled order and paid-ticket rules used
 * by the revenue chart are applied here.
 */
export async function getRevenueComparisons(): Promise<
  QueryResult<RevenueComparisons>
> {
  const admin = getAdminClient();
  if (!admin) return { data: null, error: missingServiceRoleMessage() };

  try {
    const now = new Date();
    const todayStart = startOfUtcDay(now);
    const sevenDayStart = new Date(todayStart);
    sevenDayStart.setUTCDate(sevenDayStart.getUTCDate() - 6);
    const sevenDayPreviousStart = new Date(sevenDayStart);
    sevenDayPreviousStart.setUTCDate(sevenDayPreviousStart.getUTCDate() - 7);

    const thirtyDayStart = new Date(now);
    thirtyDayStart.setUTCDate(thirtyDayStart.getUTCDate() - 30);
    const thirtyDayPreviousStart = new Date(thirtyDayStart);
    thirtyDayPreviousStart.setUTCDate(thirtyDayPreviousStart.getUTCDate() - 30);

    const sixMonthStart = new Date(startOfUtcMonth(now));
    sixMonthStart.setUTCMonth(sixMonthStart.getUTCMonth() - 5);
    const sixMonthPreviousStart = new Date(sixMonthStart);
    sixMonthPreviousStart.setUTCMonth(sixMonthPreviousStart.getUTCMonth() - 6);

    const twelveMonthStart = new Date(startOfUtcMonth(now));
    twelveMonthStart.setUTCMonth(twelveMonthStart.getUTCMonth() - 11);
    const twelveMonthPreviousStart = new Date(twelveMonthStart);
    twelveMonthPreviousStart.setUTCMonth(twelveMonthPreviousStart.getUTCMonth() - 12);

    const windows: Record<
      RevenuePeriodId,
      { currentStart: Date; previousStart: Date }
    > = {
      "7d": { currentStart: sevenDayStart, previousStart: sevenDayPreviousStart },
      "30d": { currentStart: thirtyDayStart, previousStart: thirtyDayPreviousStart },
      "6m": { currentStart: sixMonthStart, previousStart: sixMonthPreviousStart },
      "12m": { currentStart: twelveMonthStart, previousStart: twelveMonthPreviousStart },
    };
    const earliestStart = twelveMonthPreviousStart;

    const [ordersResult, ticketsResult, refundsResult] = await Promise.all([
      admin
        .from("orders")
        .select("payment_confirmed_at,subtotal,discount,custom_build_id,labor_cost")
        .gte("payment_confirmed_at", earliestStart.toISOString())
        .in("payment_status", ["paid", "refunded"]),
      admin
        .from("event_registrations")
        .select("reviewed_at,amount_paid")
        .gte("reviewed_at", earliestStart.toISOString())
        .in("payment_status", ["paid", "refunded"])
        .not("reviewed_at", "is", null),
      admin
        .from("lnr_revenue_refund_events")
        .select("refunded_at,product_refunded_amount,custom_build_refunded_amount,labor_refunded_amount,ticket_refunded_amount,item_name,source")
        .gte("refunded_at", earliestStart.toISOString()),
    ]);

    if (ordersResult.error) {
      return { data: null, error: toFriendlyDbError(ordersResult.error) };
    }
    if (ticketsResult.error) {
      return { data: null, error: toFriendlyDbError(ticketsResult.error) };
    }
    if (refundsResult.error) {
      return { data: null, error: toFriendlyDbError(refundsResult.error) };
    }

    const orderRows = (ordersResult.data ?? []) as OrderRevenueRow[];
    const ticketRows = (ticketsResult.data ?? []) as TicketRevenueRow[];
    const refundRows = (refundsResult.data ?? []) as RefundedRevenueRow[];

    const summarize = (start: Date, end: Date): RevenueComparisonTotals => {
      const ordersInRange = orderRows.filter((row) => {
        const created = new Date(row.payment_confirmed_at);
        return created >= start && created < end;
      });
      const ticketsInRange = ticketRows.filter((row) => {
        const created = new Date(row.reviewed_at);
        return created >= start && created < end;
      });
      const productSales = ordersInRange.reduce(
        (sum, row) =>
          sum +
          (row.custom_build_id
            ? 0
            : Math.max(0, Number(row.subtotal ?? 0) - Number(row.discount ?? 0))),
        0,
      );
      const customBuildSales = ordersInRange.reduce(
        (sum, row) =>
          sum +
          (row.custom_build_id
            ? Math.max(0, Number(row.subtotal ?? 0) - Number(row.discount ?? 0))
            : 0),
        0,
      );
      const refundsInRange = refundRows.filter((row) => {
        const refunded = new Date(row.refunded_at);
        return refunded >= start && refunded < end;
      });
      const productRefunds = refundsInRange.reduce((sum, row) => sum + Number(row.product_refunded_amount ?? 0), 0);
      const customBuildRefunds = refundsInRange.reduce((sum, row) => sum + Number(row.custom_build_refunded_amount ?? 0), 0);
      const laborRefunds = refundsInRange.reduce((sum, row) => sum + Number(row.labor_refunded_amount ?? 0), 0);
      const ticketRefunds = refundsInRange.reduce((sum, row) => sum + Number(row.ticket_refunded_amount ?? 0), 0);
      const laborRevenue = ordersInRange.reduce(
        (sum, row) => sum + Number(row.labor_cost ?? 0),
        0,
      );
      const ticketSales = ticketsInRange.reduce(
        (sum, row) => sum + Number(row.amount_paid ?? 0),
        0,
      );
      return {
        productSales: productSales - productRefunds,
        customBuildSales: customBuildSales - customBuildRefunds,
        laborRevenue: laborRevenue - laborRefunds,
        ticketSales: ticketSales - ticketRefunds,
        totalSales: productSales - productRefunds + customBuildSales - customBuildRefunds + laborRevenue - laborRefunds + ticketSales - ticketRefunds,
      };
    };

    const comparisons = {} as RevenueComparisons;
    for (const period of ["7d", "30d", "6m", "12m"] as const) {
      const window = windows[period];
      comparisons[period] = {
        current: summarize(window.currentStart, now),
        previous: summarize(window.previousStart, window.currentStart),
      };
    }
    return { data: comparisons, error: null };
  } catch (error) {
    return {
      data: null,
      error:
        error instanceof Error
          ? error.message
          : "Failed to load revenue comparisons.",
    };
  }
}
