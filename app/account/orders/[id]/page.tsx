"use client"

import { notFound } from "next/navigation"

// The authenticated order-detail view is no longer linked from the order list.
// Direct visits to /account/orders/[id] show the standard Bengali not-found
// page instead of attempting to render order data.
export default function OrderDetailPage() {
  notFound()
}