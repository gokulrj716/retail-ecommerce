import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth, type UserSessionProfile } from '../context/AuthContext';

export function LoginPage() {
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaChallengeToken, setMfaChallengeToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        mfaRequired?: boolean;
        mfaChallengeToken?: string;
        accessToken?: string;
        user?: UserSessionProfile;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      if (res.mfaRequired && res.mfaChallengeToken) {
        setMfaChallengeToken(res.mfaChallengeToken);
      } else if (res.accessToken && res.user) {
        await loginWithToken(res.accessToken, res.user);
        if (res.user.roles.includes('seller')) navigate('/seller');
        else navigate('/');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallengeToken) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ accessToken: string; user: UserSessionProfile }>('/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ mfaChallengeToken, code: mfaCode }),
      });
      await loginWithToken(res.accessToken, res.user);
      if (res.user.roles.includes('super_admin') || res.user.roles.includes('admin')) navigate('/admin');
      else navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="bg-white border border-[#E7E2DA] rounded-md p-7 space-y-5">
        <div>
          <h1 className="font-display text-3xl font-semibold">Sign In to Zariya</h1>
          <p className="text-sm text-[#57534E] mt-1">Access your orders, wishlist, seller store, or admin console.</p>
        </div>

        {error && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs rounded">{error}</div>}

        {mfaChallengeToken ? (
          <form onSubmit={handleMfaVerify} className="space-y-4">
            <div className="p-3 bg-[#FAF8F5] border border-[#E7E2DA] rounded text-xs text-[#44403C] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#9A3412] shrink-0" />
              <span>Two-factor authentication is required for this account.</span>
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">6-Digit Authenticator Code</label>
              <input
                type="text"
                required
                maxLength={6}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm tracking-widest text-center font-semibold"
              />
            </div>
            <button type="submit" disabled={loading} className="w-full h-10 bg-[#1C1917] text-white text-sm font-medium rounded-md hover:bg-[#9A3412]">
              {loading ? 'Verifying...' : 'Verify & Sign In'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="text-xs font-semibold block mb-1">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.in"
                className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
              />
            </div>
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-semibold">Password</label>
                <Link to="/forgot-password" className="text-xs text-[#9A3412] hover:underline">
                  Forgot password?
                </Link>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 bg-[#1C1917] text-white text-sm font-medium rounded-md hover:bg-[#9A3412] flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" />
              <span>{loading ? 'Signing In...' : 'Sign In'}</span>
            </button>
          </form>
        )}

        <div className="border-t border-[#F0ECE4] pt-4 text-xs text-center text-[#57534E]">
          New to Zariya?{' '}
          <Link to="/register" className="text-[#9A3412] font-semibold hover:underline">
            Create an Account
          </Link>
        </div>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({ fullName: '', email: '', mobile: '', password: '', referralCode: '' });
  const [otpStage, setOtpStage] = useState<{ email: string; devOtpPreview?: string } | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ accessToken: string; user: UserSessionProfile; devOtpPreview?: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await loginWithToken(res.accessToken, res.user);
      setOtpStage({ email: res.user.email, devOtpPreview: res.devOtpPreview });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpStage) return;
    setError(null);
    try {
      await apiRequest('/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ identifier: otpStage.email, purpose: 'email_verify', otp: otpInput }),
      });
      navigate('/account');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12">
      <div className="bg-white border border-[#E7E2DA] rounded-md p-7 space-y-5">
        <div>
          <h1 className="font-display text-3xl font-semibold">Create Zariya Account</h1>
          <p className="text-sm text-[#57534E] mt-1">Register to shop verified boutiques and earn Zariya loyalty points.</p>
        </div>

        {error && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs rounded">{error}</div>}

        {otpStage ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <p className="text-sm text-[#44403C]">
              Enter the 6-digit verification code sent to <strong>{otpStage.email}</strong>.
            </p>
            {otpStage.devOtpPreview && (
              <div className="p-2.5 bg-[#FAF8F5] border border-[#E7E2DA] text-xs rounded">
                Sandbox Verification Preview OTP: <strong>{otpStage.devOtpPreview}</strong>
              </div>
            )}
            <input
              type="text"
              required
              maxLength={6}
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
              placeholder="6-digit OTP"
              className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm text-center tracking-widest"
            />
            <div className="flex gap-2">
              <button type="submit" className="flex-1 h-10 bg-[#1C1917] text-white text-sm font-medium rounded-md">
                Verify Email
              </button>
              <button type="button" onClick={() => navigate('/')} className="px-4 h-10 border border-[#E7E2DA] text-xs rounded-md">
                Skip for Now
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3.5">
            <div>
              <label className="text-xs font-semibold block mb-1">Full Name</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Email Address</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Mobile Number (10-digit India)</label>
              <input
                type="tel"
                required
                maxLength={10}
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value.replace(/\D/g, '') })}
                className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Password (min 8 chars, 1 uppercase, 1 number)</label>
              <input
                type="password"
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Referral Code (Optional)</label>
              <input
                type="text"
                value={form.referralCode}
                onChange={(e) => setForm({ ...form, referralCode: e.target.value })}
                className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm uppercase"
              />
            </div>
            <button type="submit" disabled={loading} className="w-full h-10 bg-[#1C1917] text-white text-sm font-medium rounded-md hover:bg-[#9A3412]">
              {loading ? 'Creating Account...' : 'Register'}
            </button>
          </form>
        )}

        <div className="border-t border-[#F0ECE4] pt-4 text-xs text-center text-[#57534E]">
          Already registered?{' '}
          <Link to="/login" className="text-[#9A3412] font-semibold hover:underline">
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const res = await apiRequest<{ message: string; devResetToken?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setMsg(res.devResetToken ? `${res.message} Sandbox Reset Token: ${res.devResetToken}` : res.message);
      if (res.devResetToken) setToken(res.devResetToken);
      setStep('reset');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Request failed');
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      });
      setStep('done');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Reset failed');
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-14">
      <div className="bg-white border border-[#E7E2DA] rounded-md p-7 space-y-4">
        <h1 className="font-display text-3xl font-semibold">Reset Password</h1>
        {msg && <div className="p-3 bg-[#FAF8F5] border border-[#E7E2DA] text-xs rounded break-all">{msg}</div>}
        {err && <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs rounded">{err}</div>}

        {step === 'request' && (
          <form onSubmit={handleRequest} className="space-y-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Registered email address"
              className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
            />
            <button type="submit" className="w-full h-10 bg-[#1C1917] text-white text-sm rounded-md">
              Send Single-Use Reset Token
            </button>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={handleReset} className="space-y-3">
            <input
              type="text"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Reset token"
              className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
            />
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New strong password"
              className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
            />
            <button type="submit" className="w-full h-10 bg-[#9A3412] text-white text-sm rounded-md">
              Reset Password
            </button>
          </form>
        )}

        {step === 'done' && (
          <div className="space-y-3 text-sm">
            <p className="text-[#3F6212] font-medium">Password updated and all prior device sessions revoked.</p>
            <Link to="/login" className="inline-block px-5 py-2 bg-[#1C1917] text-white rounded-md text-xs">
              Sign In Now
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
