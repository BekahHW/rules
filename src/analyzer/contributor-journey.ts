/**
 * contributor-journey.ts
 *
 * Maps contributor progression patterns across a project's history:
 * - Classifies contributions by type (docs, tests, bug fixes, features, complex)
 * - Tracks how individual contributors evolve over time
 * - Calculates graduation rate from first-time to regular contributor
 * - Detects healthy vs. stagnant contributor pipelines
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Contribution {
  id: string;
  contributorId: string;
  timestamp: Date;
  title: string;
  filesChanged: string[];
  additions: number;
  deletions: number;
  /** Optional labels from the PR/issue (e.g. "bug", "documentation") */
  labels?: string[];
}

export type ContributionType =
  | "docs"
  | "tests"
  | "bug-fix"
  | "feature"
  | "refactor"
  | "complex";

export interface ClassifiedContribution extends Contribution {
  type: ContributionType;
  /** 0–100 composite score: higher = more complex change */
  complexityScore: number;
}

export type ContributorStage =
  | "first-time"
  | "occasional"
  | "regular"
  | "core"
  | "churned";

export interface ContributorJourney {
  contributorId: string;
  contributions: ClassifiedContribution[];
  /** Type of their very first contribution */
  entryPoint: ContributionType;
  /** Current stage in the contributor funnel */
  currentStage: ContributorStage;
  /** Ordered list of contribution types over time, showing progression */
  progressionPath: ContributionType[];
  /** true if they crossed the threshold from first-time → regular */
  isGraduated: boolean;
  /** true if they have not contributed within the churn window */
  isChurned: boolean;
  daysSinceLastContribution: number;
  /** Days between first and Nth contribution that triggered graduation (null if not graduated) */
  daysToGraduation: number | null;
}

export interface HealthSignal {
  type: "positive" | "warning" | "critical";
  message: string;
  /** The underlying metric value driving this signal */
  metric: number;
}

