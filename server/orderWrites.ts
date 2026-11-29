import { formatDeliveryAddress, encodeDeliveryNotes } from '../src/utils/deliveryAddress.js';

export async function saveOrder(sql: any, order: any) {
  const idempotencyKey =
    typeof order?.idempotency_key === 'string' && /^[a-zA-Z0-9_-]{8,120}$/.test(order.idempotency_key.trim())
      ? order.idempotency_key.trim()
      : null;
  const guestAccessHash =
    typeof order?.guest_access_hash === 'string' && /^[a-f0-9]{64}$/.test(order.guest_access_hash)
      ? order.guest_access_hash
      : null;
  const vatRate = Number.isFinite(Number(order?.vat_rate)) ? Math.max(0, Number(order.vat_rate)) : 0;
  const vatAmount = Number.isFinite(Number(order?.vat_amount)) ? Math.max(0, Number(order.vat_amount)) : 0;
  const invoiceNumber =
    typeof order?.invoice_number === 'string' && order.invoice_number.trim()
      ? order.invoice_number.trim().slice(0, 100)
      : `INV-${String(order?.order_number || order?.id || Date.now()).replace(/^#/, '')}`;

  const rows = await sql.query(`
    WITH payload AS (SELECT $1::jsonb AS o),
      request AS (
        SELECT
          i->'product'->>'id' AS id,
          NULLIF(TRIM(COALESCE(i->>'variantId', '')), '') AS variant_id,
          NULLIF(TRIM(COALESCE(i->>'selectedSize', '')), '') AS selected_size,
          (i->>'quantity')::int AS quantity,
          COALESCE((i->>'unitPrice')::numeric, (i->'product'->>'price')::numeric) AS quoted_price
        FROM payload, jsonb_array_elements(o->'items') i
      ),
      agg AS (
        SELECT id, SUM(quantity)::int AS total_qty
        FROM request
        GROUP BY id
      ),
      locked AS (
        SELECT p.id, p.price, p.stock_quantity, p.is_active, p.variants, a.total_qty
        FROM products p
        JOIN agg a ON a.id = p.id
        FOR UPDATE OF p
      ),
      invalid AS (
        SELECT 1 FROM request r
        LEFT JOIN locked l ON l.id = r.id
        WHERE l.id IS NULL
          OR l.is_active IS NOT TRUE
          OR r.quantity <= 0
          OR r.quoted_price <= 0
          OR l.stock_quantity < l.total_qty
          OR NOT (
            CASE
              WHEN jsonb_typeof(l.variants) = 'array' AND jsonb_array_length(l.variants) > 0 THEN
                EXISTS (
                  SELECT 1 FROM jsonb_array_elements(l.variants) v
                  WHERE (
                    (r.variant_id IS NOT NULL AND v->>'id' = r.variant_id)
                    OR (r.selected_size IS NOT NULL AND v->>'label' = r.selected_size)
                    OR (jsonb_array_length(l.variants) = 1 AND r.variant_id IS NULL AND r.selected_size IS NULL)
                  )
                  AND (v->>'price')::numeric = r.quoted_price
                )
              ELSE l.price = r.quoted_price
            END
          )
      ),
      inserted AS (
        INSERT INTO orders (
          id, order_number, customer_id, customer_name, customer_phone, customer_email,
          governorate, address, notes, items, subtotal, shipping_fee, total,
          payment_method, payment_status, status,
          idempotency_key, guest_access_hash, vat_rate, vat_amount, invoice_number, invoice_issued_at
        )
        SELECT
          o->>'id', o->>'order_number', COALESCE(NULLIF(o->>'customer_id', ''), NULLIF(o->>'customer_email', '')),
          o->>'customer_name', o->>'customer_phone', NULLIF(o->>'customer_email', ''),
          o->>'governorate', $2, $3, o->'items',
          (o->>'subtotal')::numeric, (o->>'shipping_fee')::numeric, (o->>'total')::numeric,
          o->>'payment_method', 'unpaid', 'pending',
          $4, $5, $6, $7, $8, NOW()
        FROM payload
        WHERE NOT EXISTS (SELECT 1 FROM invalid)
        ON CONFLICT(id) DO NOTHING RETURNING id
      ),
      adjusted AS (
        UPDATE products p SET stock_quantity = p.stock_quantity - a.total_qty, updated_at = NOW()
        FROM agg a
        WHERE p.id = a.id AND EXISTS (SELECT 1 FROM inserted)
        RETURNING p.id
      )
    SELECT id FROM inserted
  `, [
    JSON.stringify(order),
    formatDeliveryAddress(order),
    encodeDeliveryNotes(order),
    idempotencyKey,
    guestAccessHash,
    vatRate,
    vatAmount,
    invoiceNumber
  ]);
  return rows.length === 1;
}

export async function cancelOrder(sql: any, id: string, reason: string, by: string) {
  const rows = await sql.query(`
    WITH cancelled AS (
      UPDATE orders SET status='cancelled', cancellation_reason=$2, cancelled_by=$3, cancelled_at=NOW(), updated_at=NOW()
      WHERE (id=$1 OR order_number=$1) AND status<>'cancelled' RETURNING id, items
    ),
    quantities AS (
      SELECT COALESCE(i->'product'->>'id', i->>'product_id') AS id, SUM((i->>'quantity')::int) AS quantity
      FROM cancelled, jsonb_array_elements(items) i GROUP BY 1
    ),
    adjusted AS (
      UPDATE products p SET stock_quantity = p.stock_quantity + q.quantity, updated_at = NOW()
      FROM quantities q WHERE p.id = q.id RETURNING p.id
    )
    SELECT id FROM cancelled
  `, [id, reason, by]);
  if (rows.length) return true;
  const current = await sql`SELECT status FROM orders WHERE id=${id} OR order_number=${id} LIMIT 1`;
  return current[0]?.status === 'cancelled';
}
