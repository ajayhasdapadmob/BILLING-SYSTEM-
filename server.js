
const express = require("express");
const { Pool } = require("pg");
const crypto = require("crypto");
const cors = require("cors");

const app = express();

app.use(cors({
  origin: "https://billing.intelloelectric.com"
}));

app.use(express.json());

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
