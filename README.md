# Vivek Brick ERP Version 2.1 — Non-GST Billing & Accounts

Invoice business name: **Vivek Brick ERP**  
Billing edition: **Non-GST only**  
Products: 4-inch, 6-inch and 8-inch fly ash bricks  
Database: PostgreSQL  
Backend: Node.js + Express  
Frontend: HTML, CSS and JavaScript

## Features in this source package
- User login with bcrypt password hashes and role-based API restrictions.
- Admin can create users through `POST /api/users`.
- Customer master and customer ledger.
- Multi-product Non-GST invoices (up to 30 lines per invoice).
- Automatic invoice number generation using a PostgreSQL sequence.
- Stock validation for every invoice line and automatic stock deduction through invoice items.
- Initial payment and later receipt entries.
- Optional receipt allocation against an invoice; invoice paid amount is updated transactionally.
- Production and damage entries.
- Business expenses.
- Dashboard and date-filtered sales / collections / expenses / production-cost summary.
- Browser print layout for invoice print-to-PDF.

## Requirements
Node.js 18+, PostgreSQL 14+.

## Install
1. Create PostgreSQL database:
   `CREATE DATABASE vivek_brick_erp;`
2. Copy `.env.example` to `.env`; edit `DATABASE_URL`.
3. Set `JWT_SECRET` to a private random value of at least 32 characters.
4. Run `npm install`
5. Run `npm run db:init`
6. Create admin.

Linux/macOS:
```bash
ADMIN_NAME="ERP Administrator" ADMIN_USERNAME="admin" ADMIN_PASSWORD="SetYourOwnStrongPassword123!" node scripts-create-admin.js
```
Windows PowerShell:
```powershell
$env:ADMIN_NAME="ERP Administrator"
$env:ADMIN_USERNAME="admin"
$env:ADMIN_PASSWORD="SetYourOwnStrongPassword123!"
node scripts-create-admin.js
```
7. Run `npm start`
8. Open `http://localhost:3000`

Never use the sample password in production. Use a unique password of 10+ characters. `.env` must remain private.

## Create staff / manager users
Authenticated ADMIN:
`POST /api/users`
```json
{"fullName":"Factory Staff","username":"staff01","password":"UseYourOwnStrongPassword123!","role":"STAFF"}
```
Roles: `ADMIN`, `MANAGER`, `STAFF`. Role checks are enforced by API middleware. Admin is the only role allowed to create users. Production, damage and expense entry are limited to Admin/Manager.

## Main API
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `POST /api/users` (ADMIN)
- `GET/POST /api/customers`
- `GET /api/customers/:id/ledger`
- `GET /api/products`, `GET /api/stock`
- `POST /api/invoices` — body includes `items: [{productId, quantity, rate}]`
- `GET /api/invoices?from=YYYY-MM-DD&to=YYYY-MM-DD`
- `GET /api/invoices/:id`
- `POST /api/collections` — optional `invoiceId` to allocate to one invoice
- `POST /api/production` (ADMIN/MANAGER)
- `POST /api/damages` (ADMIN/MANAGER)
- `POST /api/expenses` (ADMIN/MANAGER)
- `GET /api/dashboard`
- `GET /api/reports/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`

## Important accounting and compliance notes
- This release is explicitly Non-GST only. It does not generate a GST tax invoice.
- The print button uses the browser print dialog; select “Save as PDF” to create a PDF copy.
- The customer ledger shows invoice debits and receipts as credits. The customer outstanding report is based on invoices less collections.
- A customer receipt may be unallocated or allocated to one invoice. Allocated receipts update that invoice's paid amount in the same database transaction.
- This is a starter ERP, not an audited accounting package. The P&L is a simple estimate and does not include all accounting adjustments, inventory valuation, depreciation, tax, or accrual accounting.
- Invoice cancel/credit-note workflow, editing/reversal audit trail, supplier purchases, labour attendance, full accounting ledger, CSV export and financial-year configuration are not yet included.
- No automated offline sync or APK package is included in this version. This is a server-hosted web application.
- For public deployment use HTTPS, `COOKIE_SECURE=true`, a strong secret, firewall-restricted PostgreSQL, individual user accounts, encrypted backups, and tested restore procedures. Do not expose PostgreSQL directly to the internet.
- Verify any statutory, tax or business-accounting requirements with a qualified accountant before using business records for filings.

## Data model
See `schema.sql`. Stock calculation:
Opening stock + production − invoice dispatch − damaged/rejected quantity.
Collections are cash receipts and are not additional sales revenue.
