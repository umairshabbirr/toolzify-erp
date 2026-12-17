import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Alert, Button, Field, Input, useAction } from '../ui.tsx';

/** Branded sign-in screen. Shows the one-time setup form until the owner has a password. */
export default function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<'login' | 'setup' | null>(null);
  useEffect(() => {
    api<{ needs_setup: boolean }>('/auth/status').then((s) => setMode(s.needs_setup ? 'setup' : 'login')).catch(() => setMode('login'));
  }, []);
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-violet-800 via-violet-700 to-fuchsia-600 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-7 shadow-2xl">
        <img src="/logo-side.png" alt="Toolzify" className="mx-auto mb-1 h-20" />
        <p className="mb-6 text-center text-sm text-slate-500">Business OS</p>
        {mode === 'login' && <LoginForm onSignedIn={onSignedIn} onReset={() => setMode('setup')} />}
        {mode === 'setup' && <SetupForm onDone={() => setMode('login')} onBack={() => setMode('login')} />}
      </div>
    </div>
  );
}

function LoginForm({ onSignedIn, onReset }: { onSignedIn: () => void; onReset: () => void }) {
  const act = useAction();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        act.run(async () => {
          await api('/auth/login', { body: { email, password } });
          onSignedIn();
        });
      }}
    >
      <Alert>{act.error}</Alert>
      <Field label="Email">
        <Input type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required />
      </Field>
      <Field label="Password">
        <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      <Button type="submit" disabled={act.busy} className="w-full py-2.5">{act.busy ? 'Signing in…' : 'Sign in'}</Button>
      <button type="button" onClick={onReset} className="text-center text-xs text-slate-500 hover:text-violet-700">Forgot password? Reset with setup code</button>
    </form>
  );
}

function SetupForm({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const act = useAction();
  const [f, setF] = useState({ setup_code: '', email: '', password: '', confirm: '' });
  const [ok, setOk] = useState(false);
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  if (ok) {
    return (
      <div className="grid gap-4">
        <Alert tone="good">Password saved. Sign in with it now.</Alert>
        <Button onClick={onDone}>Go to sign in</Button>
      </div>
    );
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        act.run(async () => {
          if (f.password !== f.confirm) throw new Error('The two passwords are different');
          await api('/auth/setup', { body: { setup_code: f.setup_code, email: f.email, password: f.password } });
          setOk(true);
        });
      }}
    >
      <p className="text-sm text-slate-600">Set the owner password. You need the setup code you saved as a GitHub secret.</p>
      <Alert>{act.error}</Alert>
      <Field label="Setup code">
        <Input type="password" autoComplete="off" value={f.setup_code} onChange={set('setup_code')} required />
      </Field>
      <Field label="Owner email">
        <Input type="email" autoComplete="username" value={f.email} onChange={set('email')} required />
      </Field>
      <Field label="New password" hint="At least 10 characters">
        <Input type="password" autoComplete="new-password" value={f.password} onChange={set('password')} required />
      </Field>
      <Field label="Repeat password">
        <Input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required />
      </Field>
      <Button type="submit" disabled={act.busy} className="w-full py-2.5">Save password</Button>
      <button type="button" onClick={onBack} className="text-center text-xs text-slate-500 hover:text-violet-700">Back to sign in</button>
    </form>
  );
}
