export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import sgMail from '@sendgrid/mail';

export async function POST(req) {
  try {
    const body = await req.json();
    const {
      to,
      subject,
      text,
      html,
      clientName,
      projectName,
      submittalName,
      storagePath,
    } = body || {};

    const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY;
    const FROM_EMAIL = process.env.SMTP_FROM;

    if (!SENDGRID_API_KEY || !FROM_EMAIL) {
      return NextResponse.json(
        { error: 'SendGrid not configured (SENDGRID_API_KEY / SMTP_FROM missing)' },
        { status: 500 }
      );
    }

    sgMail.setApiKey(SENDGRID_API_KEY);

    const reqUrl = new URL(req.url);
    const origin = `${reqUrl.protocol}//${reqUrl.host}`;
    const downloadLink = storagePath
      ? `${origin}/api/download-link?path=${encodeURIComponent(storagePath)}`
      : '';

    // Normalize recipients
    const recipients = Array.isArray(to)
      ? to
      : String(to || '')
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean);

    if (!recipients.length) {
      return NextResponse.json({ error: 'No recipients provided' }, { status: 400 });
    }

    const finalSubject =
      subject ||
      `New submittal${projectName ? ` for ${projectName}` : ''}`;

    const finalText =
      text ||
      `A new submittal has been issued.
${submittalName ? `Submittal: ${submittalName}\n` : ''}
${projectName ? `Project: ${projectName}\n` : ''}
${clientName ? `Client: ${clientName}\n` : ''}
${downloadLink ? `Download: ${downloadLink}` : ''}`;

    const finalHtml =
      html ||
      `<p>A new submittal has been issued.</p>
       ${submittalName ? `<p><b>Submittal:</b> ${submittalName}</p>` : ''}
       ${projectName ? `<p><b>Project:</b> ${projectName}</p>` : ''}
       ${clientName ? `<p><b>Client:</b> ${clientName}</p>` : ''}
       ${downloadLink ? `<p><a href="${downloadLink}">Download file</a></p>` : ''}`;

    await sgMail.send({
      to: recipients,
      from: FROM_EMAIL,
      subject: finalSubject,
      text: finalText,
      html: finalHtml,
    });

    return NextResponse.json({ sent: true });
  } catch (err) {
    console.error('send-email error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to send email' },
      { status: 500 }
    );
  }
}