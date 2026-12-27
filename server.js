
const express = require("express");
const { Pool } = require("pg");
const crypto = require("crypto");
const cors = require("cors");
const { isDeepStrictEqual } = require("util");

const app = express();

app.use(cors({
  origin: "https://billing.intelloelectric.com",
  methods: ["GET", "POST", "PUT", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "x-migration-token"]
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
const POS_SESSION_SECRET = process.env.POS_SESSION_SECRET;

const oauthStates = new Map();


// DATABASE INITIALIZATION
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

  if (!POS_SESSION_SECRET || POS_SESSION_SECRET.length < 32) {
    throw new Error("POS_SESSION_SECRET missing or too short");
  }

  console.log("Database initialized successfully");
}


// ADMIN AUTHENTICATION FOR GOOGLE SETUP
function adminAuth(req, res, next) {
  const auth = req.headers.authorization || "";

  if (!auth.startsWith("Basic ")) {
    res.set("WWW-Authenticate", 'Basic realm="Admin Setup"');
    return res.status(401).send("Admin login required");
  }

  try {
    const decoded = Buffer.from(
      auth.slice(6),
      "base64"
    ).toString();

    const separator = decoded.indexOf(":");

    if (separator < 0) {
      return res.status(403).send("Access denied");
    }

    const username = decoded.slice(0, separator);
    const password = decoded.slice(separator + 1);

    if (
      !ADMIN_USER ||
      !ADMIN_PASSWORD ||
      username !== ADMIN_USER ||
      password !== ADMIN_PASSWORD
    ) {
      return res.status(403).send("Access denied");
    }

    next();

  } catch (error) {
    return res.status(403).send("Access denied");
  }
}


// GOOGLE DRIVE CONNECTION
app.get("/auth/google", adminAuth, (req, res) => {
  if (!CLIENT_ID || !CLIENT_SECRET || !REDIRECT_URI) {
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


// GOOGLE OAUTH CALLBACK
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
      throw new Error("Google refresh token nahi mila");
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
    res.status(500).send("Google connection failed");
  }
});


// GOOGLE DRIVE STATUS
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
    console.error("Drive status error:", error.message);
    res.status(500).json({ error: "Status check failed" });
  }
});


