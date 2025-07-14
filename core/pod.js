const { Pool } = require("pg");
const redis = require("redis");

let globalPool = null;
let globalRedis = null;

// Initialize PostgreSQL Pool
async function initPool() {
  if (!globalPool) {
    console.log("⏳ Connecting to PostgreSQL...");
    globalPool = new Pool({
      user: process.env.DB_USER,
      host: process.env.DB_HOST,
      database: process.env.DB_NAME,
      password: process.env.DB_PASS,
      port: Number(process.env.DB_PORT),
    });
    console.log("✅ PostgreSQL connected.");
  }
  return globalPool;
}

// Initialize Redis
async function initRedis() {
  if (!globalRedis && process.env.USE_REDIS === "true") {
    console.log("⏳ Connecting to Redis...");
    globalRedis = redis.createClient({
      socket: {
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT),
      },
    });
    globalRedis.on("error", (err) => console.error("❌ Redis error:", err));
    await globalRedis.connect();
    console.log("✅ Redis connected.");
  }
  return globalRedis;
}

class PDO {
  constructor() {
    this.pool = null;
    this.redis = null;
  }

  async connect() {
    this.pool = await initPool();
    this.redis = await initRedis();
  }

  /**
   * Execute raw SQL with optional Redis caching
   * @param {Object} options
   * @param {string} options.sqlQuery - SQL string to execute
   * @param {number} options.ttl - Time to live in Redis (in seconds)
   */
  async execute({ sqlQuery = "", ttl = 120 }) {
    if (!this.pool || (process.env.USE_REDIS === "true" && !this.redis)) {
      await this.connect();
    }

    const key = this.redis ? `sql:${sqlQuery.replace(/\s+/g, " ")}` : null;

    if (this.redis && key) {
      const cached = await this.redis.get(key);
      if (cached) {
        console.log(`🟢 Data retrieved from Redis cache for SQL key: ${key}`);
        return JSON.parse(cached);
      }
    }

    console.log("🟡 Executing SQL query from DB...");
    const result = await this.pool.query(sqlQuery);
    const data = result.rows;

    if (this.redis && key) {
      console.log(`📝 Caching SQL result in Redis with key: ${key} (TTL: ${ttl}s)`);
      await this.redis.set(key, JSON.stringify(data), { EX: ttl });
    }

    return data;
  }

  /**
   * Execute a stored procedure with parameters (PostgreSQL style) and optional Redis cache
   * @param {Object} options
   * @param {string} options.procName - Name of the stored procedure
   * @param {Array} options.inputParams - Input parameters [{ name, value }]
   * @param {string|null} options.key - Optional Redis key
   * @param {number} options.ttl - TTL in seconds
   */
  async callProcedure({
    procName,
    inputParams = [],
    key = null,
    ttl = 120,
  }) {
    if (!this.pool || (process.env.USE_REDIS === "true" && !this.redis)) {
      await this.connect();
    }

    const values = inputParams.map((p) => p.value);
    const placeholders = inputParams.map((_, i) => `$${i + 1}`).join(",");
    const query = `SELECT * FROM ${procName}(${placeholders})`;

    if (!key && this.redis) {
      const inputStr = inputParams.map((p) => `${p.name}=${p.value}`).join("|");
      key = `proc:${procName}:${inputStr}`;
    }

    if (this.redis && key) {
      const cached = await this.redis.get(key);
      if (cached) {
        console.log(`🟢 Data retrieved from Redis cache for procedure key: ${key}`);
        return JSON.parse(cached);
      }
    }

    console.log(`🛠️ Calling stored procedure: ${procName}`);
    const result = await this.pool.query(query, values);
    const data = result.rows;

    if (this.redis && key) {
      console.log(`📝 Caching procedure result in Redis with key: ${key} (TTL: ${ttl}s)`);
      await this.redis.set(key, JSON.stringify({ data }), { EX: ttl });
    }

    return { data };
  }
}

module.exports = PDO;
