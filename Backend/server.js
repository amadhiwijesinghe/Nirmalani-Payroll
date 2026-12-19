require("dotenv").config();
const express = require("express");
const cors = require("cors");
const mysql = require("mysql2");
const multer = require("multer");
const cloudinary = require("cloudinary").v2;

cloudinary.config({
  secure: true
});
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const mysqldump = require("mysqldump");
const fs = require("fs");
const path = require("path");

const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand
} = require("@aws-sdk/client-s3");

const {
  getSignedUrl
} = require("@aws-sdk/s3-request-presigner");

const PDFDocument = require("pdfkit");
const puppeteer = require("puppeteer");
const app = express();

const s3 = new S3Client({
  region: process.env.AWS_REGION,

  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
  }
});

async function uploadToS3(file, folder = "expenditure") {

  const fileName =
    `${Date.now()}-${file.originalname.replace(/\s+/g, "_")}`;

  const key = `${folder}/${fileName}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: process.env.AWS_BUCKET_NAME,
      Key: key,
      Body: file.buffer,
      ContentType: file.mimetype
    })
  );

  return key;
}

async function getSignedS3Url(key) {

  const command = new GetObjectCommand({
    Bucket: process.env.AWS_BUCKET_NAME,
    Key: key,
  });

  const url = await getSignedUrl(
    s3,
    command,
    {
      expiresIn: 3600, // 1 hour
    }
  );

  return url;
}

// Upload files to Cloudinary
function uploadToCloudinary(file, folder = "expenditure") {
  return new Promise((resolve, reject) => {
    const isPdf = file.mimetype === "application/pdf";

    const baseName = path.parse(file.originalname).name
      .replace(/\s+/g, "_");

    const publicId = `${Date.now()}-${baseName}`;

    const uploadOptions = {
      folder,
      public_id: isPdf ? `${publicId}.pdf` : publicId,
      resource_type: isPdf ? "raw" : "image"
    };

    const uploadStream = cloudinary.uploader.upload_stream(
      uploadOptions,
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve({
          url: result.secure_url,
          publicId: result.public_id
        });
      }
    );

    uploadStream.end(file.buffer);
  });
}

app.use(cors({
  origin: [
    "http://localhost:3000",
    "https://nirmalani-payroll.vercel.app"
  ]
}));

app.use(express.json());


function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired session. Please log in again.",
    });
  }
}

async function logActivity({
  userId,
  username,
  action,
  module,
  recordId = null,
  description,
  oldValues = null,
  newValues = null
}) {
  await db.promise().execute(
    `INSERT INTO activity_logs
     (user_id, username, action, module, record_id,
      description, old_values, new_values)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      username,
      action,
      module,
      recordId,
      description,
      oldValues ? JSON.stringify(oldValues) : null,
      newValues ? JSON.stringify(newValues) : null
    ]
  );
}

async function safeLogActivity(data) {
  try {
    await logActivity(data);
  } catch (error) {
    console.error("Activity logging failed:", error);
  }
}

async function verifyAdmin(req, res, next) {
  try {
    if (!req.user || req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Administrator access required.",
      });
    }

    const [users] = await db.promise().execute(
      `SELECT id, username, role, is_active, account_status
       FROM app_users
       WHERE id = ?
       LIMIT 1`,
      [req.user.id]
    );

    if (
      users.length === 0 ||
      users[0].role !== "admin" ||
      !users[0].is_active ||
      users[0].account_status !== "approved"
    ) {
      return res.status(403).json({
        success: false,
        message: "Administrator account is inactive or not approved.",
      });
    }

    next();
  } catch (error) {
    console.error("Admin verification error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to verify administrator access.",
    });
  }
}




const uploadDir = path.join(
  __dirname,
  "uploads",
  "expenditure"
);

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, {
    recursive: true,
  });
}

console.log("Upload Directory:", uploadDir);

const upload = multer({
  storage: multer.memoryStorage()
});

app.use(
  "/uploads",
  express.static("uploads")
);

require("./services/backupService");

const backupRoutes = require("./routes/backupRoutes");

app.use("/api/backup", backupRoutes);


// ================= DATABASE =================


const isProduction = process.env.NODE_ENV === "production";

const db = mysql.createPool({
  host: isProduction
    ? process.env.RAILWAY_DB_HOST
    : process.env.DB_HOST,
  user: isProduction
    ? process.env.RAILWAY_DB_USER
    : process.env.DB_USER,
  password: isProduction
    ? process.env.RAILWAY_DB_PASSWORD
    : process.env.DB_PASSWORD,
  database: isProduction
    ? process.env.RAILWAY_DB_NAME
    : process.env.DB_NAME,
  port: Number(
    isProduction
      ? process.env.RAILWAY_DB_PORT || 3306
      : process.env.DB_PORT || 3306
  ),
  ...(isProduction ? { ssl: { rejectUnauthorized: false } } : {}),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});



// ================= ROOT =================

app.get("/", (req, res) => {
  res.send("Backend Working 🚀");
});

// ================= LOGIN =================


app.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required.",
      });
    }

    if (!process.env.JWT_SECRET) {
      console.error("JWT_SECRET is missing.");
      return res.status(500).json({
        success: false,
        message: "Authentication is not configured.",
      });
    }


    const [rows] = await db.promise().execute(
      `SELECT id, full_name, username, password_hash,
              role, plantation, is_active, account_status
      FROM app_users
      WHERE username = ?
      LIMIT 1`,
      [username.trim()]
    );

    if (
      rows.length === 0 ||
      !rows[0].is_active ||
      rows[0].account_status !== "approved" ||
      !(await bcrypt.compare(password, rows[0].password_hash))
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password.",
      });
    }

    const user = rows[0];


    await db.promise().execute(
      `INSERT INTO activity_logs
       (user_id, username, action, module, description)
       VALUES (?, ?, ?, ?, ?)`,
      [
        user.id,
        user.username,
        "LOGIN",
        "Authentication",
        "Staff logged in successfully"
      ]
    );

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        role: user.role,
        plantation: user.plantation,
      },
      process.env.JWT_SECRET,
      { expiresIn: "8h" }
    );

    return res.json({
      success: true,
      token,
      user: {
        id: user.id,
        full_name: user.full_name,
        username: user.username,
        role: user.role,
        plantation: user.plantation,
      },
    });
  } catch (error) {
    console.error("Login error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to log in. Please try again.",
    });
  }
});


 // ================= STAFF REGISTRATION =================

app.post("/register", async (req, res) => {
  try {
    const { fullName, username, password } = req.body;

    if (
      typeof fullName !== "string" ||
      typeof username !== "string" ||
      typeof password !== "string" ||
      !fullName.trim() ||
      !username.trim() ||
      password.length < 8
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Enter your full name, username, and a password with at least 8 characters.",
      });
    }

    const cleanName = fullName.trim();
    const cleanUsername = username.trim();

    if (cleanName.length > 100 || cleanUsername.length > 50) {
      return res.status(400).json({
        success: false,
        message: "Full name or username is too long.",
      });
    }

    const [existingUsers] = await db.promise().execute(
      "SELECT id FROM app_users WHERE username = ? LIMIT 1",
      [cleanUsername]
    );

    if (existingUsers.length > 0) {
      return res.status(409).json({
        success: false,
        message: "That username is already taken. Please choose another.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await db.promise().execute(
      `INSERT INTO app_users
        (full_name, username, password_hash, role, plantation,
         is_active, account_status)
       VALUES (?, ?, ?, 'staff', 'nirmalani', 1, 'pending')`,
      [cleanName, cleanUsername, passwordHash]
    );

    return res.status(201).json({
      success: true,
      message:
        "Registration submitted. Please wait for administrator approval before logging in.",
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "That username is already taken. Please choose another.",
      });
    }

    console.error("Staff registration error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to register. Please try again later.",
    });
  }
});



 // ================= STAFF SELF-SERVICE PASSWORD RESET =================

app.post("/reset-staff-password", async (req, res) => {
  try {
    const username =
      typeof req.body.username === "string"
        ? req.body.username.trim()
        : "";

    const password =
      typeof req.body.password === "string"
        ? req.body.password
        : "";

    const confirmPassword =
      typeof req.body.confirmPassword === "string"
        ? req.body.confirmPassword
        : "";

    if (!username || username.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid username.",
      });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Password must be between 8 and 128 characters.",
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match.",
      });
    }

    const [users] = await db.promise().execute(
      `SELECT id
       FROM app_users
       WHERE username = ?
         AND role = 'staff'
         AND is_active = 1
         AND account_status = 'approved'
       LIMIT 1`,
      [username]
    );

    if (users.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Eligible staff account not found.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const [result] = await db.promise().execute(
      `UPDATE app_users
       SET password_hash = ?
       WHERE id = ?
         AND role = 'staff'
         AND is_active = 1
         AND account_status = 'approved'`,
      [passwordHash, users[0].id]
    );

    if (result.affectedRows !== 1) {
      return res.status(400).json({
        success: false,
        message: "Unable to reset this staff password.",
      });
    }

    await safeLogActivity({
      userId: users[0].id,
      username,
      action: "RESET_PASSWORD",
      module: "Staff Management",
      recordId: users[0].id,
      description: `Staff member reset their password`
    });

    return res.json({
      success: true,
      message: "Password updated. You can now log in.",
    });
  } catch (error) {
    console.error("Staff password reset error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to reset the password. Please try again.",
    });
  }
});



 // ================= ADMIN STAFF MANAGEMENT =================

app.get("/admin/pending-users", verifyToken, verifyAdmin, async (req, res) => {
  try {
    const [users] = await db.promise().execute(
      `SELECT id, full_name, username, role, is_active,
              account_status, created_at
       FROM app_users
       WHERE account_status = 'pending'
       ORDER BY created_at ASC`
    );

    return res.json({
      success: true,
      users,
    });
  } catch (error) {
    console.error("Pending users error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load pending staff accounts.",
    });
  }
});


app.put(
  "/admin/users/:id/approve",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const userId = Number(req.params.id);

      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid user ID.",
        });
      }

      const [result] = await db.promise().execute(
        `UPDATE app_users
         SET account_status = 'approved'
         WHERE id = ?
           AND role = 'staff'
           AND account_status = 'pending'`,
        [userId]
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Pending staff account not found.",
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "APPROVE",
        module: "Staff Management",
        recordId: userId,
        description: `Approved staff account ID: ${userId}`
      });

      return res.json({
        success: true,
        message: "Staff account approved successfully.",
      });
    } catch (error) {
      console.error("Approve staff error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Unable to approve staff account.",
      });
    }
  }
);


app.put(
  "/admin/users/:id/reject",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const userId = Number(req.params.id);

      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid user ID.",
        });
      }

      const [result] = await db.promise().execute(
        `UPDATE app_users
         SET account_status = 'rejected'
         WHERE id = ?
           AND role = 'staff'
           AND account_status = 'pending'`,
        [userId]
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Pending staff account not found.",
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "REJECT",
        module: "Staff Management",
        recordId: userId,
        description: `Rejected staff account ID: ${userId}`
      });

      return res.json({
        success: true,
        message: "Staff registration rejected.",
      });
    } catch (error) {
      console.error("Reject staff error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Unable to reject staff registration.",
      });
    }
  }
);


app.put(
  "/admin/users/:id/deactivate",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const userId = Number(req.params.id);

      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({
          success: false,
          message: "Invalid user ID.",
        });
      }

      const [result] = await db.promise().execute(
        `UPDATE app_users
         SET is_active = 0
         WHERE id = ?
           AND role = 'staff'
           AND is_active = 1`,
        [userId]
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Active staff account not found.",
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DEACTIVATE",
        module: "Staff Management",
        recordId: userId,
        description: `Deactivated staff account ID: ${userId}`
      });

      return res.json({
        success: true,
        message: "Staff account deactivated successfully.",
      });
    } catch (error) {
      console.error("Deactivate staff error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Unable to deactivate staff account.",
      });
    }
  }
);


app.get(
  "/admin/users",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const [users] = await db.promise().execute(
        `SELECT id, full_name, username, role, is_active,
                account_status, created_at
         FROM app_users
         WHERE role = 'staff'
         ORDER BY created_at DESC`
      );

      return res.json({
        success: true,
        users,
      });
    } catch (error) {
      console.error("Load staff accounts error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Unable to load staff accounts.",
      });
    }
  }
);


 // ================= ADMIN DASHBOARD & ACTIVITY LOGS =================

app.get(
  "/admin/dashboard-summary",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const [[staffStats]] = await db.promise().execute(`
        SELECT
          COUNT(*) AS totalStaff,
          SUM(account_status = 'pending') AS pendingStaff,
          SUM(account_status = 'approved' AND is_active = 1) AS activeStaff,
          SUM(is_active = 0) AS inactiveStaff
        FROM app_users
        WHERE role = 'staff'
      `);

      const [recentActivity] = await db.promise().execute(`
        SELECT id, username, action, module, description, created_at
        FROM activity_logs
        ORDER BY created_at DESC
        LIMIT 10
      `);

      res.json({
        success: true,
        staffStats,
        recentActivity,
      });
    } catch (error) {
      console.error("Admin dashboard error:", error.message);
      res.status(500).json({
        success: false,
        message: "Unable to load admin dashboard.",
      });
    }
  }
);

app.get(
  "/admin/activity-logs",
  verifyToken,
  verifyAdmin,
  async (req, res) => {
    try {
      const limit = Math.min(
        Math.max(parseInt(req.query.limit, 10) || 100, 1),
        500
      );

      const [logs] = await db.promise().execute(
        `SELECT id, user_id, username, action, module,
                record_id, description, old_values,
                new_values, created_at
         FROM activity_logs
         ORDER BY created_at DESC
         LIMIT ?`,
        [limit]
      );

      res.json({
        success: true,
        logs,
      });
    } catch (error) {
      console.error("Activity logs error:", error.message);
      res.status(500).json({
        success: false,
        message: "Unable to load activity logs.",
      });
    }
  }
);



 // ================= EMPLOYEES =================

app.get("/employees", verifyToken, async (req, res) => {
  try {
    const plantation = req.query.plantation;

    const [rows] = await db.promise().query(
      `SELECT *
       FROM employees
       WHERE LOWER(plantation) = LOWER(?)`,
      [plantation]
    );

    res.json(rows);
  } catch (err) {
    console.error("Fetch employees error:", err.message);
    res.status(500).json({
      success: false,
      message: "Unable to fetch employees."
    });
  }
});

app.post("/employees", verifyToken, (req, res) => {
  const { name, memberid, NIC, basic_salary, plantation } = req.body;

  db.query(
    `INSERT INTO employees
     (name, memberid, NIC, basic_salary, plantation)
     VALUES (?, ?, ?, ?, ?)`,
    [name, memberid, NIC, basic_salary, plantation],
    async (err, result) => {
      if (err) {
        console.error("Add employee error:", err.message);
        return res.status(500).json({
          success: false,
          message: "Unable to add employee."
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Employees",
        description: `Added employee: ${name} (Member ID: ${memberid})`,
      });

      res.json(result);
    }
  );
});

app.put("/employees/:id", verifyToken, (req, res) => {
  const { name, memberid, NIC, basic_salary } = req.body;

  db.query(
    `UPDATE employees
     SET name = ?, memberid = ?, NIC = ?, basic_salary = ?
     WHERE id = ?`,
    [name, memberid, NIC, basic_salary, req.params.id],
    async (err, result) => {
      if (err) {
        console.error("Update employee error:", err.message);
        return res.status(500).json({
          success: false,
          message: "Unable to update employee."
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Employees",
        description: `Updated employee: ${name} (Member ID: ${memberid})`,
      });

      res.json(result);
    }
  );
});

app.delete("/employees/:id", verifyToken, (req, res) => {
  db.query(
    "DELETE FROM employees WHERE memberid = ?",
    [req.params.id],
    async (err, result) => {
      if (err) {
        console.error("Delete employee error:", err.message);
        return res.status(500).json({
          success: false,
          message: "Unable to delete employee."
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Employees",
        description: `Deleted employee with Member ID: ${req.params.id}`,
      });

      res.json({ success: true });
    }
  );
});

// ================= ATTENDANCE =================

app.post("/attendance", verifyToken, (req, res) => {
  const { memberid, date, present, month, plantation } = req.body;

  const sql = `
    INSERT INTO attendance
      (memberid, date, present, month, plantation)
    VALUES (?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      present = VALUES(present),
      month = VALUES(month),
      plantation = VALUES(plantation)
  `;

  db.query(sql, [memberid, date, present, month, plantation], async (err, result) => {
    if (err) return res.status(500).send(err);

    await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: "CREATE/UPDATE",
      module: "Employee Attendance",
      description: `Saved attendance for employee Member ID: ${memberid}, Date: ${date}, Present: ${present}, Plantation: ${plantation}`
    });

    res.send("Saved");
  });
});

app.get("/attendance", verifyToken, (req, res) => {

    const plantation = req.query.plantation;

    const sql = `
        SELECT
            a.*,
            e.name
        FROM attendance a
        JOIN employees e
            ON a.memberid = e.memberid
        WHERE a.plantation = ?
        ORDER BY a.date DESC
    `;

    db.query(sql,[plantation],(err,result)=>{

        if(err){
            return res.status(500).json(err);
        }

        res.json(result);

    });

});

// ================= ALLOWANCE =================

app.post("/allowance", verifyToken, (req, res) => {

  const {
    memberid,
    month,
    amount,
    plantation
  } = req.body;

  db.query(
    `INSERT INTO allowances
    (memberid, month, amount, plantation)
    VALUES (?, ?, ?, ?)`,
    [
      memberid,
      month,
      amount,
      plantation
    ],
    (err, result) => {

      if (err) {
        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Employee Allowance",
        recordId: result.insertId,
        description: `Added allowance for Member ID: ${memberid}, Month: ${month}, Amount: ${amount}, Plantation: ${plantation}`
      });

      res.send("Allowance Saved");

    }
  );

});

app.get("/allowance-summary", verifyToken, (req, res) => {

  const {
    month,
    plantation
  } = req.query;

  let query = `
    SELECT
      a.memberid,
      e.name,
      a.month,
      a.amount
    FROM allowances a
    JOIN employees e
      ON a.memberid = e.memberid
    WHERE a.plantation = ?
  `;

  const params = [plantation];

  if (month) {
    query += " AND a.month = ?";
    params.push(month);
  }

  db.query(query, params, (err, result) => {

    if (err) {
      return res.status(500).json(err);
    }

    res.json(result);

  });

});

// ================= PAYROLL (FIXED) =================

app.get("/payroll/:month?", verifyToken, (req, res) => {

    const plantation = req.query.plantation;
    const month = req.params.month;

    let query = `
        SELECT
            e.memberid,
            e.name,
            e.basic_salary,
            COALESCE(a.total_allowance,0) AS total_allowance,
            ? AS month

        FROM employees e

        LEFT JOIN
        (
            SELECT
                memberid,
                SUM(amount) AS total_allowance
            FROM allowances
            WHERE plantation = ?
            AND month = ?
            GROUP BY memberid
        ) a
        ON e.memberid = a.memberid

        WHERE e.plantation = ?
        ORDER BY e.name
    `;

    db.query(
        query,
        [
            month || "",
            plantation,
            month || "",
            plantation
        ],
        (err, result) => {

            if (err) {
                console.log(err);
                return res.status(500).json(err);
            }

            const data = result.map(emp => {

                const basic = Number(emp.basic_salary || 0);

                const allowance = Number(emp.total_allowance || 0);

                const epf8 = basic * 0.08;
                const epf12 = basic * 0.12;
                const epf20 = epf8 + epf12;
                const etf = basic * 0.03;

                return {
                    ...emp,
                    epf_8: epf8.toFixed(2),
                    epf_12: epf12.toFixed(2),
                    epf_20: epf20.toFixed(2),
                    etf: etf.toFixed(2),
                    deduction: epf8.toFixed(2),
                    net_salary: (basic + allowance - epf8).toFixed(2)
                };

            });

            res.json(data);

        }
    );

});



// ================= PLANTATION WORKERS =================
// GET PLANTATION WORKERS
app.get("/plantation-workers", verifyToken, async (req, res) => {
  const plantation = req.query.plantation;
  const includeInactive = req.query.includeInactive === "true";

  const sql = includeInactive
    ? "SELECT * FROM plantation_workers WHERE plantation = ? ORDER BY id DESC"
    : "SELECT * FROM plantation_workers WHERE plantation = ? AND is_active = 1 ORDER BY id DESC";

  db.query(sql, [plantation], (err, result) => {
    if (err) {
      console.log("Fetch plantation workers error:", err);
      return res.status(500).json(err);
    }

    res.json(result);
  });
});

app.post("/plantation-workers", verifyToken, async (req, res) => {

  const { name, epf_no, plantation } = req.body;

  db.query(
    "INSERT INTO plantation_workers (name, epf_no, plantation) VALUES (?, ?, ?)",
    [name, epf_no, plantation],
    async (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).send(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Plantation Workers",
        description: `Added plantation worker: ${name} (EPF No: ${epf_no}, Plantation: ${plantation})`,
      });

      res.json({
        success: true,
        message: "Worker added"
      });
    }
  );
});

