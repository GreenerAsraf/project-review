"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { NavigationBar } from "@/components/NavigationBar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { verifyEmail, resendVerification } from "@/lib/api";
import { CheckCircle2, AlertCircle, Loader2, Mail } from "lucide-react";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [status, setStatus] = useState<"idle" | "verifying" | "success" | "error">(
    token ? "verifying" : "idle"
  );
  const [message, setMessage] = useState("");
  const [resendEmail, setResendEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  useEffect(() => {
    if (!token) return;
    let active = true;
    verifyEmail(token)
      .then((res) => {
        if (!active) return;
        setStatus("success");
        setMessage(res.message);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "Verification failed.");
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resendEmail.trim()) return;
    setResending(true);
    try {
      const res = await resendVerification(resendEmail.trim());
      setResendMessage(res.message);
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="w-full max-w-md bg-slate-900/70 border border-white/15 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Email Verification</h1>
        <p className="text-sm text-slate-400 mt-1">
          Confirm your ProjectPilot email address.
        </p>
      </div>

      {status === "verifying" && (
        <div className="flex items-center gap-3 text-sm text-slate-300 py-4">
          <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
          <span>Verifying your email token...</span>
        </div>
      )}

      {status === "success" && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-200 space-y-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <p>{message}</p>
          </div>
          <Link href="/login" className="block">
            <Button className="w-full bg-blue-600 hover:bg-blue-500 cursor-pointer">
              Continue to Sign In
            </Button>
          </Link>
        </div>
      )}

      {status === "error" && (
        <div className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/30 text-sm text-rose-200 flex items-start gap-2.5">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <p>{message}</p>
        </div>
      )}

      {(status === "idle" || status === "error") && (
        <form onSubmit={handleResend} className="space-y-3 pt-2 border-t border-white/10">
          <p className="text-xs text-slate-400">Need a new verification link?</p>
          <div className="relative">
            <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            <Input
              type="email"
              value={resendEmail}
              onChange={(e) => setResendEmail(e.target.value)}
              placeholder="Enter your email address"
              className="pl-10 h-11 bg-slate-950/70 border-white/20 text-white"
            />
          </div>
          <Button
            type="submit"
            disabled={resending}
            variant="outline"
            className="w-full border-white/20 text-white hover:bg-white/10 cursor-pointer"
          >
            {resending ? "Sending..." : "Resend Verification Email"}
          </Button>
          {resendMessage && (
            <p className="text-xs text-emerald-300">{resendMessage}</p>
          )}
        </form>
      )}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      <NavigationBar variant="dark" subtitle="Verify Email" showUserMenu={false} />
      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <Suspense fallback={<div className="text-slate-400 text-sm">Loading...</div>}>
          <VerifyEmailContent />
        </Suspense>
      </main>
    </div>
  );
}
