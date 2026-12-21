// Tạo bảng (chạy lại nhiều lần không sao).
import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);
const text = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
for (const stmt of text.split(';').map(s => s.trim()).filter(Boolean)) await sql.query(stmt);
const rows = await sql.query("select table_name from information_schema.tables where table_name like 'tan\\_%' order by 1");
console.log('Các bảng hiện có:', rows.map(r => r.table_name).join(', '));
