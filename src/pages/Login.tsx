import { useEffect, useState, type ReactNode } from 'react';
import { IconArrowRight as ArrowRight, IconEye as Eye, IconEyeOff as EyeOff, IconKey as KeyRound, IconLock as Lock, IconMail as Mail, IconShield as ShieldCheck } from '../icons.tsx';
import { api } from '../api.ts';
import { useAction } from '../ui.tsx';

// Always dark and branded, whatever theme the app is in (explicit colours, not the theme tokens).
export default function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [mode, setMode] = useState<'login' | 'setup' | null>(null);
  useEffect(() => {
    api<{ needs_setup: boolean }>('/auth/status').then((s) => setMode(s.needs_setup ? 'setup' : 'login')).catch(() => setMode('login'));
  }, []);
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#0b0817] p-4 font-sans">
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div className="absolute -left-40 -top-40 h-[36rem] w-[36rem] animate-float rounded-full bg-[radial-gradient(circle,#61279b_0%,transparent_65%)] opacity-60 blur-3xl" />
        <div className="absolute -bottom-48 -right-32 h-[34rem] w-[34rem] animate-float rounded-full bg-[radial-gradient(circle,#3d1b68_0%,transparent_65%)] opacity-70 blur-3xl [animation-delay:-8s]" />
        <div className="absolute left-1/2 top-1/3 h-72 w-72 animate-float rounded-full bg-[radial-gradient(circle,#a57fd0_0%,transparent_65%)] opacity-20 blur-3xl [animation-delay:-4s]" />
      </div>
      <div className="relative w-full max-w-md animate-pop overflow-hidden rounded-[2rem] border border-[#ffffff14] bg-[#ffffff0a] p-8 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] backdrop-blur-2xl md:p-10">
        <div className="pointer-events-none absolute -left-24 -top-24 h-56 w-56 rounded-full bg-[radial-gradient(circle,#8450bd_0%,transparent_70%)] opacity-70 blur-2xl" aria-hidden />
        <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#c8afdf80] to-transparent" aria-hidden />
        <div className="relative">
          <div className="mb-8 flex flex-col items-center text-center">
            <div className="mb-8 flex items-center gap-3">
              <img src="/icon.png" alt="" width={48} height={48} className="h-12 w-12 rounded-[14px] shadow-[0_10px_30px_-8px_rgba(132,80,189,0.8)] ring-1 ring-[#ffffff26]" />
              <span className="font-display bg-gradient-to-r from-[#ffffff] via-[#e4d4f5] to-[#a57fd0] bg-clip-text pb-1 text-[40px] font-bold leading-none tracking-[-0.045em] text-transparent">Toolzify</span>
            </div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[#ffffff]">{mode === 'setup' ? 'Reset your password' : 'Welcome back'}</h1>
          </div>
          {mode === 'login' && <LoginForm onSignedIn={onSignedIn} onReset={() => setMode('setup')} />}
          {mode === 'setup' && <SetupForm onDone={() => setMode('login')} onBack={() => setMode('login')} />}
          {mode === null && <div className="h-40" />}
          <p className="mt-8 flex items-center justify-center gap-1.5 text-xs text-[#ffffff66]">
            <ShieldCheck size={15} /> Secure, encrypted connection
          </p>
        </div>
      </div>
    </div>
  );
}

function DarkInput({ icon, label, trailing, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { icon: ReactNode; label: string; trailing?: ReactNode }) {
  return (
    <label className="group flex items-center gap-3 rounded-2xl border border-[#ffffff1a] bg-[#ffffff0d] px-4 py-2.5 transition focus-within:border-[#a57fd0] focus-within:bg-[#ffffff14] focus-within:shadow-[0_0_0_4px_rgba(132,80,189,0.2)]">
      <span className="text-[#ffffff66] transition group-focus-within:text-[#c8afdf]">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[11px] font-medium text-[#ffffff80]">{label}</span>
        <input {...p} className="w-full bg-transparent text-[15px] text-[#ffffff] placeholder:text-[#ffffff40] focus:outline-none" />
      </span>
      {trailing}
    </label>
  );
}

function Err({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <div className="animate-pop rounded-2xl border border-[#f43f5e4d] bg-[#f43f5e1a] px-4 py-3 text-sm text-[#fda4af]">{children}</div>;
}

function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="group flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#61279b] via-[#7b3fc0] to-[#a57fd0] py-3.5 text-[15px] font-semibold text-[#ffffff] shadow-[0_15px_40px_-10px_rgba(132,80,189,0.8)] transition hover:-translate-y-0.5 hover:shadow-[0_20px_50px_-10px_rgba(132,80,189,0.9)] active:scale-[0.99] disabled:opacity-60"
    >
      {busy ? 'Please wait…' : children}
      {!busy && <ArrowRight size={18} className="transition group-hover:translate-x-1" />}
    </button>
  );
}

function LoginForm({ onSignedIn, onReset }: { onSignedIn: () => void; onReset: () => void }) {
  const act = useAction();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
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
      <Err>{act.error}</Err>
      <DarkInput icon={<Mail size={18} />} label="Email" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Enter your email address" required />
      <DarkInput
        icon={<Lock size={18} />}
        label="Password"
        type={show ? 'text' : 'password'}
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Enter your password"
        required
        trailing={
          <button type="button" onClick={() => setShow(!show)} className="rounded-lg p-1 text-[#ffffff66] transition hover:text-[#ffffff]" aria-label={show ? 'Hide password' : 'Show password'}>
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        }
      />
      <Submit busy={act.busy}>Sign in</Submit>
      <button type="button" onClick={onReset} className="text-center text-xs text-[#ffffff80] transition hover:text-[#c8afdf]">
        Forgot password?
      </button>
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
        <div className="rounded-2xl border border-[#10b9814d] bg-[#10b9811a] px-4 py-3 text-sm text-[#6ee7b7]">Password saved. Sign in with it now.</div>
        <button onClick={onDone} className="rounded-2xl bg-gradient-to-r from-[#61279b] to-[#a57fd0] py-3.5 font-semibold text-[#ffffff]">Go to sign in</button>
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
      <Err>{act.error}</Err>
      <DarkInput icon={<KeyRound size={18} />} label="Security Code" type="password" autoComplete="off" placeholder="Enter your security code" value={f.setup_code} onChange={set('setup_code')} required />
      <DarkInput icon={<Mail size={18} />} label="Owner Email" type="email" autoComplete="username" placeholder="Enter your email address" value={f.email} onChange={set('email')} required />
      <DarkInput icon={<Lock size={18} />} label="New Password" placeholder="At least 10 characters" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} required />
      <DarkInput icon={<Lock size={18} />} label="Confirm Password" placeholder="Enter it again" type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required />
      <Submit busy={act.busy}>Save password</Submit>
      <button type="button" onClick={onBack} className="text-center text-xs text-[#ffffff80] transition hover:text-[#c8afdf]">Back to sign in</button>
    </form>
  );
}
