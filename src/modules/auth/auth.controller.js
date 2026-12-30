const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { withTransaction } = require('../../config/database');
const { AppError } = require('../../utils/AppError');

function createAuthController({ db, jwtSecret, jwtExpiresIn, bcryptRounds }) {
  function signToken(user) {
    return jwt.sign(
      {
        sub: String(user.id),
        role: user.role,
        email: user.email,
        name: user.name,
      },
      jwtSecret,
      { expiresIn: jwtExpiresIn }
    );
  }

  async function register(req, res) {
    const { name, email, password, role, specialization } = req.body;

    const [existing] = await db.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_ALREADY_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, bcryptRounds);

    const user = await withTransaction(db, async (conn) => {
      const [result] = await conn.execute(
        'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [name, email, passwordHash, role]
      );

      const userId = Number(result.insertId);

      if (role === 'DOCTOR') {
        await conn.execute(
          'INSERT INTO doctor_profiles (user_id, specialization) VALUES (?, ?)',
          [userId, specialization]
        );
        return {
          id: userId,
          name,
          email,
          role,
          specialization,
        };
      }

      await conn.execute(
        'INSERT INTO patient_profiles (user_id) VALUES (?)',
        [userId]
      );
      return {
        id: userId,
        name,
        email,
        role,
      };
    });

    const token = signToken(user);

    return res.status(201).json({
      user,
      token,
    });
  }

  async function login(req, res) {
    const { email, password } = req.body;

    const [rows] = await db.execute(
      `SELECT u.id, u.name, u.email, u.password_hash, u.role, dp.specialization
       FROM users u
       LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
       WHERE u.email = ?`,
      [email]
    );

    if (rows.length === 0) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const row = rows[0];
    const isMatch = await bcrypt.compare(password, row.password_hash);
    if (!isMatch) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const user = {
      id: Number(row.id),
      name: row.name,
      email: row.email,
      role: row.role,
      ...(row.role === 'DOCTOR' ? { specialization: row.specialization } : {}),
    };

    const token = signToken(user);

    return res.status(200).json({
      user,
      token,
    });
  }

  async function me(req, res) {
    const [rows] = await db.execute(
      `SELECT u.id, u.name, u.email, u.role, u.created_at, dp.specialization
       FROM users u
       LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
       WHERE u.id = ?`,
      [req.user.id]
    );

    if (rows.length === 0) {
      throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
    }

    const row = rows[0];
    return res.status(200).json({
      user: {
        id: Number(row.id),
        name: row.name,
        email: row.email,
        role: row.role,
        ...(row.role === 'DOCTOR' ? { specialization: row.specialization } : {}),
        createdAt: row.created_at,
      },
    });
  }

  return { register, login, me };
}

module.exports = { createAuthController };
