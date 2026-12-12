"use client";

import { useActionState, useState } from "react";
import {
  adminForgotPassword,
  adminLogin,
  type ForgotState,
} from "./actions";
import { getAdminBrowserClient } from "@/lib/supabase/client";
import styles from "./page.module.css";

const INITIAL_LOGIN: { error: string | null } = { error: null };
const INITIAL_FORGOT: ForgotState = { status: "idle", message: null };

type LoginFormProps = {
  redirectTo?: string;
  googleError?: string | null;
};

export default function LoginForm({
  redirectTo = "/admin",
  googleError: initialGoogleError = null,
}: LoginFormProps) {
  const [loginState, loginAction, isSubmitting] = useActionState(
    adminLogin,
    INITIAL_LOGIN
  );
  const [forgotState, forgotAction, isForgotSending] = useActionState(
    adminForgotPassword,
    INITIAL_FORGOT
  );
  const [showForgot, setShowForgot] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(initialGoogleError);

  async function handleGoogleSignIn() {
    setGoogleError(null);
    setIsGoogleLoading(true);

    try {
      const supabase = getAdminBrowserClient();
      const callbackUrl = new URL("/auth/callback", window.location.origin);
      callbackUrl.searchParams.set("area", "admin");
      callbackUrl.searchParams.set("next", redirectTo);

      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: callbackUrl.toString(),
          queryParams: {
            prompt: "select_account",
          },
        },
      });

      if (error) throw error;
    } catch (error) {
      console.error("[auth] administrator Google sign-in failed:", error);
      setGoogleError(
        "Google sign-in is currently unavailable. Please try again or use your administrator email and password."
      );
      setIsGoogleLoading(false);
    }
  }

  return (
    <>
      <form action={loginAction} noValidate className={styles.form}>
        <input type="hidden" name="redirectTo" value={redirectTo} />
        <div className={styles.field}>
          <label htmlFor="email" className={styles.label}>
            Email Address:
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            placeholder="Email Address"
            required
            className={styles.input}
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="password" className={styles.label}>
            Password:
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="Password"
            required
            minLength={8}
            className={styles.input}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </div>

        {loginState.error ? (
          <p role="alert" className={styles.error}>
            {loginState.error}
          </p>
        ) : null}

        <button
          type="submit"
          className={styles.button}
          disabled={isSubmitting || isGoogleLoading}
        >
          {isSubmitting ? "Signing in…" : "Sign In"}
        </button>
      </form>

      <div className={styles.forgotArea}>
        {showForgot ? (
          <form action={forgotAction} className={styles.forgotForm}>
            <label htmlFor="forgot-email" className={styles.forgotLabel}>
              Reset password for your account email:
            </label>
            <div className={styles.forgotRow}>
              <input
                id="forgot-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                className={styles.input}
                value={forgotEmail}
                onChange={(event) => setForgotEmail(event.target.value)}
              />
              <button
                type="submit"
                className={styles.forgotButton}
                disabled={isForgotSending}
              >
                {isForgotSending ? "Sending…" : "Send link"}
              </button>
            </div>
            {forgotState.message ? (
              <p
                role={forgotState.status === "error" ? "alert" : "status"}
                className={
                  forgotState.status === "error"
                    ? styles.error
                    : styles.forgotSuccess
                }
              >
                {forgotState.message}
              </p>
            ) : null}
          </form>
        ) : (
          <button
            type="button"
            className={styles.forgotLink}
            onClick={() => setShowForgot(true)}
          >
            Forgot password?
          </button>
        )}
      </div>
      <div className={styles.oauthDivider} aria-label="Or sign in with email and password">
        <span>OR</span>
      </div>

      {googleError ? (
        <p role="alert" className={styles.error}>
          {googleError}
        </p>
      ) : null}

      <button
        type="button"
        className={styles.googleButton}
        onClick={handleGoogleSignIn}
        disabled={isGoogleLoading || isSubmitting}
      >
        <span className={styles.googleButtonLabel}>
          {isGoogleLoading ? "Connecting to Google…" : "Sign in with Google"}
        </span>
        <svg
          className={styles.googleIcon}
          viewBox="0 0 48 48"
          aria-hidden="true"
          focusable="false"
        >
          <path
            fill="#4285F4"
            d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11.1c-.5 2.5-1.9 4.7-4 6.1l6.5 5.1c3.8-3.5 6-8.7 6-14.9z"
          />
          <path
            fill="#34A853"
            d="M24 44c5.5 0 10.2-1.8 13.6-4.9l-6.5-5.1c-1.8 1.2-4.1 2-7.1 2-5.4 0-10-3.6-11.6-8.4l-6.7 5.2C9.1 39.4 16 44 24 44z"
          />
          <path
            fill="#FBBC05"
            d="M12.4 27.6c-.4-1.1-.6-2.3-.6-3.6s.2-2.5.6-3.6l-6.7-5.2C4.6 18 3.8 20.9 3.8 24s.8 6 1.9 8.8l6.7-5.2z"
          />
          <path
            fill="#EA4335"
            d="M24 11.4c3 0 5.7 1 7.8 3.1l5.8-5.8C34.2 5.4 29.5 3 24 3 16 3 9.1 7.6 5.7 15.2l6.7 5.2c1.6-4.8 6.2-9 11.6-9z"
          />
        </svg>
      </button>

    </>
  );
}
