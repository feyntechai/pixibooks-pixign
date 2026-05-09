"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Menu, X, User, LogOut, ChevronDown, BookOpen, Package } from "lucide-react";
import { useSession, signOut } from "@/lib/auth-client";
import { Button } from "./Button";
import { Container } from "./Container";
import { AuthModal } from "./AuthModal";
import { cn } from "@/lib/utils";

export function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authTab, setAuthTab] = useState<"login" | "signup">("login");
  const [authRedirectToCreate, setAuthRedirectToCreate] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const { data: session, status } = useSession();
  const router = useRouter();

  const handleStartBookClick = (e: React.MouseEvent) => {
    if (status === "loading") {
      e.preventDefault();
      return;
    }
    if (!session?.user) {
      e.preventDefault();
      setMobileOpen(false);
      setAuthTab("login");
      setAuthRedirectToCreate(true);
      setAuthOpen(true);
    } else {
      setMobileOpen(false);
    }
  };

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const openAuth = (tab: "login" | "signup") => {
    setAuthTab(tab);
    setAuthRedirectToCreate(false);
    setAuthOpen(true);
    setMobileOpen(false);
  };

  const links = [
    { name: "Our Story", href: "#why" },
    { name: "How It Works", href: "#how-it-works" },
    { name: "Pricing", href: "#pricing" },
  ];

  const userInitial = session?.user?.name?.charAt(0)?.toUpperCase() || session?.user?.email?.charAt(0)?.toUpperCase() || "U";

  return (
    <>
      <header
        className={cn(
          "fixed top-0 left-0 right-0 z-[200] transition-all duration-200 border-b border-border h-[56px] md:h-[64px] flex items-center",
          isScrolled
            ? "backdrop-blur-sm bg-cream/90 shadow-[0_1px_12px_rgba(62,47,47,0.06)]"
            : "bg-cream"
        )}
      >
        <Container className="w-full flex justify-between items-center md:grid md:grid-cols-[1fr_auto_1fr] md:items-center">
          <Link href="/" className="font-serif font-bold text-[30px] shrink-0 md:justify-self-start">
            <span className="text-blush">Pixi</span>
            <span className="text-brown">Books</span>
          </Link>

          <nav className="hidden md:flex items-center justify-center gap-8">
            {links.map((link) => (
              <Link
                key={link.name}
                href={link.href}
                className="group relative font-sans text-[14px] font-medium text-body-color hover:text-brown transition-colors py-1"
              >
                {link.name}
                <span className="absolute bottom-0 left-0 h-[1.5px] w-0 bg-brown transition-all duration-200 group-hover:w-full" />
              </Link>
            ))}
          </nav>

          <div className="hidden md:flex items-center justify-end md:justify-self-end shrink-0 gap-3">
            {status === "loading" ? (
              <div className="w-8 h-8 rounded-full bg-border animate-pulse" />
            ) : session?.user ? (
              <div className="relative" ref={dropdownRef}>
                <button
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="flex items-center gap-2 text-brown hover:opacity-80 transition-opacity"
                >
                  <div className="w-8 h-8 rounded-full bg-brown text-cream flex items-center justify-center text-sm font-serif font-bold">
                    {userInitial}
                  </div>
                  <span className="font-sans text-sm font-medium max-w-[120px] truncate hidden lg:block">
                    {session.user.name || session.user.email?.split("@")[0]}
                  </span>
                  <ChevronDown size={14} className={cn("transition-transform", dropdownOpen && "rotate-180")} />
                </button>
                {dropdownOpen && (
                  <div className="absolute right-0 top-[calc(100%+8px)] bg-white border border-border rounded-brand shadow-book py-1 min-w-[180px] z-50">
                    <div className="px-4 py-2.5 border-b border-border/50">
                      <p className="font-sans text-sm font-medium text-brown truncate">{session.user.name || "User"}</p>
                      <p className="font-sans text-[11px] text-body-color/60 truncate">{session.user.email}</p>
                    </div>
                    <Link
                      href="/profile"
                      onClick={() => setDropdownOpen(false)}
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-sans text-body-color hover:bg-cream hover:text-brown transition-colors"
                    >
                      <User size={14} />
                      Profile
                    </Link>
                    <Link
                      href="/my-books"
                      onClick={() => setDropdownOpen(false)}
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-sans text-body-color hover:bg-cream hover:text-brown transition-colors"
                    >
                      <BookOpen size={14} />
                      My Books
                    </Link>
                    <Link
                      href="/orders"
                      onClick={() => setDropdownOpen(false)}
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-sans text-body-color hover:bg-cream hover:text-brown transition-colors"
                    >
                      <Package size={14} />
                      Orders
                    </Link>
                    <div className="border-t border-border/50" />
                    <button
                      onClick={() => { setDropdownOpen(false); signOut({ callbackUrl: "/" }); }}
                      className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-sans text-body-color hover:bg-cream hover:text-brown transition-colors"
                    >
                      <LogOut size={14} />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <button
                  onClick={() => openAuth("login")}
                  className="font-sans text-[13px] font-medium text-body-color hover:text-brown transition-colors px-3 py-1.5"
                >
                  Log In
                </button>
                <Link href="/create" tabIndex={-1} onClick={handleStartBookClick}>
                  <Button variant="primary" className="max-w-[200px] px-5 py-2 text-[11px] lg:px-8 lg:py-3 lg:text-[12px] whitespace-nowrap">START YOUR BOOK</Button>
                </Link>
              </>
            )}
          </div>

          <button
            className="md:hidden text-brown p-2"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle Menu"
          >
            {mobileOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
        </Container>
      </header>

      <div
        className={cn(
          "fixed inset-0 z-[190] bg-cream pt-[56px] transition-transform duration-300 ease-in-out md:hidden",
          mobileOpen ? "translate-y-0" : "-translate-y-full"
        )}
      >
        <div className="flex flex-col p-4">
          <nav className="flex flex-col gap-2 mb-8">
            {links.map((link) => (
              <Link
                key={link.name}
                href={link.href}
                className="font-sans text-[16px] font-medium text-body-color py-4 border-b border-border/50"
                onClick={() => setMobileOpen(false)}
              >
                {link.name}
              </Link>
            ))}
          </nav>

          {session?.user ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3 px-1 py-3 border-b border-border/50">
                <div className="w-10 h-10 rounded-full bg-brown text-cream flex items-center justify-center text-lg font-serif font-bold">
                  {userInitial}
                </div>
                <div>
                  <p className="font-sans text-sm font-medium text-brown">{session.user.name || "User"}</p>
                  <p className="font-sans text-[12px] text-body-color/60">{session.user.email}</p>
                </div>
              </div>
              <Link href="/create" tabIndex={-1} onClick={() => setMobileOpen(false)}>
                <Button variant="primary" className="w-full">
                  START YOUR BOOK
                </Button>
              </Link>
              <Link
                href="/profile"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 py-3 text-sm font-sans text-body-color hover:text-brown transition-colors"
              >
                <User size={14} />
                Profile
              </Link>
              <Link
                href="/my-books"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 py-3 text-sm font-sans text-body-color hover:text-brown transition-colors"
              >
                <BookOpen size={14} />
                My Books
              </Link>
              <Link
                href="/orders"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 py-3 text-sm font-sans text-body-color hover:text-brown transition-colors"
              >
                <Package size={14} />
                Orders
              </Link>
              <button
                onClick={() => { setMobileOpen(false); signOut({ callbackUrl: "/" }); }}
                className="flex items-center justify-center gap-2 py-3 text-sm font-sans text-body-color hover:text-brown transition-colors border-t border-border/50 mt-1"
              >
                <LogOut size={14} />
                Sign Out
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <Link href="/create" tabIndex={-1} onClick={handleStartBookClick}>
                <Button variant="primary" className="w-full">
                  START YOUR BOOK
                </Button>
              </Link>
              <button
                onClick={() => openAuth("login")}
                className="py-3 text-sm font-sans font-medium text-brown hover:underline"
              >
                Log In / Sign Up
              </button>
            </div>
          )}
        </div>
      </div>

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        defaultTab={authTab}
        onSuccess={() => { if (authRedirectToCreate) router.push("/create"); }}
      />
    </>
  );
}