// UPDATE PLANTATION WORKER
app.put("/plantation-workers/:id", verifyToken, async (req, res) => {

  const { name, epf_no } = req.body;

  db.query(
    "UPDATE plantation_workers SET name=?, epf_no=? WHERE id=?",
    [name, epf_no, req.params.id],
    async (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Plantation Workers",
        description: `Updated plantation worker: ${name} (EPF No: ${epf_no})`,
      });

      res.json({
        success: true,
        message: "Worker updated"
      });
    }
  );
});


// DELETE PLANTATION WORKER
app.delete("/plantation-workers/:id", verifyToken, async (req, res) => {
  const workerId = Number(req.params.id);

  if (!Number.isInteger(workerId) || workerId <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid worker ID"
    });
  }

  let connection;

  try {
    connection = await db.promise().getConnection();
    await connection.beginTransaction();

    const [worker] = await connection.execute(
      "SELECT id, name, epf_no, plantation FROM plantation_workers WHERE id = ? FOR UPDATE",
      [workerId]
    );

    if (worker.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Worker not found"
      });
    }

    // Check attendance history
    const [[attendance]] = await connection.execute(
      `SELECT COUNT(*) AS total
       FROM attendance_register
       WHERE worker_id = ?
       AND worker_type = 'plantation'`,
      [workerId]
    );

    // Check allowance history
    const [[allowance]] = await connection.execute(
      `SELECT COUNT(*) AS total
       FROM plantation_allowance
       WHERE worker_id = ?`,
      [workerId]
    );

    if (Number(attendance.total) > 0 ||
        Number(allowance.total) > 0) {

      await connection.rollback();

      return res.status(409).json({
        success: false,
        message: "Cannot delete this worker because attendance or payroll records exist."
      });
    }

    await connection.execute(
      "DELETE FROM plantation_workers WHERE id = ?",
      [workerId]
    );

    await connection.commit();

    await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: "DELETE",
      module: "Plantation Workers",
      description: `Deleted plantation worker: ${worker[0].name} (EPF No: ${worker[0].epf_no}, Plantation: ${worker[0].plantation})`,
    });

    return res.json({
      success: true,
      message: "Plantation worker deleted successfully"
    });

  } catch (err) {
    if (connection) await connection.rollback();

    console.error("DELETE PLANTATION WORKER ERROR:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to delete plantation worker"
    });

  } finally {
    if (connection) connection.release();
  }
});

    // DEACTIVATE / REACTIVATE PLANTATION WORKER
app.patch("/plantation-workers/:id/status", verifyToken, async (req, res) => {
  try {
    const workerId = Number(req.params.id);
    const status = req.body.is_active;

    if (
      !Number.isInteger(workerId) ||
      workerId <= 0 ||
      ![0, 1, "0", "1"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid worker ID or status"
      });
    }

    const [result] = await db.promise().execute(
      "UPDATE plantation_workers SET is_active = ? WHERE id = ?",
      [Number(status), workerId]
    );

    if (result.affectedRows === 0) {
  return res.status(404).json({
    success: false,
    message: "Worker not found or status unchanged"
  });
}

  await safeLogActivity({
    userId: req.user.id,
    username: req.user.username,
    action: Number(status) === 1 ? "ACTIVATE" : "DEACTIVATE",
    module: "Plantation Workers",
    recordId: workerId,
    description: Number(status) === 1
      ? `Reactivated plantation worker ID: ${workerId}`
      : `Deactivated plantation worker ID: ${workerId}`
  });

  res.json({
    success: true,
    message: Number(status) === 1
      ? "Worker reactivated successfully"
      : "Worker deactivated successfully"
  });

  } catch (err) {
    console.error("Plantation worker status error:", err);
    res.status(500).json({
      success: false,
      message: "Unable to update worker status"
    });
  }
});

// Plantation Workers Save Allowance
app.post("/plantation-allowance", verifyToken, (req, res) => {

  const {
    worker_id,
    month,
    allowance
  } = req.body;

  const sql = `
    INSERT INTO plantation_allowance
    (
      worker_id,
      month,
      allowance
    )
    VALUES (?, ?, ?)

    ON DUPLICATE KEY UPDATE
      allowance = VALUES(allowance)
  `;

  db.query(
    sql,
    [
      worker_id,
      month,
      allowance
    ],
    async (err) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Plantation Allowance",
        description: `Saved allowance for worker ID ${worker_id}, month ${month}`,
      });
      res.json({
        success: true,
        message: "Allowance Saved"
      });

    }
  );

});

// Plantation Workers Get Allowance
app.get("/plantation-allowance", verifyToken, (req, res) => {

  const {
    month,
    plantation
  } = req.query;

  const sql = `
    SELECT
      pa.worker_id,
      pa.month,
      pa.allowance,
      pw.name

    FROM plantation_allowance pa

    JOIN plantation_workers pw
      ON pw.id = pa.worker_id

    WHERE
      pa.month = ?
      AND pw.plantation = ?

    ORDER BY pw.name
  `;

  db.query(
    sql,
    [
      month,
      plantation
    ],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});

// // 🌿 Attendance
// app.post('/plantation-attendance', (req, res) => {

//   const { worker_id, days_worked, month, allowance, rate_per_day } = req.body;

//   const sql = `
//     INSERT INTO plantation_attendance
//     (
//       worker_id,
//       days_worked,
//       month,
//       allowance,
//       rate_per_day
//     )
//     VALUES (?, ?, ?, ?, ?)

//     ON DUPLICATE KEY UPDATE
//       days_worked = VALUES(days_worked),
//       allowance = VALUES(allowance),
//       rate_per_day = VALUES(rate_per_day)
//   `;

//   db.query(
//     sql,
//     [
//       worker_id,
//       days_worked,
//       month,
//       allowance || 0,
//       rate_per_day || 0
//     ],
//     (err, result) => {

//       if (err) {
//         console.log(err);
//         return res.status(500).send(err);
//       }

//       res.json({
//         success: true,
//         message: "Attendance added"
//       });
//     }
//   );
// });

// // UPDATE PLANTATION PAYROLL
// app.put("/plantation-attendance", (req, res) => {

//   const {
//     worker_id,
//     month,
//     rate_per_day
//   } = req.body;

//   const sql = `
//     UPDATE plantation_attendance
//     SET rate_per_day = ?
//     WHERE worker_id = ?
//     AND month = ?
//   `;

//   db.query(
//     sql,
//     [
//       rate_per_day,
//       worker_id,
//       month
//     ],
//     (err, result) => {

//       if (err) {
//         console.log(err);
//         return res.status(500).json(err);
//       }

//       res.json({
//         success: true,
//         message: "Rate updated"
//       });
//     }
//   );
// });

// DELETE FULL PLANTATION PAYROLL
app.delete("/plantation-attendance", verifyToken, (req, res) => {

  const { worker_id, month } = req.query;

  const deleteAttendance = `
    DELETE FROM attendance_register
    WHERE worker_id = ?
      AND worker_type = 'plantation'
      AND DATE_FORMAT(attendance_date,'%Y-%m') = ?
  `;

  const deleteAllowance = `
    DELETE FROM plantation_allowance
    WHERE worker_id = ?
      AND month = ?
  `;

  db.query(
    deleteAttendance,
    [worker_id, month],
    (err) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      db.query(
        deleteAllowance,
        [worker_id, month],
        async (err2) => {

          if (err2) {
            console.log(err2);
            return res.status(500).json(err2);
          }

          await safeLogActivity({
            userId: req.user.id,
            username: req.user.username,
            action: "DELETE",
            module: "Plantation Payroll",
            description: `Deleted plantation payroll attendance and allowance for worker ID ${worker_id}, month ${month}`,
          });

          res.json({
            success: true,
            message: "Payroll deleted"
          });

        }
      );

    }
  );

});

// // 🌿 Daily Attendance
// app.post("/plantation-daily-attendance", (req, res) => {

//   const {
//     worker_id,
//     date,
//     status,
//     rate_per_day
//   } = req.body;

//   const sql = `
//     INSERT INTO plantation_daily_attendance
//     (
//       worker_id,
//       date,
//       status,
//       rate_per_day
//     )
//     VALUES (?, ?, ?, ?)
//   `;

//   db.query(
//     sql,
//     [
//       worker_id,
//       date,
//       status,
//       rate_per_day
//     ],
//     (err) => {
//     if (err) {
//       if (err.code === "ER_DUP_ENTRY") {
//         return res.status(400).send("Already marked for this date");
//       }
//       return res.status(500).send(err);
//     }

//     res.send("Attendance saved");
//   });
// });

// app.get("/plantation-attendance-days", (req, res) => {
//   const { worker_id, month } = req.query;

//   const sql = `
//     SELECT
//     SUM(
//       CASE
//         WHEN DAYOFWEEK(date)=1
//         THEN 1.5
//         ELSE 1
//       END
//     ) AS days
//     FROM plantation_daily_attendance
//     WHERE worker_id = ?
//     AND DATE_FORMAT(date,'%Y-%m') = ?
//     AND status='present'
//   `;

//   db.query(sql, [worker_id, month], (err, result) => {
//     if (err) return res.status(500).send(err);
//     res.json(result[0]);
//   });
// });


// 🌿 Combined Data
app.get("/plantation-data", verifyToken, (req, res) => {

  const plantation = req.query.plantation;

  const sql = `
    SELECT
      pw.id AS worker_id,
      pw.name,
      pw.epf_no,

      DATE_FORMAT(ar.attendance_date,'%Y-%m') AS month,

      SUM(ar.attendance_value) AS days_worked,

      ps.daily_rate AS rate_per_day,

      SUM(ar.attendance_value) * ps.daily_rate AS amount,

      COALESCE(MAX(pa.allowance),0) AS allowance

  FROM plantation_workers pw

  JOIN attendance_register ar
  ON ar.worker_id = pw.id

  JOIN payroll_settings ps
  ON ps.plantation = pw.plantation

  LEFT JOIN plantation_allowance pa
  ON pa.worker_id = pw.id
  AND pa.month = DATE_FORMAT(ar.attendance_date,'%Y-%m')

  WHERE
      pw.plantation = ?
      AND ar.worker_type='plantation'
      AND ar.is_present=1

  GROUP BY
      pw.id,
      pw.name,
      pw.epf_no,
      DATE_FORMAT(ar.attendance_date,'%Y-%m'),
      ps.daily_rate

  ORDER BY pw.epf_no;
  `;

  db.query(sql,[plantation],(err,result)=>{
    if(err){
      return res.status(500).json(err);
    }

    res.json(result);
  });
});

// Get Daily Rate
app.get("/payroll-settings", verifyToken, (req, res) => {

  const { plantation } = req.query;

  const sql = `
    SELECT
        daily_rate,
        temporary_rate,
        rubber_bonus_rate,
        rubber_minimum_kg,
        rubber_bonus_start_kg
    FROM payroll_settings
    WHERE plantation = ?
`;

  db.query(sql, [plantation], (err, result) => {
    if (err) return res.status(500).json(err);

   if (result.length === 0) {
      return res.json({
          daily_rate: 1550,
          temporary_rate: 300,
          rubber_bonus_rate: 250,
          rubber_minimum_kg: 2.5,
          rubber_bonus_start_kg: 7
      });
    }

    res.json(result[0]);
  });

});

// Update Payroll Settings
app.put("/payroll-settings", verifyToken, (req, res) => {

  const {
    plantation,
    daily_rate,
    temporary_rate,
    rubber_bonus_rate,
    rubber_minimum_kg,
    rubber_bonus_start_kg
  } = req.body;

  const sql = `
    UPDATE payroll_settings
    SET
      daily_rate = ?,
      temporary_rate = ?,
      rubber_bonus_rate = ?,
      rubber_minimum_kg = ?,
      rubber_bonus_start_kg = ?
    WHERE plantation = ?
  `;

  db.query(
    sql,
    [
      daily_rate,
      temporary_rate,
      rubber_bonus_rate,
      rubber_minimum_kg,
      rubber_bonus_start_kg,
      plantation
    ],
    async (err) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Payroll Settings",
        description: `Updated payroll settings for ${plantation}. Daily rate: ${daily_rate}, Temporary rate: ${temporary_rate}, Rubber bonus rate: ${rubber_bonus_rate}, Rubber minimum KG: ${rubber_minimum_kg}, Rubber bonus start KG: ${rubber_bonus_start_kg}`,
      });

      res.json({
        success: true,
        message: "Payroll settings updated."
      });

    }
  );

});

// View Plantation Worker Attendance
app.get("/attendance-register/worker", verifyToken, (req, res) => {

  const { worker_id, month } = req.query;

  const sql = `
    SELECT
      id,
      attendance_date AS date,
      attendance_value
    FROM attendance_register
    WHERE worker_id = ?
      AND worker_type = 'plantation'
      AND DATE_FORMAT(attendance_date,'%Y-%m') = ?
      AND is_present = 1
    ORDER BY attendance_date
  `;

  db.query(sql, [worker_id, month], (err, result) => {

    if (err) {
      console.log(err);
      return res.status(500).json(err);
    }

    res.json(result);

  });

});

// ================= DELETE PLANTATION ATTENDANCE =================

app.delete("/attendance-register/:id", verifyToken, (req, res) => {

  const id = req.params.id;

  db.query(
    `
    DELETE
    FROM attendance_register
    WHERE id = ?
    `,
    [id],
    async (err) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Attendance Register",
        description: `Deleted plantation attendance record ID ${id}`,
      });

      res.json({
        success: true
      });

    }
  );

});

// WEEKLY REPORT
app.get("/plantation-weekly-report", verifyToken, (req, res) => {

  const { weekStart, weekEnd } = req.query;

  const sql = `
    SELECT

        ar.id,

        pw.id AS worker_id,

        pw.name,

        pw.epf_no,

        ar.attendance_date,

        ar.attendance_value,

        ps.daily_rate,

        ar.attendance_value * ps.daily_rate AS amount

    FROM attendance_register ar

    JOIN plantation_workers pw
    ON pw.id = ar.worker_id

    JOIN payroll_settings ps
    ON ps.plantation = pw.plantation

    WHERE

        ar.worker_type='plantation'

    AND DATE(ar.attendance_date)
    BETWEEN ? AND ?

    AND pw.plantation = ?

    ORDER BY

    ar.attendance_date,
    pw.epf_no
    `;

  db.query(
    sql,
    [
        weekStart,
        weekEnd,
        req.query.plantation
    ],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      res.json(result);
    }
  );
});

app.get("/dashboard/plantation-total-required/:month", verifyToken, (req, res) => {

    const month = req.params.month;
    const plantation = req.query.plantation;

    const sql = `
      SELECT

          SUM(ar.attendance_value * ps.daily_rate) AS gross,

          COALESCE(SUM(pa.allowance),0) AS allowance

      FROM plantation_workers pw

      JOIN attendance_register ar
      ON ar.worker_id = pw.id

      JOIN payroll_settings ps
      ON ps.plantation = pw.plantation

      LEFT JOIN plantation_allowance pa
      ON pa.worker_id = pw.id
      AND pa.month = DATE_FORMAT(ar.attendance_date,'%Y-%m')

      WHERE

      pw.plantation = ?

      AND ar.worker_type='plantation'

      AND ar.is_present=1

      AND DATE_FORMAT(ar.attendance_date,'%Y-%m') = ?
      `;

    db.query(
      sql,
      [plantation, month],
      (err, result) => {

        if (err) {
          console.log(err);
          return res.status(500).json(err);
        }

        const gross =
          Number(result[0].gross || 0) +
          Number(result[0].allowance || 0);

        const epf8 = gross * 0.08;
        const epf12 = gross * 0.12;
        const epf20 = epf8 + epf12;
        const etf = gross * 0.03;

        const totalRequired =
          (gross - epf8) +
          epf20 +
          etf;

        res.json({
          totalRequired
        });

      }
    );
  }
);


// ================= RUBBER TAPPERS ============
//ADD

app.get("/rubber-tappers", verifyToken, (req, res) => {

    const { plantation } = req.query;

    db.query(
        "SELECT * FROM rubber_tappers WHERE plantation = ?",
        [plantation],
        (err, result) => {

            if (err) {
                console.log(err);
                return res.status(500).json(err);
            }

            res.json(result);
        }
    );

});
app.post("/rubber-tappers", verifyToken, (req, res) => {

  const {

    name,

    plantation,

    worker_category,

    epf_no,

    epf_enabled

  } = req.body;

  db.query(
    "INSERT INTO rubber_tappers (name, plantation, worker_category, epf_no, epf_enabled) VALUES (?, ?, ?, ?, ?)",
    [name, plantation, worker_category, epf_no, epf_enabled],
    async (err, result) => {

      if (err) {
        console.log("SQL ERROR:", err);
        return res.status(500).send(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Rubber Tappers",
        description: `Added rubber tapper: ${name} (EPF No: ${epf_no || "N/A"}, Plantation: ${plantation}, Category: ${worker_category})`,
      });

      res.json({
        success: true,
        message: "Worker added"
      });
    }
  );
});

// SAVE RUBBER TAPPERS ATTENDANCE
app.post("/rubber-attendance-register", verifyToken, async (req, res) => {

  const {
    worker_id,
    plantation,
    attendance_date,
    attendance_value,
    liter,
    drc,
    kg
  } = req.body;

  const sql = `
    INSERT INTO rubber_attendance_register
    (
      worker_id,
      plantation,
      attendance_date,
      attendance_value,
      liter,
      drc,
      kg,
      status
    )
    VALUES
    (
      ?, ?, ?, ?, ?, ?, ?, 'finalized'
    )
  `;

  db.query(
    sql,
    [
      worker_id,
      plantation,
      attendance_date,
      attendance_value,
      liter,
      drc,
      kg
    ],
    async (err) => {

      if (err) {

        console.log(err);

        if (err.code === "ER_DUP_ENTRY") {

          return res.status(400).json({
            message: "Attendance already exists."
          });

        }

        return res.status(500).json(err);

      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Rubber Attendance",
        description: `Saved rubber attendance for worker ID ${worker_id} on ${attendance_date} at ${plantation}. Attendance: ${attendance_value}, KG: ${kg}`,
      });

      res.json({
        success: true
      });

    }
  );

});

