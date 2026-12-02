import "server-only";
import { getAdminClient } from "@/lib/supabase/admin";

export type ProductInsight = { id: string; name: string; quantitySold: number; revenue: number; stock: number; availableStock: number };
export type EventInsight = { id: string; title: string; registrations: number; revenue: number; categoryBreakdown: { name: string; count: number }[] };
export type BusinessRecommendation = {
  id: string;
  level: "urgent" | "review" | "opportunity";
  category: "Inventory" | "Events";
  title: string;
  detail: string;
  evidence: string;
  href: string;
};

export type BusinessInsightsData = {
  products: ProductInsight[];
  slowMoving: ProductInsight[];
  inventory: { lowStock: number; outOfStock: number; fastSellingLowStock: ProductInsight[] };
  events: EventInsight[];
  eventComparison: {
    currentRegistrations: number;
    previousRegistrations: number;
    currentRevenue: number;
    previousRevenue: number;
  };
  upcomingEvents: { id: string; title: string; capacity: number; slotsBooked: number; eventDate: string }[];
  recommendations: BusinessRecommendation[];
  error: string | null;
};

export async function getBusinessInsights(): Promise<BusinessInsightsData> {
  const admin = getAdminClient();
  const empty: BusinessInsightsData = {
    products: [],
    slowMoving: [],
    inventory: { lowStock: 0, outOfStock: 0, fastSellingLowStock: [] },
    events: [],
    eventComparison: {
      currentRegistrations: 0,
      previousRegistrations: 0,
      currentRevenue: 0,
      previousRevenue: 0,
    },
    upcomingEvents: [],
    recommendations: [],
    error: null,
  };
  if (!admin) return { ...empty, error: "Business insights are unavailable because the admin database connection is not configured." };

  try {
    const nowDate = new Date();
    const since = new Date(nowDate);
    since.setUTCDate(since.getUTCDate() - 30);
    const previousSince = new Date(since);
    previousSince.setUTCDate(previousSince.getUTCDate() - 30);
    const now = nowDate.toISOString();
    const [productsResult, itemsResult, registrationsResult, upcomingResult] = await Promise.all([
      admin.from("products").select("id,name,stock,status,product_variants(stock,available)").neq("status", "archived"),
      admin.from("orders").select("id,created_at,subtotal,discount,custom_build_id,order_items(product_id,product_name,quantity,line_total)").gte("created_at", previousSince.toISOString()).neq("status", "cancelled"),
      admin.from("event_registrations").select("created_at,event_id,category,amount_paid,event:events(title)").gte("created_at", previousSince.toISOString()).eq("payment_status", "paid").eq("status", "registered"),
      admin.from("events").select("id,title,capacity,slots_booked,event_date").eq("status", "published").gte("event_date", now).order("event_date", { ascending: true }).limit(6),
    ]);

    const failure = productsResult.error ?? itemsResult.error ?? registrationsResult.error ?? upcomingResult.error;
    if (failure) return { ...empty, error: "Some business insights could not be loaded. Please try again later." };

    type ProductRow = { id: string; name: string; stock: number; status: string; product_variants?: { stock: number; available: boolean }[] | null };
    type ItemRow = { product_id: string | null; product_name: string; quantity: number; line_total: number };
    type OrderRow = { created_at: string; subtotal: number; discount: number; custom_build_id: string | null; order_items: ItemRow[] | null };
    type RegistrationRow = { created_at: string; event_id: string; category: string | null; amount_paid: number; event: { title: string } | { title: string }[] | null };
    const productRows = (productsResult.data ?? []) as ProductRow[];
    const allOrderRows = (itemsResult.data ?? []) as OrderRow[];
    const orderRows = allOrderRows.filter((row) => new Date(row.created_at) >= since);
    const allRegistrationRows = (registrationsResult.data ?? []) as RegistrationRow[];
    const registrationRows = allRegistrationRows.filter((row) => new Date(row.created_at) >= since);
    const previousRegistrationRows = allRegistrationRows.filter((row) => {
      const created = new Date(row.created_at);
      return created >= previousSince && created < since;
    });
    const productSales = new Map<string, { quantitySold: number; revenue: number }>();
    for (const order of orderRows) {
      if (order.custom_build_id) continue;
      const items = order.order_items ?? [];
      const grossItemsTotal = items.reduce((sum, item) => sum + Number(item.line_total ?? 0), 0);
      const netItemsTotal = Math.max(0, Number(order.subtotal ?? 0) - Number(order.discount ?? 0));
      for (const item of items) {
        if (!item.product_id) continue;
        const current = productSales.get(item.product_id) ?? { quantitySold: 0, revenue: 0 };
        current.quantitySold += Number(item.quantity ?? 0);
        const gross = Number(item.line_total ?? 0);
        current.revenue += grossItemsTotal > 0 ? gross * (netItemsTotal / grossItemsTotal) : 0;
        productSales.set(item.product_id, current);
      }
    }

    const products = productRows.map((product) => {
      const variants = product.product_variants ?? [];
      const availableStock = variants.length > 0 ? variants.reduce((sum, variant) => sum + (variant.available ? Number(variant.stock ?? 0) : 0), 0) : Number(product.stock ?? 0);
      const sales = productSales.get(product.id) ?? { quantitySold: 0, revenue: 0 };
      return { id: product.id, name: product.name, quantitySold: sales.quantitySold, revenue: sales.revenue, stock: Number(product.stock ?? 0), availableStock };
    });
    const topProducts = [...products].filter((product) => product.quantitySold > 0).sort((a, b) => b.quantitySold - a.quantitySold).slice(0, 5);
    const slowMoving = [...products].filter((product) => product.availableStock > 0 && product.quantitySold <= 2).sort((a, b) => a.quantitySold - b.quantitySold || b.availableStock - a.availableStock).slice(0, 5);
    const lowStockProducts = products.filter((product) => product.availableStock > 0 && product.availableStock < 5);
    const outOfStockProducts = products.filter((product) => product.availableStock <= 0);
    const fastSellingLowStock = products.filter((product) => product.quantitySold >= 5 && product.availableStock < 5).sort((a, b) => b.quantitySold - a.quantitySold).slice(0, 5);

    const eventMap = new Map<string, EventInsight>();
    for (const row of registrationRows) {
      const eventValue = Array.isArray(row.event) ? row.event[0] : row.event;
      const event = eventMap.get(row.event_id) ?? { id: row.event_id, title: eventValue?.title ?? "Event", registrations: 0, revenue: 0, categoryBreakdown: [] };
      event.registrations += 1;
      event.revenue += Number(row.amount_paid ?? 0);
      const categoryName = row.category?.trim() || "Uncategorized";
      const category = event.categoryBreakdown.find((entry) => entry.name === categoryName);
      if (category) category.count += 1;
      else event.categoryBreakdown.push({ name: categoryName, count: 1 });
      eventMap.set(row.event_id, event);
    }
    const events = [...eventMap.values()].sort((a, b) => b.registrations - a.registrations).slice(0, 5);
    const upcomingEvents = ((upcomingResult.data ?? []) as { id: string; title: string; capacity: number; slots_booked: number; event_date: string }[]).map((event) => ({
      id: event.id, title: event.title, capacity: Number(event.capacity ?? 0), slotsBooked: Number(event.slots_booked ?? 0), eventDate: event.event_date,
    }));

    const eventComparison = {
      currentRegistrations: registrationRows.length,
      previousRegistrations: previousRegistrationRows.length,
      currentRevenue: registrationRows.reduce((sum, row) => sum + Number(row.amount_paid ?? 0), 0),
      previousRevenue: previousRegistrationRows.reduce((sum, row) => sum + Number(row.amount_paid ?? 0), 0),
    };

    const recommendations: BusinessRecommendation[] = [];
    for (const product of products
      .filter((item) => item.availableStock <= 0 && item.quantitySold > 0)
      .sort((a, b) => b.quantitySold - a.quantitySold)
      .slice(0, 3)) {
      recommendations.push({
        id: "out-of-stock-" + product.id,
        level: "urgent",
        category: "Inventory",
        title: "Restock an unavailable product",
        detail: product.name + " recorded " + product.quantitySold + " sales in the last 30 days but has no available stock.",
        evidence: "0 available · " + product.quantitySold + " sold in 30 days",
        href: "/admin/products",
      });
    }

    for (const product of fastSellingLowStock
      .filter((item) => item.availableStock > 0)
      .slice(0, 3)) {
      recommendations.push({
        id: "low-stock-" + product.id,
        level: "review",
        category: "Inventory",
        title: "Review replenishment",
        detail: product.name + " sold " + product.quantitySold + " units in the last 30 days and has only " + product.availableStock + " available.",
        evidence: product.quantitySold + " sold · " + product.availableStock + " available",
        href: "/admin/products",
      });
    }

    for (const product of slowMoving
      .filter((item) => item.availableStock >= 10)
      .slice(0, 2)) {
      recommendations.push({
        id: "slow-stock-" + product.id,
        level: "opportunity",
        category: "Inventory",
        title: "Review slow-moving inventory",
        detail: product.name + " has " + product.availableStock + " available units but recorded only " + product.quantitySold + " sales in the last 30 days. Consider reviewing purchasing, display, or promotion.",
        evidence: product.availableStock + " available · " + product.quantitySold + " sold in 30 days",
        href: "/admin/products",
      });
    }

    for (const event of upcomingEvents) {
      const daysUntil = Math.ceil(
        (new Date(event.eventDate).getTime() - nowDate.getTime()) / 86_400_000,
      );
      if (event.capacity <= 0 || daysUntil < 0 || daysUntil > 30) continue;
      const fillPercent = Math.round(
        (Math.max(0, event.slotsBooked) / event.capacity) * 100,
      );
      if (fillPercent < 40) {
        recommendations.push({
          id: "event-promotion-" + event.id,
          level: daysUntil <= 7 ? "review" : "opportunity",
          category: "Events",
          title: "Review event promotion",
          detail: event.title + " has " + event.slotsBooked + " of " + event.capacity + " slots booked and is " + daysUntil + " days away. Consider reviewing its promotion and registration outreach.",
          evidence: fillPercent + "% capacity filled · " + daysUntil + " days until event",
          href: "/admin/events",
        });
      } else if (fillPercent >= 85 && daysUntil <= 14) {
        recommendations.push({
          id: "event-capacity-" + event.id,
          level: "review",
          category: "Events",
          title: "Review remaining event capacity",
          detail: event.title + " is approaching its registration limit. Review remaining slots and registration settings.",
          evidence: fillPercent + "% capacity filled · " + Math.max(0, event.capacity - event.slotsBooked) + " slots remaining",
          href: "/admin/events",
        });
      }
    }

    const recommendationRank = { urgent: 0, review: 1, opportunity: 2 };
    recommendations.sort((a, b) => recommendationRank[a.level] - recommendationRank[b.level]);

    return {
      products: topProducts,
      slowMoving,
      inventory: { lowStock: lowStockProducts.length, outOfStock: outOfStockProducts.length, fastSellingLowStock },
      events,
      eventComparison,
      upcomingEvents,
      recommendations: recommendations.slice(0, 6),
      error: null,
    };
  } catch {
    return { ...empty, error: "Business insights could not be loaded. Please try again later." };
  }
}
