import {
  clearGitHubMetadataCache,
  enrichSubmissionGitHubMetadata,
  fetchGitHubRepoMetadata,
  parseGitHubRepoUrl,
} from "../src/services/githubMetadata.service";
import { prisma } from "../src/services/prisma";

jest.mock("../src/services/prisma", () => ({
  prisma: {
    submission: {
      update: jest.fn(),
    },
  },
}));

describe("Task 13: GitHub Metadata Enrichment Service", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    clearGitHubMetadataCache();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  describe("parseGitHubRepoUrl", () => {
    it("parses valid github.com URLs and strips .git suffix", () => {
      expect(parseGitHubRepoUrl("https://github.com/vercel/next.js")).toEqual({
        owner: "vercel",
        repo: "next.js",
      });
      expect(parseGitHubRepoUrl("https://www.github.com/octocat/Hello-World.git/")).toEqual({
        owner: "octocat",
        repo: "Hello-World",
      });
    });

    it("rejects non-GitHub hosts, non-repo routes, and unsafe protocols", () => {
      expect(parseGitHubRepoUrl("https://gitlab.com/org/repo")).toBeNull();
      expect(parseGitHubRepoUrl("https://github.com.evil.com/org/repo")).toBeNull();
      expect(parseGitHubRepoUrl("https://github.com/settings/profile")).toBeNull();
      expect(parseGitHubRepoUrl("https://github.com/only-owner")).toBeNull();
      expect(parseGitHubRepoUrl("javascript:alert(1)")).toBeNull();
    });
  });

  describe("fetchGitHubRepoMetadata with mocked fetch", () => {
    it("returns OK metadata on 200 and caches subsequent lookups within TTL", async () => {
      const mockFetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          stargazers_count: 142,
          forks_count: 27,
          language: "TypeScript",
          description: "Student fullstack project",
          pushed_at: "2026-11-20T12:00:00Z",
        }),
      });
      global.fetch = mockFetch as unknown as typeof fetch;

      const first = await fetchGitHubRepoMetadata("https://github.com/alice/pilot-app");
      const second = await fetchGitHubRepoMetadata("https://github.com/alice/pilot-app");

      expect(first.status).toBe("OK");
      expect(first.stars).toBe(142);
      expect(first.forks).toBe(27);
      expect(first.language).toBe("TypeScript");
      expect(first.description).toBe("Student fullstack project");
      expect(first.updatedAt).toBeInstanceOf(Date);
      expect(second).toEqual(first);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("gracefully handles 404 / private repository without throwing", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }) as unknown as typeof fetch;

      const result = await fetchGitHubRepoMetadata("https://github.com/alice/private-repo");
      expect(result.status).toBe("NOT_FOUND");
      expect(result.stars).toBeNull();
    });

    it("gracefully handles 403 / rate-limited responses without throwing", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 403,
      }) as unknown as typeof fetch;

      const result = await fetchGitHubRepoMetadata("https://github.com/alice/rate-limited");
      expect(result.status).toBe("RATE_LIMITED");
      expect(result.stars).toBeNull();
    });

    it("gracefully handles request timeouts and aborts", async () => {
      global.fetch = jest.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              const abortErr = new Error("Aborted");
              abortErr.name = "AbortError";
              reject(abortErr);
            });
          })
      ) as unknown as typeof fetch;

      const result = await fetchGitHubRepoMetadata("https://github.com/alice/slow-repo", {
        timeoutMs: 25,
      });

      expect(result.status).toBe("UNAVAILABLE");
      expect(result.stars).toBeNull();
    });

    it("returns NOT_GITHUB without calling fetch for non-GitHub URLs", async () => {
      const mockFetch = jest.fn();
      global.fetch = mockFetch as unknown as typeof fetch;

      const result = await fetchGitHubRepoMetadata("https://bitbucket.org/alice/repo");
      expect(result.status).toBe("NOT_GITHUB");
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe("enrichSubmissionGitHubMetadata", () => {
    it("persists fetched GitHub metadata onto the Submission record", async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          stargazers_count: 88,
          forks_count: 11,
          language: "Python",
          description: "ML API",
          pushed_at: "2026-11-28T08:30:00Z",
        }),
      }) as unknown as typeof fetch;
      (prisma.submission.update as jest.Mock).mockResolvedValue({ id: "sub-1" });

      const result = await enrichSubmissionGitHubMetadata(
        "sub-1",
        "https://github.com/alice/ml-api"
      );

      expect(result.status).toBe("OK");
      expect(prisma.submission.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "sub-1" },
          data: expect.objectContaining({
            githubStatus: "OK",
            githubStars: 88,
            githubForks: 11,
            githubLanguage: "Python",
            githubDescription: "ML API",
          }),
        })
      );
    });
  });
});
