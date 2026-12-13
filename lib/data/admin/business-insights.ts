import "server-only";
import { getStockStatus } from "@/lib/order-stock-status";
import { getAdminClient } from "@/lib/supabase/admin";

export type ProductInsight = { id: string; name: string; quantitySold: number; retailQuantitySold: number; customBuildQuantitySold: number; revenue: number; stock: number; availableStock: number };
export type EventInsight = { id: string; title: string; registrations: number; revenue: number; categoryBreakdown: { name: string; count: number }[] };
export type ReplenishmentInsight = { id: string; name: string; availableStock: number; quantitySold: number; stockStatus: "warning" | "low" | "out" | "healthy"; estimatedDaysOfStock: number | null; targetStock: number | null; suggestedQuantity: number | null };
export type SalesPerformanceTotals = { orders: number; productSales: number; customBuildOrders: number; customBuildSales: number; laborRevenue: number; ticketSales: number; totalSales: number };
export type BusinessRecommendation = { id: string; level: "urgent" | "review" | "opportunity"; category: "Sales" | "Events"; title: string; detail: string; evidence: string; href: string };

export type BusinessInsightsData = {
  products: ProductInsight[];
  slowMoving: ProductInsight[];
  inventory: { warningStock: number; lowStock: number; outOfStock: number; fastSellingLowStock: ProductInsight[]; replenishment: ReplenishmentInsight[] };
  salesPerformance: { current: SalesPerformanceTotals; previous: SalesPerformanceTotals };
  events: EventInsight[];
  eventComparison: { currentRegistrations: number; previousRegistrations: number; currentRevenue: number; previousRevenue: number };
  upcomingEvents: { id: string; title: string; capacity: number; slotsBooked: number; eventDate: string }[];
  pendingEventQuestions: number | null;
  recommendations: BusinessRecommendation[];
  error: string | null;
};
const emptySales: SalesPerformanceTotals = { orders: 0, productSales: 0, customBuildOrders: 0, customBuildSales: 0, laborRevenue: 0, ticketSales: 0, totalSales: 0 };
function netOrderAmount(order: { subtotal: number; discount: number | null }): number {
  return Math.max(0, Number(order.subtotal ?? 0) - Number(order.discount ?? 0));
}
function summarizeSales(
  orders: { subtotal: number; discount: number | null; custom_build_id: string | null; labor_cost: number | null }[],
  registrations: { amount_paid: number }[],
): SalesPerformanceTotals {
  const productSales = orders.reduce((sum, order) => sum + (order.custom_build_id ? 0 : netOrderAmount(order)), 0);
  const customBuildOrders = orders.filter((order) => Boolean(order.custom_build_id));
  const customBuildSales = customBuildOrders.reduce((sum, order) => sum + netOrderAmount(order), 0);
  const laborRevenue = orders.reduce((sum, order) => sum + Number(order.labor_cost ?? 0), 0);
  const ticketSales = registrations.reduce((sum, row) => sum + Number(row.amount_paid ?? 0), 0);
  return { orders: orders.length, productSales, customBuildOrders: customBuildOrders.length, customBuildSales, laborRevenue, ticketSales, totalSales: productSales + customBuildSales + laborRevenue + ticketSales };
}

