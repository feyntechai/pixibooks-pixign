import nodemailer from "nodemailer";

// Customer-supplied fields (book titles, names, addresses) are user-controlled,
// so any unescaped interpolation into the HTML body is stored XSS at the
// recipient. Apply this to every `${...}` that comes from user data.
function esc(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface ShippingAddressData {
  fullName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  pinCode: string;
}

interface OrderRecord {
  orderId: string;
  customerName: string | null;
  customerEmail: string | null;
  shippingAddress?: ShippingAddressData | unknown;
  bookDetails: unknown;
  totalAmount: number;
  razorpayPaymentId: string | null;
}

function createTransport() {
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
}

export async function sendOrderConfirmationEmail(order: OrderRecord): Promise<void> {
  const transport = createTransport();
  if (!transport) {
    console.log("SMTP not configured, skipping email");
    return;
  }

  if (!order.customerEmail) {
    console.log("No customer email, skipping");
    return;
  }

  const fromEmail = process.env.EMAIL_FROM || process.env.SMTP_USER;
  const books = Array.isArray(order.bookDetails) ? order.bookDetails : [];

  const bookRows = books
    .map(
      (b: Record<string, unknown>) =>
        `<tr>
          <td style="padding:8px 12px;border-bottom:1px solid #eee;font-family:Georgia,serif;color:#3E2F2F;">${esc(b.coverTitle)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #eee;color:#666;">${esc(b.category)} · ${esc(b.size)} · ${esc(b.pageCount)} pages</td>
          <td style="padding:8px 12px;border-bottom:1px solid #eee;text-align:right;color:#3E2F2F;">Rs. ${Number(b.price).toLocaleString("en-IN")}</td>
        </tr>`
    )
    .join("");

  const addr = order.shippingAddress as ShippingAddressData | undefined;
  const addressBlock = addr ? `
        <div style="background:#F5EFE6;padding:16px;border-radius:8px;margin-bottom:16px;">
          <p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#7A6A5E;font-weight:bold;">Shipping To</p>
          <p style="margin:0;font-size:14px;color:#3E2F2F;font-weight:600;">${esc(addr.fullName)}</p>
          <p style="margin:2px 0 0;font-size:13px;color:#666;">${esc(addr.addressLine1)}${addr.addressLine2 ? `, ${esc(addr.addressLine2)}` : ""}</p>
          <p style="margin:2px 0 0;font-size:13px;color:#666;">${esc(addr.city)}, ${esc(addr.state)} — ${esc(addr.pinCode)}</p>
          <p style="margin:4px 0 0;font-size:13px;color:#666;">Phone: ${esc(addr.phone)}</p>
        </div>` : "";

  const html = `
    <div style="max-width:600px;margin:0 auto;font-family:system-ui,-apple-system,sans-serif;color:#3E2F2F;">
      <div style="background:#F5EFE6;padding:32px;text-align:center;border-radius:12px 12px 0 0;">
        <h1 style="font-family:Georgia,serif;font-size:28px;margin:0 0 8px;color:#3E2F2F;">Order Confirmed!</h1>
        <p style="color:#7A6A5E;margin:0;font-size:14px;">Thank you for your order, ${esc(order.customerName || "there")}.</p>
      </div>
      <div style="background:#fff;padding:24px 32px;border:1px solid #eee;border-top:none;">
        <p style="font-size:14px;color:#666;margin:0 0 16px;">
          <strong>Order ID:</strong> ${esc(order.orderId)}<br/>
          <strong>Payment ID:</strong> ${esc(order.razorpayPaymentId || "N/A")}
        </p>
        ${addressBlock}
        <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
          <thead>
            <tr style="background:#F5EFE6;">
              <th style="padding:8px 12px;text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#7A6A5E;">Book</th>
              <th style="padding:8px 12px;text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#7A6A5E;">Details</th>
              <th style="padding:8px 12px;text-align:right;font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#7A6A5E;">Price</th>
            </tr>
          </thead>
          <tbody>
            ${bookRows}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2" style="padding:12px;text-align:right;font-weight:bold;font-size:16px;">Total</td>
              <td style="padding:12px;text-align:right;font-weight:bold;font-size:16px;font-family:Georgia,serif;">Rs. ${order.totalAmount.toLocaleString("en-IN")}</td>
            </tr>
          </tfoot>
        </table>
        <div style="background:#F5EFE6;padding:16px;border-radius:8px;margin-top:16px;">
          <p style="margin:0;font-size:13px;color:#7A6A5E;">
            Your photo books are now being prepared for printing. You'll receive your beautifully crafted PixiBooks within 7-10 business days.
          </p>
        </div>
      </div>
      <div style="padding:16px 32px;text-align:center;color:#999;font-size:12px;">
        <p>PixiBooks by Pixign, Ahmedabad, India</p>
      </div>
    </div>
  `;

  await transport.sendMail({
    from: `"PixiBooks" <${fromEmail}>`,
    to: order.customerEmail,
    subject: `Order Confirmed — ${order.orderId}`,
    html,
  });
}
