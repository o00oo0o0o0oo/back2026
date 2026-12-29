require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const mysql = require('mysql');

const app = express();
const port = Number(process.env.PORT) || 9070;

const SECRET_KEY = process.env.JWT_SECRET;
if (!SECRET_KEY) {
  console.error('환경변수 JWT_SECRET이 설정되지 않았습니다. backend/.env 파일을 확인하세요.');
  process.exit(1);
}

// 허용 출처 화이트리스트 제한
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);
app.use(express.json());

// MySQL 커넥션 풀 (연결 끊김 자동 복구 및 재사용)
const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'green',
  connectionLimit: 10,
});

pool.getConnection((err, conn) => {
  if (err) {
    console.error('MySQL 연결 실패:', err.message);
    return;
  }
  console.log('MySQL 연결 풀 준비 완료');
  conn.release();
});

// ==========================================
// 공통 유틸리티 & 미들웨어
// ==========================================

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_USER_TABLES = new Set(['users', 'users2']);

// 숫자 0은 정상 값으로 취급하고 undefined / null / 빈 문자열만 누락으로 판별
function isEmpty(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

function handleDbError(res, err, message = '데이터베이스 오류가 발생했습니다.') {
  console.error('DB 오류:', err);
  return res.status(500).json({ error: message });
}

function sendSingleRow(res, sql, params, notFoundMsg = '해당 데이터가 존재하지 않습니다.') {
  pool.query(sql, params, (err, results) => {
    if (err) {
      return handleDbError(res, err, '데이터 조회에 실패했습니다.');
    }
    if (results.length === 0) {
      return res.status(404).json({ error: notFoundMsg });
    }
    return res.json(results[0]);
  });
}

function sendList(res, sql) {
  pool.query(sql, (err, results) => {
    if (err) {
      return handleDbError(res, err, '목록 조회에 실패했습니다.');
    }
    return res.json(results);
  });
}

function executeWrite(res, sql, params, { successStatus = 200, checkAffected = false, notFoundMsg = '해당 데이터가 존재하지 않습니다.', errorMsg = '요청 처리에 실패했습니다.', onSuccess } = {}) {
  pool.query(sql, params, (err, result) => {
    if (err) {
      return handleDbError(res, err, errorMsg);
    }
    if (checkAffected && result.affectedRows === 0) {
      return res.status(404).json({ error: notFoundMsg });
    }
    if (onSuccess) {
      return onSuccess(result);
    }
    return res.status(successStatus).json({ success: true });
  });
}

// JWT 인증 검증 미들웨어
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const [scheme, token] = authHeader.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: '로그인이 필요합니다.' });
  }

  try {
    req.user = jwt.verify(token, SECRET_KEY);
    return next();
  } catch (err) {
    return res.status(401).json({ error: '인증 토큰이 유효하지 않거나 만료되었습니다.' });
  }
}

// 공통 회원가입 핸들러 (allowlist로 테이블명 안전 보장)
function createRegisterHandler(tableName, { includeContact = false } = {}) {
  if (!ALLOWED_USER_TABLES.has(tableName)) {
    throw new Error(`허용되지 않은 사용자 테이블: ${tableName}`);
  }

  return async (req, res) => {
    const { username, password, tel, email } = req.body || {};

    if (isEmpty(username) || isEmpty(password)) {
      return res.status(400).json({ error: '아이디와 비밀번호를 모두 입력해주세요.' });
    }
    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: '입력값 형식이 올바르지 않습니다.' });
    }
    if (password.length < 4) {
      return res.status(400).json({ error: '비밀번호는 4자 이상이어야 합니다.' });
    }

    if (includeContact) {
      if (isEmpty(tel) || isEmpty(email)) {
        return res.status(400).json({ error: '연락처와 이메일을 모두 입력해주세요.' });
      }
      if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
        return res.status(400).json({ error: '올바른 이메일 형식이 아닙니다.' });
      }
    }

    try {
      const hash = await bcrypt.hash(password, 10);
      const trimmedUsername = username.trim();
      const sql = includeContact
        ? `INSERT INTO ${tableName} (username, password, tel, email) VALUES (?, ?, ?, ?)`
        : `INSERT INTO ${tableName} (username, password) VALUES (?, ?)`;
      const params = includeContact
        ? [trimmedUsername, hash, String(tel).trim(), email.trim()]
        : [trimmedUsername, hash];

      pool.query(sql, params, (err) => {
        if (err) {
          if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: '이미 존재하는 아이디입니다.' });
          }
          return handleDbError(res, err, '회원가입에 실패했습니다.');
        }
        return res.status(201).json({ success: true });
      });
    } catch (err) {
      console.error('회원가입 처리 오류:', err);
      return res.status(500).json({ error: '회원가입 처리 중 오류가 발생했습니다.' });
    }
  };
}

