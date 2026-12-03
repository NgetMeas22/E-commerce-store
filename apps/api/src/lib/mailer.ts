import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { logger } from './logger.js';

export type Mail = { to: string; subject: string; text: string; html: string };

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Development: print the email (and any links in it) instead of sending it. */
const consoleMailer: Mailer = {
  async send(mail) {
    logger.info({ to: mail.to, subject: mail.subject }, `[dev mail] ${mail.subject}\n${mail.text}`);
  },
};

/** Tests read sent mail from here. */
export const outbox: Mail[] = [];
const memoryMailer: Mailer = {
  async send(mail) {
    outbox.push(mail);
  },
};

type Transport = ReturnType<typeof nodemailer.createTransport>;

function transportMailer(transport: Transport): Mailer {
  return {
    async send(mail) {
      await transport.sendMail({ from: config.mail.from, ...mail });
    },
  };
}

/**
 * SMTP_URL (any provider) first; else a Gmail address with an app password (SMTP_EMAIL + SMTP_APP_PASSWORD);
 * else the console. Tests always use the in-memory outbox.
 */
function pickTransport(): Transport | null {
  if (config.isTest) return null;
  if (config.mail.smtpUrl) return nodemailer.createTransport(config.mail.smtpUrl);
  if (config.mail.smtpEmail && config.mail.smtpAppPassword) {
    return nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: config.mail.smtpEmail, pass: config.mail.smtpAppPassword },
    });
  }
  return null;
}
const transport = pickTransport();

export const mailer: Mailer = config.isTest ? memoryMailer : transport ? transportMailer(transport) : consoleMailer;
export const mailConfigured = () => config.isTest || !!transport;

/** Startup check: logs in to the mail server without sending anything, so a wrong app password shows up at once. */
export async function checkMailer() {
  if (!transport) {
    logger.info('Email: not configured, so emails (and sign-in codes) are printed in this terminal. Set SMTP_EMAIL and SMTP_APP_PASSWORD to send them.');
    return;
  }
  try {
    await transport.verify();
    logger.info({ from: config.mail.from }, 'Email: connected to the mail server');
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Email: could not sign in to the mail server. Check SMTP_EMAIL and SMTP_APP_PASSWORD (a Gmail app password, not your normal password).');
  }
}

/** Sending must never break the request that triggered it (and must not reveal whether an account exists). */
export function sendMail(mail: Mail) {
  return mailer.send(mail).catch((err) => logger.error({ err, to: mail.to, subject: mail.subject }, 'Email failed to send'));
}

/* ---------- Templates ---------- */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, body: string, action?: { label: string; url: string }) {
  const button = action
    ? `<p style="margin:28px 0"><a href="${esc(action.url)}" style="background:#121212;color:#f5f2ec;padding:14px 24px;border-radius:999px;text-decoration:none;font-weight:600;display:inline-block">${esc(action.label)}</a></p>
       <p style="color:#8f897f;font-size:13px">Or paste this link into your browser:<br><span style="word-break:break-all">${esc(action.url)}</span></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#f5f2ec;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#121212">
  <div style="max-width:520px;margin:0 auto;padding:40px 24px">
    <p style="font-size:22px;font-weight:800;letter-spacing:-0.04em;margin:0 0 32px">KRAMA<span style="color:#7d8c6e">.</span></p>
    <div style="background:#fff;border-radius:24px;padding:32px">
      <h1 style="font-size:22px;letter-spacing:-0.02em;margin:0 0 12px">${esc(title)}</h1>
      ${body}
      ${button}
    </div>
    <p style="color:#8f897f;font-size:12px;margin-top:24px">You're receiving this because of activity on your KRAMA account.</p>
  </div></body></html>`;
}

const p = (text: string) => `<p style="font-size:15px;line-height:1.6;margin:0 0 12px">${esc(text)}</p>`;

export const emails = {
  verify(to: string, name: string, url: string): Mail {
    return {
      to,
      subject: 'Confirm your email',
      text: `Hi ${name},\n\nConfirm your email for your KRAMA account:\n${url}\n\nThe link works for ${config.auth.verifyTokenHours} hours.`,
      html: layout('Confirm your email', p(`Hi ${name}, tap the button to confirm this is your email address. The link works for ${config.auth.verifyTokenHours} hours.`), { label: 'Confirm email', url }),
    };
  },
  resetPassword(to: string, name: string, url: string): Mail {
    return {
      to,
      subject: 'Reset your password',
      text: `Hi ${name},\n\nReset your KRAMA password here (valid for ${config.auth.resetTokenMinutes} minutes, one use):\n${url}\n\nIf you didn't ask for this, ignore this email. Your password stays the same.`,
      html: layout(
        'Reset your password',
        p(`Hi ${name}, use the button below to choose a new password. The link works once, for ${config.auth.resetTokenMinutes} minutes.`) +
          p('If you didn’t ask for this, you can ignore this email. Your password stays the same.'),
        { label: 'Choose a new password', url },
      ),
    };
  },
  loginCode(to: string, code: string, minutes: number): Mail {
    const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
    return {
      to,
      subject: `${code} is your KRAMA sign-in code`,
      text: `Your KRAMA sign-in code is ${code}.

It works once, for ${minutes} minutes. If you didn't try to sign in, you can ignore this email: nobody can sign in without the code.`,
      html: layout(
        'Your sign-in code',
        p(`Enter this code to sign in to KRAMA. It works once, for ${minutes} minutes.`) +
          `<p style="margin:24px 0;font-size:36px;font-weight:800;letter-spacing:0.18em;font-family:ui-monospace,Menlo,Consolas,monospace">${esc(spaced)}</p>` +
          p('If you didn’t try to sign in, you can ignore this email. Nobody can sign in without the code.'),
      ),
    };
  },
  passwordChanged(to: string, name: string): Mail {
    const text = `Hi ${name}, your KRAMA password was just changed and your other devices were signed out. If this wasn't you, reset your password right away.`;
    return { to, subject: 'Your password was changed', text, html: layout('Your password was changed', p(text), { label: 'Reset password', url: `${config.webOrigin}/forgot-password` }) };
  },
};
