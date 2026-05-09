"use client";

import { useEffect, useState } from "react";
import { useSession } from "@/lib/auth-client";
import { useRouter } from "next/navigation";
import { Package, Clock, CheckCircle, XCircle, ArrowLeft } from "lucide-react";
import Link from "next/link";

interface OrderBook {
  coverTitle: string;
  category: string;
  size: string;
  pageCount: number;
  price: number;
}

interface ShippingAddr {
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pinCode: string;
}

interface Order {
  orderId: string;
  bookDetails: OrderBook[];
  totalAmount: number;
  paymentStatus: string;
  fulfillmentStatus: string;
  razorpayPaymentId: string | null;
  shippingAddress: ShippingAddr | null;
  createdAt: string;
}

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { bg: string; text: string; icon: React.ReactNode }> = {
    paid: { bg: "bg-green-50", text: "text-green-700", icon: <CheckCircle size={12} /> },
    completed: { bg: "bg-green-50", text: "text-green-700", icon: <CheckCircle size={12} /> },
    processing: { bg: "bg-amber-50", text: "text-amber-700", icon: <Clock size={12} /> },
    pending: { bg: "bg-gray-50", text: "text-gray-600", icon: <Clock size={12} /> },
    created: { bg: "bg-gray-50", text: "text-gray-600", icon: <Clock size={12} /> },
    failed: { bg: "bg-red-50", text: "text-red-700", icon: <XCircle size={12} /> },
    completed_with_errors: { bg: "bg-amber-50", text: "text-amber-700", icon: <Clock size={12} /> },
  };

  const c = config[status] || config.pending;

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium uppercase tracking-wider ${c.bg} ${c.text}`}>
      {c.icon}
      {status}
    </span>
  );
}

export default function OrdersPage() {
  const { data: session, status: authStatus } = useSession();
  const router = useRouter();
  const [ordersList, setOrdersList] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authStatus === "unauthenticated") {
      router.push("/");
      return;
    }
    if (authStatus !== "authenticated") return;

    fetch("/api/orders/list")
      .then((res) => res.json())
      .then((data) => {
        setOrdersList(data.orders || []);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [authStatus, router]);

  if (authStatus === "loading" || loading) {
    return (
      <div className="min-h-screen bg-page-bg flex items-center justify-center">
        <div className="animate-pulse text-body-color font-sans">Loading orders...</div>
      </div>
    );
  }

  if (!session) return null;

  return (
    <div className="min-h-screen bg-page-bg">
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="flex items-center gap-3 mb-8">
          <Link href="/create" className="text-body-color hover:text-brown transition-colors">
            <ArrowLeft size={20} />
          </Link>
          <h1 className="font-serif text-[32px] text-brown">Order History</h1>
        </div>

        {ordersList.length === 0 ? (
          <div className="bg-cream border border-border rounded-brand p-12 text-center">
            <Package size={48} className="mx-auto text-body-color/30 mb-4" />
            <h2 className="font-serif text-xl text-brown mb-2">No orders yet</h2>
            <p className="text-sm text-body-color font-sans mb-6">
              Once you place an order, it will appear here.
            </p>
            <Link
              href="/create"
              className="inline-block px-6 py-2.5 bg-brown text-cream rounded-brand text-sm font-medium hover:bg-brown/90 transition-colors"
            >
              Create a PixiBook
            </Link>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {ordersList.map((order) => {
              const books = Array.isArray(order.bookDetails) ? order.bookDetails : [];
              const date = new Date(order.createdAt);

              return (
                <div
                  key={order.orderId}
                  className="bg-cream border border-border rounded-brand p-5 hover:shadow-sm transition-shadow"
                >
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <h3 className="font-serif text-lg text-brown">{order.orderId}</h3>
                      <p className="text-xs text-body-color/60 font-sans mt-0.5">
                        {date.toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}{" "}
                        at{" "}
                        {date.toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge status={order.paymentStatus} />
                      {order.paymentStatus === "paid" && (
                        <StatusBadge status={order.fulfillmentStatus} />
                      )}
                    </div>
                  </div>

                  <div className="border-t border-border/50 pt-3">
                    {books.map((book, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between py-1.5 text-sm"
                      >
                        <div className="flex items-center gap-2">
                          <div
                            className="w-6 h-6 rounded-[2px] shrink-0"
                            style={{
                              backgroundColor:
                                (book as unknown as Record<string, string>).coverColor || "#2C3E5C",
                            }}
                          />
                          <span className="text-brown font-medium">{book.coverTitle}</span>
                          <span className="text-body-color/50 text-xs">
                            {book.category} · {book.size} · {book.pageCount}pg
                          </span>
                        </div>
                        <span className="text-brown font-serif">
                          Rs. {book.price.toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>

                  {order.shippingAddress && (
                    <div className="border-t border-border/50 pt-3 mt-2">
                      <p className="text-[10px] font-sans uppercase tracking-wider text-body-color/50 mb-1">Shipping To</p>
                      <p className="text-xs font-sans text-brown font-medium">{order.shippingAddress.fullName}</p>
                      <p className="text-xs font-sans text-body-color/70">
                        {order.shippingAddress.addressLine1}
                        {order.shippingAddress.addressLine2 ? `, ${order.shippingAddress.addressLine2}` : ""}
                      </p>
                      <p className="text-xs font-sans text-body-color/70">
                        {order.shippingAddress.city}, {order.shippingAddress.state} — {order.shippingAddress.pinCode}
                      </p>
                    </div>
                  )}

                  <div className="border-t border-border/50 pt-3 mt-2 flex justify-between items-center">
                    <span className="text-xs text-body-color/60 font-sans">
                      {order.razorpayPaymentId
                        ? `Payment: ${order.razorpayPaymentId}`
                        : ""}
                    </span>
                    <span className="font-serif text-lg text-brown font-bold">
                      Rs. {order.totalAmount.toLocaleString("en-IN")}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