// 공통 로그인 핸들러 (allowlist로 테이블명 안전 보장)
function createLoginHandler(tableName) {
  if (!ALLOWED_USER_TABLES.has(tableName)) {
    throw new Error(`허용되지 않은 사용자 테이블: ${tableName}`);
  }

  return (req, res) => {
    const { username, password } = req.body || {};

    if (isEmpty(username) || isEmpty(password) || typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: '아이디와 비밀번호를 입력해주세요.' });
    }

    const trimmedUsername = username.trim();

    pool.query(
      `SELECT * FROM ${tableName} WHERE username = ?`,
      [trimmedUsername],
      async (err, result) => {
        if (err) {
          return handleDbError(res, err, '로그인 처리 중 오류가 발생했습니다.');
        }
        if (result.length === 0) {
          return res.status(401).json({ error: '아이디 또는 비밀번호가 일치하지 않습니다.' });
        }

        const user = result[0];
        try {
          const isMatch = await bcrypt.compare(password, user.password);
          if (!isMatch) {
            return res.status(401).json({ error: '아이디 또는 비밀번호가 일치하지 않습니다.' });
          }

          const token = jwt.sign(
            { id: user.id, username: user.username },
            SECRET_KEY,
            { expiresIn: '1h' }
          );
          return res.json({ token });
        } catch (compareErr) {
          console.error('비밀번호 검증 오류:', compareErr);
          return res.status(500).json({ error: '로그인 처리 중 오류가 발생했습니다.' });
        }
      }
    );
  };
}

// ==========================================
// 01. 조회 (GET)
// ==========================================

app.get('/goods', (req, res) => sendList(res, 'SELECT * FROM goods'));
app.get('/book_store', (req, res) => sendList(res, 'SELECT * FROM book_store'));
app.get('/fruits', (req, res) => sendList(res, 'SELECT * FROM fruits'));
app.get('/noodle', (req, res) => sendList(res, 'SELECT * FROM noodle'));

app.get('/goods/:g_code', (req, res) =>
  sendSingleRow(res, 'SELECT * FROM goods WHERE g_code = ?', [req.params.g_code])
);
app.get('/book_store/:code', (req, res) =>
  sendSingleRow(res, 'SELECT * FROM book_store WHERE code = ?', [req.params.code])
);
app.get('/fruits/:num', (req, res) =>
  sendSingleRow(res, 'SELECT * FROM fruits WHERE num = ?', [req.params.num])
);
app.get('/noodle/:num', (req, res) =>
  sendSingleRow(res, 'SELECT * FROM noodle WHERE num = ?', [req.params.num])
);

// 문의사항 목록 조회 (개인정보 포함 → 인증 필수)
app.get('/api/question', requireAuth, (req, res) =>
  sendList(res, 'SELECT * FROM question ORDER BY id DESC')
);

// ==========================================
// 02. 삭제 (DELETE - 인증 필수)
// ==========================================

