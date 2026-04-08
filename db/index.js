const { Pool } = require("pg");
require("dotenv").config();

// const isProduction = process.env.NODE_ENV === "production";

const hasDatabaseUrl = !!process.env.DATABASE_URL;

const pool = hasDatabaseUrl ? 
new Pool ({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  // For production always live
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
  max: 5,
  keepAlive: true,
}) :
new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

pool.on("connect", () => {
  console.log("Connected to PostgreSQL");
});

// For production always live
pool.on("error", (err) => {
  console.error("Unexpected DB error:", err.message);
});

module.exports = pool;

// const { Pool } = require("pg");

// const isProduction = process.env.NODE_ENV === "production";

// const pool = new Pool({
//   connectionString: process.env.DATABASE_URL,
//   ssl: isProduction
//     ? { rejectUnauthorized: false }
//     : false,
// });

// pool.on("connect", () => {
//   console.log("Connected to PostgreSQL");
// });

// module.exports = pool;