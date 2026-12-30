const nodemailer = require('nodemailer');

function createEmailService(emailConfig, customTransporter = null) {
  let transporter = customTransporter;

  if (!transporter && emailConfig.enabled && emailConfig.host) {
    transporter = nodemailer.createTransport({
      host: emailConfig.host,
      port: emailConfig.port,
      secure: emailConfig.secure,
      connectionTimeout: emailConfig.connectionTimeoutMs || 5000,
      greetingTimeout: emailConfig.connectionTimeoutMs || 5000,
      socketTimeout: emailConfig.connectionTimeoutMs || 5000,
      auth: emailConfig.user
        ? {
            user: emailConfig.user,
            pass: emailConfig.pass,
          }
        : undefined,
    });
  }

  async function sendSafe({ to, subject, text, html }) {
    if (!emailConfig.enabled && !customTransporter) {
      return { sent: false, skipped: true, reason: 'EMAIL_DISABLED' };
    }

    if (!transporter) {
      console.warn('[email] Email enabled but SMTP transporter is not configured.');
      return { sent: false, skipped: true, reason: 'SMTP_NOT_CONFIGURED' };
    }

    try {
      const info = await transporter.sendMail({
        from: emailConfig.from,
        to,
        subject,
        text,
        html,
      });
      return { sent: true, messageId: info?.messageId || null };
    } catch (err) {
      console.error(`[email] Failed to send "${subject}" to ${to}:`, err.message);
      return { sent: false, error: err.message };
    }
  }

  async function sendAppointmentRequestedEmail({ doctorEmail, doctorName, patientName, appointmentId, appointmentDate, reason }) {
    const subject = `New Appointment Request (#${appointmentId})`;
    const text = [
      `Hello Dr. ${doctorName.replace(/^Dr\.\s*/i, '')},`,
      '',
      `You have received a new appointment request from ${patientName}.`,
      `Appointment ID: ${appointmentId}`,
      `Requested Date (UTC): ${appointmentDate}`,
      `Reason: ${reason}`,
      '',
      'Please sign in to accept or reject this request.',
    ].join('\n');

    return sendSafe({ to: doctorEmail, subject, text });
  }

  async function sendAppointmentAcceptedEmail({ patientEmail, patientName, doctorName, specialization, appointmentId, appointmentDate }) {
    const subject = `Appointment Accepted (#${appointmentId})`;
    const text = [
      `Hello ${patientName},`,
      '',
      `Your appointment request (#${appointmentId}) has been ACCEPTED.`,
      `Doctor: ${doctorName}${specialization ? ` (${specialization})` : ''}`,
      `Date (UTC): ${appointmentDate}`,
      '',
      'Thank you for choosing our clinic.',
    ].join('\n');

    return sendSafe({ to: patientEmail, subject, text });
  }

  async function sendAppointmentRejectedEmail({ patientEmail, patientName, doctorName, appointmentId, appointmentDate }) {
    const subject = `Appointment Rejected (#${appointmentId})`;
    const text = [
      `Hello ${patientName},`,
      '',
      `Your appointment request (#${appointmentId}) with ${doctorName} scheduled for ${appointmentDate} (UTC) has been REJECTED.`,
      '',
      'You may search for another available doctor or request a new appointment time.',
    ].join('\n');

    return sendSafe({ to: patientEmail, subject, text });
  }

  return {
    sendSafe,
    sendAppointmentRequestedEmail,
    sendAppointmentAcceptedEmail,
    sendAppointmentRejectedEmail,
  };
}

module.exports = { createEmailService };
