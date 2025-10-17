import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertCircle, Timer } from 'lucide-react';

export interface MathTrial {
  trialNumber: number;
  a: number;
  b: number;
  operation: '+' | '-';
  correctAnswer: number;
  userAnswer: number | null;
  correct: boolean;
  reactionTimeMs: number;
  timestamp: number;
}

export interface MathStressResult {
  trials: MathTrial[];
  summary: {
    totalTrials: number;
    accuracy: number;
    meanReactionTime: number;
    reactionTimeStdDev: number;
    misses: number;
    overallScore: number; // 0-1, higher is better
  };
}

interface StressMathTestProps {
  onComplete: (result: MathStressResult) => void;
  totalTrials?: number;
  timeLimitMs?: number; // per trial
}

export function StressMathTest({ onComplete, totalTrials = 16, timeLimitMs = 3500 }: StressMathTestProps) {
  const [phase, setPhase] = useState<'instructions' | 'testing' | 'complete'>('instructions');
  const [a, setA] = useState(0);
  const [b, setB] = useState(0);
  const [op, setOp] = useState<'+' | '-'>('+');
  const [input, setInput] = useState('');
  const [trials, setTrials] = useState<MathTrial[]>([]);
  const trialsRef = useRef<MathTrial[]>([]);
  const currentIndexRef = useRef<number>(0);
  const trialStart = useRef(0);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const processingRef = useRef<boolean>(false);
  const startedRef = useRef<boolean>(false);
  const completedRef = useRef<boolean>(false);
  const autoStartTimer = useRef<NodeJS.Timeout | null>(null);
  const trialTokenRef = useRef<number>(0);
  const startTrialRef = useRef<() => void>(() => {});
  const submitAnswerRef = useRef<(answer: number | null) => void>(() => {});

  const finalize = useCallback((all: MathTrial[]) => {
    const accuracy = all.length ? all.filter(t => t.correct).length / all.length : 0;
    const rts = all.length ? all.map(t => t.reactionTimeMs) : [0];
    const mean = rts.reduce((s, v) => s + v, 0) / rts.length;
    const variance = rts.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / rts.length;
    const std = Math.sqrt(variance);
    const misses = all.filter(t => t.userAnswer === null).length;

    const rtScore = Math.max(0, Math.min(1, 1 - (mean - 500) / 1500));
    const accScore = accuracy;
    const variabilityPenalty = Math.max(0, Math.min(1, std / Math.max(1, mean)));
    const overallScore = Math.max(0, Math.min(1, accScore * 0.6 + rtScore * 0.3 + (1 - variabilityPenalty) * 0.1));

    const result: MathStressResult = {
      trials: all,
      summary: {
        totalTrials: all.length,
        accuracy,
        meanReactionTime: Math.round(mean),
        reactionTimeStdDev: Math.round(std),
        misses,
        overallScore,
      },
    };
    onComplete(result);
  }, [onComplete]);

  const submitAnswer = useCallback((answer: number | null) => {
    if (processingRef.current) return;
    processingRef.current = true;
    if (timeoutRef.current) { clearTimeout(timeoutRef.current); timeoutRef.current = null; }

    const idx = currentIndexRef.current;
    const correctAns = op === '+' ? a + b : a - b;
    const rt = Math.round(performance.now() - trialStart.current);
    const parsed = typeof answer === 'number' && isFinite(answer) ? Math.trunc(answer) : NaN;
    const correct = !isNaN(parsed) && parsed === correctAns;

    const newTrial: MathTrial = {
      trialNumber: idx + 1,
      a,
      b,
      operation: op,
      correctAnswer: correctAns,
      userAnswer: answer,
      correct,
      reactionTimeMs: rt,
      timestamp: Date.now(),
    };

    const updated = [...trialsRef.current, newTrial];
    trialsRef.current = updated;
    setTrials(updated);

    currentIndexRef.current = idx + 1;

    if (currentIndexRef.current >= totalTrials) {
      completedRef.current = true;
      setPhase('complete');
      finalize(updated);
    } else {
      setTimeout(() => {
        if (!completedRef.current) {
          processingRef.current = false;
          startTrialRef.current();
        }
      }, 300);
    }
  }, [a, b, op, finalize, totalTrials]);

  submitAnswerRef.current = submitAnswer;

  const startTrial = useCallback(() => {
    if (completedRef.current) return;

    const index = currentIndexRef.current;
    if (index >= totalTrials) {
      setPhase('complete');
      finalize(trialsRef.current);
      return;
    }

    processingRef.current = false;

    const span = index < totalTrials / 2 ? 9 : 19;
    const aVal = Math.floor(Math.random() * span) + 1;
    const bVal = Math.floor(Math.random() * span) + 1;
    const operation = Math.random() < 0.6 ? '+' : '-';
    setA(aVal);
    setB(bVal);
    setOp(operation);
    setInput('');
    trialStart.current = performance.now();

    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    trialTokenRef.current += 1;
    const myToken = trialTokenRef.current;
    timeoutRef.current = setTimeout(() => {
      if (!completedRef.current && myToken === trialTokenRef.current) {
        submitAnswerRef.current(null);
      }
    }, timeLimitMs);
  }, [finalize, timeLimitMs, totalTrials]);

  startTrialRef.current = startTrial;

  // auto-start
  useEffect(() => {
    if (phase === 'instructions' && !startedRef.current) {
      startedRef.current = true;
      autoStartTimer.current = setTimeout(() => {
        if (!completedRef.current) {
          setPhase('testing');
          trialsRef.current = [];
          currentIndexRef.current = 0;
          setTrials([]);
          processingRef.current = false;
          startTrialRef.current();
        }
      }, 800);
      return () => { if (autoStartTimer.current) clearTimeout(autoStartTimer.current); };
    }
  }, [phase]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (autoStartTimer.current) clearTimeout(autoStartTimer.current);
      completedRef.current = true;
    };
  }, []);

  const effectiveIndex = trials.length; // source of truth for progress
  const progress = (effectiveIndex / totalTrials) * 100;
  const currentAnswer = op === '+' ? a + b : a - b;

  return (
    <Card className="w-full max-w-2xl mx-auto" data-testid="math-stress-test">
      <CardHeader>
        <CardTitle className="flex items-center justify-center gap-2">
          <Timer className="w-5 h-5" /> Timed Math Stress
        </CardTitle>
      </CardHeader>
      <CardContent>
        {phase === 'instructions' && (
          <div className="space-y-3 text-center">
            <AlertCircle className="w-10 h-10 mx-auto text-primary" />
            <p className="text-sm">Solve as many as you can quickly and accurately. Each question has a short time limit.</p>
          </div>
        )}
        {phase === 'testing' && (
          <div className="space-y-5">
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">Trial {effectiveIndex + 1} / {totalTrials}</span>
              <Progress value={progress} className="w-1/2" />
            </div>
            <div className="text-center">
              <div className="text-5xl font-bold mb-4" data-testid="math-stimulus">{a} {op} {b} = ?</div>
              <input
                className="border rounded px-3 py-2 text-center text-xl w-32 text-foreground bg-background border-input"
                inputMode="numeric"
                autoFocus
                value={input}
                onChange={(e) => setInput(e.target.value.replace(/[^0-9-]/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (input.trim().length) submitAnswer(parseInt(input, 10)); } }}
              />
              <div className="mt-3 text-xs text-muted-foreground">Press Enter to submit</div>
            </div>
            <div className="flex gap-2 justify-center">
              <Button onClick={() => submitAnswer(parseInt(input, 10))} disabled={!input.trim().length} data-testid="math-submit">Submit</Button>
              <Button variant="outline" onClick={() => submitAnswer(null)} data-testid="math-skip">Skip</Button>
            </div>
          </div>
        )}
        {phase === 'complete' && (
          <div className="text-center space-y-3">
            <p className="text-sm text-muted-foreground">Analyzing your performance...</p>
            <Progress value={100} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