export interface PipelineHealth {
  totalContributors: number;
  firstTimeContributors: number;
  /** Percentage of first-timers who became regular contributors */
  graduationRate: number;
  /** Percentage of contributors who made ≤ churnContributionThreshold contributions then stopped */
  churnRate: number;
  retentionRate: number;
  /** Median days from first contribution to graduation, across graduated contributors */
  medianDaysToGraduation: number | null;
  isHealthy: boolean;
  signals: HealthSignal[];
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface JourneyConfig {
  /** Min contributions to be considered "regular" (default: 3) */
  regularThreshold: number;
  /** Min contributions to be considered "core" (default: 10) */
  coreThreshold: number;
  /** Days without a contribution before marking as churned (default: 90) */
  churnWindowDays: number;
  /**
   * Max contributions a contributor can have made and still be considered
   * a "first-time → churn" case (default: 2)
   */
  churnContributionThreshold: number;
  /**
   * Complexity score at or above which a change is always classified "complex"
   * regardless of file patterns (default: 70)
   */
  complexityScoreThreshold: number;
}

const DEFAULT_CONFIG: JourneyConfig = {
  regularThreshold: 3,
  coreThreshold: 10,
  churnWindowDays: 90,
  churnContributionThreshold: 2,
  complexityScoreThreshold: 70,
};

// ---------------------------------------------------------------------------
// File-pattern matchers
// ---------------------------------------------------------------------------

const DOCS_PATTERNS = [
  /\.md$/i,
  /\.mdx$/i,
  /\.rst$/i,
  /^docs?\//i,
  /^README/i,
  /^CONTRIBUTING/i,
  /^CHANGELOG/i,
  /\/docs?\//i,
];

const TEST_PATTERNS = [
  /\.test\.[jt]sx?$/i,
  /\.spec\.[jt]sx?$/i,
  /__tests__\//i,
  /\/test\//i,
  /\/tests\//i,
  /\/e2e\//i,
  /\/fixtures\//i,
];

function matchesAny(file: string, patterns: RegExp[]): boolean {
  return patterns.some((p) => p.test(file));
}

function isDocsFile(file: string): boolean {
  return matchesAny(file, DOCS_PATTERNS);
}

function isTestFile(file: string): boolean {
  return matchesAny(file, TEST_PATTERNS);
}

// ---------------------------------------------------------------------------
// Complexity scoring
// ---------------------------------------------------------------------------

/**
 * Returns a 0–100 complexity score for a contribution.
 *
 * Factors:
 *   - Lines changed (additions + deletions), capped at 500 → 0–40 pts
 *   - Number of files changed, capped at 20 → 0–30 pts
 *   - File-type diversity (mix of src, tests, docs in one PR) → 0–20 pts
 *   - Bug/feature labels → 0–10 pts
 */
function computeComplexityScore(contribution: Contribution): number {
  const linesChanged = contribution.additions + contribution.deletions;
  const lineScore = Math.min(linesChanged / 500, 1) * 40;

  const fileCount = contribution.filesChanged.length;
  const fileCountScore = Math.min(fileCount / 20, 1) * 30;

  const hasSrc = contribution.filesChanged.some(
    (f) => !isDocsFile(f) && !isTestFile(f)
  );
  const hasDocs = contribution.filesChanged.some(isDocsFile);
  const hasTests = contribution.filesChanged.some(isTestFile);
  const diversityScore = ([hasSrc, hasDocs, hasTests].filter(Boolean).length - 1) * 10;

  const labels = (contribution.labels ?? []).map((l) => l.toLowerCase());
  const labelScore =
    labels.includes("feature") || labels.includes("enhancement")
      ? 10
      : labels.includes("bug")
      ? 5
      : 0;

  return Math.round(lineScore + fileCountScore + Math.max(0, diversityScore) + labelScore);
}

// ---------------------------------------------------------------------------
// Contribution classification
// ---------------------------------------------------------------------------

/**
 * Classifies a contribution into one of the ContributionType buckets.
 *
 * Priority order (highest wins):
 *   complex → feature → bug-fix → refactor → tests → docs
 */
export function classifyContribution(
  contribution: Contribution,
  config: JourneyConfig = DEFAULT_CONFIG
): ClassifiedContribution {
  const complexityScore = computeComplexityScore(contribution);
  const files = contribution.filesChanged;
  const labels = (contribution.labels ?? []).map((l) => l.toLowerCase());

  let type: ContributionType;

  if (complexityScore >= config.complexityScoreThreshold) {
    type = "complex";
  } else if (
    labels.some((l) => ["feature", "enhancement", "new feature"].includes(l))
  ) {
    type = "feature";
  } else if (labels.some((l) => ["bug", "fix", "bugfix"].includes(l))) {
    type = "bug-fix";
  } else if (
    labels.some((l) => ["refactor", "chore", "cleanup", "tech-debt"].includes(l))
  ) {
    type = "refactor";
  } else {
    // Fall back to file-pattern heuristics
    const allDocs = files.every(isDocsFile);
    const allTests = files.every(isTestFile);
    const mostlyDocs =
      !allDocs && files.filter(isDocsFile).length / files.length > 0.7;
    const mostlyTests =
      !allTests && files.filter(isTestFile).length / files.length > 0.7;

    if (allDocs || mostlyDocs) {
      type = "docs";
    } else if (allTests || mostlyTests) {
      type = "tests";
    } else {
      type = "feature";
    }
  }

  return { ...contribution, type, complexityScore };
}

// ---------------------------------------------------------------------------
// Journey builder
// ---------------------------------------------------------------------------

function daysBetween(a: Date, b: Date): number {
  return Math.abs(b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24);
}

function daysSince(date: Date): number {
  return daysBetween(date, new Date());
}

/**
 * Builds the full journey for a single contributor from their sorted
 * (oldest-first) list of contributions.
 */
export function buildContributorJourney(
  contributorId: string,
  contributions: Contribution[],
  config: JourneyConfig = DEFAULT_CONFIG
): ContributorJourney {
  if (contributions.length === 0) {
    throw new Error(`No contributions provided for contributor ${contributorId}`);
  }

  const sorted = [...contributions].sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime()
  );

