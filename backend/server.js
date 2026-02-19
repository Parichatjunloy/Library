import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcrypt";
import path from "path";
import { fileURLToPath } from "url";
import db from "./db.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

/* ================= FIX PATH (สำหรับ ES Module) ================= */
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/* ================= STATIC IMAGE FOLDER ================= */
app.use("/image", express.static(path.join(__dirname, "image")));

/* =========================================================
   ====================== REGISTER =========================
========================================================= */
app.post("/register", async (req, res) => {
  const { name, email, password } = req.body;

  try {
    // 🔎 เช็คอีเมลซ้ำก่อน
    db.query("SELECT id FROM users WHERE email = ?", [email], async (err, result) => {
      if (err) {
        console.log(err);
        return res.status(500).json({ message: "Server error" });
      }

      if (result.length > 0) {
        return res.status(400).json({ message: "อีเมลนี้ถูกใช้งานแล้ว" });
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const sql =
        "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)";

      db.query(sql, [name, email, hashedPassword, "user"], (err) => {
        if (err) {
          console.log(err);
          return res.status(500).json({ message: "สมัครไม่สำเร็จ" });
        }

        res.json({ message: "สมัครสมาชิกสำเร็จ" });
      });
    });

  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Server error" });
  }
});

/* =========================================================
   ======================== LOGIN ==========================
========================================================= */
app.post("/login", (req, res) => {
  const { email, password } = req.body;

  db.query("SELECT * FROM users WHERE email = ?", [email], async (err, result) => {
    if (err) return res.status(500).json({ message: "Server error" });
    if (result.length === 0)
      return res.status(400).json({ message: "ไม่พบผู้ใช้" });

    const user = result[0];
    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch)
      return res.status(400).json({ message: "รหัสผ่านไม่ถูกต้อง" });

    res.json({
      message: "Login success",
      role: user.role || "user",
      user_id: user.id
    });
  });
});

/* =========================================================
   ======================== USERS ==========================
========================================================= */
app.get("/users", (req, res) => {
  db.query("SELECT id, name, email, role FROM users", (err, result) => {
    if (err) {
      console.log(err);
      return res.status(500).json({ message: "โหลดสมาชิกไม่สำเร็จ" });
    }
    res.json(result);
  });
});

/* =========================================================
   ======================== BOOKS ==========================
========================================================= */
app.get("/books", (req, res) => {
  db.query("SELECT * FROM books", (err, result) => {
    if (err) return res.status(500).json({ message: "Error" });
    res.json(result);
  });
});

app.post("/books", (req, res) => {
  const { title, author, image, quantity } = req.body;

  const sql =
    "INSERT INTO books (title, author, image, quantity) VALUES (?, ?, ?, ?)";

  db.query(sql, [title, author, image, quantity], (err) => {
    if (err) {
      console.log(err);
      return res.status(500).json({ message: "เพิ่มไม่สำเร็จ" });
    }

    res.json({ message: "เพิ่มหนังสือสำเร็จ" });
  });
});

app.delete("/books/:id", (req, res) => {
  const id = req.params.id;

  db.query("DELETE FROM books WHERE id = ?", [id], (err) => {
    if (err) return res.status(500).json({ message: "ลบไม่สำเร็จ" });
    res.json({ message: "ลบหนังสือสำเร็จ" });
  });
});

/* =========================================================
   ======================== BORROW =========================
========================================================= */
app.post("/borrow", (req, res) => {
  const { user_id, book_id } = req.body;

  db.query("SELECT quantity FROM books WHERE id = ?", [book_id], (err, result) => {
    if (err) return res.status(500).json({ message: "Error" });
    if (result.length === 0)
      return res.status(400).json({ message: "ไม่พบหนังสือ" });

    if (result[0].quantity <= 0)
      return res.status(400).json({ message: "หนังสือหมด" });

    const insertSql = `
      INSERT INTO borrows (user_id, book_id, borrow_date, status)
      VALUES (?, ?, NOW(), 'borrowed')
    `;

    db.query(insertSql, [user_id, book_id], (err) => {
      if (err) return res.status(500).json({ message: "ยืมไม่สำเร็จ" });

      db.query(
        "UPDATE books SET quantity = quantity - 1 WHERE id = ?",
        [book_id]
      );

      res.json({ message: "ยืมสำเร็จ" });
    });
  });
});

/* =========================================================
   ======================== RETURN =========================
========================================================= */
app.put("/return/:id", (req, res) => {
  const borrowId = req.params.id;

  db.query("SELECT book_id FROM borrows WHERE id = ?", [borrowId], (err, result) => {
    if (err || result.length === 0)
      return res.status(500).json({ message: "Error" });

    const bookId = result[0].book_id;

    db.query(
      "UPDATE borrows SET status='returned', return_date=NOW() WHERE id=?",
      [borrowId],
      (err) => {
        if (err) return res.status(500).json({ message: "คืนไม่สำเร็จ" });

        db.query(
          "UPDATE books SET quantity = quantity + 1 WHERE id = ?",
          [bookId]
        );

        res.json({ message: "คืนหนังสือสำเร็จ" });
      }
    );
  });
});

/* =========================================================
   =================== USER BORROW =========================
========================================================= */
app.get("/user-borrow/:userId", (req, res) => {
  const userId = req.params.userId;

  const sql = `
    SELECT 
      borrows.id,
      books.id AS book_id,
      books.title,
      books.author,
      books.image,
      borrows.borrow_date,
      borrows.return_date,
      borrows.status
    FROM borrows
    JOIN books ON borrows.book_id = books.id
    WHERE borrows.user_id = ?
    ORDER BY borrows.borrow_date DESC
  `;

  db.query(sql, [userId], (err, result) => {
    if (err) return res.status(500).json({ message: "Error" });
    res.json(result);
  });
});

/* =========================================================
   ================= BORROW HISTORY (ADMIN) ================
========================================================= */
app.get("/borrow-history", (req, res) => {
  const sql = `
    SELECT 
      borrows.id,
      users.name AS user_name,
      users.email,
      books.title,
      borrows.borrow_date,
      borrows.return_date,
      borrows.status
    FROM borrows
    JOIN users ON borrows.user_id = users.id
    JOIN books ON borrows.book_id = books.id
    ORDER BY borrows.borrow_date DESC
  `;

  db.query(sql, (err, result) => {
    if (err) return res.status(500).json({ message: "Error" });
    res.json(result);
  });
});

/* =========================================================
   ====================== BOOK STATUS ======================
========================================================= */
app.get("/book-status", (req, res) => {
  const sql = `
    SELECT 
      books.id,
      books.title,
      books.author,
      books.image,
      books.quantity,
      CASE 
        WHEN EXISTS (
          SELECT 1 FROM borrows 
          WHERE borrows.book_id = books.id 
          AND borrows.status = 'borrowed'
        )
        THEN 'borrowed'
        ELSE 'available'
      END AS status
    FROM books
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.log(err);
      return res.status(500).json({ message: "โหลดสถานะไม่สำเร็จ" });
    }
    res.json(result);
  });
});

/* =========================================================
   ======================== BORROWED =======================
========================================================= */
app.get("/borrowed", (req, res) => {
  const sql = `
    SELECT book_id
    FROM borrows
    WHERE status = 'borrowed'
  `;

  db.query(sql, (err, result) => {
    if (err) {
      console.log(err);
      return res.status(500).json({ message: "Database error" });
    }
    res.json(result);
  });
});

/* =========================================================
   ====================== START SERVER =====================
========================================================= */
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
