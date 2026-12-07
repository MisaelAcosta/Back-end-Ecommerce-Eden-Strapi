import { createHmac } from "node:crypto";
/**
 * order controller
 */

import { factories } from '@strapi/strapi'

type OrderItem = {
  qty?: number | null;
  lineTotal?: number | null;
  unitPrice?: number | null;
  orderItemName?: string | null;
  variantNameSnapshot?: string | null;
  productNameSnapshot?: string | null;
};

type OrderRecord = {
  documentId?: string;
  orderNumber?: string | null;
  commerceOrder?: string | null;
  statusOrder?: string | null;
  paidAt?: string | null;
  saleEmailSentAt?: string | null;
  total?: number | null;
  subtotal?: number | null;
  shippingCost?: number | null;
  customerName?: string | null;
  phone?: string | null;
  region?: string | null;
  comuna?: string | null;
  calle?: string | null;
  numero?: string | null;
  depto?: string | null;
  nota?: string | null;
  order_items?: OrderItem[];
};

function formatClp(value: number | null | undefined) {
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function getItemName(item: OrderItem) {
  return (
    item.variantNameSnapshot ||
    item.productNameSnapshot ||
    item.orderItemName ||
    "Articulo"
  );
}

function buildSaleEmail(order: OrderRecord) {
  const orderId = order.orderNumber || order.commerceOrder || order.documentId || "Sin ID";
  const paidAt = order.paidAt
    ? new Date(order.paidAt).toLocaleString("es-CL")
    : new Date().toLocaleString("es-CL");
  const address = [
    order.calle,
    order.numero,
    order.depto ? `Depto ${order.depto}` : null,
    order.comuna,
    order.region,
  ]
    .filter(Boolean)
    .join(", ");

  const itemLines = (order.order_items || []).map((item) => {
    const qty = Number(item.qty || 1);
    const lineTotal = Number(item.lineTotal || Number(item.unitPrice || 0) * qty);
    return `- ${getItemName(item)} x${qty}: ${formatClp(lineTotal)}`;
  });

  const text = [
    "Nueva venta confirmada en Eden.",
    "",
    `Pedido: ${orderId}`,
    `Fecha pago: ${paidAt}`,
    `Cliente: ${order.customerName || "Sin nombre"}`,
    `Telefono: ${order.phone || "Sin telefono"}`,
    `Direccion: ${address || "Sin direccion"}`,
    "",
    "Articulos:",
    itemLines.length ? itemLines.join("\n") : "- Sin articulos registrados",
    "",
    `Subtotal: ${formatClp(order.subtotal)}`,
    `Envio: ${formatClp(order.shippingCost)}`,
    `Total pagado: ${formatClp(order.total)}`,
    order.nota ? `Nota: ${order.nota}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
  const html = '<pre style="white-space:pre-wrap;font-family:Arial,sans-serif">' + escape(text) + '</pre>';

  return { subject: `Nueva venta Eden - ${orderId}`, text, html };
}

export default factories.createCoreController('api::order.order', ({ strapi }) => ({

  async confirmPayment(ctx) {
    const documentId = String(ctx.params.documentId || "");
    const token = ctx.request.body?.token;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(documentId) || typeof token !== "string" || !/^[a-zA-Z0-9_-]{1,256}$/.test(token)) return ctx.badRequest("Datos invalidos.");
    const base = process.env.FLOW_API_BASE?.replace(/\/$/, "");
    if (!base || !["https://www.flow.cl/api","https://sandbox.flow.cl/api","https://api.flow.cl"].includes(base) || !process.env.FLOW_API_KEY || !process.env.FLOW_SECRET_KEY) return ctx.throw(503, "Pago no configurado.");
    const params = {apiKey: process.env.FLOW_API_KEY, token};
    const source = Object.keys(params).sort().map(k => k + params[k]).join("");
    const signature = createHmac("sha256", process.env.FLOW_SECRET_KEY).update(source).digest("hex");
    const query = new URLSearchParams({...params, s:signature});
    const response = await fetch(base + "/payment/getStatus?" + query, {signal:AbortSignal.timeout(15000),redirect:"error"});
    if (!response.ok) return ctx.throw(502, "No se pudo verificar el pago.");
    const payment = await response.json() as {status:number;commerceOrder:string;amount:number;currency:string};
    await strapi.db.transaction(async ({ trx }) => {
      const rows = await trx("orders").where({document_id:documentId}).forUpdate();
      const order = rows.find(row => row.published_at) || rows[0];
      if (!order || order.flow_token !== token || payment.commerceOrder !== order.commerce_order || Number(payment.amount) !== Number(order.total) || Number(order.total)<=0 || payment.currency !== "CLP" || Number(payment.status)!==2) ctx.throw(409,"El pago no coincide con el pedido.");
      if (order.status_order !== "PAID") await trx("orders").where({document_id:documentId}).update({status_order:"PAID",paid_at:new Date()});
    });
    // A failed email returns an error, allowing the provider to retry. Payment remains paid.
    return strapi.controller("api::order.order").sendSaleEmail(ctx, async () => {});
  },
  async sendSaleEmail(ctx) {
    const documentId = String(ctx.params?.documentId || "");

    if (!documentId) {
      return ctx.badRequest("Falta documentId");
    }

    return strapi.db.transaction(async ({ trx }) => {
    await trx("orders").where({document_id:documentId}).forUpdate();
    const order = await strapi.db.query("api::order.order").findOne({
      where: { documentId },
      populate: {
        order_items: true,
      },
    }) as OrderRecord | null;

    if (!order) {
      return ctx.notFound("Orden no encontrada");
    }

    if (order.statusOrder !== "PAID") {
      return ctx.badRequest("La orden aun no esta pagada");
    }

    if (order.saleEmailSentAt) {
      ctx.body = { ok: true, skipped: true, reason: "Correo ya enviado" };
      return;
    }

    const to =
      strapi.config.get<string>("server.saleNotificationEmail") ||
      process.env.SALE_NOTIFICATION_EMAIL ||
      "eden.estudio1@gmail.com";
    const email = buildSaleEmail(order);

    await strapi.plugin("email").service("email").send({
      to,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });

    const sentAt = new Date().toISOString();

    await trx("orders").where({document_id:documentId}).update({sale_email_sent_at:sentAt});

    ctx.body = { ok: true, sentAt };
    });
  },
}));
