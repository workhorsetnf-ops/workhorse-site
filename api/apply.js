/**
 * POST /api/apply
 *
 * Receives the pre-qualifying quiz on apply.html. Every application
 * (qualified or not) is added to Sales Calls in Workhorse HQ and emailed
 * to Anthony via Resend. If one of the two is down, the other still has it.
 *
 * Uses the same RESEND_API_KEY already set in Vercel for the contact form.
 * Nothing new to set up.
 */

const TO_ADDRESS = 'anthony@workhorse-training.com';
const HQ_URL = 'https://workhorse-hq.vercel.app/api/application';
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

// true if Workhorse HQ saved it
async function sendToHq(lead) {
  try {
    const r = await fetch(HQ_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lead),
      signal: AbortSignal.timeout(6000),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) return true;
    console.error('HQ rejected the application:', r.status, j.error);
  } catch (err) {
    console.error('Could not reach HQ:', err);
  }
  return false;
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

  const inHq = await sendToHq({ name, email, phone, instagram, qualified, answers });
  const hqLine = inHq
    ? 'Added to Sales Calls in Workhorse HQ.'
    : 'NOT added to Workhorse HQ. Add them by hand.';

  if (!process.env.RESEND_API_KEY) {
    console.error('RESEND_API_KEY is not set on this deployment.');
    return res.status(inHq ? 200 : 500).json({ ok: inHq });
  }

  const status = qualified ? 'QUALIFIED' : 'NOT QUALIFIED';
  const subject = `[${status}] Call application from ${name}`;

  const text = [
    `Status:    ${status}${qualified ? ' (sent to your booking page)' : ' (shown Uprising)'}`,
    `Name:      ${name}`,
    `Email:     ${email}`,
    phone ? `Phone:     ${phone}` : null,
    instagram ? `Instagram: ${instagram}` : null,
    '',
    ...answers.map((x) => `${x.q}\n  ${x.a}`),
    '',
    '---',
    hqLine,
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
      <p style="color:${inHq ? '#888' : '#b42318'};font-size:13px">${hqLine}</p>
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
      return res.status(inHq ? 200 : 502).json({ ok: inHq });
    }
  } catch (err) {
    console.error('Could not reach Resend:', err);
    return res.status(inHq ? 200 : 502).json({ ok: inHq });
  }

  return res.status(200).json({ ok: true });
};
