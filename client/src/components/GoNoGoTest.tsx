/**
 * Go/No-Go Test Component
 * 
 * A stress-sensitive cognitive test that measures response inhibition.
 * Participants must respond quickly to "Go" stimuli (common) but withhold 
 * responses to "No-Go" stimuli (rare, ~20% of trials).
 * 
 * Stress indicators:
 * - Increased false alarms (responding to No-Go)
 * - Slower reaction times on Go trials
 * - Increased response variability
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertCircle, CheckCircle, XCircle, Zap } from 'lucide-react';

export interface GoNoGoTrial {
  trialNumber: number;
  stimulusType: 'go' | 'nogo';
  stimulus: string;
  userResponse: 'press' | 'withhold';
  correct: boolean;
  reactionTimeMs: number;
  timestamp: number;
  isi: number; // Inter-stimulus interval (jitter for unpredictability)
}

export interface GoNoGoResult {
  trials: GoNoGoTrial[];
  summary: {
    totalTrials: number;
    goTrials: number;
    nogoTrials: number;
    goAccuracy: number;
    nogoAccuracy: number;
    falseAlarms: number; // Responding to No-Go
    misses: number; // Not responding to Go
    meanReactionTime: number;
    reactionTimeStdDev: number;
    overallScore: number; // 0-1, higher is better
  };
}

interface GoNoGoTestProps {
  onComplete: (result: GoNoGoResult) => void;
  totalTrials?: number;
  nogoFrequency?: number; // Proportion of No-Go trials (default 0.2)
}

const GO_STIMULI = ['→', '↑', '▶', '▲', '●'];
const NOGO_STIMULI = ['X', '✕', '⊗', '⛔', '🛑'];

const RESPONSE_WINDOW = 1000; // baseline ms to respond
const BASE_ISI = 1000; // baseline inter-stimulus interval
const ISI_JITTER = 150; // +- jitter

export function GoNoGoTest({ 
  onComplete, 
  totalTrials = 30,
  nogoFrequency = 0.2 
}: GoNoGoTestProps) {
  const [phase, setPhase] = useState<'instructions' | 'practice' | 'ready' | 'testing' | 'complete'>('instructions');
  const [currentTrial, setCurrentTrial] = useState(0);
  const [stimulus, setStimulus] = useState<string>('');
  const [stimulusType, setStimulusType] = useState<'go' | 'nogo'>('go');
  const [showStimulus, setShowStimulus] = useState(false);
  const showStimulusRef = useRef<boolean>(false);
  const [trials, setTrials] = useState<GoNoGoTrial[]>([]);
  const [responseDisabled, setResponseDisabled] = useState(false);
  const [feedback, setFeedback] = useState<'correct' | 'incorrect' | null>(null);
  
  const stimulusStartTime = useRef<number>(0);
  const trialTimeout = useRef<NodeJS.Timeout | null>(null);
  const isiTimeout = useRef<NodeJS.Timeout | null>(null);
  const watchdog = useRef<NodeJS.Timeout | null>(null);
  const hasResponded = useRef<boolean>(false);
  const currentISI = useRef<number>(BASE_ISI);
  const trialActive = useRef<boolean>(false);
  const schedulingRef = useRef<boolean>(false);
  const lastTypeRef = useRef<'go' | 'nogo' | null>(null);
  const lastEndedByTimeoutRef = useRef<boolean>(false);
  const trialIndexRef = useRef<number>(0);
  const lastStimulusRef = useRef<string>('');
  const trialTokenRef = useRef<number>(0);
  const lastWasMissRef = useRef<boolean>(false);
  const forceAlternateNextRef = useRef<boolean>(false);
  const responseWindowRef = useRef<number>(RESPONSE_WINDOW);
  const isiBaseRef = useRef<number>(BASE_ISI);
  const [difficultyLevel, setDifficultyLevel] = useState<'baseline' | 'challenging' | 'recovery'>('baseline');
  const recentPerformanceRef = useRef<{ correct: boolean; type: 'go' | 'nogo' }[]>([]);
  const goRemainingRef = useRef<number>(0);
  const nogoRemainingRef = useRef<number>(0);
  const phaseRef = useRef(phase);

  const resetCounts = useCallback((trials: number, nogoFreq: number) => {
    const targetNoGo = Math.max(1, Math.round(trials * nogoFreq));
    const targetGo = Math.max(1, trials - targetNoGo);
    goRemainingRef.current = targetGo;
    nogoRemainingRef.current = targetNoGo;
  }, []);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Cleanup timeouts on unmount
  useEffect(() => {
    return () => {
      if (trialTimeout.current) clearTimeout(trialTimeout.current);
      if (isiTimeout.current) clearTimeout(isiTimeout.current);
      if (watchdog.current) clearTimeout(watchdog.current as any);
      schedulingRef.current = false;
      trialActive.current = false;
    };
  }, []);

  const handleResponse = useCallback(() => {
    if (!showStimulus || responseDisabled || hasResponded.current) return;
    
    if (!trialActive.current) return;
    hasResponded.current = true;
    trialActive.current = false;
    lastTypeRef.current = stimulusType;
    lastEndedByTimeoutRef.current = false;
    const reactionTime = performance.now() - stimulusStartTime.current;
    
    const correct = stimulusType === 'go';
    lastWasMissRef.current = !correct;
    if (lastWasMissRef.current) forceAlternateNextRef.current = true;
    // Update last type now that this trial is completed
    lastTypeRef.current = stimulusType;
    
    // Record trial
    const trial: GoNoGoTrial = {
      trialNumber: currentTrial + 1,
      stimulusType,
      stimulus,
      userResponse: 'press',
      correct,
      reactionTimeMs: Math.round(reactionTime),
      timestamp: Date.now(),
      isi: currentISI.current
    };
    
    setTrials(prev => [...prev, trial]);
    recentPerformanceRef.current = [...recentPerformanceRef.current.slice(-19), { correct, type: stimulusType }];
    
    // Show brief feedback during practice
    if (phase === 'practice') {
      setFeedback(correct ? 'correct' : 'incorrect');
      setTimeout(() => setFeedback(null), 300);
    }
    
    // Hide stimulus and move to next trial
    setShowStimulus(false);
    showStimulusRef.current = false;
    setResponseDisabled(true);
    
    // Clear the timeout since user responded
    if (trialTimeout.current) {
      clearTimeout(trialTimeout.current);
      trialTimeout.current = null;
    }
    
    // Stop watchdog
    if (watchdog.current) { clearTimeout(watchdog.current as any); watchdog.current = null; }

    // Schedule next trial
    scheduleNextTrial();
  }, [showStimulus, responseDisabled, stimulusType, stimulus, currentTrial, phase]);

  // Keyboard response handler
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      // Ensure only SPACE during practice or testing triggers responses
      if (e.code === 'Space' && (phase === 'testing' || phase === 'practice')) {
        e.preventDefault();
        handleResponse();
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [handleResponse, phase]);

  const scheduleNextTrial = () => {
    if (schedulingRef.current) return; // prevent double schedule
    schedulingRef.current = true;
    const nextTrial = trialIndexRef.current + 1;

    if (phaseRef.current === 'practice' && nextTrial >= 5) {
      schedulingRef.current = false;
      setTimeout(() => startTest(), 350);
      return;
    }

    if (phaseRef.current !== 'practice' && nextTrial >= totalTrials) {
      setPhase('complete');
      calculateResults();
      return;
    }

    // Stabilized ISI with adaptive base and light jitter
    const isiBase = isiBaseRef.current;
    const isi = isiBase + (Math.random() * 2 - 1) * ISI_JITTER;
    currentISI.current = isi;

    isiTimeout.current = setTimeout(() => {
      schedulingRef.current = false;
      startTrial(nextTrial);
    }, isi);
  };

  const handleStimulusTimeout = () => {
    // Time ran out - record as withhold
    if (trialActive.current && !hasResponded.current && (showStimulusRef.current || showStimulus)) {
      const correct = stimulusType === 'nogo';
      // A timeout is a miss only for Go trials
      lastWasMissRef.current = stimulusType === 'go';
      if (lastWasMissRef.current) forceAlternateNextRef.current = true;
      
      const trial: GoNoGoTrial = {
        trialNumber: currentTrial + 1,
        stimulusType,
        stimulus,
        userResponse: 'withhold',
        correct,
        reactionTimeMs: RESPONSE_WINDOW,
        timestamp: Date.now(),
        isi: currentISI.current
      };
      
      setTrials(prev => [...prev, trial]);
      recentPerformanceRef.current = [...recentPerformanceRef.current.slice(-19), { correct, type: stimulusType }];
      
      // Show brief feedback during practice
      if (phase === 'practice') {
        setFeedback(correct ? 'correct' : 'incorrect');
        setTimeout(() => setFeedback(null), 300);
      }
      
      setShowStimulus(false);
      showStimulusRef.current = false;
      setResponseDisabled(true);
      lastTypeRef.current = stimulusType;
      lastEndedByTimeoutRef.current = true;
      // Stop watchdog
      if (watchdog.current) { clearTimeout(watchdog.current as any); watchdog.current = null; }
      scheduleNextTrial();
    }
  };

  const startTrial = (trialNum: number) => {
    setCurrentTrial(trialNum);
    trialIndexRef.current = trialNum;
    hasResponded.current = false;
    setResponseDisabled(false);
    
    // Determine stimulus type using remaining quotas and recent outcomes
    const goRemain = goRemainingRef.current;
    const nogoRemain = nogoRemainingRef.current;
    const totalRemain = goRemain + nogoRemain;

    const pickType = (): 'go' | 'nogo' => {
      if (totalRemain <= 0) {
        return lastTypeRef.current === 'go' ? 'nogo' : 'go';
      }

      const baseProb = goRemain / totalRemain;
      let proposed: 'go' | 'nogo' = Math.random() < baseProb ? 'go' : 'nogo';
      const alternate: 'go' | 'nogo' = proposed === 'go' ? 'nogo' : 'go';
      const alternateAvailable = (alternate === 'go' ? goRemain : nogoRemain) > 0;

      const forceFlip = forceAlternateNextRef.current || lastWasMissRef.current || lastEndedByTimeoutRef.current;

      if (lastTypeRef.current) {
        if (forceFlip && alternateAvailable) {
          proposed = alternate;
        } else if (proposed === lastTypeRef.current && alternateAvailable && Math.random() < 0.45) {
          proposed = alternate;
        }
      }

      if (proposed === 'go' && goRemain === 0 && nogoRemain > 0) proposed = 'nogo';
      if (proposed === 'nogo' && nogoRemain === 0 && goRemain > 0) proposed = 'go';

      forceAlternateNextRef.current = false;
      lastWasMissRef.current = false;
      lastEndedByTimeoutRef.current = false;
      return proposed;
    };

    const type = pickType();
    if (type === 'go') {
      goRemainingRef.current = Math.max(0, goRemain - 1);
    } else {
      nogoRemainingRef.current = Math.max(0, nogoRemain - 1);
    }

    setStimulusType(type);
    
    // Select random stimulus; avoid repeating exact same symbol back-to-back
    const stimArray = type === 'go' ? GO_STIMULI : NOGO_STIMULI;
    let stim = stimArray[Math.floor(Math.random() * stimArray.length)];
    if (stim === lastStimulusRef.current) {
      const others = stimArray.filter(s => s !== stim);
      if (others.length) stim = others[Math.floor(Math.random() * others.length)];
    }
    lastStimulusRef.current = stim;
    setStimulus(stim);
    lastTypeRef.current = type;
    
    // Clear lingering timeouts
    if (trialTimeout.current) { clearTimeout(trialTimeout.current); trialTimeout.current = null; }
    if (isiTimeout.current) { clearTimeout(isiTimeout.current); isiTimeout.current = null; }
    schedulingRef.current = false; // allow next schedule

    // Show stimulus
    setShowStimulus(true);
    showStimulusRef.current = true;
    stimulusStartTime.current = performance.now();
    trialActive.current = true;
    trialTokenRef.current += 1; // bump token for this trial
    
    const responseWindow = phaseRef.current === 'practice' ? RESPONSE_WINDOW : responseWindowRef.current;
    trialTimeout.current = setTimeout(handleStimulusTimeout, responseWindow);

    // Start single-shot watchdog to prevent stuck stimulus
    if (watchdog.current) { clearTimeout(watchdog.current); watchdog.current = null; }
    const myToken = trialTokenRef.current;
    watchdog.current = setTimeout(() => {
      const elapsed = performance.now() - stimulusStartTime.current;
      if (myToken === trialTokenRef.current && trialActive.current && showStimulusRef.current && elapsed >= RESPONSE_WINDOW + 25) {
        handleStimulusTimeout();
      }
    }, RESPONSE_WINDOW + 50);
  };

  const startPractice = () => {
    setPhase('practice');
    setCurrentTrial(0);
    setTrials([]);
    goRemainingRef.current = 3;
    nogoRemainingRef.current = 2;
    lastTypeRef.current = null;
    setTimeout(() => startTrial(0), 400);
  };

  // Auto-start practice after brief delay to avoid getting stuck on instructions
  useEffect(() => {
    if (phase === 'instructions') {
      const t = setTimeout(() => {
        if (phase === 'instructions') startPractice();
      }, 1500);
      return () => clearTimeout(t);
    }
  }, [phase]);

  // Auto-transition to real test after practice completes to avoid manual nudge
  useEffect(() => {
    if (phase === 'practice' && trials.length >= 5 && currentTrial >= 4) {
      const t = setTimeout(() => {
        if (phase === 'practice') startTest();
      }, 800);
      return () => clearTimeout(t);
    }
  }, [phase, trials.length, currentTrial]);

  const startTest = () => {
    setPhase('ready');
    setCurrentTrial(0);
    setTrials([]);
    resetCounts(totalTrials, nogoFrequency);
    lastTypeRef.current = null;
    setTimeout(() => {
      setPhase('testing');
      startTrial(0);
    }, 800);
  };

  useEffect(() => {
    if (phase !== 'testing') return;
    const recent = recentPerformanceRef.current;
    if (recent.length < 6) return;
    const window = recent.slice(-12);
    const goEntries = window.filter((t) => t.type === 'go');
    const nogoEntries = window.filter((t) => t.type === 'nogo');
    const accuracy = window.filter((t) => t.correct).length / window.length;
    const misses = goEntries.filter((t) => !t.correct).length;
    const falseAlarms = nogoEntries.filter((t) => !t.correct).length;

    let targetLevel: typeof difficultyLevel = 'baseline';
    if (accuracy >= 0.85 && falseAlarms <= 1 && misses <= 1) {
      targetLevel = 'challenging';
    } else if (accuracy < 0.6 || misses >= 3 || falseAlarms >= 3) {
      targetLevel = 'recovery';
    }

    if (targetLevel !== difficultyLevel) {
      setDifficultyLevel(targetLevel);
      switch (targetLevel) {
        case 'challenging':
          responseWindowRef.current = 850;
          isiBaseRef.current = 850;
          break;
        case 'recovery':
          responseWindowRef.current = 1200;
          isiBaseRef.current = 1100;
          break;
        default:
          responseWindowRef.current = RESPONSE_WINDOW;
          isiBaseRef.current = BASE_ISI;
      }
    }
  }, [trials, phase, difficultyLevel]);

  const calculateResults = () => {
    const goTrialsData = trials.filter(t => t.stimulusType === 'go');
    const nogoTrialsData = trials.filter(t => t.stimulusType === 'nogo');
    
    const goCorrect = goTrialsData.filter(t => t.correct).length;
    const nogoCorrect = nogoTrialsData.filter(t => t.correct).length;
    
    const falseAlarms = nogoTrialsData.filter(t => !t.correct).length;
    const misses = goTrialsData.filter(t => !t.correct).length;
    
    const goAccuracy = goTrialsData.length > 0 ? goCorrect / goTrialsData.length : 0;
    const nogoAccuracy = nogoTrialsData.length > 0 ? nogoCorrect / nogoTrialsData.length : 0;
    
    // Calculate RT stats for Go trials only
    const goRTs = goTrialsData.filter(t => t.correct).map(t => t.reactionTimeMs);
    const meanRT = goRTs.length > 0 ? goRTs.reduce((sum, rt) => sum + rt, 0) / goRTs.length : 0;
    
    const variance = goRTs.length > 0 
      ? goRTs.reduce((sum, rt) => sum + Math.pow(rt - meanRT, 2), 0) / goRTs.length 
      : 0;
    const stdDev = Math.sqrt(variance);
    
    // Overall score: weighted combination of Go accuracy, No-Go accuracy, and RT
    // No-Go accuracy is weighted higher as it's the key stress measure
    const rtScore = Math.max(0, Math.min(1, 1 - (meanRT - 300) / 700)); // Normalize RT
    const overallScore = (goAccuracy * 0.3) + (nogoAccuracy * 0.5) + (rtScore * 0.2);
    
    const result: GoNoGoResult = {
      trials,
      summary: {
        totalTrials: trials.length,
        goTrials: goTrialsData.length,
        nogoTrials: nogoTrialsData.length,
        goAccuracy,
        nogoAccuracy,
        falseAlarms,
        misses,
        meanReactionTime: Math.round(meanRT),
        reactionTimeStdDev: Math.round(stdDev),
        overallScore
      }
    };
    
    console.log('🎯 Go/No-Go test complete:', result.summary);
    
    setTimeout(() => onComplete(result), 1000);
  };

  const progress = phase === 'testing' ? (currentTrial / totalTrials) * 100 : 
                   phase === 'practice' ? (currentTrial / 5) * 100 : 0;

  return (
    <Card className="w-full max-w-2xl mx-auto" data-testid="gonogo-test">
      <CardHeader>
        <CardTitle className="flex items-center justify-center gap-2">
          <Zap className="w-6 h-6" />
          Response Control Test
        </CardTitle>
      </CardHeader>
      <CardContent>
        {phase === 'instructions' && (
          <div className="space-y-4 text-center">
            <div className="w-16 h-16 bg-primary rounded-full flex items-center justify-center mx-auto mb-4">
              <Zap className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-semibold">Instructions</h3>
            <div className="text-left space-y-3 bg-muted p-4 rounded-lg">
              <p className="text-sm">
                <strong>Goal:</strong> Test your ability to respond quickly while maintaining control.
              </p>
              <div className="text-sm space-y-2">
                <p><strong>When you see these symbols (Go):</strong></p>
                <div className="flex gap-2 justify-center text-2xl my-2">
                  {GO_STIMULI.map((s, i) => <span key={i} className="text-green-600">{s}</span>)}
                </div>
                <p className="text-green-600">→ Press SPACEBAR as fast as you can!</p>
              </div>
              <div className="text-sm space-y-2 mt-4">
                <p><strong>When you see these symbols (No-Go):</strong></p>
                <div className="flex gap-2 justify-center text-2xl my-2">
                  {NOGO_STIMULI.map((s, i) => <span key={i} className="text-red-600">{s}</span>)}
                </div>
                <p className="text-red-600">→ DO NOT press anything!</p>
              </div>
              <p className="text-xs text-muted-foreground mt-4">
                You have {RESPONSE_WINDOW}ms to respond. Most symbols will be Go (green), but No-Go (red) symbols appear occasionally. Stay focused!
              </p>
            </div>
            <Button onClick={startPractice} size="lg" className="mt-4">
              Start Practice (5 trials)
            </Button>
          </div>
        )}

        {(phase === 'practice' || phase === 'testing') && (
          <div className="space-y-6">
            <div className="flex justify-between items-center">
              <span className="text-sm text-muted-foreground">
                {phase === 'practice' ? 'Practice' : 'Test'}: Trial {currentTrial + 1} / {phase === 'practice' ? 5 : totalTrials}
              </span>
              <Progress value={progress} className="w-1/2" />
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Load: {difficultyLevel === 'baseline' ? 'Baseline' : difficultyLevel === 'challenging' ? 'Challenging' : 'Recovery'}</span>
              <span>ISI {Math.round(currentISI.current)}ms · Window {Math.round(responseWindowRef.current)}ms</span>
            </div>

            <div className="relative h-64 flex items-center justify-center border-2 border-dashed rounded-lg"
                 style={{ borderColor: showStimulus ? (stimulusType === 'go' ? '#22c55e' : '#ef4444') : '#d1d5db' }}>
              {showStimulus ? (
                <div className="text-center">
                  <div className={`text-8xl animate-pulse ${stimulusType === 'go' ? 'text-green-600' : 'text-red-600'}`}
                       data-testid="gonogo-stimulus">
                    {stimulus}
                  </div>
                  {feedback && (
                    <div className="mt-4">
                      {feedback === 'correct' ? (
                        <CheckCircle className="w-8 h-8 text-green-600 mx-auto" />
                      ) : (
                        <XCircle className="w-8 h-8 text-red-600 mx-auto" />
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-4xl text-muted-foreground">+</div>
              )}
            </div>

            <Button 
              onClick={handleResponse}
              disabled={responseDisabled || !showStimulus}
              size="lg"
              className="w-full"
              data-testid="gonogo-response-button"
            >
              PRESS SPACEBAR
            </Button>

            {phase === 'practice' && currentTrial >= 4 && trials.length >= 5 && (
              <div className="text-center mt-4">
                <Button onClick={startTest} size="lg" variant="default">
                  Start Real Test
                </Button>
              </div>
            )}
          </div>
        )}

        {phase === 'ready' && (
          <div className="text-center space-y-4">
            <AlertCircle className="w-16 h-16 mx-auto text-primary" />
            <h3 className="text-xl font-semibold">Get Ready!</h3>
            <p className="text-muted-foreground">The test will begin shortly...</p>
            <div className="text-4xl font-bold">3...</div>
          </div>
        )}

        {phase === 'complete' && trials.length > 0 && (
          <div className="text-center space-y-4">
            <CheckCircle className="w-16 h-16 mx-auto text-green-600" />
            <h3 className="text-xl font-semibold">Test Complete!</h3>
            <p className="text-sm text-muted-foreground">Processing your results...</p>
            <Progress value={100} className="mt-4" />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
