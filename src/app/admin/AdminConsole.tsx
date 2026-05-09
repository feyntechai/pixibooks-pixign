"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";

interface OrderBookSummary {
  coverTitle?: string;
  category?: string;
  size?: string;
  pageCount?: number;
}

interface AdminOrder {
  orderId: string;
  customerName: string | null;
  customerEmail: string | null;
  bookDetails: OrderBookSummary[] | unknown;
  totalAmount: number;
  paymentStatus: string;
  fulfillmentStatus: string;
  coverPdfPath: string | null;
  interiorPdfPaths: Record<string, string> | null;
  createdAt: string;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}, ${d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`;
}

export default function AdminConsole({ adminEmail }: { adminEmail: string }) {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const r = await fetch("/api/admin/recent-orders", { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      setOrders(data.orders || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  return (
    <div className="min-h-screen bg-page-bg">
      <div className="max-w-5xl mx-auto px-4 py-12">
        <div className="flex items-center justify-between gap-3 mb-2">
          <div className="flex items-center gap-3">
            <Link href="/" className="text-body-color hover:text-brown transition-colors">
              <ArrowLeft size={20} />
            </Link>
            <h1 className="font-serif text-[32px] text-brown">Admin console</h1>
          </div>
          <span className="text-xs font-sans text-body-color/60">Signed in as {adminEmail}</span>
        </div>
        <p className="text-sm font-sans text-body-color/70 mb-8">
          Owner-only view. Per-order PDF download UI lands in Phase 6.
        </p>

        <section className="bg-cream border border-border rounded-brand p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-serif text-xl text-brown">Recent paid orders</h2>
              <p className="text-xs font-sans text-body-color/70 mt-1">
                Once Phase 4 ships, the cover and interior PDF paths will populate here, with signed-URL download links.
              </p>
            </div>
            <button
              onClick={load}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3 py-1.5 border border-border rounded-brand text-xs font-medium text-brown hover:bg-page-bg/40 disabled:opacity-50 transition-colors"
            >
              <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
              Refresh
            </button>
          </div>

          {error && (<p className="text-sm font-sans text-red-700 mb-3">Error: {error}</p>)}
          {loading ? (
            <p className="text-sm font-sans text-body-color/60">Loading orders…</p>
          ) : orders.length === 0 ? (
            <p className="text-sm font-sans text-body-color/60">No paid orders yet.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {orders.map((order) => {
                const books = Array.isArray(order.bookDetails) ? (order.bookDetails as OrderBookSummary[]) : [];
                return (
                  <div key={order.orderId} className="border border-border rounded-brand p-4 bg-page-bg/30">
                    <div className="flex items-start justify-between gap-4 mb-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="font-serif text-base text-brown">{order.orderId}</h3>
                          <span className="text-[10px] font-sans uppercase tracking-wider text-body-color/60">
                            {order.fulfillmentStatus}
                          </span>
                        </div>
                        <p className="text-xs font-sans text-body-color/70 mt-0.5 truncate">
                          {order.customerName || "—"}
                          {order.customerEmail ? ` · ${order.customerEmail}` : ""}
                        </p>
                        <p className="text-[11px] font-sans text-body-color/50 mt-0.5">
                          {formatDate(order.createdAt)} · Rs. {order.totalAmount.toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-2 shrink-0 text-[11px] font-sans text-body-color/60">
                        <span>cover: {order.coverPdfPath || "—"}</span>
                        <span>interior count: {order.interiorPdfPaths ? Object.keys(order.interiorPdfPaths).length : 0}</span>
                      </div>
                    </div>

                    {books.length > 0 && (
                      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-sans text-body-color/70 border-t border-border/40 pt-2 mt-1">
                        {books.map((b, i) => (
                          <li key={i}>
                            {b.coverTitle || "Untitled"}
                            <span className="text-body-color/40">{" "}({b.category} · {b.size} · {b.pageCount}pg)</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
