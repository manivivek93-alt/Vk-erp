require('dotenv').config();
const fs = require('fs');
const { pool } = require('./db');

(async () => {
  try {
    const schema = fs.readFileSync('./schema.sql', 'utf8');
    await pool.query(schema);
    await pool.query(`CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START 1`);
    console.log('Database schema installed.');
  } catch (e) {
    console.error('Database initialization failed:', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