  const classified = sorted.map((c) => classifyContribution(c, config));
  const progressionPath = classified.map((c) => c.type);
  const entryPoint = progressionPath[0];
  const count = sorted.length;
  const lastDate = sorted[sorted.length - 1].timestamp;
  const staleDays = daysSince(lastDate);

  const isChurned = staleDays >= config.churnWindowDays;

  let currentStage: ContributorStage;
  if (isChurned) {
    currentStage = "churned";
  } else if (count >= config.coreThreshold) {
    currentStage = "core";
  } else if (count >= config.regularThreshold) {
    currentStage = "regular";
  } else if (count > 1) {
    currentStage = "occasional";
  } else {
    currentStage = "first-time";
  }

  const isGraduated =
    count >= config.regularThreshold &&
    currentStage !== "churned";

  // Days from first to the contribution that hit the regularThreshold
  let daysToGraduation: number | null = null;
  if (isGraduated && count >= config.regularThreshold) {
    const graduationContribution = sorted[config.regularThreshold - 1];
    daysToGraduation = daysBetween(sorted[0].timestamp, graduationContribution.timestamp);
  }

  return {
    contributorId,
    contributions: classified,
    entryPoint,
    currentStage,
    progressionPath,
    isGraduated,
    isChurned,
    daysSinceLastContribution: Math.round(staleDays),
    daysToGraduation,
  };
}

// ---------------------------------------------------------------------------
// Multi-contributor analysis
// ---------------------------------------------------------------------------

/**
 * Groups a flat list of contributions by contributor and builds each journey.
 */
export function analyzeContributorJourneys(
  contributions: Contribution[],
  config: JourneyConfig = DEFAULT_CONFIG
): ContributorJourney[] {
  const byContributor = new Map<string, Contribution[]>();

  for (const c of contributions) {
    const existing = byContributor.get(c.contributorId) ?? [];
    existing.push(c);
    byContributor.set(c.contributorId, existing);
  }

  return Array.from(byContributor.entries()).map(([id, contribs]) =>
    buildContributorJourney(id, contribs, config)
  );
}

// ---------------------------------------------------------------------------
// Pipeline health
// ---------------------------------------------------------------------------

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Assesses the overall health of the contributor pipeline.
 *
 * Healthy signals:
 *   - Graduation rate ≥ 20%
 *   - Churn rate ≤ 60%
 *   - Retention rate ≥ 40%
 *
 * Warning signals:
 *   - Graduation rate 10–20%
 *   - Churn rate 60–80%
 *
 * Critical signals:
 *   - Graduation rate < 10%
 *   - Churn rate > 80%
 */
