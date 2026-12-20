// One tiny interface over two backends: Postgres when DATABASE_URL is set, else SQLite in /tmp.
// SQL is written with `?` placeholders and ISO-free portable types (TEXT ids, INTEGER flags).
const url = process.env.DATABASE_URL;
let run; // (sql, params) => Promise<rows[]>

if (url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url });
  run = async (sql, params = []) => {
    let i = 0;
    return (await pool.query(sql.replace(/\?/g, () => `$${++i}`), params)).rows;
  };
} else {
  const { DatabaseSync } = await import('node:sqlite');
  const file = process.env.SQLITE_PATH || '/tmp/todo.db';
  const db = new DatabaseSync(file);
  run = async (sql, params = []) => {
    const st = db.prepare(sql);
    return /^\s*select/i.test(sql) ? st.all(...params) : (st.run(...params), []);
  };
}

export const query = run;
export const backend = url ? 'postgres' : 'sqlite';

await run(`CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL)`);
await run(`CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL)`);
await run(`CREATE TABLE IF NOT EXISTS todos (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)`);
// due ('YYYY-MM-DD' or NULL) came later; no portable "ADD COLUMN IF NOT EXISTS", so a duplicate is fine.
try {
  await run('ALTER TABLE todos ADD COLUMN due TEXT');
} catch (e) {
  if (!/duplicate column|already exists/i.test(e.message)) throw e;
}
