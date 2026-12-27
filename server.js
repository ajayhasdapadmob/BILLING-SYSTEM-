
const express = require("express");
const { Pool } = require("pg");
const crypto = require("crypto");
const cors = require("cors");

const app = express();

app.use(cors({
  origin: "https://billing.intelloelectric.com"
}));

app.use(express.json({ limit: "20mb" }));

const PORT = process.env.PORT || 3000;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL
    ? { rejectUnauthorized: false }
    : false
});

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI;
const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const MIGRATION_TOKEN = process.env.MIGRATION_TOKEN;

// Temporary OAuth state storage
const oauthStates = new Map();

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS google_drive_connection (
      id INTEGER PRIMARY KEY,
      refresh_token TEXT NOT NULL,
      connected_email TEXT,
      connected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS pos_data (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL,
      version INTEGER DEFAULT 1,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}
// Protect the Google connection setup route
function adminAuth(req, res, next) {
  const auth = req.headers.authorization || "";

  if (!auth.startsWith("Basic ")) {
    res.set("WWW-Authenticate", 'Basic realm="Admin Setup"');
    return res.status(401).send("Admin login required");
  }

  const decoded = Buffer.from(auth.slice(6), "base64").toString();
  const separator = decoded.indexOf(":");

  const username = decoded.slice(0, separator);
  const password = decoded.slice(separator + 1);

  if (
    username !== ADMIN_USER ||
    password !== ADMIN_PASSWORD ||
    !ADMIN_USER ||
    !ADMIN_PASSWORD
  ) {
    return res.status(403).send("Access denied");
  }

  next();
}

// Start Google Drive connection
app.get("/auth/google", adminAuth, (req, res) => {
  if (!CLIENT_ID || !REDIRECT_URI) {
    return res.status(500).send("Google OAuth settings missing");
  }

  const state = crypto.randomBytes(32).toString("hex");
  oauthStates.set(state, Date.now());

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: "code",
    scope: "openid email https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: "consent",
    state
  });

  res.redirect(
    "https://accounts.google.com/o/oauth2/v2/auth?" +
    params.toString()
  );
});

// Google OAuth callback
app.get("/auth/google/callback", async (req, res) => {
  try {
    const { code, state, error } = req.query;

    if (error) {
      return res.status(400).send("Google authorization cancelled");
    }

    const createdAt = oauthStates.get(state);

    if (
      !state ||
      !createdAt ||
      Date.now() - createdAt > 10 * 60 * 1000
    ) {
      return res.status(400).send("Invalid or expired OAuth state");
    }

    oauthStates.delete(state);

    const tokenResponse = await fetch(
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
          code,
          client_id: CLIENT_ID,
          client_secret: CLIENT_SECRET,
          redirect_uri: REDIRECT_URI,
          grant_type: "authorization_code"
        })
      }
    );

    const tokens = await tokenResponse.json();

    if (!tokenResponse.ok) {
      throw new Error(tokens.error_description || tokens.error);
    }

    if (!tokens.refresh_token) {
      throw new Error(
        "Refresh token nahi mila. Google consent dobara authorize karein."
      );
    }

    const userResponse = await fetch(
      "https://www.googleapis.com/oauth2/v2/userinfo",
      {
        headers: {
          Authorization: "Bearer " + tokens.access_token
        }
      }
    );

    const user = await userResponse.json();

    await pool.query(
      `INSERT INTO google_drive_connection
       (id, refresh_token, connected_email, connected_at)
       VALUES (1, $1, $2, CURRENT_TIMESTAMP)
       ON CONFLICT (id)
       DO UPDATE SET
         refresh_token = EXCLUDED.refresh_token,
         connected_email = EXCLUDED.connected_email,
         connected_at = CURRENT_TIMESTAMP`,
      [tokens.refresh_token, user.email || null]
    );

    res.send(`
      <h2>Google Drive Connected Successfully!</h2>
      <p>Account: ${String(user.email || "Connected").replace(/[<>&"]/g, "")}</p>
      <p>You can close this page now.</p>
    `);

  } catch (error) {
    console.error("Google OAuth error:", error.message);
    res.status(500).send("Google connection failed. Server logs check karein.");
  }
});

// Shared connection status for all devices
app.get("/api/drive/status", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT connected_email, connected_at
       FROM google_drive_connection
       WHERE id = 1`
    );

    if (!result.rows.length) {
      return res.json({ connected: false });
    }

    res.json({
      connected: true,
      email: result.rows[0].connected_email,
      connectedAt: result.rows[0].connected_at
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Status check failed" });
  }
});
// One-time secure POS data import
app.post("/api/admin/import", async (req, res) => {
  const suppliedToken = req.get("x-migration-token") || "";

  if (
    !MIGRATION_TOKEN ||
    !suppliedToken ||
    suppliedToken.length !== MIGRATION_TOKEN.length ||
    !crypto.timingSafeEqual(
      Buffer.from(suppliedToken),
      Buffer.from(MIGRATION_TOKEN)
    )
  ) {
    return res.status(401).json({
      error: "Unauthorized"
    });
  }

  const input = req.body;

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !Array.isArray(input.items) ||
    !Array.isArray(input.bills)
  ) {
    return res.status(400).json({
      error: "Invalid backup data"
    });
  }

  const data = {
    items: input.items,
    bills: input.bills,
    customers: Array.isArray(input.customers) ? input.customers : [],
    purchases: Array.isArray(input.purchases) ? input.purchases : [],
    duePayments: Array.isArray(input.duePayments) ? input.duePayments : [],
    operators: Array.isArray(input.operators) ? input.operators : [],
    settings:
      input.settings &&
      typeof input.settings === "object" &&
      !Array.isArray(input.settings)
        ? input.settings
        : {}
  };

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("BEGIN");
    transactionStarted = true;

    // Prevent two import requests from running together
    await client.query("SELECT pg_advisory_xact_lock(724190)");

    const existing = await client.query(
      "SELECT id FROM pos_data WHERE id = 1"
    );

    if (existing.rows.length > 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(409).json({
        error: "Data already imported. Existing data was not changed."
      });
    }

    await client.query(
      `INSERT INTO pos_data (id, data, version, updated_at)
       VALUES (1, $1::jsonb, 1, CURRENT_TIMESTAMP)`,
      [JSON.stringify(data)]
    );

    await client.query("COMMIT");
    transactionStarted = false;

    return res.json({
      success: true,
      message: "POS data imported successfully",
      counts: {
        items: data.items.length,
        bills: data.bills.length,
        customers: data.customers.length,
        purchases: data.purchases.length,
        duePayments: data.duePayments.length,
        operators: data.operators.length
      }
    });

  } catch (error) {
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => {});
    }

    console.error("POS import error:", error.message);

    return res.status(500).json({
      error: "Import failed. Existing data was not intentionally overwritten."
    });

  } finally {
    client.release();
  }
});
// Start server
initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log("INTELLO ELECTRIC Backend running on port " + PORT);
    });
  })
  .catch(error => {
    console.error("Database initialization failed:", error);
    process.exit(1);
  });
