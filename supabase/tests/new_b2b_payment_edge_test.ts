// @ts-nocheck -- Deno script, not part of the app's TypeScript project
// Runs the REAL new-b2b-payments handler against an in-memory database and a fake Razorpay API (no network, no secrets).
//   deno run --no-lock --allow-env --allow-net --allow-read --node-modules-dir=none supabase/tests/new_b2b_payment_edge_test.ts
// The live end-to-end test is new_razorpay_b2b_payment_test.cjs; the SQL rules are in new_b2b_01_payment_confirmation.sql.
const env: Record<string, string> = {
  SUPABASE_URL: "http://db.test",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  RAZORPAY_KEY_ID: "rzp_test_x",
  RAZORPAY_KEY_SECRET: "unit-test-secret",
}
for (const [k, v] of Object.entries(env)) Deno.env.set(k, v)

let po: any, requests: any[], payments: Record<string, any[]>, markPaidCalls: number, ordersCreated: number
function reset(status?: string) {
  po = {
    id: "po1", po_number: "PO-1", conversation_id: "c1", status: "AWAITING_PAYMENT", payment_status: "UNPAID",
    total_amount: 2500, manufacturer_user_id: "maker", supplier_user_id: "supplier",
  }
  requests = status ? [request("r1", "order_1", status)] : []
  payments = {}
  markPaidCalls = 0
  ordersCreated = 0
}
function request(id: string, orderId: string, status: string) {
  return {
    id, status, razorpay_order_id: orderId, purchase_order_id: "po1", conversation_id: "c1", razorpay_mode: "test",
    manufacturer_user_id: "maker", supplier_user_id: "supplier", amount_paise: 250000, agreed_amount_inr: 2500,
    created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 3600e3).toISOString(),
  }
}
function pay(orderId: string, status: string, extra: Record<string, unknown> = {}) {
  const p = { id: `pay_${orderId}_${status}`, order_id: orderId, status, amount: 250000, currency: "INR", method: "upi", ...extra }
  ;(payments[orderId] ??= []).push(p)
  return p
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

function rpc(name: string, a: any) {
  const r = requests.find((x) => x.id === a.p_payment_request_id)
  if (name === "new_b2b_payment_mark_paid") {
    markPaidCalls++
    if (r.status === "PAID" || ["CANCELLED", "REFUNDED"].includes(r.status)) return r
    Object.assign(r, { status: "PAID", razorpay_payment_id: a.p_razorpay_payment_id })
    Object.assign(po, { status: "CONFIRMED", payment_status: "PAID" })
    return r
  }
  if (name === "new_b2b_payment_mark_failed") {
    if (r.status !== "PAID" && !a.p_cancelled_only) r.status = "FAILED"
    return r
  }
  if (name === "new_b2b_payment_open_by_manufacturer") {
    const row = request("r-new", a.p_razorpay_order_id, "CREATED")
    requests.push(row)
    return row
  }
  throw new Error(`unexpected rpc ${name}`)
}
globalThis.fetch = async (input: any, init: any = {}) => {
  const url = new URL(typeof input === "string" ? input : (input.url ?? String(input)))
  const parts = url.pathname.split("/").filter(Boolean)
  if (url.host === "api.razorpay.com") {
    if (parts[1] === "orders" && parts[3] === "payments") return reply({ items: payments[parts[2]] ?? [] })
    if (parts[1] === "orders") {
      ordersCreated++
      return reply({ id: "order_new", amount: JSON.parse(init.body).amount })
    }
    const p = Object.values(payments).flat().find((x) => x.id === parts[2])
    if (parts[3] === "capture") p.status = "captured"
    return p ? reply(p) : reply({ error: { description: "not found" } }, 404)
  }
  const auth = new Headers(init.headers).get("Authorization") ?? ""
  if (parts[0] === "auth") return reply({ id: auth.replace("Bearer ", ""), aud: "authenticated" })
  if (parts[2] === "rpc") return reply(rpc(parts[3], JSON.parse(init.body)))
  const table: any[] =
    parts[2] === "new_supplier_payment_requests" ? requests
    : parts[2] === "new_purchase_orders" ? [po]
    : parts[2] === "new_business_conversations" ? [{ id: "c1" }]
    : []
  const rows = table.filter((row) =>
    [...url.searchParams].every(([k, v]) => {
      if (v.startsWith("eq.")) return String(row[k]) === v.slice(3)
      if (v.startsWith("in.")) return v.slice(4, -1).split(",").includes(String(row[k]))
      if (v.startsWith("gte.")) return new Date(row[k]) >= new Date(v.slice(4))
      return true
    }))
  return reply(rows)
}

let handler: (r: Request) => Promise<Response>
;(Deno as any).serve = (h: any) => { handler = h }
const target = "../functions/new-b2b-payments/index.ts" // a variable, so tsc does not follow Deno-only imports
await import(target)

async function call(user: string, body: Record<string, unknown>) {
  const res = await handler(new Request("http://fn.test", {
    method: "POST", headers: { Authorization: `Bearer ${user}` }, body: JSON.stringify(body),
  }))
  return { status: res.status, body: await res.json() }
}
async function sign(orderId: string, paymentId: string) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey("raw", enc.encode(env.RAZORPAY_KEY_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${orderId}|${paymentId}`))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")
}
const verify = async (user: string, p: any, signature?: string) =>
  call(user, {
    action: "verify", paymentRequestId: "r1", razorpay_order_id: "order_1", razorpay_payment_id: p.id,
    razorpay_signature: signature ?? (await sign("order_1", p.id)),
  })

let failed = 0
async function check(name: string, fn: () => Promise<Record<string, [unknown, unknown]>>) {
  try {
    const bad = Object.entries(await fn()).filter(([, [got, want]]) => got !== want)
    if (bad.length) failed++
    console.log(`${bad.length ? "FAIL" : "PASS"} ${name}${bad.map(([k, [g, w]]) => ` | ${k}: got ${g}, want ${w}`).join("")}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name} | threw ${err}`)
  }
}

await check("manufacturer Pay Now opens one order for the PO total", async () => {
  reset()
  const r = await call("maker", { action: "pay_now", orderId: "po1", amount: 1 })
  return { http: [r.status, 200], paise: [r.body.checkout?.amountPaise, 250000], orders: [ordersCreated, 1], secret: [JSON.stringify(r.body).includes("unit-test-secret"), false] }
})
await check("supplier cannot pay, fetch checkout, verify or fail the payment", async () => {
  reset("PENDING")
  const p = pay("order_1", "captured")
  const codes = [
    (await call("supplier", { action: "pay_now", orderId: "po1" })).status,
    (await call("supplier", { action: "checkout_config", paymentRequestId: "r1" })).status,
    (await verify("supplier", p)).status,
    (await call("supplier", { action: "mark_failed", paymentRequestId: "r1" })).status,
  ]
  return { codes: [codes.join(), "403,403,403,403"], untouched: [markPaidCalls, 0] }
})
await check("an unrelated user cannot see or change the payment", async () => {
  reset("PENDING")
  const p = pay("order_1", "captured")
  return { verify: [(await verify("stranger", p)).status, 404], status: [(await call("stranger", { action: "status", paymentRequestId: "r1" })).status, 404], calls: [markPaidCalls, 0] }
})
await check("signed + captured payment confirms request and purchase order", async () => {
  reset("PENDING")
  const r = await verify("maker", pay("order_1", "captured"))
  return { http: [r.status, 200], paid: [r.body.paymentRequest.status, "PAID"], po: [po.status, "CONFIRMED"] }
})
await check("authorized payment is captured, then confirmed", async () => {
  reset("PENDING")
  const r = await verify("maker", pay("order_1", "authorized"))
  return { http: [r.status, 200], po: [po.payment_status, "PAID"] }
})
await check("bad signature, wrong amount and failed payment never confirm", async () => {
  reset("PENDING")
  const forged = await verify("maker", pay("order_1", "captured"), "0".repeat(64))
  payments = {}
  const wrong = await verify("maker", pay("order_1", "captured", { amount: 100 }))
  payments = {}
  const bad = await verify("maker", pay("order_1", "failed"))
  return { forged: [forged.status, 400], wrong: [wrong.status, 400], failedOk: [bad.body.ok, false], po: [po.payment_status, "UNPAID"], calls: [markPaidCalls, 0] }
})
await check("failed attempt then captured retry: closing checkout reports PAID", async () => {
  reset("PENDING")
  pay("order_1", "failed")
  pay("order_1", "captured")
  const r = await call("maker", { action: "mark_failed", paymentRequestId: "r1", cancelledOnly: true })
  return { reconciled: [r.body.reconciledToPaid, true], po: [po.status, "CONFIRMED"] }
})
await check("supplier opening the chat recovers a payment recorded as FAILED", async () => {
  reset("FAILED")
  pay("order_1", "captured")
  const r = await call("supplier", { action: "data", conversationId: "c1" })
  return { http: [r.status, 200], shown: [r.body.paymentRequests[0].status, "PAID"], po: [r.body.purchaseOrders[0].status, "CONFIRMED"] }
})
await check("Pay Now after a late-captured attempt does not charge twice", async () => {
  reset("FAILED")
  pay("order_1", "captured")
  const r = await call("maker", { action: "pay_now", orderId: "po1" })
  return { code: [r.body.code, "ALREADY_PAID"], newOrders: [ordersCreated, 0], po: [po.payment_status, "PAID"] }
})
await check("Pay Now after a genuinely failed attempt opens a fresh order", async () => {
  reset("FAILED")
  pay("order_1", "failed")
  const r = await call("maker", { action: "pay_now", orderId: "po1" })
  return { http: [r.status, 200], newOrders: [ordersCreated, 1] }
})
await check("capture on a cancelled request is not reported as success", async () => {
  reset("CANCELLED")
  const r = await verify("maker", pay("order_1", "captured"))
  return { http: [r.status, 409], code: [r.body.code, "PAYMENT_NEEDS_REVIEW"], po: [po.payment_status, "UNPAID"] }
})
await check("repeating verify and status stays PAID", async () => {
  reset("PENDING")
  const p = pay("order_1", "captured")
  await verify("maker", p)
  const again = await verify("maker", p)
  const st = await call("supplier", { action: "status", paymentRequestId: "r1" })
  return { again: [again.status, 200], supplier: [st.body.paymentStatus, "PAID"] }
})
console.log(failed ? `${failed} FAILED` : "all passed")
Deno.exit(failed ? 1 : 0)