// ONE-TIME OLD DATA IMPORT
app.post("/api/admin/import", async (req, res) => {
  const supplied = Buffer.from(
    req.get("x-migration-token") || ""
  );

  const expected = Buffer.from(MIGRATION_TOKEN || "");

  if (
    !MIGRATION_TOKEN ||
    supplied.length !== expected.length ||
    !crypto.timingSafeEqual(supplied, expected)
  ) {
    return res.status(401).json({ error: "Unauthorized" });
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
    customers: Array.isArray(input.customers)
      ? input.customers : [],
    purchases: Array.isArray(input.purchases)
      ? input.purchases : [],
    duePayments: Array.isArray(input.duePayments)
      ? input.duePayments : [],
    operators: Array.isArray(input.operators)
      ? input.operators : [],
    settings:
      input.settings &&
      typeof input.settings === "object" &&
      !Array.isArray(input.settings)
        ? input.settings : {}
  };

  let client;
  let transactionStarted = false;

  try {
    client = await pool.connect();

    await client.query("BEGIN");
    transactionStarted = true;

    await client.query(
      "SELECT pg_advisory_xact_lock(724190)"
    );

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
      `INSERT INTO pos_data
       (id, data, version, updated_at)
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
    if (transactionStarted && client) {
      await client.query("ROLLBACK").catch(() => {});
    }

    console.error("POS import error:", error.message);

    return res.status(500).json({
      error: "Import failed"
    });

  } finally {
    if (client) client.release();
  }
});


// CREATE POS SESSION TOKEN
function createPosToken(operator) {
  const payload = Buffer.from(
    JSON.stringify({
      id: operator.id,
      exp: Date.now() + 12 * 60 * 60 * 1000
    })
  ).toString("base64url");

  const signature = crypto
    .createHmac("sha256", POS_SESSION_SECRET)
    .update(payload)
    .digest("base64url");

  return payload + "." + signature;
}


// VERIFY POS SESSION AND CURRENT OPERATOR
async function verifyPosToken(req, res, next) {
  try {
    const token = (
      req.headers.authorization || ""
    ).replace(/^Bearer /, "");

    const parts = token.split(".");

    if (parts.length !== 2) {
      return res.status(401).json({ error: "Login required" });
    }

    const expected = crypto
      .createHmac("sha256", POS_SESSION_SECRET)
      .update(parts[0])
      .digest();

    const supplied = Buffer.from(parts[1], "base64url");

    if (
      supplied.length !== expected.length ||
      !crypto.timingSafeEqual(supplied, expected)
    ) {
      return res.status(401).json({ error: "Invalid session" });
    }

    const session = JSON.parse(
      Buffer.from(parts[0], "base64url").toString()
    );

    if (
      !session.id ||
      !session.exp ||
      Date.now() > session.exp
    ) {
      return res.status(401).json({ error: "Session expired" });
    }

    const result = await pool.query(
      "SELECT data FROM pos_data WHERE id = 1"
    );

    if (!result.rows.length) {
      return res.status(404).json({ error: "POS data not found" });
    }

    const operators = result.rows[0].data.operators || [];

    const operator = operators.find(
      o => String(o.id) === String(session.id)
    );

    if (!operator) {
      return res.status(401).json({
        error: "Operator account not found"
      });
    }

    req.posOperator = {
      id: operator.id,
      name: operator.name,
      role: operator.role
    };

    next();

  } catch (error) {
    console.error("Session verification error:", error.message);
    return res.status(401).json({ error: "Invalid session" });
  }
}


// POS OPERATOR LOGIN
app.post("/api/pos/login", async (req, res) => {
  try {
    const { id, pin } = req.body || {};

    if (
      typeof id !== "string" ||
      typeof pin !== "string" ||
      !id ||
      !pin
    ) {
      return res.status(400).json({
        error: "Enter operator ID and PIN"
      });
    }

    const result = await pool.query(
      "SELECT data FROM pos_data WHERE id = 1"
    );

    if (!result.rows.length) {
      return res.status(404).json({
        error: "POS data not found"
      });
    }

    const operators = result.rows[0].data.operators || [];

    const operator = operators.find(o => {
      if (
        String(o.id) !== id ||
        typeof o.pin !== "string"
      ) {
        return false;
      }

      const savedPin = Buffer.from(o.pin);
      const enteredPin = Buffer.from(pin);

      return (
        savedPin.length === enteredPin.length &&
        crypto.timingSafeEqual(savedPin, enteredPin)
      );
    });

    if (!operator) {
      return res.status(401).json({
        error: "Invalid ID/PIN"
      });
    }

    return res.json({
      success: true,
      token: createPosToken(operator),
      operator: {
        id: operator.id,
        name: operator.name,
        role: operator.role
      }
    });

  } catch (error) {
    console.error("POS login error:", error.message);
    res.status(500).json({ error: "Login failed" });
  }
});


// READ SHARED POS DATA
// Operator PINs are never sent to the browser.
app.get("/api/pos/data", verifyPosToken, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT data, version, updated_at FROM pos_data WHERE id = 1"
    );

    if (!result.rows.length) {
      return res.status(404).json({
        error: "POS data not found"
      });
    }

    const safeData = JSON.parse(
      JSON.stringify(result.rows[0].data)
    );

    safeData.operators = (
      safeData.operators || []
    ).map(operator => {
      const { pin, ...safeOperator } = operator;
      return safeOperator;
    });

    res.json({
      data: safeData,
      version: result.rows[0].version,
      updatedAt: result.rows[0].updated_at
    });

  } catch (error) {
    console.error("POS read error:", error.message);
    res.status(500).json({
      error: "Could not read POS data"
    });
  }
});


// SAVE SHARED POS DATA
// Only Admin can change operators and settings.
app.put("/api/pos/data", verifyPosToken, async (req, res) => {
  const { data, version } = req.body || {};

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !Array.isArray(data.items) ||
    !Array.isArray(data.bills) ||
    !Array.isArray(data.customers) ||
    !Array.isArray(data.purchases) ||
    !Array.isArray(data.duePayments) ||
    !Array.isArray(data.operators) ||
    !data.settings ||
    typeof data.settings !== "object" ||
    Array.isArray(data.settings) ||
    !Number.isInteger(version)
  ) {
    return res.status(400).json({
      error: "Invalid or incomplete POS data"
    });
  }

  let client;
  let transactionStarted = false;

  try {
    client = await pool.connect();

    await client.query("BEGIN");
    transactionStarted = true;

    const currentResult = await client.query(
      "SELECT data, version FROM pos_data WHERE id = 1 FOR UPDATE"
    );

    if (!currentResult.rows.length) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(404).json({
        error: "POS data not found"
      });
    }

    const currentData = currentResult.rows[0].data;
    const currentOperators = currentData.operators || [];

    const isAdmin =
      String(req.posOperator.role || "").toLowerCase() === "admin";

    // Preserve existing PINs.
    // Only Admin may set a new PIN.
    data.operators = data.operators.map(operator => {
      const existing = currentOperators.find(
        o => String(o.id) === String(operator.id)
      );

      if (existing) {
        const newPin =
          isAdmin &&
          typeof operator.pin === "string" &&
          operator.pin.length > 0
            ? operator.pin
            : existing.pin;

        return {
          ...operator,
          pin: newPin
        };
      }

      return operator;
    });

    // Require PIN for every new operator.
    if (
      data.operators.some(
        o => !o || typeof o !== "object" ||
        typeof o.pin !== "string" || !o.pin
      )
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(400).json({
        error: "Every operator must have a PIN"
      });
    }

    // Non-admin cannot change operators or settings.
    if (
      !isAdmin &&
      (
        !isDeepStrictEqual(
          data.operators,
          currentOperators
        ) ||
        !isDeepStrictEqual(
          data.settings,
          currentData.settings
        )
      )
    ) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(403).json({
        error: "Only Admin can change operators or settings"
      });
    }

    // Protect against another device saving newer data.
    if (currentResult.rows[0].version !== version) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(409).json({
        error: "Data changed on another device. Refresh before saving.",
        currentVersion: currentResult.rows[0].version
      });
    }

    const updated = await client.query(
      `UPDATE pos_data
       SET data = $1::jsonb,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = 1 AND version = $2
       RETURNING version, updated_at`,
      [JSON.stringify(data), version]
    );

    if (!updated.rows.length) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(409).json({
        error: "Data changed on another device. Refresh before saving."
      });
    }

    await client.query("COMMIT");
    transactionStarted = false;

    return res.json({
      success: true,
      version: updated.rows[0].version,
      updatedAt: updated.rows[0].updated_at
    });

  } catch (error) {
    if (transactionStarted && client) {
      await client.query("ROLLBACK").catch(() => {});
    }

    console.error("POS save error:", error.message);

    return res.status(500).json({
      error: "Could not save POS data"
    });

  } finally {
    if (client) client.release();
  }
});


// HEALTH CHECK
app.get("/", (req, res) => {
  res.json({
    status: "online",
    application: "INTELLO ELECTRIC Backend"
  });
});


// START SERVER
initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(
        "INTELLO ELECTRIC Backend running on port " + PORT
      );
    });
  })
  .catch(error => {
    console.error("Database initialization failed:", error);
    process.exit(1);
  });