// GET RUBBER TAPPERS ATTENDANCE
app.get("/rubber-attendance-register", verifyToken, async (req, res) => {

  const {
    worker_id,
    month
  } = req.query;

  const sql = `
    SELECT *
    FROM rubber_attendance_register
    WHERE worker_id = ?
      AND DATE_FORMAT(attendance_date,'%Y-%m') = ?
    ORDER BY attendance_date
  `;

  db.query(
    sql,
    [
      worker_id,
      month
    ],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});

// DELETE RUBBER TAPPERS ATTENDANCE
app.delete("/rubber-attendance-register/:id", verifyToken, (req, res) => {

    const id = req.params.id;

    const getSql = `
        SELECT
            worker_id,
            attendance_date
        FROM rubber_attendance_register
        WHERE id = ?
    `;

    db.query(getSql, [id], (err, rows) => {

        if (err) {
            console.log(err);
            return res.status(500).json(err);
        }

        if (rows.length === 0) {
            return res.status(404).json({
                message: "Attendance not found"
            });
        }

        const { worker_id, attendance_date } = rows[0];

        db.query(
            `DELETE FROM rubber_attendance_register WHERE id = ?`,
            [id],
            (err) => {

                if (err) {
                    console.log(err);
                    return res.status(500).json(err);
                }

                db.query(
                    `
                    DELETE FROM attendance_register
                    WHERE worker_type='rubber'
                    AND worker_id=?
                    AND attendance_date=?
                    `,
                    [worker_id, attendance_date],
                    async (err2) => {

                        if (err2) {
                            console.log(err2);
                            return res.status(500).json(err2);
                        }

                          await safeLogActivity({
                            userId: req.user.id,
                            username: req.user.username,
                            action: "DELETE",
                            module: "Rubber Attendance",
                            description: `Deleted rubber attendance for worker ID ${worker_id} on ${attendance_date}. Attendance record ID: ${id}`,
                        });

                        res.json({
                            success: true
                        });

                    }
                );

            }
        );

    });

});

// RUBBER TAPPERS SAVE ALLOWANCE
app.post("/rubber-allowance", verifyToken, (req,res)=>{

    const {worker_id,month,allowance}=req.body;

    const sql=`
    INSERT INTO rubber_allowance
    (
        worker_id,
        month,
        allowance
    )
    VALUES(?,?,?)

    ON DUPLICATE KEY UPDATE

    allowance=VALUES(allowance)
    `;

    db.query(
        sql,
        [worker_id,month,allowance],
        async (err)=>{

            if(err)
                return res.status(500).json(err);

              await safeLogActivity({
                userId: req.user.id,
                username: req.user.username,
                action: "UPDATE",
                module: "Rubber Allowance",
                description: `Saved rubber allowance for worker ID ${worker_id}, month ${month}. Amount: ${allowance}`,
            });

            res.json({
                success:true
            });

        }
    );

});

// RUBBER TAPPERS GET ALLOWANCE
app.get("/rubber-allowance", verifyToken, (req,res)=>{

    const {month,plantation}=req.query;

    const sql=`

    SELECT

        ra.worker_id,

        ra.month,

        ra.allowance,

        rt.name

    FROM rubber_allowance ra

    JOIN rubber_tappers rt

    ON rt.id=ra.worker_id

    WHERE

        ra.month=?

    AND rt.plantation=?

    ORDER BY rt.name

    `;

    db.query(

        sql,

        [month,plantation],

        (err,result)=>{

            if(err)
                return res.status(500).json(err);

            res.json(result);

        }

    );

});

// RUBBER TAPPERS CALENDAR
app.get("/rubber-attendance-calendar", verifyToken, (req, res) => {

    const { plantation, month, year } = req.query;

    const sql = `
        SELECT
            worker_id,
            attendance_date,
            attendance_value
        FROM rubber_attendance_register
        WHERE plantation = ?
        AND DATE_FORMAT(attendance_date,'%Y-%m') = ?
    `;

    db.query(
        sql,
        [
            plantation,
            `${year}-${String(month).padStart(2, "0")}`
        ],
        (err, result) => {

            if (err) {
                return res.status(500).json(err);
            }

            res.json(result);

        }
    );

});

// RUBBER TAPPERS PAYROLL DATA
app.get("/rubber-payroll-data", verifyToken, (req, res) => {

  const plantation = req.query.plantation;

  const sql = `
    SELECT

        rt.id AS worker_id,

        rt.name,

        rt.worker_category,

        rt.epf_no,

        rt.epf_enabled,

        DATE_FORMAT(rar.attendance_date,'%Y-%m') AS month,

        SUM(rar.attendance_value) AS worked_days,

        SUM(rar.kg) AS kg,

        COALESCE(MAX(ra.allowance),0) AS allowance,

        ps.daily_rate AS rate

    FROM rubber_tappers rt

    JOIN rubber_attendance_register rar
    ON rar.worker_id = rt.id

    JOIN payroll_settings ps
    ON ps.plantation = rt.plantation

    LEFT JOIN rubber_allowance ra
    ON ra.worker_id = rt.id
    AND ra.month = DATE_FORMAT(rar.attendance_date,'%Y-%m')

    WHERE rt.plantation = ?

    GROUP BY

        rt.id,
        rt.name,
        rt.worker_category,
        rt.epf_no,
        rt.epf_enabled,
        ps.daily_rate,
        DATE_FORMAT(rar.attendance_date,'%Y-%m')

    ORDER BY rt.name
    `;

  db.query(sql, [plantation], (err, result) => {

    if (err) {
      console.log(err);
      return res.status(500).json(err);
    }

    res.json(result);

  });

});


// GET RUBBER TAPPERS HISTORY
app.get("/rubber-attendance-history/:workerId/:month", verifyToken, (req, res) => {

    const { workerId, month } = req.params;

    const sql = `
        SELECT
          id,
          attendance_date,
          attendance_value,
          kg
      FROM rubber_attendance_register
      WHERE worker_id = ?
      AND DATE_FORMAT(attendance_date,'%Y-%m') = ?
      ORDER BY attendance_date
    `;

    db.query(sql,[workerId,month],(err,result)=>{

        if(err){
            return res.status(500).json(err);
        }

        res.json(result);

    });

});

// RUBBER TAPPERS WEEKLY REPORT
app.get("/rubber-weekly-report", verifyToken, (req, res) => {

  const { plantation, weekStart, weekEnd } = req.query;

  const sql = `
    SELECT
      rt.name,
      rt.worker_category,
      rar.attendance_date,
      rar.attendance_value,
      rar.kg,
      ps.daily_rate AS rate
    FROM rubber_attendance_register rar

    JOIN rubber_tappers rt
      ON rt.id = rar.worker_id

    JOIN payroll_settings ps
      ON ps.plantation = rt.plantation

    WHERE rt.plantation = ?
      AND rar.attendance_date BETWEEN ? AND ?

    ORDER BY rar.attendance_date, rt.name;
  `;

  db.query(sql, [plantation, weekStart, weekEnd], (err, result) => {
    if (err) {
      return res.status(500).json(err);
    }

    res.json(result);
  });

});

// ================= RUBBER TAPPERS ATTENDANCE =================

// ADD DAILY ATTENDANCE
// app.post("/rubber-tappers-attendance", (req, res) => {

// const {
//   worker_id,
//   liter,
//   brc,
//   kg,
//   rate,
//   allowance,
//   total_earning,
//   date,
//   status
// } = req.body;

//   const sql = `
//     INSERT INTO rubber_tappers_attendance
//     (
//       worker_id,
//       liter,
//       brc,
//       kg,
//       rate,
//       allowance,
//       total_earning,
//       date,
//       status
//     )
//     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
//   `;

//   db.query(
//     sql,
//     [
//       worker_id,
//       liter,
//       brc,
//       kg,
//       rate,
//       allowance || 0,
//       total_earning || 0,
//       date,
//       status || "present"
//     ],
//     (err, result) => {

//       if (err) {

//         console.log(err);

//         if (err.code === "ER_DUP_ENTRY") {
//           return res.status(400).json({
//             message: "Already marked for this date"
//           });
//         }

//         return res.status(500).json(err);
//       }

//       res.json({
//         success: true,
//         message: "Attendance Saved"
//       });
//     }
//   );
// });

// // GET ALL DATA
// app.get("/rubber-tappers-data", (req, res) => {

//   const sql = `
//     SELECT
//         rta.id,
//         rta.worker_id,

//         rt.name,
//         rt.worker_category,
//         rt.epf_no,
//         rt.epf_enabled,

//         rta.liter,
//         rta.brc,
//         rta.kg,
//         rta.rate,
//         rta.allowance,
//         rta.total_earning,
//         rta.date,
//         DATE_FORMAT(rta.date,'%Y-%m') AS month,
//         rta.status

//     FROM rubber_tappers_attendance rta

//     JOIN rubber_tappers rt
//     ON rt.id = rta.worker_id

//     WHERE rt.plantation = ?

//     ORDER BY rta.date DESC
//     `;

//   db.query(sql, [req.query.plantation], (err, result) => {

//     if (err) {
//       console.log(err);
//       return res.status(500).send(err);
//     }

//     res.json(result);
//   });
// });

// ================= DELETE RUBBER TAPPER ATTENDANCE =================

// app.delete("/rubber-tappers-attendance/:id", (req, res) => {

//   const id = req.params.id;

//   db.query(
//     "DELETE FROM rubber_tappers_attendance WHERE id = ?",
//     [id],
//     (err, result) => {

//       if (err) {
//         console.log(err);
//         return res.status(500).json(err);
//       }

//       res.json({
//         success: true,
//         message: "Attendance deleted"
//       });
//     }
//   );
// });

// ================= UPDATE RUBBER TAPPER ATTENDANCE =================

// app.put("/rubber-tappers-attendance/:id", (req, res) => {

//   const {
//     liter,
//     rate,
//     allowance,
//     total_earning
//   } = req.body;

//   const id = req.params.id;

//   const sql = `
//     UPDATE rubber_tappers_attendance
//     SET
//       liter = ?,
//       rate = ?,
//       allowance = ?,
//       total_earning = ?
//     WHERE id = ?
//   `;

//   db.query(
//     sql,
//     [
//       liter,
//       rate,
//       allowance,
//       total_earning,
//       id
//     ],
//     (err, result) => {

//       if (err) {

//         console.log(err);

//         return res.status(500).json(err);
//       }

//       res.json({
//         success: true,
//         message: "Attendance updated"
//       });
//     }
//   );
// });

// ================= RUBBER TAPPERS DASHBOARD SUMMARY =================

app.get("/dashboard/rubber-summary/:month", verifyToken, (req, res) => {

  const month = req.params.month;
  const plantation = req.query.plantation;

  const sql = `
    SELECT
      COALESCE(
        SUM(
          CASE

            /* Permanent Workers */
            WHEN rt.worker_category = 'Permanent' THEN

              CASE

                /* Below 2.5 KG = No salary */
                WHEN rta.kg < 2.5 THEN 0

                /* 2.5 KG - 7 KG */
                WHEN rta.kg <= 7 THEN
                  1550 * rta.attendance_value

                /* Above 7 KG */
                ELSE
                  (1550 * rta.attendance_value)
                  + ((rta.kg - 7) * 250)

              END

            /* Temporary Workers */
            ELSE
              rta.kg * 300

          END
        ),
        0
      ) AS total

    FROM rubber_attendance_register rta

    JOIN rubber_tappers rt
      ON rt.id = rta.worker_id

    WHERE
      DATE_FORMAT(rta.attendance_date, '%Y-%m') = ?

      AND rt.plantation = ?
  `;

  db.query(
    sql,
    [month, plantation],
    (err, result) => {

      if (err) {

        console.log(
          "RUBBER DASHBOARD ERROR:",
          err
        );

        return res
          .status(500)
          .json(err);
      }

      res.json({
        totalRequired:
          Number(result[0]?.total || 0)
      });

    }
  );

});

// ================= FULL SYSTEM PDF REPORT =================

app.get("/full-system-report/:month", verifyToken, async (req, res) => {

  const month = req.params.month;

  try {

    // EMPLOYEES
    const employees = await new Promise((resolve, reject) => {

      db.query(
        "SELECT * FROM employees",
        (err, result) => {
          if (err) reject(err);
          else resolve(result);
        }
      );
    });

    // ATTENDANCE
    const attendance = await new Promise((resolve, reject) => {

      const sql = `
        SELECT a.*, e.name
        FROM attendance a
        JOIN employees e
          ON e.memberid = a.memberid
        WHERE a.month = ?
      `;

      db.query(sql, [month], (err, result) => {
        if (err) reject(err);
        else resolve(result);
      });
    });

    // ALLOWANCES
    const allowances = await new Promise((resolve, reject) => {

      const sql = `
        SELECT al.*, e.name
        FROM allowances al
        JOIN employees e
          ON e.memberid = al.memberid
        WHERE al.month = ?
      `;

      db.query(sql, [month], (err, result) => {
        if (err) reject(err);
        else resolve(result);
      });
    });

    // RUBBER TAPPERS
    const rubber = await new Promise((resolve, reject) => {

      const sql = `
        SELECT
          rt.name,
          rta.*
        FROM rubber_tappers_attendance rta
        JOIN rubber_tappers rt
          ON rt.id = rta.worker_id
        WHERE DATE_FORMAT(rta.date, '%Y-%m') = ?
      `;

      db.query(sql, [month], (err, result) => {
        if (err) reject(err);
        else resolve(result);
      });
    });

    // CREATE PDF
    const doc = new PDFDocument({
      margin: 40,
      size: "A4"
    });

    const fileName =
      `full-system-report-${month}.pdf`;

    res.setHeader(
      "Content-Type",
      "application/pdf"
    );

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${fileName}"`
    );

    doc.pipe(res);

    // TITLE
    doc
      .fontSize(22)
      .text(
        "Nirmalani Plantation Full System Report",
        { align: "center" }
      );

    doc.moveDown();

    doc
      .fontSize(16)
      .text(`Month: ${month}`);

    doc.moveDown(2);

    // ================= EMPLOYEES =================

    doc
      .fontSize(18)
      .text("Employees");

    doc.moveDown();

    employees.forEach(emp => {

      doc
        .fontSize(12)
        .text(
          `Name: ${emp.name} | Member ID: ${emp.memberid} | Salary: Rs.${emp.basic_salary}`
        );
    });

    doc.moveDown(2);

    // ================= ATTENDANCE =================

    doc
      .fontSize(18)
      .text("Attendance");

    doc.moveDown();

    attendance.forEach(a => {

      doc
        .fontSize(12)
        .text(
          `${a.name} | ${a.date.toISOString().split("T")[0]} | Present: ${a.present}`
        );
    });

    doc.moveDown(2);

    // ================= ALLOWANCES =================

    doc
      .fontSize(18)
      .text("Allowances");

    doc.moveDown();

    allowances.forEach(al => {

      doc
        .fontSize(12)
        .text(
          `${al.name} | Rs.${al.amount}`
        );
    });

    doc.moveDown(2);

    // ================= RUBBER TAPPERS =================

    doc
      .fontSize(18)
      .text("Rubber Tappers");

    doc.moveDown();

    let rubberTotal = 0;

    rubber.forEach(r => {

      rubberTotal += Number(r.total_earning);

      doc
        .fontSize(12)
        .text(
          `${r.name} | ${r.date.toISOString().split("T")[0]} | Liter: ${r.liter} | Rate: ${r.rate} | Total: Rs.${r.total_earning}`
        );
    });

    doc.moveDown();

    doc
      .fontSize(14)
      .text(
        `Rubber Tappers Total: Rs.${rubberTotal.toFixed(2)}`
      );

    doc.moveDown(3);

    doc
      .fontSize(12)
      .text(
        "Generated Automatically by Nirmalani Payroll System",
        {
          align: "center"
        }
      );

    doc.end();

  } catch (err) {

    console.log(err);

    res.status(500).json(err);
  }
});

// ================= TEA COLLECTION =================

// ADD TEA COLLECTION
app.post("/tea-collection", verifyToken, (req, res) => {
  const {
    worker_id,
    worker_type = "plantation",
    date,
    kg,
    plantation
  } = req.body;

  if (!date || kg === undefined || !plantation) {
    return res.status(400).json({
      message: "Date, KG and plantation are required"
    });
  }

  // Ingurupaththala needs a valid worker and worker type
  if (
    plantation === "ingurupaththala" &&
    (
      !worker_id ||
      !["plantation", "casual"].includes(worker_type)
    )
  ) {
    return res.status(400).json({
      message: "A valid worker and worker type are required for Ingurupaththala"
    });
  }

  const workerValue =
    plantation === "nirmalani" ? null : worker_id;

  const sql = `
    INSERT INTO tea_collection
    (
      worker_id,
      worker_type,
      date,
      kg,
      plantation
    )
    VALUES (?, ?, ?, ?, ?)
  `;

  db.query(
    sql,
    [workerValue, worker_type, date, kg, plantation],
    async (err, result) => {
      if (err) {
        console.log("Tea Collection Add Error:", err);

        return res.status(500).json({
          message: "Error saving tea collection",
          error: err
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Tea Collection",
        description: `Added tea collection: ${kg} kg for ${plantation} on ${date}`,
      });

      res.json({
        success: true,
        id: result.insertId,
        message: "Tea collection saved"
      });
    }
  );
});


// GET TEA COLLECTION
app.get("/tea-collection", verifyToken, (req, res) => {
  const { plantation } = req.query;

  const sql = `
    SELECT
      tc.id,
      tc.worker_id,
      tc.worker_type,
      tc.date,
      tc.kg,
      COALESCE(pw.name, cw.name) AS name,
      pw.epf_no
    FROM tea_collection tc
    LEFT JOIN plantation_workers pw
      ON pw.id = tc.worker_id
    AND tc.worker_type = 'plantation'
    LEFT JOIN casual_workers cw
      ON cw.id = tc.worker_id
    AND tc.worker_type = 'casual'
    WHERE tc.plantation = ?
    ORDER BY tc.date DESC
  `;

  db.query(sql, [plantation], (err, result) => {
    if (err) {
      console.log("Tea Collection Load Error:", err);
      return res.status(500).json(err);
    }

    res.json(result);
  });
});


// UPDATE TEA COLLECTION
app.put("/tea-collection/:id", verifyToken, (req, res) => {

  const id = req.params.id;

  const { kg } = req.body;

  db.query(
    "UPDATE tea_collection SET kg = ? WHERE id = ?",
    [kg, id],
    async (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Tea Collection",
        description: `Updated tea collection record ID ${id}. New quantity: ${kg} kg`,
      });

      res.json({
        success: true,
        message: "Updated"
      });
    }
  );
});

// DELETE TEA COLLECTION
app.delete("/tea-collection/:id", verifyToken, (req, res) => {

  const id = req.params.id;

  db.query(
    "DELETE FROM tea_collection WHERE id = ?",
    [id],
    async (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Tea Collection",
        description: `Deleted tea collection record ID ${id}`,
      });

      res.json({
        success: true,
        message: "Deleted successfully"
      });
    }
  );
});

