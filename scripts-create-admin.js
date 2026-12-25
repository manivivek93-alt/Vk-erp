// Run: node scripts-create-admin.js
// Set ADMIN_NAME, ADMIN_USERNAME and ADMIN_PASSWORD in your environment first.
// Do not use a weak or shared password.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool } = require('./db');

(async () => {
  try {
    const name = process.env.ADMIN_NAME || 'ERP Administrator';
    const username = String(process.env.ADMIN_USERNAME || '').trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || '';
    if (!username || password.length < 10) {
      throw new Error('Set ADMIN_USERNAME and ADMIN_PASSWORD (minimum 10 characters).');
    }
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      `INSERT INTO users(full_name,username,password_hash,role)
       VALUES($1,$2,$3,'ADMIN')
       ON CONFLICT(username) DO NOTHING`,
      [name, username, hash]
    );
    console.log('Admin account created if username was new.');
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
