// Card payments for invoices through Stripe Checkout.
// GET ?i=<invoice id>&t=<pay token>            -> invoice summary (JSON)
// GET ?i=..&t=..&go=1                           -> { url } of a Stripe Checkout page
// GET ?i=..&t=..&sid=<checkout session id>      -> checks the payment, marks the invoice paid
const SB = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SITE = "https://heatitgasservicesltd.com/pay";
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Content-Type": "application/json", "Cache-Control": "no-store" };
const out = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: cors });

async function rec(col: string, id: string) {
  const r = await fetch(`${SB}/rest/v1/app_records?col=eq.${encodeURIComponent(col)}&id=eq.${encodeURIComponent(id)}&select=data`, { headers: H });
  const a = await r.json();
  return Array.isArray(a) && a[0] ? a[0].data : null;
}
async function save(col: string, id: string, data: unknown) {
  await fetch(`${SB}/rest/v1/app_records?col=eq.${encodeURIComponent(col)}&id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify({ data, updated_at: new Date().toISOString() }),
  });
}
const totals = (d: any) => {
  const sub = (d.items || []).reduce((s: number, i: any) => s + (+i.qty || 0) * (+i.price || 0), 0);
  const vat = sub * (+d.vat || 0) / 100;
  return { sub, vat, total: sub + vat };
};
async function stripe(key: string, path: string, body?: URLSearchParams) {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body,
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || "Stripe error");
  return j;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const u = new URL(req.url);
    const i = u.searchParams.get("i") || "", t = u.searchParams.get("t") || "";
    if (!i || !t) return out({ error: "This payment link is not complete." }, 400);
    const d = await rec("docs", i);
    if (!d || d.kind !== "invoice" || !d.payTok || d.payTok !== t) return out({ error: "This payment link is not valid. Please contact us." }, 404);
    const s = (await rec("settings", "company")) || {};
    const c = (d.customerId && await rec("customers", d.customerId)) || {};
    const tot = totals(d);
    const pence = Math.round(tot.total * 100);
    const info = { no: d.no, company: s.company || "Heat It Gas Services Ltd", phone: s.phone || "", email: s.email || "", customer: c.name || "", date: d.date || "", total: tot.total, sub: tot.sub, vat: tot.vat, vatRate: +d.vat || 0, items: (d.items || []).map((x: any) => ({ desc: x.desc, qty: x.qty, price: +x.price || 0 })), paid: d.status === "Paid" };

    const sid = u.searchParams.get("sid");
    if (sid) {
      if (info.paid) return out({ ...info, paid: true });
      if (!s.stripeKey) return out({ error: "Card payments are not set up." }, 400);
      const ses = await stripe(s.stripeKey, `checkout/sessions/${encodeURIComponent(sid)}`);
      if (ses.payment_status === "paid" && ses.metadata?.doc === i) {
        d.status = "Paid"; d.paidBy = "Card (Stripe)"; d.paidAt = new Date().toISOString(); d.paidAmount = (ses.amount_total || pence) / 100; d.stripeSession = sid; d.updated = Date.now();
        await save("docs", i, d);
        const cid = "pay-" + i;
        await fetch(`${SB}/rest/v1/app_records`, { method: "POST", headers: { ...H, Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ col: "comms", id: cid, data: { id: cid, type: "payment", from: c.phone || "", name: c.name || "", text: `Paid invoice ${d.no} by card: £${(d.paidAmount).toFixed(2)}`, at: Date.now(), done: false, updated: Date.now() }, updated_at: new Date().toISOString() }) });
        return out({ ...info, paid: true });
      }
      return out({ ...info, paid: false, notYet: true });
    }

    if (u.searchParams.get("go")) {
      if (info.paid) return out({ ...info, paid: true });
      if (!s.stripeKey) return out({ error: "Card payments are not set up yet. Please pay by bank transfer or contact us." }, 400);
      if (pence < 30) return out({ error: "This invoice has no amount to pay." }, 400);
      const back = `${SITE}?i=${encodeURIComponent(i)}&t=${encodeURIComponent(t)}`;
      const b = new URLSearchParams({
        mode: "payment",
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "gbp",
        "line_items[0][price_data][unit_amount]": String(pence),
        "line_items[0][price_data][product_data][name]": `Invoice ${d.no}`,
        "line_items[0][price_data][product_data][description]": (d.items || []).map((x: any) => x.desc).filter(Boolean).join(", ").slice(0, 400) || info.company,
        "metadata[doc]": i,
        "metadata[invoice]": String(d.no || ""),
        "payment_intent_data[description]": `Invoice ${d.no} - ${c.name || ""}`.trim(),
        "payment_intent_data[metadata][invoice]": String(d.no || ""),
        client_reference_id: String(d.no || i).replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 200),
        success_url: back + "&sid={CHECKOUT_SESSION_ID}",
        cancel_url: back,
      });
      if (c.email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) b.set("customer_email", c.email);
      const ses = await stripe(s.stripeKey, "checkout/sessions", b);
      return out({ url: ses.url });
    }
    return out(info);
  } catch (e) {
    return out({ error: "Something went wrong: " + String((e as Error)?.message || e).slice(0, 200) }, 500);
  }
});