// TEA DISTRIBUTION
app.post("/tea-distribution", verifyToken, (req,res)=>{

  const {
    distribution_date,
    company,
    kg,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO tea_distribution
    (
      distribution_date,
      company,
      kg,
      plantation
    )
    VALUES (?,?,?,?)
    `,
    [
      distribution_date,
      company,
      kg,
      plantation
    ],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Tea Distribution",
        description: `Distributed ${kg} kg of tea to ${company} from ${plantation} on ${distribution_date}`,
      });

      res.json(result);
    }
  );

});

app.get("/tea-distribution", verifyToken, (req,res)=>{

  const plantation =
    req.query.plantation;

  db.query(
    `
    SELECT *
    FROM tea_distribution
    WHERE plantation = ?
    ORDER BY distribution_date DESC
    `,
    [plantation],
    (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      res.json(result);
    }
  );

});

// UPDATE TEA DISTRIBUTION
app.put("/tea-distribution/:id", verifyToken, (req, res) => {

  const { id } = req.params;

  const {
    distribution_date,
    company,
    kg
  } = req.body;

  if (!distribution_date || !company || !kg || Number(kg) <= 0) {
    return res.status(400).json({
      message: "Please provide a valid date, company and KG"
    });
  }

  db.query(
    `
    UPDATE tea_distribution
    SET
      distribution_date = ?,
      company = ?,
      kg = ?
    WHERE id = ?
    `,
    [
      distribution_date,
      company,
      kg,
      id
    ],
    async (err, result) => {

      if (err) {
        return res.status(500).json(err);
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          message: "Distribution record not found"
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Tea Distribution",
        description: `Updated tea distribution record ID ${id}`
      });

      res.json({
        message: "Tea distribution updated successfully"
      });

    }
  );

});

// DELETE TEA DISTRIBUTION
app.delete("/tea-distribution/:id", verifyToken, (req, res) => {

  const { id } = req.params;

  db.query(
    `
    DELETE FROM tea_distribution
    WHERE id = ?
    `,
    [id],
    async (err, result) => {

      if (err) {
        return res.status(500).json(err);
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          message: "Distribution record not found"
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Tea Distribution",
        description: `Deleted tea distribution record ID ${id}`
      });

      res.json({
        message: "Tea distribution deleted successfully"
      });

    }
  );

});

// ================= CINNAMON WORKERS =================

// GET CINNAMON WORKERS
app.get("/cinnamon-workers", verifyToken, (req, res) => {


    const { plantation } = req.query;

    const sql = `
        SELECT *
        FROM cinnamon_workers
        WHERE plantation = ?
        ORDER BY name
    `;

    db.query(sql, [plantation], (err, result) => {

        if (err) {
            console.log("Cinnamon Worker Load Error:", err);
            return res.status(500).json(err);
        }

        res.json(result);
    });
});

// ADD CINNAMON WORKER
app.post("/cinnamon-workers", verifyToken, (req, res) => {

    const { name, plantation } = req.body;

    if (!name || !plantation) {
        return res.status(400).json({
            message: "Name and plantation are required"
        });
    }

    const sql = `
        INSERT INTO cinnamon_workers
        (name, plantation)
        VALUES (?, ?)
    `;

    db.query(
        sql,
        [name.trim(), plantation],
        (err, result) => {

            if (err) {
                console.log("Cinnamon Worker Add Error:", err);
                return res.status(500).json(err);
            }

            safeLogActivity({
              userId: req.user.id,
              username: req.user.username,
              action: "CREATE",
              module: "Cinnamon Workers",
              recordId: result.insertId,
              description: `Added cinnamon worker: ${name.trim()}, Plantation: ${plantation}`
          });

          res.json({
              success: true,
              id: result.insertId,
              message: "Cinnamon Worker added"
          });
        }
    );
});

// UPDATE CINNAMON WORKER
app.put("/cinnamon-workers/:id", verifyToken, (req, res) => {

    const { name } = req.body;

    if (!name) {
        return res.status(400).json({
            message: "Worker name is required"
        });
    }

    const sql = `
        UPDATE cinnamon_workers
        SET name = ?
        WHERE id = ?
    `;

    db.query(
        sql,
        [name.trim(), req.params.id],
        (err, result) => {

            if (err) {
                console.log("Cinnamon Worker Update Error:", err);
                return res.status(500).json(err);
            }

            safeLogActivity({
              userId: req.user.id,
              username: req.user.username,
              action: "UPDATE",
              module: "Cinnamon Workers",
              recordId: req.params.id,
              description: `Updated cinnamon worker name to: ${name.trim()}`
          });

          res.json({
              success: true,
              message: "Cinnamon Worker updated"
          });
        }
    );
});

// DELETE CINNAMON WORKER
app.delete("/cinnamon-workers/:id", verifyToken, (req, res) => {

    const sql = `
        DELETE FROM cinnamon_workers
        WHERE id = ?
    `;

    db.query(
        sql,
        [req.params.id],
        (err, result) => {

            if (err) {
                console.log("Cinnamon Worker Delete Error:", err);
                return res.status(500).json(err);
            }

            safeLogActivity({
              userId: req.user.id,
              username: req.user.username,
              action: "DELETE",
              module: "Cinnamon Workers",
              recordId: req.params.id,
              description: `Deleted cinnamon worker ID: ${req.params.id}`
          });

          res.json({
              success: true,
              message: "Cinnamon Worker deleted"
          });
        }
    );
});

// ================= CINNAMON COLLECTION =================

// ADD CINNAMON COLLECTION
app.post("/cinnamon-collection", verifyToken, (req, res) => {

  const {
    worker_id,
    date,
    sticks,
    plantation
  } = req.body;

  if (!worker_id || !date || sticks === undefined || !plantation) {
    return res.status(400).json({
      message: "Worker, date, sticks and plantation are required"
    });
  }

  const sql = `
    INSERT INTO cinnamon_collection
    (
      worker_id,
      date,
      sticks
    )
    VALUES (?, ?, ?)
  `;

  db.query(
    sql,
    [
      worker_id,
      date,
      sticks
    ],
    (err, result) => {

      if (err) {

        console.log("Cinnamon Collection Add Error:", err);

        if (err.code === "ER_DUP_ENTRY") {

          return res.status(400).json({
            message: "This worker already has a collection entry for this date. Please edit the existing entry."
          });

        }

        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Cinnamon Collection",
        recordId: result.insertId,
        description: `Added cinnamon collection for Worker ID: ${worker_id}, Date: ${date}, Sticks: ${sticks}, Plantation: ${plantation}`
      });

      res.json({
        success: true,
        message: "Cinnamon Collection Saved"
      });

    }
  );

});


// GET CINNAMON COLLECTION
app.get("/cinnamon-collection", verifyToken, (req, res) => {

  const plantation = req.query.plantation;

  const sql = `
    SELECT
      cc.id,
      cc.worker_id,
      cc.date,
      cc.sticks,
      cw.name

    FROM cinnamon_collection cc

    JOIN cinnamon_workers cw
      ON cw.id = cc.worker_id

    WHERE cw.plantation = ?

    ORDER BY cc.date DESC
  `;

  db.query(
    sql,
    [plantation],
    (err, result) => {

      if (err) {
        console.log("Cinnamon Collection Load Error:", err);
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});


// UPDATE CINNAMON COLLECTION
app.put("/cinnamon-collection/:id", verifyToken, (req, res) => {

  const {
    date,
    sticks
  } = req.body;

  const sql = `
    UPDATE cinnamon_collection
    SET
      date = ?,
      sticks = ?
    WHERE id = ?
  `;

  db.query(
    sql,
    [
      date,
      sticks,
      req.params.id
    ],
    (err, result) => {

      if (err) {
        console.log("Cinnamon Collection Update Error:", err);
        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Cinnamon Collection",
        recordId: req.params.id,
        description: `Updated cinnamon collection ID: ${req.params.id}, Date: ${date}, Sticks: ${sticks}`
      });

      res.json({
        success: true,
        message: "Cinnamon Collection Updated"
      });

    }
  );

});


// DELETE CINNAMON COLLECTION
app.delete("/cinnamon-collection/:id", verifyToken, (req, res) => {

  const sql = `
    DELETE FROM cinnamon_collection
    WHERE id = ?
  `;

  db.query(
    sql,
    [req.params.id],
    (err, result) => {

      if (err) {
        console.log("Cinnamon Collection Delete Error:", err);
        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Cinnamon Collection",
        recordId: req.params.id,
        description: `Deleted cinnamon collection ID: ${req.params.id}`
      });

      res.json({
        success: true,
        message: "Cinnamon Collection Deleted"
      });

    }
  );

});

// ================= CINNAMON WAREHOUSE =================

// GET CINNAMON WAREHOUSE
app.get("/cinnamon-warehouse", verifyToken, (req, res) => {

  const { plantation } = req.query;

  const sql = `
    SELECT
      cw.id,
      cw.worker_id,
      cw.plantation,
      cw.transaction_date,
      cw.weight,
      cw.bundles,
      cw.sticks_per_bundle,
      cworker.name
    FROM cinnamon_warehouse cw
    JOIN cinnamon_workers cworker
      ON cworker.id = cw.worker_id
    WHERE cw.plantation = ?
    ORDER BY cw.transaction_date DESC, cworker.name
  `;

  db.query(sql, [plantation], (err, result) => {

    if (err) {
      console.log("Cinnamon Warehouse Load Error:", err);
      return res.status(500).json(err);
    }

    res.json(result);

  });

});


// ADD CINNAMON WAREHOUSE
app.post("/cinnamon-warehouse", verifyToken, (req, res) => {

  const {
    worker_id,
    plantation,
    transaction_date,
    weight,
    bundles,
    sticks_per_bundle
  } = req.body;

  if (
    !worker_id ||
    !plantation ||
    !transaction_date
  ) {
    return res.status(400).json({
      message: "Worker, plantation and date are required"
    });
  }

  const sql = `
    INSERT INTO cinnamon_warehouse
    (
      worker_id,
      plantation,
      transaction_date,
      weight,
      bundles,
      sticks_per_bundle
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `;

  db.query(
    sql,
    [
      worker_id,
      plantation,
      transaction_date,
      weight || 0,
      bundles || 0,
      sticks_per_bundle || 0
    ],
    (err, result) => {

      if (err) {

        console.log("Cinnamon Warehouse Add Error:", err);

        if (err.code === "ER_DUP_ENTRY") {
          return res.status(400).json({
            message:
              "This warehouse entry already exists for this worker and date."
          });
        }

        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Cinnamon Warehouse",
        recordId: result.insertId,
        description: `Added warehouse entry for Worker ID: ${worker_id}, Date: ${transaction_date}, Weight: ${weight || 0}, Bundles: ${bundles || 0}, Plantation: ${plantation}`
      });

      res.json({
        success: true,
        id: result.insertId,
        message: "Cinnamon Warehouse Saved"
      });

    }
  );

});


// UPDATE CINNAMON WAREHOUSE
app.put("/cinnamon-warehouse/:id", verifyToken, (req, res) => {

  const {
    transaction_date,
    weight,
    bundles,
    sticks_per_bundle
  } = req.body;

  const sql = `
    UPDATE cinnamon_warehouse
    SET
      transaction_date = ?,
      weight = ?,
      bundles = ?,
      sticks_per_bundle = ?
    WHERE id = ?
  `;

  db.query(
    sql,
    [
      transaction_date,
      weight || 0,
      bundles || 0,
      sticks_per_bundle || 0,
      req.params.id
    ],
    (err, result) => {

      if (err) {
        console.log("Cinnamon Warehouse Update Error:", err);
        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Cinnamon Warehouse",
        recordId: req.params.id,
        description: `Updated cinnamon warehouse entry ID: ${req.params.id}, Date: ${transaction_date}, Weight: ${weight || 0}, Bundles: ${bundles || 0}, Sticks per Bundle: ${sticks_per_bundle || 0}`
      });

      res.json({
        success: true,
        message: "Cinnamon Warehouse updated"
      });

    }
  );

});


// DELETE CINNAMON WAREHOUSE
app.delete("/cinnamon-warehouse/:id", verifyToken, (req, res) => {

  const sql = `
    DELETE FROM cinnamon_warehouse
    WHERE id = ?
  `;

  db.query(
    sql,
    [req.params.id],
    (err, result) => {

      if (err) {
        console.log("Cinnamon Warehouse Delete Error:", err);
        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Cinnamon Warehouse",
        recordId: req.params.id,
        description: `Deleted cinnamon warehouse entry ID: ${req.params.id}`
      });

      res.json({
        success: true,
        message: "Cinnamon Warehouse deleted"
      });

    }
  );

});

// කෝට උර
// ADD KOTA URA
app.post("/cinnamon-kota-ura", verifyToken, (req, res) => {

  const {
    date,
    quantity,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO cinnamon_kota_ura
    (
      date,
      quantity,
      plantation
    )
    VALUES (?, ?, ?)
    `,
    [
      date,
      quantity,
      plantation
    ],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Cinnamon Kota Ura",
        recordId: result.insertId,
        description: `Added Kota Ura entry. Date: ${date}, Quantity: ${quantity}, Plantation: ${plantation}`
      });

      res.json({
        success: true,
        message: "කෝට උර Saved"
      });

    }
  );
});

// GET KOTA URA
app.get("/cinnamon-kota-ura", verifyToken, (req, res) => {

  const plantation =
    req.query.plantation;

  db.query(
    `
    SELECT *
    FROM cinnamon_kota_ura
    WHERE plantation = ?
    ORDER BY date DESC
    `,
    [plantation],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      res.json(result);
    }
  );
});

// තැන්පත් කිරීම
// ADD DEPOSIT
app.post("/cinnamon-deposit", verifyToken, (req, res) => {

  const {
    date,
    quantity,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO cinnamon_deposit
    (
      date,
      quantity,
      plantation
    )
    VALUES (?, ?, ?)
    `,
    [
      date,
      quantity,
      plantation
    ],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Cinnamon Deposit",
        recordId: result.insertId,
        description: `Added cinnamon deposit. Date: ${date}, Quantity: ${quantity}, Plantation: ${plantation}`
      });

      res.json({
        success: true,
        message: "Deposit Saved"
      });

    }
  );
});

// GET DEPOSIT
app.get("/cinnamon-deposit", verifyToken, (req, res) => {

  const plantation =
    req.query.plantation;

  db.query(
    `
    SELECT *
    FROM cinnamon_deposit
    WHERE plantation = ?
    ORDER BY date DESC
    `,
    [plantation],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      res.json(result);
    }
  );
});

// ================= RUBBER DISPATCH =================

// ADD DISPATCH
app.post("/rubber-dispatch", verifyToken, (req, res) => {

  const {
    liters_sent,
    date,
    plantation
  } = req.body;

  const sql = `
    INSERT INTO rubber_dispatch
    (
      liters_sent,
      date,
      plantation
    )
    VALUES (?, ?, ?)
  `;

  db.query(
    sql,
    [
      liters_sent,
      date,
      plantation
    ],
    async (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Rubber Dispatch",
        description: `Added rubber dispatch of ${liters_sent} liters for ${plantation} on ${date}`,
      });

      res.json({
        success: true,
        message: "Dispatch Saved"
      });
    }
  );
});

// GET DISPATCH DATA
app.get("/rubber-dispatch", verifyToken, (req, res) => {

  const sql = `
    SELECT *
    FROM rubber_dispatch
    WHERE plantation = ?
    ORDER BY date DESC
  `;

  db.query(
    sql,
    [req.query.plantation],
    (err, result) => {

        if (err) {
            console.log(err);
            return res.status(500).json(err);
        }

        res.json(result);
    }
);
});

// DELETE DISPATCH
app.delete("/rubber-dispatch/:id", verifyToken, (req, res) => {

  const id = req.params.id;

  db.query(
    "DELETE FROM rubber_dispatch WHERE id = ?",
    [id],
    async (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: "DELETE",
      module: "Rubber Dispatch",
      description: `Deleted rubber dispatch record ID ${id}`,
    });

      res.json({
        success: true,
        message: "Deleted"
      });
    }
  );
});

// UPDATE DISPATCH
app.put("/rubber-dispatch/:id", verifyToken, (req, res) => {

  const id = req.params.id;

  const { liters_sent } = req.body;

  db.query(
    `
    UPDATE rubber_dispatch
    SET liters_sent = ?
    WHERE id = ?
    `,
    [liters_sent, id],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      res.json({
        success: true,
        message: "Updated"
      });
    }
  );
});

// ================= RUBBER COLLECTION =================

// ADD COLLECTION
app.post("/rubber-collection", verifyToken, (req, res) => {

  const {
    liters_collected,
    date,
    plantation
  } = req.body;

  const sql = `
    INSERT INTO rubber_collection
    (
      liters_collected,
      date,
      plantation
    )
    VALUES (?, ?, ?)
  `;

  db.query(
    sql,
    [
      liters_collected,
      date,
      plantation
    ],
    async (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Rubber Collection",
        description: `Added ${liters_collected} liters of rubber collection for ${plantation} on ${date}`,
      });

      res.json({
        success: true,
        message: "Collection Saved"
      });
    }
  );
});

app.get("/rubber-collection", verifyToken, (req, res) => {

  const sql = `
    SELECT *
    FROM rubber_collection
    WHERE plantation = ?
    ORDER BY date DESC
  `;

  db.query(
    sql,
    [req.query.plantation],
    (err, result) => {

        if (err) {
            console.log(err);
            return res.status(500).json(err);
        }

        res.json(result);
    }
);
});

// ADD OTTAPALU
app.post("/ottapalu", verifyToken, (req, res) => {

  const {
    quantity,
    collection_date,
    plantation
  } = req.body;

  const sql = `
    INSERT INTO ottapalu_collection
    (
      quantity,
      collection_date,
      plantation
    )
    VALUES (?, ?, ?)
  `;

  db.query(
    sql,
    [
      quantity,
      collection_date,
      plantation
    ],
    async (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Ottapalu Collection",
        description: `Added ${quantity} kg of Ottapalu for ${plantation} on ${collection_date}`,
      });

      res.json({
        success: true,
        message: "Ottapalu Saved"
      });
    }
  );
});

// GET OTTAPALU
app.get("/ottapalu", verifyToken, (req, res) => {

  const plantation =
    req.query.plantation;

  const sql = `
    SELECT *
    FROM ottapalu_collection
    WHERE plantation = ?
    ORDER BY collection_date DESC
  `;

  db.query(
    sql,
    [plantation],
    (err, result) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      res.json(result);
    }
  );
});

// ================ COCONUT ===================

// SAVE COCONUT
app.post("/coconut-collection", verifyToken, (req, res) => {

  const {
    collection_date,
    quantity,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO coconut_collection
    (
      collection_date,
      quantity,
      plantation
    )
    VALUES (?, ?, ?)
    `,
    [
      collection_date,
      quantity,
      plantation
    ],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Coconut Collection",
        description: `Added ${quantity} coconuts for ${plantation} on ${collection_date}`,
      });

      res.json({
        success:true
      });

    }
  );

});

// GET COCONUT

app.get("/coconut-collection", verifyToken, (req, res) => {

  db.query(
    `
    SELECT *
    FROM coconut_collection
    WHERE plantation=?
    ORDER BY collection_date DESC
    `,
    [req.query.plantation],
    (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});

// UPDATE COCONUT COLLECTION
app.put("/coconut-collection/:id", verifyToken, (req, res) => {

  const { collection_date, quantity } = req.body;

  if (!collection_date || quantity === undefined || Number(quantity) < 0) {
    return res.status(400).json({
      success: false,
      message: "Valid collection date and quantity are required"
    });
  }

  db.query(
    `UPDATE coconut_collection
     SET collection_date = ?, quantity = ?
     WHERE id = ?`,
    [collection_date, quantity, req.params.id],
    async (err, result) => {

      if (err) {
        console.log("Coconut Collection Update Error:", err);
        return res.status(500).json(err);
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Collection record not found"
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Coconut Collection",
        description: `Updated coconut collection record ID ${req.params.id}: quantity ${quantity}, date ${collection_date}`,
      });

      res.json({
        success: true,
        message: "Coconut collection updated successfully"
      });
    }
  );
});

// DELETE COCONUT
app.delete("/coconut-collection/:id", verifyToken, (req, res) => {

  db.query(
    `
    DELETE FROM coconut_collection
    WHERE id=?
    `,
    [req.params.id],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Coconut Collection",
        description: `Deleted coconut collection record ID ${req.params.id}`,
      });

      res.json({
        success:true
      });

    }
  );

});

// SALES
app.post("/coconut-sales", verifyToken, (req, res) => {

  const {
    sale_date,
    quantity_sold,
    price,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO coconut_sales
    (
      sale_date,
      quantity_sold,
      price,
      plantation
    )
    VALUES (?,?,?,?)
    `,
    [
      sale_date,
      quantity_sold,
      price,
      plantation
    ],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Coconut Sales",
        description: `Recorded coconut sale: ${quantity_sold} coconuts for ${plantation} at ${price}`,
      });

      res.json({ success:true });

    }
  );

});

app.get("/coconut-sales", verifyToken, (req, res) => {

  db.query(
    `
    SELECT *
    FROM coconut_sales
    WHERE plantation=?
    ORDER BY sale_date DESC
    `,
    [req.query.plantation],
    (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});

// UPDATE COCONUT SALE
app.put("/coconut-sales/:id", verifyToken, (req, res) => {
  const { sale_date, quantity_sold, price } = req.body;
  const { id } = req.params;

  db.query(
    "UPDATE coconut_sales SET sale_date=?, quantity_sold=?, price=? WHERE id=?",
    [sale_date, quantity_sold, price, id],
    async (err, result) => {
      if (err) return res.status(500).json({ error: err.message });

      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "Sale record not found" });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Coconut Sales",
        description: `Updated coconut sale record ID ${id}: quantity ${quantity_sold}, price ${price}, date ${sale_date}`,
      });

      res.json({ message: "Coconut sale updated successfully" });
    }
  );
});

// DELETE COCONUT SALE
app.delete("/coconut-sales/:id", verifyToken, (req, res) => {
  const { id } = req.params;

  db.query(
    "DELETE FROM coconut_sales WHERE id=?",
    [id],
    async (err, result) => {
      if (err) return res.status(500).json({ error: err.message });

      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "Sale record not found" });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Coconut Sales",
        description: `Deleted coconut sale record ID ${id}`,
      });

      res.json({ message: "Coconut sale deleted successfully" });
    }
  );
});

// FREE GIVING
app.post("/coconut-free-giving", verifyToken, (req, res) => {

  const {
    free_date,
    quantity,
    note,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO coconut_free_giving
    (
      free_date,
      quantity,
      note,
      plantation
    )
    VALUES (?,?,?,?)
    `,
    [
      free_date,
      quantity,
      note,
      plantation
    ],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Coconut Free Giving",
        description: `Recorded coconut free giving: ${quantity} coconuts for ${plantation}`
      });

      res.json({ success:true });

    }
  );

});

app.get("/coconut-free-giving", verifyToken, (req, res) => {

  db.query(
    `
    SELECT *
    FROM coconut_free_giving
    WHERE plantation=?
    ORDER BY free_date DESC
    `,
    [req.query.plantation],
    (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});

// UPDATE FREE GIVING
app.put("/coconut-free-giving/:id", verifyToken, (req, res) => {
  const { free_date, quantity, note } = req.body;
  const { id } = req.params;

  db.query(
    "UPDATE coconut_free_giving SET free_date=?, quantity=?, note=? WHERE id=?",
    [free_date, quantity, note, id],
    async (err, result) => {
      if (err) return res.status(500).json({ error: err.message });

      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "Free giving record not found" });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Coconut Free Giving",
        description: `Updated coconut free giving record ID: ${id}, quantity: ${quantity}`
      });

      res.json({ message: "Free giving record updated successfully" });
    }
  );
});

// DELETE FREE GIVING
app.delete("/coconut-free-giving/:id", verifyToken, (req, res) => {
  const { id } = req.params;

  db.query(
    "DELETE FROM coconut_free_giving WHERE id=?",
    [id],
    async (err, result) => {
      if (err) return res.status(500).json({ error: err.message });

      if (result.affectedRows === 0) {
        return res.status(404).json({ message: "Free giving record not found" });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Coconut Free Giving",
        description: `Deleted coconut free giving record ID: ${id}`
      });

      res.json({ message: "Free giving record deleted successfully" });
    }
  );
});

// ================ PADDY =======================

// SAVE PADDY
app.post("/paddy-collection", verifyToken, (req, res) => {

  const {
    collection_date,
    quantity,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO paddy_collection
    (
      collection_date,
      quantity,
      plantation
    )
    VALUES (?, ?, ?)
    `,
    [
      collection_date,
      quantity,
      plantation
    ],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Paddy Collection",
        description: `Recorded paddy collection: ${quantity} for ${plantation}`
      });

      res.json({
        success:true
      });

    }
  );

});

// GET PADDY

app.get("/paddy-collection", verifyToken, (req, res) => {

  db.query(
    `
    SELECT *
    FROM paddy_collection
    WHERE plantation=?
    ORDER BY collection_date DESC
    `,
    [req.query.plantation],
    (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});

// DELETE PADDY
app.delete("/paddy-collection/:id", verifyToken, (req, res) => {

  db.query(
    `
    DELETE FROM paddy_collection
    WHERE id=?
    `,
    [req.params.id],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Paddy Collection",
        description: `Deleted paddy collection record ID: ${req.params.id}`
      });

      res.json({
        success:true
      });

    }
  );

});

// SALES
app.post("/paddy-sales", verifyToken, (req, res) => {

  const {
    sale_date,
    quantity_sold,
    price,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO paddy_sales
    (
      sale_date,
      quantity_sold,
      price,
      plantation
    )
    VALUES (?,?,?,?)
    `,
    [
      sale_date,
      quantity_sold,
      price,
      plantation
    ],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Paddy Sales",
        description: `Recorded paddy sale: ${quantity_sold} sold for ${price} at ${plantation}`
      });

      res.json({ success:true });

    }
  );

});

