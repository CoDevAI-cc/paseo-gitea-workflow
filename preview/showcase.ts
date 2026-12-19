import type {
  GiteaIdentitySummary,
  GiteaProjectDiagnostic,
  GiteaWorkflowTask,
  WorkflowHarnessExecutionInfo,
} from "../shared/types.js";
import {
  SHOWCASE_SCREENSHOT_DESKTOP_DATA_URI,
  SHOWCASE_SCREENSHOT_MOBILE_DATA_URI,
} from "./showcase-datauri.js";

/**
 * Fictional Acme Corp fixtures for the `npm run preview` showcase sandbox.
 * Every repo, host, member, URL, token, and screenshot below is invented so
 * docs and marketplace media stay sanitized; never capture real workspaces,
 * private repositories, or credentials.
 */

export const SHOWCASE_PROJECT_ID = "proj-storefront";
export const SHOWCASE_WORKSPACE_ID = "ws-storefront-checkout";

const HARNESS_IMPLEMENTER: WorkflowHarnessExecutionInfo = {
  enabled: true,
  mode: "auto",
  role: "implementer",
  tier: "tier-2",
  phase: "code",
  provider: "claude",
  model: "claude-sonnet-4-5",
  lazyToolSlice: "edit+test",
  agentTeamPreset: "issue-to-pr",
};

const HARNESS_PLANNER: WorkflowHarnessExecutionInfo = {
  enabled: true,
  mode: "auto",
  role: "planner",
  tier: "tier-3",
  phase: "plan",
  provider: "codex",
  model: "gpt-5.4",
  thinkingOptionId: "high",
  agentTeamPreset: "issue-to-pr",
};

const HARNESS_STATIC: WorkflowHarnessExecutionInfo = {
  enabled: false,
  mode: "disabled",
  role: "static",
  tier: "tier-1",
  phase: "git",
  provider: "claude",
  model: "claude-haiku-4-5",
};

export const SHOWCASE_WORKSPACE = {
  id: SHOWCASE_WORKSPACE_ID,
  projectId: SHOWCASE_PROJECT_ID,
  title: "storefront · promo-code redemption",
  hostId: "mac-studio-01",
};

export const SHOWCASE_RUNS = [
  {
    projectId: SHOWCASE_PROJECT_ID,
    workspaceId: SHOWCASE_WORKSPACE_ID,
    runId: "run-promo-482",
    workflowId: "wf-grill-482",
    name: "grill_plan · #482 Promo-code redemption",
    sourcePreset: "grill_plan",
    definitionRevision: "rev-14",
    definitionHash: "sha256:9c41f2",
    status: "waiting_approval",
    currentStepId: "clarify_scope",
    executionRisk: "workspace_write",
    createdAt: "2026-11-30T09:12:04.000Z",
    updatedAt: "2026-11-30T09:31:47.000Z",
    completedAt: null,
    pendingInteraction: {
      id: "int-482-1",
      interactionId: "int-482-1",
      runId: "run-promo-482",
      stepId: "clarify_scope",
      status: "pending",
      question:
        "Should promo codes stack with member pricing, or apply to the pre-discount total only?",
      requestedAt: "2026-11-30T09:31:40.000Z",
    },
  },
  {
    projectId: SHOWCASE_PROJECT_ID,
    workspaceId: SHOWCASE_WORKSPACE_ID,
    runId: "run-rounding-479",
    workflowId: "wf-direct-479",
    name: "direct_pr · #479 Fix cart rounding drift",
    sourcePreset: "direct_pr",
    definitionRevision: "rev-14",
    definitionHash: "sha256:55ae10",
    status: "running",
    currentStepId: "implement_changes",
    executionRisk: "workspace_write",
    createdAt: "2026-11-30T08:02:19.000Z",
    updatedAt: "2026-11-30T08:26:03.000Z",
    completedAt: null,
    pendingInteraction: null,
  },
  {
    projectId: SHOWCASE_PROJECT_ID,
    workspaceId: SHOWCASE_WORKSPACE_ID,
    runId: "run-image-471",
    workflowId: "wf-direct-471",
    name: "direct_pr · #471 Product image pipeline",
    sourcePreset: "direct_pr",
    definitionRevision: "rev-13",
    definitionHash: "sha256:c07d44",
    status: "succeeded",
    currentStepId: null,
    executionRisk: "external_side_effect",
    createdAt: "2026-11-29T15:40:51.000Z",
    updatedAt: "2026-11-29T16:22:08.000Z",
    completedAt: "2026-11-29T16:22:08.000Z",
    pendingInteraction: null,
  },
  {
    projectId: SHOWCASE_PROJECT_ID,
    workspaceId: SHOWCASE_WORKSPACE_ID,
    runId: "run-e2e-488",
    workflowId: "wf-direct-488",
    name: "direct_pr · #488 Stabilize checkout e2e",
    sourcePreset: "direct_pr",
    definitionRevision: "rev-14",
    definitionHash: "sha256:55ae10",
    status: "failed",
    currentStepId: "implement_changes",
    executionRisk: "workspace_write",
    createdAt: "2026-11-30T06:55:33.000Z",
    updatedAt: "2026-11-30T07:47:26.000Z",
    completedAt: "2026-11-30T07:47:26.000Z",
    pendingInteraction: null,
  },
] as const;

