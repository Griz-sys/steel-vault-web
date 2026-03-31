export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';

export async function POST(req) {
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
        // Subject: {{SUBMITTAL_NO}} {{PROJECT_NAME}} {{SUBMITTAL_TITLE}}
        finalSubject = `${safeSubmittalNo} ${safeProjectName} ${safeSubmittalTitle}`
          .trim()
          .replace(/\s+/g, ' ');
      }

      // Build the standard Steel Vault template body first
      const templateText =
        `Following drawings have been published against Project ${safeProjectName}` +
        ` by ${safeSenderName} for client ${safeClientName}.` +
        `\n\n` +
        `Download attachments, click here:\n${downloadLink}` +
        `\n\n` +
        `This email has been sent to:\n${normalizedRecipients}`;

      // If frontend provided custom text, prepend it before the standard template
      const userText = (text || '').trim();
      if (userText) {
        finalText = `${userText}\n\n${templateText}`;
      } else {
        finalText = templateText;
      }

      // HTML body
      const escapedProject = escapeHtml(safeProjectName);
      const escapedSender = escapeHtml(safeSenderName);
      const escapedClient = escapeHtml(safeClientName);
      const escapedTitle = escapeHtml(safeSubmittalTitle);
      const escapedLink = escapeHtml(downloadLink);
      const templateHtml = `
<p>
  Following drawings have been published against Project
  <b>${escapedProject}</b> by <b>${escapedSender}</b> for client
  <b>${escapedClient}</b>.
</p>

<p>
  <a href="${escapedLink}" target="_blank" rel="noopener noreferrer">
    Download attachment
  </a>
</p>

<hr />

<p style="font-size: 12px; color: #555;">
  This email has been sent to:<br />
  ${normalizedRecipientsHtml}
</p>`;

      // If frontend provided custom HTML, place it before the standard template.
      // If only text was provided, convert it to simple HTML and prepend it.
      let userHtml = (html || '').trim();
      if (!userHtml && userText) {
        const escapedUserLines = userText
          .split(/\r?\n/)
          .map((line) => escapeHtml(line))
          .join('<br />');
        userHtml = `<p>${escapedUserLines}</p>`;
      }

      if (userHtml) {
        finalHtml = `${userHtml}${templateHtml}`;
      } else {
        finalHtml = templateHtml;
      }
    } else {
      // Existing generic behavior (non-template emails)
      finalSubject =
        subject ||
        `New submittal${projectName ? ` for ${projectName}` : ''}`;

      if (text && text.trim()) {
        // Use caller-provided body, but always append submittal/project/client and download link info
        const baseText = text.trim();
        const infoLines = [];
        if (submittalName) infoLines.push(`Submittal: ${submittalName}`);
        if (projectName) infoLines.push(`Project: ${projectName}`);
        if (clientName) infoLines.push(`Client: ${clientName}`);
        if (downloadLink)
          infoLines.push(
            `You can download the file through this link:\n${downloadLink}`
          );

        finalText = infoLines.length
          ? `${baseText}\n\n${infoLines.join('\n')}`
          : baseText;

        // Build HTML version from either provided html or escaped text, then append info block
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

        let infoHtml = '';
        if (submittalName)
          infoHtml += `<p><b>Submittal:</b> ${escapeHtml(submittalName)}</p>`;
        if (projectName)
          infoHtml += `<p><b>Project:</b> ${escapeHtml(projectName)}</p>`;
        if (clientName)
          infoHtml += `<p><b>Client:</b> ${escapeHtml(clientName)}</p>`;
        if (downloadLink)
          infoHtml += `<p>You can download the file through this link: <a href="${escapeHtml(downloadLink)}">Download file</a></p>`;

        finalHtml = infoHtml ? `${baseHtml}${infoHtml}` : baseHtml;
      } else {
        // Fall back to default structured content when no custom text provided
        finalText = `A new submittal has been issued.\n
${submittalName ? `Submittal: ${submittalName}\n` : ''}
${projectName ? `Project: ${projectName}\n` : ''}
${clientName ? `Client: ${clientName}\n` : ''}
${downloadLink ? `You can download the file through this link:\n${downloadLink}` : ''}`;

        finalHtml =
          html && html.trim()
            ? html
            : `<p>A new submittal has been issued.</p>
       ${submittalName ? `<p><b>Submittal:</b> ${escapeHtml(submittalName)}</p>` : ''}
       ${projectName ? `<p><b>Project:</b> ${escapeHtml(projectName)}</p>` : ''}
       ${clientName ? `<p><b>Client:</b> ${escapeHtml(clientName)}</p>` : ''}
       ${downloadLink ? `<p>You can download the file through this link: <a href="${escapeHtml(downloadLink)}">Download file</a></p>` : ''}`;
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