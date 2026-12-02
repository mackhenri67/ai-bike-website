import { returnActor, returnClient, returnHttp, ReturnError } from "@/lib/returns/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type OrderItem = { product_id: string | null; product_name: string; unit_price: number; quantity: number; line_total: number };
type OrderRow = { id: string; created_at: string; subtotal: number; discount: number; labor_cost: number; custom_build_id: string | null; order_items: OrderItem[] | null };
type TicketRow = { created_at: string; amount_paid: number; category: string | null; event: { title: string } | { title: string }[] | null };

function dateKey(value: string) {
  return new Date(value).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
}

function getRange(period: string) {
  const end = new Date();
  const start = new Date(end);
  if (period === "7d") start.setUTCDate(start.getUTCDate() - 6);
  else if (period === "30d") start.setUTCDate(start.getUTCDate() - 29);
  else if (period === "6m") start.setUTCMonth(start.getUTCMonth() - 6);
  else start.setUTCMonth(start.getUTCMonth() - 12);
  start.setUTCHours(0, 0, 0, 0);
  return { start, end };
}

export async function GET(request: Request) {
  return returnHttp(async () => {
    await returnActor(true);
    const period = new URL(request.url).searchParams.get("period") ?? "7d";
    if (!["7d", "30d", "6m", "12m"].includes(period)) throw new ReturnError("Choose a valid date range.");
    const { start, end } = getRange(period);
    const admin = returnClient();
    const [ordersResult, ticketsResult] = await Promise.all([
      admin.from("orders").select("id,created_at,subtotal,discount,labor_cost,custom_build_id,order_items(product_id,product_name,unit_price,quantity,line_total)")
        .gte("created_at", start.toISOString()).lte("created_at", end.toISOString()).neq("status", "cancelled").order("created_at", { ascending: true }),
      admin.from("event_registrations").select("created_at,amount_paid,category,event:events(title)")
        .gte("created_at", start.toISOString()).lte("created_at", end.toISOString()).eq("payment_status", "paid").eq("status", "registered").order("created_at", { ascending: true }),
    ]);
    if (ordersResult.error || ticketsResult.error) throw new ReturnError("Revenue details could not be loaded.", 503);

    const orders = (ordersResult.data ?? []) as OrderRow[];
    const tickets = (ticketsResult.data ?? []) as TicketRow[];
    const summary = { productSales: 0, customBuildSales: 0, laborRevenue: 0, ticketSales: 0, totalSales: 0 };
    const productMap = new Map<string, { name: string; quantity: number; revenue: number }>();
    const days = new Map<string, { date: string; productSales: number; customBuildSales: number; laborRevenue: number; ticketSales: number; totalSales: number; transactions: { name: string; type: string; quantity: number; amount: number }[] }>();

    const dayFor = (date: string) => {
      const key = dateKey(date);
      if (!days.has(key)) days.set(key, { date: key, productSales: 0, customBuildSales: 0, laborRevenue: 0, ticketSales: 0, totalSales: 0, transactions: [] });
      return days.get(key)!;
    };

    for (const order of orders) {
      const day = dayFor(order.created_at);
      const netSubtotal = Math.max(0, Number(order.subtotal ?? 0) - Number(order.discount ?? 0));
      const labor = Number(order.labor_cost ?? 0);
      const items = order.order_items ?? [];
      if (order.custom_build_id) {
        summary.customBuildSales += netSubtotal;
        day.customBuildSales += netSubtotal;
        day.transactions.push({ name: "Custom Bike Build", type: "Custom Build", quantity: 1, amount: netSubtotal });
      } else {
        const lineSum = items.reduce((sum, item) => sum + Number(item.line_total ?? Number(item.unit_price ?? 0) * Number(item.quantity ?? 0)), 0);
        for (const item of items) {
          const gross = Number(item.line_total ?? Number(item.unit_price ?? 0) * Number(item.quantity ?? 0));
          const amount = lineSum > 0 ? gross * netSubtotal / lineSum : 0;
          summary.productSales += amount;
          day.productSales += amount;
          const key = item.product_id || item.product_name;
          const current = productMap.get(key) ?? { name: item.product_name || "Unnamed product", quantity: 0, revenue: 0 };
          current.quantity += Number(item.quantity ?? 0);
          current.revenue += amount;
          productMap.set(key, current);
          day.transactions.push({ name: item.product_name || "Product", type: "Product", quantity: Number(item.quantity ?? 0), amount });
        }
        if (items.length === 0 && netSubtotal > 0) {
          summary.productSales += netSubtotal;
          day.productSales += netSubtotal;
          day.transactions.push({ name: "Order", type: "Product", quantity: 1, amount: netSubtotal });
        }
      }
      if (labor > 0) {
        summary.laborRevenue += labor;
        day.laborRevenue += labor;
        day.transactions.push({ name: "Labor", type: "Labor", quantity: 1, amount: labor });
      }
    }

    for (const ticket of tickets) {
      const day = dayFor(ticket.created_at);
      const amount = Number(ticket.amount_paid ?? 0);
      const eventValue = Array.isArray(ticket.event) ? ticket.event[0] : ticket.event;
      const name = eventValue?.title ? `${eventValue.title}${ticket.category ? ` — ${ticket.category}` : ""}` : "Event Registration";
      summary.ticketSales += amount;
      day.ticketSales += amount;
      day.transactions.push({ name, type: "Event Ticket", quantity: 1, amount });
    }

    summary.totalSales = summary.productSales + summary.customBuildSales + summary.laborRevenue + summary.ticketSales;
    for (const day of days.values()) day.totalSales = day.productSales + day.customBuildSales + day.laborRevenue + day.ticketSales;
    const bestProducts = [...productMap.values()].sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 10);
    const dailyBreakdown = [...days.values()].sort((a, b) => b.date.localeCompare(a.date)).map(day => ({ ...day, transactions: day.transactions.sort((a, b) => b.amount - a.amount) }));

    return Response.json({ period, startDate: start.toISOString(), endDate: end.toISOString(), summary, bestProducts, dailyBreakdown }, {
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    });
  });
}