export async function getBusinessInsights(): Promise<BusinessInsightsData> {
  const admin = getAdminClient();
  const empty: BusinessInsightsData = {
    products: [], slowMoving: [],
    inventory: { warningStock: 0, lowStock: 0, outOfStock: 0, fastSellingLowStock: [], replenishment: [] },
    salesPerformance: { current: { ...emptySales }, previous: { ...emptySales } },
    events: [],
    eventComparison: { currentRegistrations: 0, previousRegistrations: 0, currentRevenue: 0, previousRevenue: 0 },
    upcomingEvents: [], pendingEventQuestions: null, recommendations: [], error: null,
  };
  if (!admin) return { ...empty, error: "Business insights are unavailable because the admin database connection is not configured." };

  try {
    const nowDate = new Date();
    const since = new Date(nowDate);
    since.setUTCDate(since.getUTCDate() - 30);
    const previousSince = new Date(since);
    previousSince.setUTCDate(previousSince.getUTCDate() - 30);
    const now = nowDate.toISOString();
    const [productsResult, itemsResult, registrationsResult, upcomingResult, eventQuestionsResult, adminAnswersResult] = await Promise.all([
      admin.from("products").select("id,name,stock,status").neq("status", "archived"),
      admin.from("orders").select("id,created_at,subtotal,discount,custom_build_id,labor_cost,order_items(product_id,product_name,quantity,line_total)").gte("created_at", previousSince.toISOString()).neq("status", "cancelled"),
      admin.from("event_registrations").select("created_at,event_id,category,amount_paid,event:events(title)").gte("created_at", previousSince.toISOString()).eq("payment_status", "paid").eq("status", "registered"),
      admin.from("events").select("id,title,capacity,slots_booked,event_date").eq("status", "published").gte("event_date", now).order("event_date", { ascending: true }).limit(6),
      // Optional Q&A tables may not exist yet on older deployments. Keep this
      // operational signal independent so the rest of Business Insights still loads.
      admin.from("event_questions").select("id", { count: "exact", head: true }),
      admin.from("event_question_answers").select("question_id").eq("author_role", "admin"),
    ]);
    const failure = productsResult.error ?? itemsResult.error ?? registrationsResult.error ?? upcomingResult.error;
    if (failure) return { ...empty, error: "Some business insights could not be loaded. Please try again later." };

    type ProductRow = { id: string; name: string; stock: number; status: string };
    type ItemRow = { product_id: string | null; product_name: string; quantity: number; line_total: number };
    type OrderRow = { created_at: string; subtotal: number; discount: number | null; custom_build_id: string | null; labor_cost: number | null; order_items: ItemRow[] | null };
    type RegistrationRow = { created_at: string; event_id: string; category: string | null; amount_paid: number; event: { title: string } | { title: string }[] | null };
    const productRows = (productsResult.data ?? []) as ProductRow[];
    const allOrderRows = (itemsResult.data ?? []) as OrderRow[];
    const orderRows = allOrderRows.filter((row) => new Date(row.created_at) >= since);
    const previousOrderRows = allOrderRows.filter((row) => { const created = new Date(row.created_at); return created >= previousSince && created < since; });
    const allRegistrationRows = (registrationsResult.data ?? []) as RegistrationRow[];
    const registrationRows = allRegistrationRows.filter((row) => new Date(row.created_at) >= since);
    const previousRegistrationRows = allRegistrationRows.filter((row) => { const created = new Date(row.created_at); return created >= previousSince && created < since; });
    const salesPerformance = { current: summarizeSales(orderRows, registrationRows), previous: summarizeSales(previousOrderRows, previousRegistrationRows) };

    const productSales = new Map<string, { quantitySold: number; retailQuantitySold: number; customBuildQuantitySold: number; revenue: number }>();
    for (const order of orderRows) {
      const items = order.order_items ?? [];
      const grossItemsTotal = items.reduce((sum, item) => sum + Number(item.line_total ?? 0), 0);
      const netItemsTotal = netOrderAmount(order);
      for (const item of items) {
        if (!item.product_id) continue;
        const current = productSales.get(item.product_id) ?? { quantitySold: 0, retailQuantitySold: 0, customBuildQuantitySold: 0, revenue: 0 };
        // Build components also consume inventory, so include their quantities
        // in stock-demand estimates. Keep their bundled value under custom-build
        // revenue instead of counting it again as standalone product sales.
        const itemQuantity = Number(item.quantity ?? 0);
        current.quantitySold += itemQuantity;
        if (order.custom_build_id) {
          current.customBuildQuantitySold += itemQuantity;
        } else {
          current.retailQuantitySold += itemQuantity;
          const gross = Number(item.line_total ?? 0);
          current.revenue += grossItemsTotal > 0 ? gross * (netItemsTotal / grossItemsTotal) : 0;
        }
        productSales.set(item.product_id, current);
      }
    }
    const products = productRows.map((product) => {
      // The Products page displays and edits products.stock (variant stock is
      // already rolled into that field when product options are saved). Use the
      // same persisted total here so dashboard counts match the inventory table.
      const availableStock = Number(product.stock ?? 0);
      const sales = productSales.get(product.id) ?? { quantitySold: 0, retailQuantitySold: 0, customBuildQuantitySold: 0, revenue: 0 };
      return {
        id: product.id,
        name: product.name,
        quantitySold: sales.quantitySold,
        retailQuantitySold: sales.retailQuantitySold,
        customBuildQuantitySold: sales.customBuildQuantitySold,
        revenue: sales.revenue,
        stock: availableStock,
        availableStock,
      };
    });
    const topProducts = [...products].filter((product) => product.quantitySold > 0).sort((a, b) => b.quantitySold - a.quantitySold).slice(0, 5);
    const slowMoving = [...products].filter((product) => product.availableStock > 0 && product.quantitySold <= 2).sort((a, b) => a.quantitySold - b.quantitySold || b.availableStock - a.availableStock).slice(0, 5);
    const warningStockProducts = products.filter((product) => getStockStatus(product.availableStock) === "warning");
    const lowStockProducts = products.filter((product) => getStockStatus(product.availableStock) === "low");
    const outOfStockProducts = products.filter((product) => getStockStatus(product.availableStock) === "out");
    const fastSellingLowStock = products.filter((product) => product.quantitySold >= 5 && (getStockStatus(product.availableStock) === "low" || getStockStatus(product.availableStock) === "out")).sort((a, b) => b.quantitySold - a.quantitySold).slice(0, 5);

    // Estimate a 45-day stock target from the last 30 days of sales.
    // Do not invent an order amount when an item has no recent sales history.
    const replenishment = products.map((product) => {
      const status = getStockStatus(product.availableStock) ?? "healthy";
      const targetStock = product.quantitySold > 0 ? Math.max(5, Math.ceil(product.quantitySold * 1.5)) : null;
      const suggestedQuantity = targetStock === null ? null : Math.max(0, targetStock - product.availableStock);
      const estimatedDaysOfStock = product.quantitySold > 0 ? Math.floor(product.availableStock * 30 / product.quantitySold) : null;
      return { id: product.id, name: product.name, availableStock: product.availableStock, quantitySold: product.quantitySold, stockStatus: status, estimatedDaysOfStock, targetStock, suggestedQuantity };
    }).filter((item) => item.stockStatus !== "healthy" || (item.suggestedQuantity !== null && item.suggestedQuantity > 0 && item.quantitySold >= 5))
      .sort((a, b) => {
        const rank = { out: 0, low: 1, warning: 2, healthy: 3 };
        return rank[a.stockStatus] - rank[b.stockStatus] ||
          (b.quantitySold / Math.max(1, b.availableStock)) - (a.quantitySold / Math.max(1, a.availableStock)) ||
          b.quantitySold - a.quantitySold;
      }).slice(0, 8);

    const eventMap = new Map<string, EventInsight>();
    for (const row of registrationRows) {
      const eventValue = Array.isArray(row.event) ? row.event[0] : row.event;
      const event = eventMap.get(row.event_id) ?? { id: row.event_id, title: eventValue?.title ?? "Event", registrations: 0, revenue: 0, categoryBreakdown: [] };
      event.registrations += 1;
      event.revenue += Number(row.amount_paid ?? 0);
      const categoryName = row.category?.trim() || "Uncategorized";
      const category = event.categoryBreakdown.find((entry) => entry.name === categoryName);
      if (category) category.count += 1; else event.categoryBreakdown.push({ name: categoryName, count: 1 });
      eventMap.set(row.event_id, event);
    }
    const events = [...eventMap.values()].sort((a, b) => b.registrations - a.registrations).slice(0, 5);
    const upcomingEvents = ((upcomingResult.data ?? []) as { id: string; title: string; capacity: number; slots_booked: number; event_date: string }[]).map((event) => ({
      id: event.id, title: event.title, capacity: Number(event.capacity ?? 0), slotsBooked: Number(event.slots_booked ?? 0), eventDate: event.event_date,
    }));
    const pendingEventQuestions = eventQuestionsResult.error || adminAnswersResult.error
      ? null
      : Math.max(
          0,
          (eventQuestionsResult.count ?? 0) -
            new Set((adminAnswersResult.data ?? []).map((answer) => answer.question_id)).size,
        );

    const eventComparison = {
      currentRegistrations: registrationRows.length,
      previousRegistrations: previousRegistrationRows.length,
      currentRevenue: registrationRows.reduce((sum, row) => sum + Number(row.amount_paid ?? 0), 0),
      previousRevenue: previousRegistrationRows.reduce((sum, row) => sum + Number(row.amount_paid ?? 0), 0),
    };

    const recommendations: BusinessRecommendation[] = [];
    const declinePercent = (current: number, previous: number) =>
      previous > 0 ? Math.max(0, ((previous - current) / previous) * 100) : 0;

    const totalSalesDecline = declinePercent(
      salesPerformance.current.totalSales,
      salesPerformance.previous.totalSales,
    );

    if (totalSalesDecline >= 15) {
      recommendations.push({
        id: "sales-trend-review",
        level: totalSalesDecline >= 30 ? "urgent" : "review",
        category: "Sales",
        title: "Review the recent sales slowdown",
        detail:
          "Recorded sales are down " + Math.round(totalSalesDecline) +
          "% compared with the previous 30 days. Review the revenue breakdown to identify whether retail, custom builds, labor, or ticket sales is driving the change before adjusting promotions or purchasing plans.",
        evidence:
          "₱" + Math.round(salesPerformance.current.totalSales).toLocaleString("en-PH") +
          " this period · ₱" + Math.round(salesPerformance.previous.totalSales).toLocaleString("en-PH") +
          " in the previous period",
        href: "/admin/dashboard#dashboard-revenue-analytics",
      });
    } else {
      const productSalesDecline = declinePercent(
        salesPerformance.current.productSales,
        salesPerformance.previous.productSales,
      );
      const buildSalesDecline = declinePercent(
        salesPerformance.current.customBuildSales,
        salesPerformance.previous.customBuildSales,
      );

      if (productSalesDecline >= 20 || buildSalesDecline >= 20) {
        const productIsPrimary = productSalesDecline >= buildSalesDecline;
        const channel = productIsPrimary ? "retail product sales" : "custom-build sales";
        const decline = productIsPrimary ? productSalesDecline : buildSalesDecline;
        recommendations.push({
          id: "sales-channel-review",
          level: decline >= 35 ? "urgent" : "review",
          category: "Sales",
          title: productIsPrimary ? "Review retail product demand" : "Review custom-build demand",
          detail:
            channel.charAt(0).toUpperCase() + channel.slice(1) + " are down " +
            Math.round(decline) +
            "% against the previous 30 days. Review customer enquiries, pricing, and promotion performance before making changes to the product range or build packages.",
          evidence:
            "₱" + Math.round(productIsPrimary ? salesPerformance.current.productSales : salesPerformance.current.customBuildSales).toLocaleString("en-PH") +
            " this period · ₱" + Math.round(productIsPrimary ? salesPerformance.previous.productSales : salesPerformance.previous.customBuildSales).toLocaleString("en-PH") +
            " in the previous period",
          href: "/admin/dashboard#dashboard-revenue-analytics",
        });
      }
    }

    const eventRegistrationDecline = declinePercent(
      eventComparison.currentRegistrations,
      eventComparison.previousRegistrations,
    );
    if (eventRegistrationDecline >= 15) {
      recommendations.push({
        id: "event-engagement-review",
        level: eventRegistrationDecline >= 30 ? "urgent" : "review",
        category: "Events",
        title: "Reassess event engagement",
        detail:
          "Paid registrations are down " + Math.round(eventRegistrationDecline) +
          "% compared with the previous 30 days. Review event timing, discipline mix, and rider outreach when planning the next community calendar.",
        evidence:
          eventComparison.currentRegistrations + " paid registrations this period · " +
          eventComparison.previousRegistrations + " in the previous period",
        href: "/admin/events",
      });
    }

    // If no decline crossed the review thresholds, still provide management
    // with a useful next step based on the recorded activity. This prevents a
    // healthy or newly active store from producing an empty recommendations panel.
    if (!recommendations.some((item) => item.category === "Sales")) {
      const currentSales = salesPerformance.current.totalSales;
      const previousSales = salesPerformance.previous.totalSales;

      if (currentSales > 0 && previousSales === 0) {
        recommendations.push({
          id: "sales-new-activity",
          level: "opportunity",
          category: "Sales",
          title: "Build on recent sales activity",
          detail:
            "Sales activity has been recorded in the current 30-day period after no revenue was recorded in the previous period. Review which products, custom builds, labor services, or tickets brought customers in and reinforce the strongest channels.",
          evidence:
            "₱" + Math.round(currentSales).toLocaleString("en-PH") +
            " this period · no recorded sales in the previous period",
          href: "/admin/dashboard#dashboard-revenue-analytics",
        });
      } else if (currentSales > 0 && previousSales > 0 && currentSales >= previousSales) {
        const leadingChannel = [
          { name: "Retail product sales", amount: salesPerformance.current.productSales },
          { name: "Custom-build sales", amount: salesPerformance.current.customBuildSales },
          { name: "Labor revenue", amount: salesPerformance.current.laborRevenue },
          { name: "Event ticket sales", amount: salesPerformance.current.ticketSales },
        ].sort((a, b) => b.amount - a.amount)[0];

        recommendations.push({
          id: "sales-momentum-opportunity",
          level: "opportunity",
          category: "Sales",
          title: "Strengthen the leading sales channel",
          detail:
            leadingChannel.name + " is currently the largest contributor to recorded revenue. Review customer enquiries and conversion in this channel, then maintain the activities that are working.",
          evidence:
            leadingChannel.name + ": ₱" + Math.round(leadingChannel.amount).toLocaleString("en-PH") +
            " · total sales: ₱" + Math.round(currentSales).toLocaleString("en-PH"),
          href: "/admin/dashboard#dashboard-revenue-analytics",
        });
      } else if (currentSales > 0) {
        recommendations.push({
          id: "sales-monitoring-review",
          level: "review",
          category: "Sales",
          title: "Monitor the recent sales movement",
          detail:
            "Sales are below the previous 30-day period but have not crossed the automatic decline threshold. Check the revenue breakdown and customer enquiries before making pricing or promotion changes.",
          evidence:
            "₱" + Math.round(currentSales).toLocaleString("en-PH") +
            " this period · ₱" + Math.round(previousSales).toLocaleString("en-PH") +
            " in the previous period",
          href: "/admin/dashboard#dashboard-revenue-analytics",
        });
      } else {
        recommendations.push({
          id: "sales-activity-review",
          level: "review",
          category: "Sales",
          title: "Review sales activity and customer reach",
          detail:
            "No revenue was recorded in either of the two compared 30-day periods. Check product visibility, stock availability, customer enquiries, and follow-ups before changing prices or purchasing plans.",
          evidence: "No recorded order, custom-build, labor, or paid ticket revenue in either 30-day period",
          href: "/admin/dashboard#dashboard-revenue-analytics",
        });
      }
    }

    if (!recommendations.some((item) => item.category === "Events") && upcomingEvents.length > 0) {
      const currentRegistrations = eventComparison.currentRegistrations;
      const previousRegistrations = eventComparison.previousRegistrations;

      if (currentRegistrations === 0 && previousRegistrations === 0) {
        recommendations.push({
          id: "event-promotion-opportunity",
          level: "opportunity",
          category: "Events",
          title: "Promote the next community event",
          detail:
            "No paid registrations were recorded in either of the compared 30-day periods. Review the next event's announcement, registration details, and rider outreach to improve visibility.",
          evidence:
            upcomingEvents.length + " upcoming published event" + (upcomingEvents.length === 1 ? "" : "s") +
            " · no paid registrations in either 30-day period",
          href: "/admin/events",
        });
      } else if (currentRegistrations >= previousRegistrations) {
        recommendations.push({
          id: "event-engagement-opportunity",
          level: "opportunity",
          category: "Events",
          title: "Maintain event engagement",
          detail:
            "Paid event registrations are holding steady or increasing. Keep communicating event details early and review the discipline and categories attracting riders.",
          evidence:
            currentRegistrations + " paid registrations this period · " +
            previousRegistrations + " in the previous period",
          href: "/admin/events",
        });
      } else {
        recommendations.push({
          id: "event-engagement-monitor",
          level: "review",
          category: "Events",
          title: "Monitor event registration activity",
          detail:
            "Paid registrations are slightly below the previous period but have not crossed the automatic review threshold. Monitor sign-ups for upcoming events and keep event information visible to riders.",
          evidence:
            currentRegistrations + " paid registrations this period · " +
            previousRegistrations + " in the previous period",
          href: "/admin/events",
        });
      }
    }
    return {
      products: topProducts, slowMoving,
      inventory: { warningStock: warningStockProducts.length, lowStock: lowStockProducts.length, outOfStock: outOfStockProducts.length, fastSellingLowStock, replenishment },
      salesPerformance, events, eventComparison, upcomingEvents, pendingEventQuestions,
      recommendations: recommendations.slice(0, 6), error: null,
    };
  } catch {
    return { ...empty, error: "Business insights could not be loaded. Please try again later." };
  }
}