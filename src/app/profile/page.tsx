"use client";

import { useState, useEffect } from "react";
import { useSession, signOut } from "@/lib/auth-client";
import { useRouter } from "next/navigation";
import { User, Mail, Phone, Save, ArrowLeft, LogOut, MapPin, Plus, Pencil, Trash2, Star, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Navbar } from "@/components/ui/Navbar";
import { INDIAN_STATES } from "@/lib/indianStates";

interface ProfileData {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  image: string | null;
}

interface SavedAddress {
  id: string;
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  pinCode: string;
  isDefault: boolean;
}

export default function ProfilePage() {
  const { status, update } = useSession();
  const router = useRouter();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [addressList, setAddressList] = useState<SavedAddress[]>([]);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddress, setEditingAddress] = useState<SavedAddress | null>(null);
  const [addrForm, setAddrForm] = useState({ fullName: "", phone: "", addressLine1: "", addressLine2: "", city: "", state: "", pinCode: "" });
  const [addrErrors, setAddrErrors] = useState<Record<string, string>>({});
  const [addrSaving, setAddrSaving] = useState(false);
  const [addrMessage, setAddrMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  // Per-address in-flight set for delete + set-default. Without this, clicking
  // either icon multiple times before the response lands fires duplicate
  // requests — set-default in particular sends multiple PATCHes that race
  // each other, and delete is destructive so a double-click is genuinely bad.
  const [addrPending, setAddrPending] = useState<Set<string>>(() => new Set());
  const markAddrPending = (id: string, on: boolean) => {
    setAddrPending(prev => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });
  };

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/");
    }
  }, [status, router]);

  useEffect(() => {
    if (status === "authenticated") {
      fetch("/api/user/profile")
        .then((res) => res.json())
        .then((data: ProfileData) => {
          setProfile(data);
          setName(data.name || "");
          setPhone(data.phone || "");
        })
        .catch(() => setMessage({ type: "error", text: "Failed to load profile" }));

      fetch("/api/user/addresses")
        .then(res => res.json())
        .then(data => setAddressList(data.addresses || []))
        .catch(() => {});
    }
  }, [status]);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phone: phone.trim() }),
      });
      if (!res.ok) throw new Error("Failed to update");
      const updated: ProfileData = await res.json();
      setProfile(updated);
      await update({ name: updated.name, phone: updated.phone });
      setMessage({ type: "success", text: "Profile updated successfully" });
    } catch {
      setMessage({ type: "error", text: "Failed to update profile" });
    } finally {
      setSaving(false);
    }
  };

  const resetAddrForm = (clearMessage = true) => {
    setAddrForm({ fullName: "", phone: "", addressLine1: "", addressLine2: "", city: "", state: "", pinCode: "" });
    setAddrErrors({});
    setEditingAddress(null);
    setShowAddressForm(false);
    if (clearMessage) setAddrMessage(null);
  };

  const openNewAddrForm = () => {
    setAddrForm({ fullName: profile?.name || "", phone: profile?.phone || "", addressLine1: "", addressLine2: "", city: "", state: "", pinCode: "" });
    setEditingAddress(null);
    setShowAddressForm(true);
    setAddrErrors({});
    setAddrMessage(null);
  };

  const openEditAddrForm = (addr: SavedAddress) => {
    setAddrForm({ fullName: addr.fullName, phone: addr.phone, addressLine1: addr.addressLine1, addressLine2: addr.addressLine2 || "", city: addr.city, state: addr.state, pinCode: addr.pinCode });
    setEditingAddress(addr);
    setShowAddressForm(true);
    setAddrErrors({});
    setAddrMessage(null);
  };

  const validateAddr = () => {
    const errors: Record<string, string> = {};
    if (!addrForm.fullName.trim()) errors.fullName = "Required";
    if (!addrForm.phone.trim()) errors.phone = "Required";
    if (!addrForm.addressLine1.trim()) errors.addressLine1 = "Required";
    if (!addrForm.city.trim()) errors.city = "Required";
    if (!addrForm.state) errors.state = "Required";
    if (!addrForm.pinCode.trim()) errors.pinCode = "Required";
    else if (!/^\d{6}$/.test(addrForm.pinCode.trim())) errors.pinCode = "Must be 6 digits";
    setAddrErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleAddrSubmit = async () => {
    if (!validateAddr()) return;
    setAddrSaving(true);
    try {
      if (editingAddress) {
        const res = await fetch("/api/user/addresses", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editingAddress.id, ...addrForm }),
        });
        if (!res.ok) throw new Error();
        const updated = await res.json();
        setAddressList(prev => prev.map(a => a.id === updated.id ? updated : a));
        setAddrMessage({ type: "success", text: "Address updated" });
      } else {
        const res = await fetch("/api/user/addresses", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...addrForm, isDefault: addressList.length === 0 }),
        });
        if (!res.ok) throw new Error();
        const created = await res.json();
        setAddressList(prev => [...prev, created]);
        setAddrMessage({ type: "success", text: "Address saved" });
      }
      resetAddrForm(false);
    } catch {
      setAddrMessage({ type: "error", text: "Failed to save address" });
    } finally {
      setAddrSaving(false);
    }
  };

  const handleDeleteAddr = async (id: string) => {
    if (addrPending.has(id)) return;
    if (typeof window !== "undefined" && !window.confirm("Delete this address?")) return;
    markAddrPending(id, true);
    try {
      const deletedAddr = addressList.find(a => a.id === id);
      const res = await fetch(`/api/user/addresses?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setAddressList(prev => {
        const remaining = prev.filter(a => a.id !== id);
        if (deletedAddr?.isDefault && remaining.length > 0 && !remaining.some(a => a.isDefault)) {
          remaining[0] = { ...remaining[0], isDefault: true };
        }
        return remaining;
      });
      setAddrMessage({ type: "success", text: "Address deleted." });
    } catch {
      setAddrMessage({ type: "error", text: "Failed to delete address" });
    } finally {
      markAddrPending(id, false);
    }
  };

  const handleSetDefault = async (id: string) => {
    if (addrPending.has(id)) return;
    markAddrPending(id, true);
    try {
      const res = await fetch("/api/user/addresses", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, isDefault: true }),
      });
      if (!res.ok) throw new Error();
      setAddressList(prev => prev.map(a => ({ ...a, isDefault: a.id === id })));
      setAddrMessage({ type: "success", text: "Default address updated." });
    } catch {
      setAddrMessage({ type: "error", text: "Failed to set default" });
    } finally {
      markAddrPending(id, false);
    }
  };

  if (status === "loading" || !profile) {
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
        <div className="max-w-[480px] mx-auto px-4">
          <button
            onClick={() => router.back()}
            className="flex items-center gap-1.5 text-sm font-sans text-body-color hover:text-brown transition-colors mb-6"
          >
            <ArrowLeft size={14} />
            Back
          </button>

          <h1 className="font-serif text-[28px] text-brown mb-1">Your Profile</h1>
          <p className="font-sans text-sm text-body-color mb-8">Manage your account details.</p>

          <div className="bg-white border border-border rounded-brand p-6 space-y-5">
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-2">
                <Mail size={12} />
                Email
              </label>
              <input
                type="email"
                value={profile.email}
                disabled
                className="w-full border border-border/60 rounded-brand px-4 py-3 bg-cream/50 font-sans text-sm text-body-color cursor-not-allowed"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-2">
                <User size={12} />
                Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
                className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none transition-colors"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-2">
                <Phone size={12} />
                Phone
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full border border-border rounded-brand px-4 py-3 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none transition-colors"
              />
            </div>

            {message && (
              <p className={`text-sm font-sans ${message.type === "success" ? "text-green-600" : "text-red-500"}`}>
                {message.text}
              </p>
            )}

            <Button onClick={handleSave} disabled={saving} className="w-full py-3 flex items-center justify-center gap-2">
              <Save size={14} />
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </div>

          <div className="mt-10">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-serif text-[22px] text-brown flex items-center gap-2">
                <MapPin size={18} />
                Saved Addresses
              </h2>
              {!showAddressForm && (
                <button onClick={openNewAddrForm} className="flex items-center gap-1 text-sm font-sans text-brown hover:text-brown/70 transition-colors">
                  <Plus size={14} />
                  Add
                </button>
              )}
            </div>

            {addrMessage && (
              <p className={`text-sm font-sans mb-3 ${addrMessage.type === "success" ? "text-green-600" : "text-red-500"}`}>
                {addrMessage.text}
              </p>
            )}

            {showAddressForm && (
              <div className="bg-white border border-border rounded-brand p-5 mb-4">
                <div className="flex items-center justify-between mb-4">
                  <p className="text-[11px] font-sans uppercase tracking-widest text-body-color/70 font-bold">
                    {editingAddress ? "Edit Address" : "New Address"}
                  </p>
                  <button onClick={() => resetAddrForm()} className="text-xs text-body-color hover:text-brown">Cancel</button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1 block">Full Name *</label>
                    <input type="text" value={addrForm.fullName} onChange={e => setAddrForm(p => ({ ...p, fullName: e.target.value }))} className="w-full border border-border rounded-brand px-3 py-2 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addrErrors.fullName && <p className="text-red-500 text-xs mt-0.5">{addrErrors.fullName}</p>}
                  </div>
                  <div>
                    <label className="text-[10px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1 block">Phone *</label>
                    <input type="tel" value={addrForm.phone} onChange={e => setAddrForm(p => ({ ...p, phone: e.target.value }))} className="w-full border border-border rounded-brand px-3 py-2 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addrErrors.phone && <p className="text-red-500 text-xs mt-0.5">{addrErrors.phone}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1 block">Address Line 1 *</label>
                    <input type="text" value={addrForm.addressLine1} onChange={e => setAddrForm(p => ({ ...p, addressLine1: e.target.value }))} placeholder="House/flat number, street" className="w-full border border-border rounded-brand px-3 py-2 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addrErrors.addressLine1 && <p className="text-red-500 text-xs mt-0.5">{addrErrors.addressLine1}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1 block">Address Line 2</label>
                    <input type="text" value={addrForm.addressLine2} onChange={e => setAddrForm(p => ({ ...p, addressLine2: e.target.value }))} placeholder="Landmark (optional)" className="w-full border border-border rounded-brand px-3 py-2 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                  </div>
                  <div>
                    <label className="text-[10px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1 block">City *</label>
                    <input type="text" value={addrForm.city} onChange={e => setAddrForm(p => ({ ...p, city: e.target.value }))} className="w-full border border-border rounded-brand px-3 py-2 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addrErrors.city && <p className="text-red-500 text-xs mt-0.5">{addrErrors.city}</p>}
                  </div>
                  <div>
                    <label className="text-[10px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1 block">PIN Code *</label>
                    <input type="text" value={addrForm.pinCode} onChange={e => setAddrForm(p => ({ ...p, pinCode: e.target.value.replace(/\D/g, "").slice(0, 6) }))} maxLength={6} className="w-full border border-border rounded-brand px-3 py-2 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none" />
                    {addrErrors.pinCode && <p className="text-red-500 text-xs mt-0.5">{addrErrors.pinCode}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-sans uppercase tracking-widest text-body-color/70 font-bold mb-1 block">State *</label>
                    <select value={addrForm.state} onChange={e => setAddrForm(p => ({ ...p, state: e.target.value }))} className="w-full border border-border rounded-brand px-3 py-2 bg-white font-sans text-sm text-brown focus:border-brown focus:outline-none">
                      <option value="">Select state</option>
                      {INDIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                    {addrErrors.state && <p className="text-red-500 text-xs mt-0.5">{addrErrors.state}</p>}
                  </div>
                </div>
                <Button onClick={handleAddrSubmit} disabled={addrSaving} className="w-full py-2.5 mt-4 flex items-center justify-center gap-2 text-sm">
                  <Save size={14} />
                  {addrSaving ? "Saving..." : editingAddress ? "Update Address" : "Save Address"}
                </Button>
              </div>
            )}

            {addressList.length === 0 && !showAddressForm ? (
              <div className="bg-white border border-border rounded-brand p-8 text-center">
                <MapPin size={32} className="mx-auto text-body-color/30 mb-3" />
                <p className="text-sm text-body-color font-sans mb-3">No saved addresses yet.</p>
                <button onClick={openNewAddrForm} className="text-sm text-brown font-medium hover:underline">
                  Add your first address
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {addressList.map(addr => (
                  <div key={addr.id} className="bg-white border border-border rounded-brand p-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-sans text-sm text-brown font-medium flex items-center gap-1.5">
                          {addr.fullName}
                          {addr.isDefault && <span className="inline-flex items-center gap-0.5 text-[10px] font-sans uppercase tracking-wider text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded-full"><Star size={8} />Default</span>}
                        </p>
                        <p className="font-sans text-xs text-body-color mt-0.5">{addr.addressLine1}{addr.addressLine2 ? `, ${addr.addressLine2}` : ""}</p>
                        <p className="font-sans text-xs text-body-color">{addr.city}, {addr.state} — {addr.pinCode}</p>
                        <p className="font-sans text-xs text-body-color/60 mt-0.5">Phone: {addr.phone}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {!addr.isDefault && (
                          <button
                            onClick={() => handleSetDefault(addr.id)}
                            disabled={addrPending.has(addr.id)}
                            title="Set as default"
                            className="p-1.5 text-body-color/50 hover:text-amber-600 transition-colors disabled:opacity-40 disabled:cursor-wait"
                          >
                            {addrPending.has(addr.id) ? <Loader2 size={14} className="animate-spin" /> : <Star size={14} />}
                          </button>
                        )}
                        <button
                          onClick={() => openEditAddrForm(addr)}
                          disabled={addrPending.has(addr.id)}
                          title="Edit"
                          className="p-1.5 text-body-color/50 hover:text-brown transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          onClick={() => handleDeleteAddr(addr.id)}
                          disabled={addrPending.has(addr.id)}
                          title="Delete"
                          className="p-1.5 text-body-color/50 hover:text-red-500 transition-colors disabled:opacity-40 disabled:cursor-wait"
                        >
                          {addrPending.has(addr.id) ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => signOut({ callbackUrl: "/" })}
            className="flex items-center justify-center gap-2 w-full mt-8 py-3 text-sm font-sans text-body-color hover:text-red-500 transition-colors"
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </div>
    </>
  );
}