export const SHOWCASE_RUN_DETAILS: Record<
  string,
  {
    runId: string;
    run: (typeof SHOWCASE_RUNS)[number] & {
      stepAttempts: Array<Record<string, unknown>>;
      interactions?: Array<Record<string, unknown>>;
    };
  }
> = {
  "run-promo-482": {
    runId: "run-promo-482",
    run: {
      ...SHOWCASE_RUNS[0],
      stepAttempts: [
        {
          stepId: "fetch_issue_context",
          attempt: 1,
          status: "succeeded",
          startedAt: "2026-11-30T09:12:10.000Z",
          completedAt: "2026-11-30T09:12:48.000Z",
          skipReason: null,
          failureReason: null,
          agentId: null,
          summary: "Loaded issue #482 plus the two linked pricing discussions.",
          harness: HARNESS_STATIC,
        },
        {
          stepId: "clarify_scope",
          attempt: 1,
          status: "waiting_approval",
          startedAt: "2026-11-30T09:13:02.000Z",
          completedAt: null,
          skipReason: null,
          failureReason: null,
          agentId: "agent-codex-31",
          summary:
            "Drafted plan v1: apply promo before member pricing; awaiting stakeholder sign-off.",
          harness: HARNESS_PLANNER,
        },
        {
          stepId: "implement_changes",
          attempt: 1,
          status: "pending",
          startedAt: null,
          completedAt: null,
          skipReason: null,
          failureReason: null,
          harness: HARNESS_IMPLEMENTER,
        },
        {
          stepId: "quality_gate",
          attempt: 1,
          status: "pending",
          startedAt: null,
          completedAt: null,
          skipReason: null,
          failureReason: null,
          harness: HARNESS_STATIC,
        },
      ],
      interactions: [
        {
          id: "int-482-1",
          interactionId: "int-482-1",
          runId: "run-promo-482",
          stepId: "clarify_scope",
          status: "pending",
          question:
            "Should promo codes stack with member pricing, or apply to the pre-discount total only?",
          requestedAt: "2026-11-30T09:31:40.000Z",
        },
      ],
    },
  },
  "run-rounding-479": {
    runId: "run-rounding-479",
    run: {
      ...SHOWCASE_RUNS[1],
      stepAttempts: [
        {
          stepId: "fetch_issue_context",
          attempt: 1,
          status: "succeeded",
          startedAt: "2026-11-30T08:02:25.000Z",
          completedAt: "2026-11-30T08:02:51.000Z",
          skipReason: null,
          failureReason: null,
          summary: "Reproduced the 1-cent drift with the fixture cart suite.",
          harness: HARNESS_STATIC,
        },
        {
          stepId: "implement_changes",
          attempt: 2,
          status: "running",
          startedAt: "2026-11-30T08:18:12.000Z",
          completedAt: null,
          skipReason: null,
          failureReason: null,
          agentId: "agent-claude-77",
          summary: "Patching src/cart/money.ts to round per line item.",
          harness: HARNESS_IMPLEMENTER,
        },
        {
          stepId: "quality_gate",
          attempt: 1,
          status: "pending",
          startedAt: null,
          completedAt: null,
          skipReason: null,
          failureReason: null,
          harness: HARNESS_STATIC,
        },
      ],
    },
  },
  "run-image-471": {
    runId: "run-image-471",
    run: {
      ...SHOWCASE_RUNS[2],
      stepAttempts: [
        {
          stepId: "fetch_issue_context",
          attempt: 1,
          status: "succeeded",
          startedAt: "2026-11-29T15:41:02.000Z",
          completedAt: "2026-11-29T15:41:36.000Z",
          skipReason: null,
          failureReason: null,
          summary: "Collected CDN config and sharp usage across apps/web.",
          harness: HARNESS_STATIC,
        },
        {
          stepId: "implement_changes",
          attempt: 1,
          status: "succeeded",
          startedAt: "2026-11-29T15:42:00.000Z",
          completedAt: "2026-11-29T15:58:44.000Z",
          skipReason: null,
          failureReason: null,
          agentId: "agent-claude-64",
          summary: "Added AVIF pipeline behind the images.feature flag.",
          harness: HARNESS_IMPLEMENTER,
        },
        {
          stepId: "quality_gate",
          attempt: 1,
          status: "succeeded",
          startedAt: "2026-11-29T15:59:02.000Z",
          completedAt: "2026-11-29T16:07:37.000Z",
          skipReason: null,
          failureReason: null,
          summary: "typecheck + vitest green (243 passed).",
          harness: HARNESS_STATIC,
        },
        {
          stepId: "deliver_pr",
          attempt: 1,
          status: "succeeded",
          startedAt: "2026-11-29T16:08:00.000Z",
          completedAt: "2026-11-29T16:22:08.000Z",
          skipReason: null,
          failureReason: null,
          summary: "Opened acme/storefront!512.",
          harness: HARNESS_STATIC,
        },
      ],
    },
  },
  "run-e2e-488": {
    runId: "run-e2e-488",
    run: {
      ...SHOWCASE_RUNS[3],
      stepAttempts: [
        {
          stepId: "fetch_issue_context",
          attempt: 1,
          status: "succeeded",
          startedAt: "2026-11-30T06:55:40.000Z",
          completedAt: "2026-11-30T06:56:09.000Z",
          skipReason: null,
          failureReason: null,
          summary: "Isolated the flaky step: guest checkout address autofill.",
          harness: HARNESS_STATIC,
        },
        {
          stepId: "implement_changes",
          attempt: 3,
          status: "failed",
          startedAt: "2026-11-30T07:31:12.000Z",
          completedAt: "2026-11-30T07:47:26.000Z",
          skipReason: null,
          failureReason:
            "typecheck failed: 3 errors in src/cart/promo.ts (repair cycle 3/3 exhausted)",
          agentId: "agent-claude-71",
          summary: null,
          harness: HARNESS_IMPLEMENTER,
        },
        {
          stepId: "quality_gate",
          attempt: 1,
          status: "skipped",
          startedAt: null,
          completedAt: "2026-11-30T07:47:26.000Z",
          skipReason: "Upstream step failed",
          failureReason: null,
          harness: HARNESS_STATIC,
        },
      ],
    },
  },
};

