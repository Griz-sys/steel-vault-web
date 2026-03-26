import pkg from 'pg';
const { Client } = pkg;
import dotenv from 'dotenv';

dotenv.config();

export async function queryDatabase(sql) {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    statement_timeout: 30000, // 30 seconds
  });

  try {
    await client.connect();
    const result = await client.query(sql);
    return result.rows;
  } finally {
    await client.end();
  }
}
