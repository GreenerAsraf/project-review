"use client";

import React from "react";
import { GitFork, Star, Code } from "lucide-react";

interface GitHubRepoBadgesProps {
  stars?: number | null;
  forks?: number | null;
  language?: string | null;
  description?: string | null;
  status?: string | null;
  compact?: boolean;
}

export function GitHubRepoBadges({
  stars,
  forks,
  language,
  description,
  status,
  compact = false,
}: GitHubRepoBadgesProps) {
  const hasMetadata =
    status === "OK" ||
    language ||
    typeof stars === "number" ||
    typeof forks === "number";

  if (!hasMetadata) return null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        {language && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800/90 text-slate-200 border border-white/10 font-medium">
            <Code className="w-3 h-3 text-cyan-400" />
            {language}
          </span>
        )}
        {typeof stars === "number" && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-300 border border-amber-500/20 font-medium">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            {stars}
          </span>
        )}
        {typeof forks === "number" && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-300 border border-blue-500/20 font-medium">
            <GitFork className="w-3 h-3 text-blue-400" />
            {forks}
          </span>
        )}
      </div>
      {!compact && description && (
        <p className="text-xs text-slate-400 line-clamp-2">{description}</p>
      )}
    </div>
  );
}
