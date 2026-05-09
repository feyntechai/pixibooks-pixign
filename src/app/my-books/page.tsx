"use client";

import { useState, useEffect } from "react";
import { useSession } from "@/lib/auth-client";
import { useRouter } from "next/navigation";
import { BookOpen, Trash2, ArrowLeft, Loader2, ExternalLink, Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Navbar } from "@/components/ui/Navbar";
import { loadSaveStatesFromStorage, type BookSaveState } from "@/context/StudioContext";

interface SavedBook {
  id: string;
  title: string | null;
  category: string | null;
  sizeKey: string | null;
  coverColor: string | null;
  titleColor: string | null;
  pageCount: number | null;
  updatedAt: string;
}

function formatRelativeAgo(ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 5) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  return `${day}d ago`;
}

export default function MyBooksPage() {
  const { status } = useSession();
  const router = useRouter();
  const [books, setBooks] = useState<SavedBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Tracks which book is being fetched + hydrated for the studio. Without
  // this, the Open button stays interactive while the GET /api/books/:id
  // call is in flight (typically 400-900ms) and a user with a slow connection
  // can fire multiple parallel hydration requests.
  const [openingId, setOpeningId] = useState<string | null>(null);
  // Persisted save states from the studio. Loaded synchronously on mount so
  // the badges are correct on first paint (not only after the next auto-save
  // fires). Refreshed on focus to pick up edits made in another tab.
  const [saveStates, setSaveStates] = useState<Record<string, BookSaveState>>(
    () => loadSaveStatesFromStorage(),
  );
  // Tick once a minute so "Last saved Xm ago" stays fresh.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setSaveStates(loadSaveStatesFromStorage());
    const onFocus = () => setSaveStates(loadSaveStatesFromStorage());
    window.addEventListener("focus", onFocus);
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(t);
    };
  }, []);

  useEffect(() => {
    if (status === "unauthenticated") router.push("/");
  }, [status, router]);

  useEffect(() => {
    if (status === "authenticated") fetchBooks();
  }, [status]);

  const fetchBooks = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/books/list", { cache: "no-store" });
      const data = await res.json();
      setBooks(data.books || []);
    } catch {
      setBooks([]);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenInStudio = async (book: SavedBook) => {
    if (openingId) return;
    setOpeningId(book.id);
    try {
      const res = await fetch(`/api/books/${book.id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const full = await res.json();
      sessionStorage.setItem("pixibooks_load_book", JSON.stringify({
        ...(full.layoutJson ?? {}),
        photoUrls: full.photoUrls ?? {},
      }));
    } catch (e) {
      console.error("[my-books] failed to load:", e);
      alert("Failed to load this book.");
      setOpeningId(null);
      return;
    }
    // Don't clear openingId on success — we're navigating away and a
    // momentarily-disabled button is the right UX while the route loads.
    router.push(`/create?size=${book.sizeKey || "story"}`);
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this book?")) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/books/${id}`, { method: "DELETE" });
      if (res.ok) setBooks((prev) => prev.filter((b) => b.id !== id));
    } catch {
      alert("Failed to delete book");
    } finally {
      setDeletingId(null);
    }
  };

  if (status === "loading") {
    return (
      <>
        <Navbar />
        <div className="min-h-screen bg-cream pt-[80px] flex items-center justify-center">
          <div className="animate-pulse text-brown font-serif text-lg">Loading...</div>
        </div>
      </>
    );
  }

  return (
    <>
      <Navbar />
      <div className="min-h-screen bg-cream pt-[80px] pb-16">
        <div className="max-w-[640px] mx-auto px-4">
          <button
            onClick={() => router.back()}
            className="flex items-center gap-1.5 text-sm font-sans text-body-color hover:text-brown transition-colors mb-6"
          >
            <ArrowLeft size={14} />
            Back
          </button>

          <h1 className="font-serif text-[28px] text-brown mb-1">My Books</h1>
          <p className="font-sans text-sm text-body-color mb-8">Your saved photo books.</p>

          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 size={24} className="animate-spin text-brown" />
            </div>
          ) : books.length === 0 ? (
            <div className="bg-white border border-border rounded-brand p-8 text-center">
              <BookOpen size={40} className="mx-auto text-body-color/40 mb-4" />
              <h2 className="font-serif text-lg text-brown mb-2">No saved books yet</h2>
              <p className="font-sans text-sm text-body-color mb-6">
                Create your first photo book and it will appear here.
              </p>
              <Button onClick={() => router.push("/create")} className="inline-flex">
                Create Your First Book
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {books.map((book) => (
                <div
                  key={book.id}
                  className="flex items-start gap-4 bg-white border border-border/60 rounded-brand p-4"
                >
                  <div
                    className="w-12 h-12 shrink-0 rounded-[3px] flex items-center justify-center shadow-sm"
                    style={{ backgroundColor: book.coverColor || "#2C3E5C" }}
                  >
                    <span
                      className="text-[7px] font-serif leading-tight text-center line-clamp-2 px-1"
                      style={{ color: book.titleColor || "#FFFFFF" }}
                    >
                      {book.title || "Untitled"}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-medium text-sm text-brown truncate">
                      {book.title || "Untitled Book"}
                    </h3>
                    <p className="text-[10px] text-body-color/60 uppercase tracking-wider mt-0.5">
                      {book.category || "Book"} · {book.pageCount ?? "?"} pages
                    </p>
                    {(() => {
                      const s = saveStates[book.id];
                      // The persisted save-state map (when present) is the
                      // source of truth for "is a save in flight right now"
                      // and "when did the last successful save happen". Fall
                      // back to the books-list `updatedAt` for entries that
                      // pre-date the persisted map (e.g. older drafts that
                      // last saved before this feature shipped).
                      if (s?.status === "saving") {
                        return (
                          <p className="text-[10px] text-brown mt-1 inline-flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-brown animate-pulse" />
                            Saving…
                          </p>
                        );
                      }
                      if (s?.status === "error") {
                        return (
                          <p className="text-[10px] text-red-700 mt-1">
                            Save failed — re-open to retry.
                          </p>
                        );
                      }
                      const lastSavedTs = s?.lastSavedAt
                        ? s.lastSavedAt
                        : new Date(book.updatedAt).getTime();
                      return (
                        <p className="text-[10px] text-body-color/50 mt-1 inline-flex items-center gap-1">
                          <Check size={10} className="text-green-700" />
                          Last saved {formatRelativeAgo(lastSavedTs, now)}
                        </p>
                      );
                    })()}
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <button
                      onClick={() => handleOpenInStudio(book)}
                      disabled={openingId === book.id || (!!openingId && openingId !== book.id)}
                      className="text-[10px] font-bold uppercase tracking-widest text-brown hover:text-brown/70 transition-colors px-2 py-1 border border-border rounded-full flex items-center gap-1 disabled:opacity-40 disabled:cursor-wait"
                    >
                      {openingId === book.id ? (
                        <>
                          <Loader2 size={10} className="animate-spin" />
                          Opening…
                        </>
                      ) : (
                        <>
                          <ExternalLink size={10} />
                          Open
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => handleDelete(book.id)}
                      disabled={deletingId === book.id}
                      className="text-[10px] font-bold uppercase tracking-widest text-red-400 hover:text-red-600 transition-colors px-2 py-1 flex items-center justify-center"
                    >
                      {deletingId === book.id ? (
                        <Loader2 size={10} className="animate-spin" />
                      ) : (
                        <Trash2 size={10} />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
