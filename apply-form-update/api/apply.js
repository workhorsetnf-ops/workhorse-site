/**
 * POST /api/apply
 *
 * Receives the pre-qualifying quiz on apply.html and emails every
 * application (qualified or not) to Anthony via Resend.
 *
 * Uses the same RESEND_API_KEY already set in Vercel for the contact form.
 * Nothing new to set up.
 */

const TO_ADDRESS = 'anthony@workhorse-training.com';
const FROM_ADDRESS = 'Workhorse Site <site@workhorse-training.com>';

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clean(s, max) {
  return String(s || '').trim().slice(0, max || 300);
}

function readBody(req) {
  const b = req.body;
  if (!b) return {};
  if (typeof b === 'object') return b;
  try { return JSON.parse(b); } catch (e) { return {}; }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false });
  }

  const body = readBody(req);

  // Honeypot: pretend it worked so bots learn nothing.
  if (clean(body._gotcha)) return res.status(200).json({ ok: true });

  const name = clean(body.name, 120).replace(/[\r\n]+/g, ' ');
  const email = clean(body.email, 200);
  const phone = clean(body.phone, 60);
  const instagram = clean(body.instagram, 80);
  const qualified = body.qualified === true;
  const answers = Array.isArray(body.answers)
    ? body.answers.slice(0, 20).map((a) => ({ q: clean(a && a.question), a: clean(a && a.answer) }))
    : [];

  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ ok: false, error: 'Missing name or email' });
  }

  if (!process.env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY is not set on this deployment.');
    return res.status(500).json({ ok: false });
  }

  const status = qualified ? 'QUALIFIED' : 'NOT QUALIFIED';
  const subject = `[${status}] Call application from ${name}`;

  const text = [
    `Status:    ${status}${qualified ? ' (sent to Calendly)' : ' (shown Uprising + Instagram)'}`,
    `Name:      ${name}`,
    `Email:     ${email}`,
    phone ? `Phone:     ${phone}` : null,
    instagram ? `Instagram: ${instagram}` : null,
    '',
    ...answers.map((x) => `${x.q}\n  ${x.a}`),
    '',
    '---',
    'Sent from workhorse-training.com/apply',
  ].filter((l) => l !== null).join('\n');

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">
      <p style="font-size:18px;font-weight:bold;color:${qualified ? '#1a7f37' : '#b42318'}">${status}</p>
      <p><b>Name:</b> ${escapeHtml(name)}<br>
         <b>Email:</b> ${escapeHtml(email)}<br>
         ${phone ? `<b>Phone:</b> ${escapeHtml(phone)}<br>` : ''}
         ${instagram ? `<b>Instagram:</b> ${escapeHtml(instagram)}` : ''}</p>
      ${answers.map((x) => `<p><b>${escapeHtml(x.q)}</b><br>${escapeHtml(x.a)}</p>`).join('')}
      <p style="color:#888;font-size:12px">Sent from workhorse-training.com/apply</p>
    </div>`.trim();

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: FROM_ADDRESS, to: [TO_ADDRESS], reply_to: email, subject, text, html }),
    });
    if (!r.ok) {
      console.error('Resend rejected the send:', r.status, await r.text());
      return res.status(502).json({ ok: false });
    }
  } catch (err) {
    console.error('Could not reach Resend:', err);
    return res.status(502).json({ ok: false });
  }

  return res.status(200).json({ ok: true });
};