app.get("/paddy-sales", verifyToken, (req, res) => {

  db.query(
    `
    SELECT *
    FROM paddy_sales
    WHERE plantation=?
    ORDER BY sale_date DESC
    `,
    [req.query.plantation],
    (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});

// FREE GIVING
app.post("/paddy-free-giving", verifyToken, (req, res) => {

  const {
    free_date,
    quantity,
    note,
    plantation
  } = req.body;

  db.query(
    `
    INSERT INTO paddy_free_giving
    (
      free_date,
      quantity,
      note,
      plantation
    )
    VALUES (?,?,?,?)
    `,
    [
      free_date,
      quantity,
      note,
      plantation
    ],
    async (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Paddy Free Giving",
        description: `Recorded paddy free giving: ${quantity} for ${plantation}`
      });

      res.json({ success:true });

    }
  );

});

app.get("/paddy-free-giving", verifyToken, (req, res) => {

  db.query(
    `
    SELECT *
    FROM paddy_free_giving
    WHERE plantation=?
    ORDER BY free_date DESC
    `,
    [req.query.plantation],
    (err,result)=>{

      if(err){
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});

// ================= CASUAL WORKERS =========
// GET CASUAL WORKERS
app.get("/casual-workers", verifyToken, (req, res) => {
  const plantation = req.query.plantation;
  const includeInactive = req.query.includeInactive === "true";

  const sql = includeInactive
    ? `SELECT * FROM casual_workers
       WHERE plantation = ?
       ORDER BY id DESC`
    : `SELECT * FROM casual_workers
       WHERE plantation = ? AND is_active = 1
       ORDER BY id DESC`;

  db.query(sql, [plantation], (err, result) => {
    if (err) {
      console.log("Fetch casual workers error:", err);
      return res.status(500).json(err);
    }

    res.json(result);
  });
});


// GET CASUAL WORKER ATTENDANCE DATES
app.get(
  "/casual-workers-attendance-dates",
  verifyToken,
  (req, res) => {

    const {
      worker_id,
      month
    } = req.query;

    const sql = `
      SELECT
      id,
      date,
      daily_rate

      FROM casual_worker_attendance cwa

      JOIN casual_workers cw
      ON cw.id=cwa.worker_id

      WHERE
      cwa.worker_id=?
      AND cwa.month=?
      AND cw.plantation=?
    `;

    db.query(
      sql,
      [worker_id, month],
      (err, result) => {

        if (err) {

          console.log(err);

          return res.status(500).json(err);
        }

        res.json(result);
      }
    );
  }
);

// GET CASUAL WORKERS
app.get("/casual-workers", verifyToken, (req,res)=>{

    const plantation = req.query.plantation;

    db.query(
        `
        SELECT *
        FROM casual_workers
        WHERE plantation = ?
        ORDER BY id DESC
        `,
        [plantation],
        (err,result)=>{

            if(err){
                return res.status(500).json(err);
            }

            res.json(result);

        }
    );

});

// ADD CASUAL WORKERS
app.post("/casual-workers", verifyToken, (req, res) => {

  const { name, plantation } = req.body;

  db.query(
    `
    INSERT INTO casual_workers
    (
      name,
      plantation
    )
    VALUES (?, ?)
    `,
    [name, plantation],
    async (err, result) => {

      if (err) {
        console.log("CASUAL WORKER INSERT ERROR:", err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Casual Workers",
        description: `Added casual worker: ${name} (Plantation: ${plantation})`,
      });

      res.json({
        success: true,
        message: "Worker Added"
      });
    }
  );

});


// DELETE CASUAL WORKER
app.delete("/casual-workers/:id", verifyToken, async (req, res) => {
  const workerId = Number(req.params.id);

  if (!Number.isInteger(workerId) || workerId <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid worker ID"
    });
  }

  let connection;

  try {
    connection = await db.promise().getConnection();
    await connection.beginTransaction();

    const [worker] = await connection.execute(
      "SELECT id FROM casual_workers WHERE id = ? FOR UPDATE",
      [workerId]
    );

    if (worker.length === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Casual worker not found"
      });
    }

    // Check attendance register
    const [[attendance]] = await connection.execute(
      `SELECT COUNT(*) AS total
       FROM attendance_register
       WHERE worker_id = ?
       AND worker_type = 'casual'`,
      [workerId]
    );

    // Check allowance history
    const [[allowance]] = await connection.execute(
      `SELECT COUNT(*) AS total
       FROM casual_allowance
       WHERE worker_id = ?`,
      [workerId]
    );

    // Check legacy attendance records
    const [[oldAttendance]] = await connection.execute(
      `SELECT COUNT(*) AS total
       FROM casual_worker_attendance
       WHERE worker_id = ?`,
      [workerId]
    );

    if (
      Number(attendance.total) > 0 ||
      Number(allowance.total) > 0 ||
      Number(oldAttendance.total) > 0
    ) {
      await connection.rollback();

      return res.status(409).json({
        success: false,
        message: "Cannot delete this worker because attendance or payroll records exist."
      });
    }

    await connection.execute(
      "DELETE FROM casual_workers WHERE id = ?",
      [workerId]
    );

    await connection.commit();

    await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: "DELETE",
      module: "Casual Workers",
      description: `Deleted casual worker with ID: ${workerId}`,
    });

    return res.json({
      success: true,
      message: "Casual worker deleted successfully"
    });

  } catch (err) {
    if (connection) await connection.rollback();

    console.error("DELETE CASUAL WORKER ERROR:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to delete casual worker"
    });

  } finally {
    if (connection) connection.release();
  }
});

    // DEACTIVATE / REACTIVATE CASUAL WORKER
app.patch("/casual-workers/:id/status", verifyToken, async (req, res) => {
  try {
    const workerId = Number(req.params.id);
    const status = req.body.is_active;

    if (
      !Number.isInteger(workerId) ||
      workerId <= 0 ||
      ![0, 1, "0", "1"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid worker ID or status"
      });
    }

    const [result] = await db.promise().execute(
      "UPDATE casual_workers SET is_active = ? WHERE id = ?",
      [Number(status), workerId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Worker not found or status unchanged"
      });
    }

    await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: Number(status) === 1 ? "ACTIVATE" : "DEACTIVATE",
      module: "Casual Workers",
      description: `Casual worker ID ${workerId} was ${
        Number(status) === 1 ? "reactivated" : "deactivated"
      }`,
    });

    res.json({
      success: true,
      message: Number(status) === 1
        ? "Worker reactivated successfully"
        : "Worker deactivated successfully"
    });

  } catch (err) {
    console.error("Casual worker status error:", err);
    res.status(500).json({
      success: false,
      message: "Unable to update worker status"
    });
  }
});

// CASUAL WORKERS SAVE ALLOWANCE
app.post("/casual-allowance", verifyToken, (req, res) => {

    const {
        worker_id,
        month,
        allowance
    } = req.body;

    const sql = `
        INSERT INTO casual_allowance
        (
            worker_id,
            month,
            allowance
        )
        VALUES (?,?,?)

        ON DUPLICATE KEY UPDATE

        allowance = VALUES(allowance)
    `;

    db.query(
        sql,
        [
            worker_id,
            month,
            allowance
        ],
        async (err) => {

            if (err) {
                console.log(err);
                return res.status(500).json(err);
            }

              await safeLogActivity({
                userId: req.user.id,
                username: req.user.username,
                action: "UPDATE",
                module: "Casual Allowance",
                description: `Saved casual allowance for worker ID ${worker_id}, month ${month}. Amount: ${allowance}`,
            });

            res.json({
                success: true
            });

        }
    );

});

// CASUAL WORKERS GET ALLOWANCE
app.get("/casual-allowance", verifyToken, (req, res) => {

    const {
        month,
        plantation
    } = req.query;

    const sql = `
        SELECT

            ca.worker_id,

            ca.month,

            ca.allowance,

            cw.name

        FROM casual_allowance ca

        JOIN casual_workers cw
        ON cw.id = ca.worker_id

        WHERE

            ca.month = ?

        AND cw.plantation = ?

        ORDER BY cw.name
    `;

    db.query(
        sql,
        [
            month,
            plantation
        ],
        (err, result) => {

            if (err) {
                console.log(err);
                return res.status(500).json(err);
            }

            res.json(result);

        }
    );

});

// ================= CASUAL WORKERS PAYROLL DATA =================

app.get("/casual-payroll-data", verifyToken, (req, res) => {

    const plantation = req.query.plantation;

    const sql = `
        SELECT
            cw.id AS worker_id,
            cw.name,

            DATE_FORMAT(
                ar.attendance_date,
                '%Y-%m'
            ) AS month,

            SUM(ar.attendance_value) AS worked_days,

            ps.daily_rate,

            COALESCE(
                MAX(ca.allowance),
                0
            ) AS allowance

        FROM casual_workers cw

        JOIN attendance_register ar
            ON ar.worker_id = cw.id

        JOIN payroll_settings ps
            ON ps.plantation = cw.plantation

        LEFT JOIN casual_allowance ca
            ON ca.worker_id = cw.id
            AND ca.month =
                DATE_FORMAT(
                    ar.attendance_date,
                    '%Y-%m'
                )

        WHERE
            cw.plantation = ?

            AND ar.worker_type = 'casual'

            AND ar.is_present = 1

        GROUP BY
            cw.id,
            cw.name,
            DATE_FORMAT(
                ar.attendance_date,
                '%Y-%m'
            ),
            ps.daily_rate

        ORDER BY
            cw.name
    `;

    db.query(
        sql,
        [plantation],
        (err, result) => {

            if (err) {

                console.log(
                    "CASUAL PAYROLL DATA ERROR:",
                    err
                );

                return res.status(500).json(err);
            }

            console.log(
                "CASUAL PAYROLL DATA:",
                result
            );

            res.json(result);
        }
    );

});

// ADD DAILY ATTENDANCE - CASUAL WORKERS
app.post(
  "/casual-workers-attendance",
  verifyToken,
  (req, res) => {

    const {
      worker_id,
      daily_rate,
      allowance,
      total_earning,
      date,
      month,
      status
    } = req.body;

    const sql = `
      INSERT INTO casual_worker_attendance
      (
        worker_id,
        daily_rate,
        allowance,
        total_earning,
        date,
        month,
        status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `;

    db.query(
      sql,
      [
        worker_id,
        daily_rate,
        allowance || 0,
        total_earning || 0,
        date,
        month,
        status || "present"
      ],
      async (err, result) => {

        if (err) {

          console.log(
            "INSERT ERROR:",
            err
          );

          return res.status(500).json(err);
        }

        await safeLogActivity({
          userId: req.user.id,
          username: req.user.username,
          action: "CREATE",
          module: "Casual Worker Attendance",
          description: `Saved attendance for casual worker ID ${worker_id} on ${date}. Status: ${status || "present"}, Daily rate: ${daily_rate}, Allowance: ${allowance || 0}, Total earning: ${total_earning || 0}`,
        });

        res.json({
          success: true,
          message: "Attendance Saved"
        });
      }
    );
  }
);

// DELETE ATTENDANCE - CASUAL WORKERS
app.delete(
  "/casual-workers-attendance/:id",
  verifyToken,
  (req, res) => {

    const { id } = req.params;

    db.query(
      `
      DELETE FROM casual_worker_attendance
      WHERE id = ?
      `,
      [id],
      async (err, result) => {

        if (err) {

          console.log(err);

          return res.status(500).json(err);
        }

        await safeLogActivity({
          userId: req.user.id,
          username: req.user.username,
          action: "DELETE",
          module: "Casual Worker Attendance",
          description: `Deleted casual worker attendance record ID: ${id}`,
        });

        res.json({
          success: true,
          message: "Deleted"
        });
      }
    );
  }
);

// UPDATE CASUAL WORKERS
app.put(
  "/casual-workers-attendance/:id",
  verifyToken,
  (req, res) => {

    const { id } = req.params;

    const {
      daily_rate,
      allowance,
      total_earning
    } = req.body;

    const sql = `
      UPDATE casual_worker_attendance
      SET
        daily_rate = ?,
        allowance = ?,
        total_earning = ?
      WHERE id = ?
    `;

    db.query(
      sql,
      [
        daily_rate,
        allowance,
        total_earning,
        id
      ],
      async (err, result) => {

        if (err) {

          console.log(err);

          return res.status(500).json(err);
        }

        await safeLogActivity({
          userId: req.user.id,
          username: req.user.username,
          action: "UPDATE",
          module: "Casual Worker Attendance",
          description: `Updated casual worker attendance record ID: ${id}. Daily rate: ${daily_rate}, Allowance: ${allowance}, Total earning: ${total_earning}`,
        });

        res.json({
          success: true,
          message: "Updated"
        });
      }
    );
  }
);

//SUMMARY
app.get("/dashboard/casual-summary/:month", verifyToken, (req, res) => {

    const month = req.params.month;
    const plantation = req.query.plantation;

    const sql = `
        SELECT
            COALESCE(
                SUM(
                    ar.attendance_value * ps.daily_rate
                ),
                0
            ) AS total

        FROM casual_workers cw

        JOIN attendance_register ar
            ON ar.worker_id = cw.id

        JOIN payroll_settings ps
            ON ps.plantation = cw.plantation

        WHERE cw.plantation = ?

        AND ar.worker_type = 'casual'

        AND ar.is_present = 1

        AND DATE_FORMAT(
            ar.attendance_date,
            '%Y-%m'
        ) = ?
    `;

    db.query(
        sql,
        [plantation, month],
        (err, result) => {

            if (err) {
                console.log(
                    "CASUAL SUMMARY ERROR:",
                    err
                );

                return res.status(500).json(err);
            }

            res.json({
                totalRequired:
                    Number(result[0].total || 0)
            });

        }
    );

});

// ======================= ATTENDANCE REGISTER ======================
// LOAD ALL WORKERS
app.get("/attendance-register/workers", verifyToken, async (req, res) => {

    try {

        const plantation = req.query.plantation;

        const [rows] = await db.promise().query(
            `
            SELECT
                id AS worker_id,
                name,
                epf_no,
                'plantation' AS worker_type
            FROM plantation_workers
            WHERE plantation = ?
            AND is_active = 1

            UNION ALL

            SELECT
                id AS worker_id,
                name,
                NULL AS epf_no,
                'rubber' AS worker_type
            FROM rubber_tappers
            WHERE plantation = ?

            UNION ALL

            SELECT
                id AS worker_id,
                name,
                NULL AS epf_no,
                'casual' AS worker_type
            FROM casual_workers
            WHERE plantation = ?
            AND is_active = 1

            UNION ALL

            SELECT
                id AS worker_id,
                name,
                NULL AS epf_no,
                'machine' AS worker_type
            FROM machine_labour_workers
            WHERE plantation = ?

            ORDER BY
                CASE
                    WHEN worker_type = 'plantation' THEN 1
                    WHEN worker_type = 'casual' THEN 2
                    WHEN worker_type = 'rubber' THEN 3
                    WHEN worker_type = 'machine' THEN 4
                    ELSE 5
                END,
                CASE
                    WHEN epf_no IS NULL THEN 1
                    ELSE 0
                END,
                CAST(epf_no AS UNSIGNED),
                name
            `,
            [
                plantation,
                plantation,
                plantation,
                plantation
            ]
        );

        res.json(rows);

    } catch (err) {

        console.log("ATTENDANCE WORKERS ERROR:", err);

        res.status(500).json(err);

    }

});


// LOAD MONTHLY ATTENDANCE
app.get("/attendance-register", verifyToken, async (req, res) => {


    try {

        const { plantation, month, year } = req.query;

        const [rows] = await db.promise().query(
            `
            SELECT
              worker_id,
              worker_type,
              attendance_date,
              is_present,
              attendance_value,
              work_category
            FROM attendance_register
            WHERE plantation = ?
            AND MONTH(attendance_date)=?
            AND YEAR(attendance_date)=?
            `,
            [
                plantation,
                month,
                year
            ]
        );

        res.json(rows);

    } catch (err) {

        console.log(err);

        res.status(500).json(err);

    }

});

// SAVE MONTHLY ATTENDANCE
app.post("/attendance-register", verifyToken, async (req, res) => {

  try {

    const attendance = req.body;

    if (!Array.isArray(attendance)) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance data."
      });
    }

    const oldValues = [];
    const newValues = [];

    for (const row of attendance) {

      // Capture the previous attendance value
      const [existing] = await db.promise().query(
        `
        SELECT is_present, attendance_value
        FROM attendance_register
        WHERE worker_id = ?
        AND worker_type = ?
        AND attendance_date = ?
        AND plantation = ?
        LIMIT 1
        `,
        [
          row.worker_id,
          row.worker_type,
          row.attendance_date,
          row.plantation
        ]
      );

      oldValues.push({
        worker_id: row.worker_id,
        worker_type: row.worker_type,
        attendance_date: row.attendance_date,
        previous: existing.length > 0
          ? {
              is_present: existing[0].is_present,
              attendance_value: existing[0].attendance_value
            }
          : null
      });

      // Save attendance using your existing query
      await db.promise().query(
        `
        INSERT INTO attendance_register
        (
          worker_id,
          worker_type,
          attendance_date,
          plantation,
          is_present,
          attendance_value,
          work_category
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)

        ON DUPLICATE KEY UPDATE
          is_present = VALUES(is_present),
          attendance_value = VALUES(attendance_value),
          work_category = VALUES(work_category)
        `,
        [
          row.worker_id,
          row.worker_type,
          row.attendance_date,
          row.plantation,
          row.is_present,
          row.attendance_value,
          row.work_category || "tea_plucking"
        ]
      );

      newValues.push({
        worker_id: row.worker_id,
        worker_type: row.worker_type,
        attendance_date: row.attendance_date,
        is_present: row.is_present,
        attendance_value: row.attendance_value
      });

    }

   // Record one activity for the entire bulk save
if (attendance.length > 0) {

  const plantation = attendance[0].plantation;

  await safeLogActivity({
    userId: req.user.id,
    username: req.user.username,
    action: "UPDATE",
    module: "Attendance Register",
    description: `${attendance.length} attendance records saved for ${plantation}`,
    oldValues,
    newValues
  });

}

    res.json({
      success: true,
      message: "Attendance Saved Successfully"
    });

  } catch (err) {

    console.log(err);

    res.status(500).json(err);

  }

});

// ATTENDANCE STATUS
app.get("/attendance-register/status", verifyToken, async (req, res) => {

    try {

        const {
            plantation,
            month,
            year
        } = req.query;

        const [rows] = await db.promise().query(
            `
            SELECT is_finalized
            FROM attendance_register_status
            WHERE plantation=?
            AND month=?
            AND year=?
            `,
            [
                plantation,
                month,
                year
            ]
        );

        if (rows.length === 0) {

            return res.json({
                is_finalized: 0
            });

        }

        res.json(rows[0]);

    } catch (err) {

        console.log(err);

        res.status(500).json(err);

    }

});

// POST FINALIZED ATTENDANCE
app.post("/attendance-register/finalize", verifyToken, async (req, res) => {

    try {

        const {
            plantation,
            month,
            year
        } = req.body;

        await db.promise().query(
            `
            INSERT INTO attendance_register_status
            (
                plantation,
                month,
                year,
                is_finalized,
                finalized_at
            )

            VALUES
            (
                ?,?,?,1,NOW()
            )

            ON DUPLICATE KEY UPDATE

                is_finalized=1,
                finalized_at=NOW()
            `,
            [
                plantation,
                month,
                year
            ]
        );

          await safeLogActivity({
            userId: req.user.id,
            username: req.user.username,
            action: "UPDATE",
            module: "Attendance Register",
            description: `Finalized attendance for ${plantation}, ${month}/${year}`,
        });

        res.json({
            success:true
        });

    } catch(err){

        console.log(err);

        res.status(500).json(err);

    }

});

// ================= INCOME ================
// GET INCOME
app.get("/income", verifyToken, (req, res) => {

  const plantation = req.query.plantation;

  db.query(
    `
    SELECT *
    FROM income
    WHERE plantation = ?
    ORDER BY date DESC
    `,
    [plantation],
    (err, result) => {

      if (err) {
        console.log("INCOME ERROR:", err);
        return res.status(500).json(err);
      }

      res.json(result);
    }
  );

});

// ADD INCOME
app.post("/income", verifyToken, (req, res) => {

  const {
    income_type,
    category,
    amount,
    note,
    date,
    plantation
  } = req.body;

  const sql = `
    INSERT INTO income
    (
        income_type,
        category,
        amount,
        note,
        date,
        plantation
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `;

  db.query(
    sql,
    [
      income_type,
      category,
      amount,
      note,
      date,
      plantation
    ],
    async (err,result)=>{

      if(err){

        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Income",
        description: `Added income: ${income_type}, Category: ${category}, Amount: ${amount}, Date: ${date}, Plantation: ${plantation}`,
      });

      res.json(result);
    }
  );
});

// DELETE INCOME
app.delete("/income/:id", verifyToken, (req, res) => {

  db.query(
    "DELETE FROM income WHERE id=?",
    [req.params.id],
    async (err,result)=>{

      if(err){

        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Income",
        description: `Deleted income transaction ID: ${req.params.id}`,
      });

      res.json({
        success:true
      });
    }
  );
});

