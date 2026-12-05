'use strict';

// Sends the invite email server-side through the EmailJS REST API.
// Credentials come from the environment; the private key must never be exposed to the browser.
async function sendInviteEmail({ toName, toEmail, fromName, docTitle, docType, link }) {
  const service_id = process.env.EMAILJS_SERVICE_ID || 'service_2php6nh';
  const template_id = process.env.EMAILJS_TEMPLATE_ID || 'template_db4h8iq';
  const user_id = process.env.EMAILJS_PUBLIC_KEY;
  const accessToken = process.env.EMAILJS_PRIVATE_KEY;
  if (!user_id || !accessToken) {
    return { sent: false, error: 'Email is not configured on the server (EMAILJS_PUBLIC_KEY / EMAILJS_PRIVATE_KEY).' };
  }
  const kind = docType === 'opdf' ? 'presentation' : 'document';
  const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id, template_id, user_id, accessToken,
      template_params: {
        to_name: toName, to_email: toEmail, email: toEmail, name: toName,
        from_name: fromName, doc_title: docTitle, doc_type: kind,
        link, invite_link: link,
        message: `${fromName} invited you to collaborate on the ${kind} "${docTitle}" on Adeptly 180. Open this link to accept: ${link}`,
      },
    }),
  });
  if (!res.ok) return { sent: false, error: 'EmailJS error: ' + (await res.text()).slice(0, 200) };
  return { sent: true };
}

module.exports = { sendInviteEmail };
