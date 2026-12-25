import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { ApiError, loginWithPasscode } from "../lib/api";

interface PasscodeGateProps {
  configured: boolean;
  onAuthenticated: () => void;
}

export function PasscodeGate({
  configured,
  onAuthenticated,
}: PasscodeGateProps) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim() || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      await loginWithPasscode(passcode);
      setPasscode("");
      onAuthenticated();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Authentication failed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="mx-auto mt-10 max-w-sm rounded-2xl border p-6 sm:mt-16 sm:p-7"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border)",
        boxShadow: "var(--card-shadow)",
      }}
    >
      <div
        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border"
        style={{
          backgroundColor: "var(--accent-soft)",
          borderColor: "color-mix(in srgb, var(--accent) 30%, transparent)",
          color: "var(--accent)",
        }}
      >
        <Lock className="h-4 w-4" />
      </div>

      <h1 className="mt-4 text-lg font-semibold tracking-[-0.02em]">
        Unlock workspace
      </h1>
      <p
        className="mt-1.5 text-xs leading-relaxed"
        style={{ color: "var(--text-secondary)" }}
      >
        Enter the owner passcode to upload or manage files. Direct share links
        remain accessible.
      </p>

      {!configured ? (
        <div
          className="mt-5 rounded-xl border p-3.5 text-xs"
          style={{
            borderColor: "var(--border-strong)",
            backgroundColor: "var(--bg-well)",
            color: "var(--text-secondary)",
          }}
        >
          <p className="font-medium" style={{ color: "var(--text-primary)" }}>
            OWNER_PASSCODE is not configured.
          </p>
          <p
            className="mt-1 font-mono text-[11px]"
            style={{ color: "var(--accent)" }}
          >
            npx wrangler secret put OWNER_PASSCODE
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label
              htmlFor="passcode"
              className="mb-1.5 block text-xs font-medium"
              style={{ color: "var(--text-secondary)" }}
            >
              Owner passcode
            </label>
            <input
              id="passcode"
              type="password"
              autoFocus
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Enter passcode"
              className="h-10 w-full rounded-lg border px-3 text-sm outline-none transition"
              style={{
                backgroundColor: "var(--bg-well)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          {error && (
            <p
              className="rounded-lg border px-3 py-2 text-xs"
              style={{
                backgroundColor: "var(--danger-soft)",
                borderColor: "var(--danger-border)",
                color: "var(--danger)",
              }}
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!passcode.trim() || submitting}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            style={{
              backgroundColor: "var(--cta-bg)",
              color: "var(--cta-fg)",
            }}
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Continue
          </button>
        </form>
      )}
    </div>
  );
}
