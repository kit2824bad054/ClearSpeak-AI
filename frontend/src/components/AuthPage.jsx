import { motion } from "framer-motion";
import {
  AudioLines,
  CheckCircle2,
  Eye,
  EyeOff,
  Gauge,
  Loader2,
  Mic,
  Moon,
  ShieldCheck,
  Sparkles,
  Sun,
} from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

const HERO_BARS = [24, 46, 72, 54, 88, 66, 94, 52, 78, 86, 44, 68, 92, 60, 48, 74, 38, 28];

export default function AuthPage({ isDark, onToggleTheme }) {
  const [mode, setMode] = useState("login"); // "login" | "signup"
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState("");

  const {
    apiBaseUrl,
    isAuthenticated,
    login,
    sessionMessage,
    clearSessionMessage,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from?.pathname || "/";

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    defaultValues: {
      name: "",
      email: "",
      password: "",
    },
  });

  if (isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  const isSignup = mode === "signup";

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setServerError("");
    setShowPassword(false);
    clearSessionMessage();
    reset();
  };

  const onSubmit = async (values) => {
    setServerError("");
    clearSessionMessage();

    const endpoint = isSignup ? "/auth/signup" : "/auth/login";
    const payload = isSignup
      ? {
          name: values.name.trim(),
          email: values.email.trim(),
          password: values.password,
        }
      : {
          email: values.email.trim(),
          password: values.password,
        };

    try {
      const response = await fetch(`${apiBaseUrl}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.detail ||
            (isSignup ? "Could not create account." : "Could not log in.")
        );
      }

      login(data.access_token, data.user);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setServerError(
        err.message ||
          "Could not reach the server. Make sure the FastAPI backend is running."
      );
    }
  };

  const ringRadius = 32;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const previewOffset = ringCircumference * (1 - 0.88);

  return (
    <div className="studio-mesh-bg min-h-screen bg-slate-50 text-slate-900 transition-colors duration-300 dark:bg-[#070b14] dark:text-slate-100">
      {/* Top Navbar */}
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="bg-brand-gradient flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-md shadow-indigo-600/25">
            <AudioLines className="h-5 w-5" />
          </div>
          <div>
            <span className="block text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              ClearSpeak AI
            </span>
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Voice Clarity &amp; Pace Studio
            </span>
          </div>
        </div>

        {onToggleTheme && (
          <Button
            variant="outline"
            size="sm"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="gap-1.5 rounded-full px-3.5"
          >
            {isDark ? (
              <Sun className="h-3.5 w-3.5 text-amber-400" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-indigo-600" />
            )}
            <span>{isDark ? "Light Mode" : "Dark Mode"}</span>
          </Button>
        )}
      </header>

      {/* Main Hero + Auth Split */}
      <main className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-10 px-4 pt-2 pb-14 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:pt-8">
        {/* Landing Hero Section */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-7 lg:col-span-7"
        >
          <div className="space-y-4">
            <Badge variant="brand" className="px-3 py-1 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              Speech Analytics &amp; AI Coaching
            </Badge>

            <h1 className="text-3xl leading-[1.12] font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
              Speak with{" "}
              <span className="text-brand-gradient">measurable clarity</span>,
              not guesswork.
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
              Record interviews, presentations, or self-introductions in your
              browser. ClearSpeak AI tracks your pace (130–160 WPM), catches
              filler words with timestamps, monitors volume steadiness, and coaches
              you with personalized drills.
            </p>
          </div>

          {/* Interactive-style Product Preview Bento Card */}
          <Card className="overflow-hidden border-slate-200/80 bg-white/85 p-5 sm:p-6 dark:border-slate-800/90 dark:bg-slate-900/75">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              {/* Mini Circular Clarity Gauge Preview */}
              <div className="flex items-center gap-4">
                <div className="relative h-20 w-20 shrink-0">
                  <svg className="h-full w-full -rotate-90" viewBox="0 0 80 80">
                    <defs>
                      <linearGradient id="heroGaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#4f46e5" />
                        <stop offset="100%" stopColor="#14b8a6" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="40"
                      cy="40"
                      r={ringRadius}
                      fill="none"
                      strokeWidth="7"
                      className="stroke-slate-200/90 dark:stroke-slate-800"
                    />
                    <motion.circle
                      cx="40"
                      cy="40"
                      r={ringRadius}
                      fill="none"
                      stroke="url(#heroGaugeGrad)"
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      initial={{ strokeDashoffset: ringCircumference }}
                      animate={{ strokeDashoffset: previewOffset }}
                      transition={{ duration: 1.1, delay: 0.2, ease: "easeOut" }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-lg font-extrabold text-slate-900 dark:text-white">
                      88
                    </span>
                    <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
                      Clarity
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="success">144 WPM · On Target</Badge>
                    <Badge variant="teal">94% Steady</Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Live sample session · Self-introduction
                  </p>
                </div>
              </div>

              {/* Mini Animated Waveform Bars */}
              <div className="flex h-12 items-center gap-1 rounded-xl border border-slate-200/70 bg-slate-50/90 px-3 dark:border-slate-800 dark:bg-slate-950/60">
                {HERO_BARS.map((height, idx) => (
                  <motion.span
                    key={idx}
                    className="w-1 rounded-full bg-gradient-to-t from-indigo-500 to-teal-400"
                    animate={{
                      height: [`${Math.max(20, height * 0.45)}%`, `${height}%`, `${Math.max(22, height * 0.5)}%`],
                    }}
                    transition={{
                      duration: 1.6 + (idx % 5) * 0.25,
                      repeat: Infinity,
                      ease: "easeInOut",
                      delay: idx * 0.05,
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Sample Transcript Strip */}
            <div className="mt-4 rounded-xl border border-slate-200/70 bg-slate-50/90 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-950/55 dark:text-slate-300">
              &ldquo;Hello everyone, today I&apos;d{" "}
              <mark className="rounded bg-amber-100 px-1 py-0.5 font-medium text-amber-900 dark:bg-amber-950/80 dark:text-amber-200">
                like
              </mark>{" "}
              to share how we reduced onboarding latency by 40% without adding
              extra{" "}
              <mark className="rounded bg-rose-100 px-1 py-0.5 font-medium text-rose-800 dark:bg-rose-950/80 dark:text-rose-200">
                um
              </mark>{" "}
              manual steps.&rdquo;
            </div>
          </Card>

          {/* Compact Feature Pillars */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/75 bg-white/70 p-3 dark:border-slate-800/80 dark:bg-slate-900/50">
              <Mic className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Live Audio Studio
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Real-time waveform &amp; quietness alerts
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/75 bg-white/70 p-3 dark:border-slate-800/80 dark:bg-slate-900/50">
              <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  100-Point Clarity
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Pace, fillers, pauses &amp; PDF reports
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/75 bg-white/70 p-3 dark:border-slate-800/80 dark:bg-slate-900/50">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-teal-400" />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Private by Design
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Scores saved; audio files auto-deleted
                </p>
              </div>
            </div>
          </div>
        </motion.section>

        {/* Right Side: Login / Sign Up Card */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-5"
        >
          <Card className="p-6 sm:p-8">
            {/* Login / Sign Up Toggle */}
            <div className="mb-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm font-semibold dark:bg-slate-800/90">
              <button
                type="button"
                onClick={() => switchMode("login")}
                disabled={isSubmitting}
                className={`rounded-lg py-2 transition-all ${
                  !isSignup
                    ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-teal-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => switchMode("signup")}
                disabled={isSubmitting}
                className={`rounded-lg py-2 transition-all ${
                  isSignup
                    ? "bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-teal-300"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Sign Up
              </button>
            </div>

            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {isSignup ? "Create your free studio account" : "Welcome back"}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isSignup
                ? "Track your speaking clarity scores, goals, and daily streaks."
                : "Sign in to open Practice Studio, History, and your AI Coach."}
            </p>

            {/* Session Expired Notice */}
            {sessionMessage && !serverError && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
                {sessionMessage}
              </div>
            )}

            {/* Server / Auth Error */}
            {serverError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {serverError}
              </div>
            )}

            <form
              onSubmit={handleSubmit(onSubmit)}
              noValidate
              className="mt-5 space-y-4"
            >
              {isSignup && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    placeholder="Enter your name"
                    disabled={isSubmitting}
                    {...register("name", {
                      required: "Name is required.",
                      validate: (val) =>
                        val.trim().length >= 2 ||
                        "Name must be at least 2 characters.",
                    })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-teal-400 dark:focus:bg-slate-800"
                  />
                  {errors.name && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {errors.name.message}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  disabled={isSubmitting}
                  {...register("email", {
                    required: "Email is required.",
                    pattern: {
                      value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                      message: "Please enter a valid email address.",
                    },
                  })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-teal-400 dark:focus:bg-slate-800"
                />
                {errors.email && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.email.message}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={isSignup ? "new-password" : "current-password"}
                    placeholder={
                      isSignup ? "At least 8 characters" : "Enter your password"
                    }
                    disabled={isSubmitting}
                    {...register("password", {
                      required: "Password is required.",
                      ...(isSignup
                        ? {
                            minLength: {
                              value: 8,
                              message:
                                "Password must be at least 8 characters long.",
                            },
                            validate: (val) =>
                              new TextEncoder().encode(val).length <= 72 ||
                              "Password cannot exceed 72 bytes.",
                          }
                        : {}),
                    })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pr-11 pl-3.5 text-sm text-slate-900 transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-teal-400 dark:focus:bg-slate-800"
                  />

                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.password.message}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                size="lg"
                disabled={isSubmitting}
                className="w-full"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  {isSubmitting
                    ? isSignup
                      ? "Creating account..."
                      : "Signing in..."
                    : isSignup
                    ? "Create Account"
                    : "Enter Studio"}
                </span>
              </Button>
            </form>

            <div className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Audio recordings are deleted immediately after analysis</span>
            </div>

            <p className="mt-4 text-center text-xs text-slate-500 dark:text-slate-400">
              {isSignup ? "Already have an account?" : "New to ClearSpeak AI?"}{" "}
              <button
                type="button"
                onClick={() => switchMode(isSignup ? "login" : "signup")}
                disabled={isSubmitting}
                className="font-semibold text-indigo-600 hover:underline dark:text-teal-400"
              >
                {isSignup ? "Log In" : "Sign Up"}
              </button>
            </p>
          </Card>
        </motion.section>
      </main>
    </div>
  );
}
