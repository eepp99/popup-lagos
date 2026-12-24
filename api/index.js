// Vercel serverless entry: every /api/* and /auth/* request comes here (see vercel.json).
const { handle } = require("./_core");
module.exports = async (req, res) => {
  if (!(await handle(req, res))) { res.statusCode = 404; res.end("Not found"); }
};
