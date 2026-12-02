import "server-only";
import { getAdminClient } from "@/lib/supabase/admin";

export type ProductInsight = { id: string; name: string; quantitySold: number; revenue: number; stock: number; availableStock: number };
export type EventInsight = { id: string; title: string; registrations: number; revenue: number; categoryBreakdown: { name: string; count: number }[] };
export type BusinessInsightsData = {
  products: ProductInsight[];
  slowMoving: ProductInsight[];
  inventory: { lowStock: number; outOfStock: number; fastSellingLowStock: ProductInsight[] };
  events: EventInsight[];
  upcomingEvents: { id: string; title: string; capacity: number; slotsBooked: number; eventDate: string }[];
  error: string | null;
};

export async function getBusinessInsights(): Promise<BusinessInsightsData> {
  const admin = getAdminClient();
  const empty: BusinessInsightsData = { products: [], slowMoving: [], inventory: { lowStock: 0, outOfStock: 0, fastSellingLowStock: [] }, events: [], upcomingEvents: [], error: null };
  if (!admin) return { ...empty, error: "Business insights are unavailable because the admin database connection is not configured." };

  try {
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 30);
    const now = new Date().toISOString();
    const [productsResult, itemsResult, registrationsResult, upcomingResult] = await Promise.all([
      admin.from("products").select("id,name,stock,status,product_variants(stock,available)").neq("status", "archived"),
      admin.from("order_items").select("product_id,product_name,quantity,line_total,orders!inner(created_at,status)").gte("orders.created_at", since.toISOString()).neq("orders.status", "cancelled"),
      admin.from("event_registrations").select("event_id,category,amount_paid,event:events(title)").gte("created_at", since.toISOString()).eq("payment_status", "paid").eq("status", "registered"),
      admin.from("events").select("id,title,capacity,slots_booked,event_date").eq("status", "published").gte("event_date", now).order("event_date", { ascending: true }).limit(6),
    ]);

    const failure = productsResult.error ?? itemsResult.error ?? registrationsResult.error ?? upcomingResult.error;
    if (failure) return { ...empty, error: "Some business insights could not be loaded. Please try again later." };

    type ProductRow = { id: string; name: string; stock: number; status: string; product_variants?: { stock: number; available: boolean }[] | null };
    type ItemRow = { product_id: string | null; product_name: string; quantity: number; line_total: number };
    type RegistrationRow = { event_id: string; category: string | null; amount_paid: number; event: { title: string } | { title: string }[] | null };
    const productRows = (productsResult.data ?? []) as ProductRow[];
    const itemRows = (itemsResult.data ?? []) as ItemRow[];
    const registrationRows = (registrationsResult.data ?? []) as RegistrationRow[];
    const productSales = new Map<string, { quantitySold: number; revenue: number }>();
    for (const item of itemRows) {
      if (!item.product_id) continue;
      const current = productSales.get(item.product_id) ?? { quantitySold: 0, revenue: 0 };
      current.quantitySold += Number(item.quantity ?? 0);
      current.revenue += Number(item.line_total ?? 0);
      productSales.set(item.product_id, current);
    }

    const products = productRows.map((product) => {
      const variants = (product.product_variants ?? []).filter((variant) => variant.available);
      const availableStock = variants.length > 0 ? variants.reduce((sum, variant) => sum + Number(variant.stock ?? 0), 0) : Number(product.stock ?? 0);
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

    return {
      products: topProducts,
      slowMoving,
      inventory: { lowStock: lowStockProducts.length, outOfStock: outOfStockProducts.length, fastSellingLowStock },
      events,
      upcomingEvents,
      error: null,
    };
  } catch {
    return { ...empty, error: "Business insights could not be loaded. Please try again later." };
  }
}
