import React, { useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  Moon,
  Sun,
  User,
} from 'lucide-react';
import { TeamUser } from '../types/auth';
import { loginTeamMember } from '../services/api';
import { DEFAULT_MASTER_SHEETS_URL } from '../config/sheets';
import {
  StellarLogo,
  StellarProcessBadge,
  WebsiteBrandWatermark,
} from './StellarBrand';

interface TeamLoginScreenProps {
  isDark: boolean;
  sheetsUrl?: string;
  onToggleDark: () => void;
  onLoginSuccess: (user: TeamUser) => void;
}

export const TeamLoginScreen: React.FC<TeamLoginScreenProps> = ({
  isDark,
  sheetsUrl,
  onToggleDark,
  onLoginSuccess,
}) => {
  const [userId, setUserId] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedId = userId.trim();
    if (!trimmedId) {
      setErrorMsg('Please enter your User ID.');
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your Password.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const targetUrl = (sheetsUrl || '').trim() || DEFAULT_MASTER_SHEETS_URL;
      const profile = await loginTeamMember(trimmedId, password, targetUrl);
      setPassword('');
      onLoginSuccess(profile);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to sign in. Please verify your User ID and Password.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-[#faf9f6] dark:bg-[#111317] text-stone-900 dark:text-zinc-100 transition-colors relative overflow-hidden">
      {/* Subtle Full-Screen Brand Watermark */}
      <WebsiteBrandWatermark />

      {/* Subtle Day/Night Switcher */}
      <button
        type="button"
        onClick={onToggleDark}
        aria-label={isDark ? 'Switch to Day Mode' : 'Switch to Night Mode'}
        className="z-10 absolute top-5 right-5 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-[#2c323d] bg-white dark:bg-[#1c2028] text-stone-700 dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-[#252a35] transition-colors"
      >
        {isDark ? (
          <>
            <Sun className="w-3.5 h-3.5 text-amber-400" />
            <span>Day</span>
          </>
        ) : (
          <>
            <Moon className="w-3.5 h-3.5 text-[#1e3a5f]" />
            <span>Night</span>
          </>
        )}
      </button>

      <div className="relative z-10 w-full max-w-md bg-white dark:bg-[#181b21] border border-stone-200/90 dark:border-[#282d36] rounded-2xl shadow-xl overflow-hidden">
        {/* Top Brand Banner (Official Light/Dark Horizontal Logo) */}
        <div className="px-6 pt-6 pb-5 text-center border-b border-stone-100 dark:border-[#242932] bg-white dark:bg-[#0c1a30]">
          <StellarLogo
            variant="horizontal"
            className="w-56 sm:w-64 h-auto mx-auto rounded-lg"
          />
          <p className="text-xs font-bold tracking-wide uppercase text-[#1e3a5f] dark:text-amber-300 mt-3">
            Question Bank · Team Sign In
          </p>
        </div>

        {/* Sign In Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* User ID Input */}
          <div>
            <label
              htmlFor="team-userid-input"
              className="block text-xs font-semibold text-stone-700 dark:text-zinc-300 mb-1.5"
            >
              User ID
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="team-userid-input"
                type="text"
                value={userId}
                onChange={(e) => {
                  setUserId(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="User name"
                autoComplete="username"
                autoFocus
                disabled={isSubmitting}
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-[#13161b] border border-stone-300 dark:border-[#2c323d] rounded-xl text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/25 focus:border-[#1e3a5f] dark:focus:border-[#5b8def] disabled:opacity-60"
              />
            </div>
          </div>

          {/* Password Input */}
          <div>
            <label
              htmlFor="team-password-input"
              className="block text-xs font-semibold text-stone-700 dark:text-zinc-300 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="team-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Enter your password"
                autoComplete="current-password"
                disabled={isSubmitting}
                className="w-full pl-10 pr-10 py-2.5 text-sm bg-white dark:bg-[#13161b] border border-stone-300 dark:border-[#2c323d] rounded-xl text-stone-900 dark:text-zinc-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/25 focus:border-[#1e3a5f] dark:focus:border-[#5b8def] disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-xs font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#1e3a5f] dark:bg-[#3b6fd4] rounded-xl hover:bg-[#162c49] dark:hover:bg-[#315eb8] disabled:opacity-50 transition-colors"
          >
            {isSubmitting ? (
              <>
                <StellarProcessBadge size="sm" active />
                <span>Signing In...</span>
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </>
            )}
          </button>

          <div className="pt-3 mt-2 border-t border-stone-100 dark:border-[#242932] flex items-center justify-center gap-2 text-[11px] text-stone-500 dark:text-zinc-400">
            <StellarLogo
              variant="badge"
              className="w-5 h-5 rounded-full shrink-0 shadow-2xs"
            />
            <span>
              Powered by{' '}
              <strong className="font-semibold text-stone-700 dark:text-zinc-200">
                Stellar Exam Prep Team
              </strong>{' '}
              &bull; &copy; {new Date().getFullYear()}
            </span>
          </div>
        </form>
      </div>
    </div>
  );
};