export const SHOWCASE_APPROVALS: Record<
  string,
  Array<{
    projectId: string;
    workspaceId: string;
    approvalId: string;
    runId: string;
    stepId: string;
    status: "pending" | "approved" | "denied" | "expired";
    action: string;
    target: string;
    policyReason: string;
    createdAt: string;
    decidedAt: string | null;
    reason: string | null;
  }>
> = {
  "run-promo-482": [
    {
      projectId: SHOWCASE_PROJECT_ID,
      workspaceId: SHOWCASE_WORKSPACE_ID,
      approvalId: "appr-482-1",
      runId: "run-promo-482",
      stepId: "clarify_scope",
      status: "pending",
      action: "resume_run",
      target: "run-promo-482",
      policyReason: "grill_plan gate: plan approval required before code changes",
      createdAt: "2026-11-30T09:31:47.000Z",
      decidedAt: null,
      reason: null,
    },
  ],
};

export const SHOWCASE_TASKS: GiteaWorkflowTask[] = [
  {
    id: "run-promo-482",
    projectId: SHOWCASE_PROJECT_ID,
    projectPath: "/Users/alice/work/acme/storefront",
    issueNumber: 482,
    issueTitle: "Promo-code redemption at checkout",
    issueUrl: "https://gitea.acme.example/acme/storefront/issues/482",
    issueBody:
      "Shoppers with a redeemed promo code still pay the member price first. Acceptance: a promo code applies before member pricing, cannot stack, and the checkout summary explains the applied order.",
    giteaBaseUrl: "https://gitea.acme.example",
    repoOwner: "acme",
    repoName: "storefront",
    branchName: "agent/promo-redemption-482",
    workspaceId: SHOWCASE_WORKSPACE_ID,
    agentId: "agent-codex-31",
    state: "pending_human_review",
    screenshots: [
      {
        id: "shot-482-desktop",
        label: "Checkout · desktop",
        viewport: { width: 1440, height: 810 },
        relativePath: "artifacts/run-promo-482/checkout-desktop.png",
        capturedAt: "2026-11-30T09:20:11.000Z",
        dataUri: SHOWCASE_SCREENSHOT_DESKTOP_DATA_URI,
      },
      {
        id: "shot-482-mobile",
        label: "Checkout · mobile",
        viewport: { width: 390, height: 844 },
        relativePath: "artifacts/run-promo-482/checkout-mobile.png",
        capturedAt: "2026-11-30T09:21:02.000Z",
        dataUri: SHOWCASE_SCREENSHOT_MOBILE_DATA_URI,
      },
    ],
    testMatrix: {
      command: "npm test",
      exitCode: 0,
      totalPassed: 243,
      totalFailed: 0,
      durationMs: 41_200,
      cases: [
        {
          name: "applies promo before member pricing",
          input: "promo SPRING10 + member tier gold",
          expected: "¥180.00",
          actual: "¥180.00",
          status: "PASS",
          durationMs: 128,
        },
        {
          name: "rejects stacked promo codes",
          input: "SPRING10 + WELCOME5",
          expected: "rejected",
          actual: "rejected",
          status: "PASS",
          durationMs: 96,
        },
        {
          name: "summary explains applied order",
          input: "checkout summary render",
          expected: "promo line above member line",
          actual: "promo line above member line",
          status: "PASS",
          durationMs: 143,
        },
      ],
    },
    reviewSignOff: {
      staticReview: {
        passed: true,
        model: "claude-sonnet-4-5",
        role: "reviewer",
        tier: "tier-2",
        summary: "Read-only review passed; two nits fixed in-place before sign-off.",
        reviewedAt: "2026-11-30T09:24:30.000Z",
      },
      dynamicReview: {
        passed: true,
        previewUrl: "https://storefront-preview.acme.example/pr-482",
        screenshotsCount: 2,
        reviewedAt: "2026-11-30T09:25:02.000Z",
      },
    },
    previewUrl: "https://storefront-preview.acme.example/pr-482",
    sandboxHibernated: false,
    diffSummary: { additions: 214, deletions: 38, filesChanged: 9 },
    createdAt: "2026-11-30T09:12:04.000Z",
    updatedAt: "2026-11-30T09:31:47.000Z",
  },
  {
    id: "run-rounding-479",
    projectId: SHOWCASE_PROJECT_ID,
    projectPath: "/Users/alice/work/acme/storefront",
    issueNumber: 479,
    issueTitle: "Cart total drifts by 1¢ on multi-line orders",
    issueUrl: "https://gitea.acme.example/acme/storefront/issues/479",
    issueBody:
      "Rounding happens once on the aggregated total instead of per line item, producing a 1-cent drift for baskets with 3+ lines.",
    giteaBaseUrl: "https://gitea.acme.example",
    repoOwner: "acme",
    repoName: "storefront",
    branchName: "agent/cart-rounding-479",
    workspaceId: SHOWCASE_WORKSPACE_ID,
    agentId: "agent-claude-77",
    state: "coding",
    screenshots: [],
    previewUrl: "https://storefront-preview.acme.example/pr-479",
    sandboxHibernated: false,
    diffSummary: null,
    createdAt: "2026-11-30T08:02:19.000Z",
    updatedAt: "2026-11-30T08:26:03.000Z",
  },
  {
    id: "run-image-471",
    projectId: "proj-docs",
    projectPath: "/Users/bob/work/acme/docs-hub",
    issueNumber: 471,
    issueTitle: "Serve product images as AVIF with CDN fallback",
    issueUrl: "https://gitea.acme.example/acme/docs-hub/issues/471",
    issueBody:
      "Product galleries still ship JPEG sources. Add an AVIF variant behind images.feature with graceful CDN fallback.",
    giteaBaseUrl: "https://gitea.acme.example",
    repoOwner: "acme",
    repoName: "docs-hub",
    branchName: "agent/avif-pipeline-471",
    workspaceId: "ws-docs-images",
    agentId: "agent-claude-64",
    state: "done",
    screenshots: [
      {
        id: "shot-471-gallery",
        label: "Gallery · AVIF",
        viewport: { width: 1440, height: 810 },
        relativePath: "artifacts/run-image-471/gallery-avif.png",
        capturedAt: "2026-11-29T16:05:44.000Z",
        dataUri: SHOWCASE_SCREENSHOT_DESKTOP_DATA_URI,
      },
    ],
    reviewSignOff: {
      staticReview: {
        passed: true,
        model: "claude-sonnet-4-5",
        role: "reviewer",
        tier: "tier-2",
        summary: "Approved; flag default off as requested.",
        reviewedAt: "2026-11-29T16:07:00.000Z",
      },
    },
    diffSummary: { additions: 486, deletions: 61, filesChanged: 14 },
    prUrl: "https://gitea.acme.example/acme/docs-hub/pulls/512",
    prNumber: 512,
    createdAt: "2026-11-29T15:40:51.000Z",
    updatedAt: "2026-11-29T16:22:08.000Z",
  },
];

