import React, { useEffect, useState } from 'react';
import { Modal, Field, inputClass, buttonPrimary, buttonSecondary } from './ui/Primitives.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { ROLE_LABELS, type UserRole } from '../shared/types.ts';

export const AuthModal: React.FC<{
  open: boolean;
  defaultRole?: UserRole;
  onClose: () => void;
}> = ({ open, defaultRole = 'student', onClose }) => {
  const { status, login, register, claimAdmin, enterDemoRole } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'admin_setup'>('login');
  const [regRole, setRegRole] = useState<'student' | 'volunteer' | 'judge'>(
    defaultRole === 'admin' ? 'student' : defaultRole,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [roomNo, setRoomNo] = useState('');
  const [organization, setOrganization] = useState('');
  const [passcode, setPasscode] = useState('');

  useEffect(() => {
    if (open && defaultRole !== 'admin') {
      setRegRole(defaultRole);
    }
  }, [open, defaultRole]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else if (mode === 'register') {
        await register({
          fullName,
          email,
          password,
          phone,
          role: regRole,
          roomNo: regRole === 'judge' ? roomNo : undefined,
          organization: regRole === 'judge' ? organization : undefined,
        });
      } else {
        await claimAdmin({ fullName, email, password, passcode: passcode || undefined });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async (role: UserRole) => {
    setError(null);
    setBusy(true);
    try {
      await enterDemoRole(role);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open preview.');
    } finally {
      setBusy(false);
    }
  };

  const showAdminSetup = !status.adminClaimed || status.passcodeConfigured;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Innovnexus Sign In"
      subtitle="Enter your independent Student, Volunteer, Judge, or Admin account."
      maxWidth="max-w-lg"
    >
      <div className="flex items-center gap-1 p-1 rounded-lg bg-black/30 border border-white/[0.08] mb-5">
        <button
          type="button"
          onClick={() => { setMode('login'); setError(null); }}
          className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            mode === 'login' ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => { setMode('register'); setError(null); }}
          className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            mode === 'register' ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          Register
        </button>
        {showAdminSetup && (
          <button
            type="button"
            onClick={() => { setMode('admin_setup'); setError(null); }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              mode === 'admin_setup' ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Admin Setup
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode !== 'login' && (
          <Field label="Full Name">
            <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClass} placeholder="Your full name" />
          </Field>
        )}

        {mode === 'register' && (
          <Field label="Role">
            <div className="grid grid-cols-3 gap-2">
              {(['student', 'volunteer', 'judge'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRegRole(r)}
                  className={`py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    regRole === r
                      ? 'theme-accent-soft border'
                      : 'border-white/[0.1] text-slate-400 hover:text-white'
                  }`}
                >
                  {ROLE_LABELS[r]}
                </button>
              ))}
            </div>
          </Field>
        )}

        <Field label="Email Address">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="you@campus.edu" />
        </Field>

        <Field label="Password">
          <input
            type="password"
            required
            minLength={mode === 'admin_setup' ? 8 : 6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
            placeholder="••••••••"
          />
        </Field>

        {mode === 'register' && regRole === 'judge' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Assigned Room No" hint="Teams in this room appear">
              <input
                type="text"
                required
                list="expo-rooms-list"
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                placeholder="e.g. C-101"
                className={inputClass}
              />
              <datalist id="expo-rooms-list">
                {status.rooms.map((rm) => (
                  <option key={rm} value={rm} />
                ))}
              </datalist>
            </Field>
            <Field label="Organization">
              <input
                type="text"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="College / Company"
                className={inputClass}
              />
            </Field>
          </div>
        )}

        {mode === 'register' && regRole !== 'judge' && (
          <Field label="Phone" hint="Optional">
            <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} placeholder="+91 98..." />
          </Field>
        )}

        {mode === 'admin_setup' && status.passcodeConfigured && (
          <Field label="Admin Setup Passcode">
            <input type="password" required value={passcode} onChange={(e) => setPasscode(e.target.value)} className={inputClass} />
          </Field>
        )}

        <button type="submit" disabled={busy} className={`${buttonPrimary} w-full`}>
          {busy
            ? 'Please wait...'
            : mode === 'login'
              ? 'Sign In'
              : mode === 'register'
                ? `Register as ${ROLE_LABELS[regRole]}`
                : 'Claim Admin Account'}
        </button>
      </form>

      {status.demoEnabled && (
        <div className="mt-6 pt-5 border-t border-white/[0.08]">
          <p className="text-xs text-slate-400 mb-3">Quick Preview Access (sample data)</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['student', 'volunteer', 'judge', 'admin'] as UserRole[]).map((r) => (
              <button
                key={r}
                type="button"
                disabled={busy}
                onClick={() => void handleDemo(r)}
                className={`${buttonSecondary} py-1.5 px-2 text-xs`}
              >
                {ROLE_LABELS[r]}
              </button>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
};
