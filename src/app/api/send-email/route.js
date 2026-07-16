export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { guardRequest } from '@/lib/apiGuard';

export async function POST(req) {
  const { blocked } = await guardRequest(req);
  if (blocked) return blocked;

  try {
    // Dynamically import ZeptoMail SDK inside the handler so it only
    // loads in the Node.js runtime and is not evaluated during build.
    const { SendMailClient } = await import('zeptomail');

    const body = await req.json();
    const {
      to,
      subject,
      text,
      html,
      clientName,
      projectName,
      projectJobNo,
      submittalName,
      storagePath,
      // Optional fields for standard submittal template
      emailType,
      submittalNo,
      submittalTitle,
    } = body || {};

    const ZEPTOMAIL_API_KEY = process.env.ZEPTOMAIL_API_KEY;
    // Allow ZEPTOMAIL_FROM, SMTP_FROM, or SENDGRID_FROM to configure the sender address
    const FROM_EMAIL = process.env.ZEPTOMAIL_FROM || process.env.SMTP_FROM || process.env.SENDGRID_FROM;
    const FROM_NAME = process.env.ZEPTOMAIL_FROM_NAME || '';

    if (!ZEPTOMAIL_API_KEY || !FROM_EMAIL) {
      return NextResponse.json(
        { error: 'ZeptoMail not configured (ZEPTOMAIL_API_KEY / ZEPTOMAIL_FROM missing)' },
        { status: 500 }
      );
    }

    const zeptoClient = new SendMailClient({ url: 'api.zeptomail.in/', token: ZEPTOMAIL_API_KEY });

    // Derive a public-facing origin for links (prefer browser origin or configured base URL)
    const headerOrigin = req.headers.get('origin');
    const baseOrigin =
      headerOrigin ||
      process.env.NEXT_PUBLIC_BASE_URL ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      'http://localhost:3000';
    const origin = baseOrigin.replace(/\/$/, '');

    const downloadLink = storagePath
      ? `${origin}/api/download-link?path=${encodeURIComponent(storagePath)}`
      : '';

    // Normalize recipients and keep only plausible email addresses
    const rawRecipients = Array.isArray(to)
      ? to
      : String(to || '')
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const recipients = rawRecipients.filter((addr) => emailRegex.test(addr));

    if (!recipients.length) {
      return NextResponse.json({ error: 'No recipients provided' }, { status: 400 });
    }

    // Helper for HTML escaping
    const escapeHtml = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    // Derive sender name from session for templates
    const session = await getServerSession(authOptions);
    const senderName =
      session?.user?.name ||
      session?.user?.email ||
      undefined;

    let finalSubject;
    let finalText;
    let finalHtml;

    const normalizedRecipients = recipients.join(', ');
    const normalizedRecipientsHtml = recipients
      .map((addr) => `<span>${escapeHtml(addr)}</span>`)
      .join(', ');

    const safeProjectName = projectName || '';
    const safeClientName = clientName || '';

    if (emailType === 'SUBMITTAL_STANDARD') {
      // Steel Vault – Standard Submittal Email Format
      const safeSubmittalNo =
        submittalNo || submittalName || '';
      const safeSubmittalTitle =
        submittalTitle || submittalName || '';
      const safeSenderName = senderName || 'Steel Vault';
      // Allow optional custom subject; otherwise use standard template
      const customSubject = (subject || '').trim();
      if (customSubject) {
        finalSubject = customSubject;
      } else {
        // Subject: Submission for Project {projectName} (Project No: {projectJobNo}) by Structures Online
        const projectNoText = projectJobNo ? ` ${projectJobNo} - ` : '';
        finalSubject = safeProjectName
          ? `Submission for${projectNoText} ${safeProjectName} by Structures Online`
          : 'Submission by Structures Online';
      }

      // Footer content
      const footerText = '\n\n---\nSent via Steel Vault.\nThis is an automated notification regarding your project activity. Do not reply to this email.';
      const footerHtml = `
<hr />
<p style="font-size:12px;color:#666;">
  Sent via Steel Vault.<br/>
  This is an automated notification regarding your project activity. Do not reply to this email.
</p>`;

      // Build simplified body: user text + download link + footer
      const userText = (text || '').trim();
      const downloadText = downloadLink
        ? `You can download the file through this link: ${downloadLink}`
        : '';

      finalText = userText
        ? `${userText}\n\n${downloadText}${footerText}`
        : `${downloadText}${footerText}`;

      // HTML body
      const templateHtml = `
<p>
  You can download the file through this link: <a href="${escapeHtml(downloadLink)}" target="_blank" rel="noopener noreferrer">
    Download file
  </a>
</p>
${footerHtml}`;

      // If frontend provided custom text, convert it to HTML and prepend it
      let userHtml = (html || '').trim();
      if (!userHtml && userText) {
        const escapedUserLines = userText
          .split(/\r?\n/)
          .map((line) => escapeHtml(line))
          .join('<br />');
        userHtml = `<p>${escapedUserLines}</p>`;
      }

      if (userHtml) {
        finalHtml = `${userHtml}\n${templateHtml}`;
      } else {
        finalHtml = templateHtml;
      }
    } else {
      // Existing generic behavior (non-template emails)
      const projectNoText = projectJobNo ? ` (Project No: ${projectJobNo})` : '';
      finalSubject =
        subject ||
        (projectName
          ? `Submission for Project ${projectName}${projectNoText} by Structures Online`
          : 'Submission by Structures Online');

      // Footer content
      const footerText = '\n\n---\nSent via Steel Vault.\nThis is an automated notification regarding your project activity. Do not reply to this email.';
      const footerHtml = `
<hr />
<p style="font-size:12px;color:#666;">
  Sent via Steel Vault.<br/>
  This is an automated notification regarding your project activity. Do not reply to this email.
</p>`;

      if (text && text.trim()) {
        // Use caller-provided body, append download link and footer
        const baseText = text.trim();
        const downloadText = downloadLink
          ? `You can download the file through this link: ${downloadLink}`
          : '';

        finalText = downloadText
          ? `${baseText}\n\n${downloadText}${footerText}`
          : `${baseText}${footerText}`;

        // Build HTML version from either provided html or escaped text
        let baseHtml;
        if (html && html.trim()) {
          baseHtml = html.trim();
        } else {
          const escaped = text
            .split(/\r?\n/)
            .map((line) => escapeHtml(line))
            .join('<br />');
          baseHtml = `<p>${escaped}</p>`;
        }

        const downloadHtml = downloadLink
          ? `<p>You can download the file through this link: <a href="${escapeHtml(downloadLink)}">Download file</a></p>`
          : '';

        finalHtml = downloadHtml
          ? `${baseHtml}\n${downloadHtml}${footerHtml}`
          : `${baseHtml}${footerHtml}`;
      } else {
        // Fall back to default when no custom text provided
        const downloadText = downloadLink
          ? `You can download the file through this link: ${downloadLink}`
          : '';

        finalText = downloadText
          ? `${downloadText}${footerText}`
          : `A new submittal has been issued.${footerText}`;

        if (html && html.trim()) {
          finalHtml = html;
        } else {
          const downloadHtml = downloadLink
            ? `<p>You can download the file through this link: <a href="${escapeHtml(downloadLink)}">Download file</a></p>`
            : '';
          finalHtml = downloadHtml
            ? `${downloadHtml}${footerHtml}`
            : `<p>A new submittal has been issued.</p>${footerHtml}`;
        }
        
        // Always add footer if not already in custom HTML
        if (!finalHtml.includes('Steel Vault')) {
          finalHtml += footerHtml;
        }
      }
    }

    await zeptoClient.sendMail({
      from: { address: FROM_EMAIL, name: FROM_NAME },
      to: recipients.map((addr) => ({ email_address: { address: addr, name: '' } })),
      subject: finalSubject,
      textbody: finalText,
      htmlbody: finalHtml,
    });

    return NextResponse.json({ sent: true, to: recipients.length });
  } catch (err) {
    console.error('send-email error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to send email' },
      { status: 500 }
    );
  }
}