const jwt = require('jsonwebtoken');

function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, username: user.username },
    process.env.JWT_SECRET,
    { expiresIn: '8h', issuer: 'vivek-brick-erp' }
  );
}

function requireAuth(req, res, next) {
  const token = req.cookies?.erp_token;
  if (!token) return res.status(401).json({ error: 'Please log in.' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'vivek-brick-erp' });
    next();
  } catch {
    res.clearCookie('erp_token');
    return res.status(401).json({ error: 'Session expired. Please log in again.' });
  }
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission for this action.' });
    }
    next();
  };
}

module.exports = { signToken, requireAuth, allowRoles };