// UPDATE INCOME
app.put("/income/:id", verifyToken, (req, res) => {

  const {
    category,
    amount,
    note,
    date,
    plantation
  } = req.body;

  db.query(
    `
    UPDATE income
    SET
      category=?,
      amount=?,
      note=?,
      date=?,
      plantation=?
    WHERE id=?
    `,
    [
      category,
      amount,
      note,
      date,
      plantation,
      req.params.id
    ],
    async (err) => {

      if (err) {
        console.log(err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Income",
        description: `Updated income transaction ID: ${req.params.id}. Category: ${category}, Amount: ${amount}, Date: ${date}, Plantation: ${plantation}`,
      });

      res.json({
        success: true
      });

    }
  );

});

// ================ EXPENDITURE ============
app.get("/expenditure", verifyToken, async (req, res) => {
  try {

    const plantation = req.query.plantation;

    const [result] = await db.promise().query(
      `SELECT *
       FROM expenditure
       WHERE plantation = ?
       ORDER BY date DESC, id DESC`,
      [plantation]
    );

    console.log("Rows found:", result.length);

    const updatedResults = await Promise.all(
      result.map(async (row) => {
        console.log("Processing ID:", row.id);
        console.log("Photos:", row.photos);

        return {
          ...row,

          photos: row.photos
            ? await Promise.all(

                JSON.parse(row.photos)

                  .filter(photo => photo) // removes null

                  .map(async (photo) => {

                    // New Cloudinary uploads
                    if (photo.startsWith("https://res.cloudinary.com/")) {
                      return {
                        key: photo,
                        url: photo
                      };
                    }

                    // Old local uploads
                    if (!photo.startsWith("expenditure/")) {
                      return {
                        key: photo,
                        url: null
                      };
                    }

                    // Existing AWS S3 uploads
                    return {
                      key: photo,
                      url: await getSignedS3Url(photo)
                    };

                  })

              )
            : []
        };
      })
    );

    res.json(updatedResults);

  } catch (err) {
    console.error("EXPENDITURE ERROR:", err);
    res.status(500).json({
      error: err.message
    });
  }
});

// ADD EXPENDITURE
app.post(
  "/expenditure",
  verifyToken,
  upload.array("photos", 10),
  async (req, res) => {

    const photos = [];
    console.log("Files:", req.files);

      if (req.files) {

        console.log("Files received:", req.files);

        for (const file of req.files) {

          console.log("Uploading file to Cloudinary:", file.originalname);

          const uploadedFile = await uploadToCloudinary(
            file,
            "nirmalani/expenditure"
          );

          console.log("Uploaded successfully to Cloudinary");

          photos.push(uploadedFile.url);

        }

      }

    const {
      bank_account,
      category,
      sub_category,
      amount,
      note,
      transaction_type,
      date,
      plantation
    } = req.body;

  const sql = `
    INSERT INTO expenditure
    (
      bank_account,
      category,
      sub_category,
      amount,
      note,
      date,
      transaction_type,
      photos,
      plantation
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?,?)
  `;

  db.query(
    sql,
    [

      bank_account || null,
      category || null,

      sub_category || null,

      Number(amount || 0),

      note || null,

      date || null,

      transaction_type || "Expense",

      JSON.stringify(photos),

      plantation
    ],
    async (err,result)=>{

      if(err){

        console.log(
          "EXPENDITURE ERROR:",
          err
        );

        return res
          .status(500)
          .json({
            error: err.message
          });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Expenditure",
        description: `Added expenditure: ${category}, Sub-category: ${sub_category || "N/A"}, Amount: ${amount}, Bank: ${bank_account || "N/A"}, Transaction type: ${transaction_type || "Expense"}, Date: ${date}, Plantation: ${plantation}`,
      });

      res.json({
        success:true,
        message:"Expense Added"
      });
    }
  );
});

// DELETE EXPENDITURE
app.delete("/expenditure/:id", verifyToken, (req, res) => {

  db.query(
    "DELETE FROM expenditure WHERE id=?",
    [req.params.id],
    async (err,result)=>{

      if(err){

        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Expenditure",
        description: `Deleted expenditure transaction ID: ${req.params.id}`,
      });

      res.json({
        success:true
      });
    }
  );
});

// UPDATE EXPENDITURE
app.put(
  "/expenditure/:id",
  verifyToken,
  upload.array("photos", 10),
  async (req, res) => {

    const {
      bank_account,
      category,
      sub_category,
      amount,
      note,
      transaction_type,
      date,
      plantation
    } = req.body;

    db.query(
      "SELECT photos FROM expenditure WHERE id=?",
      [req.params.id],
      async (err, result) => {

        if (err) {
          return res.status(500).json(err);
        }

        let existingPhotos = [];

        if (
          result.length > 0 &&
          result[0].photos
        ) {
          existingPhotos = JSON.parse(
            result[0].photos
          );
        }

        const newPhotos = [];

        if (req.files) {
          for (const file of req.files) {

            const uploadedFile = await uploadToCloudinary(
              file,
              "nirmalani/expenditure"
            );

            newPhotos.push(uploadedFile.url);
          }
        }

        const allPhotos = [
          ...existingPhotos,
          ...newPhotos
        ];

        const sql = `
          UPDATE expenditure
          SET
              bank_account=?,
              category=?,
              sub_category=?,
              amount=?,
              note=?,
              date=?,
              transaction_type=?,
              photos=?,
              plantation=?
          WHERE id=?
        `;

        db.query(
          sql,
          [
            bank_account,
            category,
            sub_category,
            amount,
            note,
            date,
            transaction_type,
            JSON.stringify(allPhotos),
            plantation,
            req.params.id
          ],
          async (err) => {

            if (err) {
              return res.status(500).json(err);
            }

            await safeLogActivity({
              userId: req.user.id,
              username: req.user.username,
              action: "UPDATE",
              module: "Expenditure",
              description: `Updated expenditure transaction ID: ${req.params.id}. Category: ${category}, Sub-category: ${sub_category || "N/A"}, Amount: ${amount}, Bank: ${bank_account || "N/A"}, Transaction type: ${transaction_type}, Date: ${date}, Plantation: ${plantation}`,
            });

            res.json({
              success: true
            });
          }
        );
      }
    );
  }
);

// ================ FINANCIAL DASHBOARD ==============

//Total Income

app.get("/dashboard/total-income/:month", verifyToken, (req, res) => {

    const month = req.params.month;
    const plantation = req.query.plantation;

    const sql = `
        SELECT SUM(amount) AS total
        FROM income
        WHERE DATE_FORMAT(date,'%Y-%m') = ?
        AND plantation = ?
    `;

    db.query(
        sql,
        [month, plantation],
        (err,result)=>{

            if(err){
                return res.status(500).json(err);
            }

            res.json({
                total: result[0].total || 0
            });

        }
    );

});

// Total Expenditure

app.get("/dashboard/total-expenditure/:month", verifyToken, (req, res) => {

    const month = req.params.month;
    const plantation = req.query.plantation;

    const sql = `
        SELECT
            COALESCE(SUM(amount),0) AS total
        FROM expenditure
        WHERE DATE_FORMAT(date,'%Y-%m') = ?
        AND plantation = ?
        AND LOWER(transaction_type) = 'expense'
    `;

    db.query(sql,[month, plantation],(err,result)=>{

        if(err){
            console.log(err);
            return res.status(500).json(err);
        }

        res.json({
            total: Number(result[0].total || 0)
        });

    });

});

// Monthly Profit & Loss
app.get("/dashboard/monthly-profit-loss", verifyToken, (req, res) => {

  const plantation=req.query.plantation;

  const sql = `

    SELECT

      months.month,

      COALESCE(i.income,0) AS income,

      COALESCE(e.expense,0) AS expense,

      COALESCE(i.income,0)
      -
      COALESCE(e.expense,0)
      AS profit

    FROM

    (

      SELECT DATE_FORMAT(date,'%Y-%m')
      AS month
      FROM income
      WHERE plantation=?

      UNION

      SELECT DATE_FORMAT(date,'%Y-%m')
      AS month
      FROM expenditure
      WHERE plantation=?

    ) months

    LEFT JOIN

    (
      SELECT
      DATE_FORMAT(date,'%Y-%m')
      AS month,

      SUM(amount)
      AS income

      FROM income
      WHERE plantation=?

      GROUP BY month

    ) i

    ON months.month = i.month

    LEFT JOIN

    (
      SELECT
        DATE_FORMAT(date,'%Y-%m') AS month,
        SUM(amount) AS expense
      FROM expenditure
      WHERE transaction_type = 'Expense'
      AND plantation = ?
      GROUP BY month

    ) e

    ON months.month = e.month

    ORDER BY months.month DESC
  `;

  db.query(
    sql,
    [plantation, plantation, plantation, plantation],
    (err, result) => {

      if (err) return res.status(500).json(err);

      res.json(result);
    });

});

// MONTHLY FINANCIAL REPORT
app.get(
  "/dashboard/monthly-financial-report/:month",
  verifyToken,
  async (req, res) => {

    const plantation=req.query.plantation;

    try {

      const { month } = req.params;

      const [incomeRows] =
        await db.promise().query(
          `
          SELECT
            category,
            SUM(amount) amount
          FROM income
          WHERE DATE_FORMAT(date,'%Y-%m')=?
          AND plantation=?
          GROUP BY category
          `,
          [month, plantation]
        );

      const [expenseRows] =
        await db.promise().query(
          `
          SELECT
            category,
            SUM(amount) amount
          FROM expenditure
          WHERE DATE_FORMAT(date,'%Y-%m') = ?
          AND transaction_type = 'Expense'
          AND plantation = ?
          GROUP BY category
          `,
          [month, plantation]
        );

      res.json({
        income: incomeRows,
        expenditure: expenseRows
      });

    } catch (err) {

      console.error(err);

      res.status(500).json(err);
    }
});

app.get(
  "/dashboard/monthly-cashflow",
  verifyToken,
  async (req,res) => {

    try {

      const plantation = req.query.plantation;

      const [rows] =
        await db.promise().query(
          `
          SELECT
            DATE_FORMAT(date,'%Y-%m') AS month,
            transaction_type,
            amount
          FROM expenditure
          WHERE plantation = ?
          ORDER BY date ASC
          `,
          [plantation]
        );

      const monthly = {};

      rows.forEach(row => {

        if (!monthly[row.month]) {

          monthly[row.month] = {
            received: 0,
            expense: 0
          };
        }

        if (
          row.transaction_type === "Received"
        ) {

          monthly[row.month].received +=
            Number(row.amount);

        } else {

          monthly[row.month].expense +=
            Number(row.amount);

        }

      });

      let previousClosing = 0;

      const result = [];

      Object.keys(monthly)
        .sort()
        .forEach(month => {

          const opening =
            previousClosing;

          const received =
            monthly[month].received;

          const expense =
            monthly[month].expense;

          const closing =
            opening +
            received -
            expense;

          result.push({
            month,
            opening,
            received,
            expense,
            closing
          });

          previousClosing =
            closing;
        });

      res.json(result);

    } catch(err) {

      console.log(err);

      res.status(500).json(err);
    }
});

app.get(
  "/dashboard/monthly-cashflow/:month",
  verifyToken,
  async (req,res) => {

    const plantation=req.query.plantation;

    try {

      const month = req.params.month;

      const monthStart =
        `${month}-01`;

      const [[openingRow]] =
        await db.promise().query(
          `
          SELECT
            COALESCE(
              SUM(amount),
              0
            ) AS opening
          FROM expenditure
          WHERE DATE_FORMAT(date,'%Y-%m')=?
          AND plantation=?
          AND transaction_type = 'Opening Balance'
          AND bank_account = 'Sampath'
          `,
          [month, plantation]
        );

      const [[sampathReceivedRow]] =
        await db.promise().query(
          `
          SELECT
            COALESCE(
              SUM(amount),
              0
            ) AS received
          FROM expenditure
          WHERE DATE_FORMAT(date,'%Y-%m') = ?
          AND plantation=?
          AND transaction_type = 'Received'
          AND bank_account = 'Sampath'
          `,
          [month, plantation]
        );

      const [[sampathExpenseRow]] =
        await db.promise().query(
          `
          SELECT
            COALESCE(
              SUM(amount),
              0
            ) AS expense
          FROM expenditure
          WHERE DATE_FORMAT(date,'%Y-%m') = ?
          AND plantation=?
          AND transaction_type = 'Expense'
          AND bank_account = 'Sampath'
          `,
          [month, plantation]
        );

      const [[receivedRow]] =
        await db.promise().query(
          `
          SELECT
          COALESCE(
            SUM(amount),
            0
          ) AS received
          FROM expenditure
          WHERE DATE_FORMAT(date,'%Y-%m')=?
          AND plantation=?
          AND transaction_type='Received'
          AND bank_account='Sampath'
          `,
          [month, plantation]
        );

     const [[expenseRow]] =
      await db.promise().query(
        `
        SELECT
          COALESCE(SUM(amount),0) AS expense
        FROM expenditure
        WHERE DATE_FORMAT(date,'%Y-%m')=?
        AND plantation=?
        AND transaction_type='Expense'
        AND bank_account='Sampath'
        `,
        [month, plantation]
      );

      const opening =
        Number(openingRow.opening);

      const received =
        Number(receivedRow.received);

      const expense =
        Number(expenseRow.expense);

      const closing =
        Number(openingRow.opening) +
        Number(sampathReceivedRow.received) -
        Number(sampathExpenseRow.expense);

      res.json({
        opening: Number(openingRow.opening),
        received,
        closing,
      });

    } catch(err){

      console.log(err);

      res.status(500).json(err);
    }
});

// ALL WORKER REPORT
app.get("/dashboard/all-worker-salary-report/:month", verifyToken, async (req, res) => {

  const plantation = req.query.plantation;
  const month = req.params.month;

  try {

    let report = [];

    // ================= PLANTATION =================


const plantationSql = `
  SELECT
    pw.name,
    pw.epf_no,
    DATE_FORMAT(ar.attendance_date, '%Y-%m') AS month,

    SUM(ar.attendance_value) AS days,

    ps.daily_rate AS rate,

    SUM(ar.attendance_value * ps.daily_rate) AS amount,

    COALESCE(MAX(pa.allowance), 0) AS allowance

  FROM plantation_workers pw

  JOIN attendance_register ar
    ON pw.id = ar.worker_id
    AND ar.worker_type = 'plantation'

  JOIN payroll_settings ps
    ON ps.plantation = pw.plantation

  LEFT JOIN plantation_allowance pa
    ON pa.worker_id = pw.id
    AND pa.month = DATE_FORMAT(ar.attendance_date, '%Y-%m')

  WHERE ar.is_present = 1
    AND DATE_FORMAT(ar.attendance_date, '%Y-%m') = ?
    AND LOWER(pw.plantation) = LOWER(?)

  GROUP BY
    pw.id,
    pw.name,
    pw.epf_no,
    DATE_FORMAT(ar.attendance_date, '%Y-%m'),
    ps.daily_rate
`;


    const PlantationWorkers = await new Promise((resolve, reject) => {

      db.query(
        plantationSql,
        [month, plantation],
        (err, result) => {
          if (err) reject(err);
          else resolve(result);
        }
      );

    });

    PlantationWorkers.forEach(row => {

      report.push({
        type: "Plantation",
        epf_no: row.epf_no,
        name: row.name,
        month: row.month,
        days: row.days,
        rate: row.rate,
        amount: row.amount,
        allowance: row.allowance
      });

    });

    // ================= CASUAL =================


    const casualSql = `
      SELECT
        cw.name,
        cwa.month,

        COUNT(*) AS days,

        MAX(cwa.daily_rate) AS rate,

        SUM(cwa.total_earning) AS amount,

        SUM(cwa.allowance) AS allowance

      FROM casual_worker_attendance cwa

      JOIN casual_workers cw
        ON cw.id = cwa.worker_id

      WHERE cwa.month = ?
      AND cw.plantation=?

      GROUP BY cw.id,cwa.month
    `;

    const casual = await new Promise((resolve, reject) => {

      db.query(
        casualSql,
        [month, plantation],
        (err, result) => {
          if (err) reject(err);
          else resolve(result);
        }
      );

    });

    casual.forEach(row => {

      report.push({
        type: "Casual",
        name: row.name,
        month: row.month,
        days: row.days,
        rate: row.rate,
        amount: row.amount,
        allowance: row.allowance
      });

    });

    // ================= RUBBER =================

    const rubberSql = `
      SELECT

        rt.name,

        DATE_FORMAT(rta.date,'%Y-%m') AS month,

        COUNT(*) AS days,

        MAX(rta.rate) AS rate,

        SUM(rta.total_earning) AS amount,

        SUM(rta.allowance) AS allowance

      FROM rubber_tappers_attendance rta

      JOIN rubber_tappers rt
        ON rt.id = rta.worker_id

      WHERE DATE_FORMAT(rta.date,'%Y-%m') = ?
      AND rt.plantation=?

      GROUP BY
        rt.id,
        DATE_FORMAT(rta.date,'%Y-%m')
    `;

    const rubber = await new Promise((resolve, reject) => {

      db.query(
        rubberSql,
        [month, plantation],
        (err, result) => {
          if (err) reject(err);
          else resolve(result);
        }
      );

    });

    rubber.forEach(row => {

      report.push({
        type: "Rubber",
        name: row.name,
        month: row.month,
        days: row.days,
        rate: row.rate,
        amount: row.amount,
        allowance: row.allowance
      });

    });

    report.sort((a, b) => {

    const typeOrder = {
      Plantation: 1,
      Casual: 2,
      Rubber: 3
    };

    if (typeOrder[a.type] !== typeOrder[b.type]) {
      return typeOrder[a.type] - typeOrder[b.type];
    }

    return String(a.epf_no || "").localeCompare(
      String(b.epf_no || ""),
      undefined,
      { numeric: true }
    );
  });

    res.json(report);

  } catch (err) {

    console.log("REPORT ERROR:", err);

    res.status(500).json({
      error: err.message
    });

  }

});

// ================= MACHINE LABOUR =================

// GET MACHINE LABOUR WORKERS
app.get("/machine-labours", verifyToken, (req, res) => {

  const { plantation } = req.query;

  db.query(
    `
      SELECT *
      FROM machine_labour_workers
      WHERE plantation = ?
      ORDER BY name
    `,
    [plantation],
    (err, result) => {

      if (err) {
        console.log("MACHINE LABOUR GET ERROR:", err);
        return res.status(500).json(err);
      }

      res.json(result);

    }
  );

});


// ADD MACHINE LABOUR WORKER
app.post("/machine-labours", verifyToken, (req, res) => {

  const {
    name,
    plantation
  } = req.body;

  if (!name || !plantation) {
    return res.status(400).json({
      message: "Name and plantation are required"
    });
  }

  db.query(
    `
      INSERT INTO machine_labour_workers
      (
        name,
        plantation
      )
      VALUES (?, ?)
    `,
    [
      name,
      plantation
    ],
    async (err, result) => {

      if (err) {
        console.log("MACHINE LABOUR ADD ERROR:", err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "CREATE",
        module: "Machine Labour",
        description: `Added machine labour worker: ${name} (${plantation})`,
      });

      res.json({
        success: true,
        message: "Machine Labour worker added",
        id: result.insertId
      });

    }
  );

});


// UPDATE MACHINE LABOUR WORKER
app.put("/machine-labours/:id", verifyToken, (req, res) => {

  const workerId = Number(req.params.id);
  const name = String(req.body.name || "").trim();

  if (!Number.isInteger(workerId) || workerId <= 0 || !name) {
    return res.status(400).json({
      success: false,
      message: "Valid worker ID and name are required."
    });
  }

  db.query(
    `UPDATE machine_labour_workers
     SET name = ?
     WHERE id = ?`,
    [name, workerId],
    async (err, result) => {

      if (err) {
        console.error("MACHINE LABOUR UPDATE ERROR:", err);
        return res.status(500).json(err);
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Machine Labour worker not found."
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Machine Labour",
        recordId: workerId,
        description: `Updated Machine Labour worker: ${name}`
      });

      res.json({
        success: true,
        message: "Machine Labour worker updated successfully."
      });
    }
  );
});


