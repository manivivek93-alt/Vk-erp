CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START 1;

CREATE TABLE IF NOT EXISTS users (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 full_name VARCHAR(120) NOT NULL,
 username VARCHAR(60) NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 role VARCHAR(20) NOT NULL CHECK(role IN ('ADMIN','MANAGER','STAFF')),
 active BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS customers (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 name VARCHAR(160) NOT NULL,
 mobile VARCHAR(25), address TEXT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS products (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 name VARCHAR(100) NOT NULL UNIQUE,
 opening_stock INTEGER NOT NULL DEFAULT 0 CHECK(opening_stock>=0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS production_entries (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 product_id UUID NOT NULL REFERENCES products(id),
 production_date DATE NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 raw_material_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(raw_material_cost>=0),
 labour_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(labour_cost>=0),
 power_fuel_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(power_fuel_cost>=0),
 other_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(other_cost>=0),
 remarks TEXT, created_by UUID REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS invoices (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 invoice_number VARCHAR(40) NOT NULL UNIQUE,
 customer_id UUID REFERENCES customers(id),
 invoice_date DATE NOT NULL,
 billing_type VARCHAR(10) NOT NULL DEFAULT 'NON_GST' CHECK(billing_type='NON_GST'),
 subtotal NUMERIC(14,2) NOT NULL CHECK(subtotal>=0),
 gst_rate NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK(gst_rate=0),
 gst_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(gst_amount=0),
 total NUMERIC(14,2) NOT NULL CHECK(total>=0),
 amount_paid NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(amount_paid>=0 AND amount_paid<=total),
 payment_mode VARCHAR(30), notes TEXT,
 created_by UUID REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS invoice_items (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
 product_id UUID NOT NULL REFERENCES products(id),
 quantity INTEGER NOT NULL CHECK(quantity>0),
 rate NUMERIC(14,2) NOT NULL CHECK(rate>=0),
 line_total NUMERIC(14,2) NOT NULL CHECK(line_total>=0)
);
CREATE TABLE IF NOT EXISTS collections (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id UUID REFERENCES customers(id),
 invoice_id UUID REFERENCES invoices(id),
 collection_date DATE NOT NULL,
 amount NUMERIC(14,2) NOT NULL CHECK(amount>0),
 payment_mode VARCHAR(30) NOT NULL,
 reference_notes TEXT, created_by UUID REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS damage_entries (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 product_id UUID NOT NULL REFERENCES products(id),
 damage_date DATE NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 reason TEXT, created_by UUID REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS expenses (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 expense_date DATE NOT NULL,
 category VARCHAR(80) NOT NULL,
 description TEXT,
 amount NUMERIC(14,2) NOT NULL CHECK(amount>0),
 payment_mode VARCHAR(30) NOT NULL,
 created_by UUID REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(invoice_date);
CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_production_date ON production_entries(production_date);
CREATE INDEX IF NOT EXISTS idx_collections_date ON collections(collection_date);
CREATE INDEX IF NOT EXISTS idx_collections_customer ON collections(customer_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_damage_date ON damage_entries(damage_date);

INSERT INTO products(name) VALUES
 ('4 inch fly ash bricks'),('6 inch fly ash bricks'),('8 inch fly ash bricks')
ON CONFLICT(name) DO NOTHING;
