export interface StressTestSignal {
  label: string;
  stressScore: number; // 0-1
  confidence: number; // 0-1
}

export interface FaceStressSignal {
  stressScore: number; // 0-1
  confidence: number; // 0-1
}

export interface StressSummary {
  overallScore: number; // 0-1
  level: 'low' | 'medium' | 'high';
  confidence: number; // 0-1
  rationale: string[];
}

interface AggregateParams {
  cognitiveSignals?: StressTestSignal[];
  faceSignal?: FaceStressSignal | null;
  selfReport?: number | null; // 0-10
}

/**
 * Combine different stress signals into a single normalized score with rationale.
 * Weights chosen heuristically:
 *  - Cognitive tests carry 60% of the weight (distributed across provided tests).
 *  - Face signal carries 25%.
 *  - Self-report carries 15%.
 */
export function aggregateStressSignals({
  cognitiveSignals = [],
  faceSignal,
  selfReport,
}: AggregateParams): StressSummary | null {
  const signals: StressTestSignal[] = cognitiveSignals.filter(
    (s) => typeof s.stressScore === 'number' && !Number.isNaN(s.stressScore)
  );

  const hasFace = faceSignal && typeof faceSignal.stressScore === 'number';
  const hasSelfReport = typeof selfReport === 'number' && selfReport >= 0;
  if (signals.length === 0 && !hasFace && !hasSelfReport) {
    return null;
  }

  const rationale: string[] = [];

  // Cognitive contribution
  let cognitiveScore = 0;
  let cognitiveConfidence = 0;
  if (signals.length > 0) {
    const totalWeight = signals.reduce((sum, sig) => sum + (sig.confidence || 0.5), 0) || 1;
    signals.forEach((sig) => {
      const weight = (sig.confidence || 0.5) / totalWeight;
      cognitiveScore += sig.stressScore * weight;
      cognitiveConfidence += (sig.confidence || 0.5) * weight;
      rationale.push(`${sig.label}: ${(sig.stressScore * 100).toFixed(0)}% stress`);
    });
  }

  // Face contribution
  let faceScore = 0;
  let faceConfidence = 0;
  if (hasFace && faceSignal) {
    faceScore = faceSignal.stressScore;
    faceConfidence = faceSignal.confidence ?? 0.5;
    rationale.push(`Facial cues: ${(faceScore * 100).toFixed(0)}% stress`);
  }

  // Self-report contribution
  let selfReportScore = 0;
  if (hasSelfReport) {
    const normalized = Math.min(10, Math.max(0, Number(selfReport))) / 10;
    selfReportScore = normalized;
    rationale.push(`Self-report: ${(normalized * 100).toFixed(0)}% stress`);
  }

  // Weighted aggregation
  const cognitiveWeight = signals.length > 0 ? 0.6 : 0;
  const faceWeight = hasFace ? 0.25 : 0;
  const selfReportWeight = hasSelfReport ? 0.15 : 0;
  const weightTotal = cognitiveWeight + faceWeight + selfReportWeight || 1;

  const overallScore =
    ((cognitiveScore || 0) * cognitiveWeight +
      faceScore * faceWeight +
      selfReportScore * selfReportWeight) /
    weightTotal;

  const combinedConfidence =
    ((cognitiveConfidence || 0.5) * cognitiveWeight +
      (faceConfidence || 0.5) * faceWeight +
      (hasSelfReport ? 0.6 : 0) * selfReportWeight) /
    weightTotal;

  let level: StressSummary['level'] = 'low';
  if (overallScore >= 0.66) level = 'high';
  else if (overallScore >= 0.33) level = 'medium';

  return {
    overallScore: Math.max(0, Math.min(1, overallScore)),
    level,
    confidence: Math.max(0, Math.min(1, combinedConfidence || 0.5)),
    rationale,
  };
}
