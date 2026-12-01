import { prisma } from "./prisma";

export type GitHubSyncStatus =
  | "OK"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "UNAVAILABLE"
  | "NOT_GITHUB";

export interface GitHubMetadataResult {
  status: GitHubSyncStatus;
  stars: number | null;
  forks: number | null;
  language: string | null;
  description: string | null;
  updatedAt: Date | null;
  fetchedAt: Date;
}

const OK_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const ERROR_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const DEFAULT_TIMEOUT_MS = 4000;

const RESERVED_GITHUB_OWNERS = new Set([
  "about",
  "explore",
  "features",
  "issues",
  "login",
  "marketplace",
  "notifications",
  "orgs",
  "pricing",
  "pulls",
  "search",
  "settings",
  "signup",
  "topics",
]);

interface CacheEntry {
  result: GitHubMetadataResult;
  expiresAt: number;
}

const metadataCache = new Map<string, CacheEntry>();

export function clearGitHubMetadataCache(): void {
  metadataCache.clear();
}

/**
 * Strictly validates and parses a GitHub repository URL.
 * Only permits http(s)://github.com/<owner>/<repo> (or www.github.com).
 */
export function parseGitHubRepoUrl(
  rawUrl: string
): { owner: string; repo: string } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    const host = parsed.hostname.toLowerCase();
    if (host !== "github.com" && host !== "www.github.com") {
      return null;
    }

    if (parsed.username || parsed.password || parsed.port) {
      return null;
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length !== 2) {
      return null;
    }

    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/i, "");

    if (
      !owner ||
      !repo ||
      owner === "." ||
      owner === ".." ||
      repo === "." ||
      repo === ".." ||
      RESERVED_GITHUB_OWNERS.has(owner.toLowerCase())
    ) {
      return null;
    }

    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
      return null;
    }

    return { owner, repo };
  } catch {
    return null;
  }
}

export function isMetadataStale(fetchedAt?: Date | null, ttlMs = OK_CACHE_TTL_MS): boolean {
  if (!fetchedAt) return true;
  return Date.now() - fetchedAt.getTime() > ttlMs;
}

/**
 * Fetches GitHub repository metadata with in-memory TTL caching, timeout protection,
 * and graceful fallbacks for 404/private repos, rate limits (403/429), and timeouts.
 */
export async function fetchGitHubRepoMetadata(
  repoUrl: string,
  options?: { timeoutMs?: number; bypassCache?: boolean }
): Promise<GitHubMetadataResult> {
  const parsedRepo = parseGitHubRepoUrl(repoUrl);
  const now = new Date();

  if (!parsedRepo) {
    return {
      status: "NOT_GITHUB",
      stars: null,
      forks: null,
      language: null,
      description: null,
      updatedAt: null,
      fetchedAt: now,
    };
  }

  const cacheKey = `${parsedRepo.owner.toLowerCase()}/${parsedRepo.repo.toLowerCase()}`;
  if (!options?.bypassCache) {
    const cached = metadataCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }
  }

  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "ProjectPilot-App",
  };

  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsedRepo.owner)}/${encodeURIComponent(
        parsedRepo.repo
      )}`,
      {
        method: "GET",
        headers,
        signal: controller.signal,
      }
    );

    if (response.status === 404) {
      const notFoundResult: GitHubMetadataResult = {
        status: "NOT_FOUND",
        stars: null,
        forks: null,
        language: null,
        description: null,
        updatedAt: null,
        fetchedAt: new Date(),
      };
      metadataCache.set(cacheKey, {
        result: notFoundResult,
        expiresAt: Date.now() + ERROR_CACHE_TTL_MS,
      });
      return notFoundResult;
    }

    if (response.status === 403 || response.status === 429) {
      const rateLimitedResult: GitHubMetadataResult = {
        status: "RATE_LIMITED",
        stars: null,
        forks: null,
        language: null,
        description: null,
        updatedAt: null,
        fetchedAt: new Date(),
      };
      metadataCache.set(cacheKey, {
        result: rateLimitedResult,
        expiresAt: Date.now() + ERROR_CACHE_TTL_MS,
      });
      return rateLimitedResult;
    }

    if (!response.ok) {
      return {
        status: "UNAVAILABLE",
        stars: null,
        forks: null,
        language: null,
        description: null,
        updatedAt: null,
        fetchedAt: new Date(),
      };
    }

    const payload = (await response.json()) as {
      stargazers_count?: unknown;
      forks_count?: unknown;
      language?: unknown;
      description?: unknown;
      pushed_at?: unknown;
      updated_at?: unknown;
    };

    const rawUpdated =
      typeof payload.pushed_at === "string"
        ? payload.pushed_at
        : typeof payload.updated_at === "string"
        ? payload.updated_at
        : null;

    const updatedAt = rawUpdated ? new Date(rawUpdated) : null;
    const validUpdatedAt = updatedAt && !Number.isNaN(updatedAt.getTime()) ? updatedAt : null;

    const okResult: GitHubMetadataResult = {
      status: "OK",
      stars: typeof payload.stargazers_count === "number" ? payload.stargazers_count : 0,
      forks: typeof payload.forks_count === "number" ? payload.forks_count : 0,
      language: typeof payload.language === "string" ? payload.language : null,
      description:
        typeof payload.description === "string"
          ? payload.description.slice(0, 500)
          : null,
      updatedAt: validUpdatedAt,
      fetchedAt: new Date(),
    };

    metadataCache.set(cacheKey, {
      result: okResult,
      expiresAt: Date.now() + OK_CACHE_TTL_MS,
    });

    return okResult;
  } catch {
    return {
      status: "UNAVAILABLE",
      stars: null,
      forks: null,
      language: null,
      description: null,
      updatedAt: null,
      fetchedAt: new Date(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches GitHub metadata and persists it onto the Submission record.
 * Never throws so background enrichment remains non-blocking.
 */
export async function enrichSubmissionGitHubMetadata(
  submissionId: string,
  repoUrl: string,
  options?: { timeoutMs?: number; bypassCache?: boolean }
): Promise<GitHubMetadataResult> {
  const result = await fetchGitHubRepoMetadata(repoUrl, options);

  try {
    await prisma.submission.update({
      where: { id: submissionId },
      data: {
        githubStatus: result.status,
        githubFetchedAt: result.fetchedAt,
        ...(result.status === "OK"
          ? {
              githubStars: result.stars,
              githubForks: result.forks,
              githubLanguage: result.language,
              githubDescription: result.description,
              githubUpdatedAt: result.updatedAt,
            }
          : {}),
      },
    });
  } catch (err) {
    if (process.env.NODE_ENV !== "test") {
      console.warn(`GitHub enrichment update skipped for ${submissionId}:`, err);
    }
  }

  return result;
}

/**
 * Non-blocking async enrichment triggered after submission creation.
 */
export function scheduleGitHubEnrichment(submissionId: string, repoUrl: string): void {
  if (process.env.NODE_ENV === "test") {
    return;
  }
  void enrichSubmissionGitHubMetadata(submissionId, repoUrl).catch(() => undefined);
}