// DELETE MACHINE LABOUR WORKER
app.delete("/machine-labours/:id", verifyToken, (req, res) => {

  const workerId = Number(req.params.id);

  if (!Number.isInteger(workerId) || workerId <= 0) {
    return res.status(400).json({
      success: false,
      message: "Invalid Machine Labour worker ID."
    });
  }

  // Check whether this worker has payment records
  db.query(
    `
      SELECT COUNT(*) AS recordCount
      FROM machine_labour_attendance
      WHERE worker_id = ?
    `,
    [workerId],
    (err, result) => {

      if (err) {
        console.error("MACHINE LABOUR HISTORY CHECK ERROR:", err);
        return res.status(500).json({
          success: false,
          message: "Failed to check worker payment history."
        });
      }

      const recordCount = Number(result[0].recordCount);

      // Protect existing payment history
      if (recordCount > 0) {
        return res.status(409).json({
          success: false,
          message: `This worker has ${recordCount} payment record(s). Permanent deletion is not allowed because payment history must be preserved.`
        });
      }

      // Delete worker only if no payment records exist
      db.query(
        `
          DELETE FROM machine_labour_workers
          WHERE id = ?
        `,
        [workerId],
        async (err2, deleteResult) => {

          if (err2) {
            console.error("MACHINE LABOUR DELETE ERROR:", err2);

            return res.status(500).json({
              success: false,
              message: "Failed to delete Machine Labour worker."
            });
          }

          if (deleteResult.affectedRows === 0) {
            return res.status(404).json({
              success: false,
              message: "Machine Labour worker not found."
            });
          }

          await safeLogActivity({
            userId: req.user.id,
            username: req.user.username,
            action: "DELETE",
            module: "Machine Labour",
            recordId: workerId,
            description: `Deleted Machine Labour worker ID ${workerId}`
          });

          res.json({
            success: true,
            message: "Machine Labour worker deleted successfully."
          });

        }
      );

    }
  );

});


  // SAVE MACHINE LABOUR ATTENDANCE
  app.post("/machine-labour-attendance", verifyToken, (req, res) => {

  const {
      worker_id,
      plantation,
      attendance_date,
      litres_supplied
  } = req.body;

  const litresValue = Number(litres_supplied || 0);

  // 1 can = 1.25 litres
  const cansValue = litresValue / 1.25;

  // Rs. 1,000 per can
  const rateValue = 1000;

  // Total payment
  const total = cansValue * rateValue;

  const sql = `
    INSERT INTO machine_labour_attendance
    (
      worker_id,
      plantation,
      attendance_date,
      litres_supplied,
      oil_cans,
      tanks,
      rate,
      total
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)

    ON DUPLICATE KEY UPDATE
      litres_supplied = VALUES(litres_supplied),
      oil_cans = VALUES(oil_cans),
      tanks = VALUES(tanks),
      rate = VALUES(rate),
      total = VALUES(total)
`;

  db.query(
    sql,
    [
      worker_id,
      plantation,
      attendance_date,
      litresValue,
      cansValue,
      cansValue,
      rateValue,
      total
    ],
    async (err, result) => {

      if (err) {

        console.log(
          "MACHINE LABOUR ATTENDANCE SAVE ERROR:",
          err
        );

        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Machine Labour Attendance",
        description: `Saved attendance for worker ID ${worker_id} at ${plantation} on ${attendance_date}. Oil cans: ${oilCansValue}, tanks: ${tanksValue}, total: Rs. ${total}`,
      });

      res.json({
        success: true,
        litres_supplied: litresValue,
        oil_cans: cansValue,
        tanks: cansValue,
        rate: rateValue,
        total
      });

    }
  );

});


// GET MACHINE LABOUR ATTENDANCE FOR MONTH
app.get("/machine-labour-attendance", verifyToken, (req, res) => {

  const {
    worker_id,
    month,
    year,
    plantation
} = req.query;

const selectedMonth = `${year}-${String(month).padStart(2, "0")}`;

  let sql = `
    SELECT
      mla.id,
      mla.worker_id,
      mlw.name,
      mla.plantation,
      mla.attendance_date,
      mla.litres_supplied,
      mla.oil_cans,
      mla.tanks,
      mla.rate,
      mla.total

    FROM machine_labour_attendance mla

    JOIN machine_labour_workers mlw
      ON mlw.id = mla.worker_id

    WHERE mla.plantation = ?
      AND DATE_FORMAT(mla.attendance_date, '%Y-%m') = ?
  `;

  const params = [
    plantation,
    selectedMonth
];

  // If a worker is selected,
  // return only that worker's records.
  if (worker_id) {
    sql += ` AND mla.worker_id = ?`;
    params.push(worker_id);
  }

  sql += `
    ORDER BY mla.attendance_date, mlw.name
  `;

  db.query(
    sql,
    params,
    (err, result) => {

      if (err) {
        console.log(
          "MACHINE LABOUR ATTENDANCE GET ERROR:",
          err
        );

        return res.status(500).json(err);
      }

      res.json(result);
    }
  );
});


// UPDATE MACHINE LABOUR ATTENDANCE
app.put("/machine-labour-attendance/:id", verifyToken, (req, res) => {

  const recordId = Number(req.params.id);
  const litresValue = Number(req.body.litres_supplied);

  if (
    !Number.isInteger(recordId) ||
    recordId <= 0 ||
    !Number.isFinite(litresValue) ||
    litresValue <= 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Valid record ID and litres supplied are required."
    });
  }

  // 1 can = 1.25 litres
  const cansValue = litresValue / 1.25;

  // Rs. 1,000 per can
  const rateValue = 1000;
  const total = cansValue * rateValue;

  db.query(
    `
      UPDATE machine_labour_attendance
      SET
        litres_supplied = ?,
        oil_cans = ?,
        tanks = ?,
        rate = ?,
        total = ?
      WHERE id = ?
    `,
    [
      litresValue,
      cansValue,
      cansValue,
      rateValue,
      total,
      recordId
    ],
    async (err, result) => {

      if (err) {
        console.error("MACHINE LABOUR ATTENDANCE UPDATE ERROR:", err);
        return res.status(500).json(err);
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({
          success: false,
          message: "Machine Labour attendance record not found."
        });
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "UPDATE",
        module: "Machine Labour Attendance",
        description: `Updated Machine Labour attendance record ID ${recordId}. Litres: ${litresValue}, cans: ${cansValue}, total: Rs. ${total}`
      });

      res.json({
        success: true,
        litres_supplied: litresValue,
        oil_cans: cansValue,
        tanks: cansValue,
        rate: rateValue,
        total
      });

    }
  );

});


// DELETE MACHINE LABOUR ATTENDANCE
app.delete("/machine-labour-attendance/:id", verifyToken, (req, res) => {

  const id = req.params.id;

  db.query(
    `
      DELETE FROM machine_labour_attendance
      WHERE id = ?
    `,
    [id],
    async (err) => {

      if (err) {
        console.log("MACHINE LABOUR ATTENDANCE DELETE ERROR:", err);
        return res.status(500).json(err);
      }

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "DELETE",
        module: "Machine Labour Attendance",
        description: `Deleted machine labour attendance record ID ${id}`,
      });

      res.json({
        success: true,
        message: "Machine Labour attendance deleted"
      });

    }
  );

});


// MACHINE LABOUR MONTHLY SUMMARY
app.get("/machine-labour-summary/:month", verifyToken, (req, res) => {

  const {
    plantation
  } = req.query;

  const month = req.params.month;

  const sql = `
    SELECT
      COALESCE(
        SUM(mla.total),
        0
      ) AS total
    FROM machine_labour_attendance mla
    WHERE mla.plantation = ?
      AND DATE_FORMAT(
        mla.attendance_date,
        '%Y-%m'
      ) = ?
  `;

  db.query(
    sql,
    [
      plantation,
      month
    ],
    (err, result) => {

      if (err) {
        console.log("MACHINE LABOUR SUMMARY ERROR:", err);
        return res.status(500).json(err);
      }

      res.json({
        totalRequired:
          Number(result[0]?.total || 0)
      });

    }
  );

});


// =====================================================
// MANAGEMENT SUMMARY PDF - WEEKLY & MONTHLY
// =====================================================

app.post(
  "/management-summary-pdf",
  verifyToken,
  async (req, res) => {
    let browser;

    try {
      const {
        plantation,
        notes,
        startDate,
        endDate,
        reportPeriod
      } = req.body;

      const normalizedPlantation = String(plantation || "")
        .trim()
        .toLowerCase();

      if (
        !plantation ||
        !startDate ||
        !endDate ||
        !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
        startDate > endDate
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid plantation or reporting dates."
        });
      }

      const escapeHTML = (value) =>
        String(value ?? "").replace(
          /[&<>"']/g,
          char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
          })[char]
        );

      const money = (value) =>
        `Rs. ${Number(value || 0).toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        })}`;

      const formatDate = (value) =>
        new Date(value).toLocaleDateString("en-GB");

           const [regularAttendance] = await db.promise().query(
        `
        SELECT
          CASE
            WHEN worker_type IN ('plantation', 'casual')
                AND work_category = 'tea_plucking'
            THEN 'plantation'

            WHEN worker_type IN ('plantation', 'casual')
                AND work_category = 'casual_work'
            THEN 'casual'

            ELSE worker_type
        END AS worker_type,

          COUNT(DISTINCT worker_id) AS workers,

          COALESCE(SUM(attendance_value), 0) AS total_attendance

        FROM attendance_register

        WHERE plantation = ?
          AND attendance_date BETWEEN ? AND ?
          AND is_present = 1
          AND worker_type <> 'rubber'

        GROUP BY
          CASE
            WHEN worker_type IN ('plantation', 'casual')
                AND work_category = 'tea_plucking'
            THEN 'plantation'

            WHEN worker_type IN ('plantation', 'casual')
                AND work_category = 'casual_work'
            THEN 'casual'

            ELSE worker_type
        END
        `,
        [plantation, startDate, endDate]
      );

      const [rubberAttendance] = await db.promise().query(
        `
        SELECT
          COUNT(DISTINCT worker_id) AS workers,
          COALESCE(SUM(attendance_value), 0) AS total_attendance
        FROM rubber_attendance_register
        WHERE plantation = ?
          AND attendance_date BETWEEN ? AND ?
          AND attendance_value > 0
          AND status = 'finalized'
        `,
        [plantation, startDate, endDate]
      );

      // Combine regular and rubber attendance
      const attendance = [
        ...regularAttendance,
        {
          worker_type: "rubber",
          workers: Number(rubberAttendance[0]?.workers || 0),
          total_attendance: Number(
            rubberAttendance[0]?.total_attendance || 0
          )
        }
      ];

            const [regularDailyAttendance] = await db.promise().query(
        `
        SELECT
          DATE_FORMAT(attendance_date, '%Y-%m-%d') AS attendance_date,
          worker_id,

          CASE
            WHEN worker_type IN ('plantation', 'casual')
                AND work_category = 'tea_plucking'
            THEN 'plantation'

            WHEN worker_type IN ('plantation', 'casual')
                AND work_category = 'casual_work'
            THEN 'casual'

            ELSE worker_type
        END AS worker_type

        FROM attendance_register

        WHERE plantation = ?
          AND attendance_date BETWEEN ? AND ?
          AND is_present = 1
          AND worker_type <> 'rubber'

        ORDER BY attendance_date
        `,
        [plantation, startDate, endDate]
      );

      const [rubberDailyAttendance] = await db.promise().query(
        `
        SELECT
          DATE_FORMAT(attendance_date, '%Y-%m-%d') AS attendance_date,
          worker_id,
          'rubber' AS worker_type
        FROM rubber_attendance_register
        WHERE plantation = ?
          AND attendance_date BETWEEN ? AND ?
          AND attendance_value > 0
          AND status = 'finalized'
        ORDER BY attendance_date
        `,
        [plantation, startDate, endDate]
      );

      const dailyAttendance = [
        ...regularDailyAttendance,
        ...rubberDailyAttendance
      ];

      // 2. MACHINE LABOUR
      const [machine] = await db.promise().query(
        `
        SELECT
          COUNT(DISTINCT worker_id) AS workers,
          COALESCE(SUM(oil_cans), 0) AS oil_cans,
          COALESCE(SUM(tanks), 0) AS tanks,
          COALESCE(SUM(total), 0) AS total_amount
        FROM machine_labour_attendance
        WHERE plantation = ?
          AND attendance_date BETWEEN ? AND ?
        `,
        [plantation, startDate, endDate]
      );


      // 2B. COLLECTION & DISPATCH SUMMARY

      // Tea Collection
      const [teaCollection] = await db.promise().query(
        `
        SELECT
          COALESCE(SUM(kg), 0) AS total_kg
        FROM tea_collection
        WHERE plantation = ?
          AND date BETWEEN ? AND ?
        `,
        [plantation, startDate, endDate]
      );

      // Cinnamon Collection
      const [cinnamonCollection] = await db.promise().query(
        `
        SELECT
          COALESCE(SUM(cc.sticks), 0) AS total_sticks
        FROM cinnamon_collection cc
        JOIN cinnamon_workers cw
          ON cw.id = cc.worker_id
        WHERE cw.plantation = ?
          AND cc.date BETWEEN ? AND ?
        `,
        [plantation, startDate, endDate]
      );

      // Rubber Dispatch
      const [rubberDispatch] = await db.promise().query(
        `
        SELECT
          COALESCE(SUM(liters_sent), 0) AS total_litres
        FROM rubber_dispatch
        WHERE plantation = ?
          AND date BETWEEN ? AND ?
        `,
        [plantation, startDate, endDate]
      );
      // Rubber Latex Collection
      const [rubberCollection] = await db.promise().query(
        `
        SELECT
          COALESCE(SUM(liters_collected), 0) AS total_litres
        FROM rubber_collection
        WHERE plantation = ?
          AND date BETWEEN ? AND ?
        `,
        [plantation, startDate, endDate]
      );

      // Rubber Tapper Production
      const [rubberTapperProduction] = await db.promise().query(
        `
        SELECT
          COALESCE(SUM(kg), 0) AS total_kg,
          COALESCE(SUM(liter), 0) AS total_litres
        FROM rubber_attendance_register
        WHERE plantation = ?
          AND attendance_date BETWEEN ? AND ?
          AND attendance_value > 0
          AND status = 'finalized'
        `,
        [plantation, startDate, endDate]
      );

      // Coconut Collection
      const [coconutCollection] = await db.promise().query(
        `
        SELECT
          COALESCE(SUM(quantity), 0) AS total_quantity
        FROM coconut_collection
        WHERE plantation = ?
          AND collection_date BETWEEN ? AND ?
        `,
        [plantation, startDate, endDate]
      );

      // Paddy Collection
      const [paddyCollection] = await db.promise().query(
        `
        SELECT
          COALESCE(SUM(quantity), 0) AS total_quantity
        FROM paddy_collection
        WHERE plantation = ?
          AND collection_date BETWEEN ? AND ?
        `,
        [plantation, startDate, endDate]
      );

      // 3. INCOME
      const [income] = await db.promise().query(
        `
        SELECT category, amount, note, date
        FROM income
        WHERE plantation = ?
          AND date BETWEEN ? AND ?
        ORDER BY date, id
        `,
        [plantation, startDate, endDate]
      );

      // 4. EXPENSES
      const [expenses] = await db.promise().query(
        `
        SELECT
          bank_account,
          category,
          amount,
          note,
          date
        FROM expenditure
        WHERE plantation = ?
          AND date BETWEEN ? AND ?
          AND transaction_type = 'Expense'
        ORDER BY date, id
        `,
        [plantation, startDate, endDate]
      );

      // 5. BANK BALANCES AS AT REPORT END DATE
      const [bankRows] = await db.promise().query(
        `
        SELECT
          bank_account,
          COALESCE(SUM(
            CASE
              WHEN transaction_type = 'Opening Balance'
                THEN amount
              WHEN transaction_type IN ('Received', 'Money Received')
                THEN amount
              WHEN transaction_type = 'Expense'
                THEN -amount
              ELSE 0
            END
          ), 0) AS balance
        FROM expenditure
        WHERE plantation = ?
          AND date <= ?
        GROUP BY bank_account
        `,
        [plantation, endDate]
      );

      const bankBalance = (name) => {
        const row = bankRows.find(
          item => item.bank_account === name
        );
        return Number(row?.balance || 0);
      };

      const totalIncome = income.reduce(
        (sum, row) => sum + Number(row.amount || 0),
        0
      );

      const totalExpenses = expenses.reduce(
        (sum, row) => sum + Number(row.amount || 0),
        0
      );

      const totalAttendance = attendance.reduce(
        (sum, row) => sum + Number(row.total_attendance || 0),
        0
      );

      
      const workerTypes = [
        {
          key: "plantation",
          label: "තේ දළු කඩන සේවකයන් "
        },
        {
          key: "rubber",
          label: "රබර් කිරි කපන්නන්"
        },
        {
          key: "casual",
          label: "සිල්ලර සේවකයන් "
        }
      ];

      // Main attendance summary - always show all three categories
      const attendanceRows = workerTypes.map(type => {
        const row = attendance.find(
          item =>
            String(item.worker_type).trim().toLowerCase() === type.key
        );

        return `
          <tr>
            <td>${escapeHTML(type.label)}</td>
            <td>${Number(row?.workers || 0)}</td>
            <td>${Number(row?.total_attendance || 0).toFixed(1)}</td>
          </tr>
        `;
      }).join("");

      // Weekly attendance - count each category separately for every day
      const dailyAttendanceHTML = (() => {
        if (reportPeriod !== "weekly") {
          return "";
        }

        const weekdayNames = [
          "ඉරිදා",
          "සඳුදා",
          "අඟහරුවාදා",
          "බදාදා",
          "බ්‍රහස්පතින්දා",
          "සිකුරාදා",
          "සෙනසුරාදා"
        ];

        const currentDate = new Date(`${startDate}T00:00:00`);
        const lastDate = new Date(`${endDate}T00:00:00`);

        const dates = [];

        while (currentDate <= lastDate) {
          const dateKey = [
            currentDate.getFullYear(),
            String(currentDate.getMonth() + 1).padStart(2, "0"),
            String(currentDate.getDate()).padStart(2, "0")
          ].join("-");

          dates.push({
            key: dateKey,
            label: `${weekdayNames[currentDate.getDay()]}<br>${currentDate.getDate()}/${currentDate.getMonth() + 1}`
          });

          currentDate.setDate(currentDate.getDate() + 1);
        }

        const rows = workerTypes.map(type => {
          const counts = dates.map(date => {
            const uniqueWorkers = new Set(
              dailyAttendance
                .filter(row =>
                  String(row.attendance_date).slice(0, 10) === date.key &&
                  String(row.worker_type).trim().toLowerCase() === type.key
                )
                .map(row => row.worker_id)
            );

            return `<td>${uniqueWorkers.size}</td>`;
          }).join("");

          return `
            <tr>
              <td>${escapeHTML(type.label)}</td>
              ${counts}
            </tr>
          `;
        }).join("");

        return `
          <div class="section">
            <h2>දිනපතා සේවක පැමිණීම</h2>

            <table>
              <thead>
                <tr>
                  <th>සේවක වර්ගය</th>
                  ${dates.map(date => `<th>${date.label}</th>`).join("")}
                </tr>
              </thead>

              <tbody>
                ${rows}
              </tbody>
            </table>
          </div>
        `;
      })();

      const transactionRows = (rows) =>
        rows.map(row => `
          <tr>
            <td>${escapeHTML(formatDate(row.date))}</td>
            <td>${escapeHTML(row.note || row.category || "-")}</td>
            <td>${money(row.amount)}</td>
          </tr>
        `).join("");

      const fontPath = path.join(
        __dirname,
        "fonts",
        "AbhayaLibre-Bold.ttf"
      );

      if (!fs.existsSync(fontPath)) {
        throw new Error("Sinhala font file not found.");
      }

      const fontBase64 = fs.readFileSync(fontPath).toString("base64");

      const periodLabel =
        reportPeriod === "weekly" ? "සතිපතා" : "මාසික";

        const plantationLabel =
          normalizedPlantation === "ingurupaththala"
            ? "Common"
            : plantation;

      const html = `
        <!DOCTYPE html>
        <html lang="si">
        <head>
          <meta charset="UTF-8">

          <style>
            @font-face {
              font-family: AbhayaLibre;
              src: url(data:font/ttf;base64,${fontBase64})
                  format('truetype');
            }

            * {
                box-sizing: border-box;
              }

              body {
                font-family: AbhayaLibre, sans-serif;
                color: #000;
                font-size: 14px;
                line-height: 1.7;
                margin: 0;
              }

              h1 {
                text-align: center;
                font-size: 24px;
                margin-bottom: 8px;
              }

              h2 {
                font-size: 19px;
                margin: 14px 0 8px;
              }

              .subtitle {
                text-align: center;
                font-size: 26px;
                font-weight: bold;
                margin-bottom: 14px;
              }

              .period {
                text-align: center;
                font-size: 15px;
                margin-bottom: 12px;
              }

              .section {
                border: 1px solid #000;
                padding: 10px;
                margin-bottom: 12px;
              }

              table {
                width: 100%;
                border-collapse: collapse;
              }

              th, td {
                border: 1px solid #000;
                padding: 9px 8px;
                text-align: left;
                font-size: 14px;
                line-height: 1.7;
                vertical-align: middle;
              }

              th {
                font-weight: bold;
              }

              .notes {
                min-height: 65px;
                white-space: pre-wrap;
                font-size: 14px;
                line-height: 1.7;
              }

              .total {
                font-size: 17px;
                font-weight: bold;
                text-align: right;
                margin-top: 9px;
              }

              .financial-grid {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 8px;
              }

              .signature {
                margin-top: 35px;
                display: flex;
                justify-content: space-between;
                font-size: 14px;
              }

              .signature div {
                width: 40%;
                border-top: 1px solid #000;
                padding-top: 7px;
                text-align: center;
              }
          </style>
        </head>

        <body>
          <h1>${periodLabel} කළමනාකරණ වාර්තාව</h1>

          <div class="subtitle">
            ${escapeHTML(plantationLabel)}
          </div>

          <div class="period">
            වාර්තා කාලය:
            ${escapeHTML(formatDate(startDate))}
            සිට
            ${escapeHTML(formatDate(endDate))}
          </div>

          <div class="section">
            <h2>කළමනාකරණ සටහන්</h2>
            <div class="notes">${escapeHTML(notes || "")}</div>
          </div>

          <div class="section">
            <h2>සේවක පැමිණීම</h2>
            <table>
              <tr>
                <th>සේවක වර්ගය</th>
                <th>සේවකයින් ගණන</th>
                <th>පැමිණීම් එකතුව</th>
              </tr>
              ${attendanceRows || `
                <tr><td colspan="3">දත්ත නොමැත</td></tr>
              `}
              <tr>
                <th colspan="2">මුළු පැමිණීම්</th>
                <th>${totalAttendance.toFixed(1)}</th>
              </tr>
            </table>
            ${dailyAttendanceHTML}
            <h2>යන්ත්‍ර සේවකයින්</h2>
            <table>
              <tr>
                <th>සේවකයින්</th>
                <th>Oil Cans</th>
                <th>Tanks</th>
                <th>එකතුව</th>
              </tr>
              <tr>
                <td>${Number(machine[0]?.workers || 0)}</td>
                <td>${Number(machine[0]?.oil_cans || 0)}</td>
                <td>${Number(machine[0]?.tanks || 0)}</td>
                <td>${money(machine[0]?.total_amount)}</td>
              </tr>
            </table>
          </div>



<!-- COLLECTION & DISPATCH SUMMARY -->
<div class="section">
  <h2>එකතු කිරීමේ හා පිටත් කිරීමේ සාරාංශය</h2>

  <table>
    <tr>
      <th>වර්ගය</th>
      <th>මුළු ප්‍රමාණය</th>
    </tr>

    <tr>
      <td>තේ දළු එකතු කිරීම</td>
      <td>${Number(teaCollection[0]?.total_kg || 0).toLocaleString("en-US")} කි.ග්‍රෑ.</td>
    </tr>

    <tr>
      <td>කුරුඳු කූරු එකතු කිරීම</td>
      <td>${Number(cinnamonCollection[0]?.total_sticks || 0).toLocaleString("en-US")} කූරු</td>
    </tr>

    <tr>
      <td>රබර් කිරි එකතු කිරීම</td>
      <td>${Number(rubberCollection[0]?.total_litres || 0).toLocaleString("en-US")} ලීටර්</td>
    </tr>

    <tr>
      <td>රබර් කිරි කපන්නන්ගේ නිෂ්පාදනය (KG)</td>
      <td>${Number(rubberTapperProduction[0]?.total_kg || 0).toLocaleString("en-US")} KG</td>
    </tr>

    <tr>
      <td>රබර් කිරි කපන්නන්ගේ නිෂ්පාදනය (Litres)</td>
      <td>${Number(rubberTapperProduction[0]?.total_litres || 0).toLocaleString("en-US")} ලීටර්</td>
    </tr>

    <tr>
      <td>රබර් කිරි පිටත් කිරීම</td>
      <td>${Number(rubberDispatch[0]?.total_litres || 0).toLocaleString("en-US")} ලීටර්</td>
    </tr>

    ${
      normalizedPlantation !== "nirmalani"
        ? `
          <tr>
            <td>පොල් එකතු කිරීම</td>
            <td>${Number(coconutCollection[0]?.total_quantity || 0).toLocaleString("en-US")}</td>
          </tr>

          <tr>
            <td>වී එකතු කිරීම</td>
            <td>${Number(paddyCollection[0]?.total_quantity || 0).toLocaleString("en-US")}</td>
          </tr>
        `
        : ""
    }
  </table>
</div>


          <div class="financial-grid">
            <div class="section">
              <h2>ආදායම්</h2>
              <table>
                <tr>
                  <th>දිනය</th>
                  <th>විස්තරය</th>
                  <th>මුදල</th>
                </tr>
                ${transactionRows(income)}
              </table>
              <div class="total">එකතුව: ${money(totalIncome)}</div>
            </div>

            <div class="section">
              <h2>වියදම්</h2>
              <table>
                <tr>
                  <th>දිනය</th>
                  <th>විස්තරය</th>
                  <th>මුදල</th>
                </tr>
                ${transactionRows(expenses)}
              </table>
              <div class="total">එකතුව: ${money(totalExpenses)}</div>
            </div>
          </div>

          <div class="section">
            <h2>බැංකු ශේෂය</h2>
            <table>
              <tr>
                <th>බැංකුව</th>
                <th>ශේෂය</th>
              </tr>
              <tr>
                <td>Sampath Bank</td>
                <td>${money(bankBalance("Sampath"))}</td>
              </tr>
              <tr>
                <td>Nations Trust Bank</td>
                <td>${money(bankBalance("Nations Trust"))}</td>
              </tr>
            </table>
          </div>

          <div class="signature">
            <div>සකස් කළේ</div>
            <div>අනුමත කළේ</div>
          </div>
        </body>
        </html>
      `;

      
      browser = await puppeteer.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox"]
      });


      const page = await browser.newPage();

      await page.setContent(html, {
        waitUntil: "networkidle0"
      });

      await page.evaluate(async () => {
        await document.fonts.ready;
      });

      const pdfBuffer = await page.pdf({
        format: "A4",
        printBackground: true,
        margin: {
          top: "10mm",
          bottom: "10mm",
          left: "10mm",
          right: "10mm"
        }
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename=Management-Summary-${reportPeriod}.pdf`
      );

      await safeLogActivity({
        userId: req.user.id,
        username: req.user.username,
        action: "GENERATE",
        module: "Management Summary Report",
        description: `Generated ${reportPeriod} management summary PDF for ${plantation}, from ${startDate} to ${endDate}`
      });

      res.send(Buffer.from(pdfBuffer));

    } catch (error) {
      console.error("MANAGEMENT PDF ERROR:", error);

      res.status(500).json({
        success: false,
        message: error.message
      });

    } finally {
      if (browser) {
        await browser.close();
      }
    }
  }
);

// ================= YEAR PLAN LAND MANAGEMENT =================

// Get all registered lands
app.get("/year-plan/lands", verifyToken, async (req, res) => {
  try {
    const [lands] = await db.promise().execute(
      `SELECT *
       FROM year_plan_lands
       ORDER BY plantation ASC, land_name ASC`
    );

    return res.json({
      success: true,
      lands
    });

  } catch (error) {
    console.error("Fetch Year Plan lands error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch registered lands."
    });
  }
});


// Register a new land
app.post("/year-plan/lands", verifyToken, async (req, res) => {
  try {
    const { plantation, land_name, extent } = req.body;

    const cleanPlantation =
      typeof plantation === "string" ? plantation.trim().toLowerCase() : "";

    const cleanLandName =
      typeof land_name === "string" ? land_name.trim() : "";

    const landExtent = Number(extent);

    if (
      !["nirmalani", "ingurupaththala"].includes(cleanPlantation) ||
      !cleanLandName ||
      cleanLandName.length > 255 ||
      !Number.isFinite(landExtent) ||
      landExtent <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid plantation, land name and extent."
      });
    }

    const [existing] = await db.promise().execute(
      `SELECT id
      FROM year_plan_lands
      WHERE LOWER(plantation) = ?
      AND LOWER(land_name) = ?
      AND extent = ?
      LIMIT 1`,
      [cleanPlantation, cleanLandName.toLowerCase(), landExtent]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: "This land is already registered under this plantation."
      });
    }

    const [result] = await db.promise().execute(
      `INSERT INTO year_plan_lands
       (plantation, land_name, extent, created_by)
       VALUES (?, ?, ?, ?)`,
      [
        cleanPlantation,
        cleanLandName,
        landExtent,
        req.user.id
      ]
    );

    await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: "CREATE",
      module: "Year Plan Lands",
      recordId: result.insertId,
      description: `Registered land ${cleanLandName} under ${cleanPlantation}`
    });

    return res.status(201).json({
      success: true,
      message: "Land registered successfully.",
      land: {
        id: result.insertId,
        plantation: cleanPlantation,
        land_name: cleanLandName,
        extent: landExtent
      }
    });

  } catch (error) {
    console.error("Register Year Plan land error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to register land."
    });
  }
});


// Update a registered land
app.put("/year-plan/lands/:id", verifyToken, async (req, res) => {
  try {
    const landId = Number(req.params.id);
    const { land_name, extent } = req.body;

    const cleanLandName =
      typeof land_name === "string" ? land_name.trim() : "";

    const landExtent = Number(extent);

    if (
      !Number.isInteger(landId) ||
      landId <= 0 ||
      !cleanLandName ||
      cleanLandName.length > 255 ||
      !Number.isFinite(landExtent) ||
      landExtent <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid land name and extent."
      });
    }

    const [existingLand] = await db.promise().execute(
      "SELECT id, plantation FROM year_plan_lands WHERE id = ?",
      [landId]
    );

    if (existingLand.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Land not found."
      });
    }

    const plantation = existingLand[0].plantation;

    const [duplicate] = await db.promise().execute(
      `SELECT id
       FROM year_plan_lands
       WHERE LOWER(plantation) = LOWER(?)
       AND LOWER(land_name) = LOWER(?)
       AND id != ?
       LIMIT 1`,
      [plantation, cleanLandName, landId]
    );

    if (duplicate.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Another land with this name already exists."
      });
    }

    await db.promise().execute(
      `UPDATE year_plan_lands
       SET land_name = ?, extent = ?
       WHERE id = ?`,
      [cleanLandName, landExtent, landId]
    );

    await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: "UPDATE",
      module: "Year Plan Lands",
      recordId: landId,
      description: `Updated land ${cleanLandName} under ${plantation}`
    });

    return res.json({
      success: true,
      message: "Land updated successfully."
    });

  } catch (error) {
    console.error("Update Year Plan land error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update land."
    });
  }
});


// Delete a registered land
app.delete("/year-plan/lands/:id", verifyToken, async (req, res) => {
  try {
    const landId = Number(req.params.id);

    if (!Number.isInteger(landId) || landId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid land ID."
      });
    }

    const [lands] = await db.promise().execute(
      `SELECT id, land_name, plantation
       FROM year_plan_lands
       WHERE id = ?`,
      [landId]
    );

    if (lands.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Land not found."
      });
    }

    const [[taskCount]] = await db.promise().execute(
      `SELECT COUNT(*) AS total
       FROM year_plan_tasks
       WHERE land_id = ?`,
      [landId]
    );

    if (Number(taskCount.total) > 0) {
      return res.status(409).json({
        success: false,
        message: "This land cannot be deleted because Year Plan tasks are linked to it."
      });
    }

    await db.promise().execute(
      "DELETE FROM year_plan_lands WHERE id = ?",
      [landId]
    );

    await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: "DELETE",
      module: "Year Plan Lands",
      recordId: landId,
      description: `Deleted land ${lands[0].land_name} under ${lands[0].plantation}`
    });

    return res.json({
      success: true,
      message: "Land deleted successfully."
    });

  } catch (error) {
    console.error("Delete Year Plan land error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete land."
    });
  }
});

// ================= YEAR PLAN API =================


// Get Year Plan tasks for a selected year and plantation
app.get("/year-plan/:year", verifyToken, async (req, res) => {
  try {
    const year = Number(req.params.year);

    const plantation = req.query.plantation
      ? String(req.query.plantation).trim().toLowerCase()
      : null;

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({
        success: false,
        message: "Invalid year."
      });
    }

    if (
      plantation &&
      !["nirmalani", "ingurupaththala"].includes(plantation)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid plantation."
      });
    }

    const [tasks] = await db.promise().execute(
      `SELECT
          t.*,
          l.land_name,
          l.extent AS land_extent,
          l.plantation AS land_plantation
       FROM year_plan_tasks t
       LEFT JOIN year_plan_lands l
          ON t.land_id = l.id
       WHERE t.plan_year = ?
         AND (
           ? IS NULL
           OR LOWER(l.plantation) = ?
           OR t.land_id IS NULL
         )
       ORDER BY t.month ASC, t.id ASC`,
      [year, plantation, plantation]
    );

    return res.status(200).json({
      success: true,
      tasks
    });

  } catch (error) {
    console.error("Fetch Year Plan error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch Year Plan tasks."
    });
  }
});

// Add a new Year Plan task
app.post("/year-plan", verifyToken, async (req, res) => {
  try {
    const { plan_year, month, task, land_id, estimated_cost } = req.body;

    const year = Number(plan_year);
    const monthNumber = Number(month);
    const taskText = typeof task === "string" ? task.trim() : "";
    const landId = Number(land_id);
    const estimatedCost =
      estimated_cost === "" || estimated_cost === null || estimated_cost === undefined
        ? null
        : Number(estimated_cost);

    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100 ||
      !Number.isInteger(monthNumber) ||
      monthNumber < 1 ||
      monthNumber > 12 ||
      !taskText ||
      !Number.isInteger(landId) ||
      landId <= 0 ||
      estimatedCost !== null &&
      (!Number.isFinite(estimatedCost) || estimatedCost < 0)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid year, month, task and land."
      });
    }

    // Verify that the selected land exists
    const [lands] = await db.promise().execute(
      `SELECT id FROM year_plan_lands WHERE id = ? LIMIT 1`,
      [landId]
    );

    if (lands.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Selected land was not found."
      });
    }

    const [result] = await db.promise().execute(
      `INSERT INTO year_plan_tasks
      (plan_year, month, task, land_id, estimated_cost, created_by, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        year,
        monthNumber,
        taskText,
        landId,
        estimatedCost,
        req.user.id,
        req.user.id
      ]
    );

    return res.status(201).json({
      success: true,
      message: "Year Plan task added successfully.",
      task: {
        id: result.insertId,
        plan_year: year,
        month: monthNumber,
        task: taskText,
        land_id: landId,
        estimated_cost: estimatedCost
      }
    });

  } catch (error) {
    console.error("Add Year Plan task error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to add Year Plan task."
    });
  }
});

