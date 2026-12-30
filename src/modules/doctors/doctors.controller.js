const { AppError } = require('../../utils/AppError');
const { parsePagination } = require('../../utils/pagination');

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function createDoctorsController({ db }) {
  async function searchDoctors(req, res) {
    const { specialization } = req.query;
    const { page, limit, offset } = parsePagination(req.query);

    const conditions = ["u.role = 'DOCTOR'"];
    const params = [];

    if (specialization) {
      conditions.push("LOWER(dp.specialization) LIKE LOWER(?) ESCAPE '\\\\'");
      params.push(`%${escapeLikePattern(specialization)}%`);
    }

    const whereClause = conditions.join(' AND ');

    const [countRows] = await db.execute(
      `SELECT COUNT(*) AS total
       FROM users u
       INNER JOIN doctor_profiles dp ON dp.user_id = u.id
       WHERE ${whereClause}`,
      params
    );
    const total = Number(countRows[0].total);

    const [rows] = await db.execute(
      `SELECT u.id, u.name, dp.specialization
       FROM users u
       INNER JOIN doctor_profiles dp ON dp.user_id = u.id
       WHERE ${whereClause}
       ORDER BY u.name ASC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    const data = rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      specialization: row.specialization,
    }));

    return res.status(200).json({
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    });
  }

  async function getDoctorById(req, res) {
    const doctorId = req.params.id;
    const [rows] = await db.execute(
      `SELECT u.id, u.name, dp.specialization
       FROM users u
       INNER JOIN doctor_profiles dp ON dp.user_id = u.id
       WHERE u.id = ? AND u.role = 'DOCTOR'`,
      [doctorId]
    );

    if (rows.length === 0) {
      throw new AppError('Doctor not found.', 404, 'DOCTOR_NOT_FOUND');
    }

    const row = rows[0];
    return res.status(200).json({
      data: {
        id: Number(row.id),
        name: row.name,
        specialization: row.specialization,
      },
    });
  }

  return { searchDoctors, getDoctorById };
}

module.exports = { createDoctorsController };