app.delete('/goods/:g_code', requireAuth, (req, res) =>
  executeWrite(res, 'DELETE FROM goods WHERE g_code = ?', [req.params.g_code], {
    checkAffected: true,
    errorMsg: '상품 삭제에 실패했습니다.',
  })
);

app.delete('/fruits/:num', requireAuth, (req, res) =>
  executeWrite(res, 'DELETE FROM fruits WHERE num = ?', [req.params.num], {
    checkAffected: true,
    errorMsg: '과일 삭제에 실패했습니다.',
  })
);

app.delete('/noodle/:num', requireAuth, (req, res) =>
  executeWrite(res, 'DELETE FROM noodle WHERE num = ?', [req.params.num], {
    checkAffected: true,
    errorMsg: '라면 삭제에 실패했습니다.',
  })
);

app.delete('/book_store/:code', requireAuth, (req, res) =>
  executeWrite(res, 'DELETE FROM book_store WHERE code = ?', [req.params.code], {
    checkAffected: true,
    errorMsg: '서점 삭제에 실패했습니다.',
  })
);

// ==========================================
// 03. 등록 (POST - CRUD는 인증 필수, 문의 등록은 공개)
// ==========================================

app.post('/goods', requireAuth, (req, res) => {
  const { g_code, g_name, g_cost } = req.body || {};
  if ([g_code, g_name, g_cost].some(isEmpty)) {
    return res.status(400).json({ error: '필수 입력값이 누락되었습니다.' });
  }
  return executeWrite(
    res,
    'INSERT INTO goods (g_code, g_name, g_cost) VALUES (?, ?, ?)',
    [g_code, g_name, g_cost],
    {
      errorMsg: '상품 등록에 실패했습니다.',
      onSuccess: (result) => res.status(201).json({ success: true, insertId: result.insertId }),
    }
  );
});

app.post('/book_store', requireAuth, (req, res) => {
  const { name, area1, area2, area3, book_cnt, owner_nm, tel_num } = req.body || {};
  if ([name, area1, area2, area3, book_cnt, owner_nm, tel_num].some(isEmpty)) {
    return res.status(400).json({ error: '필수 입력값이 누락되었습니다.' });
  }
  return executeWrite(
    res,
    'INSERT INTO book_store (name, area1, area2, area3, book_cnt, owner_nm, tel_num) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [name, area1, area2, area3, book_cnt, owner_nm, tel_num],
    {
      errorMsg: '서점 등록에 실패했습니다.',
      onSuccess: (result) => res.status(201).json({ success: true, insertId: result.insertId }),
    }
  );
});

app.post('/fruits', requireAuth, (req, res) => {
  const { name, country, price, color } = req.body || {};
  if ([name, country, price, color].some(isEmpty)) {
    return res.status(400).json({ error: '필수 입력값이 누락되었습니다.' });
  }
  return executeWrite(
    res,
    'INSERT INTO fruits (name, country, price, color) VALUES (?, ?, ?, ?)',
    [name, country, price, color],
    {
      errorMsg: '과일 등록에 실패했습니다.',
      onSuccess: (result) => res.status(201).json({ success: true, insertId: result.insertId }),
    }
  );
});

app.post('/noodle', requireAuth, (req, res) => {
  const { name, company, kind, price, e_date } = req.body || {};
  if ([name, company, kind, price, e_date].some(isEmpty)) {
    return res.status(400).json({ error: '필수 입력값이 누락되었습니다.' });
  }
  return executeWrite(
    res,
    'INSERT INTO noodle (name, company, kind, price, e_date) VALUES (?, ?, ?, ?, ?)',
    [name, company, kind, price, e_date],
    {
      errorMsg: '라면 등록에 실패했습니다.',
      onSuccess: (result) => res.status(201).json({ success: true, insertId: result.insertId }),
    }
  );
});

// 회원가입 / 로그인
app.post('/register', createRegisterHandler('users', { includeContact: false }));
app.post('/register2', createRegisterHandler('users2', { includeContact: true }));
app.post('/login', createLoginHandler('users'));
app.post('/login2', createLoginHandler('users2'));

