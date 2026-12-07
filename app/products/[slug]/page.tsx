import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CustomerHeader from "@/components/customer/CustomerHeader";
import CustomerFooter from "@/components/customer/CustomerFooter";
import ProductDetail from "@/components/customer/ProductDetail";
import { getCatalogProductBySlug } from "@/lib/products";
import { getUser } from "@/lib/supabase/server";
import { getCustomerByAuthUserId } from "@/lib/data/customer/customers";
import { getProductReviewPageData } from "@/lib/data/customer/product-reviews";

type Props = {
  params: Promise<{ slug: string }>;
};

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await getCatalogProductBySlug(slug);
  if (!product) {
    return { title: "Product Not Found | LNR Cycle Center" };
  }
  return {
    title: `${product.name} | LNR Cycle Center`,
    description: product.description ?? product.tagline[0],
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const product = await getCatalogProductBySlug(slug);
  if (!product) notFound();

  const user = await getUser();
  const customer = user ? await getCustomerByAuthUserId(user.id) : null;
  const reviewData = await getProductReviewPageData(product.id, customer?.id ?? null);

  return (
    <>
      <CustomerHeader />
      <ProductDetail product={product} reviewData={{ ...reviewData, isSignedIn: Boolean(user) }} />
      <CustomerFooter />
    </>
  );
}
