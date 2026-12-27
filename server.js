require('dotenv').config();
const express = require('express');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const port = Number(process.env.PORT || 3000);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: true } });
app.use(express.json({ limit: '2mb' }));
app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS parties (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      gst TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS parties_name_lower_unique ON parties (LOWER(name));
    CREATE TABLE IF NOT EXISTS products (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      hsn_code TEXT NOT NULL DEFAULT '',
      size TEXT NOT NULL DEFAULT '',
      mrp NUMERIC(12,2) NOT NULL DEFAULT 0,
      rate NUMERIC(12,2) NOT NULL DEFAULT 0,
      discount NUMERIC(7,2) NOT NULL DEFAULT 0,
      discount2 NUMERIC(7,2) NOT NULL DEFAULT 0,
      sgst NUMERIC(7,2) NOT NULL DEFAULT 2.5,
      cgst NUMERIC(7,2) NOT NULL DEFAULT 2.5,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    DROP INDEX IF EXISTS products_name_lower_unique;
    CREATE UNIQUE INDEX IF NOT EXISTS products_name_size_lower_unique ON products (LOWER(name), LOWER(size));
    CREATE TABLE IF NOT EXISTS invoices (
      id BIGSERIAL PRIMARY KEY,
      invoice_number TEXT NOT NULL UNIQUE,
      invoice_date TEXT NOT NULL DEFAULT '',
      party_id BIGINT REFERENCES parties(id) ON DELETE SET NULL,
      party_name TEXT NOT NULL DEFAULT '',
      grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS invoices_date_idx ON invoices (invoice_date DESC);
    CREATE TABLE IF NOT EXISTS payments (
      id BIGSERIAL PRIMARY KEY,
      invoice_number TEXT NOT NULL,
      party_name TEXT NOT NULL DEFAULT '',
      amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
      payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      reference TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS payments_invoice_idx ON payments (invoice_number);
    CREATE INDEX IF NOT EXISTS payments_date_idx ON payments (payment_date DESC);
  `);
}

function requireApiKey(req, res, next) {
  const origin = req.get('origin') || '';
  const localFileApp = origin === 'file://' || origin === 'null';
  if (localFileApp) return next();
  if (!process.env.APP_API_KEY) return res.status(503).json({ error: 'Server setup incomplete: APP_API_KEY is not configured.' });
  if (req.get('authorization') !== `Bearer ${process.env.APP_API_KEY}`) return res.status(401).json({ error: 'Enter a valid app access key.' });
  next();
}
app.use('/api', requireApiKey);

const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const partyFields = ['name', 'phone', 'address', 'gst'];
const productFields = ['name', 'hsnCode', 'size', 'mrp', 'rate', 'discount', 'discount2', 'sgst', 'cgst'];
function pick(body, fields) {
  const result = {};
  fields.forEach(field => { result[field] = body[field] == null ? '' : String(body[field]).trim(); });
  return result;
}
function mapParty(row) {
  return { id: row.id, name: row.name, phone: row.phone, address: row.address, gst: row.gst };
}
function mapProduct(row) {
  return { id: row.id, name: row.name, hsnCode: row.hsn_code, size: row.size,
    mrp: Number(row.mrp), rate: Number(row.rate), discount: Number(row.discount),
    discount2: Number(row.discount2), sgst: Number(row.sgst), cgst: Number(row.cgst) };
}

async function upsertParty(input) {
  const p = pick(input || {}, partyFields);
  if (!p.name) return null;
  const result = await pool.query(`INSERT INTO parties (name, phone, address, gst) VALUES ($1,$2,$3,$4)
    ON CONFLICT ((LOWER(name))) DO UPDATE SET phone=EXCLUDED.phone, address=EXCLUDED.address, gst=EXCLUDED.gst, updated_at=NOW() RETURNING *`,
    [p.name, p.phone, p.address, p.gst]);
  return result.rows[0];
}
async function upsertProduct(input) {
  const p = pick(input || {}, productFields);
  if (!p.name) return null;
  const numeric = key => Number.isFinite(Number(p[key])) ? Number(p[key]) : 0;
  const result = await pool.query(`INSERT INTO products (name, hsn_code, size, mrp, rate, discount, discount2, sgst, cgst)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT ((LOWER(name)), (LOWER(size))) DO UPDATE SET
    hsn_code=EXCLUDED.hsn_code, size=EXCLUDED.size, mrp=EXCLUDED.mrp, rate=EXCLUDED.rate,
    discount=EXCLUDED.discount, discount2=EXCLUDED.discount2, sgst=EXCLUDED.sgst, cgst=EXCLUDED.cgst, updated_at=NOW() RETURNING *`,
    [p.name, p.hsnCode, p.size, numeric('mrp'), numeric('rate'), numeric('discount'), numeric('discount2'), numeric('sgst'), numeric('cgst')]);
  return result.rows[0];
}

app.get('/api/parties', asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM parties ORDER BY LOWER(name)');
  res.json(result.rows.map(mapParty));
}));
app.post('/api/parties', asyncRoute(async (req, res) => {
  const row = await upsertParty(req.body);
  if (!row) return res.status(400).json({ error: 'Party name is required.' });
  res.status(201).json(mapParty(row));
}));
app.put('/api/parties/:id', asyncRoute(async (req, res) => {
  const p = pick(req.body || {}, partyFields);
  if (!p.name) return res.status(400).json({ error: 'Party name is required.' });
  const result = await pool.query('UPDATE parties SET name=$1, phone=$2, address=$3, gst=$4, updated_at=NOW() WHERE id=$5 RETURNING *', [p.name,p.phone,p.address,p.gst,req.params.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Party not found.' });
  res.json(mapParty(result.rows[0]));
}));
app.delete('/api/parties/:id', asyncRoute(async (req, res) => {
  await pool.query('DELETE FROM parties WHERE id=$1', [req.params.id]); res.sendStatus(204);
}));

app.get('/api/products', asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT * FROM products ORDER BY LOWER(name)'); res.json(result.rows.map(mapProduct));
}));
app.post('/api/products', asyncRoute(async (req, res) => {
  const row = await upsertProduct(req.body);
  if (!row) return res.status(400).json({ error: 'Product name is required.' });
  res.status(201).json(mapProduct(row));
}));
app.put('/api/products/:id', asyncRoute(async (req, res) => {
  const p = pick(req.body || {}, productFields);
  if (!p.name) return res.status(400).json({ error: 'Product name is required.' });
  const numeric = key => Number.isFinite(Number(p[key])) ? Number(p[key]) : 0;
  const result = await pool.query(`UPDATE products SET name=$1, hsn_code=$2, size=$3, mrp=$4, rate=$5, discount=$6, discount2=$7, sgst=$8, cgst=$9, updated_at=NOW() WHERE id=$10 RETURNING *`,
    [p.name,p.hsnCode,p.size,numeric('mrp'),numeric('rate'),numeric('discount'),numeric('discount2'),numeric('sgst'),numeric('cgst'),req.params.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Product not found.' });
  res.json(mapProduct(result.rows[0]));
}));
app.delete('/api/products/:id', asyncRoute(async (req, res) => {
  await pool.query('DELETE FROM products WHERE id=$1', [req.params.id]); res.sendStatus(204);
}));

async function saveInvoice(input, allowUpdate = true, preserveSnapshot = false) {
  const invoice = { ...input };
  const inputItems = Array.isArray(invoice.items) ? invoice.items : Array.isArray(invoice.products) ? invoice.products : [];
  if (preserveSnapshot && invoice.noGstMode == null && Number(invoice.totals?.sgst) === 0 && Number(invoice.totals?.cgst) === 0 &&
      inputItems.some(item => Number(item.sgst) > 0 || Number(item.cgst) > 0)) invoice.noGstMode = true;
  const partyRow = invoice.party && invoice.party.name ? await upsertParty(invoice.party) : null;
  invoice.partyId = partyRow ? partyRow.id : null;
  const totals = { subTotal: 0, discount: 0, sgst: 0, cgst: 0, grandTotal: 0 };
  for (const item of inputItems) {
    const quantity = Math.max(0, Number(item.quantity) || 0);
    const mrp = Math.max(0, Number(item.mrp) || 0);
    const rate = Math.max(0, Number(item.rate) || 0);
    const discount2 = Math.min(100, Math.max(0, Number(item.discount2) || 0));
    const base = quantity * rate;
    const taxable = base - (base * discount2 / 100);
    const sgstRate = invoice.noGstMode ? 0 : Math.min(100, Math.max(0, Number(item.sgst) || 0));
    const cgstRate = invoice.noGstMode ? 0 : Math.min(100, Math.max(0, Number(item.cgst) || 0));
    const sgstAmount = taxable * sgstRate / 100;
    const cgstAmount = taxable * cgstRate / 100;
    totals.subTotal += taxable;
    totals.discount += (mrp > rate ? (mrp - rate) * quantity : 0) + (base * discount2 / 100);
    totals.sgst += sgstAmount;
    totals.cgst += cgstAmount;
    if (!preserveSnapshot) {
      item.amount = base.toFixed(2);
      item.total = (taxable + sgstAmount + cgstAmount).toFixed(2);
    }
    const productRow = item.productName ? await upsertProduct({ name: item.productName, hsnCode: item.hsnCode, size: item.size,
      mrp: item.mrp, rate: item.rate, discount: item.discount, discount2: item.discount2, sgst: item.sgst, cgst: item.cgst }) : null;
    item.productId = productRow ? productRow.id : null;
  }
  totals.grandTotal = totals.subTotal + totals.sgst + totals.cgst;
  if (!preserveSnapshot || !invoice.totals) {
    invoice.totals = Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, value.toFixed(2)]));
  }
  const number = String(invoice.number || '').trim();
  if (!number) throw Object.assign(new Error('Invoice number is required.'), { status: 400 });
  const total = Number(invoice.totals && invoice.totals.grandTotal) || 0;
  const conflictHandling = allowUpdate
    ? `ON CONFLICT (invoice_number) DO UPDATE SET invoice_date=EXCLUDED.invoice_date, party_id=EXCLUDED.party_id,
       party_name=EXCLUDED.party_name, grand_total=EXCLUDED.grand_total, data=EXCLUDED.data, updated_at=NOW()`
    : 'ON CONFLICT (invoice_number) DO NOTHING';
  const result = await pool.query(`INSERT INTO invoices (invoice_number, invoice_date, party_id, party_name, grand_total, data)
    VALUES ($1,$2,$3,$4,$5,$6::jsonb) ${conflictHandling} RETURNING id`,
    [number, invoice.date || '', partyRow ? partyRow.id : null, invoice.party ? invoice.party.name || '' : '', total, JSON.stringify(invoice)]);
  if (!result.rowCount) throw Object.assign(new Error('That invoice number was just used. A new number has been assigned; review and save again.'), { status: 409 });
  return { ...invoice, id: result.rows[0].id };
}
app.get('/api/invoices', asyncRoute(async (req, res) => {
  const result = await pool.query('SELECT id, invoice_number AS number, invoice_date AS date, party_name AS "partyName", grand_total AS "grandTotal", data FROM invoices ORDER BY invoice_date DESC, id DESC');
  res.json(result.rows.map(row => ({ ...row.data, id: row.id, number: row.number, date: row.date, partyName: row.partyName, grandTotal: Number(row.grandTotal) })));
}));
app.post('/api/invoices', asyncRoute(async (req, res) => res.status(201).json(await saveInvoice(req.body, false))));
app.put('/api/invoices/:number', asyncRoute(async (req, res) => {
  if (String(req.body.number || '').trim() !== req.params.number) return res.status(400).json({ error: 'Invoice number cannot be changed while editing.' });
  const exists = await pool.query('SELECT 1 FROM invoices WHERE invoice_number=$1', [req.params.number]);
  if (!exists.rowCount) return res.status(404).json({ error: 'Invoice not found. Save it as a new invoice.' });
  res.json(await saveInvoice(req.body));
}));
app.post('/api/invoices/import', asyncRoute(async (req, res) => {
  const invoices = Array.isArray(req.body.invoices) ? req.body.invoices : [];
  let imported = 0;
  for (const invoice of invoices) { await saveInvoice(invoice, true, true); imported++; }
  res.json({ imported });
}));
app.delete('/api/invoices/:number', asyncRoute(async (req, res) => {
  await pool.query('DELETE FROM payments WHERE invoice_number=$1', [req.params.number]);
  await pool.query('DELETE FROM invoices WHERE invoice_number=$1', [req.params.number]); res.sendStatus(204);
}));

app.get('/api/payments', asyncRoute(async (req, res) => {
  const payments = await pool.query('SELECT id, invoice_number AS "invoiceNumber", party_name AS "partyName", amount, payment_date AS "paymentDate", payment_method AS "paymentMethod", reference, notes, created_at AS "createdAt" FROM payments ORDER BY payment_date DESC, id DESC');
  res.json(payments.rows.map(row => ({ ...row, amount: Number(row.amount) })));
}));
app.get('/api/payment-summary', asyncRoute(async (req, res) => {
  const result = await pool.query(`
    SELECT i.invoice_number AS "invoiceNumber", i.invoice_date AS "invoiceDate",
      i.party_name AS "partyName", i.grand_total AS "invoiceTotal",
      COALESCE(SUM(p.amount), 0) AS "paidAmount"
    FROM invoices i
    LEFT JOIN payments p ON p.invoice_number = i.invoice_number
    GROUP BY i.id, i.invoice_number, i.invoice_date, i.party_name, i.grand_total
    ORDER BY i.invoice_date DESC, i.id DESC
  `);
  const summary = result.rows.map(row => {
    const invoiceTotal = Number(row.invoiceTotal);
    const paidAmount = Number(row.paidAmount);
    const balance = Math.max(0, invoiceTotal - paidAmount);
    const status = paidAmount <= 0 ? 'Unpaid' : balance <= 0 ? 'Paid' : 'Partial';
    return { ...row, invoiceTotal, paidAmount, balance, status };
  });
  res.json({
    invoices: summary,
    totals: {
      invoiceTotal: summary.reduce((sum, row) => sum + row.invoiceTotal, 0),
      paidAmount: summary.reduce((sum, row) => sum + row.paidAmount, 0),
      balance: summary.reduce((sum, row) => sum + row.balance, 0)
    }
  });
}));
app.post('/api/payments', asyncRoute(async (req, res) => {
  const invoiceNumber = String(req.body.invoiceNumber || '').trim();
  const amount = Number(req.body.amount);
  if (!invoiceNumber) return res.status(400).json({ error: 'Invoice is required.' });
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Payment amount must be greater than zero.' });
  const invoice = await pool.query('SELECT party_name, grand_total FROM invoices WHERE invoice_number=$1', [invoiceNumber]);
  if (!invoice.rowCount) return res.status(404).json({ error: 'Invoice not found.' });
  const paid = await pool.query('SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE invoice_number=$1', [invoiceNumber]);
  const invoiceTotal = Number(invoice.rows[0].grand_total);
  const balance = invoiceTotal - Number(paid.rows[0].paid);
  if (amount > balance + 0.005) return res.status(400).json({ error: `Payment exceeds the invoice balance of ₹${balance.toFixed(2)}.` });
  const result = await pool.query(`INSERT INTO payments (invoice_number, party_name, amount, payment_date, payment_method, reference, notes)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, invoice_number AS "invoiceNumber", party_name AS "partyName", amount,
    payment_date AS "paymentDate", payment_method AS "paymentMethod", reference, notes, created_at AS "createdAt"`,
    [invoiceNumber, invoice.rows[0].party_name, amount, req.body.paymentDate || new Date().toISOString().slice(0,10), String(req.body.paymentMethod || 'Cash'), String(req.body.reference || '').trim(), String(req.body.notes || '').trim()]);
  res.status(201).json({ ...result.rows[0], amount: Number(result.rows[0].amount) });
}));
app.post('/api/invoices/:number/mark-paid', asyncRoute(async (req, res) => {
  const invoiceNumber = req.params.number;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invoice = await client.query('SELECT party_name, grand_total FROM invoices WHERE invoice_number=$1 FOR UPDATE', [invoiceNumber]);
    if (!invoice.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Invoice not found.' });
    }
    const paid = await client.query('SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE invoice_number=$1', [invoiceNumber]);
    const invoiceTotal = Number(invoice.rows[0].grand_total);
    const paidAmount = Number(paid.rows[0].paid);
    const balance = Math.max(0, invoiceTotal - paidAmount);
    if (balance <= 0) {
      await client.query('COMMIT');
      return res.json({ invoiceNumber, status: 'Paid', paidAmount, balance: 0 });
    }
    const inserted = await client.query(`INSERT INTO payments (invoice_number, party_name, amount, payment_date, payment_method, reference, notes)
      VALUES ($1,$2,$3,CURRENT_DATE,'Paid','Full payment','Marked as paid')
      RETURNING id, amount, payment_date AS "paymentDate"`,
      [invoiceNumber, invoice.rows[0].party_name, balance]);
    await client.query('COMMIT');
    res.status(201).json({ invoiceNumber, status: 'Paid', paidAmount: paidAmount + balance, balance: 0, payment: { ...inserted.rows[0], amount: Number(inserted.rows[0].amount) } });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));
app.delete('/api/payments/:id', asyncRoute(async (req, res) => {
  await pool.query('DELETE FROM payments WHERE id=$1', [req.params.id]); res.sendStatus(204);
}));

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));
app.get('/HCS.jpg', (req, res) => res.sendFile(path.join(__dirname, 'HCS.jpg')));
app.get('/upi scanner.jpeg', (req, res) => res.sendFile(path.join(__dirname, 'upi scanner.jpeg')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use((req, res) => res.status(404).send('Not found'));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error. Check the server logs and database configuration.' });
});

initializeDatabase().then(() => app.listen(port, () => console.log(`Invoice app running on port ${port}`)))
  .catch(error => { console.error('Could not initialize database:', error); process.exit(1); });
