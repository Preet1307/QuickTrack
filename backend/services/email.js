const nodemailer = require('nodemailer');

function getTransport() {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    throw new Error('Email delivery is not configured. Add SMTP settings to backend/.env.');
  }
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sendVerificationEmail({ email, name, verificationUrl }) {
  const from = process.env.EMAIL_FROM || process.env.SMTP_USER;
  const safeName = escapeHtml(name);
  await getTransport().sendMail({
    from,
    to: email,
    subject: 'Verify your QuickTrack email',
    text: `Hi ${name},\n\nVerify your QuickTrack account by opening this link:\n${verificationUrl}\n\nThis link expires in 24 hours.`,
    html: `<p>Hi ${safeName},</p><p>Verify your QuickTrack account by clicking the button below.</p><p><a href="${verificationUrl}">Verify my email</a></p><p>This link expires in 24 hours.</p>`,
  });
}

async function sendPasswordResetEmail({ email, name, resetUrl }) {
  const from = process.env.EMAIL_FROM || process.env.SMTP_USER;
  const safeName = escapeHtml(name);
  await getTransport().sendMail({
    from,
    to: email,
    subject: 'Reset your QuickTrack password',
    text: `Hi ${name},\n\nReset your QuickTrack password by opening this link:\n${resetUrl}\n\nThis link expires in 1 hour. If you did not request this, you can safely ignore this email.`,
    html: `<p>Hi ${safeName},</p><p>Reset your QuickTrack password by clicking the link below.</p><p><a href="${resetUrl}">Reset my password</a></p><p>This link expires in 1 hour. If you did not request this, you can safely ignore this email.</p>`,
  });
}

module.exports = { sendVerificationEmail, sendPasswordResetEmail };