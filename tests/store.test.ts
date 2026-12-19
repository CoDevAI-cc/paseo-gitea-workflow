import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { rm, writeFile } from "node:fs/promises";
import { IssueRunIndexStore } from "../server/store.js";

describe("IssueRunIndexStore", () => {
  let testFilePath: string;
  let store: IssueRunIndexStore;

  beforeEach(() => {
    testFilePath = join(tmpdir(), `test-issue-index-${Date.now()}-${Math.random()}.json`);
    store = new IssueRunIndexStore(testFilePath);
  });

  afterEach(async () => {
    await rm(testFilePath, { force: true });
  });

  it("records run for issue and detects active run", async () => {
    expect(await store.hasActiveRunForIssue("proj-1", "org", "repo", 42)).toBe(false);

    await store.recordRun({
      projectId: "proj-1",
      repoOwner: "org",
      repoName: "repo",
      issueNumber: 42,
      runId: "run-gitea-42",
    });

    expect(await store.hasActiveRunForIssue("proj-1", "org", "repo", 42)).toBe(true);
    expect(await store.getRunIdForIssue("proj-1", "org", "repo", 42)).toBe("run-gitea-42");
  });

  it("lists entries by project", async () => {
    await store.recordRun({
      projectId: "proj-1",
      repoOwner: "org",
      repoName: "repo",
      issueNumber: 1,
      runId: "run-1",
    });
    await store.recordRun({
      projectId: "proj-2",
      repoOwner: "org",
      repoName: "other",
      issueNumber: 2,
      runId: "run-2",
    });

    const all = await store.listEntries();
    expect(all).toHaveLength(2);

    const proj1 = await store.listEntries("proj-1");
    expect(proj1).toHaveLength(1);
    expect(proj1[0].runId).toBe("run-1");
  });

  it("rebuilds index from workflow runs list", async () => {
    const runs = [
      {
        id: "run-rebuilt-100",
        projectId: "proj-1",
        runInput: {
          repoOwner: "org",
          repoName: "repo",
          issueNumber: 100,
        },
      },
    ];

    await store.rebuildFromRuns(runs);

    expect(await store.hasActiveRunForIssue("proj-1", "org", "repo", 100)).toBe(true);
    expect(await store.getRunIdForIssue("proj-1", "org", "repo", 100)).toBe("run-rebuilt-100");
  });

  it("records and retrieves issueBody along with issueTitle", async () => {
    await store.recordRun({
      projectId: "proj-1",
      repoOwner: "org",
      repoName: "repo",
      issueNumber: 393,
      issueTitle: "Warning: Setting NODE_TLS_REJECT_UNAUTHORIZED",
      issueBody: "Stack trace: error in node fetch with self-signed certificate",
      runId: "run-393",
    });

    const entry = await store.getEntryByRunId("run-393");
    expect(entry).not.toBeNull();
    expect(entry?.issueTitle).toBe("Warning: Setting NODE_TLS_REJECT_UNAUTHORIZED");
    expect(entry?.issueBody).toBe("Stack trace: error in node fetch with self-signed certificate");
  });

  it("loads surviving entries and strips unrecognized legacy identitySource values per row", async () => {
    await writeFile(
      testFilePath,
      JSON.stringify([
        {
          id: "proj-1::org/repo#1",
          projectId: "proj-1",
          repoOwner: "org",
          repoName: "repo",
          issueNumber: 1,
          runId: "run-legacy",
          identitySource: "legacy-cli",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "proj-1::org/repo#2",
          projectId: "proj-1",
          repoOwner: "org",
          repoName: "repo",
          issueNumber: 2,
          runId: "run-gt",
          identitySource: "gt",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ]),
      "utf8",
    );

    const legacyEntry = await store.getEntryByRunId("run-legacy");
    expect(legacyEntry).not.toBeNull();
    expect(legacyEntry?.issueNumber).toBe(1);
    expect(legacyEntry?.identitySource).toBeUndefined();

    const gtEntry = await store.getEntryByRunId("run-gt");
    expect(gtEntry).not.toBeNull();
    expect(gtEntry?.identitySource).toBe("gt");
  });
});
