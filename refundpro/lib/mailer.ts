import 'server-only';
import nodemailer, { type Transporter } from 'nodemailer';

let transport: Transporter | null = null;

export function mailConfigured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT ?? 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST, port, secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transport;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Plain, link-only notification e-mail: no financial figures are ever sent by e-mail. */
export async function sendMail(to: string, subject: string, lines: string[], link?: string | null) {
  const url = link ? `${process.env.NEXT_PUBLIC_APP_URL ?? ''}${link}` : process.env.NEXT_PUBLIC_APP_URL ?? '';
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:auto">
    <div style="background:#0B1F3A;color:#fff;padding:14px 18px;border-radius:10px 10px 0 0;font-weight:600">RefundPro</div>
    <div style="border:1px solid #e2e8f0;border-top:0;padding:18px;border-radius:0 0 10px 10px">
      <h2 style="margin:0 0 10px;font-size:17px;color:#0B1F3A">${esc(subject)}</h2>
      ${lines.map((l) => `<p style="margin:0 0 8px;color:#334155;font-size:14px">${esc(l)}</p>`).join('')}
      ${url ? `<p style="margin-top:16px"><a href="${esc(url)}" style="background:#059669;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none;font-size:14px">Open RefundPro</a></p>` : ''}
      <p style="margin-top:18px;color:#94a3b8;font-size:12px">You receive this because you are a member of RefundPro. Sign in to view details.</p>
    </div></div>`;
  await getTransport().sendMail({ from: process.env.SMTP_FROM, to, subject: `RefundPro: ${subject}`, text: [...lines, url].join('\n\n'), html });
}
