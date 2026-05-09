import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth-server";
import AdminConsole from "./AdminConsole";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/");
  }

  if (!user.isAdmin) {
    return (
      <div className="min-h-screen bg-page-bg flex items-center justify-center px-4">
        <div className="bg-cream border border-border rounded-brand p-8 max-w-md text-center">
          <h1 className="font-serif text-[28px] text-brown mb-2">Admin only</h1>
          <p className="text-sm font-sans text-body-color">
            Your account isn&apos;t flagged as admin. Set <code>profiles.is_admin = true</code> for the owner row.
          </p>
        </div>
      </div>
    );
  }

  return <AdminConsole adminEmail={user.email} />;
}