export function assessPipelineHealth(
  journeys: ContributorJourney[],
  config: JourneyConfig = DEFAULT_CONFIG
): PipelineHealth {
  const total = journeys.length;
  if (total === 0) {
    return {
      totalContributors: 0,
      firstTimeContributors: 0,
      graduationRate: 0,
      churnRate: 0,
      retentionRate: 0,
      medianDaysToGraduation: null,
      isHealthy: false,
      signals: [
        {
          type: "critical",
          message: "No contributors found — cannot assess pipeline health.",
          metric: 0,
        },
      ],
    };
  }

  const firstTimers = journeys.filter(
    (j) => j.contributions.length === 1 || j.currentStage === "first-time"
  );

  const graduated = journeys.filter((j) => j.isGraduated);
  const churned = journeys.filter(
    (j) =>
      j.isChurned &&
      j.contributions.length <= config.churnContributionThreshold
  );
  const active = journeys.filter((j) => !j.isChurned);

  const graduationRate =
    firstTimers.length > 0
      ? (graduated.length / firstTimers.length) * 100
      : 0;

  const churnRate =
    firstTimers.length > 0
      ? (churned.length / firstTimers.length) * 100
      : 0;

  const retentionRate = total > 0 ? (active.length / total) * 100 : 0;

  const daysToGraduationValues = graduated
    .map((j) => j.daysToGraduation)
    .filter((d): d is number => d !== null);

  const medianDaysToGraduation = median(daysToGraduationValues);

  // Build signals
  const signals: HealthSignal[] = [];

  if (graduationRate >= 20) {
    signals.push({
      type: "positive",
      message: `${graduationRate.toFixed(1)}% of first-time contributors become regulars — healthy graduation rate.`,
      metric: graduationRate,
    });
  } else if (graduationRate >= 10) {
    signals.push({
      type: "warning",
      message: `Graduation rate is ${graduationRate.toFixed(1)}% — below the 20% target. Consider onboarding improvements.`,
      metric: graduationRate,
    });
  } else {
    signals.push({
      type: "critical",
      message: `Graduation rate is only ${graduationRate.toFixed(1)}% — most first-time contributors are not returning.`,
      metric: graduationRate,
    });
  }

  if (churnRate <= 60) {
    signals.push({
      type: "positive",
      message: `Churn rate is ${churnRate.toFixed(1)}% — acceptable proportion of one-and-done contributors.`,
      metric: churnRate,
    });
  } else if (churnRate <= 80) {
    signals.push({
      type: "warning",
      message: `Churn rate is ${churnRate.toFixed(1)}% — too many newcomers are not returning after their first contribution.`,
      metric: churnRate,
    });
  } else {
    signals.push({
      type: "critical",
      message: `Churn rate is ${churnRate.toFixed(1)}% — the contributor pipeline is severely leaky. Review good-first-issue quality and follow-up culture.`,
      metric: churnRate,
    });
  }

  if (retentionRate >= 40) {
    signals.push({
      type: "positive",
      message: `${retentionRate.toFixed(1)}% of all contributors remain active — strong retention.`,
      metric: retentionRate,
    });
  } else {
    signals.push({
      type: "warning",
      message: `Only ${retentionRate.toFixed(1)}% of contributors are still active. Pipeline may be stagnant.`,
      metric: retentionRate,
    });
  }

  if (medianDaysToGraduation !== null) {
    const label =
      medianDaysToGraduation <= 30
        ? "fast"
        : medianDaysToGraduation <= 90
        ? "moderate"
        : "slow";
    signals.push({
      type: medianDaysToGraduation <= 90 ? "positive" : "warning",
      message: `Median time to graduation is ${Math.round(medianDaysToGraduation)} days — ${label} progression.`,
      metric: medianDaysToGraduation,
    });
  }

  const isHealthy =
    graduationRate >= 20 && churnRate <= 60 && retentionRate >= 40;

  return {
    totalContributors: total,
    firstTimeContributors: firstTimers.length,
    graduationRate: Math.round(graduationRate * 10) / 10,
    churnRate: Math.round(churnRate * 10) / 10,
    retentionRate: Math.round(retentionRate * 10) / 10,
    medianDaysToGraduation:
      medianDaysToGraduation !== null
        ? Math.round(medianDaysToGraduation)
        : null,
    isHealthy,
    signals,
  };
}

// ---------------------------------------------------------------------------
// Entry-point breakdown
// ---------------------------------------------------------------------------

/**
 * Returns how many contributors started with each ContributionType,
 * useful for understanding where newcomers first engage.
 */
export function summarizeEntryPoints(
  journeys: ContributorJourney[]
): Record<ContributionType, number> {
  const counts: Record<ContributionType, number> = {
    docs: 0,
    tests: 0,
    "bug-fix": 0,
    feature: 0,
    refactor: 0,
    complex: 0,
  };

  for (const j of journeys) {
    counts[j.entryPoint]++;
  }

  return counts;
}

// ---------------------------------------------------------------------------
// Convenience: full report
// ---------------------------------------------------------------------------

export interface JourneyReport {
  journeys: ContributorJourney[];
  health: PipelineHealth;
  entryPoints: Record<ContributionType, number>;
}

/**
 * One-shot function: classify contributions, build all journeys,
 * assess pipeline health, and summarise entry points.
 */
export function generateJourneyReport(
  contributions: Contribution[],
  config: Partial<JourneyConfig> = {}
): JourneyReport {
  const cfg: JourneyConfig = { ...DEFAULT_CONFIG, ...config };
  const journeys = analyzeContributorJourneys(contributions, cfg);
  const health = assessPipelineHealth(journeys, cfg);
  const entryPoints = summarizeEntryPoints(journeys);

  return { journeys, health, entryPoints };
}
