import { google } from "googleapis";
import nodemailer from "nodemailer";

async function getOAuthClient() {
  const required = [
    "GMAIL_CLIENT_ID",
    "GMAIL_CLIENT_SECRET",
    "GMAIL_REFRESH_TOKEN",
    "EMAIL_USER",
  ];
  
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing Gmail env vars: ${missing.join(", ")}`);
  }

  const oauth2Client = new google.auth.OAuth2(
    process.env.GMAIL_CLIENT_ID,
    process.env.GMAIL_CLIENT_SECRET,
    "https://developers.google.com/oauthplayground"
  );

  // You don't need to manually fetch the access token anymore!
  // The googleapis client automatically refreshes it under the hood 
  // as long as you provide the refresh_token here.
  oauth2Client.setCredentials({
    refresh_token: process.env.GMAIL_REFRESH_TOKEN,
  });

  return oauth2Client;
}

export async function sendInvoiceEmail({
  to,
  invoiceNumber,
  projectName,
  total,
  currency,
  pdfBuffer,
  pdfFileName,
  replyTo,
}) {
  const oauth2Client = await getOAuthClient();
  const gmail = google.gmail({ version: "v1", auth: oauth2Client });

  const subject = `Invoice ${invoiceNumber} from Flowdesk`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1a1a1a;">
      <div style="background: #1a1a1a; padding: 24px 32px;">
        <h1 style="color: #ffffff; font-size: 20px; margin: 0; letter-spacing: 1px;">FLOWDESK</h1>
      </div>
      <div style="padding: 32px;">
        <h2 style="font-size: 18px; margin-bottom: 8px;">You have a new invoice</h2>
        <p style="color: #666; margin-bottom: 24px;">
          Please find your invoice <strong>${invoiceNumber}</strong> attached to this email.
        </p>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
          <tr style="background: #f8f8f8;">
            <td style="padding: 12px 16px; font-size: 13px; color: #999; text-transform: uppercase; letter-spacing: 1px;">Project</td>
            <td style="padding: 12px 16px; font-size: 13px; font-weight: 600;">${projectName}</td>
          </tr>
          <tr>
            <td style="padding: 12px 16px; font-size: 13px; color: #999; text-transform: uppercase; letter-spacing: 1px;">Invoice</td>
            <td style="padding: 12px 16px; font-size: 13px; font-weight: 600;">${invoiceNumber}</td>
          </tr>
          <tr style="background: #f8f8f8;">
            <td style="padding: 12px 16px; font-size: 13px; color: #999; text-transform: uppercase; letter-spacing: 1px;">Amount Due</td>
            <td style="padding: 12px 16px; font-size: 16px; font-weight: 700; color: #1a1a1a;">${currency} ${Number(total).toFixed(2)}</td>
          </tr>
        </table>
        <p style="color: #666; font-size: 13px;">
          The invoice PDF is attached. Please process payment at your earliest convenience.
        </p>
      </div>
      <div style="background: #f8f8f8; padding: 16px 32px; text-align: center;">
        <p style="color: #999; font-size: 11px; margin: 0;">Sent via Flowdesk · Project Management for Freelancers</p>
      </div>
    </div>
  `;

  const mailOptions = {
    from: `Flowdesk <${process.env.EMAIL_USER}>`,
    to,
    replyTo: replyTo || process.env.EMAIL_USER,
    subject,
    html,
    attachments: pdfBuffer
      ? [
          {
            filename: pdfFileName || `${invoiceNumber}.pdf`,
            content: pdfBuffer,
            contentType: "application/pdf",
          },
        ]
      : [],
  };

  // 1. Use Nodemailer to compile the raw email with attachments (Bypasses SMTP)
  const transporter = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
  });

  const info = await transporter.sendMail(mailOptions);
  
  // Gmail API requires the email string to be base64url encoded
  const rawMessage = info.message.toString("base64url");

  // 2. Send over standard HTTPS using the Gmail REST API
  try {
    await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw: rawMessage,
      },
    });
    console.log(`[Invoice] Successfully sent ${invoiceNumber}`);
  } catch (err) {
    console.error("[Invoice] Failed to send email via API:", err.message);
    throw err;
  }
}
