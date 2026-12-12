const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { signToken, requireAuth } = require('../config/auth');

const router = express.Router();

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  displayName: user.displayName || user.name,
  email: user.email,
});

const DISPLAY_NAME_MIN = 2;
const DISPLAY_NAME_MAX = 20;

router.post('/register', async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim();
  const password = String(req.body.password || '');
  const password2 = req.body.password2 === undefined ? password : String(req.body.password2);

  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Lütfen tüm alanları doldurun.' });
  }
  if (password !== password2) {
    return res.status(400).json({ error: 'Şifreler eşleşmiyor.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Şifre en az 6 karakter olmalı.' });
  }

  try {
    if (await User.findOne({ email })) {
      return res.status(409).json({ error: 'Bu e-posta zaten kayıtlı.' });
    }
    const user = new User({ name, email, password: await bcrypt.hash(password, 10) });
    await user.save();
    return res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    console.error('[auth] register failed:', err);
    return res.status(500).json({ error: 'Kayıt sırasında bir hata oluştu.' });
  }
});

router.post('/login', async (req, res) => {
  const email = String(req.body.email || '').trim();
  const password = String(req.body.password || '');

  try {
    const user = email ? await User.findOne({ email }) : null;
    const ok = user && password && (await bcrypt.compare(password, user.password));
    if (!ok) {
      return res.status(401).json({ error: 'E-posta veya şifre hatalı.' });
    }
    return res.json({ token: signToken(user), user: publicUser(user) });
  } catch (err) {
    console.error('[auth] login failed:', err);
    return res.status(500).json({ error: 'Giriş sırasında bir hata oluştu.' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.sub);
    if (!user) {
      return res.status(401).json({ error: 'Kullanıcı bulunamadı.' });
    }
    return res.json({ user: publicUser(user) });
  } catch (err) {
    return res.status(500).json({ error: 'Kullanıcı bilgisi alınamadı.' });
  }
});

router.put('/profile', requireAuth, async (req, res) => {
  const displayName = String(req.body.displayName || '').trim();
  if (displayName.length < DISPLAY_NAME_MIN || displayName.length > DISPLAY_NAME_MAX) {
    return res.status(400).json({ error: `Ad ${DISPLAY_NAME_MIN}-${DISPLAY_NAME_MAX} karakter olmalı.` });
  }
  try {
    const user = await User.findById(req.user.sub);
    if (!user) {
      return res.status(401).json({ error: 'Kullanıcı bulunamadı.' });
    }
    user.displayName = displayName;
    await user.save();
    return res.json({ user: publicUser(user) });
  } catch (err) {
    console.error('[auth] profile update failed:', err);
    return res.status(500).json({ error: 'Profil güncellenemedi.' });
  }
});

module.exports = router;
