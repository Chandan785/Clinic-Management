function parsePagination(query = {}, defaults = { page: 1, limit: 20, maxLimit: 100 }) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);

  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : defaults.page;
  const limit =
    Number.isInteger(rawLimit) && rawLimit > 0
      ? Math.min(rawLimit, defaults.maxLimit)
      : defaults.limit;
  const offset = (page - 1) * limit;

  return { page, limit, offset };
}

function formatDateTimeForMysql(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

module.exports = { parsePagination, formatDateTimeForMysql };
