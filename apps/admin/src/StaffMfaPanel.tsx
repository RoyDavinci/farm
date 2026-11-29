import { ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { request, saveToken } from './api';

/**
 * Staff sign-in protection: set up an authenticator app once, then enter its 6-digit code on
 * each new session (and again after 12 hours) before the console opens.
 */
export default function StaffMfaPanel({
  enrolled,
  onDone,
}: {
  enrolled: boolean;
  onDone: () => void;
}) {
  const [setup, setSetup] = useState<{ secret: string; otpauth_url: string } | null>(null),
    [qr, setQr] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (enrolled) return;
    request('post', '/me/staff-mfa/setup')
      .then(async (d) => {
        setSetup(d);
        setQr(await QRCode.toDataURL(d.otpauth_url, { margin: 1, width: 220 }));
      })
      .catch((e) => setError((e as Error).message));
  }, [enrolled]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') || '').trim();
    setBusy(true);
    setError('');
    try {
      await request('post', enrolled ? '/me/staff-mfa/verify' : '/me/staff-mfa/confirm', {
        body: { code },
      });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <main className="login-form" style={{ margin: '0 auto' }}>
        <ShieldCheck size={36} />
        <h2>{enrolled ? 'Enter your authenticator code' : 'Protect your staff account'}</h2>
        <p>
          {enrolled
            ? 'Open your authenticator app and type the 6-digit code for Ahia staff.'
            : 'Staff accounts can move money and see ID documents, so they need a second step. Scan this with Google Authenticator, Microsoft Authenticator or 1Password, then type the code it shows.'}
        </p>
        {error && (
          <div role="alert" className="alert error">
            {error}
          </div>
        )}
        {!enrolled && setup && (
          <div style={{ textAlign: 'center' }}>
            {qr && (
              <img src={qr} alt="QR code for your authenticator app" width={220} height={220} />
            )}
            <p>
              Can’t scan? Enter this key:{' '}
              <code>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
            </p>
          </div>
        )}
        <form onSubmit={submit}>
          <label>
            Six-digit code
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
            />
          </label>
          <button disabled={busy || (!enrolled && !setup)} className="primary">
            {busy ? 'Checking…' : enrolled ? 'Continue' : 'Turn on and continue'}
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              saveToken('');
              window.location.reload();
            }}
          >
            Sign out
          </button>
        </form>
        {enrolled && (
          <p>Lost your phone? Ask an owner to reset your authenticator on the Staff page.</p>
        )}
      </main>
    </div>
  );
}
