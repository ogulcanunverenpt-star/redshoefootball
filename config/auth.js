const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev_only_change_me_jwt_secret';
const TOKEN_TTL = process.env.JWT_TTL || '7d';

if (!process.env.JWT_SECRET) {
  console.warn('[auth] JWT_SECRET is not set; using the development fallback secret.');
}

function signToken(user) {
  return jwt.sign({ sub: String(user.id), name: user.name }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

// Expects "Authorization: Bearer <token>" and sets req.user = { sub, name }.
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    return res.status(401).json({ error: 'Giriş gerekli.' });
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Oturum geçersiz veya süresi dolmuş.' });
  }
}

// Returns the decoded payload or null for a missing/invalid token (used by socket handlers).
function verifyToken(token) {
  try {
    return jwt.verify(String(token || ''), JWT_SECRET);
  } catch (err) {
    return null;
  }
}

module.exports = { signToken, requireAuth, verifyToken };
