import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

// Website booking form -> a new customer + job in the Heat It app.
const ALLOWED = ['https://heatitgasservicesltd.com', 'https://www.heatitgasservicesltd.com', 'https://app.heatitgasservicesltd.com'];
const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, accept',
  'Vary': 'Origin'
});
const clip = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
const TYPE: Record<string, string> = {
  'Boiler service': 'Annual service', 'Landlord gas safety certificate (CP12)': 'Gas safety check', 'Gas safety inspection': 'Gas safety check',
  'Boiler repair': 'Breakdown', 'Emergency call-out': 'Breakdown', 'Plumbing repair': 'Repair', 'Boiler installation': 'Boiler install'
};

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: h });
  try {
    const ct = req.headers.get('content-type') || '';
    let f: Record<string, unknown> = {};
    if (ct.includes('application/json')) f = await req.json();
    else { const fd = await req.formData(); fd.forEach((v, k) => { if (typeof v === 'string') f[k] = v; }); }
    if (clip(f._gotcha, 200)) return Response.json({ ok: true }, { headers: h }); // bot trap
    const name = clip(f.n, 120), phone = clip(f.p, 40), email = clip(f.email, 160).toLowerCase(), pc = clip(f.pc, 12).toUpperCase(),
      addr = clip(f.a, 200), service = clip(f.s, 80) || 'Something else', issue = clip(f.i, 3000), times = clip(f.t, 200);
    if (!name || !phone || !issue) return Response.json({ ok: false, error: 'Please fill in your name, phone and the issue.' }, { status: 400, headers: h });
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Response.json({ ok: false, error: 'Please check your email address.' }, { status: 400, headers: h });

    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    // Simple flood guard: at most 5 requests per IP per hour.
    if (ip) {
      const since = new Date(Date.now() - 3600e3).toISOString();
      const { count } = await sb.from('booking_log').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('created_at', since);
      if ((count || 0) >= 5) return Response.json({ ok: false, error: 'Too many requests. Please call 020 8138 9231.' }, { status: 429, headers: h });
    }
    await sb.from('booking_log').insert({ ip, payload: { name, phone, email, pc, addr, service, issue, times } });

    const now = Date.now();
    const key = (email || phone).replace(/[^A-Za-z0-9]/g, '').slice(0, 60);
    const custId = 'web' + key;
    const { data: existing } = await sb.from('app_records').select('data').eq('col', 'customers').eq('id', custId).maybeSingle();
    const address = [addr, pc].filter(Boolean).join(', ');
    const prev = (existing?.data || {}) as Record<string, string>;
    const cust = { ...prev, id: custId, name: name || prev.name, phone: phone || prev.phone, email: email || prev.email || '',
      address: prev.address || address, props: prev.props || '', notes: prev.notes || 'Added from a website booking', updated: now };
    if (prev.address && address && !String(prev.props || '').includes(address) && prev.address !== address) cust.props = [prev.props, address].filter(Boolean).join('\n');

    const date = ''; // agreed with the customer later
    const jobId = 'wb' + now.toString(36) + Math.random().toString(36).slice(2, 6);
    const notes = ['WEBSITE BOOKING REQUEST', 'Service: ' + service, 'Name: ' + name, 'Phone: ' + phone, email ? 'Email: ' + email : '',
      addr ? 'Address: ' + addr : '', pc ? 'Postcode: ' + pc : '', times ? 'Preferred times: ' + times : '', '', 'Issue:', issue].filter((x, i) => x !== '' || i === 8).join('\n');
    const job = { id: jobId, customerId: custId, address: address || cust.address || '', date, time: '', type: TYPE[service] || 'Other',
      status: 'Request', source: 'Website', title: service + ' - ' + name, service, preferred: times, issue, notes, updated: now };

    const { error } = await sb.from('app_records').upsert([
      { col: 'customers', id: custId, data: cust, updated_at: new Date().toISOString() },
      { col: 'jobs', id: jobId, data: job, updated_at: new Date().toISOString() }
    ]);
    if (error) throw error;
    return Response.json({ ok: true }, { headers: h });
  } catch (e) {
    console.error(e);
    return Response.json({ ok: false, error: 'Something went wrong. Please call 020 8138 9231.' }, { status: 500, headers: h });
  }
});