export const SHOWCASE_IDENTITIES: GiteaIdentitySummary[] = [
  {
    id: "tc-alice",
    source: "team-collab",
    name: "Alice Zhang",
    email: "alice@acme.example",
    giteaUsername: "alice",
    giteaUrl: "https://gitea.acme.example",
    hasToken: true,
    tokenPreview: "gta_••••••••9f2a",
    hasSshKey: true,
    sshKeyPathPreview: "~/.ssh/id_ed25519_acme",
    isDefault: true,
  },
  {
    id: "gt:acme-ci@gitea.acme.example",
    source: "gt",
    name: "acme-ci",
    email: "ci-bot@acme.example",
    giteaUsername: "acme-ci",
    giteaUrl: "https://gitea.acme.example",
    hasToken: true,
    tokenPreview: "gta_••••••••41c7",
    hasSshKey: false,
    sshKeyPathPreview: null,
  },
];

export const SHOWCASE_DIAGNOSTICS: GiteaProjectDiagnostic[] = [
  {
    projectId: SHOWCASE_PROJECT_ID,
    projectName: "storefront",
    host: "mac-studio-01",
    baseUrl: "https://gitea.acme.example",
    repoOwner: "acme",
    repoName: "storefront",
    connectionStatus: "connected",
    authSource: "team-collab",
    activeIdentity: {
      id: "tc-alice",
      source: "team-collab",
      name: "Alice Zhang",
      email: "alice@acme.example",
      giteaUsername: "alice",
    },
    authorized: true,
    readyLabel: "bot-ready",
    pendingIssueCount: 3,
    agentTeam: { projectSlug: "storefront", preset: "issue-to-pr", rolesCount: 4 },
  },
  {
    projectId: "proj-docs",
    projectName: "docs-hub",
    host: "mac-studio-01",
    baseUrl: "https://gitea.acme.example",
    repoOwner: "acme",
    repoName: "docs-hub",
    connectionStatus: "connected",
    authSource: "gt",
    activeIdentity: {
      id: "gt:acme-ci@gitea.acme.example",
      source: "gt",
      name: "acme-ci",
      giteaUsername: "acme-ci",
    },
    authorized: true,
    readyLabel: "bot-ready",
    pendingIssueCount: 0,
    agentTeam: null,
  },
];

export const SHOWCASE_TEAM_COLLAB_STATUS = { available: true, membersCount: 5 };
export const SHOWCASE_HARNESS_STATUS = { available: true, enabled: true, specialistsCount: 4 };

export const SHOWCASE_SETTINGS_OVERRIDES = {
  enabled: true,
  pollIntervalSeconds: 60,
  maxConcurrentRuns: 3,
  maxAutomaticRepairCycles: 2,
  harnessMode: "auto",
  preferIssueAssignee: true,
  agentProvider: "claude",
  agentChangeMode: "auto",
  workflowPolicy: "direct_pr",
  projects: {
    [SHOWCASE_PROJECT_ID]: {
      enabled: true,
      readyLabel: "bot-ready",
      baseBranch: "main",
    },
    "proj-docs": {
      enabled: true,
      readyLabel: "bot-ready",
    },
  },
};