// Update an existing Year Plan task
app.put("/year-plan/:id", verifyToken, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const taskText =
      typeof req.body.task === "string" ? req.body.task.trim() : "";

      const estimatedCost =
        req.body.estimated_cost === "" ||
        req.body.estimated_cost === null ||
        req.body.estimated_cost === undefined
          ? null
          : Number(req.body.estimated_cost);

    if (
      !Number.isInteger(id) ||
      id <= 0 ||
      !taskText ||
      (estimatedCost !== null &&
        (!Number.isFinite(estimatedCost) || estimatedCost < 0))
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid task ID and task."
      });
    }

    const [result] = await db.promise().execute(
      `UPDATE year_plan_tasks
      SET task = ?, estimated_cost = ?, updated_by = ?
      WHERE id = ?`,
      [taskText, estimatedCost, req.user.id, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Year Plan task not found."
      });
    }

    return res.status(200).json({
      success: true,
      message: "Year Plan task updated successfully."
    });

  } catch (error) {
    console.error("Update Year Plan task error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update Year Plan task."
    });
  }
});


// Mark a Year Plan task as completed or incomplete
app.put("/year-plan/:id/completion", verifyToken, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { is_completed } = req.body;

    if (
      !Number.isInteger(id) ||
      id <= 0 ||
      typeof is_completed !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid task ID or completion status."
      });
    }

    const [result] = await db.promise().execute(
      `UPDATE year_plan_tasks
       SET
         is_completed = ?,
         completed_by = ?,
         completed_at = ?
       WHERE id = ?`,
      [
        is_completed ? 1 : 0,
        is_completed ? req.user.id : null,
        is_completed ? new Date() : null,
        id
      ]
    );

    if (result.affectedRows === 0) {
      const [existing] = await db.promise().execute(
        "SELECT id FROM year_plan_tasks WHERE id = ?",
        [id]
      );

      if (existing.length === 0) {
        return res.status(404).json({
          success: false,
          message: "Year Plan task not found."
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: is_completed
        ? "Task marked as completed."
        : "Task marked as incomplete."
    });

  } catch (error) {
    console.error("Update Year Plan completion error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update task completion status."
    });
  }
});

// Delete a Year Plan task
app.delete("/year-plan/:id", verifyToken, async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid task ID."
      });
    }

    const [result] = await db.promise().execute(
      "DELETE FROM year_plan_tasks WHERE id = ?",
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Year Plan task not found."
      });
    }

    return res.status(200).json({
      success: true,
      message: "Year Plan task deleted successfully."
    });

  } catch (error) {
    console.error("Delete Year Plan task error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to delete Year Plan task."
    });
  }
});


// Generate and save a Year Plan PDF report
app.post("/year-plan/:year/pdf", verifyToken, async (req, res) => {
  let browser;

  try {
    const year = Number(req.params.year);

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({
        success: false,
        message: "Invalid Year Plan year."
      });
    }

    // Retrieve tasks for the selected year
    const [tasks] = await db.promise().execute(
      `SELECT month, task
       FROM year_plan_tasks
       WHERE plan_year = ?
       ORDER BY month ASC, id ASC`,
      [year]
    );

    const monthNames = [
      "January", "February", "March", "April",
      "May", "June", "July", "August",
      "September", "October", "November", "December"
    ];

    // Escape task text before placing it inside HTML
    const escapeHtml = (value) =>
      String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      })[character]);

    const monthlySections = monthNames.map((monthName, index) => {
      const monthTasks = tasks.filter(
        (item) => Number(item.month) === index + 1
      );

      return `
        <section>
          <h2>${monthName}</h2>
          ${
            monthTasks.length
              ? `<ol>
                  ${monthTasks.map(item =>
                    `<li>${escapeHtml(item.task)}</li>`
                  ).join("")}
                 </ol>`
              : "<p class='empty'>No tasks added.</p>"
          }
        </section>
      `;
    }).join("");

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8">
        <style>
          body {
            font-family: Arial, sans-serif;
            padding: 25px;
            color: #222;
          }
          h1 {
            text-align: center;
            margin-bottom: 5px;
          }
          .subtitle {
            text-align: center;
            color: #666;
            margin-bottom: 30px;
          }
          section {
            margin-bottom: 22px;
            page-break-inside: avoid;
          }
          h2 {
            background: #e8f3ec;
            padding: 10px;
            border-left: 4px solid #26734d;
          }
          li {
            margin-bottom: 8px;
          }
          .empty {
            color: #888;
            font-style: italic;
          }
        </style>
      </head>
      <body>
        <h1>NIRMALANI</h1>
        <div class="subtitle">YEAR PLAN - ${year}</div>
        ${monthlySections}
      </body>
      </html>
    `;

    // Generate PDF using existing Puppeteer installation
    browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"]
    });

    const page = await browser.newPage();

    await page.setContent(html, {
      waitUntil: "networkidle0"
    });

    const pdfBuffer = await page.pdf({
      format: "A4",
      printBackground: true,
      margin: {
        top: "15mm",
        bottom: "15mm",
        left: "15mm",
        right: "15mm"
      }
    });

    await browser.close();
    browser = null;

    // Upload PDF to Cloudinary
    const fileName = `Year-Plan-${year}.pdf`;

    const uploadedFile = await uploadToCloudinary({
      originalname: fileName,
      mimetype: "application/pdf",
      buffer: Buffer.from(pdfBuffer)
    }, "nirmalani/year-plans");

    const cloudinaryUrl = uploadedFile.url;

    // Save report details in MySQL
    const [result] = await db.promise().execute(
      `INSERT INTO year_plan_reports
       (plan_year, file_name, s3_key, created_by)
       VALUES (?, ?, ?, ?)`,
      [year, fileName, cloudinaryUrl, req.user.id]
    );

    // Create a temporary download link
    const downloadUrl = cloudinaryUrl;

    await safeLogActivity({
      userId: req.user.id,
      username: req.user.username,
      action: "GENERATE",
      module: "Year Plan",
      recordId: result.insertId,
      description: `Generated Year Plan PDF for ${year}`
    });

    return res.status(201).json({
      success: true,
      message: "Year Plan PDF generated and saved successfully.",
      report: {
        id: result.insertId,
        plan_year: year,
        file_name: fileName,
        download_url: downloadUrl
      }
    });

  } catch (error) {
    console.error("Year Plan PDF generation error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to generate Year Plan PDF."
    });

  } finally {
    if (browser) {
      await browser.close();
    }
  }
});

// Get previously generated Year Plan PDF reports
app.get("/year-plan/:year/reports", verifyToken, async (req, res) => {
  try {
    const year = Number(req.params.year);

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return res.status(400).json({
        success: false,
        message: "Invalid Year Plan year."
      });
    }

    const [reports] = await db.promise().execute(
      `SELECT id, plan_year, file_name, s3_key, created_at
       FROM year_plan_reports
       WHERE plan_year = ?
       ORDER BY created_at DESC`,
      [year]
    );

    // Generate download links for Cloudinary and existing AWS reports
    const reportsWithLinks = await Promise.all(
      reports.map(async (report) => ({
        id: report.id,
        plan_year: report.plan_year,
        file_name: report.file_name,
        created_at: report.created_at,

        download_url: report.s3_key.startsWith(
          "https://res.cloudinary.com/"
        )
          ? report.s3_key
          : await getSignedS3Url(report.s3_key)
      }))
    );

    return res.status(200).json({
      success: true,
      reports: reportsWithLinks
    });

  } catch (error) {
    console.error("Fetch Year Plan reports error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch Year Plan reports."
    });
  }
});

// ================= SERVER =================

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log("Server running on port", PORT);
});

