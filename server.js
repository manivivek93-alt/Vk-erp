require('dotenv').config();
const express=require('express'), helmet=require('helmet'), cookieParser=require('cookie-parser');
const rateLimit=require('express-rate-limit'), bcrypt=require('bcryptjs');
const {pool}=require('./db');
const {signToken,requireAuth,allowRoles}=require('./auth');
if(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32) throw new Error('Set JWT_SECRET to at least 32 characters.');
const app=express();
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'300kb'})); app.use(cookieParser()); app.use(express.static('public'));
const limiter=rateLimit({windowMs:15*60*1000,limit:10,standardHeaders:true,legacyHeaders:false});
const ar=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const isDate=x=>/^\d{4}-\d{2}-\d{2}$/.test(String(x||''));
const posInt=x=>Number.isInteger(Number(x))&&Number(x)>0;
const nonneg=x=>Number.isFinite(Number(x))&&Number(x)>=0;

app.get('/api/health',ar(async(_q,s)=>{await pool.query('SELECT 1');s.json({status:'ok',database:'connected',edition:'Non-GST'});}));
app.post('/api/auth/login',limiter,ar(async(q,s)=>{
 const username=String(q.body.username||'').trim().toLowerCase(),password=String(q.body.password||'');
 const r=await pool.query('SELECT id,full_name,username,password_hash,role,active FROM users WHERE username=$1',[username]);
 const u=r.rows[0]; if(!u||!u.active||!(await bcrypt.compare(password,u.password_hash)))return s.status(401).json({error:'Invalid username or password.'});
 s.cookie('erp_token',signToken(u),{httpOnly:true,secure:process.env.COOKIE_SECURE==='true',sameSite:'strict',maxAge:8*60*60*1000,path:'/'});
 s.json({user:{id:u.id,name:u.full_name,username:u.username,role:u.role}});
}));
app.post('/api/auth/logout',(_q,s)=>{s.clearCookie('erp_token',{httpOnly:true,sameSite:'strict',path:'/'});s.json({ok:true});});
app.get('/api/auth/me',requireAuth,ar(async(q,s)=>{const r=await pool.query('SELECT id,full_name,username,role FROM users WHERE id=$1 AND active=TRUE',[q.user.sub]);if(!r.rows[0])return s.status(401).json({error:'Account inactive.'});let u=r.rows[0];s.json({user:{id:u.id,name:u.full_name,username:u.username,role:u.role}});}));
app.post('/api/users',requireAuth,allowRoles('ADMIN'),ar(async(q,s)=>{
 const {fullName,username,password,role='STAFF'}=q.body,un=String(username||'').trim().toLowerCase(),pw=String(password||''),rl=String(role).toUpperCase();
 if(!String(fullName||'').trim()||!/^[a-z0-9._-]{3,60}$/.test(un)||pw.length<10||!['ADMIN','MANAGER','STAFF'].includes(rl))return s.status(400).json({error:'Enter name, valid username, password (10+ chars), and role.'});
 const hash=await bcrypt.hash(pw,12),r=await pool.query('INSERT INTO users(full_name,username,password_hash,role) VALUES($1,$2,$3,$4) RETURNING id,full_name,username,role',[String(fullName).trim(),un,hash,rl]);s.status(201).json({user:r.rows[0]});
}));
app.get('/api/products',requireAuth,ar(async(_q,s)=>{const r=await pool.query('SELECT id,name,opening_stock FROM products ORDER BY name');s.json({products:r.rows});}));
app.get('/api/customers',requireAuth,ar(async(_q,s)=>{
 const r=await pool.query(`SELECT c.id,c.name,c.mobile,c.address,
 COALESCE((SELECT SUM(i.total) FROM invoices i WHERE i.customer_id=c.id),0) billed,
 COALESCE((SELECT SUM(col.amount) FROM collections col WHERE col.customer_id=c.id),0) collected
 FROM customers c ORDER BY c.name`);
 s.json({customers:r.rows.map(x=>({...x,outstanding:Number(x.billed)-Number(x.collected)}))});
}));
app.post('/api/customers',requireAuth,ar(async(q,s)=>{let n=String(q.body.name||'').trim();if(!n)return s.status(400).json({error:'Customer name required.'});let r=await pool.query('INSERT INTO customers(name,mobile,address) VALUES($1,$2,$3) RETURNING *',[n,String(q.body.mobile||''),String(q.body.address||'')]);s.status(201).json({customer:r.rows[0]});}));
app.get('/api/customers/:id/ledger',requireAuth,ar(async(q,s)=>{
 const c=await pool.query('SELECT id,name,mobile,address FROM customers WHERE id=$1',[q.params.id]);if(!c.rows[0])return s.status(404).json({error:'Customer not found.'});
 const r=await pool.query(`SELECT * FROM (
 SELECT i.invoice_date AS entry_date,'INVOICE' AS entry_type,i.invoice_number AS reference,i.total AS debit,0::numeric AS credit
 FROM invoices i WHERE i.customer_id=$1
 UNION ALL
 SELECT col.collection_date,'RECEIPT',COALESCE(i.invoice_number,'Customer receipt'),0::numeric,col.amount
 FROM collections col LEFT JOIN invoices i ON i.id=col.invoice_id WHERE col.customer_id=$1
 ) x ORDER BY entry_date,reference`,[q.params.id]);
 let balance=0;const entries=r.rows.map(x=>{balance+=Number(x.debit)-Number(x.credit);return {...x,running_balance:balance};});
 s.json({customer:c.rows[0],entries,closing_balance:balance});
}));
app.get('/api/stock',requireAuth,ar(async(_q,s)=>{
 const r=await pool.query(`SELECT p.id,p.name,p.opening_stock,COALESCE(pr.qty,0)::int produced,COALESCE(iv.qty,0)::int dispatched,COALESCE(d.qty,0)::int damaged,(p.opening_stock+COALESCE(pr.qty,0)-COALESCE(iv.qty,0)-COALESCE(d.qty,0))::int available
 FROM products p LEFT JOIN(SELECT product_id,SUM(quantity) qty FROM production_entries GROUP BY product_id)pr ON pr.product_id=p.id
 LEFT JOIN(SELECT product_id,SUM(quantity) qty FROM invoice_items GROUP BY product_id)iv ON iv.product_id=p.id
 LEFT JOIN(SELECT product_id,SUM(quantity) qty FROM damage_entries GROUP BY product_id)d ON d.product_id=p.id ORDER BY p.name`);s.json({stock:r.rows});
}));
app.post('/api/production',requireAuth,allowRoles('ADMIN','MANAGER'),ar(async(q,s)=>{
 const b=q.body;if(!b.productId||!isDate(b.date)||!posInt(b.quantity)||![b.rawMaterialCost??0,b.labourCost??0,b.powerFuelCost??0,b.otherCost??0].every(nonneg))return s.status(400).json({error:'Invalid production entry.'});
 const r=await pool.query(`INSERT INTO production_entries(product_id,production_date,quantity,raw_material_cost,labour_cost,power_fuel_cost,other_cost,remarks,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[b.productId,b.date,Number(b.quantity),b.rawMaterialCost||0,b.labourCost||0,b.powerFuelCost||0,b.otherCost||0,String(b.remarks||''),q.user.sub]);s.status(201).json({production:r.rows[0]});
}));
async function availableStock(client,productId){const r=await client.query(`SELECT p.id,p.name,p.opening_stock+COALESCE((SELECT SUM(quantity) FROM production_entries WHERE product_id=p.id),0)-COALESCE((SELECT SUM(quantity) FROM invoice_items WHERE product_id=p.id),0)-COALESCE((SELECT SUM(quantity) FROM damage_entries WHERE product_id=p.id),0) available FROM products p WHERE p.id=$1 FOR UPDATE`,[productId]);return r.rows[0];}
app.post('/api/damages',requireAuth,allowRoles('ADMIN','MANAGER'),ar(async(q,s)=>{
 const b=q.body;if(!b.productId||!isDate(b.date)||!posInt(b.quantity))return s.status(400).json({error:'Invalid damage entry.'});
 const c=await pool.connect();try{await c.query('BEGIN');const st=await availableStock(c,b.productId);if(!st)throw Object.assign(new Error('Product not found.'),{status:404});if(Number(b.quantity)>Number(st.available))throw Object.assign(new Error('Damage exceeds available stock.'),{status:400});const r=await c.query('INSERT INTO damage_entries(product_id,damage_date,quantity,reason,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *',[b.productId,b.date,Number(b.quantity),String(b.reason||''),q.user.sub]);await c.query('COMMIT');s.status(201).json({damage:r.rows[0]});}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}));
app.post('/api/invoices',requireAuth,ar(async(q,s)=>{
 const b=q.body,items=b.items;
 if(!isDate(b.date)||!Array.isArray(items)||!items.length||items.length>30)return s.status(400).json({error:'Invoice must contain 1 to 30 product lines and a valid date.'});
 if(b.billingType&&b.billingType!=='NON_GST')return s.status(400).json({error:'This edition supports Non-GST invoices only.'});
 if(!nonneg(b.amountPaid??0))return s.status(400).json({error:'Invalid amount received.'});
 for(const it of items){if(!it.productId||!posInt(it.quantity)||!nonneg(it.rate))return s.status(400).json({error:'Invalid invoice product line.'});}
 const c=await pool.connect();try{
  await c.query('BEGIN');
  let subtotal=0,prepared=[];
  for(const it of items){
   const st=await availableStock(c,it.productId);if(!st)throw Object.assign(new Error('Product not found.'),{status:404});
   if(Number(it.quantity)>Number(st.available))throw Object.assign(new Error(`Insufficient stock for ${st.name}. Available: ${st.available}`),{status:400});
   const line=Number((Number(it.quantity)*Number(it.rate)).toFixed(2));subtotal=Number((subtotal+line).toFixed(2));prepared.push({...it,name:st.name,line});
  }
  const paid=Number(b.amountPaid||0);if(paid>subtotal)throw Object.assign(new Error('Received amount cannot exceed invoice total.'),{status:400});
  const seq=await c.query("SELECT nextval('invoice_number_seq') n"),invNo=`VBE-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5,'0')}`;
  const inv=await c.query(`INSERT INTO invoices(invoice_number,customer_id,invoice_date,billing_type,subtotal,gst_rate,gst_amount,total,amount_paid,payment_mode,notes,created_by) VALUES($1,$2,$3,'NON_GST',$4,0,0,$4,$5,$6,$7,$8) RETURNING *`,[invNo,b.customerId||null,b.date,subtotal,paid,b.paymentMode||'Cash',String(b.notes||''),q.user.sub]);
  for(const it of prepared)await c.query('INSERT INTO invoice_items(invoice_id,product_id,quantity,rate,line_total) VALUES($1,$2,$3,$4,$5)',[inv.rows[0].id,it.productId,Number(it.quantity),Number(it.rate),it.line]);
  if(paid>0)await c.query('INSERT INTO collections(customer_id,invoice_id,collection_date,amount,payment_mode,reference_notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[b.customerId||null,inv.rows[0].id,b.date,paid,b.paymentMode||'Cash',`Initial payment ${invNo}`,q.user.sub]);
  await c.query('COMMIT');s.status(201).json({invoice:{...inv.rows[0],items:prepared}});
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}));
app.get('/api/invoices',requireAuth,ar(async(q,s)=>{
 const from=q.query.from||'1900-01-01',to=q.query.to||'2999-12-31';if(!isDate(from)||!isDate(to)||from>to)return s.status(400).json({error:'Invalid date range.'});
 const r=await pool.query(`SELECT i.id,i.invoice_number,i.invoice_date,i.customer_id,COALESCE(c.name,'Walk-in customer') customer,i.subtotal,i.total,i.amount_paid,(i.total-i.amount_paid) balance,
 COALESCE(json_agg(json_build_object('product',p.name,'quantity',ii.quantity,'rate',ii.rate,'line_total',ii.line_total)) FILTER(WHERE ii.id IS NOT NULL),'[]') items
 FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id LEFT JOIN invoice_items ii ON ii.invoice_id=i.id LEFT JOIN products p ON p.id=ii.product_id
 WHERE i.invoice_date BETWEEN $1 AND $2 GROUP BY i.id,c.name ORDER BY i.invoice_date DESC,i.created_at DESC`,[from,to]);s.json({invoices:r.rows});
}));
app.get('/api/invoices/:id',requireAuth,ar(async(q,s)=>{
 const r=await pool.query(`SELECT i.*,COALESCE(c.name,'Walk-in customer') customer,c.mobile,c.address,
 COALESCE(json_agg(json_build_object('product',p.name,'quantity',ii.quantity,'rate',ii.rate,'line_total',ii.line_total)) FILTER(WHERE ii.id IS NOT NULL),'[]') items
 FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id LEFT JOIN invoice_items ii ON ii.invoice_id=i.id LEFT JOIN products p ON p.id=ii.product_id
 WHERE i.id=$1 GROUP BY i.id,c.name,c.mobile,c.address`,[q.params.id]);if(!r.rows[0])return s.status(404).json({error:'Invoice not found.'});s.json({invoice:r.rows[0]});
}));
app.post('/api/collections',requireAuth,ar(async(q,s)=>{
 const b=q.body;if(!b.customerId||!isDate(b.date)||!Number.isFinite(Number(b.amount))||Number(b.amount)<=0)return s.status(400).json({error:'Select a customer, date and valid receipt amount.'});
 const c=await pool.connect();try{await c.query('BEGIN');
  const customer=await c.query('SELECT id FROM customers WHERE id=$1 FOR UPDATE',[b.customerId]);if(!customer.rows[0])throw Object.assign(new Error('Customer not found.'),{status:404});
  let invoiceId=b.invoiceId||null;
  if(invoiceId){const inv=await c.query('SELECT id,total,amount_paid,customer_id FROM invoices WHERE id=$1 FOR UPDATE',[invoiceId]);if(!inv.rows[0]||inv.rows[0].customer_id!==b.customerId)throw Object.assign(new Error('Invoice does not belong to this customer.'),{status:400});if(Number(b.amount)>Number(inv.rows[0].total)-Number(inv.rows[0].amount_paid))throw Object.assign(new Error('Receipt exceeds invoice balance.'),{status:400});await c.query('UPDATE invoices SET amount_paid=amount_paid+$1 WHERE id=$2',[b.amount,invoiceId]);}
  const r=await c.query('INSERT INTO collections(customer_id,invoice_id,collection_date,amount,payment_mode,reference_notes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[b.customerId,invoiceId,b.date,b.amount,b.paymentMode||'Cash',String(b.notes||''),q.user.sub]);await c.query('COMMIT');s.status(201).json({collection:r.rows[0]});
 }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}));
app.post('/api/expenses',requireAuth,allowRoles('ADMIN','MANAGER'),ar(async(q,s)=>{const b=q.body;if(!isDate(b.date)||!String(b.category||'').trim()||!Number.isFinite(Number(b.amount))||Number(b.amount)<=0)return s.status(400).json({error:'Invalid expense.'});const r=await pool.query('INSERT INTO expenses(expense_date,category,description,amount,payment_mode,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[b.date,String(b.category),String(b.description||''),b.amount,b.paymentMode||'Cash',q.user.sub]);s.status(201).json({expense:r.rows[0]});}));
app.get('/api/dashboard',requireAuth,ar(async(_q,s)=>{
 const [stock,t]=await Promise.all([
 pool.query(`SELECT p.id,p.name,p.opening_stock,COALESCE(pr.qty,0)::int produced,COALESCE(iv.qty,0)::int dispatched,COALESCE(d.qty,0)::int damaged,(p.opening_stock+COALESCE(pr.qty,0)-COALESCE(iv.qty,0)-COALESCE(d.qty,0))::int available FROM products p LEFT JOIN(SELECT product_id,SUM(quantity) qty FROM production_entries GROUP BY product_id)pr ON pr.product_id=p.id LEFT JOIN(SELECT product_id,SUM(quantity) qty FROM invoice_items GROUP BY product_id)iv ON iv.product_id=p.id LEFT JOIN(SELECT product_id,SUM(quantity) qty FROM damage_entries GROUP BY product_id)d ON d.product_id=p.id ORDER BY p.name`),
 pool.query(`SELECT COALESCE((SELECT SUM(total) FROM invoices),0) sales,COALESCE((SELECT SUM(amount) FROM collections),0) collections,COALESCE((SELECT SUM(amount) FROM expenses),0) expenses,COALESCE((SELECT SUM(quantity) FROM production_entries),0) production,COALESCE((SELECT SUM(total-amount_paid) FROM invoices),0) invoice_balance`)
 ]);s.json({stock:stock.rows,totals:t.rows[0]});
}));
app.get('/api/reports/summary',requireAuth,ar(async(q,s)=>{
 const f=q.query.from||'1900-01-01',t=q.query.to||'2999-12-31';if(!isDate(f)||!isDate(t)||f>t)return s.status(400).json({error:'Invalid date range.'});
 const r=await pool.query(`SELECT (SELECT COALESCE(SUM(total),0) FROM invoices WHERE invoice_date BETWEEN $1 AND $2) sales,(SELECT COALESCE(SUM(amount),0) FROM collections WHERE collection_date BETWEEN $1 AND $2) collections,(SELECT COALESCE(SUM(amount),0) FROM expenses WHERE expense_date BETWEEN $1 AND $2) expenses,(SELECT COALESCE(SUM(raw_material_cost+labour_cost+power_fuel_cost+other_cost),0) FROM production_entries WHERE production_date BETWEEN $1 AND $2) production_cost`,[f,t]);s.json({summary:r.rows[0]});
}));
app.use('/api',(_q,s)=>s.status(404).json({error:'API route not found.'}));
app.use((e,_q,s,_n)=>{console.error(e);if(e.code==='23505')return s.status(409).json({error:'Duplicate record.'});if(e.code==='23503')return s.status(400).json({error:'Related record not found.'});s.status(e.status||500).json({error:e.status?e.message:'Server error. Check server logs.'});});
app.listen(Number(process.env.PORT||3000),()=>console.log(`Vivek Brick ERP V2.1 running at http://localhost:${process.env.PORT||3000}`));