// 문의사항 등록 (비로그인 사용자도 접수 가능)
app.post('/api/question', (req, res) => {
  const { name, phone, email = '', content } = req.body || {};

  if ([name, phone, content].some((v) => typeof v !== 'string' || !v.trim())) {
    return res.status(400).json({ error: '필수 항목이 누락되었습니다.' });
  }
  if (email && (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim()))) {
    return res.status(400).json({ error: '올바른 이메일 형식이 아닙니다.' });
  }

  return executeWrite(
    res,
    'INSERT INTO question (name, phone, email, content) VALUES (?, ?, ?, ?)',
    [name.trim(), phone.trim(), typeof email === 'string' ? email.trim() : '', content.trim()],
    {
      errorMsg: '문의 글 등록에 실패했습니다.',
      onSuccess: (result) =>
        res.status(201).json({
          success: true,
          message: '문의사항 등록 완료',
          insertId: result.insertId,
        }),
    }
  );
});

// ==========================================
// 04. 수정 (PUT - 인증 필수)
// ==========================================

app.put('/goods/:g_code', requireAuth, (req, res) => {
  const { g_name, g_cost } = req.body || {};
  if ([g_name, g_cost].some(isEmpty)) {
    return res.status(400).json({ error: '필수 입력값이 누락되었습니다.' });
  }
  return executeWrite(
    res,
    'UPDATE goods SET g_name = ?, g_cost = ? WHERE g_code = ?',
    [g_name, g_cost, req.params.g_code],
    { checkAffected: true, errorMsg: '상품 수정에 실패했습니다.' }
  );
});

app.put('/book_store/:code', requireAuth, (req, res) => {
  const { name, area1, area2, area3, book_cnt, owner_nm, tel_num } = req.body || {};
  if ([name, area1, area2, area3, book_cnt, owner_nm, tel_num].some(isEmpty)) {
    return res.status(400).json({ error: '필수 입력값이 누락되었습니다.' });
  }
  return executeWrite(
    res,
    'UPDATE book_store SET name = ?, area1 = ?, area2 = ?, area3 = ?, book_cnt = ?, owner_nm = ?, tel_num = ? WHERE code = ?',
    [name, area1, area2, area3, book_cnt, owner_nm, tel_num, req.params.code],
    { checkAffected: true, errorMsg: '서점 수정에 실패했습니다.' }
  );
});

app.put('/fruits/:num', requireAuth, (req, res) => {
  const { name, country, price, color } = req.body || {};
  if ([name, country, price, color].some(isEmpty)) {
    return res.status(400).json({ error: '필수 입력값이 누락되었습니다.' });
  }
  return executeWrite(
    res,
    'UPDATE fruits SET name = ?, country = ?, price = ?, color = ? WHERE num = ?',
    [name, country, price, color, req.params.num],
    { checkAffected: true, errorMsg: '과일 수정에 실패했습니다.' }
  );
});

app.put('/noodle/:num', requireAuth, (req, res) => {
  const { name, company, kind, price, e_date } = req.body || {};
  if ([name, company, kind, price, e_date].some(isEmpty)) {
    return res.status(400).json({ error: '필수 입력값이 누락되었습니다.' });
  }
  return executeWrite(
    res,
    'UPDATE noodle SET name = ?, company = ?, kind = ?, price = ?, e_date = ? WHERE num = ?',
    [name, company, kind, price, e_date, req.params.num],
    { checkAffected: true, errorMsg: '라면 수정에 실패했습니다.' }
  );
});

// 알 수 없는 API 경로 404 처리
app.use((req, res) => {
  res.status(404).json({ error: '요청한 API 경로를 찾을 수 없습니다.' });
});

app.listen(port, () => {
  console.log(`서버가 포트 ${port}에서 실행 중입니다.`);
});
