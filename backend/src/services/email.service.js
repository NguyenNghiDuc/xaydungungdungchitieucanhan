import nodemailer from 'nodemailer';

let transporter;

function getTransporter() {
  if (!process.env.MAIL_HOST) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.MAIL_HOST,
      port: Number(process.env.MAIL_PORT || 587),
      secure: process.env.MAIL_SECURE === 'true',
      auth: process.env.MAIL_USER ? {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASSWORD
      } : undefined
    });
  }
  return transporter;
}

export async function sendOtpEmail({ to, subject, code }) {
  const mailer = getTransporter();
  if (!mailer) {
    if (process.env.NODE_ENV === 'production') {
      throw Object.assign(new Error('Email delivery is not configured'), { status: 503 });
    }
    console.info(`[SafeSpend development OTP] ${to}: ${code}`);
    return;
  }
  await mailer.sendMail({
    from: process.env.MAIL_FROM || process.env.MAIL_USER,
    to,
    subject,
    text: `Mã xác thực SafeSpend của bạn là ${code}. Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với người khác.`
  });
}
